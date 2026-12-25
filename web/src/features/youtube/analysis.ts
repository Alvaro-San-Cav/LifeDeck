// Análisis del consumo de YouTube. Lógica pura (hora local del dispositivo).
//
// Tiempo visto: Takeout solo guarda cuándo EMPIEZA cada vídeo. Se estima como
//   min(duración del vídeo, tiempo hasta el siguiente vídeo, 3 h)
// y, sin duración conocida, min(tiempo hasta el siguiente, 8 min). Es una cota razonable, no una medida.
// Shorts: la API no los marca; se aproxima con duración ≤ 3 min (límite actual de los Shorts).
import { clearDiff, type ClearDiff } from '../sleep/nightGroups'
import { asleepMin, efficiencyOf } from '../sleep/regularity'
import { circularDiff, circularMeanMinutes, minutesOfDay, parseHHMM } from '../sleep/compute'
import type { SleepLog } from '../sleep/types'
import type { Watch } from './takeout'

export interface VideoInfo {
  duration_s: number | null
  category_id: number | null
}

export const MAX_SINGLE_S = 3 * 3600
export const UNKNOWN_DEFAULT_S = 8 * 60
export const SHORT_MAX_S = 180
/** Hueco que corta una sesión (entre el fin estimado de un vídeo y el inicio del siguiente). */
export const SESSION_GAP_S = 30 * 60

/** Nombres de categorías de YouTube (ids estables de la API). */
export const CATEGORY_NAMES: Record<number, string> = {
  1: 'Cine y animación',
  2: 'Motor',
  10: 'Música',
  15: 'Animales',
  17: 'Deportes',
  19: 'Viajes',
  20: 'Videojuegos',
  22: 'Gente y blogs',
  23: 'Humor',
  24: 'Entretenimiento',
  25: 'Noticias y política',
  26: 'Estilo y consejos',
  27: 'Educación',
  28: 'Ciencia y tecnología',
  29: 'ONG y activismo',
  30: 'Películas',
  43: 'Series',
  44: 'Tráilers',
}

/**
 * Ids pedidos a la API que no volvieron (vídeos borrados o privados). Se guardan sin duración para no
 * volver a pedirlos en cada visita ni ofrecer «Completar» para siempre.
 */
export function unavailableIds(requested: readonly string[], returned: readonly { id: string }[]): string[] {
  const got = new Set(returned.map((v) => v.id))
  return requested.filter((id) => !got.has(id))
}

/** Clave corta y estable de una lista de ids (para la caché de React Query). */
export function idsKey(ids: readonly string[]): string {
  let h = 5381
  for (const id of ids) {
    for (let i = 0; i < id.length; i++) h = ((h << 5) + h + id.charCodeAt(i)) | 0
    h = ((h << 5) + h + 44) | 0
  }
  return `${ids.length}:${(h >>> 0).toString(36)}`
}

export interface Est extends Watch {
  t: number
  /** Segundos estimados vistos. */
  s: number
  duration: number | null
  category: number | null
}

/** Estimación por reproducción (vídeos, sin YouTube Music). Entrada en cualquier orden. */
export function estimate(watches: readonly Watch[], info: ReadonlyMap<string, VideoInfo>): Est[] {
  const vids = watches
    .filter((w) => !w.music)
    .map((w) => ({ ...w, t: Date.parse(w.watched_at) }))
    .sort((a, b) => a.t - b.t)
  return vids.map((w, i) => {
    const gap = i + 1 < vids.length ? (vids[i + 1].t - w.t) / 1000 : Infinity
    const d = info.get(w.video_id)
    const duration = d?.duration_s && d.duration_s > 0 ? d.duration_s : null
    const s = duration !== null ? Math.min(duration, gap, MAX_SINGLE_S) : Math.min(gap, UNKNOWN_DEFAULT_S)
    return { ...w, s: Math.max(0, Math.round(s)), duration, category: d?.category_id ?? null }
  })
}

const pad = (n: number) => String(n).padStart(2, '0')
/** 'YYYY-MM-DD' local de un instante. */
export function localDay(t: number): string {
  const d = new Date(t)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
function startOfLocalDay(day: string): number {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}
/** Inicio local del día `n` días después de `day` (estable ante cambios de hora). */
function dayStart(day: string, n: number): number {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d + n).getTime()
}

export interface Ranked {
  key: string
  label: string
  seconds: number
  count: number
}

export interface Analysis {
  days: number
  count: number
  seconds: number
  dailyAvg: number
  /** Mismo análisis del periodo anterior de igual longitud (null si no hay datos). */
  prev: { count: number; seconds: number; dailyAvg: number } | null
  perDay: { date: string; seconds: number; count: number }[]
  /** [lunes..domingo][0..23] segundos. */
  heat: number[][]
  peakHour: number | null
  channels: Ranked[]
  categories: Ranked[]
  shorts: { count: number; seconds: number }
  long: { count: number; seconds: number }
  /** Fracción de reproducciones con duración conocida (fiabilidad de la estimación). */
  coverage: number
  /** 00:00–05:59. */
  lateNight: { count: number; seconds: number; nights: number }
  sessions: { count: number; avg: number; longest: number; longestStart: string | null }
}

function rank(map: Map<string, Ranked>, n: number): Ranked[] {
  return [...map.values()].sort((a, b) => b.seconds - a.seconds || b.count - a.count).slice(0, n)
}

function bump(map: Map<string, Ranked>, key: string, label: string, s: number) {
  const r = map.get(key) ?? { key, label, seconds: 0, count: 0 }
  r.seconds += s
  r.count++
  map.set(key, r)
}

/**
 * @param est   salida de estimate() (todas las fechas)
 * @param today 'YYYY-MM-DD' local; la ventana son los `days` días que acaban hoy
 */
export function analyze(est: readonly Est[], today: string, days: number): Analysis {
  const end = dayStart(today, 1)
  const start = dayStart(today, -(days - 1))
  const prevStart = dayStart(today, -(2 * days - 1))
  const win = est.filter((e) => e.t >= start && e.t < end)
  const prevWin = est.filter((e) => e.t >= prevStart && e.t < start)

  const perDayMap = new Map<string, { seconds: number; count: number }>()
  for (let i = days - 1; i >= 0; i--) perDayMap.set(localDay(dayStart(today, -i)), { seconds: 0, count: 0 })
  const heat = Array.from({ length: 7 }, () => new Array<number>(24).fill(0))
  const channels = new Map<string, Ranked>()
  const categories = new Map<string, Ranked>()
  const shorts = { count: 0, seconds: 0 }
  const long = { count: 0, seconds: 0 }
  const late = { count: 0, seconds: 0, nights: new Set<string>() }
  let known = 0
  let seconds = 0

  for (const e of win) {
    seconds += e.s
    const day = perDayMap.get(localDay(e.t))
    if (day) {
      day.seconds += e.s
      day.count++
    }
    const d = new Date(e.t)
    heat[(d.getDay() + 6) % 7][d.getHours()] += e.s
    if (e.channel) bump(channels, e.channel, e.channel, e.s)
    if (e.category !== null) bump(categories, String(e.category), CATEGORY_NAMES[e.category] ?? `Categoría ${e.category}`, e.s)
    if (e.duration !== null) {
      known++
      const b = e.duration <= SHORT_MAX_S ? shorts : long
      b.count++
      b.seconds += e.s
    }
    if (d.getHours() < 6) {
      late.count++
      late.seconds += e.s
      late.nights.add(localDay(e.t))
    }
  }

  // Sesiones: se corta cuando pasan más de 30 min entre el fin estimado de un vídeo y el siguiente.
  let sessions = 0
  let longest = 0
  let longestStart: string | null = null
  let total = 0
  let cur = 0
  let curStart = 0
  let lastEnd = -Infinity
  const close = () => {
    if (!cur) return
    sessions++
    total += cur
    if (cur > longest) {
      longest = cur
      longestStart = new Date(curStart).toISOString()
    }
  }
  for (const e of win) {
    if (e.t - lastEnd > SESSION_GAP_S * 1000) {
      close()
      cur = 0
      curStart = e.t
    }
    cur += e.s
    lastEnd = e.t + e.s * 1000
  }
  close()

  const hourTotals = new Array<number>(24).fill(0)
  heat.forEach((row) => row.forEach((v, h) => (hourTotals[h] += v)))
  const peak = hourTotals.reduce((best, v, h) => (v > hourTotals[best] ? h : best), 0)

  const prevSeconds = prevWin.reduce((s, e) => s + e.s, 0)
  return {
    days,
    count: win.length,
    seconds,
    dailyAvg: Math.round(seconds / days),
    prev: prevWin.length ? { count: prevWin.length, seconds: prevSeconds, dailyAvg: Math.round(prevSeconds / days) } : null,
    perDay: [...perDayMap.entries()].map(([date, v]) => ({ date, ...v })),
    heat,
    peakHour: seconds > 0 ? peak : null,
    channels: rank(channels, 8),
    categories: rank(categories, 6),
    shorts,
    long,
    coverage: win.length ? known / win.length : 0,
    lateNight: { count: late.count, seconds: late.seconds, nights: late.nights.size },
    sessions: { count: sessions, avg: sessions ? Math.round(total / sessions) : 0, longest, longestStart },
  }
}

// ---------- Relación con el sueño ----------

export interface SleepLink extends ClearDiff {
  /** Noches con ≥ LATE_MIN_S de YouTube desde 30 min antes de tu hora objetivo de acostarte. */
  withN: number
  withoutN: number
  /** Minutos más tarde que te acuestas esas noches (positivo = más tarde). */
  bedLater: number | null
  /** Minutos menos que duermes esas noches (positivo = duermes menos). */
  asleepLess: number | null
}

export const LATE_MIN_S = 20 * 60
export const MIN_GROUP = 3

/** Segundos de YouTube en la franja nocturna de la noche que acaba en `date` (desde target_bed − 30 min hasta las 06:00). */
export function lateSecondsFor(est: readonly Est[], date: string, targetBed: string): number {
  let bed = parseHHMM(targetBed)
  if (bed < 720) bed += 1440
  const from = dayStart(date, -1) + (bed - 30) * 60_000
  const to = startOfLocalDay(date) + 6 * 3_600_000
  return est.reduce((s, e) => (e.t >= from && e.t < to ? s + e.s : s), 0)
}

/**
 * Compara tus noches con y sin YouTube tarde. Solo cuenta noches dentro del rango del historial importado.
 * Asociación, no causa; encaja con los estudios: pantallas antes de dormir retrasan la hora de acostarse y
 * acortan el sueño (Hale y Guan 2015) y ver vídeos «de un tirón» empeora el sueño (Exelmans y Van den Bulck 2017).
 */
export function sleepLink(est: readonly Est[], logs: readonly SleepLog[], targetBed: string): SleepLink | null {
  if (!est.length) return null
  const first = localDay(est[0].t)
  const last = localDay(est[est.length - 1].t)
  const withB: number[] = []
  const withoutB: number[] = []
  const withA: number[] = []
  const withoutA: number[] = []
  const eff = efficiencyOf(logs)
  for (const l of logs) {
    if (l.date <= first || l.date > last || !l.bed_at) continue
    const late = lateSecondsFor(est, l.date, targetBed) >= LATE_MIN_S
    ;(late ? withB : withoutB).push(minutesOfDay(l.bed_at))
    const a = asleepMin(l, eff)
    if (a !== null) (late ? withA : withoutA).push(a)
  }
  if (withB.length < MIN_GROUP || withoutB.length < MIN_GROUP) {
    return { withN: withB.length, withoutN: withoutB.length, bedLater: null, asleepLess: null, bedClear: false, sleepClear: false }
  }
  const mb = circularMeanMinutes(withB)
  const mo = circularMeanMinutes(withoutB)
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length
  return {
    withN: withB.length,
    withoutN: withoutB.length,
    bedLater: mb !== null && mo !== null ? Math.round(circularDiff(mb, mo)) : null,
    asleepLess: withA.length >= MIN_GROUP && withoutA.length >= MIN_GROUP ? Math.round(mean(withoutA) - mean(withA)) : null,
    ...clearDiff({ a: withB, b: withoutB }, { a: withA, b: withoutA }),
  }
}

/** '1 h 05 min' / '12 min' / '40 s' */
export function fmtSeconds(s: number): string {
  if (!Number.isFinite(s) || s <= 0) return '0 s'
  // Se redondea antes de comparar: 59,6 s es «1 min», no «60 s».
  if (Math.round(s) < 60) return `${Math.round(s)} s`
  const m = Math.round(s / 60)
  const h = Math.floor(m / 60)
  return h ? `${h} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`
}
