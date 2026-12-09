// VO2max personalizado: normas por edad y sexo, efecto del peso, FC máxima y guía para mejorar. Lógica pura.
//
// Fuentes:
//  - Categorías por edad y sexo: tabla que publica Garmin, basada en datos de The Cooper Institute
//    (Superior ≈ percentil 95, Excelente ≈ 80, Bueno ≈ 60, Regular ≈ 40, Bajo < 40).
//  - Cada MET más de capacidad (3,5 ml/kg/min) ≈ 13 % menos mortalidad por cualquier causa (Kodama 2009, JAMA);
//    el riesgo sigue bajando hasta los niveles más altos (Mandsager 2018, JAMA Netw Open).
//  - 4×4 min al 90–95 % de la FC máx sube el VO2max más que el rodaje continuo (Helgerud 2007, MSSE);
//    revisión: HIIT ≈ +5,5 ml/kg/min frente a ≈ +4,9 con continuo en 6–12 semanas (Milanović 2015, Sports Med).
//  - FC máx estimada: 208 − 0,7 × edad (Tanaka 2001, JACC).
//  - IMC: bandas de la OMS.
import type { ISODate } from '../../types/db'

export type Sex = 'male' | 'female'

export interface AthleteProfile {
  sex: Sex | null
  birth_date: string | null
  height_cm: number | null
  weight_kg: number | null
  max_hr: number | null
  vo2max_running: number | null
  vo2max_cycling: number | null
  lthr: number | null
  garmin_synced_at: string | null
}

export const EMPTY_PROFILE: AthleteProfile = {
  sex: null,
  birth_date: null,
  height_cm: null,
  weight_kg: null,
  max_hr: null,
  vo2max_running: null,
  vo2max_cycling: null,
  lthr: null,
  garmin_synced_at: null,
}

export type Vo2Level = 'poor' | 'fair' | 'good' | 'excellent' | 'superior'

export const LEVELS: readonly Vo2Level[] = ['poor', 'fair', 'good', 'excellent', 'superior']

export const LEVEL_LABEL: Record<Vo2Level, string> = {
  poor: 'Bajo',
  fair: 'Regular',
  good: 'Bueno',
  excellent: 'Excelente',
  superior: 'Superior',
}

/** Percentil aproximado en el que empieza cada nivel. */
export const LEVEL_PCT: Record<Vo2Level, string> = {
  poor: '< p40',
  fair: 'p40–60',
  good: 'p60–80',
  excellent: 'p80–95',
  superior: '> p95',
}

/** Límites inferiores de Regular, Bueno, Excelente y Superior por décadas (20–29 … 70–79). */
const NORMS: Record<Sex, [number, number, number, number][]> = {
  male: [
    [41.7, 45.4, 51.1, 55.5],
    [40.5, 44.0, 48.3, 54.1],
    [38.5, 42.4, 46.4, 52.6],
    [35.6, 39.2, 43.4, 49.0],
    [32.3, 35.5, 39.5, 45.8],
    [29.4, 32.3, 36.7, 42.2],
  ],
  female: [
    [36.1, 39.5, 43.9, 49.7],
    [34.4, 37.8, 42.4, 47.5],
    [33.0, 36.3, 39.7, 45.4],
    [30.1, 33.0, 36.7, 41.2],
    [27.5, 30.0, 33.0, 37.9],
    [25.9, 28.1, 30.9, 36.8],
  ],
}

export function ageOn(birth: string | null, today: ISODate): number | null {
  if (!birth || !/^\d{4}-\d{2}-\d{2}/.test(birth)) return null
  const [by, bm, bd] = birth.slice(0, 10).split('-').map(Number)
  const [ty, tm, td] = today.split('-').map(Number)
  let a = ty - by
  if (tm < bm || (tm === bm && td < bd)) a--
  return a >= 5 && a <= 110 ? a : null
}

/** Límites (Regular, Bueno, Excelente, Superior) para tu edad y sexo. Fuera de 20–79 se usa la década más cercana. */
export function thresholds(age: number, sex: Sex): [number, number, number, number] {
  const i = Math.min(5, Math.max(0, Math.floor((age - 20) / 10)))
  return NORMS[sex][i]
}

export function decadeLabel(age: number): string {
  const i = Math.min(5, Math.max(0, Math.floor((age - 20) / 10)))
  return `${20 + i * 10}–${29 + i * 10} años`
}

export function level(vo2: number, age: number, sex: Sex): Vo2Level {
  const t = thresholds(age, sex)
  return vo2 >= t[3] ? 'superior' : vo2 >= t[2] ? 'excellent' : vo2 >= t[1] ? 'good' : vo2 >= t[0] ? 'fair' : 'poor'
}

/** Siguiente nivel y cuánto falta (null si ya eres Superior). */
export function nextLevel(vo2: number, age: number, sex: Sex): { level: Vo2Level; target: number; gap: number } | null {
  const t = thresholds(age, sex)
  const cur = LEVELS.indexOf(level(vo2, age, sex))
  if (cur >= 4) return null
  const target = t[cur]
  return { level: LEVELS[cur + 1], target, gap: Math.round((target - vo2) * 10) / 10 }
}

/**
 * Edad a la que tu VO2max sería «Bueno» de mediana (punto medio de Bueno), buscando por décadas: una «edad
 * física» aproximada cuando Garmin no la da. null si no se puede (sin sexo).
 */
export function fitnessAgeEstimate(vo2: number, sex: Sex): number | null {
  // Mediana aproximada de cada década = límite de Bueno (p60) menos un poco → usamos el inicio de Bueno.
  const mids = NORMS[sex].map((t) => (t[0] + t[1]) / 2) // ~p50
  if (vo2 >= mids[0]) return 20
  for (let i = 1; i < mids.length; i++) {
    if (vo2 >= mids[i]) {
      const hi = mids[i - 1]
      const lo = mids[i]
      return Math.round(20 + (i - 1) * 10 + ((hi - vo2) / (hi - lo)) * 10 + 5)
    }
  }
  return 80
}

/** FC máxima: la medida, si no la mayor vista en entrenos (si es plausible), si no Tanaka. */
export function maxHr(profile: Pick<AthleteProfile, 'max_hr'>, age: number | null, seenMax: number | null): { value: number; source: 'perfil' | 'entrenos' | 'edad' } | null {
  if (profile.max_hr) return { value: profile.max_hr, source: 'perfil' }
  const est = age !== null ? Math.round(208 - 0.7 * age) : null
  if (seenMax && seenMax >= 150 && (est === null || seenMax >= est - 15)) return { value: seenMax, source: 'entrenos' }
  return est !== null ? { value: est, source: 'edad' } : null
}

export function bmi(weightKg: number | null, heightCm: number | null): number | null {
  if (!weightKg || !heightCm) return null
  return Math.round((weightKg / (heightCm / 100) ** 2) * 10) / 10
}

export function bmiLabel(b: number): string {
  return b < 18.5 ? 'Bajo peso' : b < 25 ? 'Normal' : b < 30 ? 'Sobrepeso' : 'Obesidad'
}

/** VO2max absoluto (L/min) = relativo × peso. */
export function absoluteVo2(vo2: number, weightKg: number): number {
  return Math.round(((vo2 * weightKg) / 1000) * 100) / 100
}

/** VO2max relativo con otro peso, a igual capacidad absoluta. */
export function vo2AtWeight(vo2: number, weightKg: number, newWeightKg: number): number {
  return Math.round(((vo2 * weightKg) / newWeightKg) * 10) / 10
}

/** Kg a perder para llegar a `target` solo por peso (null si no tiene sentido: > 15 % del peso). */
export function kgForTarget(vo2: number, weightKg: number, target: number): number | null {
  if (target <= vo2) return 0
  const kg = weightKg - (vo2 * weightKg) / target
  return kg > weightKg * 0.15 ? null : Math.round(kg * 10) / 10
}

/** Mortalidad relativa aproximada por MET de diferencia (Kodama 2009: −13 % por MET). */
export function metsGain(delta: number): { mets: number; riskPct: number } {
  const mets = delta / 3.5
  return { mets: Math.round(mets * 10) / 10, riskPct: Math.round((1 - Math.pow(0.87, mets)) * 100) }
}

/** Mejora esperable en 8–12 semanas según el nivel (más margen cuanto más bajo). Rango en ml/kg/min. */
export function expectedGain(lv: Vo2Level): [number, number] {
  return lv === 'poor' ? [4, 7] : lv === 'fair' ? [3, 6] : lv === 'good' ? [2, 4] : lv === 'excellent' ? [1, 3] : [0.5, 2]
}

/** Rango de FC (ppm) para un % de la FC máx. */
export function hrRange(hrMax: number, lo: number, hi: number): [number, number] {
  return [Math.round(hrMax * lo), Math.round(hrMax * hi)]
}
