// «Tu semana»: 7 días frente a la media de las 4 semanas anteriores, cruzando todos los módulos.
// Lógica pura. Las ventanas son de 7 días móviles terminando en `end` (hoy o semanas atrás), para que
// la comparación sea justa aunque la semana natural esté a medias.
import type { FinanceEntry, ISODate, JournalEntry, Workout } from '../../types/db'
import { addDays } from '../../lib/dates.ts'
import { asleepMin, efficiencyOf } from '../sleep/regularity.ts'
import { circularDiff, circularMeanMinutes, minutesOfDay } from '../sleep/compute.ts'
import type { SleepLog } from '../sleep/types'
import { completionBetween, buildLogIndex, dayState, type StatHabit, type StatLog } from '../progress/compute.ts'
import { playedMs } from '../spotify/analysis.ts'
import type { Play } from '../spotify/types'
import type { Watch } from '../youtube/takeout'
import { estMs } from '../netflix/analysis.ts'
import type { NetflixView } from '../netflix/types'

export const BASE_WEEKS = 4
export type Win = { from: ISODate; to: ISODate }

/** Ventana actual (7 días hasta `end`) y las `BASE_WEEKS` anteriores, de la más reciente a la más antigua. */
export function windows(end: ISODate): { cur: Win; base: Win[] } {
  const w = (k: number): Win => ({ from: addDays(end, -7 * k - 6), to: addDays(end, -7 * k) })
  return { cur: w(0), base: Array.from({ length: BASE_WEEKS }, (_, i) => w(i + 1)) }
}

export interface WeekData {
  today: ISODate
  sleep: readonly SleepLog[]
  workouts: readonly Workout[]
  habits: readonly StatHabit[]
  logs: readonly StatLog[]
  journal: readonly JournalEntry[]
  finance: readonly FinanceEntry[]
  youtube: readonly Watch[]
  spotify: readonly Play[]
  netflix: readonly NetflixView[]
  /**
   * `netflix` trae el historial entero, no un tramo recortado por fecha: solo entonces su primera fila es
   * el primer día importado y las semanas anteriores son un hueco. Si falta o es false, la primera fila
   * recibida es solo el borde de la consulta y no dice nada (YouTube llega siempre recortado).
   */
  netflixWhole?: boolean
}

export type MetricKey = 'sleep' | 'bed' | 'workouts' | 'trainMin' | 'km' | 'habits' | 'mood' | 'spend' | 'youtube' | 'music' | 'netflix'
export type Better = 'up' | 'down' | 'none'

export interface Metric {
  key: MetricKey
  group: 'Cuerpo' | 'Hábitos y ánimo' | 'Dinero' | 'Pantallas'
  label: string
  value: number | null
  base: number | null
  better: Better
  /** Cambio frente a la media: relativo (−1…∞) o absoluto en la unidad, según `deltaKind`. */
  delta: number | null
  deltaKind: 'rel' | 'abs'
  /** Umbral para considerar el cambio notable. */
  threshold: number
  fmt: (v: number) => string
  fmtDelta: (d: number) => string
}

const inWin = (d: string, w: Win) => d >= w.from && d <= w.to
const localDay = (iso: string) => new Date(iso).toLocaleDateString('sv-SE')
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

/**
 * Días que se da por cubierta una exportación manual (Takeout, CSV de Netflix) después de su último día
 * con datos. No se guarda la fecha de importación, así que se usa la misma regla que el servidor
 * (GAP_DAYS en web/api/_lib/insights/summary.ts): 7 días o más sin filas es que falta exportar; menos,
 * que no se vio nada. Mantener los dos valores iguales.
 */
export const EXPORT_GAP_DAYS = 7

/**
 * ¿Cubre la exportación manual la ventana? Sí, si la última fila es de menos de `EXPORT_GAP_DAYS` días
 * antes del final de la ventana: entonces sus días sin filas son ceros reales; si es más antigua, es un
 * hueco y no un 0. `whole` = las filas son el historial entero (no un tramo recortado por fecha): solo
 * entonces una ventana anterior a la primera fila es también un hueco.
 */
function covers<T>(rows: readonly T[], at: (x: T) => string, w: Win, whole: boolean): boolean {
  let lo = Infinity
  let hi = -Infinity
  for (const x of rows) {
    const t = Date.parse(at(x))
    if (t < lo) lo = t
    if (t > hi) hi = t
  }
  if (hi === -Infinity) return false
  if (whole && w.to < localDay(new Date(lo).toISOString())) return false
  return localDay(new Date(hi).toISOString()) > addDays(w.to, -EXPORT_GAP_DAYS)
}

export const fmtMin = (m: number) => {
  const r = Math.round(m)
  const h = Math.floor(Math.abs(r) / 60)
  const mm = Math.abs(r) % 60
  return h ? `${h} h${mm ? ` ${String(mm).padStart(2, '0')}` : ''}` : `${Math.abs(r)} min`
}
/** Duración en h:mm para celdas compactas (479,6 min → "8:00", nunca "7:60"). */
export const fmtHM = (m: number) => {
  const r = Math.max(0, Math.round(m))
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`
}
const hhmm = (m: number) => {
  const x = ((Math.round(m) % 1440) + 1440) % 1440
  return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`
}
// `useGrouping: 'always'`: en es-ES los números de 4 cifras no llevan punto de millar por defecto.
const num = (v: number, d = 0) => v.toLocaleString('es-ES', { maximumFractionDigits: d, useGrouping: 'always' })
const pct = (d: number) => `${d >= 0 ? '+' : '−'}${Math.round(Math.abs(d) * 100)} %`
const signed = (f: (v: number) => string) => (d: number) => `${d >= 0 ? '+' : '−'}${f(Math.abs(d))}`

/** Valor de cada métrica en una ventana; null = sin datos suficientes. */
function measure(key: MetricKey, d: WeekData, w: Win): number | null {
  switch (key) {
    case 'sleep': {
      const eff = efficiencyOf(d.sleep)
      const xs = d.sleep.filter((l) => inWin(l.date, w)).map((l) => asleepMin(l, eff)).filter((x): x is number => x !== null)
      return xs.length >= 2 ? mean(xs) : null
    }
    case 'bed': {
      const xs = d.sleep.filter((l) => inWin(l.date, w) && l.bed_at).map((l) => minutesOfDay(l.bed_at!))
      return xs.length >= 2 ? circularMeanMinutes(xs) : null
    }
    case 'workouts':
      return d.workouts.filter((x) => inWin(localDay(x.started_at), w)).length
    case 'trainMin':
      return d.workouts.filter((x) => inWin(localDay(x.started_at), w)).reduce((a, x) => a + (x.duration_min ?? 0), 0)
    case 'km':
      return d.workouts.filter((x) => inWin(localDay(x.started_at), w)).reduce((a, x) => a + (x.distance_km ?? 0), 0)
    case 'habits': {
      if (!d.habits.length) return null
      const r = completionBetween(d.habits, buildLogIndex(d.logs), w.from, w.to, d.today)
      return r.rate === null ? null : r.rate * 100
    }
    case 'mood': {
      const xs = d.journal.filter((j) => inWin(j.date, w) && j.mood !== null).map((j) => j.mood as number)
      return xs.length >= 2 ? mean(xs) : null
    }
    case 'spend':
      return d.finance.filter((e) => e.kind === 'GASTO' && e.status !== 'discarded' && inWin(e.date, w)).reduce((a, e) => a + e.amount, 0)
    case 'youtube':
      // Las filas de YouTube Music salen del mismo Takeout: también dicen hasta dónde llega lo importado.
      // Llegan recortadas por fecha (5 semanas), así que no hay límite inferior que aplicar.
      if (!covers(d.youtube, (x) => x.watched_at, w, false)) return null
      return d.youtube.filter((x) => !x.music && inWin(localDay(x.watched_at), w)).length
    case 'music':
      return d.spotify.filter((p) => inWin(localDay(p.played_at), w)).reduce((a, p) => a + playedMs(p), 0) / 60_000
    case 'netflix':
      if (!covers(d.netflix, (v) => v.started_at, w, d.netflixWhole === true)) return null
      return d.netflix.filter((v) => inWin(localDay(v.started_at), w)).reduce((a, v) => a + estMs(v), 0) / 60_000
  }
}

type Def = Omit<Metric, 'value' | 'base' | 'delta'> & { source: (d: WeekData) => boolean }

const DEFS: Def[] = [
  { key: 'sleep', group: 'Cuerpo', label: 'Sueño por noche', better: 'up', deltaKind: 'abs', threshold: 20, fmt: fmtMin, fmtDelta: signed(fmtMin), source: (d) => d.sleep.length > 0 },
  { key: 'bed', group: 'Cuerpo', label: 'Hora de acostarte', better: 'down', deltaKind: 'abs', threshold: 20, fmt: hhmm, fmtDelta: (x) => `${fmtMin(Math.abs(x))} ${x >= 0 ? 'más tarde' : 'antes'}`, source: (d) => d.sleep.some((l) => l.bed_at) },
  { key: 'workouts', group: 'Cuerpo', label: 'Entrenos', better: 'up', deltaKind: 'abs', threshold: 1, fmt: (v) => num(v, 1), fmtDelta: signed((v) => num(v, 1)), source: (d) => d.workouts.length > 0 },
  { key: 'trainMin', group: 'Cuerpo', label: 'Tiempo entrenando', better: 'up', deltaKind: 'rel', threshold: 0.2, fmt: fmtMin, fmtDelta: pct, source: (d) => d.workouts.length > 0 },
  { key: 'km', group: 'Cuerpo', label: 'Distancia', better: 'up', deltaKind: 'rel', threshold: 0.2, fmt: (v) => `${num(v, 1)} km`, fmtDelta: pct, source: (d) => d.workouts.some((w) => (w.distance_km ?? 0) > 0) },
  { key: 'habits', group: 'Hábitos y ánimo', label: 'Hábitos cumplidos', better: 'up', deltaKind: 'abs', threshold: 8, fmt: (v) => `${Math.round(v)} %`, fmtDelta: (x) => `${x >= 0 ? '+' : '−'}${Math.round(Math.abs(x))} pts`, source: (d) => d.habits.length > 0 },
  { key: 'mood', group: 'Hábitos y ánimo', label: 'Ánimo medio', better: 'up', deltaKind: 'abs', threshold: 0.4, fmt: (v) => `${num(v, 1)} / 5`, fmtDelta: signed((v) => num(v, 1)), source: (d) => d.journal.some((j) => j.mood !== null) },
  { key: 'spend', group: 'Dinero', label: 'Gasto apuntado', better: 'down', deltaKind: 'rel', threshold: 0.25, fmt: (v) => `${num(v, 0)} €`, fmtDelta: pct, source: (d) => d.finance.some((e) => e.kind === 'GASTO') },
  { key: 'youtube', group: 'Pantallas', label: 'Vídeos de YouTube', better: 'down', deltaKind: 'rel', threshold: 0.25, fmt: (v) => num(v), fmtDelta: pct, source: (d) => d.youtube.length > 0 },
  { key: 'netflix', group: 'Pantallas', label: 'Netflix', better: 'down', deltaKind: 'rel', threshold: 0.25, fmt: fmtMin, fmtDelta: pct, source: (d) => d.netflix.length > 0 },
  { key: 'music', group: 'Pantallas', label: 'Música', better: 'none', deltaKind: 'rel', threshold: 0.25, fmt: fmtMin, fmtDelta: pct, source: (d) => d.spotify.length > 0 },
]

/** Métricas de la ventana `cur` frente a la media de `base` (solo las fuentes con datos). */
export function metrics(d: WeekData, end: ISODate): Metric[] {
  const { cur, base } = windows(end)
  return DEFS.filter((def) => def.source(d)).map(({ source: _s, ...def }) => {
    const value = measure(def.key, d, cur)
    const bs = base.map((w) => measure(def.key, d, w)).filter((x): x is number => x !== null)
    const b = def.key === 'bed' ? circularMeanMinutes(bs) : bs.length ? mean(bs) : null
    let delta: number | null = null
    if (value !== null && b !== null) {
      if (def.key === 'bed') delta = circularDiff(value, b)
      else if (def.deltaKind === 'abs') delta = value - b
      else delta = b > 0 ? value / b - 1 : value > 0 ? 1 : 0
    }
    return { ...def, value, base: b, delta }
  })
}

export type Verdict = 'better' | 'worse' | 'same' | 'neutral'

/** ¿El cambio es notable y en qué sentido? */
export function verdict(m: Metric): Verdict {
  if (m.delta === null || Math.abs(m.delta) < m.threshold) return 'same'
  if (m.better === 'none') return 'neutral'
  return (m.delta > 0) === (m.better === 'up') ? 'better' : 'worse'
}

export interface DayRow {
  date: ISODate
  sleepMin: number | null
  trainMin: number
  habitsRate: number | null
  mood: number | null
  /** Vídeos de YouTube + episodios/películas de Netflix. */
  screens: number
}

/** Una fila por día de la ventana actual (de más antiguo a más reciente). */
export function days(d: WeekData, end: ISODate): DayRow[] {
  const idx = buildLogIndex(d.logs)
  const eff = efficiencyOf(d.sleep)
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(end, i - 6)
    const w = { from: date, to: date }
    const log = d.sleep.find((l) => l.date === date)
    // Hoy con hábitos pendientes está en curso: sin porcentaje (con 1 hecho de 5 saldría «100 %»).
    const open = date === d.today && d.habits.some((x) => dayState(x, idx, date, d.today) === 'pending')
    const h = d.habits.length && !open ? completionBetween(d.habits, idx, date, date, d.today).rate : null
    return {
      date,
      sleepMin: log ? asleepMin(log, eff) : null,
      trainMin: measure('trainMin', d, w) ?? 0,
      habitsRate: h,
      mood: d.journal.find((j) => j.date === date)?.mood ?? null,
      screens: (measure('youtube', d, w) ?? 0) + new Set(d.netflix.filter((v) => localDay(v.started_at) === date).map((v) => v.title)).size,
    }
  })
}
