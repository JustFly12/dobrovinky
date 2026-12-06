import { expect, test } from '@playwright/test';

test('home presents distinct labelled demo stories', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Ukázkový obsah', { exact: true })).toBeVisible();
  const heading = page.getByRole('heading', { name: 'Dobrovinky', exact: true, level: 1 });
  expect(await heading.boundingBox()).toMatchObject({ width: 1, height: 1 });
  const stories = page.locator('[data-story]');
  await expect(stories).toHaveCount(43);
  const images = await stories.locator('img').evaluateAll(items => items.map(item => item.getAttribute('src')));
  expect(new Set(images).size).toBe(43);
  await expect(stories.first().getByRole('link').first()).toHaveAttribute('href', /^\/clanek\//);
});

test('only the lead story shows a preview on the homepage', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('[data-slot]')).toHaveCount(0);
  const stories = page.locator('[data-story]');
  await expect(stories.locator('[data-perex]')).toHaveCount(1);
  await expect(stories.first().locator('[data-perex]')).toHaveText('Fiktivní příběh o pozorování ptáků připomíná, jak mnoho se dá objevit při pomalé procházce.');
  await expect(stories.first().locator('h2')).toHaveText('Ukázka: Klidné ráno mezi ptáky');
  const compact = stories.nth(2);
  await expect(compact).toHaveText('Ukázka: Barvy peříIlustrační foto');
  const image = compact.getByRole('img');
  await expect(image).toBeVisible();
  await expect(image).toHaveAccessibleDescription('Ilustrační foto');
  const description = compact.getByText('Ilustrační foto', { exact: true }).locator('..');
  expect(await description.boundingBox()).toMatchObject({ width: 1, height: 1 });
});

test('a compact card opens the full article with its preview', async ({ page }) => {
  await page.goto('/');
  const card = page.locator('[data-story]').filter({ has: page.locator('a[href="/clanek/demo-05"]') });
  await expect(card.locator('[data-perex]')).toHaveCount(0);
  await card.locator('h2 a').click();
  await expect(page).toHaveURL(/\/clanek\/demo-05$/);
  await expect(page.locator('main [data-perex]')).toBeVisible();
});
