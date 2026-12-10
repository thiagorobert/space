import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';

const FIXTURES = fileURLToPath(new URL('./fixtures/', import.meta.url));

/** Serve CelesTrak GP lookups from fixtures; record every request so tests can count them. */
export async function mockCelestrak(page: Page): Promise<string[]> {
  const seen: string[] = [];
  await page.route('https://celestrak.org/**', async (route) => {
    const url = new URL(route.request().url());
    seen.push(url.search);
    const id = url.searchParams.get('CATNR');
    const file = id ? `${FIXTURES}${id}.json` : null;
    if (file && existsSync(file)) {
      await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: readFileSync(file, 'utf8') });
    } else {
      await route.fulfill({ status: 404, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: 'No GP data found' });
    }
  });
  // Anything else off-site would be a tracker or a mistake.
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|celestrak\.org)/, (route) => route.abort());
  return seen;
}
