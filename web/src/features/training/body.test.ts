import { describe, expect, it } from 'vitest'
import type { Workout } from '../../types/db'
import {
  avgEnergy,
  bmr,
  dayEnergy,
  estimateKcal,
  habitKind,
  habitSuggestion,
  isBirthday,
  isWeightGoal,
  proteinGrams,
  raceAdvice,
  raceDistance,
  raceTargetSeconds,
  sleepNeed,
  waterLiters,
  weightAdvice,
  workoutKcal,
  yearSummary,
  zoneOf,
  zoneRanges,
} from './body'
import { EMPTY_PROFILE } from './vo2'

const wk = (p: Partial<Workout>): Workout =>
  ({
    id: 'x', user_id: 'u', kind: 'run', source: 'manual', external_id: null, title: null,
    started_at: '2026-11-16T08:00:00+01:00', duration_min: 60, distance_km: null, avg_hr: null, max_hr: null,
    calories: null, rpe: null, note: null, data: {}, created_at: '', ...p,
  }) as Workout

describe('zonas', () => {
  it('rangos y zona', () => {
    expect(zoneRanges(190)[1]).toEqual([114, 133])
    expect(zoneOf(150, 190)).toBe(3)
    expect(zoneOf(80, 190)).toBe(0)
    expect(zoneOf(195, 190)).toBe(5)
  })
  it('el límite exacto (60, 70, 80, 90 %) es el inicio de la zona de arriba', () => {
    // Antes 114 y 133 (60 % y 70 % de 190) caían a Z1 y Z2 por el redondeo en coma flotante.
    expect([95, 114, 133, 152, 171, 190].map((hr) => zoneOf(hr, 190))).toEqual([1, 2, 3, 4, 5, 5])
    expect([120, 140, 160, 180].map((hr) => zoneOf(hr, 200))).toEqual([2, 3, 4, 5])
    expect([126, 144].map((hr) => zoneOf(hr, 180))).toEqual([3, 4])
    // Un ppm por debajo sigue en la zona inferior.
    expect([94, 113, 132, 151, 170].map((hr) => zoneOf(hr, 190))).toEqual([0, 1, 2, 3, 4])
  })
})

describe('calorías', () => {
  it('estimadas y reales', () => {
    expect(estimateKcal(wk({ distance_km: 10 }), 75)).toBe(750)
    expect(estimateKcal(wk({ kind: 'strength', duration_min: 60 }), 80)).toBe(400)
    expect(estimateKcal(wk({ kind: 'boxing', data: { focus: 'sparring' } }), 70)).toBe(546)
    expect(estimateKcal(wk({}), null)).toBeNull()
    expect(workoutKcal(wk({ calories: 612 }), 75)).toEqual({ kcal: 612, estimated: false })
  })
  it('basal y gasto del día', () => {
    const p = { ...EMPTY_PROFILE, sex: 'male' as const, weight_kg: 75, height_cm: 180 }
    expect(bmr(p, 30)).toBe(1730)
    expect(bmr({ ...p, sex: 'female' }, 30)).toBe(1564)
    expect(dayEnergy([wk({ calories: 500 })], '2026-11-16', p, 30)).toEqual({ bmr: 1730, base: 2076, training: 500, total: 2576 })
    expect(avgEnergy([wk({ calories: 700 })], '2026-11-16', p, 30, 7)!.training).toBe(100)
    expect(dayEnergy([], '2026-11-16', EMPTY_PROFILE, 30)).toBeNull()
  })
})

describe('sueño, agua, proteína', () => {
  it('valores', () => {
    expect(sleepNeed(31)).toEqual([7, 9])
    expect(sleepNeed(70)).toEqual([7, 8])
    expect(waterLiters(75)).toBe(2.6)
    expect(waterLiters(75, 60)).toBe(3.1)
    expect(proteinGrams(75, true)).toBe(120)
  })
  it('hábitos', () => {
    expect(habitKind('Beber agua')).toBe('water')
    expect(habitKind('Proteína')).toBe('protein')
    expect(habitKind('Leer')).toBeNull()
    expect(habitSuggestion('water', 75, 'vasos', true)).toEqual({ qty: 10, unit: 'vasos' })
    expect(habitSuggestion('water', 75, 'ml', true)).toEqual({ qty: 2600, unit: 'ml' })
    expect(habitSuggestion('water', 75, '', true)).toEqual({ qty: 2.6, unit: 'L' })
    expect(habitSuggestion('protein', 75, '', false)).toEqual({ qty: 60, unit: 'g' })
  })
})

describe('metas', () => {
  it('peso', () => {
    expect(isWeightGoal('Bajar peso', 'kg')).toBe(true)
    expect(isWeightGoal('Correr', 'km')).toBe(false)
    expect(isWeightGoal('Bajar a 75 kg', 'kg')).toBe(true)
    // Levantar kilos no es pesar kilos.
    expect(isWeightGoal('Press banca 100', 'kg')).toBe(false)
    expect(isWeightGoal('Peso muerto 140 kg', 'kg')).toBe(false)
    const a = weightAdvice(80, 75, '2026-01-01', '2026-03-26', 180)!
    expect(a.perWeek).toBeCloseTo(-0.42, 2)
    expect(a.pace).toBe('ok')
    expect(a.bmiTarget).toBe(23.1)
    expect(weightAdvice(80, 70, '2026-01-01', '2026-02-01', null)!.pace).toBe('fast')
    expect(weightAdvice(80, 75, '2026-01-01', null, null)!.realistic).toBe('2026-03-05')
  })
  it('carrera', () => {
    expect(raceDistance('Sub 45 en 10k')).toEqual({ meters: 10000, label: '10 km' })
    expect(raceDistance('Media maratón')!.meters).toBe(21097.5)
    expect(raceDistance('Leer')).toBeNull()
    expect(raceTargetSeconds('45', 'min')).toBe(2700)
    expect(raceTargetSeconds('1:45:00', '')).toBe(6300)
    expect(raceTargetSeconds('45', 'libros')).toBeNull()
    const r = raceAdvice(10000, 2700, 45, 20)
    expect(r.gap).toBeGreaterThan(0)
    expect(['ok', 'tight', 'hard']).toContain(r.verdict)
    expect(raceAdvice(10000, 3600, 50, 10).verdict).toBe('done')
  })
})

describe('cumpleaños', () => {
  it('día y resumen', () => {
    expect(isBirthday('1995-11-16', '2026-11-16')).toBe(true)
    expect(isBirthday('1995-11-17', '2026-11-16')).toBe(false)
    expect(yearSummary([wk({ distance_km: 10, calories: 700 })], '2025-11-16', '2026-11-16', 75)).toEqual({ sessions: 1, hours: 1, runKm: 10, kcal: 700 })
  })
})
