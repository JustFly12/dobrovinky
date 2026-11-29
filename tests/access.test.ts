import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createMigrator } from '../lib/db/migrator';
import { proxy } from '../proxy';

it('allows anonymous page and image requests with a migrated primary and no access cookie', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'dobrovinky-access-'));
  const filename = join(directory, 'reader.sqlite');
  const migrator = createMigrator({ kind: 'local', filename });
  try { await migrator.migrate(); } finally { migrator.close(); }
  vi.stubEnv('DOBROVINKY_LOCAL_DB', filename);
  vi.stubEnv('DOBROVINKY_CURSOR_SECRET', randomBytes(32).toString('base64url'));
  vi.stubEnv('DOBROVINKY_READER_PRIMARY_URL', '');
  vi.stubEnv('DOBROVINKY_READER_TOKEN', '');
  try {
    for (const path of ['/', '/clanek/demo-02', '/demo-images/example.webp']) {
      const response = await proxy(new NextRequest(`http://localhost:3000${path}`));
      expect(response.headers.get('x-middleware-next')).toBe('1');
      expect(response.headers.get('set-cookie')).toBeNull();
      expect(response.headers.get('x-robots-tag')).toContain('noindex');
    }
  } finally {
    vi.unstubAllEnvs();
    rmSync(directory, { recursive: true, force: true });
  }
});
