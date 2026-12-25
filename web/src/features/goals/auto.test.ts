import { describe, expect, it } from 'vitest'
import { localDateOf } from '../../lib/dates'
import { autoValue, goalUpdates, guessSource, isUntouched, type GoalData } from './auto'

const iso = (s: string) => new Date(s).toISOString()
const d: GoalData = {
  workouts: [
    { started_at: iso('2026-10-30T19:00'), kind: 'run', duration_min: 30, distance_km: 6 },
    { started_at: iso('2026-11-03T19:00'), kind: 'run', duration_min: 50, distance_km: 10.25 },
    { started_at: iso('2026-11-05T08:00'), kind: 'strength', duration_min: 40, distance_km: null },
  ],
  steps: [
    { date: '2026-10-31', steps: 9000 },
    { date: '2026-11-01', steps: 12000 },
    { date: '2026-11-02', steps: null },
  ],
  books: [
    { status: 'read', finished_on: '2026-11-10' },
    { status: 'read', finished_on: '2026-10-01' },
    { status: 'reading', finished_on: null },
  ],
  pages: new Map([
    ['2026-10-31', 20],
    ['2026-11-02', 35],
  ]),
  weights: [
    { date: '2026-11-01', weight_kg: 80.44, body_fat: 18.2 },
    { date: '2026-11-15', weight_kg: 79.06, body_fat: null },
  ],
}
const g = (auto: string, start_value = 0) => ({ auto, start_value, start_date: '2026-11-01' })

describe('metas automáticas', () => {
  it('suman desde el día en que se creó la meta', () => {
    expect(autoValue(g('run_km'), d, localDateOf)).toBe(10.3)
    expect(autoValue(g('workouts', 2), d, localDateOf)).toBe(4)
    expect(autoValue(g('strength'), d, localDateOf)).toBe(1)
    expect(autoValue(g('train_hours'), d, localDateOf)).toBe(1.5)
    expect(autoValue(g('steps'), d, localDateOf)).toBe(12000)
    expect(autoValue(g('books'), d, localDateOf)).toBe(1)
    expect(autoValue(g('pages'), d, localDateOf)).toBe(35)
  })
  it('las de nivel toman el último dato', () => {
    expect(autoValue(g('weight', 85), d, localDateOf)).toBe(79.1)
    expect(autoValue(g('body_fat'), d, localDateOf)).toBe(18.2)
    expect(autoValue(g('weight'), { ...d, weights: [] }, localDateOf)).toBeNull()
  })
  it('solo actualiza las automáticas que cambian', () => {
    const goals = [
      { id: 'a', archived: false, current_value: 10.3, ...g('run_km') },
      { id: 'b', archived: false, current_value: 0, ...g('books') },
      { id: 'c', archived: true, current_value: 0, ...g('pages') },
      { id: 'e', archived: false, current_value: 0, auto: null, start_value: 0, start_date: '2026-11-01' },
    ]
    expect(goalUpdates(goals, d, localDateOf).map((u) => [u.goal.id, u.value])).toEqual([['b', 1]])
  })
  it('las de suma no cuentan lo de después de la fecha límite', () => {
    expect(autoValue({ ...g('run_km'), deadline: '2026-11-02' }, d, localDateOf)).toBe(0)
    expect(autoValue({ ...g('run_km'), deadline: '2026-11-03' }, d, localDateOf)).toBe(10.3)
  })
  it('una de suma completada a mano no se reabre; una de peso sí', () => {
    const done = { id: 'a', archived: false, current_value: 5, completed_at: iso('2026-11-02T10:00') }
    expect(goalUpdates([{ ...done, ...g('run_km'), target_value: 12 }], d, localDateOf)).toEqual([])
    expect(goalUpdates([{ ...done, ...g('run_km'), target_value: 10 }], d, localDateOf)).toHaveLength(1)
    expect(goalUpdates([{ ...done, ...g('weight', 85), target_value: 75 }], d, localDateOf)).toHaveLength(1)
  })
  it('«sin tocar»: sin historial y, en las de nivel, sin dato medido', () => {
    const e = [{ id: 'e1' }]
    // A mano y de suma: basta con que no haya registros.
    expect(isUntouched({ auto: null }, [], d.weights)).toBe(true)
    expect(isUntouched({ auto: 'run_km' }, [], d.weights)).toBe(true)
    expect(isUntouched({ auto: null }, e, [])).toBe(false)
    // De nivel: con una medida, el valor actual es esa medida aunque coincida con el inicio.
    expect(isUntouched({ auto: 'weight' }, [], d.weights)).toBe(false)
    expect(isUntouched({ auto: 'weight' }, [], [])).toBe(true)
    expect(isUntouched({ auto: 'body_fat' }, [], [{ date: '2026-11-15', weight_kg: 79, body_fat: null }])).toBe(true)
    expect(isUntouched({ auto: 'body_fat' }, [], d.weights)).toBe(false)
    // Sin cargar (undefined) no se sabe: no se da por «sin tocar».
    expect(isUntouched({ auto: null }, undefined, d.weights)).toBe(false)
    expect(isUntouched({ auto: 'weight' }, [], undefined)).toBe(false)
    expect(isUntouched({ auto: null }, [], undefined)).toBe(true)
  })
  it('sugiere fuente por el título', () => {
    expect(guessSource('Correr 1000 km este año')).toBe('run_km')
    expect(guessSource('Leer 24 libros')).toBe('books')
    expect(guessSource('Bajar a 75 kilos')).toBe('weight')
    expect(guessSource('100 entrenos')).toBe('workouts')
    expect(guessSource('Ahorrar 5000 €')).toBeNull()
  })
})
