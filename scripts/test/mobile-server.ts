import { spawn, type ChildProcess } from 'node:child_process';
import { cp, mkdtemp, rm, symlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fixtureTime, makeMobileFixture } from './mobile-fixture';

const checkout = fileURLToPath(new URL('../..', import.meta.url));
const next = join(checkout, 'node_modules/next/dist/bin/next');

export async function copyForMobileTest() {
  const directory = await mkdtemp(join(tmpdir(), 'dobrovinky-mobile-'));
  const app = join(directory, 'app-copy');
  const cleanup = () => rm(directory, { recursive: true, force: true });
  try {
    await Promise.all(['app', 'lib', 'public', 'next.config.ts', 'proxy.ts', 'tsconfig.json', 'package.json', 'package-lock.json']
      .map(path => cp(join(checkout, path), join(app, path), { recursive: true })));
    await symlink(join(checkout, 'node_modules'), join(app, 'node_modules'), 'dir');
    return { app, directory, cleanup };
  } catch (error) { await cleanup(); throw error; }
}

export function isolatedEnv(env: Partial<NodeJS.ProcessEnv> = {}): NodeJS.ProcessEnv {
  return { ...process.env, NEXT_TELEMETRY_DISABLED: '1', DOBROVINKY_READER_PRIMARY_URL: '', DOBROVINKY_READER_TOKEN: '',
    DOBROVINKY_HOSTED_READER_VERIFIED: '', DOBROVINKY_LOCAL_DB: '', DOBROVINKY_LOCAL_FIXTURE_TIME: '',
    DOBROVINKY_CURSOR_SECRET: '', DOBROVINKY_REFRESH_SECRET: '', DOBROVINKY_REFRESH_URL: '',
    DOBROVINKY_LOCAL_MEDIA_DIR: '', DOBROVINKY_LOCAL_MEDIA_MANIFEST_ORIGIN: '', ...env };
}

export function nextProcess(cwd: string, args: string[], env: Partial<NodeJS.ProcessEnv> = {}) {
  return spawn(process.execPath, [next, ...args], { cwd, env: isolatedEnv(env), stdio: 'inherit' });
}

export function processExit(child: ChildProcess) {
  return new Promise<number>((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve(code ?? (signal === 'SIGTERM' ? 0 : 1)));
  });
}

export async function startMobileTestServer(app: string, port: number, env: Partial<NodeJS.ProcessEnv>) {
  const child = nextProcess(app, ['start', '--hostname', '127.0.0.1', '--port', String(port)], env);
  let closed = false;
  const exit = processExit(child).finally(() => { closed = true; });
  const stop = async () => { if (!closed) child.kill('SIGTERM'); await exit; };
  const url = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; i < 120 && !closed; i++) {
      const response = await fetch(`${url}/robots.txt`, { signal: AbortSignal.timeout(2000) }).catch(() => null);
      if (response?.ok && (await response.text()).includes('Disallow: /')) return { url, stop, exit };
      await setTimeout(500);
    }
    throw new Error('Local Next server did not start');
  } catch (error) { await stop(); throw error; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void (async () => {
    const workspace = await copyForMobileTest();
    try {
      const db = join(workspace.directory, 'visual.sqlite');
      await makeMobileFixture(db, 'visual');
      if (await processExit(nextProcess(workspace.app, ['build', '--webpack'])) !== 0) throw new Error('Isolated fixture build failed');
      const port = Number(process.argv[2]);
      const server = await startMobileTestServer(workspace.app, port, { DOBROVINKY_LOCAL_DB: db,
        DOBROVINKY_LOCAL_FIXTURE_TIME: String(fixtureTime), DOBROVINKY_CURSOR_SECRET: randomBytes(32).toString('base64url') });
      process.once('SIGTERM', () => { void server.stop(); });
      process.once('SIGINT', () => { void server.stop(); });
      process.exitCode = await server.exit;
    } finally { await workspace.cleanup(); }
  })();
}
