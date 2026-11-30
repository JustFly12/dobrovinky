import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { createMigrator } from '../lib/db/migrator';

const offlineTransport = 'data:text/javascript,' + encodeURIComponent(`
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    if (new URL(request.url).origin === 'https://writer.invalid' &&
        request.headers.get('authorization') === 'Bearer fixture-writer') {
      process.stderr.write('fixture writer transport reached\\n');
    } else {
      process.stderr.write('unexpected fixture transport\\n');
    }
    return new Response('fixture provider refused fixture-writer', { status: 401 });
  };
`);

function tick(args: string[], settings: Record<string, string | undefined> = {}) {
  const { PATH, SystemRoot } = process.env;
  return spawnSync(process.execPath, ['--import', offlineTransport, '--import', 'tsx',
    'worker/index.mjs', ...args], {
    env: { PATH, SystemRoot, NODE_ENV: 'test', ...settings }, encoding: 'utf8', timeout: 5000,
  });
}

describe('worker CLI', () => {
  it('prints local ingestion commands without starting a worker', () => {
    const output = execFileSync(process.execPath, ['worker/index.mjs'], { encoding: 'utf8' });
    expect(output).toContain('ingestion-seed|ingestion-tick');
  });

  it('runs the local tick without seeding or reauthorizing sources', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dobrovinky-worker-cli-'));
    const filename = join(dir, 'fixture.sqlite');
    try {
      const migrator = createMigrator({ kind: 'local', filename });
      try { await migrator.migrate(); } finally { migrator.close(); }
      const result = tick(['ingestion-tick', '--file', filename]);
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout)).toMatchObject({ status: 'ran', polled: 0 });
      const db = new DatabaseSync(filename, { readOnly: true });
      try {
        expect(db.prepare('SELECT count(*) AS sources FROM source').get()).toMatchObject({ sources: 0 });
      } finally { db.close(); }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it.each([
    ['reader-only settings', { DOBROVINKY_READER_PRIMARY_URL: 'https://reader.invalid', DOBROVINKY_READER_TOKEN: 'fixture-reader' }],
    ['only a primary URL', { DOBROVINKY_WRITER_PRIMARY_URL: 'https://writer.invalid' }],
    ['an empty writer token', { DOBROVINKY_WRITER_PRIMARY_URL: 'https://writer.invalid', DOBROVINKY_WRITER_TOKEN: '  ' }],
    ['a credential-bearing URL', { DOBROVINKY_WRITER_PRIMARY_URL: 'https://fixture-embedded@writer.invalid', DOBROVINKY_WRITER_TOKEN: 'fixture-writer' }],
    ['a non-TLS URL', { DOBROVINKY_WRITER_PRIMARY_URL: 'http://writer.invalid', DOBROVINKY_WRITER_TOKEN: 'fixture-writer' }],
  ])('refuses hosted ingestion with %s before attempting a connection', (_label, settings) => {
    const result = tick(['ingestion-tick', '--hosted'], settings);
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('Invalid hosted ingestion configuration');
    expect(result.stderr).not.toMatch(/transport|fixture-(?:embedded|writer|reader)|writer\.invalid/);
  });

  const writerSettings = { DOBROVINKY_WRITER_PRIMARY_URL: 'libsql://writer.invalid', DOBROVINKY_WRITER_TOKEN: 'fixture-writer' };

  it.each([
    ['source seed', ['ingestion-seed', '--hosted']],
    ['local file', ['ingestion-tick', '--hosted', '--file', 'unused.sqlite']],
  ])('rejects hosted mode with a %s before opening the writer', (_label, args) => {
    const result = tick(args, writerSettings);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Invalid hosted ingestion configuration');
    expect(result.stderr).not.toContain('transport');
  });

  it('attempts the configured hosted transaction and redacts provider failures without a local fallback', () => {
    const result = tick(['ingestion-tick', '--hosted'], {
      ...writerSettings, DOBROVINKY_LOCAL_DB: 'should-not-open.sqlite',
      DOBROVINKY_READER_PRIMARY_URL: 'https://reader.invalid', DOBROVINKY_READER_TOKEN: 'fixture-reader',
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('fixture writer transport reached');
    expect(result.stderr).toContain('Worker failed');
    expect(result.stderr).not.toMatch(/fixture-writer|writer\.invalid|should-not-open|unexpected fixture transport/);
  });
});
