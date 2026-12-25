import { describe, expect, it } from 'vitest'
import { parseFigure, writeFigure } from './CountUp'

describe('CountUp', () => {
  it('lee la cifra y la vuelve a escribir igual', () => {
    for (const t of ['1.234,5 €', '95 mg', '−12 %', '0,0 UBE', '12.345', '53,4']) {
      const f = parseFigure(t)!
      expect(writeFigure(f, f.value)).toBe(t)
    }
  })
  it('no cuenta horas, fracciones ni duraciones: los valores intermedios no tendrían sentido', () => {
    for (const t of ['22:00', '7 h 57 min', '2/3', '—']) expect(parseFigure(t)).toBeNull()
  })
})
