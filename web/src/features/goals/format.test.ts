import { describe, expect, it } from 'vitest'
import type { Goal } from '../../types/db'
import { fmtDate, paceLine, parseNum, pctLabel, projectFinish, quickSteps } from './format'
import { computePace } from './pace'

const g = (over: Partial<Goal>): Goal => ({
  id: 'g',
  user_id: 'u',
  title: 't',
  emoji: null,
  start_value: 0,
  current_value: 0,
  target_value: 10,
  unit: null,
  start_date: '2026-01-01',
  deadline: null,
  completed_at: null,
  sort_order: 0,
  archived: false,
  note: null,
  category: null,
  created_at: '',
  ...over,
})

describe('format', () => {
  it('atajos según sentido y tamaño de la meta', () => {
    expect(quickSteps(g({ target_value: 24 }))).toEqual([1, 5, 10])
    expect(quickSteps(g({ target_value: 6 }))).toEqual([1, 5])
    expect(quickSteps(g({ start_value: 80, target_value: 75 }))).toEqual([-1, -5])
  })

  it('línea de ritmo', () => {
    const goal = g({ current_value: 5, deadline: '2026-01-10' })
    expect(paceLine(computePace(goal, '2026-01-06'))).toBe('Faltan 5 · 1/día · 5 días')
  })

  it('proyección al ritmo medio', () => {
    // 5 en 5 días (1/día) → faltan 5 → 5 días más.
    const goal = g({ current_value: 5 })
    expect(projectFinish(goal, computePace(goal, '2026-01-05'), '2026-01-05')).toBe('2026-01-10')
    const still = g({})
    expect(projectFinish(still, computePace(still, '2026-01-05'), '2026-01-05')).toBeNull()
  })

  it('fechas en español', () => {
    expect(fmtDate('2026-03-03', '2026-01-01')).toBe('3 de marzo')
    expect(fmtDate('2027-03-03', '2026-01-01')).toBe('3 de marzo de 2027')
  })

  it('números en formato es-ES (coma decimal y punto de miles)', () => {
    expect(parseNum('2,5')).toBe(2.5)
    expect(parseNum('2.5')).toBe(2.5)
    expect(parseNum('10.000')).toBe(10000)
    expect(parseNum('1.234,5')).toBe(1234.5)
    expect(parseNum(' 75 ')).toBe(75)
    expect(parseNum('-3,25')).toBe(-3.25)
    expect(parseNum('')).toBeNaN()
    expect(parseNum('abc')).toBeNaN()
  })

  it('porcentaje: no muestra 100 hasta llegar', () => {
    expect(pctLabel(0.996)).toBe(99)
    expect(pctLabel(1)).toBe(100)
    expect(pctLabel(0.5)).toBe(50)
    expect(pctLabel(0.004)).toBe(0)
    expect(pctLabel(Number.NaN)).toBe(0)
  })
})
