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

test('every demo story shows its full preview without placeholder reservations', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('[data-slot]')).toHaveCount(0);
  const stories = page.locator('[data-story]');
  await expect(stories.locator('[data-perex]')).toHaveCount(43);
  await expect(stories.first().locator('[data-perex]')).toHaveText('Fiktivní příběh o pozorování ptáků připomíná, jak mnoho se dá objevit při pomalé procházce.');
  await expect(stories.first().locator('h2')).toHaveText('Ukázka: Klidné ráno mezi ptáky');
  await expect(stories.nth(1).locator('[data-perex]')).toHaveText('Smyšlená procházka lesem ukazuje proměny světla během dne.');
  await expect(stories.nth(2).locator('h2')).toHaveText('Ukázka: Barvy peří');
  await expect(stories.nth(2).locator('[data-perex]')).toHaveText('Fiktivní pozorování přibližuje barvy, kterých si při běžné procházce nemusíme všimnout.');
});

test('unpaired previews describe their subjects and match the detail page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const previews = await page.locator('[data-story] [data-perex]').allTextContents();
  expect(previews.join(' ')).not.toMatch(/rozvržení článku|vyzkoušení karet|ukázkovém přehledu|ověření vzhledu titulku|ukázkový úvod doplňuje|vzorový příspěvek/i);
  const card = page.locator('[data-story]').filter({ has: page.locator('a[href="/clanek/demo-05"]') });
  const preview = await card.locator('[data-perex]').textContent();
  await card.locator('h2 a').click();
  await expect(page).toHaveURL(/\/clanek\/demo-05$/);
  await expect(page.locator('main [data-perex]')).toHaveText(preview!);
});
