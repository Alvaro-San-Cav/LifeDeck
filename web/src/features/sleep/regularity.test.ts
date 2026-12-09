import { describe, expect, it } from 'vitest'
import { addDays } from '../../lib/dates'
import {
  asleepBand,
  jetlagBand,
  nightInterval,
  regularity,
  regularityCopy,
  sleepRegularityIndex,
  socialJetlagMin,
  sriBand,
  timingStdBand,
} from './regularity'
import type { SleepLog } from './types'

const iso = (date: string, hhmm: string) => {
  const [y, m, d] = date.split('-').map(Number)
  const [h, mi] = hhmm.split(':').map(Number)
  return new Date(y, m - 1, d, h, mi).toISOString()
}
/** Noche de la fila `date`: acostarse la víspera (si ≥12:00) y levantarse en `date`. */
function night(date: string, bed: string, wake: string, garminMin?: number): SleepLog {
  const bedDate = Number(bed.slice(0, 2)) >= 12 ? addDays(date, -1) : date
  return {
    id: date,
    user_id: 'u',
    date,
    bed_at: iso(bedDate, bed),
    wake_at: iso(date, wake),
    quality: null,
    note: null,
    garmin: garminMin ? { score: null, total_s: garminMin * 60, deep_s: null, light_s: null, rem_s: null, awake_s: null } : null,
    updated_at: '',
  }
}
const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => addDays(from, i))

describe('regularity', () => {
  it('intervalo relativo a la medianoche de la fila', () => {
    expect(nightInterval(night('2026-11-10', '23:30', '07:30'))).toEqual({ bed: -30, wake: 450 })
    expect(nightInterval(night('2026-11-10', '00:30', '08:00'))).toEqual({ bed: 30, wake: 480 })
  })

  it('SRI 100 con horario idéntico; baja con horarios cambiantes', () => {
    const same = days('2026-11-02', 7).map((d) => night(d, '23:30', '07:30'))
    expect(sleepRegularityIndex(same)).toBe(100)
    const messy = days('2026-11-02', 7).map((d, i) => (i % 2 ? night(d, '01:30', '09:30') : night(d, '23:00', '07:00')))
    const sri = sleepRegularityIndex(messy)!
    expect(sri).toBeLessThan(75)
    expect(sriBand(sri)).toBe('poor')
  })

  it('SRI null con pocas noches consecutivas', () => {
    expect(sleepRegularityIndex(days('2026-11-02', 4).map((d) => night(d, '23:30', '07:30')))).toBeNull()
  })

  it('jet lag social: finde 2 h más tarde', () => {
    const logs = days('2026-11-02', 14).map((d) => {
      const wd = new Date(d + 'T12:00').getDay()
      return wd === 0 || wd === 6 ? night(d, '01:30', '09:30') : night(d, '23:30', '07:30')
    })
    expect(socialJetlagMin(logs)).toBe(120)
    expect(jetlagBand(120)).toBe('poor')
  })

  it('métricas completas y sueño medio usa Garmin si existe', () => {
    const logs = days('2026-11-02', 7).map((d) => night(d, '23:30', '07:30', 420))
    const r = regularity(logs)
    expect(r.nights).toBe(7)
    expect(r.bedStd).toBe(0)
    expect(r.wakeStd).toBe(0)
    expect(r.durationStd).toBe(0)
    expect(r.avgAsleep).toBe(420)
    expect(asleepBand(r.avgAsleep!)).toBe('good')
  })

  it('textos redondean antes de partir en horas (nunca "1 h 60 min")', () => {
    expect(regularityCopy('timing', 'poor', 119.7)).toBe('Varías ±2 h, por encima de 1 h.')
    expect(regularityCopy('jetlag', 'ok', 59.6)).toBe('El finde te desplazas 1 h; procura menos de 1 h.')
  })

  it('sueño medio corto: 5 h 59 min está «por debajo de 6 h», no «muy por debajo»', () => {
    expect(regularityCopy('asleep', 'poor', 359)).toBe('Por debajo de 6 h.')
    expect(regularityCopy('asleep', 'poor', 620)).toBe('Más de 10 h de forma habitual.')
  })

  it('bandas en los bordes', () => {
    expect(timingStdBand(30)).toBe('good')
    expect(timingStdBand(31)).toBe('ok')
    expect(timingStdBand(61)).toBe('poor')
    expect(sriBand(85)).toBe('good')
    expect(sriBand(74)).toBe('poor')
    expect(asleepBand(359)).toBe('poor')
    expect(asleepBand(560)).toBe('ok')
  })
})
