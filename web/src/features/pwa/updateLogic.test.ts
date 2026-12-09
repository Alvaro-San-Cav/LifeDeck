import {
  formatAppVersion,
  MIN_CHECK_GAP_MS,
  SILENT_RELOAD_WINDOW_MS,
  shouldCheckForUpdate,
  shouldReloadOnHide,
  shouldReloadSilently,
} from './updateLogic'
import { APP_VERSION } from './version'

describe('shouldCheckForUpdate', () => {
  it('comprueba si nunca se hizo', () => {
    expect(shouldCheckForUpdate(null, 0)).toBe(true)
  })
  it('respeta el margen mínimo', () => {
    expect(shouldCheckForUpdate(1000, 1000 + MIN_CHECK_GAP_MS - 1)).toBe(false)
    expect(shouldCheckForUpdate(1000, 1000 + MIN_CHECK_GAP_MS)).toBe(true)
  })
})

describe('shouldReloadOnHide', () => {
  it('solo recarga con actualización pendiente y app oculta', () => {
    expect(shouldReloadOnHide(true, 'hidden')).toBe(true)
    expect(shouldReloadOnHide(true, 'visible')).toBe(false)
    expect(shouldReloadOnHide(false, 'hidden')).toBe(false)
  })
})

describe('shouldReloadSilently', () => {
  it('recarga sin preguntar solo al abrir y sin interacción', () => {
    expect(shouldReloadSilently(500, false)).toBe(true)
    expect(shouldReloadSilently(500, true)).toBe(false)
    expect(shouldReloadSilently(SILENT_RELOAD_WINDOW_MS, false)).toBe(false)
  })
})

describe('formatAppVersion', () => {
  it('sin sha devuelve la versión tal cual', () => {
    expect(formatAppVersion('1.2.3')).toBe('1.2.3')
    expect(formatAppVersion('1.2.3', '')).toBe('1.2.3')
    expect(formatAppVersion('1.2.3', null)).toBe('1.2.3')
  })
  it('acorta el sha a 7 caracteres', () => {
    expect(formatAppVersion('1.2.3', '0123456789abcdef')).toBe('1.2.3 (0123456)')
  })
})

describe('APP_VERSION', () => {
  it('es una cadena no vacía (inyectada por define)', () => {
    expect(typeof APP_VERSION).toBe('string')
    expect(APP_VERSION.length).toBeGreaterThan(0)
  })
})
