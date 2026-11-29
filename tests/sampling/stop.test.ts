import { test, expect, vi } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

async function exercise(deadline: string | undefined, advance: number, jump = 0) {
  const dir = await mkdtemp(join(tmpdir(), 'sampling-stop-'));
  const argv = process.argv; const env = {...process.env}; let calls = 0; const waits: number[] = [];
  await writeFile(join(dir,'c.json'), JSON.stringify({sources:[{id:'a',language:'en'},{id:'b',language:'en'}]}));
  await writeFile(join(dir,'b.json'), JSON.stringify({sources:[]}));
  vi.resetModules(); vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-28T00:00:00Z'));
  vi.doMock('../../worker/sampling/poll.mjs', () => ({pollSource: async () => { calls++; vi.setSystemTime(Date.now()+advance); return {status:'ok',items:[]}; }}));
  vi.stubGlobal('setTimeout', (cb: () => void, delay: number) => { waits.push(delay); if (waits.length > 1) throw Error('test-end'); vi.setSystemTime(Date.now()+delay+jump); cb(); return 0; });
  vi.spyOn(console,'log').mockImplementation(()=>{});
  process.argv = ['node','run.mjs','watch']; process.env.SAMPLING_DATA=dir; process.env.SAMPLING_CANDIDATES=join(dir,'c.json'); process.env.SAMPLING_BENCHMARKS=join(dir,'b.json');
  if (deadline === undefined) delete process.env.SAMPLING_STOP_AT; else process.env.SAMPLING_STOP_AT=deadline;
  let error = ''; try { await import('../../worker/sampling/run.mjs'); } catch (e) { error = String(e); }
  finally { process.argv=argv; process.env=env; vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); vi.doUnmock('../../worker/sampling/poll.mjs'); await rm(dir,{recursive:true,force:true}); }
  return {calls,waits,error};
}

test('expired and invalid deadlines never poll', async () => {
  expect((await exercise('2026-11-27T23:59:59Z',0)).calls).toBe(0);
  const invalid = await exercise('2026-02-30T00:00:00Z',0); expect(invalid.calls).toBe(0); expect(invalid.error).toContain('SAMPLING_STOP_AT');
});
test('deadline stops between source polls and bounds the wait', async () => {
  const during = await exercise('2026-11-28T00:00:01Z',1000); expect(during.calls).toBe(1);
  const waiting = await exercise('2026-11-28T00:01:00Z',0); expect(waiting.calls).toBe(2); expect(waiting.waits).toEqual([60000]);
});
test('a forward clock jump after waiting starts no new cycle', async () => {
  const result = await exercise('2026-11-28T00:30:00Z',0,3600000); expect(result.calls).toBe(2);
});
test('unset deadline retains fifteen minute post-cycle scheduling', async () => {
  const result = await exercise(undefined,1000); expect(result.calls).toBe(4); expect(result.waits[0]).toBe(900000);
});
