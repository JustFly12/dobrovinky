import { expect, test, type Page } from '@playwright/test';
import reference from '../docs/reference/component-measurements.json';

const screenshotStyle = 'nextjs-portal { visibility: hidden !important; }';
const widths = [360, 375, 390, 412, 430] as const;

async function ready(page: Page) {
  const header = page.getByRole('banner');
  await expect(header).toHaveCSS('position', 'fixed');
  await expect(header).toHaveCSS('height', '56px');
  for (const image of await page.locator('img').all()) {
    await image.scrollIntoViewIfNeeded();
    await image.evaluate((element: HTMLImageElement) => element.decode());
  }
  await page.evaluate(async () => {
    window.scrollTo(0, 0);
    await document.fonts.ready;
    await Promise.all(Array.from(document.images, async image => {
      // Force lazy images to load before full-page capture without scrolling.
      image.loading = 'eager';
      await image.decode();
    }));
  });
}

for (const width of widths) {
  test(`@visual mobile reference geometry and own snapshots ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await ready(page);
    const spec = reference.widths[String(width) as '360' | '375' | '390' | '412' | '430'].menu.initial.parts;
    for (const [locator, expected] of [
      [page.getByRole('banner'), spec.header],
      [page.getByRole('button', { name: 'Otevřít hlavní menu' }), spec.menuButton],
    ] as const) {
      const box = await locator.boundingBox();
      expect(box).not.toBeNull();
      for (const [actual, value] of [[box!.x, expected.box[0]], [box!.y, expected.box[1]], [box!.width, expected.box[2]], [box!.height, expected.box[3]]]) {
        expect(Math.abs(actual - value)).toBeLessThanOrEqual(1);
      }
    }
    await expect(page.getByRole('banner')).toHaveCSS('background-color', spec.header.background);
    await expect(page.getByRole('banner')).toHaveCSS('font-size', spec.header.size);
    await expect(page.getByRole('banner')).toHaveCSS('line-height', spec.header.line);
    await expect(page.getByRole('banner')).toHaveCSS('color', spec.header.color);
    expect(await page.screenshot({ fullPage: true, animations: 'disabled', style: screenshotStyle })).toMatchSnapshot(['t206-mobile', `home-${width}.png`]);
    expect(await page.locator('[data-story][data-variant="right"]').first().screenshot({ animations: 'disabled', style: screenshotStyle })).toMatchSnapshot(['t206-mobile', `card-${width}.png`]);
    expect(await page.locator('[data-joke-card]').first().screenshot({ animations: 'disabled', style: screenshotStyle })).toMatchSnapshot(['t206-mobile', `joke-${width}.png`]);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('button', { name: 'Otevřít hlavní menu' }).click();
    expect(await page.screenshot({ animations: 'disabled', style: screenshotStyle })).toMatchSnapshot(['t206-mobile', `menu-${width}.png`]);
    await page.goto('/kategorie/priroda');
    await ready(page);
    expect(await page.screenshot({ fullPage: true, animations: 'disabled', style: screenshotStyle })).toMatchSnapshot(['t206-mobile', `category-${width}.png`]);
    await page.goto('/clanek/demo-02');
    await ready(page);
    expect(await page.screenshot({ fullPage: true, animations: 'disabled', style: screenshotStyle })).toMatchSnapshot(['t206-mobile', `article-${width}.png`]);
  });
}

// Local-only reference capture remains ignored and is never copied into the app.
test('@visual local reference transplant: ordinary menu row at 360', async ({ page }) => {
  const { existsSync } = await import('node:fs');
  const { default: sharp } = await import('sharp');
  const referencePath = 'reference-captures/fresh-menu-360.png';
  test.skip(!existsSync(referencePath), 'Ignored local reference capture is unavailable');
  await page.setViewportSize({ width: 360, height: 844 });
  await page.goto('/');
  await ready(page);
  await page.getByRole('button', { name: 'Otevřít hlavní menu' }).click();
  const row = page.getByRole('navigation', { name: 'Hlavní menu' }).locator('li').nth(2).locator('div').first();
  // Match reference label only in this browser session; never modify application assets.
  await row.locator('a').evaluate(element => { element.textContent = 'Moje sledované'; });
  const actual = await sharp(await row.screenshot({ animations: 'disabled', style: screenshotStyle })).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const expected = await sharp(referencePath).extract({ left: 12, top: 118, width: 336, height: 45 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  expect([actual.info.width, actual.info.height]).toEqual([336, 45]);
  let full = 0, masked = 0, eligible = 0;
  for (let y = 0; y < 45; y++) for (let x = 0; x < 336; x++) {
    const i = (y * 336 + x) * 4;
    // A 30/255 per-channel tolerance reduces anti-aliasing sensitivity.
    const differs = [0, 1, 2].some(c => Math.abs(actual.data[i + c] - expected.data[i + c]) > 30);
    if (differs) full++;
    // Mask only label ink to allow the explicitly approved Trivia -> Arimo substitute.
    const label = x >= 8 && x < 135 && y >= 10 && y < 35;
    if (!label) { eligible++; if (differs) masked++; }
  }
  console.log(`transplant row: full ${(100 * full / (336 * 45)).toFixed(3)}%, text-masked ${(100 * masked / eligible).toFixed(3)}%`);
  expect(full / (336 * 45)).toBeLessThanOrEqual(0.015);
  expect(masked / eligible).toBeLessThanOrEqual(0.015);
});

test('@visual bundled serif fallback is declared and loaded', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 844 });
  await page.goto('/');
  await ready(page);
  const result = await page.evaluate(async () => {
    const sample = 'Příliš žluťoučký kůň';
    const faces = await document.fonts.load('400 18px Gelasio', sample);
    return { loaded: faces.length > 0 && faces.every(face => face.status === 'loaded'), stack: getComputedStyle(document.querySelector('[data-story] h2')!).fontFamily };
  });
  expect(result.loaded).toBe(true);
  expect(result.stack).toMatch(/Georgia.*Gelasio.*serif/i);
  await page.goto('/kategorie/priroda'); await ready(page);
  await expect(page.locator('main')).toHaveCSS('font-family', /Georgia.*Gelasio.*serif/i);
  await page.goto('/clanek/demo-02'); await ready(page);
  await expect(page.locator('article h1')).toHaveCSS('font-family', /Gelasio.*Georgia.*serif/i);
});

for (const width of widths) {
  test(`@visual retained reference primitives ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const ref = reference.widths[String(width) as '360' | '375' | '390' | '412' | '430'];
    const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(1);
    const box = async (locator: import('@playwright/test').Locator, values: number[], dimensions: number[]) => {
      const b = await locator.boundingBox(); expect(b).not.toBeNull();
      const actual = [b!.x, b!.y, b!.width, b!.height];
      for (const i of dimensions) near(actual[i], values[i]);
    };
    const type = async (locator: import('@playwright/test').Locator, spec: { size: string; line: string; weight: string; color: string }) => {
      await expect(locator).toHaveCSS('font-size', spec.size);
      await expect(locator).toHaveCSS('line-height', spec.line);
      await expect(locator).toHaveCSS('font-weight', spec.weight);
      await expect(locator).toHaveCSS('color', spec.color);
    };
    await page.goto('/'); await ready(page);
    const home = ref.home.parts;
    const lead = page.locator('[data-variant="lead"]').first();
    await box(lead.locator('h2'), home.leadHeadline.box, [0, 2]);
    await type(lead.locator('h2 a'), home.leadHeadline);
    await box(lead.locator('img'), home.leadImage.box, [0, 2, 3]);
    const card = page.locator('[data-variant="right"]').first();
    await box(card.locator('img'), home.compactThumbnail.box, [0, 2, 3]);
    await box(card.locator('h2'), home.compactHeadline.box, [0, 2]);
    await type(card.locator('h2 a'), home.compactHeadline);
    const suggested = page.locator('[data-suggested]');
    await box(suggested.locator('h2').first(), home.suggestedHeading.box, [0, 2, 3]);
    await type(suggested.locator('h2').first(), home.suggestedHeading);
    await box(suggested.locator('[data-story] img').first(), home.suggestedThumbnail.box, [0, 2, 3]);
    await box(suggested.locator('[data-story] h2').first(), home.suggestedTitle.box, [0, 2]);
    await type(suggested.locator('[data-story] h2 a').first(), home.suggestedTitle);
    await box(page.locator('[data-timeline] [data-story] h2').first(), home.liveTimelineTitle.box, [0, 2]);
    await type(page.locator('[data-timeline] [data-story] h2 a').first(), home.liveTimelineTitle);
    await box(page.locator('[data-timeline] [data-story] img').first(), home.liveTimelineImage.box, [0, 2, 3]);
    await box(page.getByRole('navigation', { name: 'Kategorie v zápatí' }), home.footerCategoryGrid.box, [0, 2, 3]);
    const footerLink = page.getByRole('navigation', { name: 'Kategorie v zápatí' }).getByRole('link').first();
    await type(footerLink, home.footerCategoryLink);
    await box(footerLink, home.footerCategoryLink.box, [0]);
    await page.goto('/kategorie/priroda'); await ready(page);
    await box(page.locator('[data-variant="categoryLead"] img'), ref.category.parts.categoryLeadImage.box, [0, 2, 3]);
    await box(page.locator('[data-variant="categoryLead"] h2'), ref.category.parts.categoryLeadHeadline.box, [0, 2]);
    await type(page.locator('[data-variant="categoryLead"] h2 a'), ref.category.parts.categoryLeadHeadline);
    const categoryCard = page.locator('[data-category-list] [data-story]').first();
    await box(categoryCard.locator('h2'), ref.category.parts.categoryCompactHeadline.box, [0, 2]);
    await box(categoryCard.locator('img'), ref.category.parts.categoryCompactThumbnail.box, [0, 2, 3]);
    await page.goto('/clanek/demo-02'); await ready(page);
    const article = ref.article.parts;
    await box(page.locator('article h1'), article.articleTitle.box, [0, 2]);
    await type(page.locator('article h1'), article.articleTitle);
    await box(page.locator('article [data-perex]'), article.perex.box, [0, 2]);
    await type(page.locator('article [data-perex]'), article.perex);
    await type(page.locator('article [data-body] p').first(), article.bodyParagraph);
    const body = await page.locator('article [data-body] p').first().boundingBox();
    near(body!.x, article.bodyParagraph.box[0] + 12);
    near(body!.width, article.bodyParagraph.box[2] - 24);
    await box(page.locator('article img').first(), article.articleLeadImage.box, [0, 2, 3]);
  });
}

test('@visual local reference transplant: lead image and headline at 360', async ({ page }, testInfo) => {
  const { existsSync } = await import('node:fs');
  const { default: sharp } = await import('sharp');
  test.skip(['all', 'changed'].includes(testInfo.config.updateSnapshots), 'Reference transplant never updates from actual output');
  const path = 'reference-captures/fresh-home-360.png';
  test.skip(!existsSync(path), 'Ignored local reference capture is unavailable');
  const photo = await sharp(path).extract({ left: 0, top: 236, width: 360, height: 240 }).png().toBuffer();
  const referencePng = await sharp(path).extract({ left: 12, top: 136, width: 336, height: 64 }).png().toBuffer();
  const headline = await sharp(referencePng).ensureAlpha().raw().toBuffer();
  const { mkdir, writeFile } = await import('node:fs/promises');
  const { dirname } = await import('node:path');
  const referenceSnapshot = testInfo.snapshotPath('t206-reference', 'headline-360.png');
  await mkdir(dirname(referenceSnapshot), { recursive: true });
  await writeFile(referenceSnapshot, referencePng);
  await page.setViewportSize({ width: 360, height: 844 });
  await page.route('**/t206-reference-photo.png', route => route.fulfill({ status: 200, contentType: 'image/png', body: photo }));
  await page.goto('/'); await ready(page);
  const lead = page.locator('[data-variant="lead"]').first();
  await lead.locator('h2 a').evaluate(el => { el.textContent = 'Co se stane, když Rusové ve vesmíru odpálí atomovku'; });
  await lead.locator('img').evaluate(async (image: HTMLImageElement) => { image.src = '/t206-reference-photo.png'; await image.decode(); });
  const actualPhoto = await sharp(await lead.locator('img').screenshot()).ensureAlpha().raw().toBuffer();
  const refPhoto = await sharp(photo).ensureAlpha().raw().toBuffer();
  const title = lead.locator('h2');
  const titleLink = title.locator('a');
  await expect(titleLink).toHaveCSS('color', 'rgb(0, 0, 102)');
  await expect(titleLink).toHaveCSS('font-size', '24px');
  await expect(titleLink).toHaveCSS('line-height', '32px');
  await expect(titleLink).toHaveCSS('font-weight', '400');
  const titlePng = await title.screenshot();
  const actualTitle = await sharp(titlePng).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  expect([actualTitle.info.width, actualTitle.info.height]).toEqual([336, 64]);
  const ratio = (a: Buffer, b: Buffer) => {
    expect(a.length).toBe(b.length);
    let count = 0;
    for (let i = 0; i < a.length; i += 4) if ([0, 1, 2].some(c => Math.abs(a[i + c] - b[i + c]) > 30)) count++;
    return count / (a.length / 4);
  };
  const photoDiff = ratio(actualPhoto, refPhoto), titleDiff = ratio(actualTitle.data, headline);
  console.log(`lead transplant differing pixels: image ${(100 * photoDiff).toFixed(3)}%, headline ${(100 * titleDiff).toFixed(3)}%`);
  expect(photoDiff).toBeLessThanOrEqual(0.015);
  const bounds = (raw: Buffer, from: number, to: number) => {
    let minX = 336, minY = 64, maxX = -1, maxY = -1;
    for (let y = from; y < to; y++) for (let x = 0; x < 336; x++) if (raw[(y * 336 + x) * 4] <= 128) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    return [minX, minY, maxX, maxY];
  };
  const referenceBounds = [bounds(headline, 0, 32), bounds(headline, 32, 64)];
  expect(referenceBounds).toEqual([[1, 6, 291, 28], [0, 38, 268, 60]]);
  expect(referenceBounds[1][1] - referenceBounds[0][1]).toBe(32);
  for (const [from, to] of [[0, 32], [32, 64]]) {
    const a = bounds(actualTitle.data, from, to), b = bounds(headline, from, to);
    a.forEach((value, i) => expect(Math.abs(value - b[i])).toBeLessThanOrEqual(1));
  }
  // Public Playwright image matcher uses anti-alias detection; the reference is
  // extracted locally on every run, never tracked or updated from actual output.
  const options = { threshold: 0.1, maxDiffPixelRatio: 0.015 };
  expect(titlePng).toMatchSnapshot(['t206-reference', 'headline-360.png'], options);
  const shifted = await sharp(titlePng).extract({ left: 0, top: 0, width: 335, height: 64 }).extend({ left: 1, right: 0, top: 0, bottom: 0, background: '#fff' }).png().toBuffer();
  expect(shifted).not.toMatchSnapshot(['t206-reference', 'headline-360.png'], options);
  await titleLink.evaluate(el => { (el as HTMLElement).style.webkitTextStroke = '0.5px'; });
  expect(await title.screenshot()).not.toMatchSnapshot(['t206-reference', 'headline-360.png'], options);
  await titleLink.evaluate(el => { (el as HTMLElement).style.webkitTextStroke = ''; (el as HTMLElement).style.color = 'rgb(140, 35, 38)'; });
  expect(await title.screenshot()).not.toMatchSnapshot(['t206-reference', 'headline-360.png'], options);
  await titleLink.evaluate(el => { (el as HTMLElement).style.color = ''; (el as HTMLElement).style.fontFamily = 'Gelasio'; });
  expect(await title.screenshot()).not.toMatchSnapshot(['t206-reference', 'headline-360.png'], options);
  await titleLink.evaluate(el => { (el as HTMLElement).style.fontFamily = 'Georgia'; (el as HTMLElement).style.fontWeight = '700'; });
  expect((await title.boundingBox())!.height).toBeGreaterThan(64);
});
