// «Listo para entrenar»: combina pulso en reposo frente a tu base, VFC (HRV) nocturna, sueño y carga de 7 días
// en una nota 0-100 con un consejo. Lógica pura. Solo se calcula con READINESS_MIN_DAYS días de Garmin.
import { addDays } from '../../lib/dates.ts'
import { hasData, rhrCheck, type GarminDaily } from './health.ts'

/** Días con datos de Garmin necesarios para que las bases personales signifiquen algo. */
export const READINESS_MIN_DAYS = 14

export type FactorKey = 'rhr' | 'hrv' | 'sleep' | 'load'
export interface Factor {
  key: FactorKey
  label: string
  /** 0-100: más es mejor recuperado. */
  score: number
  detail: string
  /** Frase corta para el consejo cuando este factor es el que más tira hacia abajo. */
  why: string
}

export type ReadinessLevel = 'push' | 'normal' | 'easy' | 'rest'
export type Readiness =
  | { ok: false; have: number; need: number }
  | {
      ok: true
      score: number
      level: ReadinessLevel
      title: string
      advice: string
      factors: Factor[]
      /** Señales que no han llegado hoy («la VFC»…): con ellas la nota sería más fiable. */
      missing: string[]
    }

export interface SleepInput {
  /** Minutos de la noche (acostarse → levantarse), o null. */
  minutes: number | null
  /** Puntuación de sueño de Garmin 0-100, o null. */
  garminScore: number | null
  targetHours: number
}

export interface LoadInput {
  acute: number
  /** Agudo/crónico (7 d / media semanal de 28 d); null si falta historial. */
  ratio: number | null
}

const WEIGHT: Record<FactorKey, number> = { rhr: 0.35, hrv: 0.25, sleep: 0.25, load: 0.15 }
const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)))
const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const spread = (v: number[]) => {
  const avg = v.reduce((s, x) => s + x, 0) / v.length
  return Math.sqrt(v.reduce((s, x) => s + (x - avg) ** 2, 0) / Math.max(1, v.length - 1))
}
/** Nota según cuántas veces tu variación normal te apartas de tu base: en tu base 70 (un día normal), y 20 puntos por cada una. */
const byDeviation = (diff: number, usual: number) => clamp(70 + (20 * diff) / usual)
/** Variación diaria mínima que se supone (ppm y %): por debajo, un día tonto hundiría la nota. */
const MIN_RHR_SPREAD = 2
const MIN_HRV_SPREAD = 8
const num = (v: number, d = 0) => v.toFixed(d).replace('.', ',')
/** 479,6 → "8 h 00" (se redondea antes de partir, para no dar "7 h 60"). */
const hm = (min: number) => {
  const t = Math.round(min)
  return `${Math.floor(t / 60)} h ${String(t % 60).padStart(2, '0')}`
}

/** Días con datos de Garmin hasta `date` (incluido). */
export function readinessDays(rows: readonly GarminDaily[], date: string): number {
  return rows.filter((r) => r.date <= date && hasData(r)).length
}

/** Valores de los 30 días anteriores a `date`. */
const before = (rows: readonly GarminDaily[], date: string, key: 'rhr' | 'hrv_night') => {
  const from = addDays(date, -30)
  return rows.filter((r) => r.date >= from && r.date < date).map((r) => r[key]).filter((x): x is number => x !== null)
}

/** Base de HRV nocturna antes de `date` (mediana de 30 días, mín. 7 noches). */
export function hrvBase(rows: readonly GarminDaily[], date: string): number | null {
  const v = before(rows, date, 'hrv_night')
  return v.length >= 7 ? median(v) : null
}

const HRV_STATUS_SCORE: Record<string, number> = { BALANCED: 70, UNBALANCED: 45, LOW: 30, POOR: 15 }

export function rhrFactor(rows: readonly GarminDaily[], date: string): Factor | null {
  const c = rhrCheck(rows, date)
  if (!c) return null
  const sign = c.delta > 0 ? '+' : ''
  const usual = Math.max(MIN_RHR_SPREAD, spread(before(rows, date, 'rhr')))
  return {
    key: 'rhr',
    label: 'Pulso en reposo',
    score: byDeviation(-c.delta, usual),
    detail: `${c.value} ppm · ${sign}${c.delta} vs base ${c.base}`,
    why: `el pulso en reposo está ${sign}${c.delta} ppm sobre tu base`,
  }
}

export function hrvFactor(rows: readonly GarminDaily[], date: string): Factor | null {
  const r = rows.find((x) => x.date === date)
  if (!r) return null
  const base = hrvBase(rows, date)
  if (r.hrv_night !== null && base) {
    const pct = (r.hrv_night / base - 1) * 100
    // El signo sale del valor ya redondeado: −0,3 % se muestra «0 %», no «−0 %».
    const shown = Math.round(Math.abs(pct))
    const sign = shown === 0 ? '' : pct > 0 ? '+' : '−'
    return {
      key: 'hrv',
      label: 'VFC nocturna',
      score: byDeviation(pct, Math.max(MIN_HRV_SPREAD, (spread(before(rows, date, 'hrv_night')) / base) * 100)),
      detail: `${r.hrv_night} ms · ${sign}${shown} % vs base ${Math.round(base)}`,
      why: `la VFC está un ${shown} % ${pct < 0 ? 'por debajo' : 'por encima'} de tu base`,
    }
  }
  const st = r.hrv_status?.toUpperCase()
  if (st && st in HRV_STATUS_SCORE) {
    return {
      key: 'hrv',
      label: 'VFC nocturna',
      score: HRV_STATUS_SCORE[st],
      detail: r.hrv_night !== null ? `${r.hrv_night} ms · ${st.toLowerCase()}` : st.toLowerCase(),
      why: 'la VFC está fuera de su rango habitual',
    }
  }
  return null
}

export function sleepFactor(s: SleepInput | null): Factor | null {
  if (!s || (s.minutes === null && s.garminScore === null)) return null
  const target = s.targetHours * 60
  // Durmiendo tu objetivo, 90; cada hora de menos quita 20 (antes, dormir 6 h de 8 aún daba 75: «listo para apretar»).
  const byTime = s.minutes !== null ? clamp(90 - ((target - s.minutes) / 60) * 20) : null
  const score = s.garminScore !== null && byTime !== null ? clamp(0.6 * s.garminScore + 0.4 * byTime) : (s.garminScore ?? byTime ?? 0)
  const parts = [s.minutes !== null ? hm(s.minutes) : null, s.garminScore !== null ? `puntuación ${s.garminScore}` : null]
  const short = s.minutes !== null && s.minutes < target - 30
  return {
    key: 'sleep',
    label: 'Sueño',
    score,
    detail: parts.filter(Boolean).join(' · '),
    why: short && s.minutes !== null ? `dormiste ${hm(s.minutes)} (objetivo ${num(s.targetHours, s.targetHours % 1 ? 1 : 0)} h)` : 'el sueño fue de poca calidad',
  }
}

export function loadFactor(l: LoadInput | null): Factor | null {
  if (!l || l.ratio === null) return null
  const r = l.ratio
  // Fresco (<0.8) puntúa alto; por encima de 1.3 la carga reciente pasa factura.
  const score = r < 0.8 ? 85 : r <= 1.3 ? clamp(80 - (r - 0.8) * 30) : clamp(65 - (r - 1.3) * 150)
  return {
    key: 'load',
    label: 'Carga 7 días',
    score,
    detail: `${Math.round(l.acute)} · ×${num(r, 2)} vs tu media`,
    why: `llevas una semana de carga alta (×${num(r, 1)} sobre tu media)`,
  }
}

export const TITLE: Record<ReadinessLevel, string> = {
  push: 'Listo para apretar',
  normal: 'Entrena con normalidad',
  easy: 'Mejor suave',
  rest: 'Toca descansar',
}

export function readinessLevel(score: number): ReadinessLevel {
  return score >= 75 ? 'push' : score >= 55 ? 'normal' : score >= 35 ? 'easy' : 'rest'
}

function adviceFor(level: ReadinessLevel, factors: readonly Factor[]): string {
  const worst = [...factors].sort((a, b) => a.score - b.score)[0]
  const drag = worst && worst.score < 55 ? worst.why : null
  switch (level) {
    case 'push':
      // Aun con buena nota, un factor claramente flojo (sueño corto, carga alta) se menciona.
      return drag ? `Buen día para apretar, aunque ${drag}.` : 'Todo en verde: buen día para series, cuestas o subir pesos.'
    case 'normal':
      return drag ? `Puedes entrenar lo previsto, aunque ${drag}.` : 'Entreno previsto sin problema; no hace falta buscar récords.'
    case 'easy':
      return `Hoy suave (zona 2, técnica o movilidad): ${drag ?? 'la recuperación no está completa'}.`
    case 'rest':
      return `Descanso o paseo: ${drag ?? 'varias señales de cansancio a la vez'}. Duerme bien esta noche.`
  }
}

/**
 * Nota del día. Necesita READINESS_MIN_DAYS días de Garmin, al menos 2 factores y alguna señal del cuerpo (pulso o
 * VFC): solo con horas de sueño y carga no se sabe cómo has recuperado.
 */
export function readiness(rows: readonly GarminDaily[], date: string, sleep: SleepInput | null, load: LoadInput | null): Readiness | null {
  const have = readinessDays(rows, date)
  if (have < READINESS_MIN_DAYS) return { ok: false, have, need: READINESS_MIN_DAYS }
  const rhr = rhrFactor(rows, date)
  const hrv = hrvFactor(rows, date)
  const night = sleepFactor(sleep)
  const factors = [rhr, hrv, night, loadFactor(load)].filter((f): f is Factor => f !== null)
  if (factors.length < 2 || (!rhr && !hrv)) return null
  const missing = [!rhr && 'el pulso en reposo', !hrv && 'la VFC', !night ? 'el sueño' : sleep?.garminScore === null && 'la puntuación de sueño'].filter(
    (x): x is string => !!x,
  )
  const w = factors.reduce((s, f) => s + WEIGHT[f.key], 0)
  let score = factors.reduce((s, f) => s + f.score * WEIGHT[f.key], 0) / w
  // Una señal del cuerpo muy mala no se compensa con las demás (la carga ya se mira por tipo de entreno).
  const worst = Math.min(...factors.filter((f) => f.key !== 'load').map((f) => f.score))
  if (worst < 30) score = Math.min(score, 54)
  const s = clamp(score)
  const level = readinessLevel(s)
  return { ok: true, score: s, level, title: TITLE[level], advice: adviceFor(level, factors), factors, missing }
}
