import { describe, expect, it } from 'vitest'
import { minutesToHHMM, nightMinutes, planBedtime } from '../../../../supabase/functions/_shared/bedtime.ts'
import { buildNudgePayload, DEFAULT_NUDGE_SETTINGS } from '../../../../supabase/functions/nudges/logic.ts'

const night = (date: string, bed: string, wake: string) => ({ bed_at: `${date}T${bed}:00+01:00`, wake_at: `${date}T${wake}:00+01:00` })
// Noches de 6 h (de 01:00 a 07:00): 2 h de deuda cada una frente a 8 h.
const short = ['2026-11-25', '2026-11-26', '2026-11-27'].map((d) => night(d, '01:00', '07:00'))
const ok = ['2026-11-25', '2026-11-26', '2026-11-27'].map((d) => night(d, '00:00', '08:00'))

describe('planBedtime', () => {
  it('sin deuda ni entreno duro, tu hora de siempre', () => {
    const p = planBedtime(ok, '23:30', 8, false)
    expect(p).toMatchObject({ earlierMin: 0, debtMin: 0, reasons: [] })
    expect(minutesToHHMM(p.bedMin)).toBe('23:30')
  })

  it('con deuda adelanta un cuarto (tope 45 min) y lo explica', () => {
    const p = planBedtime(short, '23:30', 8, false)
    expect(p.debtMin).toBe(360)
    expect(p.earlierMin).toBe(45)
    expect(minutesToHHMM(p.bedMin)).toBe('22:45')
    expect(p.reasons[0]).toBe('te faltan 6 h de sueño en las últimas noches')
  })

  it('entreno duro suma 15 min; el total no pasa de 1 h', () => {
    expect(planBedtime(ok, '23:30', 8, true).earlierMin).toBe(15)
    expect(planBedtime(short, '00:15', 8, true)).toMatchObject({ earlierMin: 60, bedMin: 23 * 60 + 15 })
  })

  it('con menos de 3 noches no se calcula deuda; Garmin solo si faltan las horas', () => {
    expect(planBedtime(short.slice(0, 2), '23:30', 8, false).debtMin).toBeNull()
    expect(nightMinutes({ ...short[0], total_s: 7.5 * 3600 })).toBe(360)
    expect(nightMinutes({ bed_at: null, wake_at: null, total_s: 7 * 3600, awake_s: 1800 })).toBe(450)
    expect(nightMinutes({ bed_at: null, wake_at: null })).toBeNull()
  })

  it('una noche larga compensa como mucho 1 h (como la página de sueño)', () => {
    // 2 h + 2 h de deuda − 1 h de crédito (una noche de 11 h) = 3 h.
    const nights = [...short.slice(0, 2), { bed_at: '2026-11-27T22:00:00+01:00', wake_at: '2026-11-28T09:00:00+01:00' }]
    expect(planBedtime(nights, '23:30', 8, false).debtMin).toBe(180)
  })
})

describe('aviso de hora de dormir', () => {
  it('dice por qué va antes de lo normal', () => {
    const p = buildNudgePayload(
      { user_id: 'u', kind: 'bedtime_soon', date: '2026-12-02', delayMin: -30 },
      { settings: { ...DEFAULT_NUDGE_SETTINGS, target_bed: '22:45' }, sleepLog: null, bedReason: 'hoy has entrenado duro' },
    )
    expect(p?.body).toBe('Faltan 30 min para dormir (22:45, antes de lo normal: hoy has entrenado duro). Cierra pantallas.')
  })
})
