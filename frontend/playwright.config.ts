import { defineConfig, devices } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

// Throwaway values for the CI database only (SQLite file created per run).
export const E2E_ADMIN = { email: 'e2e-admin@apisindia.com', password: 'E2e-Santa-Ci-Only-2026' }
export const OUTBOX = path.resolve(here, 'e2e/.outbox')

export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://localhost:8765', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: 'python -m alembic upgrade head && python -m uvicorn app.main:app --port 8765',
    cwd: path.resolve(here, '../backend'),
    url: 'http://localhost:8765/api/health',
    timeout: 120_000,
    reuseExistingServer: false,
    env: {
      DATABASE_URL: 'sqlite:///./e2e.db',
      ENVIRONMENT: 'development',
      PUBLIC_BASE_URL: 'http://localhost:8765',
      BOOTSTRAP_ADMIN_EMAIL: E2E_ADMIN.email,
      BOOTSTRAP_ADMIN_PASSWORD: E2E_ADMIN.password,
      BOOTSTRAP_ADMIN_NAME: 'E2E Admin',
      EMAIL_PROVIDER: 'outbox',
      EMAIL_OUTBOX_DIR: OUTBOX,
      RUN_WORKER: 'true',
      WORKER_INTERVAL_SECONDS: '2',
      CRON_SECRET: 'e2e-cron-secret-0123456789',
    },
  },
})
