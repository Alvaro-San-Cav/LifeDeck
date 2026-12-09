import { describe, expect, it } from 'vitest'
import { hrBetween, hrDataUntil, hrDaySummary, hrTicks } from './hr'

const M = 60_000
const pts = [
  { t: 0, bpm: 60 },
  { t: 2 * M, bpm: 70 },
  { t: 30 * M, bpm: 120 },
]

describe('pulso continuo', () => {
  it('media en ventana; ventana corta se amplía ±5 min', () => {
    expect(hrBetween(pts, 0, 40 * M)).toBe(83)
    expect(hrBetween(pts, M)).toBe(65)
    expect(hrBetween(pts, 15 * M)).toBeNull()
  })
  it('resumen del día', () => {
    expect(hrDaySummary(pts)).toEqual({ min: pts[0], max: pts[2], avg: 83 })
    expect(hrDaySummary([])).toBeNull()
  })
})

describe('hrDataUntil', () => {
  const day = Date.parse('2026-11-18T00:00:00+01:00')
  const at = (h: number, m = 0) => day + h * 3_600_000 + m * M
  const upTo = (h: number, m: number) => [{ t: at(0), bpm: 55 }, { t: at(h, m), bpm: 60 }]

  it('hoy: atrasado si la última muestra tiene más de 30 min', () => {
    expect(hrDataUntil(upTo(12, 52), day, at(20, 28))).toBe(at(12, 52))
    expect(hrDataUntil(upTo(20, 10), day, at(20, 28))).toBeNull()
  })
  it('días pasados: solo si acaba antes de las 23:00', () => {
    const tomorrow = at(24, 30)
    expect(hrDataUntil(upTo(23, 58), day, tomorrow)).toBeNull()
    expect(hrDataUntil(upTo(18, 0), day, tomorrow)).toBe(at(18))
  })
  it('día de 23 h (cambio de hora): acabar a las 23:58 de reloj no es ir atrasado', () => {
    // Con el día de 23 h, las 23:58 de reloj son dayStart + 22 h 58 min.
    const dayEnd = day + 23 * 3_600_000
    const after = dayEnd + 30 * M
    expect(hrDataUntil(upTo(22, 58), day, after, dayEnd)).toBeNull()
    // Sin pasar el fin real del día se tomaba por un día de 24 h y avisaba en falso.
    expect(hrDataUntil(upTo(22, 58), day, after)).toBe(at(22, 58))
    // Pasada la medianoche real ya no es «hoy sin sincronizar» (con 24 h fijas, 40 min sin muestras avisaban).
    expect(hrDataUntil(upTo(22, 40), day, dayEnd + 20 * M, dayEnd)).toBeNull()
    expect(hrDataUntil(upTo(22, 40), day, dayEnd + 20 * M)).toBe(at(22, 40))
    // Un día que de verdad se corta pronto sigue avisando.
    expect(hrDataUntil(upTo(18, 0), day, after, dayEnd)).toBe(at(18))
  })
  it('sin muestras, nada', () => {
    expect(hrDataUntil([], day, at(12))).toBeNull()
  })
})

describe('hrTicks', () => {
  it('cada 20 ppm con rango amplio, cada 10 con rango corto', () => {
    expect(hrTicks(39, 119)).toEqual([40, 60, 80, 100])
    expect(hrTicks(49, 89)).toEqual([50, 60, 70, 80])
  })
})
