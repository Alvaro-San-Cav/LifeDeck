import type { GarminSleepStats } from './types'

const DAY_FMT = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const WEEKDAY = ['D', 'L', 'M', 'X', 'J', 'V', 'S'] as const

function utc(date: string): Date {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

/** '2026-11-15' -> 'dom, 15 nov' */
export function formatDayEs(date: string): string {
  return DAY_FMT.format(utc(date)).replace(/\./g, '')
}

const HOURS_FMT = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 })

/** 7.5 -> '7,5 h'; 8 -> '8 h' (coma decimal es-ES). */
export function formatHoursEs(hours: number): string {
  return `${HOURS_FMT.format(hours)} h`
}

/** Inicial del día de la semana: L M X J V S D. */
export function weekdayLetter(date: string): string {
  return WEEKDAY[utc(date).getUTCDay()]
}

function hm(sec: number): string {
  const m = Math.round(sec / 60)
  const h = Math.floor(m / 60)
  return h ? `${h} h ${String(m % 60).padStart(2, '0')}` : `${m} min`
}

/**
 * 'Garmin 82 · profundo 1 h 20 · REM 1 h 45 · despierto 12 min' (null si no hay datos).
 * Si es una estimación (noche sin reloj): '≈ Estimado · puntuación 78 · profundo …'.
 */
export function garminSleepLine(g: (GarminSleepStats & { estimated?: boolean }) | null | undefined): string | null {
  if (!g) return null
  const parts: string[] = []
  if (g.estimated) parts.push('≈ Estimado')
  if (g.score !== null) parts.push(g.estimated ? `puntuación ${g.score}` : `Garmin ${g.score}`)
  if (g.deep_s) parts.push(`profundo ${hm(g.deep_s)}`)
  if (g.rem_s) parts.push(`REM ${hm(g.rem_s)}`)
  if (g.light_s) parts.push(`ligero ${hm(g.light_s)}`)
  if (g.awake_s) parts.push(`despierto ${hm(g.awake_s)}`)
  return parts.length ? parts.join(' · ') : null
}
