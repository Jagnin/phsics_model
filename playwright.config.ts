import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'

const baseURL = 'http://127.0.0.1:4179'
const channel =
  process.env.BROWSER_CHANNEL ||
  (existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')
    ? 'chrome'
    : existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
      ? 'msedge'
      : undefined)
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  timeout: 35000,
  reporter: 'list',
  use: { baseURL, channel, headless: true, viewport: { width: 1366, height: 900 } },
  webServer: {
    command: 'npm run preview -- --port 4179 --strictPort',
    url: baseURL + '/api/status',
    env: { PHYSICS_AI_BASE_URL: '', PHYSICS_AI_MODEL: '', PHYSICS_AI_KEY: '' },
    reuseExistingServer: false,
    timeout: 30000,
  },
})
