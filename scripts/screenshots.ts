// Screenshots for review: desktop + phone, light + dark, plus the About page.
// Usage: npm run build && node scripts/screenshots.ts <out-dir>   (CelesTrak is mocked from fixtures)
import { spawn } from 'node:child_process';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { chromium, devices } from '@playwright/test';

const out = process.argv[2] ?? 'screenshots';
mkdirSync(out, { recursive: true });
const port = 4174;
const base = `http://127.0.0.1:${port}/space/`;
const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore' });
for (let i = 0; i < 50; i++) {
  try {
    if ((await fetch(base)).ok) break;
  } catch {
    /* not up yet */
  }
  await new Promise((r) => setTimeout(r, 200));
}

const browser = await chromium.launch();
const targets = [
  { name: 'desktop', opts: { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 } },
  { name: 'phone', opts: { ...devices['iPhone 13'] } },
];
try {
  for (const t of targets) {
    for (const scheme of ['light', 'dark'] as const) {
      const ctx = await browser.newContext({ ...t.opts, colorScheme: scheme, serviceWorkers: 'block' });
      const page = await ctx.newPage();
      await page.route('https://celestrak.org/**', (route) => {
        const id = new URL(route.request().url()).searchParams.get('CATNR');
        const f = `e2e/fixtures/${id}.json`;
        return existsSync(f)
          ? route.fulfill({ status: 200, contentType: 'application/json', body: readFileSync(f, 'utf8') })
          : route.fulfill({ status: 404, body: 'No GP data found' });
      });
      await page.goto(base);
      await page.locator('#sat-name').filter({ hasText: 'ISS' }).waitFor();
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${out}/orbits-${t.name}-${scheme}.png`, fullPage: t.name === 'desktop' });
      if (t.name === 'phone') await page.screenshot({ path: `${out}/orbits-${t.name}-${scheme}-full.png`, fullPage: true });
      await page.getByRole('button', { name: 'Molniya' }).click();
      await page.getByRole('radio', { name: 'Globe' }).click();
      await page.waitForTimeout(500);
      await page.locator('#viewer').screenshot({ path: `${out}/orbits-${t.name}-${scheme}-molniya-globe.png` });
      await page.goto(`${base}about/`);
      await page.screenshot({ path: `${out}/orbits-about-${t.name}-${scheme}.png`, fullPage: true });
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  server.kill();
}
