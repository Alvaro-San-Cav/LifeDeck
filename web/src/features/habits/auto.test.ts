import { describe, expect, it } from 'vitest'
import { weekdayMon0 } from '../../lib/dates'
import { autoWrites, evaluate, guessRule, guessSupplement, pagesPerDay, type AutoData } from './auto'

const iso = (s: string) => new Date(s).toISOString()
const data: AutoData = {
  workouts: [
    { started_at: iso('2026-11-18T19:00'), kind: 'run', duration_min: 40, distance_km: 8.2 },
    { started_at: iso('2026-11-18T08:00'), kind: 'strength', duration_min: 45, distance_km: null },
  ],
  steps: new Map([
    ['2026-11-18', 12_400],
    ['2026-11-17', 6_000],
  ]),
  gymMin: new Map([['2026-11-18', 55]]),
  pages: new Map([['2026-11-18', 30]]),
  sleep: new Map([
    ['2026-11-19', { bed_at: iso('2026-11-18T23:40'), wake_at: iso('2026-11-19T07:30') }],
    ['2026-11-18', { bed_at: iso('2026-11-18T00:40'), wake_at: iso('2026-11-18T08:30') }],
  ]),
}

describe('hábitos automáticos', () => {
  it('entrenos: sí/no y cantidades', () => {
    expect(evaluate('workout', null, false, '2026-11-18', data)).toBe(1)
    expect(evaluate('workout', null, true, '2026-11-18', data)).toBe(85)
    expect(evaluate('run', null, true, '2026-11-18', data)).toBe(8.2)
    expect(evaluate('run', null, false, '2026-11-17', data)).toBeNull()
  })
  it('pasos con umbral', () => {
    expect(evaluate('steps', '10000', false, '2026-11-18', data)).toBe(1)
    expect(evaluate('steps', '10000', false, '2026-11-17', data)).toBeNull()
    expect(evaluate('steps', null, true, '2026-11-17', data)).toBe(6000)
  })
  it('gimnasio y lectura', () => {
    expect(evaluate('gym', null, false, '2026-11-18', data)).toBe(1)
    expect(evaluate('read', null, true, '2026-11-18', data)).toBe(30)
  })
  it('acostarse antes de medianoche mira la noche que empieza ese día', () => {
    expect(evaluate('bed', '00:00', false, '2026-11-18', data)).toBe(1)
    expect(evaluate('bed', '00:00', false, '2026-11-17', data)).toBeNull()
    expect(evaluate('wake', '08:00', false, '2026-11-19', data)).toBe(1)
    expect(evaluate('wake', '08:00', false, '2026-11-18', data)).toBeNull()
  })
  it('páginas por día solo cuando avanza', () => {
    const p = pagesPerDay([
      { book_id: 'a', date: '2026-11-10', page: 50 },
      { book_id: 'a', date: '2026-11-12', page: 80 },
      { book_id: 'b', date: '2026-11-12', page: 10 },
      { book_id: 'b', date: '2026-11-13', page: 25 },
    ])
    expect([...p]).toEqual([
      ['2026-11-12', 30],
      ['2026-11-13', 15],
    ])
  })
  it('no pisa filas manuales ni saltadas; actualiza las automáticas', () => {
    const habits = [
      { id: 'h1', type: 'boolean', auto: 'run', auto_param: null, days_of_week: [0, 1, 2, 3, 4, 5, 6] },
      { id: 'h2', type: 'quantity', auto: 'steps', auto_param: null, days_of_week: [0, 1, 2, 3, 4, 5, 6] },
      { id: 'h3', type: 'boolean', auto: 'workout', auto_param: null, days_of_week: [0, 1, 2, 3, 4, 5, 6] },
      { id: 'h4', type: 'boolean', auto: null, days_of_week: [0, 1, 2, 3, 4, 5, 6] },
    ]
    const logs = [
      { habit_id: 'h2', date: '2026-11-18', value: 9000, skipped: false, auto: true },
      { habit_id: 'h3', date: '2026-11-18', value: 0, skipped: false, auto: false },
    ]
    const w = autoWrites(habits, logs, ['2026-11-18'], data, weekdayMon0)
    expect(w).toEqual([
      { habitId: 'h1', date: '2026-11-18', value: 1 },
      { habitId: 'h2', date: '2026-11-18', value: 12_400 },
    ])
  })
  it('sugiere regla por el nombre', () => {
    expect(guessRule('Correr 5 km')).toBe('run')
    expect(guessRule('Ir al gimnasio')).toBe('gym')
    expect(guessRule('Leer 20 min')).toBe('read')
    expect(guessRule('Meditar')).toBeNull()
  })
})

describe('suplementos (Consumo)', () => {
  const supp: AutoData = { ...data, supplements: new Map([['2026-11-18', new Map([['creatine', 1], ['omega3', 2]])]]) }
  const habit = (kind: string) => ({ id: kind, type: 'boolean', auto: 'supplement', auto_param: kind, days_of_week: [0, 1, 2, 3, 4, 5, 6] })

  it('se marca el día que se apunta ese suplemento', () => {
    expect(evaluate('supplement', 'creatine', false, '2026-11-18', supp)).toBe(1)
    expect(evaluate('supplement', 'omega3', true, '2026-11-18', supp)).toBe(2)
    expect(evaluate('supplement', 'hair', false, '2026-11-18', supp)).toBeNull()
    expect(evaluate('supplement', 'creatine', false, '2026-11-17', supp)).toBeNull()
  })

  it('se desmarca si la toma se borra, pero nunca toca una marca manual ni actúa sin datos', () => {
    const day = ['2026-11-17']
    const auto = [{ habit_id: 'creatine', date: '2026-11-17', value: 1, skipped: false, auto: true }]
    expect(autoWrites([habit('creatine')], auto, day, supp, weekdayMon0)).toEqual([{ habitId: 'creatine', date: '2026-11-17', value: 0 }])
    const manual = [{ ...auto[0], auto: false }]
    expect(autoWrites([habit('creatine')], manual, day, supp, weekdayMon0)).toEqual([])
    expect(autoWrites([habit('creatine')], auto, day, { ...supp, supplements: null }, weekdayMon0)).toEqual([])
    // Otras reglas no se desmarcan solas.
    const run = [{ ...auto[0], habit_id: 'run' }]
    expect(autoWrites([{ ...habit('x'), id: 'run', auto: 'run' }], run, day, supp, weekdayMon0)).toEqual([])
  })

  it('adivina la regla y el suplemento por el nombre', () => {
    expect(guessRule('Tomar creatina')).toBe('supplement')
    expect(guessSupplement('Tomar creatina')).toBe('creatine')
    expect(guessSupplement('Omega 3')).toBe('omega3')
    expect(guessSupplement('Pastillas del pelo')).toBe('hair')
    expect(guessSupplement('Leer')).toBeNull()
  })
})
