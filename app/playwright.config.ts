import { defineConfig, devices } from '@playwright/test';

// Locally (no CI env) use the pre-installed Chromium; in CI run `npx playwright install chromium` first.
const executablePath = process.env.CI ? undefined : process.env.PW_CHROMIUM ?? '/opt/pw-browsers/chromium';
const launchOptions = executablePath ? { executablePath } : {};

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'off',
    // Most tests run without a service worker (fresh, deterministic); the offline test enables it.
    serviceWorkers: 'block',
    launchOptions,
  },
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  projects: [
    { name: 'galaxy-portrait', use: { ...devices['Galaxy S9+'], browserName: 'chromium' } },
    {
      name: 'phone-landscape',
      use: { browserName: 'chromium', viewport: { width: 740, height: 360 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: devices['Galaxy S8 landscape'].userAgent },
    },
    { name: 'tablet', use: { ...devices['Galaxy Tab S4'], browserName: 'chromium' } },
  ],
});
