import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  retries: 0,
  use: { baseURL: 'http://localhost:3000', browserName: 'chromium' },
  webServer: {
    command: 'npm run start -- --port 3000',
    url: 'http://localhost:3000',
    reuseExistingServer: false,
    timeout: 60000,
  },
});
