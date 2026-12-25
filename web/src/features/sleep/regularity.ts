// Regularidad del sueño con rangos basados en evidencia (ver docs/sleep-regularity.md):
//  - SRI (Sleep Regularity Index): Phillips 2017; Windred 2024 (UK Biobank, mortalidad); Lunsford-Avery 2018.
//  - Desviación típica de horas y de duración: Huang & Redline 2020 (MESA, JACC).
//  - Jet lag social: Wittmann 2006; Roenneberg 2012.
//  - Duración: AASM/SRS 2015 (≥7 h), NSF 2015 (7–9 h).
// Todo en minutos locales (estable ante DST). Lógica pura.
import { addDays } from '../../lib/dates.ts'
import {
  circularDiff,
  circularMeanMinutes,
  circularStdMinutes,
  formatDuration,
  minutesOfDay,
  nightDurationMin,
} from './compute.ts'
import type { SleepLog } from './types'

/** Ventana principal y mínimo de noches para dar una cifra (con menos, ruido). */
export const REGULARITY_WINDOW = 14
export const MIN_NIGHTS = 5

export type Band = 'good' | 'ok' | 'poor'

/** Intervalo dormido de una fila en minutos relativos a la medianoche de su fecha (acostarse suele ser < 0). */
export function nightInterval(log: Pick<SleepLog, 'bed_at' | 'wake_at'>): { bed: number; wake: number } | null {
  if (!log.bed_at || !log.wake_at) return null
  const b = minutesOfDay(log.bed_at)
  const bed = b >= 720 ? b - 1440 : b
  const wake = minutesOfDay(log.wake_at)
  if (wake <= bed || wake - bed >= 20 * 60) return null
  return { bed, wake }
}

/**
 * SRI aproximado (−100..100, en la práctica 50..100): probabilidad de estar en el mismo estado
 * (dormido/despierto) a la misma hora en días consecutivos. Con solo horas de acostarse/levantarse
 * (sin siestas ni despertares) sale algo más alto que con actigrafía.
 * null con menos de MIN_NIGHTS-1 pares de noches consecutivas.
 */
export function sleepRegularityIndex(logs: readonly SleepLog[]): number | null {
  const byDate = new Map(logs.map((l) => [l.date, l]))
  const scores: number[] = []
  for (const l of logs) {
    const a = nightInterval(l)
    const next = byDate.get(addDays(l.date, 1))
    const b = next ? nightInterval(next) : null
    if (!a || !b) continue
    const overlap = Math.max(0, Math.min(a.wake, b.wake) - Math.max(a.bed, b.bed))
    const mismatch = a.wake - a.bed + (b.wake - b.bed) - 2 * overlap
    scores.push(100 - (200 * mismatch) / 1440)
  }
  if (scores.length < MIN_NIGHTS - 1) return null
  return Math.round(scores.reduce((s, x) => s + x, 0) / scores.length)
}

function std(values: readonly number[]): number | null {
  if (values.length < 2) return null
  const mean = values.reduce((s, v) => s + v, 0) / values.length
  return Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length)
}

/** Parte de la noche que se duerme de media en la gente; se usa si aún no hay noches tuyas con reloj. */
export const TYPICAL_EFFICIENCY = 0.9

/** Tu parte dormida de la noche: mediana de tus noches con reloj (mín. 3); si no las hay, la típica. */
export function efficiencyOf(logs: readonly SleepLog[]): number {
  const r: number[] = []
  for (const l of logs) {
    const total = l.garmin?.total_s ?? 0
    const inBed = nightDurationMin(l)
    if (total > 0 && inBed) r.push(Math.min(1, total / 60 / inBed))
  }
  if (r.length < 3) return TYPICAL_EFFICIENCY
  r.sort((a, b) => a - b)
  const m = r.length >> 1
  return r.length % 2 ? r[m] : (r[m - 1] + r[m]) / 2
}

/** Minutos dormido: Garmin si lo hay; si no, el tiempo entre acostarse y levantarse × `efficiency` (ver efficiencyOf). */
export function asleepMin(log: SleepLog, efficiency = TYPICAL_EFFICIENCY): number | null {
  const total = log.garmin?.total_s ?? 0
  if (total > 0) return Math.round(total / 60)
  const inBed = nightDurationMin(log)
  return inBed === null ? null : Math.round(inBed * efficiency)
}

/** Día de la semana (0 = domingo) de una fecha 'YYYY-MM-DD'. */
function weekday(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).getDay()
}

/**
 * Jet lag social (min): diferencia entre el punto medio del sueño en días libres (noches que acaban
 * en sábado o domingo) y en laborables. Necesita ≥2 noches libres y ≥3 laborables.
 */
export function socialJetlagMin(logs: readonly SleepLog[]): number | null {
  const free: number[] = []
  const work: number[] = []
  for (const l of logs) {
    const iv = nightInterval(l)
    if (!iv) continue
    const mid = (((iv.bed + iv.wake) / 2) % 1440 + 1440) % 1440
    const wd = weekday(l.date)
    if (wd === 0 || wd === 6) free.push(mid)
    else work.push(mid)
  }
  if (free.length < 2 || work.length < 3) return null
  const f = circularMeanMinutes(free)
  const w = circularMeanMinutes(work)
  if (f === null || w === null) return null
  return Math.round(Math.abs(circularDiff(f, w)))
}

export interface Regularity {
  nights: number
  sri: number | null
  bedStd: number | null
  wakeStd: number | null
  durationStd: number | null
  avgAsleep: number | null
  socialJetlag: number | null
}

/**
 * Métricas de regularidad. `recent` = noches de la ventana principal (14); `long` = 28-30 noches
 * (para el jet lag social, que necesita varios fines de semana).
 */
export function regularity(recent: readonly SleepLog[], long: readonly SleepLog[] = recent): Regularity {
  const complete = recent.filter((l) => nightInterval(l))
  const enough = complete.length >= MIN_NIGHTS
  const beds = complete.map((l) => minutesOfDay(l.bed_at!))
  const wakes = complete.map((l) => minutesOfDay(l.wake_at!))
  const durs = complete.map((l) => nightDurationMin(l)).filter((d): d is number => d !== null)
  const eff = efficiencyOf(long)
  const asleep = recent.map((l) => asleepMin(l, eff)).filter((d): d is number => d !== null)
  const round = (n: number | null) => (n === null ? null : Math.round(n))
  return {
    nights: complete.length,
    sri: sleepRegularityIndex(recent),
    bedStd: enough ? round(circularStdMinutes(beds)) : null,
    wakeStd: enough ? round(circularStdMinutes(wakes)) : null,
    durationStd: enough ? round(std(durs)) : null,
    avgAsleep: asleep.length >= MIN_NIGHTS ? Math.round(asleep.reduce((s, x) => s + x, 0) / asleep.length) : null,
    socialJetlag: socialJetlagMin(long),
  }
}

// ---------- Bandas ----------

/** SRI: ≥85 bueno, 75–84 mejorable, <75 irregular (algo más estricto que actigrafía: ver arriba). */
export function sriBand(v: number): Band {
  return v >= 85 ? 'good' : v >= 75 ? 'ok' : 'poor'
}

/** Desviación típica de hora de acostarse/levantarse: ≤30 bueno, 31–60 mejorable, >60 irregular. */
export function timingStdBand(v: number): Band {
  return v <= 30 ? 'good' : v <= 60 ? 'ok' : 'poor'
}

/** Desviación típica de la duración: ≤60 bueno, 61–90 mejorable, >90 irregular. */
export function durationStdBand(v: number): Band {
  return v <= 60 ? 'good' : v <= 90 ? 'ok' : 'poor'
}

/** Jet lag social: <60 bueno, 60–119 mejorable, ≥120 irregular. */
export function jetlagBand(v: number): Band {
  return v < 60 ? 'good' : v < 120 ? 'ok' : 'poor'
}

/** Sueño medio (dormido): 7–9 h bueno, 6–7 o 9–10 h mejorable, <6 o >10 h malo. */
export function asleepBand(min: number): Band {
  if (min >= 420 && min <= 540) return 'good'
  if (min >= 360 && min <= 600) return 'ok'
  return 'poor'
}

// Redondea antes de partir en horas: 119,7 min es "2 h", no "1 h 60 min".
const fmt = formatDuration

/** Frase corta para cada métrica y banda. */
export function regularityCopy(metric: 'sri' | 'timing' | 'duration' | 'jetlag' | 'asleep', band: Band, value: number): string {
  switch (metric) {
    case 'sri':
      return band === 'good'
        ? 'Horario muy regular.'
        : band === 'ok'
          ? 'Algo irregular: intenta acostarte y levantarte a la misma hora.'
          : 'Horario irregular: la regularidad pesa tanto como las horas.'
    case 'timing':
      return band === 'good'
        ? `Varías ±${fmt(value)}, dentro de lo saludable.`
        : band === 'ok'
          ? `Varías ±${fmt(value)}; apunta a menos de 30 min.`
          : `Varías ±${fmt(value)}, por encima de 1 h.`
    case 'duration':
      return band === 'good'
        ? 'Duración estable de una noche a otra.'
        : band === 'ok'
          ? 'La duración baila bastante entre noches.'
          : 'Duración muy desigual: noches cortas y largas alternas.'
    case 'jetlag':
      return band === 'good'
        ? 'Fin de semana alineado con los laborables.'
        : band === 'ok'
          ? `El finde te desplazas ${fmt(value)}; procura menos de 1 h.`
          : `Jet lag social de ${fmt(value)}: como cambiar de huso cada semana.`
    case 'asleep':
      if (band === 'good') return 'En rango recomendado (7–9 h dormido).'
      if (value < 420) return band === 'ok' ? 'Algo corto: el mínimo saludable es 7 h.' : 'Por debajo de 6 h.'
      return band === 'ok' ? 'Algo largo (más de 9 h).' : 'Más de 10 h de forma habitual.'
  }
}
