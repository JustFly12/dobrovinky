import { readFile, mkdir, writeFile, readdir, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { pollSource } from './poll.mjs';
import { summarize } from './core.mjs';
const data = process.env.SAMPLING_DATA || '.local/sampling';
const command = process.argv[2] || 'once';
const stopText = process.env.SAMPLING_STOP_AT;
let stopAt = Infinity;
if (stopText !== undefined) {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?Z$/.exec(stopText);
  const parsed = Date.parse(stopText);
  if (!match || !Number.isFinite(parsed) || new Date(parsed).toISOString() !== `${match[1]}.${(match[2] || '').padEnd(3,'0')}Z`) throw new Error('SAMPLING_STOP_AT must be a valid ISO UTC timestamp');
  stopAt = parsed;
}
const expired = () => Date.now() >= stopAt;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const options = stopText === undefined ? {} : {
  sleep: async ms => { await sleep(Math.min(ms,Math.max(0,stopAt-Date.now()))); if (expired()) throw new Error('sampling deadline reached'); },
  fetcher: async (...args) => { if (expired()) throw new Error('sampling deadline reached'); return fetch(...args); },
};
async function atomicJson(path, value) { const tmp = `${path}.${process.pid}.tmp`; await writeFile(tmp,JSON.stringify(value,null,2)); await rename(tmp,path); }
await mkdir(join(data,'runs'),{recursive:true});
if (command === 'report') {
  const files = (await readdir(join(data,'runs'))).filter(f=>f.endsWith('.json')).sort();
  const runs = await Promise.all(files.map(async f=>JSON.parse(await readFile(join(data,'runs',f),'utf8'))));
  console.log(JSON.stringify(summarize(runs),null,2));
} else if (command === 'once' || command === 'watch') {
  const candidates = JSON.parse(await readFile(process.env.SAMPLING_CANDIDATES || 'docs/research/sources.json','utf8')).sources.map(source => ({...source,role:'candidate'}));
  const benchmarks = JSON.parse(await readFile(process.env.SAMPLING_BENCHMARKS || 'docs/research/benchmark-sources.json','utf8')).sources.map(source => ({...source,role:'benchmark'}));
  const sources = [...candidates,...benchmarks];
  let state = {}; try { state = JSON.parse(await readFile(join(data,'state.json'),'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  async function run() {
    const startedAt = new Date().toISOString(); const results = []; const runPath = join(data,'runs',startedAt.replace(/[:.]/g,'-')+'.json');
    const saveRun = () => atomicJson(runPath,{startedAt,finishedAt:new Date().toISOString(),results});
    for (const source of sources) {
      if (expired()) break;
      const previous = state[source.id] || {};
      const eligibleAt = Math.max(previous.retryAt || 0,previous.nextAt || 0);
      if (Date.now() < eligibleAt) { results.push({source:source.id,role:source.role,language:source.language,status:previous.retryAt > Date.now() ? 'backoff' : 'interval',items:[],retryAt:new Date(eligibleAt).toISOString()}); await saveRun(); continue; }
      const polled = await pollSource(source, previous, options); if (expired()) break;
      const result = {...polled,role:source.role}; results.push(result);
      if (['ok','not-modified'].includes(result.status)) state[source.id] = {url:result.url || previous.url,etag:result.status === 'ok' ? result.etag : previous.etag,modified:result.status === 'ok' ? result.modified : previous.modified, failures:0,nextAt:Date.now()+900000};
      else { const failures = (previous.failures || 0) + 1; state[source.id] = {...previous,failures,nextAt:Date.now()+900000,retryAt:Date.now()+Math.min(24*3600000,900000*2**Math.min(failures-1,7))}; }
      console.log(`${source.id}: ${result.status}${result.http ? ` (${result.http})` : ''} ${result.items.length} items`);
      await saveRun();
      await atomicJson(join(data,'state.json'),state);
    }
    await saveRun();
    console.log(`Saved ${startedAt} to ${data}/runs`);
  }
  while (!expired()) { await run(); if (command !== 'watch' || expired()) break; await sleep(Math.min(900000,stopAt-Date.now())); }
} else { console.error('Usage: node worker/sampling/run.mjs [once|watch|report]'); process.exitCode = 1; }
