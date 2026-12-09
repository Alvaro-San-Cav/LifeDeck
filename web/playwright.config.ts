import { defineConfig, devices } from '@playwright/test'

const PORT = 4319

// Smoke tests: cada pantalla carga en un móvil sin errores. Sin Supabase (.env.e2e), sin datos reales.
export default defineConfig({
  testDir: 'e2e',
  testIgnore: 'screenshots.spec.ts',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  projects: [{ name: 'iphone', use: { ...devices['iPhone 13'], browserName: 'chromium' } }],
  webServer: {
    command: `npx vite --mode e2e --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
})
