import { describe, expect, it } from 'vitest'
import { beatsChance, corrP, effectivePairs, groupsP, lag1, tTest } from './chance'

function rng(seed: number) {
  let s = seed
  return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296
}

describe('¿azar?', () => {
  it('t de Student: valores de tabla', () => {
    expect(tTest(2.228, 10)).toBeCloseTo(0.05, 3)
    expect(tTest(-2.0423, 30)).toBeCloseTo(0.05, 3)
    expect(tTest(12.706, 1)).toBeCloseTo(0.05, 3)
    expect(tTest(0, 5)).toBe(1)
    expect(tTest(Infinity, 5)).toBe(0)
  })
  it('correlación: la misma r convence con 60 pares y no con 12', () => {
    expect(corrP(0.4, 60)).toBeLessThan(0.01)
    expect(corrP(0.4, 12)).toBeGreaterThan(0.1)
    expect(corrP(1, 10)).toBe(0)
    expect(corrP(0.9, 3)).toBe(1)
  })
  it('dos series que suben despacio valen por muchos menos días', () => {
    const up = Array.from({ length: 60 }, (_, i) => i)
    expect(lag1(up)).toBeGreaterThan(0.9)
    expect(effectivePairs(up, up)).toBeLessThan(10)
    const zig = up.map((i) => (i % 2 ? 1 : -1))
    expect(effectivePairs(up, zig)).toBe(60)
  })
  it('grupos: clara, dudosa, iguales y sin variación', () => {
    expect(groupsP([50, 52, 51, 49, 53], [60, 61, 59, 62, 60])).toBeLessThan(0.001)
    expect(groupsP([480, 300, 520], [410, 395, 420, 380, 430])).toBeGreaterThan(0.2)
    expect(groupsP([5, 5, 5], [5, 5, 5])).toBe(1)
    expect(groupsP([8, 8, 8], [6, 6, 6])).toBe(0)
    const a = [50, 52, 51, 49, 53, 51, 50]
    const b = [53, 54, 52, 55, 53, 51, 54]
    expect(groupsP(a, b, 0.6)).toBeGreaterThan(groupsP(a, b))
  })
  it('mirando 20 cosas sin nada detrás, casi nunca enseña ninguna; una de verdad sí sale', () => {
    const r = rng(11)
    let shown = 0
    for (let k = 0; k < 300; k++) {
      const ps = Array.from({ length: 20 }, () => groupsP(Array.from({ length: 6 }, r), Array.from({ length: 20 }, r)))
      if (beatsChance(ps, (p) => p).size) shown++
    }
    expect(shown / 300).toBeLessThan(0.13)
    expect(beatsChance([0.0001, 0.3, 0.6, 0.2, 0.9], (p) => p)).toEqual(new Set([0.0001]))
    expect(beatsChance([], () => 0).size).toBe(0)
  })
})
