// Datos: tu tiempo de pantalla y música juntos (YouTube, Netflix, Spotify). Lógica pura.
import { fmtD } from '../../lib/fmt'

export type Src = 'youtube' | 'netflix' | 'spotify'
export const SOURCES: readonly Src[] = ['youtube', 'netflix', 'spotify']

export const SRC_LABEL: Record<Src, string> = { youtube: 'YouTube', netflix: 'Netflix', spotify: 'Spotify' }
/** Colores fijos por fuente (mismo orden en todas las gráficas). */
export const SRC_COLOR: Record<Src, string> = {
  youtube: 'var(--color-accent)',
  netflix: 'var(--color-danger)',
  spotify: 'var(--color-success)',
}
/** Pantalla = lo que miras; Spotify es escucha (a menudo de fondo) y se cuenta aparte. */
export const SCREEN: readonly Src[] = ['youtube', 'netflix']

/** Un rato de consumo: inicio (ms epoch) y duración (ms). */
export interface Slice {
  t: number
  ms: number
}

export type BySrc<T> = Record<Src, T>

const MIN = 60_000
const pad = (n: number) => String(n).padStart(2, '0')
export function localDay(t: number): string {
  const d = new Date(t)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
function dayStart(day: string, n = 0): number {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d + n).getTime()
}

export interface DayRow {
  date: string
  /** Minutos por fuente. */
  min: BySrc<number>
}

/** Minutos por día y fuente de los `days` días que acaban hoy (`offset` días antes para el periodo anterior). */
export function daily(data: BySrc<readonly Slice[]>, today: string, days: number, offset = 0): DayRow[] {
  const rows: DayRow[] = Array.from({ length: days }, (_, i) => ({
    date: localDay(dayStart(today, i - days + 1 - offset)),
    min: { youtube: 0, netflix: 0, spotify: 0 },
  }))
  const idx = new Map(rows.map((r, i) => [r.date, i]))
  for (const s of SOURCES) {
    for (const x of data[s]) {
      const i = idx.get(localDay(x.t))
      if (i !== undefined) rows[i].min[s] += x.ms / MIN
    }
  }
  return rows
}

/**
 * Días que se da por cubierta una exportación manual (Takeout, CSV de Netflix) después de su último día con
 * datos. No se guarda la fecha de importación, así que se usa la regla del servidor (GAP_DAYS en
 * web/api/_lib/insights/summary.ts, igual que EXPORT_GAP_DAYS en ../week/compute.ts): 7 días o más sin nada
 * es que falta importar; menos, que no viste nada. Mantener los tres valores iguales.
 */
export const SCREEN_GAP_DAYS = 7

/**
 * Hasta qué día hay datos de pantalla. YouTube y Netflix llegan por volcados manuales (Takeout, CSV). Con el
 * último día con algo (de cualquiera de las dos) a menos de `SCREEN_GAP_DAYS` días de hoy, los días sin nada
 * son ceros reales y el periodo llega hasta hoy; con 7 o más, lo posterior a ese día falta (no es «cero
 * minutos») y el periodo se corta ahí. null sin ningún dato de pantalla.
 */
export function screenUntil(data: BySrc<readonly Slice[]>, today: string): string | null {
  // Bucle y no Math.max(...): con historiales largos el spread desborda la pila.
  let hi = -Infinity
  for (const s of SCREEN) for (const x of data[s]) if (x.t > hi) hi = x.t
  if (!Number.isFinite(hi)) return null
  const last = localDay(hi)
  return last > localDay(dayStart(today, -SCREEN_GAP_DAYS)) ? today : last
}

/** Aviso cuando lo de pantalla no llega hasta hoy: de cuándo es lo último y por qué se corta ahí. */
export function staleNote(sources: readonly Src[], until: string): string {
  const names = sources.map((s) => SRC_LABEL[s]).join(' y ')
  return `Lo último de ${names} es del ${fmtD(until)}. Tras ${SCREEN_GAP_DAYS} días sin nada se da por pendiente de importar: las cifras de pantalla llegan hasta ese día (lo posterior falta, no es cero).`
}

/** Días con datos de pantalla: los de después de `until` faltan y no entran en medias, rachas ni comparativas. */
export function coveredRows(rows: readonly DayRow[], until: string | null): DayRow[] {
  return until === null ? [] : rows.filter((r) => r.date <= until)
}

/** Media diaria de minutos de pantalla; null sin días con datos (un hueco, no 0). */
export function screenAvg(rows: readonly DayRow[]): number | null {
  return rows.length ? screenMin(totals(rows)) / rows.length : null
}

export function totals(rows: readonly DayRow[]): BySrc<number> {
  const t = { youtube: 0, netflix: 0, spotify: 0 }
  for (const r of rows) for (const s of SOURCES) t[s] += r.min[s]
  return t
}

export const screenMin = (m: BySrc<number>) => m.youtube + m.netflix

/** Cambio relativo (−1…∞); null si no hay base con la que comparar o falta el dato actual. */
export function delta(cur: number | null, prev: number): number | null {
  return cur !== null && prev > 0 ? (cur - prev) / prev : null
}

/** Minutos por hora local (0–23) y fuente, dentro de [from, to). */
export function hourly(data: BySrc<readonly Slice[]>, from: number, to: number): BySrc<number[]> {
  const out = { youtube: Array<number>(24).fill(0), netflix: Array<number>(24).fill(0), spotify: Array<number>(24).fill(0) }
  for (const s of SOURCES) for (const x of data[s]) if (x.t >= from && x.t < to) out[s][new Date(x.t).getHours()] += x.ms / MIN
  return out
}

/** Media de minutos de pantalla por día de la semana (lunes = 0). */
export function weekdayAvg(rows: readonly DayRow[]): number[] {
  const sum = Array<number>(7).fill(0)
  const n = Array<number>(7).fill(0)
  for (const r of rows) {
    const [y, m, d] = r.date.split('-').map(Number)
    const wd = (new Date(y, m - 1, d).getDay() + 6) % 7
    sum[wd] += screenMin(r.min)
    n[wd]++
  }
  return sum.map((s, i) => (n[i] ? s / n[i] : 0))
}

/** Días seguidos (acabando hoy o ayer) con menos de `limit` minutos de pantalla. */
export function underStreak(rows: readonly DayRow[], limit: number): number {
  let n = 0
  // Hoy aún no ha terminado: si hoy ya pasa del límite la racha se cuenta hasta ayer.
  let i = rows.length - 1
  if (i >= 0 && screenMin(rows[i].min) >= limit) i--
  for (; i >= 0; i--) {
    if (screenMin(rows[i].min) < limit) n++
    else break
  }
  return n
}

/** Minutos entre 00:00 y 05:59 por fuente (pantalla de madrugada). */
export function lateNight(hours: BySrc<number[]>): BySrc<number> {
  const sum = (h: number[]) => h.slice(0, 6).reduce((a, b) => a + b, 0)
  return { youtube: sum(hours.youtube), netflix: sum(hours.netflix), spotify: sum(hours.spotify) }
}

export function fmtMin(min: number): string {
  const m = Math.round(min)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const r = m % 60
  return r ? `${h} h ${r} min` : `${h} h`
}

/** "+12 % vs periodo anterior"; sin signo si redondea a 0 y undefined si no hay base. */
export function deltaLabel(d: number | null): string | undefined {
  if (d === null) return undefined
  const p = Math.round(d * 100) || 0 // evita «-0 %»
  return `${p > 0 ? '+' : ''}${p.toLocaleString('es-ES')} % vs periodo anterior`
}

/** Índice del valor máximo; −1 si todo es 0 (no hay "pico" que señalar). */
export function peakIndex(values: readonly number[]): number {
  let best = -1
  let max = 0
  for (let i = 0; i < values.length; i++) {
    if (values[i] > max) {
      max = values[i]
      best = i
    }
  }
  return best
}

/** "2026-11-19" → "jue 19 nov" (hora local). */
export function shortDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d)
    .toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })
    .replace(/\./g, '')
    .replace(/,/g, '')
}
