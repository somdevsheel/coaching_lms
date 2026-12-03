import { defineConfig } from '@playwright/test';

/**
 * Browser end-to-end tests. Expects the API (port 4000, with a seeded owner account) and the
 * web app (port 3000) to be running. Credentials come from E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  retries: 0,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    channel: process.env.E2E_BROWSER_CHANNEL ?? 'chrome',
    headless: true,
    trace: 'retain-on-failure',
  },
});
