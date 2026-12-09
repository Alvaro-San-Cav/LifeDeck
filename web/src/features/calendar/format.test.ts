import { describe, expect, it } from 'vitest'
import type { ISODate } from '../../types/db'
import { dayLabel, nextUpWhen, relDay } from './format'

const today = '2026-11-19' as ISODate // jueves

describe('relDay', () => {
  it('hoy, mañana y ayer por nombre', () => {
    expect(relDay(today, today)).toBe('Hoy')
    expect(relDay('2026-11-20' as ISODate, today)).toBe('Mañana')
    expect(relDay('2026-11-18' as ISODate, today)).toBe('Ayer')
  })
  it('resto: día de la semana, número y mes corto; el año solo si no es el actual', () => {
    expect(relDay('2026-11-23' as ISODate, today)).toBe('lunes 23 nov')
    expect(relDay('2027-01-04' as ISODate, today)).toBe('lunes 4 ene 2027')
  })
  it('mañana cruzando de año', () => {
    expect(relDay('2027-01-01' as ISODate, '2026-12-31' as ISODate)).toBe('Mañana')
  })
})

describe('dayLabel', () => {
  it('con "de" y "Hoy ·" delante si es hoy', () => {
    expect(dayLabel(today, today)).toBe('Hoy · jueves 19 de noviembre')
    expect(dayLabel('2026-11-20' as ISODate, today)).toBe('viernes 20 de noviembre')
  })
  it('añade el año si no es el actual', () => {
    expect(dayLabel('2027-02-01' as ISODate, today)).toBe('lunes 1 de febrero de 2027')
  })
})

describe('nextUpWhen', () => {
  const now = new Date(2026, 10, 19, 23, 30)
  it('HOY y MAÑANA según el día local, no las 24 h', () => {
    expect(nextUpWhen(new Date(2026, 10, 19, 23, 50), now)).toBe('HOY')
    expect(nextUpWhen(new Date(2026, 10, 20, 0, 10), now)).toBe('MAÑANA')
  })
  it('más adelante: día de la semana abreviado y número', () => {
    const s = nextUpWhen(new Date(2026, 10, 23, 9, 0), now)
    expect(s).toMatch(/^LUN.*23$/)
    expect(s).not.toContain('.')
  })
})
