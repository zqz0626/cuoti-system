import { defineConfig } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const port = Number(process.env.CUOTI_E2E_PORT || 8791)
const mongoUri = process.env.CUOTI_TEST_MONGODB_URI || process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017'
const dbName = process.env.CUOTI_E2E_DB || 'cuoti_e2e'
const home = path.join(here, 'tests', 'e2e', '.tmp-e2e-home')

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 120000,
  expect: { timeout: 15000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  globalSetup: './tests/e2e/global-setup.mjs',
  globalTeardown: './tests/e2e/global-teardown.mjs',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    // 本机默认使用已安装的 Edge；CI/Linux 可设 CUOTI_E2E_CHANNEL=chromium 使用 Playwright 自带 Chromium
    channel: process.env.CUOTI_E2E_CHANNEL || 'msedge',
    headless: true,
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
  webServer: {
    // Java 后端（Spring Boot jar）；需先在 backend-java 执行 mvn -DskipTests package
    command: 'node tests/e2e/start-java.mjs',
    cwd: here,
    url: `http://127.0.0.1:${port}/api/health`,
    reuseExistingServer: false,
    timeout: 120000,
    env: {
      ...process.env,
      CUOTI_HOME: home,
      MONGODB_URI: mongoUri,
      MONGODB_DB: dbName,
      CUOTI_WEB_PORT: String(port),
      CUOTI_SESSION_SECRET: 'e2e-test-secret',
      CUOTI_PASSWORD: '',
      CUOTI_JOB_CONCURRENCY: '2',
      CUOTI_JOB_POLL_MS: '150',
    },
  },
})
