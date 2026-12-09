// Capturas de portfolio con datos inventados (npm run screenshots). Ver e2e/demo/mock.ts.
// Salida: ../docs/screenshots/<nombre>.png. No forma parte de los smoke tests (playwright.config.ts).
import { test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { installDemo } from './demo/mock'

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/screenshots')

/** Nombre del PNG → ruta. Filtra con SHOTS=today,sleep para regenerar sólo algunas. */
const MOBILE: Record<string, string> = {
  today: '/',
  calendar: '/calendar',
  sleep: '/sleep',
  training: '/training',
  finance: '/finance',
  progress: '/progress',
  goals: '/goals',
  week: '/week',
  day: '/dia',
  changes: '/cambios',
  relations: '/relaciones',
  weather: '/weather',
  map: '/map',
  contacts: '/contacts',
  intake: '/consumo',
  pc: '/ordenador',
  air: '/aire',
  datos: '/datos',
  spotify: '/spotify',
  youtube: '/youtube',
  netflix: '/netflix',
  steam: '/steam',
  books: '/books',
  settings: '/settings',
}

const DESKTOP: Record<string, string> = {
  'desktop-today': '/',
  'desktop-training': '/training',
  'desktop-sleep': '/sleep',
  'desktop-finance': '/finance',
}

const only = process.env.SHOTS?.split(',').map((s) => s.trim())
const want = (name: string) => !only || only.includes(name)

async function settle(page: Page) {
  await page.waitForLoadState('networkidle')
  // Que terminen las animaciones de entrada y los "Cargando…".
  await page
    .waitForFunction(() => !/Cargando…/.test(document.body.innerText), undefined, { timeout: 8000 })
    .catch(() => {})
  await page.waitForTimeout(1500)
}

async function shoot(page: Page, name: string, route: string, fullPage: boolean) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await installDemo(page)
  await page.goto(route)
  await settle(page)
  if (route === '/map') await page.waitForTimeout(2500)
  // El contenido hace scroll dentro de <main id="app-scroll">: para captura completa, se deja crecer.
  if (fullPage) {
    await page.addStyleTag({
      content: `#app-scroll{overflow:visible!important;flex:none!important} .fixed.inset-0{position:static!important} html,body{height:auto!important;overflow:visible!important}`,
    })
    await page.waitForTimeout(300)
  }
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage, animations: 'disabled' })
  if (errors.length) console.warn(`[${name}] errores JS:`, errors)
}

for (const [name, route] of Object.entries(MOBILE)) {
  if (!want(name)) continue
  test(`móvil ${name}`, async ({ page }) => {
    await shoot(page, name, route, false)
  })
}

test.describe('escritorio', () => {
  test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false })
  for (const [name, route] of Object.entries(DESKTOP)) {
    if (!want(name)) continue
    test(`escritorio ${name}`, async ({ page }) => {
      await shoot(page, name, route, false)
    })
  }
})
