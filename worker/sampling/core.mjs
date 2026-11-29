import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function robotsPolicy(text, agent, path) {
  const groups = []; let group = null; let rulesStarted = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim(); if (!line || !line.includes(':')) continue;
    const i = line.indexOf(':'); const key = line.slice(0, i).trim().toLowerCase(); const value = line.slice(i + 1).trim();
    if (key === 'user-agent') { if (!group || rulesStarted) { group = { agents: [], rules: [], delay: null }; groups.push(group); rulesStarted = false; } group.agents.push(value.toLowerCase()); }
    else if (group && ['allow', 'disallow', 'crawl-delay'].includes(key)) { rulesStarted = true; if (key === 'crawl-delay') { const n = Number(value); if (value && Number.isFinite(n) && n >= 0) group.delay = n; } else if (value) group.rules.push({ key, value }); }
  }
  const ua = agent.toLowerCase(); const matching = groups.map(g => ({g, score: Math.max(-1, ...g.agents.map(a => a === '*' ? 0 : ua.includes(a) ? a.length : -1))}));
  const best = Math.max(-1, ...matching.map(x => x.score)); const selected = matching.filter(x => x.score === best && best >= 0).map(x => x.g);
  let winner = null;
  for (const {key,value} of selected.flatMap(g => g.rules)) {
    const end = value.endsWith('$'); const body = end ? value.slice(0,-1) : value;
    const regex = '^' + body.split('*').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (end ? '$' : '');
    if (new RegExp(regex).test(path)) { const length = body.replace(/\*/g, '').length; if (!winner || length > winner.length || (length === winner.length && key === 'allow')) winner = {length,key}; }
  }
  return {allowed: winner?.key !== 'disallow', delay: Math.max(0, ...selected.map(g => g.delay ?? 0))};
}
export function parseFeed(xml, source) {
  const p = spawnSync('python3', [fileURLToPath(new URL('./parse.py', import.meta.url))], {input:xml, encoding:'utf8', maxBuffer: 12_000_000});
  if (p.status !== 0) throw new Error('invalid or unsupported feed');
  return JSON.parse(p.stdout).map(item => ({...item, id:createHash('sha256').update(source + '\0' + (item.guid || item.link || item.title + item.date)).digest('hex'), guid:undefined}));
}
export function summarize(runs) {
  const dates = runs.map(r => Date.parse(r.startedAt)).filter(Number.isFinite).sort((a,b)=>a-b);
  const aggregate = role => {
  const filtered = runs.map(run => ({...run,results:run.results.filter(result => (result.role || 'candidate') === role)})); const unique = new Map();
  for (const run of filtered) for (const result of run.results) for (const item of result.items || []) { if (!item.id || !item.title?.trim() || !/^https?:\/\//i.test(item.link || '')) continue; unique.set(result.source + ':' + item.id, {...item, source:result.source, language:result.language}); }
  const items = [...unique.values()]; const daily = {}; const languages = {}; const links = new Map(); const sourceStatuses = {};
  for (const run of filtered) for (const result of run.results) { const counts = sourceStatuses[result.source] ??= {}; counts[result.status || 'unknown'] = (counts[result.status || 'unknown'] || 0) + 1; }
  for (const item of items) { const parsedDate = Date.parse(item.date); const day = Number.isFinite(parsedDate) ? new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(parsedDate)) : 'unknown'; daily[day] ??= {}; daily[day][item.source] = (daily[day][item.source] || 0) + 1; languages[item.language || 'unknown'] = (languages[item.language || 'unknown'] || 0) + 1; if (item.link) { const sources = links.get(item.link) || new Set(); sources.add(item.source); links.set(item.link, sources); } }
  return {sourceStatuses,uniqueItems:items.length,withImage:items.filter(i=>i.image).length,imagePercent:items.length ? 100*items.filter(i=>i.image).length/items.length : null,duplicateLinksAcrossSources:[...links.values()].filter(s=>s.size>1).length,languages,daily};
  };
  return {firstRun:dates.length ? new Date(dates[0]).toISOString() : null,lastRun:dates.length ? new Date(dates.at(-1)).toISOString() : null,elapsedHours:dates.length ? (dates.at(-1)-dates[0])/3600000 : 0,runs:runs.length,runTimestamps:dates.map(d=>new Date(d).toISOString()),gapsOver30Minutes:dates.slice(1).filter((d,i)=>d-dates[i]>1800000).length,...aggregate('candidate'),benchmark:aggregate('benchmark')};
}
