import { describe, expect, it } from 'vitest'
import { EMPTY_SCHEDULE, PRESET, blocksOn, busyOn, dayOffReason, fmtBlocks, hasSchedule, upcomingOff, type WorkSchedule } from './work'

const s: WorkSchedule = { ...EMPTY_SCHEDULE, blocks: PRESET, local: 'madrid', days_off: [{ from: '2026-12-22', to: '2026-12-31', label: 'Navidad' }] }
const holidays = [{ date: '2026-12-08', name: 'Inmaculada Concepción' }]

describe('horario de trabajo', () => {
  it('bloques de un laborable (miércoles 18/11)', () => {
    expect(fmtBlocks(blocksOn(s, '2026-11-18', holidays))).toBe('09:00–14:00 · 15:00–18:00')
    const b = busyOn(s, '2026-11-18', holidays)
    expect(b[0].start).toBe(new Date('2026-11-18T09:00').getTime())
  })
  it('fin de semana no se trabaja', () => {
    expect(blocksOn(s, '2026-11-21', holidays)).toEqual([])
  })
  it('festivo oficial, local de Madrid y vacaciones', () => {
    expect(dayOffReason(s, '2026-12-08', holidays)).toBe('Festivo · Inmaculada Concepción')
    expect(dayOffReason(s, '2026-11-09', holidays)).toBe('Festivo · Nuestra Señora de la Almudena')
    expect(dayOffReason(s, '2026-12-23', holidays)).toBe('Navidad')
    expect(blocksOn(s, '2026-12-08', holidays)).toEqual([])
  })
  it('sin festivos activados, el festivo se trabaja (pero las vacaciones no)', () => {
    const t = { ...s, use_holidays: false }
    expect(dayOffReason(t, '2026-12-08', holidays)).toBeNull()
    expect(dayOffReason(t, '2026-12-23', holidays)).toBe('Navidad')
  })
  it('próximos días libres solo si caen en día de trabajo', () => {
    const up = upcomingOff(s, '2026-12-01', holidays, 31)
    expect(up[0]).toEqual({ date: '2026-12-08', reason: 'Festivo · Inmaculada Concepción' })
    // 22–31: 26 y 27 son fin de semana y no salen.
    expect(up.filter((x) => x.reason === 'Navidad').map((x) => x.date)).not.toContain('2026-12-26')
  })
  it('hay horario', () => {
    expect(hasSchedule(EMPTY_SCHEDULE)).toBe(false)
    expect(hasSchedule(s)).toBe(true)
  })
})
