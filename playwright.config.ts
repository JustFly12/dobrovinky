import { defineConfig } from '@playwright/test';

const port = Number(process.env.DOBROVINKY_TEST_PORT ?? 3217);
const external = process.env.DOBROVINKY_TEST_URL;
const baseURL = external ?? `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: './e2e',
  use: { baseURL, viewport: { width: 390, height: 844 } },
  webServer: external ? undefined : {
    command: `node --import tsx scripts/test/mobile-server.ts ${port}`,
    url: `${baseURL}/robots.txt`, reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
});
