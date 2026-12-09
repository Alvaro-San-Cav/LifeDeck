// Datos para los gráficos de Netflix. Solo usan el día de cada visionado, así que sirven también con el
// CSV simple (sin hora ni duración).
import { localDay } from './analysis'
import type { NetflixView } from './types'

const pad = (n: number) => String(n).padStart(2, '0')
function shift(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const t = new Date(y, m - 1, d + n)
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`
}
/** 0 = lunes … 6 = domingo. */
export function weekdayMon(day: string): number {
  const [y, m, d] = day.split('-').map(Number)
  return (new Date(y, m - 1, d).getDay() + 6) % 7
}
const dayOf = (v: NetflixView) => localDay(Date.parse(v.started_at))

export interface DayCell {
  date: string
  n: number
  /** Títulos de ese día (serie o película) con su nº de visionados, de más a menos. */
  titles: { name: string; n: number }[]
  inRange: boolean
}

/**
 * Calendario por semanas (columnas, lunes arriba) desde el lunes de `from` hasta el domingo de `to`.
 * Los días fuera de [from, to] salen con inRange = false.
 */
export function calendar(views: readonly NetflixView[], from: string, to: string): DayCell[][] {
  const per = new Map<string, Map<string, number>>()
  for (const v of views) {
    const d = dayOf(v)
    if (d < from || d > to) continue
    const m = per.get(d) ?? new Map<string, number>()
    const name = v.show ?? v.title
    m.set(name, (m.get(name) ?? 0) + 1)
    per.set(d, m)
  }
  const start = shift(from, -weekdayMon(from))
  const end = shift(to, 6 - weekdayMon(to))
  const weeks: DayCell[][] = []
  for (let d = start; d <= end; d = shift(d, 7)) {
    const week: DayCell[] = []
    for (let i = 0; i < 7; i++) {
      const date = shift(d, i)
      const m = per.get(date)
      const titles = m ? [...m.entries()].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n) : []
      week.push({ date, n: titles.reduce((a, t) => a + t.n, 0), titles, inRange: date >= from && date <= to })
    }
    weeks.push(week)
  }
  return weeks
}

/** Visionados por día de la semana (lunes primero) y nº de semanas del rango, para sacar medias. */
export function weekdays(views: readonly NetflixView[], from: string, to: string): { counts: number[]; days: number[] } {
  const counts = Array<number>(7).fill(0)
  const days = Array<number>(7).fill(0)
  for (let d = from; d <= to; d = shift(d, 1)) days[weekdayMon(d)]++
  for (const v of views) {
    const d = dayOf(v)
    if (d >= from && d <= to) counts[weekdayMon(d)]++
  }
  return { counts, days }
}

export interface Bucket {
  key: string
  /** Primer día del tramo. */
  start: string
  episodes: number
  movies: number
}

/** Episodios y películas por semana (lunes) o por mes, cubriendo todo [from, to] aunque haya huecos. */
export function buckets(views: readonly NetflixView[], from: string, to: string, unit: 'week' | 'month'): Bucket[] {
  const keyOf = (d: string) => (unit === 'month' ? d.slice(0, 7) : shift(d, -weekdayMon(d)))
  const out: Bucket[] = []
  const idx = new Map<string, number>()
  let d = unit === 'month' ? `${from.slice(0, 7)}-01` : keyOf(from)
  while (d <= to) {
    const key = keyOf(d)
    idx.set(key, out.length)
    out.push({ key, start: d < from ? from : d, episodes: 0, movies: 0 })
    if (unit === 'month') {
      const [y, m] = d.split('-').map(Number)
      d = `${m === 12 ? y + 1 : y}-${pad(m === 12 ? 1 : m + 1)}-01`
    } else d = shift(d, 7)
  }
  for (const v of views) {
    const day = dayOf(v)
    if (day < from || day > to) continue
    const i = idx.get(keyOf(day))
    if (i === undefined) continue
    if (v.show) out[i].episodes++
    else out[i].movies++
  }
  return out
}

export interface ShowLine {
  show: string
  episodes: number
  first: string
  last: string
  days: { date: string; n: number }[]
}

/** Las `n` series con más episodios en el rango, con los días en que las viste. */
export function showLines(views: readonly NetflixView[], from: string, to: string, n = 6): ShowLine[] {
  const m = new Map<string, { show: string; days: Map<string, number> }>()
  for (const v of views) {
    if (!v.show) continue
    const d = dayOf(v)
    if (d < from || d > to) continue
    const k = v.show.toLowerCase()
    const e = m.get(k) ?? { show: v.show, days: new Map<string, number>() }
    e.days.set(d, (e.days.get(d) ?? 0) + 1)
    m.set(k, e)
  }
  return [...m.values()]
    .map(({ show, days }) => {
      const list = [...days.entries()].map(([date, c]) => ({ date, n: c })).sort((a, b) => (a.date < b.date ? -1 : 1))
      return { show, episodes: list.reduce((a, x) => a + x.n, 0), first: list[0].date, last: list[list.length - 1].date, days: list }
    })
    .sort((a, b) => b.episodes - a.episodes)
    .slice(0, n)
}

/** Días entre dos fechas 'YYYY-MM-DD' (b − a). */
export function daysBetween(a: string, b: string): number {
  const [y1, m1, d1] = a.split('-').map(Number)
  const [y2, m2, d2] = b.split('-').map(Number)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000)
}

/** Paso de color (0–4) del calendario para el nº de visionados del día. */
export function heatStep(n: number): number {
  return n <= 0 ? 0 : n === 1 ? 1 : n === 2 ? 2 : n <= 4 ? 3 : 4
}

/** Índices de las etiquetas del eje X (primero, centro y último), sin repetir. */
export function tickIndexes(n: number): number[] {
  if (n <= 0) return []
  return [...new Set([0, Math.floor((n - 1) / 2), n - 1])]
}

const WD_ONE = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
const WD_MANY = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados', 'domingos']
/** «1 sábado», «4 sábados», «3 lunes» (0 = lunes … 6 = domingo). */
export function weekdayCount(n: number, wd: number): string {
  return `${n} ${n === 1 ? WD_ONE[wd] : WD_MANY[wd]}`
}
