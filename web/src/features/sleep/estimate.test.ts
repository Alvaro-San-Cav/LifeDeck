import { describe, expect, it } from 'vitest'
import { estimateNight, nightStats } from './estimate'
import type { SleepLog } from './types'

const iso = (d: string, t: string) => `${d}T${t}:00Z`

function log(date: string, bed: string, wake: string, garmin: SleepLog['garmin'] = null): SleepLog {
  const prev = new Date(Date.parse(date + 'T00:00:00Z') - 86_400_000).toISOString().slice(0, 10)
  return { id: date, user_id: 'u', date, bed_at: iso(bed < '12:00' ? date : prev, bed), wake_at: iso(date, wake), quality: null, note: null, garmin, updated_at: '' }
}

// 8 h en cama: 7.5 h dormido + 30 min despierto; profundo 20 %, REM 25 %.
const g = (score: number | null, totalH = 7.5) => ({
  score,
  total_s: totalH * 3600,
  awake_s: 1800,
  deep_s: totalH * 3600 * 0.2,
  rem_s: totalH * 3600 * 0.25,
  light_s: totalH * 3600 * 0.55,
})
const history = ['2026-11-01', '2026-11-02', '2026-11-03'].map((d) => log(d, '23:00', '07:00', g(null)))

describe('estimateNight', () => {
  it('aplica tus proporciones a las horas de la noche', () => {
    const e = estimateNight(log('2026-11-10', '00:00', '06:00'), history)!
    expect(e.estimated).toBe(true)
    expect(e.basis).toBe(3)
    expect(e.awake_s).toBe(Math.round(6 * 3600 * (1800 / (8 * 3600))))
    expect(e.total_s).toBe(6 * 3600 - e.awake_s!)
    expect(e.deep_s).toBe(Math.round(e.total_s! * 0.2))
    expect(e.rem_s).toBe(Math.round(e.total_s! * 0.25))
    expect(e.light_s).toBe(e.total_s! - e.deep_s! - e.rem_s!)
    expect(e.score).toBeNull()
  })

  it('null sin horas o con pocas noches de referencia', () => {
    expect(estimateNight({ bed_at: null, wake_at: iso('2026-11-10', '07:00') }, history)).toBeNull()
    expect(estimateNight(log('2026-11-10', '23:00', '07:00'), history.slice(0, 2))).toBeNull()
  })

  it('puntuación por recta horas → puntuación con ≥5 noches puntuadas', () => {
    const scored = [6, 6.5, 7, 7.5, 8].map((h, i) => log(`2026-11-0${i + 1}`, '23:00', '07:00', g(40 + h * 5, h)))
    const e = estimateNight(log('2026-11-10', '23:00', '07:00'), scored)!
    // total ≈ 7.5 h → 40 + 7.5·5 = 77.5
    expect(e.score).toBeGreaterThanOrEqual(77)
    expect(e.score).toBeLessThanOrEqual(78)
  })

  it('nightStats prefiere los datos reales de Garmin', () => {
    const real = log('2026-11-10', '23:00', '07:00', g(80))
    expect(nightStats(real, history)).toBe(real.garmin)
    expect(nightStats(undefined, history)).toBeNull()
  })

  it('nightStats estima si Garmin solo trae la puntuación (y la conserva)', () => {
    const scoreOnly = log('2026-11-10', '23:00', '07:00', { score: 77, total_s: null, deep_s: null, light_s: null, rem_s: null, awake_s: null })
    const s = nightStats(scoreOnly, history)!
    expect(s).toMatchObject({ estimated: true, score: 77 })
    expect(s.deep_s).toBeGreaterThan(0)
    // Sin base para estimar: lo que haya de Garmin.
    expect(nightStats(scoreOnly, [])).toBe(scoreOnly.garmin)
  })
})
