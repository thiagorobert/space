import { defineConfig, devices } from '@playwright/test';

// Runs against the production build (`npm run build` first) served by `vite preview` under the
// same /space/ base path GitHub Pages uses. CelesTrak is never contacted: the tests route
// celestrak.org to the fixtures in e2e/fixtures.
const port = 4173;
const origin = `http://127.0.0.1:${port}`;
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `${origin}/space/`,
    trace: 'retain-on-failure',
    serviceWorkers: 'block',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
    { name: 'phone', use: { ...devices['iPhone 13'], browserName: 'chromium' } },
  ],
  webServer: {
    command: `npx vite preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: `${origin}/space/`,
    reuseExistingServer: false,
  },
});
