import { defineConfig } from '@playwright/test';

const url = 'http://localhost:4174';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  timeout: 15_000,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: url, channel: 'chrome', trace: 'retain-on-failure' },
  webServer: {
    command: 'npm start',
    env: { PORT: '4174', DB_FILE: ':memory:' }, // fresh invented data for every run
    url,
  },
});
