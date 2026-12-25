import { isChunkLoadError, shouldAutoReload } from './chunkError'

function memoryStorage() {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
}

describe('isChunkLoadError', () => {
  it('reconoce los mensajes de Chrome, Safari, Firefox y Vite', () => {
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/a.js'))).toBe(true)
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true)
    expect(isChunkLoadError(new TypeError('error loading dynamically imported module'))).toBe(true)
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/x.css'))).toBe(true)
    expect(isChunkLoadError(new TypeError("'text/html' is not a valid JavaScript MIME type."))).toBe(true)
  })
  it('no confunde otros errores', () => {
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false)
    expect(isChunkLoadError(null)).toBe(false)
  })
})

describe('shouldAutoReload', () => {
  it('recarga una vez y no entra en bucle en 30 s', () => {
    const s = memoryStorage()
    expect(shouldAutoReload(1_000_000, s)).toBe(true)
    expect(shouldAutoReload(1_010_000, s)).toBe(false)
    expect(shouldAutoReload(1_040_001, s)).toBe(true)
  })
  it('sin almacenamiento no recarga sola', () => {
    expect(shouldAutoReload(1, null)).toBe(false)
  })
})
