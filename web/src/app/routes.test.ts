import { isDatosChild, isHubChild } from './routes'

describe('rutas del hub', () => {
  it('las pantallas sin pestaña cuelgan del hub (incluidas Libros y Tiempo)', () => {
    for (const p of ['/progress', '/goals', '/datos', '/map', '/week', '/contacts', '/weather', '/consumo', '/ordenador', '/aire', '/relaciones', '/cambios', '/dia', '/books', '/spotify/top']) {
      expect(isHubChild(p)).toBe(true)
    }
    for (const p of ['/', '/calendar', '/sleep', '/training', '/finance', '/settings', '/mapas']) {
      expect(isHubChild(p)).toBe(false)
    }
  })

  it('las fuentes de Datos vuelven a Datos', () => {
    expect(isDatosChild('/youtube')).toBe(true)
    expect(isDatosChild('/books')).toBe(true)
    expect(isDatosChild('/datos')).toBe(false)
    expect(isDatosChild('/weather')).toBe(false)
  })
})
