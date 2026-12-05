import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { createMigrator } from '../../lib/db/migrator';

const command = ['ops/hetzner/worker-entrypoint.sh', 'sqlite-wal-anchor', '--file'];
const options = {
  env: { PATH: process.env.PATH, NODE_ENV: 'test' as const, DOBROVINKY_MAINTENANCE_DB: '/unused.sqlite' },
};

it.each(['SIGINT', 'SIGTERM'] as const)('keeps WAL sidecars available across idle writers and closes normally on %s', async signal => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'dobrovinky-anchor-')));
  const file = join(dir, 'fixture.sqlite');
  let child: ReturnType<typeof spawn> | undefined;
  let closed: Promise<unknown[]> | undefined;
  try {
    const migrator = createMigrator({ kind: 'local', filename: file });
    try { await migrator.migrate(); } finally { migrator.close(); }
    expect(existsSync(file + '-wal')).toBe(false);

    const anchor = spawn('sh', [...command, file], { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
    child = anchor;
    closed = once(anchor, 'close');
    let stderr = '';
    anchor.stderr.on('data', chunk => { stderr += String(chunk); });
    const output = once(anchor.stdout, 'data', { signal: AbortSignal.timeout(4_000) });
    const ready = await Promise.race([output, closed.then(() => [])]);
    expect(String(ready[0] ?? ''), stderr).toMatch(/SQLite WAL anchor ready/);
    expect(existsSync(file + '-wal')).toBe(true);
    expect(existsSync(file + '-shm')).toBe(true);

    const writer = new DatabaseSync(file);
    try {
      writer.exec('UPDATE public_state SET revision = 2 WHERE singleton = 1');
      expect(writer.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()?.busy).toBe(0);
    } finally { writer.close(); }

    expect(existsSync(file + '-wal')).toBe(true);
    const reader = new DatabaseSync(file, { readOnly: true });
    try {
      expect(reader.prepare('SELECT revision FROM public_state WHERE singleton = 1').get()?.revision).toBe(2);
    } finally { reader.close(); }

    expect(anchor.kill(signal)).toBe(true);
    await expect(closed).resolves.toEqual([0, null]);

    const laterWriter = new DatabaseSync(file);
    try { laterWriter.exec('UPDATE public_state SET revision = 3 WHERE singleton = 1'); }
    finally { laterWriter.close(); }
    expect(existsSync(file + '-wal')).toBe(false);
    expect(existsSync(file + '-shm')).toBe(false);
  } finally {
    child?.kill('SIGKILL');
    await closed;
    rmSync(dir, { recursive: true, force: true });
  }
}, 10_000);

it('rejects absent files, symlinks, and DELETE-mode databases before readiness', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'dobrovinky-anchor-')));
  const missing = join(dir, 'missing.sqlite');
  const file = join(dir, 'delete.sqlite');
  const alias = join(dir, 'alias.sqlite');
  try {
    const db = new DatabaseSync(file);
    try { db.exec('CREATE TABLE fixture (id INTEGER PRIMARY KEY)'); } finally { db.close(); }
    symlinkSync(file, alias);
    for (const [path, error] of [[missing, /existing SQLite file/], [alias, /canonical path/], [file, /WAL mode/]] as const) {
      const result = spawnSync('sh', [...command, path], { ...options, encoding: 'utf8', timeout: 4_000 });
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toMatch(error);
    }
    expect(existsSync(missing)).toBe(false);
    const reader = new DatabaseSync(file, { readOnly: true });
    try { expect(reader.prepare('PRAGMA journal_mode').get()?.journal_mode).toBe('delete'); }
    finally { reader.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 15_000);
