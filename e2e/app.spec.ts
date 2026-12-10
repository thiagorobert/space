import { expect, test } from '@playwright/test';
import { mockCelestrak } from './helpers';

test('loads the ISS by default under /space/ and draws the map', async ({ page }) => {
  const seen = await mockCelestrak(page);
  await page.goto('./');
  await expect(page).toHaveURL(/\/space\/(#catnr=25544)?$/);
  await expect(page.locator('#sat-name')).toHaveText('ISS (ZARYA)');
  await expect(page.locator('#status')).toContainText('NORAD 25544');
  await expect(page.locator('#status')).toContainText('epoch 2026-12-09');
  await expect(page.locator('[data-testid="orbit-class"]')).toHaveText('LEO');
  await expect(page.locator('#r-alt')).toHaveText(/\d+ km/);
  const canvas = page.locator('#map');
  const box = await canvas.boundingBox();
  expect(box!.width).toBeGreaterThan(300);
  // The map actually painted something: sample the canvas for non-transparent pixels.
  const painted = await canvas.evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 400) if (d[i] > 0) n++;
    return n;
  });
  expect(painted).toBeGreaterThan(100);
  expect(seen.every((q) => q.includes('FORMAT=json'))).toBe(true);
});

test('search a preset → map renders → corridor toggles', async ({ page }) => {
  await mockCelestrak(page);
  await page.goto('./');
  await expect(page.locator('#sat-name')).toHaveText('ISS (ZARYA)');
  await page.getByRole('button', { name: 'Molniya' }).click();
  await expect(page.locator('#sat-name')).toHaveText('MOLNIYA 1-81');
  await expect(page.locator('[data-testid="orbit-class"]')).toHaveText('Molniya');
  await expect(page).toHaveURL(/#catnr=21426$/);

  const snap = () => page.locator('#map').evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const withCorridor = await snap();
  await page.getByLabel('Ground corridor').uncheck();
  await expect(page.locator('#corridor-angle')).toBeDisabled();
  await expect.poll(snap).not.toBe(withCorridor);
  await page.getByLabel('Ground corridor').check();
  await page.locator('#corridor-angle').fill('60');
  await expect(page.locator('#corridor-out')).toHaveText('60°');

  await page.getByRole('radio', { name: 'Globe' }).click();
  await expect(page.getByRole('radio', { name: 'Globe' })).toHaveAttribute('aria-checked', 'true');
  const box = await page.locator('#map').boundingBox();
  expect(Math.abs(box!.width - box!.height)).toBeLessThan(box!.width * 0.5);
});

test('search by NORAD id and by name', async ({ page }) => {
  await mockCelestrak(page);
  await page.goto('./');
  await expect(page.locator('#sat-name')).toHaveText('ISS (ZARYA)');
  await page.getByRole('searchbox').fill('31862');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.locator('#sat-name')).toHaveText('DIRECTV 10');
  await expect(page.locator('[data-testid="orbit-class"]')).toHaveText('GEO');
  await page.getByRole('searchbox').fill('99999');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.locator('#notice')).toContainText('no GP data');
});

test('TESS explains why there is no live data, without a request', async ({ page }) => {
  const seen = await mockCelestrak(page);
  await page.goto('./');
  await expect(page.locator('#sat-name')).toHaveText('ISS (ZARYA)');
  const before = seen.length;
  await page.getByRole('button', { name: 'TESS' }).click();
  await expect(page.locator('#notice')).toContainText('no GP element set for TESS');
  await expect(page.locator('#sat-name')).toHaveText('TESS: no public elements');
  await expect(page.locator('#r-alt')).toHaveText('—');
  expect(seen.length).toBe(before);
});

test('decodes a pasted TLE with tooltips and checksum validation', async ({ page }) => {
  await mockCelestrak(page);
  await page.goto('./');
  await page.getByRole('button', { name: 'Example: the ISS in 1998' }).click();
  await expect(page.locator('#sat-name')).toHaveText('ISS (ZARYA)');
  await expect(page.locator('#status')).toContainText('epoch 1998-11-20');
  await expect(page.locator('#timemode')).toBeVisible();
  await expect(page.locator('#fields tr[data-key="check1"] td')).toContainText('6 ✓');
  await expect(page.locator('.summary .big')).toContainText('× 51.6°');
  const incl = page.locator('#fields tr[data-key="inclination"] .term');
  await incl.focus();
  await expect(page.locator('#fields tr[data-key="inclination"] .tip')).toBeVisible();

  // A typo breaks the checksum and the decoder says so.
  const ta = page.getByLabel('Paste a TLE, 3LE or OMM JSON');
  await ta.fill((await ta.inputValue()).replace('051.5908', '051.5909'));
  await page.getByRole('button', { name: 'Decode and show' }).click();
  await expect(page.locator('#warnings')).toContainText('Line 2 checksum');
  await ta.fill('not a tle');
  await page.getByRole('button', { name: 'Decode and show' }).click();
  await expect(page.locator('#paste-error')).toContainText('Expected two lines');
});

test('keeps working from cache when CelesTrak fails, and stops asking', async ({ page }) => {
  let calls = 0;
  await page.route('https://celestrak.org/**', (route) => {
    calls++;
    return route.fulfill({ status: 503, body: 'down' });
  });
  await page.goto('./');
  await expect(page.locator('#notice')).toContainText('503');
  await expect(page.locator('#notice')).toContainText('2022 blog post');
  await page.getByRole('button', { name: 'Hubble' }).click();
  await expect(page.locator('#notice')).toContainText('paused');
  expect(calls).toBe(1);
});

test('explainers link to the 2022 posts and the about link is there', async ({ page }) => {
  await mockCelestrak(page);
  await page.goto('./');
  for (const href of ['/2022/01/17/two-line-element-set.html', '/2022/01/25/orbits.html', '/2022/01/30/corridor-plot.html', '/2022/01/26/conjunction-data-message.html', '/2022/02/07/celestrak-socrates.html']) {
    await expect(page.locator(`a[href="https://blog.thiago.pub${href}"]`)).toHaveCount(1);
  }
  await page.getByTestId('about-link').click();
  await expect(page).toHaveURL(/\/space\/about\/$/);
});
