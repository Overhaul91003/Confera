import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: 2,
  reporter: process.env.CI ? [['github'], ['list']] : [['list', { printSteps: true }]],
  use: {
    // Set E2E_URL to test a copy that is already running.
    baseURL: process.env.E2E_URL ?? 'http://localhost:3000',
    trace: 'retain-on-failure',
    permissions: ['camera', 'microphone'],
    launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
  },
  webServer: process.env.E2E_URL ? [] : [
    { command: 'node scripts/livekit.mjs', url: 'http://127.0.0.1:7880', timeout: 30_000, stderr: 'ignore' },
    {
      command: 'node server/dist/index.js',
      url: 'http://127.0.0.1:3000/healthz',
      timeout: 30_000,
      env: {
        APP_URL: 'http://localhost:3000', DATA_DIR: 'test-results/.db', LOG_LEVEL: 'error',
        LIVEKIT_URL: 'ws://127.0.0.1:7880', LIVEKIT_API_KEY: 'devkey', LIVEKIT_API_SECRET: 'local-development-secret-change-me',
      },
    },
  ],
});
