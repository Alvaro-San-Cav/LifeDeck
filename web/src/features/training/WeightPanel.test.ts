import { describe, expect, it } from 'vitest'
import type { BodyWeight } from './api'
import { changeSince, movingAvg, weeklyRate } from './weight'

const w = (date: string, weight_kg: number): BodyWeight => ({ date, weight_kg, body_fat: null, source: 'garmin' })

describe('cambio de peso: la referencia tiene que ser del periodo', () => {
  it('un pesaje de hace meses no sirve de referencia para 7, 30 ni 90 días', () => {
    const old = [w('2026-01-10', 80), w('2026-11-25', 77)]
    expect(changeSince(old, '2026-11-26', 7)).toBeNull()
    expect(changeSince(old, '2026-11-26', 30)).toBeNull()
    expect(changeSince(old, '2026-11-26', 90)).toBeNull()
    // En «1 año» sí vale un pesaje de hace 14 meses (queda a menos de 365 días del inicio del periodo).
    expect(changeSince([w('2025-10-01', 82), ...old], '2026-11-26', 365)).toBe(-5)
  })
  it('vale una referencia hasta `days` días antes del inicio del periodo', () => {
    // 7 d con hoy 26-nov: inicio 19-nov; la referencia puede ser del 12 al 19.
    expect(changeSince([w('2026-11-12', 80), w('2026-11-25', 79)], '2026-11-26', 7)).toBe(-1)
    expect(changeSince([w('2026-11-11', 80), w('2026-11-25', 79)], '2026-11-26', 7)).toBeNull()
  })
})

describe('peso', () => {
  const list = [w('2026-10-01', 80), w('2026-10-15', 79), w('2026-10-29', 78), w('2026-11-12', 77)]
  it('cambio, media y ritmo', () => {
    expect(changeSince(list, '2026-11-16', 30)).toBe(-2)
    expect(changeSince(list, '2026-11-16', 365)).toBeNull()
    expect(movingAvg([w('2026-11-01', 80), w('2026-11-03', 78)])[1].value).toBe(79)
    expect(weeklyRate(list, '2026-11-16', 60)).toBe(-0.5)
    expect(weeklyRate(list.slice(0, 2), '2026-11-16')).toBeNull()
  })
  it('sin pesajes recientes no hay cambio que medir, y nunca «-0»', () => {
    // El último pesaje es de hace más de 7 días: el cambio «en 7 días» no existe (antes salía 0).
    expect(changeSince(list, '2026-11-30', 7)).toBeNull()
    const tiny = changeSince([w('2026-11-08', 80), w('2026-11-14', 79.96)], '2026-11-16', 7)
    expect(tiny).toBe(0)
    expect(Object.is(tiny, -0)).toBe(false)
    expect(Object.is(weeklyRate([w('2026-11-10', 80), w('2026-11-12', 80), w('2026-11-14', 79.999)], '2026-11-16'), -0)).toBe(false)
  })
})
