// Usos de los datos personales (edad, sexo, altura, peso, FC máx) fuera del VO2max. Lógica pura.
//
// Fuentes:
//  - Zonas de FC por % de la FC máx (5 zonas de 10 %, las que usa Garmin por defecto).
//  - Gasto de actividades: Compendium of Physical Activities (Ainsworth 2011) — kcal = MET × kg × h;
//    correr ≈ 1 kcal por kg y km.
//  - Metabolismo basal: Mifflin-St Jeor (1990); gasto sin ejercicio ≈ basal × 1,2 (sedentario).
//  - Sueño por edad: National Sleep Foundation (Hirshkowitz 2015).
//  - Agua ≈ 35 ml/kg/día + ~0,5 L por hora de ejercicio (EFSA 2010 y ACSM).
//  - Proteína: 0,8 g/kg (población general) y 1,6 g/kg si entrenas fuerza o resistencia (Morton 2018, ISSN).
//  - Pérdida de peso segura: 0,5–1 % del peso por semana.
//  - VDOT: mejora típica ≈ 1 punto cada 4–6 semanas de entrenamiento (Daniels).
import { addDays, daysBetween } from '../../lib/dates'
import type { ISODate, Workout } from '../../types/db'
import { localDay } from './logic'
import { DISTANCES, timeForVdot, vdotFrom } from './performance'
import type { AthleteProfile } from './vo2'

const r1 = (v: number) => Math.round(v * 10) / 10

// ---------- Zonas de FC ----------

export const ZONE_NAMES = ['Calentamiento', 'Suave', 'Aeróbica', 'Umbral', 'Máximo'] as const

/** Rangos de ppm de las 5 zonas (50–60, 60–70, 70–80, 80–90, 90–100 % de la FC máx). */
export function zoneRanges(hrMax: number): [number, number][] {
  return [0.5, 0.6, 0.7, 0.8, 0.9].map((lo) => [Math.round(hrMax * lo), Math.round(hrMax * (lo + 0.1))])
}

/** Zona 1..5 de una FC (0 si está por debajo del 50 %). */
export function zoneOf(hr: number, hrMax: number): number {
  // En décimas de la FC máx: (pct − 0,5) / 0,1 daba 0,9999… justo en el 60 % y el 70 % y caía a la zona de abajo.
  return Math.max(0, Math.min(5, Math.floor((hr * 10) / hrMax) - 4))
}

// ---------- Calorías ----------

const BOXING_MET: Record<string, number> = { sparring: 7.8, sacos: 5.5, pads: 5.5, tecnica: 5.5, comba: 11 }

/** MET aproximado de un entreno (Compendium 2011). */
export function workoutMet(w: Pick<Workout, 'kind' | 'data'>): number {
  if (w.kind === 'strength') return 5
  if (w.kind === 'boxing') return BOXING_MET[w.data?.focus ?? ''] ?? 7
  if (w.kind === 'run') return 9.8
  return 6
}

/** kcal estimadas (null sin peso o duración). Correr con distancia: ~1 kcal/kg/km. */
export function estimateKcal(w: Pick<Workout, 'kind' | 'data' | 'duration_min' | 'distance_km'>, weightKg: number | null): number | null {
  if (!weightKg) return null
  if (w.kind === 'run' && w.distance_km && w.distance_km > 0) return Math.round(weightKg * w.distance_km)
  if (!w.duration_min || w.duration_min <= 0) return null
  return Math.round(workoutMet(w) * weightKg * (w.duration_min / 60))
}

/** kcal de un entreno: las de Garmin/Strava si las hay; si no, estimadas. */
export function workoutKcal(w: Workout, weightKg: number | null): { kcal: number; estimated: boolean } | null {
  if (w.calories && w.calories > 0) return { kcal: Math.round(w.calories), estimated: false }
  const e = estimateKcal(w, weightKg)
  return e === null ? null : { kcal: e, estimated: true }
}

/** Metabolismo basal (Mifflin-St Jeor). null si falta algún dato. */
export function bmr(p: Pick<AthleteProfile, 'sex' | 'weight_kg' | 'height_cm'>, age: number | null): number | null {
  if (!p.sex || !p.weight_kg || !p.height_cm || age === null) return null
  return Math.round(10 * p.weight_kg + 6.25 * p.height_cm - 5 * age + (p.sex === 'male' ? 5 : -161))
}

export interface DayEnergy {
  bmr: number
  /** Basal × 1,2: lo que gastas sin entrenar. */
  base: number
  training: number
  total: number
}

/** Gasto de un día: basal × 1,2 + entrenos de ese día. */
export function dayEnergy(workouts: readonly Workout[], day: ISODate, profile: AthleteProfile, age: number | null): DayEnergy | null {
  const b = bmr(profile, age)
  if (b === null) return null
  const training = workouts
    .filter((w) => localDay(w.started_at) === day)
    .reduce((s, w) => s + (workoutKcal(w, profile.weight_kg)?.kcal ?? 0), 0)
  const base = Math.round(b * 1.2)
  return { bmr: b, base, training, total: base + training }
}

/** Media diaria de los últimos `days` días (incluido hoy). */
export function avgEnergy(workouts: readonly Workout[], today: ISODate, profile: AthleteProfile, age: number | null, days = 7): DayEnergy | null {
  const b = bmr(profile, age)
  if (b === null) return null
  const from = addDays(today, -(days - 1))
  const training = workouts
    .filter((w) => {
      const d = localDay(w.started_at)
      return d >= from && d <= today
    })
    .reduce((s, w) => s + (workoutKcal(w, profile.weight_kg)?.kcal ?? 0), 0)
  const base = Math.round(b * 1.2)
  const t = Math.round(training / days)
  return { bmr: b, base, training: t, total: base + t }
}

/**
 * Gasto medido por el reloj, si hay bastantes días completos: la media de los últimos 7 y lo que gastas sin contar
 * entrenos (mediana), para calcular hoy con tu cuerpo y no con una fórmula. null con menos de 4 días.
 */
export function measuredEnergy(
  daily: readonly { date: string; kcal_total?: number | null }[],
  workouts: readonly Workout[],
  today: ISODate,
  weightKg: number | null,
): { rest: number; training: number; avg: number; days: number } | null {
  const from = addDays(today, -7)
  const days = daily.filter((d) => d.date >= from && d.date < today && (d.kcal_total ?? 0) > 0)
  if (days.length < 4) return null
  const trained = (day: string) => workouts.filter((w) => localDay(w.started_at) === day).reduce((s, w) => s + (workoutKcal(w, weightKg)?.kcal ?? 0), 0)
  const rest = days.map((d) => Math.max(0, d.kcal_total! - trained(d.date))).sort((a, b) => a - b)
  const mid = rest.length >> 1
  const mean = (xs: number[]) => Math.round(xs.reduce((s, x) => s + x, 0) / xs.length)
  return {
    rest: Math.round(rest.length % 2 ? rest[mid] : (rest[mid - 1] + rest[mid]) / 2),
    training: mean(days.map((d) => trained(d.date))),
    avg: mean(days.map((d) => d.kcal_total!)),
    days: days.length,
  }
}

// ---------- Sueño ----------

/** Horas recomendadas por edad (NSF). */
export function sleepNeed(age: number): [number, number] {
  if (age < 14) return [9, 11]
  if (age < 18) return [8, 10]
  if (age < 65) return [7, 9]
  return [7, 8]
}

// ---------- Agua y proteína ----------

/** Agua diaria en litros: 35 ml/kg + 0,5 L por hora entrenada. */
export function waterLiters(weightKg: number, trainingMin = 0): number {
  return r1(weightKg * 0.035 + (trainingMin / 60) * 0.5)
}

/** Proteína diaria en gramos (1,6 g/kg si entrenas; 0,8 si no). */
export function proteinGrams(weightKg: number, trains: boolean): number {
  return Math.round(weightKg * (trains ? 1.6 : 0.8))
}

/** Minutos entrenados en un día. */
export function trainingMinutes(workouts: readonly Workout[], day: ISODate): number {
  return workouts.filter((w) => localDay(w.started_at) === day).reduce((s, w) => s + (w.duration_min ?? 0), 0)
}

/** ¿Entrena con regularidad? (≥ 2 sesiones/semana de media en 4 semanas) */
export function trainsRegularly(workouts: readonly Workout[], today: ISODate): boolean {
  const from = addDays(today, -27)
  return workouts.filter((w) => localDay(w.started_at) >= from).length >= 8
}

export type HabitKind = 'water' | 'protein'

/** Hábito de agua o proteína por su nombre. */
export function habitKind(name: string): HabitKind | null {
  const n = name.toLowerCase()
  if (/\b(agua|beber|hidrat|water)/.test(n)) return 'water'
  if (/prote/.test(n)) return 'protein'
  return null
}

/** Objetivo sugerido en la unidad del hábito (vasos de 250 ml, ml o L; g de proteína). */
export function habitSuggestion(kind: HabitKind, weightKg: number, unit: string, trains: boolean): { qty: number; unit: string } {
  if (kind === 'protein') return { qty: proteinGrams(weightKg, trains), unit: 'g' }
  const l = waterLiters(weightKg)
  const u = unit.trim().toLowerCase()
  if (/vaso/.test(u)) return { qty: Math.round(l / 0.25), unit: unit.trim() }
  if (u === 'ml') return { qty: Math.round(l * 10) * 100, unit: 'ml' }
  return { qty: l, unit: 'L' }
}

// ---------- Metas de peso ----------

export interface WeightAdvice {
  /** kg/semana (negativo = bajar) */
  perWeek: number
  /** % del peso por semana (valor absoluto) */
  pctWeek: number
  pace: 'ok' | 'fast' | 'slow' | 'none'
  bmiTarget: number | null
  /** Fecha realista a 0,75 %/sem (bajar) o 0,25 %/sem (subir). */
  realistic: ISODate
}

/** Levantar kilos no es una meta de peso corporal («Press banca 100 kg», «Peso muerto»). */
const LIFT = /press|banca|sentadilla|muerto|squat|deadlift|dominada|remo|curl|levantar|mancuerna|barra|fuerza/i

export function isWeightGoal(title: string, unit: string): boolean {
  return /^kg$|^kilos?$/i.test(unit.trim()) && /peso|pesar|\bkg\b|kilo|adelgaz|bajar|perder|engordar|subir|ganar|masa/i.test(title) && !LIFT.test(title)
}

export function weightAdvice(start: number, target: number, today: ISODate, deadline: ISODate | null, heightCm: number | null): WeightAdvice | null {
  if (!(start > 0) || !(target > 0) || start === target) return null
  const diff = target - start
  const losing = diff < 0
  const rate = losing ? 0.0075 : 0.0025
  const realisticWeeks = Math.ceil(Math.abs(diff) / (start * rate))
  const realistic = addDays(today, realisticWeeks * 7)
  const bmiTarget = heightCm ? r1(target / (heightCm / 100) ** 2) : null
  if (!deadline || deadline <= today) return { perWeek: 0, pctWeek: 0, pace: 'none', bmiTarget, realistic }
  const weeks = daysBetween(today, deadline) / 7
  const perWeek = Math.round((diff / weeks) * 100) / 100
  const pctWeek = r1((Math.abs(perWeek) / start) * 100)
  const pace = losing ? (pctWeek > 1 ? 'fast' : pctWeek < 0.25 ? 'slow' : 'ok') : pctWeek > 0.5 ? 'fast' : 'ok'
  return { perWeek, pctWeek, pace, bmiTarget, realistic }
}

// ---------- Metas de carrera ----------

/** Distancia (m) mencionada en el título: «10k», «media maratón», «5 km»… */
export function raceDistance(title: string): { meters: number; label: string } | null {
  const t = title.toLowerCase()
  if (/media\s*marat|medio\s*marat|half|21[.,]?1?\s*k/.test(t)) return { meters: 21097.5, label: 'Media maratón' }
  if (/marat|42[.,]?2?\s*k/.test(t)) return { meters: 42195, label: 'Maratón' }
  const m = t.match(/\b(\d{1,2})\s*(k|km|kms|mil)\b/)
  if (m) {
    const km = Number(m[1])
    const d = DISTANCES.find((x) => x.meters === km * 1000)
    if (d) return { meters: d.meters, label: d.label }
  }
  return null
}

/** Objetivo en segundos a partir del valor y la unidad («45» min, «1,5» h, «45:30»). */
export function raceTargetSeconds(value: string, unit: string): number | null {
  const v = value.trim()
  const hms = v.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/)
  if (hms) return hms[3] !== undefined ? +hms[1] * 3600 + +hms[2] * 60 + +hms[3] : +hms[1] * 60 + +hms[2]
  const n = Number(v.replace(',', '.'))
  if (!Number.isFinite(n) || n <= 0) return null
  const u = unit.trim().toLowerCase()
  if (/^h|hora/.test(u)) return Math.round(n * 3600)
  if (/^s|seg/.test(u)) return Math.round(n)
  if (/^min|^m$|^'$/.test(u)) return Math.round(n * 60)
  return null
}

export interface RaceAdvice {
  predicted: number
  neededVdot: number
  currentVdot: number
  gap: number
  /** Semanas que harían falta (≈ 1 VDOT cada 5 semanas). */
  weeksNeeded: number
  verdict: 'done' | 'ok' | 'tight' | 'hard'
}

export function raceAdvice(meters: number, targetSec: number, vdot: number, weeksLeft: number | null): RaceAdvice {
  const predicted = Math.round(timeForVdot(vdot, meters))
  const neededVdot = r1(vdotFrom(meters, targetSec))
  const gap = r1(neededVdot - vdot)
  const weeksNeeded = Math.max(0, Math.ceil(gap * 5))
  const verdict =
    gap <= 0 ? 'done' : weeksLeft === null ? (gap <= 2 ? 'ok' : gap <= 4 ? 'tight' : 'hard') : weeksNeeded <= weeksLeft ? 'ok' : weeksNeeded <= weeksLeft * 1.6 ? 'tight' : 'hard'
  return { predicted, neededVdot, currentVdot: r1(vdot), gap, weeksNeeded, verdict }
}

// ---------- Cumpleaños ----------

export function isBirthday(birth: string | null, today: ISODate): boolean {
  return !!birth && birth.slice(5, 10) === today.slice(5, 10)
}

export interface YearSummary {
  sessions: number
  hours: number
  runKm: number
  kcal: number
}

/** Resumen de entrenos entre [from, to]. */
export function yearSummary(workouts: readonly Workout[], from: ISODate, to: ISODate, weightKg: number | null): YearSummary {
  let sessions = 0
  let min = 0
  let km = 0
  let kcal = 0
  for (const w of workouts) {
    const d = localDay(w.started_at)
    if (d < from || d > to) continue
    sessions++
    min += w.duration_min ?? 0
    if (w.kind === 'run') km += Number(w.distance_km) || 0
    kcal += workoutKcal(w, weightKg)?.kcal ?? 0
  }
  return { sessions, hours: Math.round(min / 60), runKm: Math.round(km), kcal: Math.round(kcal) }
}
