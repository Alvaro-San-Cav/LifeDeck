import { describe, expect, it } from 'vitest'
import { editableQty, parseQty } from './qty'

describe('editableQty', () => {
  it('no agrupa miles ni usa coma (el campo debe poder releerlo)', () => {
    expect(editableQty(12345.5)).toBe('12345.5')
    expect(editableQty(10000)).toBe('10000')
    expect(editableQty(2.5)).toBe('2.5')
    expect(parseQty(editableQty(12345.5))).toBe(12345.5)
  })
  it('redondea a 2 decimales y tolera valores raros', () => {
    expect(editableQty(1 / 3)).toBe('0.33')
    expect(editableQty(Number.NaN)).toBe('0')
    expect(editableQty(undefined)).toBe('0')
  })
})

describe('parseQty', () => {
  it('acepta coma o punto decimal', () => {
    expect(parseQty('2,5')).toBe(2.5)
    expect(parseQty(' 3.25 ')).toBe(3.25)
  })
  it('null si está vacío o no es un número', () => {
    expect(parseQty('')).toBeNull()
    expect(parseQty('abc')).toBeNull()
    expect(parseQty('1.000,5')).toBeNull()
  })
})
