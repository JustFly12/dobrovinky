import { expect, test } from '@playwright/test';

test('placeholder page renders in Czech', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dobrovinky' })).toBeVisible();
  await expect(page.getByText('Stránka se připravuje.')).toBeVisible();
});
