import { describe, expect, it } from 'vitest'
import type { MuscleGroup, Workout, WorkoutData, WorkoutKind } from '../../types/db'
import { effortLoad, loadStatus, sessionLoad } from './performance'
import { bodyLevel, trainingPlan, withPlan } from './plan'
import type { Factor } from './readiness'

let n = 0
const w = (date: string, kind: WorkoutKind, over: Partial<Workout> = {}, data: WorkoutData = {}): Workout => ({
  id: 'w' + ++n,
  user_id: 'u',
  kind,
  source: 'garmin',
  external_id: String(n),
  title: null,
  started_at: new Date(`${date}T18:00:00`).toISOString(),
  duration_min: 60,
  distance_km: kind === 'run' ? 10 : null,
  avg_hr: null,
  max_hr: null,
  calories: null,
  rpe: null,
  note: null,
  data,
  created_at: '',
  ...over,
})
const lift = (date: string, groups: MuscleGroup[], over: Partial<Workout> = {}) => w(date, 'strength', { muscle_groups: groups, ...over }, { zones: [1800, 0, 0, 0, 0] })
const easyRun = (date: string) => w(date, 'run', {}, { zones: [0, 1800, 1800, 0, 0] })
const hardRun = (date: string) => w(date, 'run', {}, { zones: [0, 600, 600, 1200, 1200] })

describe('carga de fuerza y boxeo', () => {
  it('usa esfuerzo × minutos cuando el pulso se queda corto', () => {
    // 30 min en zona 1 = TRIMP 30; 60 min a RPE 6 de pierna = 180.
    expect(sessionLoad(lift('2026-11-24', ['legs']))).toBe(180)
    // Tren superior pesa un 75 %.
    expect(sessionLoad(lift('2026-11-24', ['chest']))).toBe(135)
    expect(effortLoad(lift('2026-11-24', ['legs'], { rpe: 8 }))).toBe(240)
    // Sin duración no se inventa nada.
    expect(sessionLoad(w('2026-11-24', 'strength', { duration_min: null }))).toBeNull()
    // La carrera sigue con su TRIMP.
    expect(sessionLoad(easyRun('2026-11-24'))).toBe(60 + 90)
  })

  it('la media crónica usa el historial real si es más corto de 4 semanas', () => {
    const list = ['2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30'].map((d) => w(d, 'run', {}, { m: { load: 100 } }))
    const s = loadStatus(list, '2026-12-01')
    // 22 días de historial: 400 / (22,6/7) ≈ 124, no 400/4 = 100.
    expect(s.chronic).toBeGreaterThan(115)
    expect(s.ratio).toBeLessThan(0.9)
    expect(s.byKind.run?.acute).toBe(100)
  })
})

describe('plan por tipo de entreno', () => {
  const OLD = ['2026-10-01', '2026-10-08'].map((d) => easyRun(d))

  it('una pierna de ayer quita las series de carrera, no la fuerza de tren superior', () => {
    const ws = [...OLD, easyRun('2026-11-20'), lift('2026-11-25', ['back']), lift('2026-11-30', ['legs'])]
    const plan = trainingPlan(ws, '2026-12-01', 'push', loadStatus(ws, '2026-12-01'))
    const run = plan.find((p) => p.kind === 'run')!
    const str = plan.find((p) => p.kind === 'strength')!
    expect(run.level).toBe('normal')
    expect(run.note).toMatch(/piernas/)
    expect(str.what).toMatch(/^Espalda: /)
    expect(str.note).toMatch(/deja piernas, que trabajaste ayer/)
  })

  it('una carrera dura ayer: carrera suave y piernas fuera de la fuerza', () => {
    const ws = [...OLD, lift('2026-11-26', ['legs']), lift('2026-11-27', ['chest']), hardRun('2026-11-30')]
    const plan = trainingPlan(ws, '2026-12-01', 'push', loadStatus(ws, '2026-12-01'))
    expect(plan.find((p) => p.kind === 'run')!.level).toBe('easy')
    const str = plan.find((p) => p.kind === 'strength')!
    expect(str.what).toMatch(/^Pecho: /)
    expect(str.note).toMatch(/la carrera de ayer ya las cargó/)
  })

  it('volviendo a correr tras un mes largo: nada de series aunque el cuerpo esté fresco', () => {
    const ws = [...OLD, easyRun('2026-11-28')]
    const run = trainingPlan(ws, '2026-12-01', 'push', loadStatus(ws, '2026-12-01')).find((p) => p.kind === 'run')!
    expect(run.level).toBe('normal')
    expect(run.note).toMatch(/vuelves tras 51 días sin correr/i)
  })

  it('solo salen los tipos entrenados en 28 días', () => {
    const ws = [lift('2026-11-28', ['chest'])]
    expect(trainingPlan(ws, '2026-12-01', 'normal', loadStatus(ws, '2026-12-01')).map((p) => p.kind)).toEqual(['strength'])
  })

  it('el nivel del cuerpo no cuenta la carga', () => {
    const f = (key: Factor['key'], score: number): Factor => ({ key, label: '', score, detail: '', why: '' })
    expect(bodyLevel([f('rhr', 80), f('sleep', 90), f('load', 5)])).toBe('push')
  })

  it('withPlan dice «Depende del entreno» si los tipos piden cosas distintas', () => {
    const ws = [...OLD, lift('2026-11-25', ['back']), hardRun('2026-11-30')]
    const f = (key: Factor['key'], score: number): Factor => ({ key, label: '', score, detail: '', why: '' })
    const r = withPlan({ ok: true as const, score: 80, level: 'push' as const, title: 'Listo para apretar', advice: '', factors: [f('rhr', 85), f('sleep', 85)] }, ws, '2026-12-01', loadStatus(ws, '2026-12-01'))
    expect(r.title).toBe('Depende del entreno')
    expect(r.advice).toMatch(/Carrera: rodaje corto en zona 2 · Fuerza: /)
  })
})
