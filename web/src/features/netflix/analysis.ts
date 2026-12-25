// Análisis de lo que ves en Netflix. Lógica pura (hora local del dispositivo).
//
// Tiempo visto: Duration de la exportación completa (máx. 6 h por visionado). El CSV simple no trae
// hora ni duración: cuenta como visionado, pero no suma tiempo ni entra en horas o noches.
// Maratón: 3 o más episodios de la misma serie en un día (definición habitual en los estudios de
// binge-watching, p. ej. Flayelle 2020). Ver pantallas antes de dormir se asocia a acostarse más
// tarde y dormir menos (Exelmans y Van den Bulck 2017, binge-watching y calidad de sueño): aquí solo
// se mide la asociación en tus datos, con la misma ventana que YouTube y Spotify (acostarte − 30 min … 06:00).
import { clearDiff, type ClearDiff } from '../sleep/nightGroups.ts'
import { asleepMin, efficiencyOf } from '../sleep/regularity.ts'
import { circularDiff, circularMeanMinutes, minutesOfDay, parseHHMM } from '../sleep/compute.ts'
import type { SleepLog } from '../sleep/types'
import { cleanTitle } from './history.ts'
import type { NetflixView } from './types'

const MIN = 60_000
const MAX_VIEW_MS = 6 * 60 * MIN
export const LATE_MIN_MS = 20 * MIN
export const MIN_GROUP = 3
export const BINGE_EPISODES = 3

const pad = (n: number) => String(n).padStart(2, '0')
export function localDay(t: number): string {
  const d = new Date(t)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
function dayStart(day: string, n = 0): number {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d + n).getTime()
}

export function viewMs(v: NetflixView): number {
  if (!v.timed || v.duration_s === null) return 0
  return Math.max(0, Math.min(MAX_VIEW_MS, v.duration_s * 1000))
}
export const startT = (v: NetflixView) => Date.parse(v.started_at)

/** Duración típica cuando el CSV no la trae: episodio ~45 min, película ~110 min. */
export const EST_EPISODE_MIN = 45
export const EST_MOVIE_MIN = 110
export function estMs(v: NetflixView): number {
  if (v.timed && v.duration_s !== null) return viewMs(v)
  return (v.show ? EST_EPISODE_MIN : EST_MOVIE_MIN) * MIN
}

export function inRange(views: readonly NetflixView[], fromDate: string, toDate: string): NetflixView[] {
  const from = dayStart(fromDate)
  const to = dayStart(toDate, 1)
  return views.filter((v) => {
    const t = startT(v)
    return t >= from && t < to
  })
}

/** Clave de un título para compararlo entre exportaciones (Netflix mezcla espacios duros y mayúsculas). */
const titleKey = (title: string) => cleanTitle(title).toLowerCase()

/** Inicio (incluido) y fin (excluido), en ISO, del día local de un instante. */
export function localDayBounds(iso: string): { from: string; to: string } {
  const day = localDay(Date.parse(iso))
  return { from: new Date(dayStart(day)).toISOString(), to: new Date(dayStart(day, 1)).toISOString() }
}

/**
 * Lo que queda por guardar de un lote cuando ya hay una exportación completa: las filas sin hora (CSV simple)
 * de los días que esa exportación cubre (del primer al último visionado con hora) ya están guardadas con su
 * hora y su duración; volver a meterlas a mediodía duplicaría cada visionado.
 * Se compara por día local: con ±24 h se perdería también el visionado del día siguiente.
 * El último día solo está cubierto hasta la hora de su último visionado: ahí se descartan solo las filas cuyo
 * título ya está guardado con hora ese día (`lastDayTitles`); lo que viste después, y la exportación no trae,
 * se guarda.
 */
export function notCovered(
  views: readonly NetflixView[],
  firstTimed: string | null,
  lastTimed: string | null,
  lastDayTitles: readonly string[],
): NetflixView[] {
  const lo = firstTimed ? Date.parse(firstTimed) : NaN
  const hi = lastTimed ? Date.parse(lastTimed) : NaN
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [...views]
  const from = localDay(lo)
  const to = localDay(hi)
  const saved = new Set(lastDayTitles.map(titleKey))
  return views.filter((v) => {
    if (v.timed) return true
    const d = localDay(startT(v))
    if (d < from || d > to) return true
    return d === to && !saved.has(titleKey(v.title))
  })
}

/**
 * Tramo de filas sin hora (CSV simple) que sustituye una exportación completa: del inicio del día local de su
 * primer visionado con hora al inicio del día siguiente al último (`to` queda fuera). Por día local, como
 * notCovered: con ±24 h se borraría también el visionado del CSV simple del día anterior o del siguiente.
 * null si el lote no trae ninguna fila con hora.
 */
export function timedSpan(views: readonly NetflixView[]): { from: string; to: string } | null {
  let lo = Infinity
  let hi = -Infinity
  for (const v of views) {
    if (!v.timed) continue
    const t = startT(v)
    if (!Number.isFinite(t)) continue
    if (t < lo) lo = t
    if (t > hi) hi = t
  }
  if (lo > hi) return null
  return { from: new Date(dayStart(localDay(lo))).toISOString(), to: new Date(dayStart(localDay(hi), 1)).toISOString() }
}

/**
 * Filas sin hora del último día de la exportación que esta no trae: el CSV simple puede llevar algo que viste después
 * de pedirla. Se conservan, igual que hace notCovered cuando se importan en el otro orden.
 */
export function replacedOnLastDay<T extends { title: string }>(untimed: readonly T[], views: readonly NetflixView[], lastDay: string): T[] {
  const timed = new Set(views.filter((v) => v.timed && localDay(startT(v)) === lastDay).map((v) => titleKey(v.title)))
  return untimed.filter((r) => timed.has(titleKey(r.title)))
}

export function byProfile(views: readonly NetflixView[], profile: string | null): NetflixView[] {
  return profile ? views.filter((v) => v.profile === profile) : [...views]
}

export function profilesOf(views: readonly NetflixView[]): string[] {
  return [...new Set(views.map((v) => v.profile).filter((p): p is string => Boolean(p)))].sort()
}

export interface Summary {
  ms: number
  views: number
  shows: number
  movies: number
  /** Episodios distintos: retomar uno a medias no cuenta como otro. */
  episodes: number
  activeDays: number
  avgPerActiveDayMin: number
  /** Tiempo con duraciones estimadas donde falten. */
  estMs: number
  /** Hay visionados con duración (exportación completa). */
  timed: boolean
}

export function summary(views: readonly NetflixView[]): Summary {
  let ms = 0
  let est = 0
  const episodes = new Set<string>()
  let timed = false
  const shows = new Set<string>()
  const movies = new Set<string>()
  const days = new Set<string>()
  for (const v of views) {
    ms += viewMs(v)
    est += estMs(v)
    if (v.timed) timed = true
    if (v.show) {
      shows.add(v.show.toLowerCase())
      episodes.add(v.title.toLowerCase())
    } else movies.add(v.title.toLowerCase())
    days.add(localDay(startT(v)))
  }
  return {
    ms,
    views: views.length,
    shows: shows.size,
    movies: movies.size,
    episodes: episodes.size,
    activeDays: days.size,
    avgPerActiveDayMin: days.size ? Math.round(ms / MIN / days.size) : 0,
    estMs: est,
    timed,
  }
}

/** Minutos (o visionados si no hay duración) por día local de los últimos `days` días. */
export function dailyMinutes(views: readonly NetflixView[], today: string, days: number): { date: string; min: number; views: number }[] {
  const out = Array.from({ length: days }, (_, i) => ({ date: localDay(dayStart(today, i - days + 1)), min: 0, views: 0 }))
  const idx = new Map(out.map((d, i) => [d.date, i]))
  for (const v of views) {
    const i = idx.get(localDay(startT(v)))
    if (i === undefined) continue
    out[i].min += viewMs(v) / MIN
    out[i].views++
  }
  for (const d of out) d.min = Math.round(d.min)
  return out
}

/** Minutos por hora local de inicio (0–23); solo visionados con hora. */
export function hourly(views: readonly NetflixView[]): number[] {
  const h = Array<number>(24).fill(0)
  for (const v of views) if (v.timed) h[new Date(startT(v)).getHours()] += viewMs(v) / MIN
  return h.map((x) => Math.round(x))
}

export interface RankedTitle {
  name: string
  isShow: boolean
  ms: number
  views: number
  /** Títulos distintos: episodios de la serie (1 en películas). */
  episodes: number
  last: string
}

/** Series (agrupando episodios) y películas, por tiempo; sin duración, por visionados. */
export function topTitles(views: readonly NetflixView[], n = 10, kind: 'all' | 'show' | 'movie' = 'all'): RankedTitle[] {
  const m = new Map<string, RankedTitle>()
  const eps = new Map<string, Set<string>>()
  for (const v of views) {
    const isShow = Boolean(v.show)
    if ((kind === 'show' && !isShow) || (kind === 'movie' && isShow)) continue
    const name = v.show ?? v.title
    const k = `${isShow ? 's' : 'm'}|${name.toLowerCase()}`
    const r = m.get(k) ?? { name, isShow, ms: 0, views: 0, episodes: 0, last: v.started_at }
    r.ms += viewMs(v)
    r.views++
    if (v.started_at > r.last) r.last = v.started_at
    const set = eps.get(k) ?? new Set<string>()
    set.add(v.title.toLowerCase())
    eps.set(k, set)
    r.episodes = set.size
    m.set(k, r)
  }
  return [...m.values()].sort((a, b) => b.ms - a.ms || b.views - a.views).slice(0, n)
}

export interface Binge {
  date: string
  show: string
  episodes: number
  ms: number
}

/**
 * Un visionado por título y día, con el tiempo sumado: Netflix apunta una fila cada vez que retomas
 * el mismo episodio y, sin esto, pausar dos veces parecía un maratón.
 */
export function oncePerDay(views: readonly NetflixView[]): NetflixView[] {
  const m = new Map<string, NetflixView>()
  for (const v of views) {
    const k = `${localDay(startT(v))}|${v.title.toLowerCase()}`
    const prev = m.get(k)
    m.set(k, prev ? { ...prev, duration_s: prev.duration_s === null && v.duration_s === null ? null : (prev.duration_s ?? 0) + (v.duration_s ?? 0) } : v)
  }
  return [...m.values()]
}

/** Días con ≥ 3 episodios distintos de la misma serie, del más reciente al más antiguo. */
export function binges(views: readonly NetflixView[]): Binge[] {
  const m = new Map<string, Binge>()
  for (const v of oncePerDay(views)) {
    if (!v.show) continue
    const date = localDay(startT(v))
    const k = `${date}|${v.show.toLowerCase()}`
    const b = m.get(k) ?? { date, show: v.show, episodes: 0, ms: 0 }
    b.episodes++
    b.ms += viewMs(v)
    m.set(k, b)
  }
  return [...m.values()].filter((b) => b.episodes >= BINGE_EPISODES).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.episodes - a.episodes))
}

// ---------- Noche y sueño ----------

export interface NightLink extends ClearDiff {
  nights: number
  withN: number
  withoutN: number
  bedWithMin: number | null
  bedWithoutMin: number | null
  /** Positivo = te acuestas más tarde las noches con Netflix. */
  diffMin: number | null
  sleepWithMin: number | null
  sleepWithoutMin: number | null
}

/** ms vistos en la franja nocturna de la noche que acaba en `date` (target_bed − 30 min … 06:00). */
export function lateMsFor(views: readonly NetflixView[], date: string, targetBed: string): number {
  let bed = parseHHMM(targetBed)
  if (bed < 720) bed += 1440
  const from = dayStart(date, -1) + (bed - 30) * MIN
  const to = dayStart(date) + 6 * 60 * MIN
  return views.reduce((s, v) => {
    if (!v.timed) return s
    const t = startT(v)
    return t >= from && t < to ? s + viewMs(v) : s
  }, 0)
}

/** Noches con ≥ 20 min de Netflix tarde frente a las demás (solo dentro del rango con hora). */
export function nightLink(views: readonly NetflixView[], logs: readonly SleepLog[], targetBed: string): NightLink | null {
  const timed = views.filter((v) => v.timed)
  if (!timed.length) return null
  // Bucle y no Math.min(...ts): con historiales de decenas de miles de filas el spread desborda la pila.
  let lo = Infinity
  let hi = -Infinity
  for (const v of timed) {
    const t = startT(v)
    if (t < lo) lo = t
    if (t > hi) hi = t
  }
  const first = localDay(lo)
  const last = localDay(hi)
  const withB: number[] = []
  const withoutB: number[] = []
  const withA: number[] = []
  const withoutA: number[] = []
  const eff = efficiencyOf(logs)
  for (const l of logs) {
    if (l.date <= first || l.date > last || !l.bed_at) continue
    const late = lateMsFor(timed, l.date, targetBed) >= LATE_MIN_MS
    ;(late ? withB : withoutB).push(minutesOfDay(l.bed_at))
    const a = asleepMin(l, eff)
    if (a !== null) (late ? withA : withoutA).push(a)
  }
  if (withB.length < MIN_GROUP || withoutB.length < MIN_GROUP) return null
  const mb = circularMeanMinutes(withB)
  const mo = circularMeanMinutes(withoutB)
  const mean = (xs: number[]) => (xs.length >= MIN_GROUP ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null)
  return {
    nights: withB.length + withoutB.length,
    withN: withB.length,
    withoutN: withoutB.length,
    bedWithMin: mb !== null ? Math.round(mb) : null,
    bedWithoutMin: mo !== null ? Math.round(mo) : null,
    diffMin: mb !== null && mo !== null ? Math.round(circularDiff(mb, mo)) : null,
    sleepWithMin: mean(withA),
    sleepWithoutMin: mean(withoutA),
    ...clearDiff({ a: withB, b: withoutB }, { a: withA, b: withoutA }),
  }
}

/**
 * Sin hora (CSV simple): noches tras un día con Netflix frente a noches tras un día sin él.
 * El registro de sueño de `date` es la noche que empieza el día anterior.
 */
export function dayLink(views: readonly NetflixView[], logs: readonly SleepLog[]): NightLink | null {
  if (!views.length) return null
  const days = new Set(views.map((v) => localDay(startT(v))))
  const sorted = [...days].sort()
  const first = sorted[0]
  const last = sorted[sorted.length - 1]
  const withB: number[] = []
  const withoutB: number[] = []
  const withA: number[] = []
  const withoutA: number[] = []
  const eff = efficiencyOf(logs)
  for (const l of logs) {
    const prev = localDay(dayStart(l.date, -1))
    if (prev < first || prev > last || !l.bed_at) continue
    const w = days.has(prev)
    ;(w ? withB : withoutB).push(minutesOfDay(l.bed_at))
    const a = asleepMin(l, eff)
    if (a !== null) (w ? withA : withoutA).push(a)
  }
  if (withB.length < MIN_GROUP || withoutB.length < MIN_GROUP) return null
  const mb = circularMeanMinutes(withB)
  const mo = circularMeanMinutes(withoutB)
  const mean = (xs: number[]) => (xs.length >= MIN_GROUP ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null)
  return {
    nights: withB.length + withoutB.length,
    withN: withB.length,
    withoutN: withoutB.length,
    bedWithMin: mb !== null ? Math.round(mb) : null,
    bedWithoutMin: mo !== null ? Math.round(mo) : null,
    diffMin: mb !== null && mo !== null ? Math.round(circularDiff(mb, mo)) : null,
    sleepWithMin: mean(withA),
    sleepWithoutMin: mean(withoutA),
    ...clearDiff({ a: withB, b: withoutB }, { a: withA, b: withoutA }),
  }
}

/** Entero en es-ES con punto de millar también en 4 cifras («2.500», no «2500»). */
export const fmtInt = (n: number) => n.toLocaleString('es-ES', { useGrouping: 'always' })

/** Mensaje tras importar: lo guardado y, sobre una exportación completa, lo que no se repite. */
export function importSummary(n: { views: number; events: number; covered: number }, profile: string | null, simple: boolean): string {
  const saved = `${fmtInt(n.views)} visionados${profile ? ` de ${profile}` : ''}`
  const extra = n.events ? ` y ${fmtInt(n.events)} datos más (búsquedas, avances, pausas, aperturas…)` : ''
  const covered = n.covered ? ` Otros ${fmtInt(n.covered)} ya estaban en tu exportación completa y no se repiten.` : ''
  const hint = simple ? ' Ese CSV no trae hora ni duración: para tiempo y sueño usa la exportación completa.' : ''
  return `${saved}${extra}.${covered}${hint}`
}

export function fmtMinutes(min: number): string {
  const m = Math.round(min)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const r = m % 60
  return r ? `${h} h ${r} min` : `${h} h`
}
