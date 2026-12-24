import { defineConfig } from '@playwright/test';

const configuredServer = 'VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_PUBLISHABLE_KEY=test-publishable-key VITE_SUPABASE_APP_API_URL=http://127.0.0.1:54321/functions/v1/app-api pnpm exec vite --host 127.0.0.1 --port 4173 --strictPort';
const unconfiguredServer = 'env -u VITE_SUPABASE_URL -u VITE_SUPABASE_PUBLISHABLE_KEY -u VITE_SUPABASE_ANON_KEY -u VITE_SUPABASE_APP_API_URL pnpm exec vite --host 127.0.0.1 --port 4174 --strictPort';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: 'list',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  use: {
    baseURL: 'http://127.0.0.1:4173',
    headless: true,
    launchOptions: {
      ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}),
      args: ['--no-sandbox'],
    },
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 900 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: [
    { command: configuredServer, url: 'http://127.0.0.1:4173', reuseExistingServer: !process.env.CI, timeout: 60_000 },
    { command: unconfiguredServer, url: 'http://127.0.0.1:4174', reuseExistingServer: !process.env.CI, timeout: 60_000 },
  ],
});
