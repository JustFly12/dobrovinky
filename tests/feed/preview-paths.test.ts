import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('reader failure retry links', () => {
  it('keeps safe retry paths under the preview prefix', async () => {
    vi.stubEnv('DOBROVINKY_BUILD_BASE_PATH', '/dobrovinky');
    const { readerFailure } = await import('../../lib/web/http');
    const response = readerFailure(503, '/kategorie/veda', 'GET');
    expect(await response.text()).toContain('href="/dobrovinky/kategorie/veda"');
  });

  it('falls back to the prefixed home for external or injected retry values', async () => {
    vi.stubEnv('DOBROVINKY_BUILD_BASE_PATH', '/dobrovinky');
    const { readerFailure } = await import('../../lib/web/http');
    for (const invalid of ['//example.org', '/\\example.org', '/dobrovinky/kategorie/veda', '/clanek/valid?x=1', '/clanek/<script>']) {
      expect(await readerFailure(400, invalid, 'GET').text()).toContain('href="/dobrovinky/"');
    }
  });

  it('preserves a root retry path by default', async () => {
    vi.stubEnv('DOBROVINKY_BUILD_BASE_PATH', '');
    const { readerFailure } = await import('../../lib/web/http');
    expect(await readerFailure(409, '/', 'GET').text()).toContain('href="/"');
  });
});
