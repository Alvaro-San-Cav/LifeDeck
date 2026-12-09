// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { fmtD, hhmm } from './fmt'

describe('fmtD', () => {
  it('fecha ISO a DD/MM/YYYY', () => {
    expect(fmtD('2026-11-19')).toBe('19/11/2026')
  })
  it('con un timestamp usa solo la fecha', () => {
    expect(fmtD('2026-11-19T08:30:00+00:00')).toBe('19/11/2026')
  })
})

describe('hhmm', () => {
  it('minutos del día a HH:MM, dando la vuelta a medianoche', () => {
    expect(hhmm(0)).toBe('00:00')
    expect(hhmm(605)).toBe('10:05')
    expect(hhmm(1439.6)).toBe('00:00')
    expect(hhmm(1500)).toBe('01:00')
    expect(hhmm(-30)).toBe('23:30')
  })
  it('sin dato válido no pinta NaN', () => {
    expect(hhmm(Number.NaN)).toBe('--:--')
    expect(hhmm(Number.POSITIVE_INFINITY)).toBe('--:--')
  })
})
