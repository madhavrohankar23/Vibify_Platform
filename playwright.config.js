import { defineConfig } from '@playwright/test';
import { randomUUID } from 'node:crypto';
process.env.PW_MONGO_URI ||= `mongodb://127.0.0.1:27017/vibify_browser_test_${randomUUID().replaceAll('-', '')}`;
process.env.MONGODB_URI = process.env.PW_MONGO_URI;
export default defineConfig({
  globalTeardown: './e2e/teardown.js',
  testDir: './e2e', fullyParallel: false, workers: 1, timeout: 120000, expect: { timeout: 10000 },
  use: { baseURL: 'http://localhost:8082', viewport: { width: 1440, height: 1000 }, launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] }, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: [
    { command: 'node server/index.js', url: 'http://127.0.0.1:3012/api/health', env: { MONGODB_URI: process.env.PW_MONGO_URI, PORT: '3012', APP_ORIGIN: 'http://localhost:8082', EMBEDDINGS_ENABLED: 'false' }, reuseExistingServer: false },
    { command: 'npx vite --host 127.0.0.1 --port 8082 --bypass-lock', url: 'http://localhost:8082', env: { VIBIFY_API_TARGET: 'http://127.0.0.1:3012', VIBIFY_VITE_CACHE: 'node_modules/.vite-e2e' }, reuseExistingServer: false },
  ],
  reporter: [['list'], ['json', { outputFile: 'artifacts/browser-results.json' }]],
});
