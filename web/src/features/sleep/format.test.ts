import { describe, expect, it } from 'vitest'
import { formatDayEs, formatHoursEs, garminSleepLine, weekdayLetter } from './format'

describe('format', () => {
  it('horas con coma decimal es-ES', () => {
    expect(formatHoursEs(7.5)).toBe('7,5 h')
    expect(formatHoursEs(8)).toBe('8 h')
  })

  it('día corto en español sin puntos', () => {
    expect(formatDayEs('2026-11-15')).toBe('dom, 15 nov')
    expect(weekdayLetter('2026-11-16')).toBe('L')
  })

  it('línea de Garmin y de estimación', () => {
    expect(garminSleepLine(null)).toBeNull()
    expect(garminSleepLine({ score: 82, total_s: 1, deep_s: 4800, light_s: null, rem_s: null, awake_s: 720 })).toBe(
      'Garmin 82 · profundo 1 h 20 · despierto 12 min',
    )
    expect(
      garminSleepLine({ score: 78, total_s: 1, deep_s: null, light_s: null, rem_s: null, awake_s: null, estimated: true }),
    ).toBe('≈ Estimado · puntuación 78')
  })
})
