// Steam: minutos por día y hora, juegos más jugados y biblioteca. Lógica pura.
import { addDays } from '../../lib/dates'
import type { Playtime, SteamGame } from './api'

const MIN = 60_000

/**
 * Milisegundos de un timestamptz de PostgREST. Safari (iPhone) es estricto con `Date.parse`: exige 'T',
 * como mucho milisegundos y offset con dos puntos; PostgREST puede devolver microsegundos y '+00'.
 * NaN si no es una fecha válida.
 */
export function parseTs(iso: string | null | undefined): number {
  const s = (iso ?? '').trim()
  if (!s) return NaN
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s)) return Date.parse(s)
  const norm = s
    .replace(' ', 'T')
    .replace(/(\.\d{3})\d+/, '$1')
    .replace(/([+-]\d{2})$/, '$1:00')
    .replace(/([+-]\d{2})(\d{2})$/, '$1:$2')
  return Date.parse(norm)
}

/** Cada fila son minutos jugados antes de `at` (desde la sync anterior): se sitúan en su punto medio. */
export const midT = (p: Playtime) => parseTs(p.at) - (p.minutes * MIN) / 2

const localDay = (t: number) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function dayStartISO(today: string, days: number): string {
  const [y, m, d] = addDays(today, -(days - 1)).split('-').map(Number)
  return new Date(y, m - 1, d).toISOString()
}

/** Minutos por día local de los últimos `days` días (hasta hoy). */
export function dailyMinutes(rows: readonly Playtime[], today: string, days: number): { date: string; min: number }[] {
  const out = Array.from({ length: days }, (_, i) => ({ date: addDays(today, i - days + 1), min: 0 }))
  const idx = new Map(out.map((d, i) => [d.date, i]))
  for (const r of rows) {
    const i = idx.get(localDay(midT(r)))
    if (i !== undefined) out[i].min += r.minutes
  }
  return out
}

/** Minutos por hora del día (0–23). */
export function hourly(rows: readonly Playtime[]): number[] {
  const h = Array.from({ length: 24 }, () => 0)
  for (const r of rows) {
    const t = midT(r)
    if (Number.isFinite(t)) h[new Date(t).getHours()] += r.minutes
  }
  return h
}

export interface GameStat {
  appid: number
  name: string
  icon: string | null
  min: number
  days: number
}

/** Juegos más jugados en las filas dadas. */
export function topGames(rows: readonly Playtime[], games: readonly SteamGame[], max = 8): GameStat[] {
  const byId = new Map(games.map((g) => [g.appid, g]))
  const m = new Map<number, { min: number; days: Set<string> }>()
  for (const r of rows) {
    const s = m.get(r.appid) ?? { min: 0, days: new Set<string>() }
    s.min += r.minutes
    const t = midT(r)
    if (Number.isFinite(t)) s.days.add(localDay(t))
    m.set(r.appid, s)
  }
  return [...m.entries()]
    .map(([appid, s]) => ({ appid, name: byId.get(appid)?.name ?? `App ${appid}`, icon: byId.get(appid)?.img_icon_url ?? null, min: s.min, days: s.days.size }))
    .sort((a, b) => b.min - a.min)
    .slice(0, max)
}

/** Juegos distintos con minutos jugados en las filas dadas (sin el tope de la lista de `topGames`). */
export function playedCount(rows: readonly Playtime[]): number {
  const ids = new Set<number>()
  for (const r of rows) if (r.minutes > 0) ids.add(r.appid)
  return ids.size
}

export interface Library {
  games: number
  played: number
  /** Sin abrir nunca (la «pila de pendientes»). */
  unplayed: number
  totalMin: number
  last2wMin: number
  top: SteamGame[]
}

export function library(games: readonly SteamGame[]): Library {
  const played = games.filter((g) => g.playtime_forever > 0)
  return {
    games: games.length,
    played: played.length,
    unplayed: games.length - played.length,
    totalMin: games.reduce((a, g) => a + g.playtime_forever, 0),
    last2wMin: games.reduce((a, g) => a + g.playtime_2weeks, 0),
    // Todos: más jugados primero; los nunca abiertos al final, por nombre.
    top: [...games].sort((a, b) => b.playtime_forever - a.playtime_forever || a.name.localeCompare(b.name)),
  }
}

/** Minutos de madrugada (00:00–05:59). */
export const lateMinutes = (rows: readonly Playtime[]) =>
  rows.reduce((a, r) => {
    const t = midT(r)
    return a + (Number.isFinite(t) && new Date(t).getHours() < 6 ? r.minutes : 0)
  }, 0)

export function fmtHours(min: number): string {
  const m = Math.round(min)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  return h >= 100 ? `${h} h` : `${h} h ${String(m % 60).padStart(2, '0')} min`
}

/** «hace 5 min», «hace 3 h», «hace 2 días»… respecto a `now` (ms). */
export function agoText(iso: string | null, now: number): string {
  const t = parseTs(iso)
  if (!Number.isFinite(t)) return 'nunca'
  const m = Math.round((now - t) / 60_000)
  if (m < 1) return 'ahora'
  if (m < 60) return `hace ${m} min`
  const h = Math.round(m / 60)
  return h < 48 ? `hace ${h} h` : `hace ${Math.round(h / 24)} días`
}
