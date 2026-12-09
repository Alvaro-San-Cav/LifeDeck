import { describe, expect, it } from 'vitest'
import { signed } from './format'

describe('diferencias con signo', () => {
  it('redondea antes de poner el signo: nunca «-0» ni «+0»', () => {
    expect(signed(-0.3)).toBe('0')
    expect(signed(0.4)).toBe('0')
    expect(signed(0)).toBe('0')
  })
  it('más con «+» y menos con «−» (no guion)', () => {
    expect(signed(12.4)).toBe('+12')
    expect(signed(-14.6)).toBe('−15')
    expect(signed(-0.26, 1)).toBe('−0,3')
    expect(signed(-0.04, 1)).toBe('0,0')
  })
})
