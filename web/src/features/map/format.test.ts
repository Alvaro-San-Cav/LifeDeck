import { describe, expect, it } from 'vitest'
import { ago, agoDays, dayTitle, daysBack } from './format'

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime()

describe('ago', () => {
  const now = at(2026, 11, 19, 12)
  it('minutos, horas y días', () => {
    expect(ago(now, now)).toBe('ahora')
    expect(ago(now + 60_000, now)).toBe('ahora')
    expect(ago(now - 12 * 60_000, now)).toBe('hace 12 min')
    expect(ago(now - 3 * 3600_000, now)).toBe('hace 3 h')
    expect(ago(now - 4 * 86_400_000, now)).toBe('hace 4 días')
  })
})

describe('agoDays', () => {
  it('cuenta días de calendario, no bloques de 24 h', () => {
    const now = at(2026, 11, 19, 8)
    expect(agoDays(at(2026, 11, 19, 7), now)).toBe('hoy')
    expect(agoDays(at(2026, 11, 18, 23), now)).toBe('ayer')
    expect(agoDays(at(2026, 11, 17, 9), now)).toBe('hace 2 días')
  })
  it('sin visitas', () => {
    expect(agoDays(null, at(2026, 11, 19))).toBe('sin visitas')
  })
  it('cruza el cambio de hora sin desfase', () => {
    expect(agoDays(at(2026, 10, 24, 12), at(2026, 10, 26, 12))).toBe('hace 2 días')
  })
})

describe('daysBack y dayTitle', () => {
  it('días hasta hoy', () => {
    expect(daysBack('2026-11-19', '2026-11-19')).toBe(0)
    expect(daysBack('2026-11-12', '2026-11-19')).toBe(7)
    expect(daysBack('2026-11-19', '2026-11-12')).toBe(-7)
  })
  it('hoy, ayer y fecha larga', () => {
    expect(dayTitle('2026-11-19', '2026-11-19')).toBe('Hoy')
    expect(dayTitle('2026-11-18', '2026-11-19')).toBe('Ayer')
    expect(dayTitle('2026-11-12', '2026-11-19')).toMatch(/jueves/)
  })
})
