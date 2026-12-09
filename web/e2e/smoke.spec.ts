// Smoke: cada pantalla (y cada pestaña interna) carga en un iPhone sin errores de JS, con contenido
// y sin scroll horizontal. Corre sin Supabase (.env.e2e): pantallas vacías, sin datos reales.
import { expect, test, type Page } from '@playwright/test'

const ROUTES = [
  '/',
  '/calendar',
  '/sleep',
  '/training',
  '/finance',
  '/progress',
  '/goals',
  '/youtube',
  '/spotify',
  '/netflix',
  '/steam',
  '/books',
  '/datos',
  '/map',
  '/week',
  '/contacts',
  '/settings',
  '/privacy',
]

// Ruido que no es un fallo de la app: recursos externos (teselas del mapa, fuentes) sin red.
const IGNORED = [/Failed to load resource/i, /net::ERR_/i, /tile\.openstreetmap|basemaps/i]

function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error' && !IGNORED.some((r) => r.test(m.text()))) errors.push(`console: ${m.text()}`)
  })
  return errors
}

async function expectHealthy(page: Page, errors: string[], where: string) {
  const text = (await page.locator('#root').innerText()).trim()
  expect(text.length, `${where}: pantalla en blanco`).toBeGreaterThan(20)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow, `${where}: scroll horizontal de ${overflow}px`).toBeLessThanOrEqual(1)
  expect(errors, `${where}: errores`).toEqual([])
}

for (const route of ROUTES) {
  test(`carga ${route}`, async ({ page }) => {
    const errors = watchErrors(page)
    await page.goto(route)
    await page.waitForLoadState('networkidle')
    await expectHealthy(page, errors, route)

    // Pestañas internas (controles segmentados): pulsar cada una.
    const groups = page.getByRole('radiogroup')
    for (let g = 0; g < (await groups.count()); g++) {
      const radios = groups.nth(g).getByRole('radio')
      for (let i = 0; i < (await radios.count()); i++) {
        const r = radios.nth(i)
        if (!(await r.isVisible())) continue
        const name = (await r.innerText()).trim()
        await r.click()
        await page.waitForTimeout(150)
        await expectHealthy(page, errors, `${route} › ${name}`)
      }
    }
  })
}
