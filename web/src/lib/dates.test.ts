// @vitest-environment node
import { addDays, daysBetween, localDateOf, timeLocal, todayLocal, weekdayMon0 } from './dates'

describe('dates', () => {
  it('todayLocal respeta la zona horaria', () => {
    const now = new Date('2026-03-01T23:30:00Z')
    expect(todayLocal('UTC', now)).toBe('2026-03-01')
    expect(todayLocal('Europe/Madrid', now)).toBe('2026-03-02')
    expect(todayLocal('America/New_York', now)).toBe('2026-03-01')
  })
  it('timeLocal', () => {
    expect(timeLocal('Europe/Madrid', new Date('2026-07-01T06:05:00Z'))).toBe('08:05')
    // Formateador cacheado por zona: cambiar de zona no reutiliza el de otra.
    expect(timeLocal('UTC', new Date('2026-07-01T06:05:00Z'))).toBe('06:05')
    expect(timeLocal('Europe/Madrid', new Date('2026-01-01T23:59:00Z'))).toBe('00:59')
  })
  it('addDays cruza meses y años', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })
  it('daysBetween', () => {
    expect(daysBetween('2026-01-01', '2026-01-31')).toBe(30)
  })
  it('localDateOf convierte un timestamptz UTC a la fecha local', () => {
    // 00:30 en Madrid del 16 nov = 23:30Z del 15
    expect(localDateOf('2026-11-15T23:30:00+00:00', 'Europe/Madrid')).toBe('2026-11-16')
    expect(localDateOf('2026-11-15T23:30:00Z', 'UTC')).toBe('2026-11-15')
    // 21:00 en Nueva York del 15 = 02:00Z del 16
    expect(localDateOf('2026-11-16T02:00:00.123456+00:00', 'America/New_York')).toBe('2026-11-15')
    expect(localDateOf('2026-11-16 02:00:00+00', 'America/New_York')).toBe('2026-11-15')
  })
  it('localDateOf: fecha sin hora tal cual; basura = null', () => {
    expect(localDateOf('2026-11-16', 'America/New_York')).toBe('2026-11-16')
    expect(localDateOf('', 'UTC')).toBeNull()
    expect(localDateOf(null, 'UTC')).toBeNull()
    expect(localDateOf('ayer', 'UTC')).toBeNull()
  })
  it('weekdayMon0: lunes = 0', () => {
    expect(weekdayMon0('2026-11-16')).toBe(0)
    expect(weekdayMon0('2026-11-15')).toBe(6)
  })
})
