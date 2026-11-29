import { expect, test } from '@playwright/test';

const privateResponse = (headers: Record<string, string>) => {
  expect(headers['cache-control']).toContain('private');
  expect(headers['cache-control']).toContain('no-store');
  expect(headers['x-robots-tag']).toContain('noindex');
};

test('invalid cursors are rejected before a cached home or category can render', async ({ request }) => {
  for (const path of ['/?cursor=invalid', '/?cursor=', '/?cursor=one&cursor=two', '/kategorie/priroda?cursor=invalid']) {
    const response = await request.get(path);
    expect(response.status()).toBe(400);
    privateResponse(response.headers());
    expect(await response.text()).not.toContain('Klidné ráno mezi ptáky');
  }
});

test('database-backed text routes are private and unavailable stories stay 404', async ({ request }) => {
  for (const [path, status] of [['/', 200], ['/kategorie/priroda', 200], ['/clanek/demo-02', 200], ['/clanek/preklad-selhal', 404]]) {
    const response = await request.get(String(path));
    expect(response.status()).toBe(status);
    privateResponse(response.headers());
  }
});
