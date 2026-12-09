import { describe, expect, it } from 'vitest'
import { addDays } from '../../lib/dates'
import type { FactDay, FactVar } from '../../lib/relations'
import type { Workout } from '../../types/db'
import type { SleepLog } from '../sleep/types'
import type { GarminDaily } from '../training/health'
import { cohenD, crossTone, crossesFor, driverRelations, effectLabel, fmtCross, nightsOf, strengthVolume, type CrossInput } from './crosses'
import type { IntakeLog, Substance } from './logic'

const today = '2026-11-28'
let n = 0
const at = (date: string, hhmm: string) => new Date(`${date}T${hhmm}`).toISOString()
const intake = (substance: Substance, kind: string, date: string, hhmm: string, amount: number): IntakeLog => ({ id: String(++n), substance, kind, amount, taken_at: at(date, hhmm) })
const night = (date: string, score: number, bed = '23:30'): SleepLog => ({
  id: date,
  user_id: 'u',
  date,
  bed_at: at(addDays(date, -1), bed),
  wake_at: at(date, '07:30'),
  quality: null,
  note: null,
  garmin: { score, total_s: 7 * 3600, deep_s: 3600, light_s: null, rem_s: null, awake_s: 600 },
  updated_at: '',
})
const day = (date: string, extra: Partial<GarminDaily> = {}): GarminDaily => ({
  date,
  steps: null,
  step_goal: null,
  distance_m: null,
  rhr: 55,
  rhr_7d: null,
  stress_avg: 30,
  intensity_moderate: null,
  intensity_vigorous: null,
  floors: null,
  kcal_active: null,
  hrv_night: 60,
  hrv_week: null,
  hrv_status: null,
  ...extra,
})
const workout = (date: string, hhmm: string, extra: Partial<Workout> = {}): Workout => ({
  id: String(++n),
  user_id: 'u',
  kind: 'run',
  source: 'manual',
  external_id: null,
  title: null,
  started_at: at(date, hhmm),
  duration_min: 40,
  distance_km: 8,
  avg_hr: 150,
  max_hr: null,
  calories: null,
  rpe: 6,
  note: null,
  data: {},
  created_at: '',
  ...extra,
})
const base = (p: Partial<CrossInput>): CrossInput => ({ logs: [], sleep: [], daily: [], workouts: [], weights: [], today, ...p })

describe('utilidades', () => {
  it('d de Cohen y etiquetas', () => {
    expect(cohenD([1, 2, 3], [1, 2, 3])).toBe(0)
    expect(cohenD([4, 5, 6], [1, 2, 3])).toBeCloseTo(3)
    expect(effectLabel(0.1)).toBe('igual')
    expect(effectLabel(-0.3)).toBe('leve')
    expect(effectLabel(0.8)).toBe('se nota')
  })
  it('formato', () => {
    expect(fmtCross(312, 'pace', '/km')).toBe('5:12 /km')
    expect(fmtCross(66.5, 'pct', '%')).toBe('67 %')
    expect(fmtCross(74.25, 'kg', 'kg')).toBe('74,3 kg')
    expect(fmtCross(81.25, 'num', '')).toBe('81,3')
  })
  it('noches: Garmin si lo hay, si no de acostarte a levantarte', () => {
    const l = { ...night('2026-11-20', 80), garmin: null }
    const [x] = nightsOf([l], [day('2026-11-20', { hrv_night: 70 })])
    expect(x.sleepMin).toBe(480)
    expect(x.score).toBeNull()
    expect(x.hrv).toBe(70)
  })
  it('volumen de fuerza', () => {
    const w = workout(today, '18:00', { kind: 'strength', data: { exercises: [{ name: 'Sentadilla', sets: [{ reps: 5, kg: 100 }, { reps: 5, kg: null }] }] } })
    expect(strengthVolume(w)).toBe(500)
  })
})

describe('cafeína', () => {
  it('compara noches con cafeína al acostarte frente a sin, desde que se apunta', () => {
    const logs: IntakeLog[] = []
    const sleep: SleepLog[] = []
    for (let i = 1; i <= 12; i++) {
      const wake = addDays(today, -i)
      const eve = addDays(wake, -1)
      const late = i % 2 === 0
      logs.push(intake('caffeine', 'coffee', eve, late ? '21:00' : '08:00', 95))
      sleep.push(night(wake, late ? 65 + (i % 3) : 85 + (i % 3)))
    }
    // Noche anterior a empezar a apuntar: no cuenta como «sin cafeína».
    sleep.push(night(addDays(today, -30), 50))
    const r = crossesFor('caffeine', base({ logs, sleep }))
    const score = r.found.find((c) => c.key === 'caf-bed:score')!
    expect(score.a.n).toBe(6)
    expect(score.b.n).toBe(6)
    expect(score.a.mean).toBeLessThan(score.b.mean)
    expect(crossTone(score)).toBe('bad')
    expect(r.trend?.rho).toBeLessThan(-0.5)
    expect(r.missing.some((m) => m.startsWith('Ritmo en carrera'))).toBe(true)
  })

  it('café antes de entrenar', () => {
    const logs: IntakeLog[] = [intake('caffeine', 'coffee', addDays(today, -20), '08:00', 95)]
    const workouts: Workout[] = []
    for (let i = 1; i <= 8; i++) {
      const d = addDays(today, -i)
      const coffee = i % 2 === 0
      if (coffee) logs.push(intake('caffeine', 'preworkout', d, '17:30', 200))
      workouts.push(workout(d, '18:00', { data: { pace_s_km: coffee ? 290 : 310 } }))
    }
    const pace = crossesFor('caffeine', base({ logs, workouts })).found.find((c) => c.key === 'caf-train:pace')!
    expect(pace.a.mean).toBe(290)
    expect(pace.b.mean).toBe(310)
    expect(crossTone(pace)).toBe('good')
  })
})

describe('alcohol', () => {
  it('VFC y estrés del día siguiente tras beber', () => {
    const logs: IntakeLog[] = []
    const sleep: SleepLog[] = []
    const daily: GarminDaily[] = []
    for (let i = 1; i <= 10; i++) {
      const wake = addDays(today, -i)
      const drank = i % 2 === 1
      if (drank) logs.push(intake('alcohol', 'beer_m', addDays(wake, -1), '21:00', 13 * (1 + (i % 3))))
      sleep.push(night(wake, 80))
      daily.push(day(wake, { hrv_night: drank ? 45 + i : 65 + i, stress_avg: drank ? 40 : 28 }))
    }
    const r = crossesFor('alcohol', base({ logs, sleep, daily }))
    const hrv = r.found.find((c) => c.key === 'alc-night:hrv')!
    expect(hrv.a.mean).toBeLessThan(hrv.b.mean)
    expect(crossTone(hrv)).toBe('bad')
    expect(r.found.find((c) => c.key === 'alc-stress')!.a.mean).toBe(40)
  })
})

describe('suplementos', () => {
  it('constancia en días de entreno frente a descanso y creatina antes y después', () => {
    const start = addDays(today, -40)
    const logs: IntakeLog[] = []
    const workouts: Workout[] = []
    for (let d = start; d < today; d = addDays(d, 1)) {
      const i = Math.round((Date.parse(today) - Date.parse(d)) / 86_400_000)
      const train = i % 2 === 0
      if (train) workouts.push(workout(d, '18:00', { kind: 'strength', data: { exercises: [{ name: 'Press', sets: [{ reps: 10, kg: 60 }] }] } }))
      if (train || i % 4 === 1) logs.push(intake('supplement', 'creatine', d, '09:00', 1))
    }
    for (let i = 0; i < 4; i++)
      workouts.push(workout(addDays(start, -10 - i * 5), '18:00', { kind: 'strength', data: { exercises: [{ name: 'Press', sets: [{ reps: 10, kg: 50 }] }] } }))
    const weights = [
      ...[1, 5, 10].map((k) => ({ date: addDays(start, -k), weight_kg: 74 })),
      ...[1, 3, 6].map((k) => ({ date: addDays(today, -k), weight_kg: 75.2 })),
    ]
    const r = crossesFor('supplement', base({ logs, workouts, weights }))
    const adh = r.found.find((c) => c.key === 'sup-creatine-adh')!
    expect(adh.a.mean).toBe(100)
    expect(adh.b.mean).toBeLessThan(60)
    expect(r.found.find((c) => c.key === 'sup-creatine-weight')).toMatchObject({ a: { mean: 75.2 }, b: { mean: 74 } })
    expect(r.found.find((c) => c.key === 'sup-creatine-volume')).toMatchObject({ a: { mean: 600 }, b: { mean: 500 } })
  })

  it('sin registros no hay nada que comparar', () => {
    expect(crossesFor('nicotine', base({}))).toEqual({ found: [], missing: [], trend: null })
  })
})

describe('driverRelations', () => {
  it('encuentra lo que se repite con la sustancia y salta su propia familia', () => {
    const vars: FactVar[] = [
      { key: 'alcohol', label: 'Alcohol', unit: 'g', group: 'consumo', better: 'down' },
      { key: 'caffeine', label: 'Cafeína', unit: 'mg', group: 'consumo', better: 'none' },
      { key: 'hrv', label: 'VFC nocturna', unit: 'ms', group: 'salud', better: 'up' },
    ]
    const days: FactDay[] = Array.from({ length: 40 }, (_, i) => {
      const a = i % 3 === 0 ? 26 : 0
      return { date: addDays(today, i - 40), weekend: false, v: { alcohol: a, caffeine: a ? 100 : 0, hrv: a ? 45 + (i % 4) : 65 + (i % 4) } }
    })
    const out = driverRelations(days, vars, 'alcohol')
    expect(out.map((o) => o.target.key)).toEqual(['hrv'])
    expect(out[0].rel.lag).toBe(0)
    expect(out[0].rel.diff).toBeLessThan(0)
  })
})
