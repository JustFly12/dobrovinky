import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('category filters fixtures and provides an honest empty state', async ({ page }) => {
  await page.goto('/kategorie/zvirata');
  await expect(page.locator('[data-story]')).not.toHaveCount(0);
  await expect(page.locator('[data-story][data-category]:not([data-category="zvirata"])')).toHaveCount(0);
  await page.goto('/kategorie/veda');
  await expect(page.getByText('V této rubrice zatím nejsou žádné články.')).toBeVisible();
});

for (const width of [360, 375, 390, 412, 430]) {
  test(`feed geometry remains stable without loaded images at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.route('**/demo-images/**', route => route.abort());
    await page.goto('/');
    const measure = () => page.locator('[data-story]').first().evaluate(element => {
      const image = element.querySelector('img')!.getBoundingClientRect();
      const next = element.nextElementSibling!.getBoundingClientRect();
      return { x: image.x, width: image.width, height: image.height, nextY: next.y };
    });
    const unloaded = await measure();
    expect(unloaded.x).toBe(0);
    expect(unloaded.width).toBe(width);
    expect(unloaded.height).toBeCloseTo(width * 2 / 3, 1);
    await page.unrouteAll();
    await page.reload();
    await page.locator('[data-story] img').first().evaluate((image: HTMLImageElement) => image.decode());
    const loaded = await measure();
    expect(loaded).toEqual(unloaded);
    const thumb = await page.locator('[data-variant="right"] img').first().boundingBox();
    expect(thumb!.width).toBe(95);
    expect(thumb!.height).toBeCloseTo(62.9, 1);
    await page.goto('/kategorie/zvirata');
    const categoryImage = await page.locator('[data-variant="categoryLead"] img').boundingBox();
    expect(categoryImage!.width).toBe(width);
    expect(categoryImage!.height).toBeCloseTo(width * 9 / 16, 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

for (const width of [360, 375, 390, 412, 430]) {
  test(`the lead preview wraps and no placeholder gaps remain at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await expect(page.locator('[data-slot]')).toHaveCount(0);
    await expect(page.getByText('Prostor pro příjemné čtení')).toHaveCount(0);
    const stories = page.locator('[data-story]');
    await expect(stories.locator('[data-perex]')).toHaveCount(1);
    const previews = await stories.locator('[data-perex]').evaluateAll(items => items.map(item => {
      const box = item.getBoundingClientRect(), css = getComputedStyle(item);
      return { text: item.textContent?.trim(), width: box.width, height: box.height, scrollHeight: item.scrollHeight, lineHeight: css.lineHeight, overflow: css.overflow, clamp: css.webkitLineClamp };
    }));
    expect(previews.every(item => item.text && item.width > 0 && item.height > 0 && item.scrollHeight <= item.height + 1 && item.overflow === 'visible' && (item.clamp === 'none' || item.clamp === ''))).toBe(true);
    const rows = page.locator('[data-timeline] [data-story]');
    const first = await rows.nth(0).boundingBox(), second = await rows.nth(1).boundingBox();
    expect(second!.y - (first!.y + first!.height)).toBeCloseTo(0, 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.goto('/kategorie/priroda');
    await expect(page.locator('[data-slot]')).toHaveCount(0);
    const categoryStories = page.locator('[data-story]');
    expect(await categoryStories.count()).toBeGreaterThan(1);
    expect(await categoryStories.locator('[data-perex]').count()).toBe(await categoryStories.count());
    const thumbs = await page.locator('[data-category-list] [data-story] img').evaluateAll(images => images.map(img => img.getBoundingClientRect().x));
    expect(thumbs.every(x => x === 12)).toBe(true);
    const listGap = await page.locator('[data-category-list]').evaluate(el => el.nextElementSibling!.getBoundingClientRect().top - el.getBoundingClientRect().bottom);
    expect(listGap).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}
