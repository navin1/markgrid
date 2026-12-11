import { defineConfig } from '@playwright/test';

// Loads the production build (dist/) as an unpacked extension in Playwright's Chromium.
// Run `npm run build` first.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { trace: 'retain-on-failure' },
});
