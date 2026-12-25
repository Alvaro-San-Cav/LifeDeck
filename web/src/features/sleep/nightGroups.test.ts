import { describe, expect, it } from 'vitest'
import { clearDiff } from './nightGroups'

describe('clearDiff', () => {
  it('ve una diferencia clara aunque cruce la medianoche', () => {
    const r = clearDiff({ a: [70, 65, 80, 60], b: [1430, 1435, 5, 1425] }, { a: [360, 350, 370, 365], b: [430, 420, 440, 425] })
    expect(r).toEqual({ bedClear: true, sleepClear: true })
  })
  it('no afirma nada con tres noches sueltas y horarios que bailan', () => {
    const r = clearDiff({ a: [60, 1400, 20], b: [1380, 30, 1430, 90, 1410] }, { a: [420, 300, 480], b: [400, 450, 380, 430, 470] })
    expect(r).toEqual({ bedClear: false, sleepClear: false })
  })
})
