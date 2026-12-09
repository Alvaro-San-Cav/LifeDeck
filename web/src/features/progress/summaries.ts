// Textos de los gráficos de Progreso (resúmenes accesibles y fechas cortas). Lógica pura.
import type { ISODate } from '../../types/db'
import { formatMood, formatPct, type MoodPoint, type WeekPoint } from './compute'

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'] as const

/** '2026-11-03' -> '3 nov' */
export function shortDate(date: ISODate): string {
  return `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`
}

export function trendSummary(weeks: readonly WeekPoint[]): string {
  const withData = weeks.filter((w) => w.rate !== null)
  if (!withData.length) return `Cumplimiento semanal de las últimas ${weeks.length} semanas: sin datos.`
  const avg = withData.reduce((a, w) => a + w.rate!, 0) / withData.length
  const best = withData.reduce((b, w) => (w.rate! > b.rate! ? w : b))
  const last = weeks[weeks.length - 1]
  return (
    `Cumplimiento semanal de las últimas ${weeks.length} semanas. Media ${formatPct(avg)}. ` +
    `Mejor semana: la del ${shortDate(best.start)}, con ${formatPct(best.rate)}. ` +
    `Esta semana: ${formatPct(last.rate)}.`
  )
}

export function moodSummary(points: readonly MoodPoint[], avg: number | null, avgLabel: string | null): string {
  const n = points.filter((p) => p.mood !== null).length
  if (!n) return `Ánimo de los últimos ${points.length} días: sin registros.`
  return `Ánimo de los últimos ${points.length} días: ${n} ${n === 1 ? 'registro' : 'registros'}, media ${avg === null ? '—' : formatMood(avg)}${avgLabel ? ` (${avgLabel})` : ''}.`
}
