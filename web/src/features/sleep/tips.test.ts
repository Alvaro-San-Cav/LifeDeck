import { describe, expect, it } from 'vitest'
import { addDays } from '../../lib/dates'
import { baseline, sleepTip } from './tips'
import type { SleepLog } from './types'

const T = { target_bed: '23:30', target_wake: '07:30', target_hours: 8 }
const iso = (d: string, hm: string) => new Date(`${d}T${hm}:00`).toISOString()
function n(date: string, bed: string, wake: string, extra: Partial<SleepLog> = {}): SleepLog {
  return {
    id: date, user_id: 'u', date,
    bed_at: iso(Number(bed.slice(0, 2)) >= 12 ? addDays(date, -1) : date, bed), wake_at: iso(date, wake),
    quality: null, note: null, updated_at: '', ...extra,
  }
}
const g = (totalH: number, remH: number, deepH: number) => ({
  score: 80, total_s: totalH * 3600, rem_s: remH * 3600, deep_s: deepH * 3600, light_s: null, awake_s: null,
})
const D = '2026-11-16'
const past = (k: number, bed = '23:30', wake = '07:30', extra: Partial<SleepLog> = {}) =>
  Array.from({ length: k }, (_, i) => n(addDays(D, -(i + 1)), bed, wake, extra))

describe('baseline', () => {
  it('mediana dormido, horario habitual y fases medias', () => {
    const b = baseline(past(10, '23:30', '07:30', { garmin: g(7.5, 1.6, 1.2) }))
    expect(b.asleep).toBe(450)
    expect(b.bed).toBe(1410)
    expect(b.wake).toBe(450)
    expect(Math.round(b.remPct!)).toBe(21)
  })
})

describe('sleepTip', () => {
  it('sin noche: pide registrar', () => {
    expect(sleepTip(null, [], T)!.tone).toBe('warning')
  })
  it('<6 h: rojo, siesta corta y acostarse 30 min antes', () => {
    const tip = sleepTip(n(D, '01:30', '07:00'), past(10), T)!
    expect(tip.tone).toBe('danger')
    expect(tip.text).toContain('23:00')
    expect(tip.why).toMatch(/AASM/)
  })
  it('levantarse >1 h más tarde que TU hora habitual', () => {
    const tip = sleepTip(n(D, '23:30', '09:15'), past(10), T)!
    expect(tip.text).toMatch(/más tarde de lo habitual \(07:30\)/)
  })
  it('se compara con tu horario, no con el objetivo: si siempre te levantas a las 9, levantarte a las 9 no avisa', () => {
    const tip = sleepTip(n(D, '01:00', '09:00'), past(10, '01:00', '09:00'), T)!
    expect(tip.text).not.toMatch(/más tarde de lo habitual/)
  })
  it('acostarse >1 h más tarde de lo habitual: corte de cafeína 6 h antes del objetivo', () => {
    const tip = sleepTip(n(D, '01:00', '08:00'), past(10), T)!
    expect(tip.text).toContain('17:30')
  })
  it('REM muy por debajo de tu media (Garmin)', () => {
    const tip = sleepTip(n(D, '23:30', '07:30', { garmin: g(7.5, 0.8, 1.2) }), past(10, '23:30', '07:30', { garmin: g(7.5, 1.7, 1.2) }), T)!
    expect(tip.text).toMatch(/REM bajo para ti/)
  })
  it('sin duración (solo la hora de levantarse y sin Garmin) no dice «buena noche»', () => {
    const tip = sleepTip({ ...n(D, '23:30', '05:00'), bed_at: null }, past(10), T)!
    expect(tip.tone).toBe('warning')
    expect(tip.text).toMatch(/^Falta la hora/)
    expect(tip.text).not.toMatch(/Buena noche/)
  })
  it('buena noche', () => {
    const tip = sleepTip(n(D, '23:30', '07:30', { garmin: g(7.6, 1.7, 1.2) }), past(10, '23:30', '07:30', { garmin: g(7.5, 1.7, 1.2) }), T)!
    expect(tip.tone).toBe('success')
  })
})
