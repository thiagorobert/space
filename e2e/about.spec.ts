import { expect, test } from '@playwright/test';

test('About page is served under /space/about/ with the approved copy', async ({ page }) => {
  await page.goto('./about/');
  await expect(page).toHaveTitle('About · Orbits');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('About Orbits');
  await expect(page.locator('main')).toContainText('In December 2026 I rebuilt it with Claude Code, and it took an afternoon.');
  await expect(page.locator('main')).toContainText('Thank you, Dr. Kelso.');
  await expect(page.locator('.signoff')).toHaveText("— Thiago · one of a few things I've been building.");
  await page.getByTestId('about-back-link').click();
  await expect(page).toHaveURL(/\/space\/(#catnr=\d+)?$/);
});

test('About page ends with a links row: open the app, and the source on GitHub', async ({ page }) => {
  await page.goto('./about/');
  await expect(page.locator('.links a')).toHaveText(['Open Orbits →', 'Source']);
  await expect(page.getByRole('link', { name: 'Source', exact: true })).toHaveAttribute(
    'href',
    'https://github.com/thiagorobert/space',
  );
  await page.getByTestId('about-app-link').click();
  await expect(page).toHaveURL(/\/space\/(#catnr=\d+)?$/);
});
