import { describe, expect, it } from 'vitest'
import { parseNagerHolidays, workAllows, type WorkScheduleRow } from '../../../../supabase/functions/nudges/logic'

const s: WorkScheduleRow = {
  blocks: { '0': [['09:00', '14:00'], ['15:00', '18:00']], '4': [['08:00', '15:00']] },
  use_holidays: true,
  local: 'madrid',
  days_off: [{ from: '2026-12-22', to: '2026-12-31' }],
  region: 'ES-MD',
}

describe('aviso de levantarse y horario de trabajo (servidor)', () => {
  it('sin horario no restringe', () => {
    expect(workAllows(null, '2026-11-21', 600, [])).toBe(true)
    expect(workAllows({ ...s, blocks: {} }, '2026-11-21', 600, [])).toBe(true)
  })
  it('solo dentro de los tramos del día', () => {
    // Lunes 16/11.
    expect(workAllows(s, '2026-11-16', 10 * 60, [])).toBe(true)
    expect(workAllows(s, '2026-11-16', 14 * 60 + 30, [])).toBe(false)
    expect(workAllows(s, '2026-11-16', 18 * 60, [])).toBe(false)
    // Martes sin horario.
    expect(workAllows(s, '2026-11-17', 10 * 60, [])).toBe(false)
  })
  it('festivos, locales de Madrid y vacaciones', () => {
    expect(workAllows(s, '2026-12-07', 10 * 60, ['2026-12-07'])).toBe(false)
    // 15/05/2026 es viernes: San Isidro.
    expect(workAllows(s, '2026-05-15', 10 * 60, [])).toBe(false)
    expect(workAllows(s, '2026-12-28', 10 * 60, [])).toBe(false)
    expect(workAllows({ ...s, use_holidays: false }, '2026-12-07', 10 * 60, ['2026-12-07'])).toBe(true)
  })
  it('Nager: nacionales y de tu comunidad', () => {
    const json = [
      { date: '2026-12-08', global: true, counties: null, types: ['Public'] },
      { date: '2026-05-02', global: false, counties: ['ES-MD'], types: ['Public'] },
      { date: '2026-04-23', global: false, counties: ['ES-AR'], types: ['Public'] },
    ]
    expect(parseNagerHolidays(json, 'ES-MD')).toEqual(['2026-12-08', '2026-05-02'])
  })
})
