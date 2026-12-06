import { expect, test } from '@playwright/test';

for (const width of [360, 375, 390, 412, 430]) {
  test(`shell geometry and navigation at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    const header = page.getByRole('banner');
    const menu = page.getByRole('button', { name: 'Otevřít hlavní menu' });
    await expect(header).toBeVisible();
    await expect(header).toHaveCSS('position', 'fixed');
    await expect(header).toHaveCSS('height', '56px');
    expect(await header.boundingBox()).toMatchObject({ x: 0, y: 0, width, height: 56 });
    expect(await menu.boundingBox()).toMatchObject({ x: 8, y: 12, width: 32, height: 32 });
    const brand = header.getByRole('link', { name: 'Dobrovinky — úvod' });
    expect(await brand.boundingBox()).toMatchObject({ x: 48, y: 16, width: 126, height: 24 });
    await expect(header).toHaveText('Dobrovinky');
    await expect(brand).toHaveCSS('color', 'rgb(0, 0, 0)');
    await expect(brand.getByText('in', { exact: true })).toHaveCSS('color', 'rgb(204, 0, 0)');
    await expect(header).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await page.screenshot({ path: testInfo.outputPath('home.png') });
    await menu.click();
    const nav = page.getByRole('navigation', { name: 'Hlavní menu' });
    await expect(nav).toBeVisible();
    expect(await nav.boundingBox()).toMatchObject({ x: 0, y: 56, width, height: 788 });
    const first = nav.getByRole('link', { name: 'Dobrovinky' });
    const row = first.locator('..');
    expect(await row.boundingBox()).toMatchObject({ x: 12, y: 72, width: width - 24, height: 46 });
    await expect(nav).toHaveCSS('background-color', 'rgb(250, 250, 250)');
    await expect(row).toHaveCSS('border-bottom-color', 'rgb(240, 240, 240)');
    await expect(first).toHaveCSS('font-size', '16px');
    await page.screenshot({ path: testInfo.outputPath('menu.png') });
    const branch = page.getByRole('button', { name: 'Rozbalit Příroda' });
    await branch.click();
    await expect(page.getByRole('button', { name: 'Sbalit Příroda' })).toHaveAttribute('aria-expanded', 'true');
    const child = nav.getByRole('link', { name: 'Zvířata' });
    await expect(child).toBeVisible();
    await expect(child).toHaveCSS('color', 'rgb(0, 0, 0)');
    const childRow = await child.locator('..').boundingBox();
    expect(childRow).toMatchObject({ x: 20, width: width - 40, height: 44 });
    await page.keyboard.press('Escape');
    await expect(nav).toBeHidden();
    await expect(page.getByRole('button', { name: 'Otevřít hlavní menu' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(nav).toBeVisible();
    await nav.getByRole('link', { name: 'Příroda', exact: true }).click();
    await expect(page).toHaveURL(/\/kategorie\/priroda$/);
    await expect(page.getByRole('heading', { name: 'Příroda', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Příroda', exact: true })).toBeFocused();
    await expect(nav).toBeHidden();
    const footerLink = page.getByRole('navigation', { name: 'Kategorie v zápatí' }).getByRole('link', { name: 'Příroda' });
    const footerGrid = page.getByRole('navigation', { name: 'Kategorie v zápatí' });
    expect((await footerGrid.boundingBox())?.height).toBe(324);
    expect((await page.locator('[data-copyright]').boundingBox())?.height).toBe(60);
    expect((await page.getByRole('region', { name: 'O Dobrovinkách' }).boundingBox())?.height).toBe(177);
    await expect(page.getByRole('region', { name: 'Témata' })).toBeVisible();
    const topics = page.getByRole('region', { name: 'Témata' });
    const column = topics.getByRole('heading', { name: 'Příroda a svět' }).locator('..');
    const columnBox = await column.boundingBox();
    expect(columnBox?.width).toBeCloseTo((width - 32) * 0.47, 0);
    const secondColumn = await topics.getByRole('heading', { name: 'Objevování' }).locator('..').boundingBox();
    expect(secondColumn?.width).toBeCloseTo((width - 32) * 0.47, 0);
    expect(secondColumn!.x + secondColumn!.width).toBeCloseTo(width - 16, 0);
    const topicsBox = await topics.boundingBox();
    const legalBox = await page.getByRole('region', { name: 'O Dobrovinkách' }).boundingBox();
    const footerTop = (await page.locator('footer').boundingBox())!.y;
    console.log('footer geometry', width, JSON.stringify({ column: columnBox!.width, topicsTop: topicsBox!.y - footerTop, topicsHeight: topicsBox!.height, legalTop: legalBox!.y - footerTop }));
    const links = column.getByRole('link');
    const firstTopic = await links.nth(0).boundingBox();
    const secondTopic = await links.nth(1).boundingBox();
    expect(firstTopic?.height).toBe(20);
    expect(secondTopic!.y - firstTopic!.y).toBe(28);
    const group = topics.getByRole('heading', { name: 'Další témata' }).locator('..');
    const rows = await group.getByRole('link').evaluateAll(els => [...new Set(els.map(el => el.getBoundingClientRect().top))].sort((a, b) => a - b));
    expect(rows.length).toBeGreaterThan(1);
    expect(rows[1] - rows[0]).toBe(33);
    const footerBox = await footerLink.boundingBox();
    expect(footerBox?.x).toBe(12);
    expect(footerBox?.height).toBe(36);
    expect(footerBox?.width).toBeCloseTo((width - 56) / 3, 0);
    await expect(footerLink).toHaveCSS('color', 'rgb(204, 0, 0)');
    await expect(footerLink).toHaveCSS('font-size', '15px');
  });
}

test('font metrics use loaded open substitutes', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Otevřít hlavní menu' })).toBeEnabled();
  const metrics = await page.evaluate(async () => {
    const sample = 'Příliš žluťoučký kůň úpěl ďábelské ódy';
    const ctx = document.createElement('canvas').getContext('2d')!;
    const result = [];
    for (const size of [14, 15, 16]) for (const weight of [400, 700]) {
      const font = `${weight} ${size}px Arimo`;
      await document.fonts.load(font, sample);
      ctx.font = font; const actual = ctx.measureText(sample);
      ctx.font = `${weight} ${size}px Arial`; const fallback = ctx.measureText(sample);
      result.push({size, weight, actual: [actual.width, actual.actualBoundingBoxAscent, actual.actualBoundingBoxDescent], fallback: [fallback.width, fallback.actualBoundingBoxAscent, fallback.actualBoundingBoxDescent]});
    }
    return { faces: Array.from(document.fonts).filter(f => f.family === 'Arimo' && f.status === 'loaded').length, result };
  });
  console.log('Czech UI calibration:', JSON.stringify(metrics));
  expect(metrics.faces).toBeGreaterThan(0);
  for (const row of metrics.result) {
    expect(Math.abs(row.actual[0] - row.fallback[0])).toBeLessThanOrEqual(0.1);
    expect(Math.abs(row.actual[1] - row.fallback[1])).toBeLessThanOrEqual(1.1);
    expect(Math.abs(row.actual[2] - row.fallback[2])).toBeLessThanOrEqual(0.1);
  }
  await page.evaluate(() => {
    const sample = document.createElement('div');
    sample.id = 'font-calibration';
    sample.style.cssText = 'position:fixed;z-index:99;top:0;left:0;width:360px;background:#fafafa;color:#000;font-family:Arimo';
    sample.innerHTML = '<div style="height:45px;padding-left:20px;font-size:16px;line-height:44px;font-weight:700">Hlavní stránka</div><div style="height:45px;padding-left:20px;font-size:16px;line-height:44px;color:#c00">Kultura</div><div style="height:36px;padding-left:12px;font-size:15px;line-height:36px;color:#c00">Kultura</div><div style="height:20px;padding-left:16px;font-size:14px;line-height:20px">Recepty</div>';
    document.body.append(sample);
  });
  await page.locator('#font-calibration').screenshot({path: testInfo.outputPath('font-calibration.png')});
});

for (const width of [360, 375, 390, 412, 430]) {
 test(`menu traps focus and scrolls without moving the page at ${width}px`, async ({ page }) => {
  await page.setViewportSize({width, height: 400});
  await page.goto('/');
  const trigger = page.getByRole('button', { name: 'Otevřít hlavní menu' });
  await expect(trigger).toBeEnabled();
  await page.evaluate(() => window.scrollTo(0, 200));
  await trigger.click();
  const nav = page.getByRole('navigation', { name: 'Hlavní menu' });
  await expect(page.locator('main')).toHaveAttribute('inert', '');
  await expect(page.locator('footer')).toHaveAttribute('inert', '');
  await page.keyboard.press('Shift+Tab');
  await expect(nav.locator('a').last()).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Zavřít hlavní menu' })).toBeFocused();
  await nav.hover();
  await page.mouse.wheel(0, 700);
  await expect.poll(() => nav.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(200);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(page.locator('main')).not.toHaveAttribute('inert', '');
  expect(await page.evaluate(() => window.scrollY)).toBe(200);
 });
}

 test('child and home actions open real content and dismiss the menu', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Otevřít hlavní menu' }).click();
  await page.getByRole('button', { name: 'Rozbalit Příroda' }).click();
  await page.getByRole('navigation', { name: 'Hlavní menu' }).getByRole('link', { name: 'Zvířata' }).click();
  await expect(page.getByRole('heading', { name: 'Zvířata' })).toBeFocused();
  await page.getByRole('button', { name: 'Otevřít hlavní menu' }).click();
  await page.getByRole('link', { name: 'Dobrovinky — úvod' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.locator('[data-story]').first()).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Hlavní menu' })).toBeHidden();
 });
