import { describe, expect, it } from 'vitest'
import type { Place } from './api'
import type { Pt } from './logic'
import { daysElapsed, delta, deltaText, firstDays, mondayOf, startMs, weekSummary } from './week'

const MIN = 60_000
const casa: Place = { id: 'c', name: 'Casa', kind: 'casa', lat: 40.4, lon: -3.7, radius_m: 100, private: false, created_at: '' }
const gym: Place = { ...casa, id: 'g', name: 'Gym', kind: 'gimnasio', lat: 40.42 }
const pt = (t: number, lat: number): Pt => ({ t, lat, lon: -3.7, acc: 10, speed: null, motion: null })
/** Día: 1 h en casa, trayecto ~2,2 km, 1 h en el gym. */
function day(d: string): Pt[] {
  const t0 = startMs(d) + 8 * 60 * MIN
  const out: Pt[] = []
  for (let i = 0; i <= 30; i++) out.push(pt(t0 + i * 2 * MIN, 40.4))
  for (let i = 1; i < 10; i++) out.push(pt(t0 + 60 * MIN + i * MIN, 40.4 + i * 0.002))
  for (let i = 0; i <= 30; i++) out.push(pt(t0 + 70 * MIN + i * 2 * MIN, 40.42))
  return out
}

describe('mondayOf', () => {
  it('lunes de la semana', () => {
    expect(mondayOf('2026-11-16')).toBe('2026-11-16')
    expect(mondayOf('2026-11-22')).toBe('2026-11-16')
  })
})

describe('weekSummary', () => {
  const s = weekSummary([...day('2026-11-16'), ...day('2026-11-18')], [casa, gym], '2026-11-16')
  it('7 días, 2 con datos', () => {
    expect(s.days).toHaveLength(7)
    expect(s.activeDays).toBe(2)
    expect(s.days[1].hasData).toBe(false)
  })
  it('km y lugares de la semana', () => {
    expect(s.meters).toBeGreaterThan(3500)
    expect(s.meters).toBeLessThan(5500)
    expect(s.places.map((p) => [p.place.name, p.visits, p.days])).toEqual([
      ['Casa', 2, 2],
      ['Gym', 2, 2],
    ])
    expect(s.bestDay?.date).toBe('2026-11-16')
  })
  it('una noche en casa que cruza la medianoche es una sola visita', () => {
    // Lunes 20:00–23:50 en casa; martes sigues en casa desde las 00:00, a las 9 vas al gym.
    const home = (d: string, fromMin: number, toMin: number) => {
      const out: Pt[] = []
      for (let m = fromMin; m <= toMin; m += 10) out.push(pt(startMs(d) + m * MIN, 40.4))
      return out
    }
    const w = weekSummary([...home('2026-11-16', 20 * 60, 23 * 60 + 50), ...home('2026-11-17', 0, 7 * 60 + 50), ...day('2026-11-17')], [casa, gym], '2026-11-16')
    expect(w.places.map((p) => [p.place.name, p.visits, p.days])).toEqual([
      ['Casa', 1, 2],
      ['Gym', 1, 1],
    ])
    // Las paradas siguen siendo las de cada día (lo que enseña la pestaña Día).
    expect(w.stays).toBe(3)
  })
  it('de noche sin señal: las horas en casa entre el último punto y el primero cuentan, repartidas por días', () => {
    const at = (d: string, from: number) => [0, 2, 4, 6, 8, 10].map((m) => pt(startMs(d) + (from + m) * MIN, 40.4))
    const w = weekSummary([...at('2026-11-16', 22 * 60), ...at('2026-11-17', 7 * 60 + 50)], [casa, gym], '2026-11-16')
    expect(w.places).toEqual([{ place: casa, ms: 10 * 60 * MIN, visits: 1, days: 2 }])
    expect(w.days.map((d) => (d.top?.ms ?? 0) / MIN)).toEqual([120, 480, 0, 0, 0, 0, 0])
  })
  it('volver al mismo sitio otro día sí es otra visita', () => {
    // Lunes acabas en el gym (no parado en casa); el martes empiezas en casa.
    const w = weekSummary([...day('2026-11-16'), ...day('2026-11-17')], [casa, gym], '2026-11-16')
    expect(w.places.find((p) => p.place.id === 'c')?.visits).toBe(2)
  })
})

describe('delta', () => {
  it('porcentaje o null', () => {
    expect(delta(120, 100)).toBe(20)
    expect(delta(5, 0)).toBeNull()
  })
  it('texto con signo menos tipográfico; nada si no hay base', () => {
    expect(deltaText(-88)).toBe('−88 % vs semana anterior')
    expect(deltaText(12)).toBe('+12 % vs semana anterior')
    expect(deltaText(0)).toBe('0 % vs semana anterior')
    expect(deltaText(12, true)).toBe('+12 % vs mismos días de la anterior')
    expect(deltaText(null)).toBeUndefined()
  })
  it('texto con punto de millar: un lunes de 600 m contra otro de 8 km', () => {
    expect(delta(8000, 600)).toBe(1233)
    expect(deltaText(1233, true)).toBe('+1.233 % vs mismos días de la anterior')
    expect(deltaText(1000)).toBe('+1.000 % vs semana anterior')
  })
})

describe('semana en curso', () => {
  it('días ya empezados de la semana', () => {
    expect(daysElapsed('2026-11-16', '2026-11-16')).toBe(1)
    expect(daysElapsed('2026-11-16', '2026-11-17')).toBe(2)
    expect(daysElapsed('2026-11-16', '2026-11-22')).toBe(7)
    // Una semana ya cerrada cuenta entera.
    expect(daysElapsed('2026-11-09', '2026-11-17')).toBe(7)
  })
  it('se compara con los mismos días de la anterior, no con sus 7', () => {
    // Semana anterior: lunes y miércoles con el mismo recorrido. Un martes solo cuenta el lunes.
    const prev = weekSummary([...day('2026-11-16'), ...day('2026-11-18')], [casa, gym], '2026-11-16')
    const now = weekSummary(day('2026-11-23'), [casa, gym], '2026-11-23')
    const n = daysElapsed('2026-11-23', '2026-11-24')
    expect(firstDays(prev, n, (d) => d.meters)).toBe(prev.days[0].meters)
    expect(delta(now.meters, firstDays(prev, n, (d) => d.meters))).toBe(0)
    expect(delta(now.meters, prev.meters)).toBe(-50)
    expect(firstDays(prev, 7, (d) => d.meters)).toBe(prev.meters)
  })
})
