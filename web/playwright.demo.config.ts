import { defineConfig, devices } from '@playwright/test'

const PORT = 4320

// Capturas para el portfolio (npm run screenshots): Supabase falso (.env.demo) y datos inventados
// servidos por page.route (e2e/demo). Ninguna petición sale a la red salvo las teselas del mapa.
export default defineConfig({
  testDir: 'e2e',
  testMatch: 'screenshots.spec.ts',
  fullyParallel: true,
  reporter: 'list',
  timeout: 60_000,
  use: {
    baseURL: `http://localhost:${PORT}`,
    serviceWorkers: 'block',
    colorScheme: 'dark',
    locale: 'es-ES',
    timezoneId: 'Europe/Madrid',
  },
  projects: [{ name: 'iphone', use: { ...devices['iPhone 13'], browserName: 'chromium' } }],
  webServer: {
    command: `npx vite --mode demo --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
})
