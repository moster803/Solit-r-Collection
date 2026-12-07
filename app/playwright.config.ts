import { defineConfig, devices } from '@playwright/test';

// Locally (no CI env) use the pre-installed Chromium; in CI run `npx playwright install chromium` first.
const executablePath = process.env.CI ? undefined : process.env.PW_CHROMIUM ?? '/opt/pw-browsers/chromium';
const launchOptions = executablePath ? { executablePath } : {};
const UPGRADE = /upgrade\.spec\.ts$/;
// PW_PORT: another port when a second checkout runs its E2E tests on the same machine.
const PORT = Number(process.env.PW_PORT ?? 4173);

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'off',
    // Most tests run without a service worker (fresh, deterministic); the offline test enables it.
    serviceWorkers: 'block',
    launchOptions,
  },
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  projects: [
    { name: 'galaxy-portrait', testIgnore: UPGRADE, use: { ...devices['Galaxy S9+'], browserName: 'chromium' } },
    {
      name: 'phone-landscape',
      testIgnore: UPGRADE,
      use: { browserName: 'chromium', viewport: { width: 740, height: 360 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: devices['Galaxy S8 landscape'].userAgent },
    },
    { name: 'tablet', testIgnore: UPGRADE, use: { ...devices['Galaxy Tab S4'], browserName: 'chromium' } },
    // Umstieg: the installed legacy app turns into the new app (tests/e2e/upgrade.spec.ts). It builds
    // and serves its own sites (legacy and the deploy artifact) under /solit-r-collection/.
    { name: 'upgrade', testMatch: UPGRADE, use: { ...devices['Galaxy S9+'], browserName: 'chromium', serviceWorkers: 'allow' } },
  ],
});
