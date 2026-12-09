import { useMemo } from 'react'
import { addDays } from '../../lib/dates'
import { useToday } from '../calendar/useToday'
import { useSleepLogs } from './api'
import type { GarminSleepStats, SleepLog } from './types'

/** Noches de referencia (con datos de Garmin) que se miran hacia atrás. */
export const ESTIMATE_WINDOW_DAYS = 90
/** Mínimo de noches con Garmin para atreverse a estimar. */
export const MIN_BASIS = 3

export type SleepEstimate = GarminSleepStats & { estimated: true; basis: number }

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

function tibSeconds(log: Pick<SleepLog, 'bed_at' | 'wake_at'>): number | null {
  if (!log.bed_at || !log.wake_at) return null
  const s = (Date.parse(log.wake_at) - Date.parse(log.bed_at)) / 1000
  return Number.isFinite(s) && s > 0 && s < 20 * 3600 ? s : null
}

/** Mínimos cuadrados y = a + b·x; null si no hay variación en x. */
function linearFit(points: [number, number][]): { a: number; b: number } | null {
  const n = points.length
  const mx = points.reduce((s, p) => s + p[0], 0) / n
  const my = points.reduce((s, p) => s + p[1], 0) / n
  let sxx = 0
  let sxy = 0
  for (const [x, y] of points) {
    sxx += (x - mx) ** 2
    sxy += (x - mx) * (y - my)
  }
  if (sxx < 1e-9) return null
  const b = sxy / sxx
  return { a: my - b * mx, b }
}

/**
 * Estima las métricas tipo Garmin de una noche sin reloj a partir de tus noches con Garmin:
 *  - Despierto: mediana de tu fracción despierto/tiempo en cama, aplicada a las horas que pones.
 *  - Fases: mediana de tus proporciones profundo/REM sobre el sueño total; ligero = el resto.
 *  - Puntuación: recta puntuación ~ horas dormidas de tus noches puntuadas (≥5), acotada 0-100.
 * Null si la noche no tiene horas válidas o hay menos de MIN_BASIS noches de referencia.
 */
export function estimateNight(
  night: Pick<SleepLog, 'bed_at' | 'wake_at'>,
  history: readonly SleepLog[],
): SleepEstimate | null {
  const tib = tibSeconds(night)
  if (tib === null) return null
  const ref = history.filter((l) => l.garmin && (l.garmin.total_s ?? 0) > 0)
  if (ref.length < MIN_BASIS) return null

  const awakeRatios: number[] = []
  const deepR: number[] = []
  const remR: number[] = []
  for (const l of ref) {
    const g = l.garmin!
    const total = g.total_s!
    const awake = g.awake_s ?? 0
    const bedTime = tibSeconds(l) ?? total + awake
    if (bedTime > 0) awakeRatios.push(Math.min(0.5, Math.max(0, awake / bedTime)))
    if (g.deep_s != null) deepR.push(g.deep_s / total)
    if (g.rem_s != null) remR.push(g.rem_s / total)
  }
  const awake_s = Math.round(tib * (awakeRatios.length ? median(awakeRatios) : 0.05))
  const total_s = Math.max(0, Math.round(tib - awake_s))
  const deep_s = deepR.length ? Math.round(total_s * median(deepR)) : null
  const rem_s = remR.length ? Math.round(total_s * median(remR)) : null
  const light_s = deep_s != null && rem_s != null ? Math.max(0, total_s - deep_s - rem_s) : null

  let score: number | null = null
  const scored = ref.filter((l) => l.garmin!.score != null).map((l): [number, number] => [l.garmin!.total_s! / 3600, l.garmin!.score!])
  if (scored.length >= 5) {
    const fit = linearFit(scored)
    const raw = fit ? fit.a + fit.b * (total_s / 3600) : median(scored.map((p) => p[1]))
    score = Math.round(Math.min(100, Math.max(0, raw)))
  }

  return { score, total_s, deep_s, light_s, rem_s, awake_s, estimated: true, basis: ref.length }
}

/**
 * Métricas de una noche: las de Garmin si traen sueño; si no, la estimación (conservando la puntuación
 * de Garmin si la hay). Si no se puede estimar, lo que haya de Garmin (o null).
 */
export function nightStats(log: SleepLog | undefined, history: readonly SleepLog[]): GarminSleepStats | SleepEstimate | null {
  if (!log) return null
  if (log.garmin && (log.garmin.total_s ?? 0) > 0) return log.garmin
  const est = estimateNight(log, history)
  if (!est) return log.garmin ?? null
  return log.garmin?.score != null ? { ...est, score: log.garmin.score } : est
}

/** Noches de referencia para estimar (últimos 90 días; React Query las cachea). */
export function useEstimateBasis(): SleepLog[] {
  const today = useToday()
  const logs = useSleepLogs({ from: addDays(today, -ESTIMATE_WINDOW_DAYS), to: today })
  return useMemo(() => (logs.data ?? []).filter((l) => l.garmin), [logs.data])
}
