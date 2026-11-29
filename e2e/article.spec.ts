import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 844 });
  await page.goto('/');
});

for (const [slug, language, original] of [
  ['demo-02', 'angličtina', 'A quiet morning among birds'],
  ['demo-04', 'němčina', 'Licht zwischen den Bäumen'],
  ['demo-03', 'francouzština', 'Les couleurs des plumes'],
]) {
  test(`${language}: paired article switches in place without requests`, async ({ page }) => {
    await page.goto(`/clanek/${slug}`);
    await expect(page.getByText('Jazyk článku:')).toBeVisible();
    const czech = page.getByRole('button', { name: 'Čeština', exact: true });
    const source = page.getByRole('button', { name: `Originál (${language})` });
    const headline = page.locator('h1');
    const initial = await headline.textContent();
    const perex = await page.locator('[data-perex]').textContent();
    const body = await page.locator('[data-body] p').first().textContent();
    const caption = await page.locator('figcaption [data-caption]').textContent();
    await expect(czech).toHaveAttribute('aria-pressed', 'true');
    for (const button of [czech, source]) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const requests: string[] = [];
    page.on('request', request => requests.push(request.url()));
    await source.focus();
    await page.keyboard.press('Enter');
    await expect(headline).toHaveText(original);
    await expect(source).toHaveAttribute('aria-pressed', 'true');
    expect(await page.locator('[data-perex]').textContent()).not.toBe(perex);
    expect(await page.locator('[data-body] p').first().textContent()).not.toBe(body);
    expect(await page.locator('figcaption [data-caption]').textContent()).not.toBe(caption);
    await czech.click();
    await expect(headline).toHaveText(initial!);
    await expect(page.locator('[data-perex]')).toHaveText(perex!);
    await expect(page.locator('[data-body] p').first()).toHaveText(body!);
    await expect(page.locator('figcaption [data-caption]')).toHaveText(caption!);
    expect(requests).toEqual([]);
    await expect(page.getByText(/Strojově asistovaný překlad/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Přejít na zdroj článku' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  });
}

test('Czech original has no language switch', async ({ page }) => {
  await page.goto('/clanek/demo-05');
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.getByText('Jazyk článku:')).toHaveCount(0);
});

test('failed translation remains unavailable and never exposes original', async ({ page }) => {
  const response = await page.goto('/clanek/preklad-selhal');
  expect(response?.status()).toBe(404);
  await expect(page.getByText('A translation has failed')).toHaveCount(0);
});

test('article uses the measured mobile reading geometry', async ({ page }) => {
  await page.goto('/clanek/demo-02');
  const metrics = await page.locator('article').evaluate(article => {
    const values = (selector: string) => {
      const element = article.querySelector(selector)!;
      const css = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return { size: css.fontSize, line: css.lineHeight, color: css.color, width: rect.width, height: rect.height };
    };
    return { title: values('h1'), perex: values('[data-perex]'), body: values('[data-body] p'), image: values('img') };
  });
  expect(metrics.title).toMatchObject({ size: '24px', line: '32px', color: 'rgb(0, 0, 0)' });
  expect(metrics.perex).toMatchObject({ size: '19px', line: '29px', color: 'rgb(140, 35, 38)' });
  expect(metrics.body).toMatchObject({ size: '18px', line: '27px' });
  expect(metrics.image.width).toBe(360);
  expect(metrics.image.height).toBeCloseTo(202.5, 1);
});
