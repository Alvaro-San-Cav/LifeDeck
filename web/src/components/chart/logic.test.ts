import { describe, expect, it } from 'vitest'
import { heatLevel, hourTicks, nearestIndex, niceTicks, paddedDomain, pickEvenly, segments } from './logic'

describe('lógica de gráficas', () => {
  it('niceTicks: marcas redondas dentro del rango', () => {
    const t = niceTicks(3, 97)
    expect(t.length).toBeGreaterThan(1)
    for (const v of t) {
      expect(v).toBeGreaterThanOrEqual(3)
      expect(v).toBeLessThanOrEqual(97)
    }
    // Sin ruido de coma flotante (0,30000000000000004).
    for (const v of niceTicks(0, 0.5)) expect(String(v).length).toBeLessThan(5)
  })
  it('hourTicks: horas en punto, sin pasar de cinco', () => {
    const at = (h: number, m = 0) => new Date(2026, 10, 16, h, m).getTime()
    expect(hourTicks(at(14, 31), at(26, 51)).map((t) => new Date(t).getHours())).toEqual([15, 18, 21, 0])
    expect(hourTicks(at(6), at(8)).map((t) => new Date(t).getHours())).toEqual([6, 7, 8])
  })
  it('nearestIndex: el más cercano, también fuera de los extremos; −1 sin puntos', () => {
    expect(nearestIndex([0, 10, 20], 14)).toBe(1)
    expect(nearestIndex([0, 10, 20], 16)).toBe(2)
    expect(nearestIndex([0, 10, 20], -5)).toBe(0)
    expect(nearestIndex([0, 10, 20], 99)).toBe(2)
    expect(nearestIndex([], 1)).toBe(-1)
  })
  it('segments: corta en los huecos y en los null', () => {
    const p = (x: number, y: number | null = 1) => ({ x, y })
    expect(segments([p(0), p(1), p(9), p(10)], 3).map((s) => s.length)).toEqual([2, 2])
    expect(segments([p(0), p(1, null), p(2)], undefined).map((s) => s.length)).toEqual([1, 1])
  })
  it('paddedDomain: deja aire y no se queda sin altura con todo igual', () => {
    const [a, b] = paddedDomain([5, 5, 5])
    expect(b).toBeGreaterThan(a)
    const [lo, hi] = paddedDomain([0, 10])
    expect(lo).toBeLessThan(0)
    expect(hi).toBeGreaterThan(10)
  })
  it('pickEvenly: incluye los extremos y no repite', () => {
    const i = pickEvenly(['a', 'b', 'c', 'd', 'e', 'f', 'g'], 3).map((t) => t.i)
    expect(i[0]).toBe(0)
    expect(i[i.length - 1]).toBe(6)
    expect(new Set(i).size).toBe(i.length)
    expect(pickEvenly(['a'], 4)).toHaveLength(1)
  })
  it('heatLevel: 0 solo sin nada; el máximo es 4', () => {
    expect([0, 1, 50, 100].map((v) => heatLevel(v, 100))).toEqual([0, 1, 2, 4])
    expect(heatLevel(3, 0)).toBe(0)
  })
})
