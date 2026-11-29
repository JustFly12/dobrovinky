import { expect, test } from '@playwright/test';

test('readers can browse and open images without signing in', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.getByText('Ukázkový obsah', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Heslo')).toHaveCount(0);
  const imageSrc = await page.locator('[data-story] img').first().getAttribute('src');
  const image = await request.get(imageSrc!);
  expect(image.status()).toBe(200);
  expect(image.headers()['content-type']).toContain('image/');
  await page.goto('/clanek/demo-02');
  await expect(page.getByText('Jazyk článku:')).toBeVisible();
  expect((await page.context().cookies()).some(cookie => cookie.name === 'dobrovinky_access')).toBe(false);
});

test('robots exclusion and canonical redirects remain', async ({ request }) => {
  const robots = await request.get('/robots.txt');
  expect(await robots.text()).toContain('Disallow: /');
  const response = await request.get('/clanek/demo-02/?story=1', { maxRedirects: 0 });
  expect(response.status()).toBe(308);
  expect(response.headers()['x-robots-tag']).toContain('noindex');
  expect(new URL(response.headers().location, response.url()).pathname).toBe('/clanek/demo-02');
});
