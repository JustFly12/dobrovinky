import { expect, test } from '@playwright/test';
import fixtures from '../docs/research/joke-fixtures.json';
import rules from '../lib/joke-fit-rules.json';
import { validateJokeFit } from '../lib/joke-fit';
import boundaries from '../fixtures/joke-calibration/typography.json';
import type { Page } from '@playwright/test';

async function awaitCardFonts(page: Page) {
  await page.evaluate(async glyphs => {
    await document.fonts.load('400 16px Arimo', glyphs);
    await document.fonts.ready;
  }, Object.keys(rules.advance_width_px).join(''));
}

async function expectCardTypography(page: Page) {
  const typography = await page.locator('[data-joke-text]').first().evaluate(el => {
    const css = getComputedStyle(el);
    return { family: css.fontFamily, size: css.fontSize, weight: css.fontWeight, lineHeight: css.lineHeight, kerning: css.fontKerning };
  });
  expect(typography).toEqual({ family: 'Arimo, sans-serif', size: '16px', weight: '400', lineHeight: '22px', kerning: 'none' });
}

for (const width of [360, 375, 390, 412, 430]) {
  test(`populated prototype joke cards fit and retain credits at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await awaitCardFonts(page);
    await expectCardTypography(page);
    const cards = page.locator('[data-joke-card]');
    await expect(cards).toHaveCount(2);
    expect(await cards.evaluateAll(items => items.map(card => Array.from(document.querySelectorAll('[data-story]')).filter(story => Boolean(story.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING)).length))).toEqual([4, 14]);
    expect(new Set(await cards.locator('[data-joke-text]').allTextContents()).size).toBe(2);
    await expect(page.locator('[data-story]')).toHaveCount(43);
    await expect(page.locator('[data-story] [data-perex]')).toHaveCount(1);
    for (let i = 0; i < 2; i++) {
      await expect(cards.nth(i).locator('[data-joke-text]')).toHaveText(fixtures.fixtures[i].text);
      await expect(cards.nth(i).getByRole('link', { name: 'Zdroj: Alík.cz' })).toHaveAttribute('href', fixtures.fixtures[i].source_page);
      const dimensions = await cards.nth(i).evaluate(el => {
        const text = el.querySelector('[data-joke-text]') as HTMLElement;
        return { scroll: text.scrollWidth, width: text.clientWidth, height: text.clientHeight, lineHeight: parseFloat(getComputedStyle(text).lineHeight), cardHeight: el.getBoundingClientRect().height };
      });
      expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width);
      expect(dimensions.height).toBeLessThanOrEqual(5 * dimensions.lineHeight);
      expect(dimensions.cardHeight).toBeLessThan(200);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

for (const width of [360, 375, 390, 412, 430]) {
  test(`typographic boundaries agree with rendered card at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await awaitCardFonts(page);
    await expectCardTypography(page);
    const text = page.locator('[data-joke-text]').first();
    const cases = [...boundaries, ...fixtures.fixtures.map((fixture, index) => ({ label: `source fixture ${index + 1}`, text: fixture.text, accept: true }))];
    for (const fixture of cases) {
      expect(validateJokeFit(fixture.text).fits, fixture.label).toBe(fixture.accept);
      if (!fixture.accept) continue;
      await text.evaluate((el, value) => { el.textContent = value; }, fixture.text);
      const actual = await text.evaluate(el => ({ width: el.clientWidth, scrollWidth: el.scrollWidth, height: el.clientHeight, lineHeight: parseFloat(getComputedStyle(el).lineHeight), font: getComputedStyle(el).fontFamily }));
      expect(actual.font).toContain('Arimo');
      expect(actual.width).toBeGreaterThanOrEqual(rules.text_width_px);
      expect(actual.scrollWidth, fixture.label).toBeLessThanOrEqual(actual.width);
      expect(actual.height, fixture.label).toBeLessThanOrEqual(rules.max_lines * actual.lineHeight);
      if (width === 360 && fixture.label === 'wide glyph line budget') expect(actual.height).toBe(5 * 22);
    }
  });
}

test('missing and invalid prototype data render no reservation', async () => {
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  // CSS is immaterial to server markup; Playwright's Node runner has no CSS loader.
  const prior = require.extensions['.css'];
  require.extensions['.css'] = module => { module.exports = {}; };
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { JokeCard } = require('../app/joke-card');
    const source = { id: 'sample', label: 'Alík.cz', attributionUrl: 'https://www.alik.cz/v/kratke' };
    for (const joke of [undefined, null, { ...source, text: ' ' }, { ...source, text: 'Text', attributionUrl: '' },
      { ...source, text: 'a\nb' }, { ...source, text: 42 }, { ...source, text: 'Text', attributionUrl: 'javascript:alert(1)' }]) {
      expect(renderToStaticMarkup(React.createElement(JokeCard, { joke }))).toBe('');
    }
  } finally { require.extensions['.css'] = prior; }
});
