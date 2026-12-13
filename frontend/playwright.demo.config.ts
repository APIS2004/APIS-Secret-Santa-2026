import { defineConfig, devices } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Records the end-to-end demo video (npx playwright test -c playwright.demo.config.ts).
 * Runs against a throwaway SQLite database with emails written to a folder: nothing is sent.
 */
const here = path.dirname(fileURLToPath(import.meta.url))

// Throwaway values for the demo database only.
export const DEMO_ADMIN = { email: 'hr.demo@apisindia.com', password: 'Demo-Santa-Video-Only-2026', name: 'Priya Nair (HR)' }
export const DEMO_OUTBOX = path.resolve(here, 'demo/.outbox')

export default defineConfig({
  testDir: './demo',
  outputDir: './demo-results/raw',
  timeout: 40 * 60_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: [['list']],
  use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:8765', viewport: { width: 1440, height: 900 }, launchOptions: { slowMo: 40 } },
  webServer: {
    command: 'python -m alembic upgrade head && python -m uvicorn app.main:app --port 8765',
    cwd: path.resolve(here, '../backend'),
    url: 'http://localhost:8765/api/health',
    timeout: 120_000,
    reuseExistingServer: false,
    env: {
      DATABASE_URL: 'sqlite:///./demo.db',
      ENVIRONMENT: 'development',
      // The address shown on the share card and QR code: the test site, never localhost.
      PUBLIC_BASE_URL: 'https://apis-santa-release1-test.onrender.com',
      BOOTSTRAP_ADMIN_EMAIL: DEMO_ADMIN.email,
      BOOTSTRAP_ADMIN_PASSWORD: DEMO_ADMIN.password,
      BOOTSTRAP_ADMIN_NAME: DEMO_ADMIN.name,
      EMAIL_PROVIDER: 'outbox',
      EMAIL_OUTBOX_DIR: DEMO_OUTBOX,
      RUN_WORKER: 'true',
      WORKER_INTERVAL_SECONDS: '2',
      CRON_SECRET: 'demo-cron-secret-0123456789',
    },
  },
})
