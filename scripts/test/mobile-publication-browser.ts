import { chromium, expect, type Locator } from '@playwright/test';

export const longHeadline = 'Donaudampfschifffahrtsgesellschaft obnoví plavby po Dunaji';
const widths = [360, 375, 390, 412, 430];
const illustrativeAlt = 'Ilustrační vzor pro článek o plavbách';
const publisherAlt = 'Původní fotografie od vydavatele';
const photoType = 'Ilustrační foto';

async function imageCheck(card: Locator, alt: string, illustration: boolean) {
  const image = card.getByRole('img', { name: alt, exact: true });
  await expect(image).toBeVisible();
  await image.evaluate((element: HTMLImageElement) => element.decode());
  await expect(card.getByText(photoType, { exact: true })).toHaveCount(illustration ? 1 : 0);
  if (illustration) await expect(image).toHaveAccessibleDescription(photoType);
  const links = await card.getByRole('link').evaluateAll(elements => elements.map(el => (el as HTMLElement).tabIndex));
  expect(links.filter(index => index >= 0)).toHaveLength(1);
  const headline = card.getByRole('heading').getByRole('link');
  for (const key of ['Tab', 'Shift+Tab']) {
    await headline.focus();
    await headline.press(key);
    await expect(card.locator('a:focus')).toHaveCount(0);
  }
}

export async function checkPublicationImages(url: string, projection: 'current' | 'legacy') {
  const browser = await chromium.launch();
  const clearance: number[] = [];
  try {
    for (const width of widths) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      try {
        await page.goto(url);
        await page.evaluate(() => document.fonts.ready);
        const compact = page.locator('[data-story][data-variant="right"]').filter({ has: page.getByRole('heading', { name: longHeadline }) });
        const gap = await compact.locator('h2 a').evaluate(link => {
          const img = link.closest('article')!.querySelector('img')!.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(link);
          return img.left - Math.max(...Array.from(range.getClientRects(), rect => rect.right));
        });
        expect(gap, `headline stays clear of thumbnail at ${width}px`).toBeGreaterThanOrEqual(0);
        clearance.push(Number(gap.toFixed(2)));
        await imageCheck(compact, illustrativeAlt, true);
        await imageCheck(page.locator('[data-story][data-variant="lead"]').first(), publisherAlt, false);
        await page.getByText('Autoři a licence fotografií', { exact: true }).click();
        await expect(page.locator('details[open]').getByText(photoType, { exact: true })).toHaveCount(1);

        await page.goto(url + '/kategorie/veda');
        await imageCheck(page.locator('[data-story]').filter({ has: page.getByRole('heading', { name: longHeadline }) }), illustrativeAlt, true);
        await imageCheck(page.locator('[data-story][data-variant="categoryLead"]'), publisherAlt, false);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

        await page.goto(url + '/clanek/source-off-article');
        await expect(page.getByRole('heading', { name: longHeadline })).toBeVisible();
        await expect(page.getByRole('img', { name: illustrativeAlt })).toBeVisible();
        await expect(page.locator('figure').getByText(photoType, { exact: true })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        const sourceCaptions = page.locator('article [data-caption]');
        await expect(page.locator('figure [data-caption]')).toHaveCount(0);
        await expect(sourceCaptions).toHaveText('Popisek ilustračního obrázku. · Druhý popisek fotografie.');
        await page.getByRole('button', { name: 'Originál (angličtina)' }).click();
        await expect(sourceCaptions).toHaveText('Synthetic illustration. · Second photo caption.');
        await expect(page.locator('figure [data-caption]')).toHaveCount(0);
        await expect(page.locator('figure').getByText(photoType, { exact: true })).toBeVisible();

        await page.goto(url + '/clanek/restore-survivor');
        await expect(page.getByRole('img', { name: publisherAlt })).toBeVisible();
        await expect(page.locator('figcaption [data-caption]')).toHaveText('Fotografie od vydavatele. · Druhý popisek fotografie.');
        await expect(page.locator('figure').getByText(photoType, { exact: true })).toHaveCount(0);
      } finally {
        await page.close();
      }
    }
    console.log(`Chromium ${projection} image projection at 360/375/390/412/430: accessible labels, original captions, and thumbnail clearance ${clearance.join('/')} CSS px.`);
  } finally {
    await browser.close();
  }
}
