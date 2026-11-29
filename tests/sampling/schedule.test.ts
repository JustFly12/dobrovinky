import { test, expect, vi } from 'vitest';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('watch polls each eligible source on successive cycles when requests take time', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sampling-schedule-'));
  const previousArgv = process.argv; const previousData = process.env.SAMPLING_DATA; const previousCandidates = process.env.SAMPLING_CANDIDATES; const previousBenchmarks = process.env.SAMPLING_BENCHMARKS;
  const candidates = join(dir,'candidates.json'); const benchmarks = join(dir,'benchmarks.json');
  await writeFile(candidates,JSON.stringify({sources:[{id:'candidate',language:'en',feed_url:'https://example.test/feed'}]}));
  await writeFile(benchmarks,JSON.stringify({sources:[{id:'benchmark',role:'benchmark',language:'cs',feed_url:'https://example.test/benchmark'}]}));
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-28T00:00:00Z'));
  vi.doMock('../../worker/sampling/poll.mjs', () => ({pollSource: async (source: {id:string,language:string}) => {
    vi.setSystemTime(Date.now() + 1000);
    return {source:source.id,language:source.language,status:'ok',items:[],url:'https://example.test/feed'};
  }}));
  let waits = 0;
  vi.stubGlobal('setTimeout', (callback: () => void, delay: number) => {
    if (++waits === 3) throw new Error('stop-after-three-cycles');
    vi.setSystemTime(Date.now() + delay); callback(); return 0;
  });
  process.argv = ['node','run.mjs','watch']; process.env.SAMPLING_DATA = dir; process.env.SAMPLING_CANDIDATES = candidates; process.env.SAMPLING_BENCHMARKS = benchmarks;
  try {
    await expect(import('../../worker/sampling/run.mjs')).rejects.toThrow('stop-after-three-cycles');
    const files = (await readdir(join(dir,'runs'))).filter(f => f.endsWith('.json')).sort();
    expect(files).toHaveLength(3);
    expect(files).toEqual(['2026-11-28T00-00-00-000Z.json','2026-11-28T00-15-02-000Z.json','2026-11-28T00-30-04-000Z.json']);
    const runs = await Promise.all(files.map(async file => JSON.parse(await readFile(join(dir,'runs',file),'utf8'))));
    expect(runs.map(run => run.results.filter((result: {status:string}) => result.status === 'interval').length)).toEqual([0,0,0]);
    expect(runs.map(run => run.results.filter((result: {status:string}) => result.status === 'ok').length)).toEqual([2,2,2]);
    expect(runs[0].results.map((result: {source:string,role:string}) => [result.source,result.role])).toEqual([['candidate','candidate'],['benchmark','benchmark']]);
  } finally {
    process.argv = previousArgv;
    if (previousData === undefined) delete process.env.SAMPLING_DATA; else process.env.SAMPLING_DATA = previousData;
    if (previousCandidates === undefined) delete process.env.SAMPLING_CANDIDATES; else process.env.SAMPLING_CANDIDATES = previousCandidates;
    if (previousBenchmarks === undefined) delete process.env.SAMPLING_BENCHMARKS; else process.env.SAMPLING_BENCHMARKS = previousBenchmarks;
    log.mockRestore(); vi.unstubAllGlobals(); vi.useRealTimers(); vi.doUnmock('../../worker/sampling/poll.mjs');
    await rm(dir,{recursive:true,force:true});
  }
});
