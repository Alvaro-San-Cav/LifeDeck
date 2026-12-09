// Más análisis de Netflix: años, sesiones, aparatos, países, series al detalle y lo que sale de netflix_events.
// Lógica pura, hora local.
import { localDay, startT, viewMs } from './analysis'
import { parseTitle } from './history'
import type { EventOf, NetflixEvent, NetflixView } from './types'

const MIN = 60_000
const DAY = 86_400_000
const noon = (day: string) => Date.parse(`${day}T12:00:00`)

export const ofKind = <K extends NetflixEvent['kind']>(events: readonly NetflixEvent[], kind: K): EventOf<K>[] =>
  events.filter((e): e is EventOf<K> => e.kind === kind)

export function eventsIn<T extends { at: string }>(events: readonly T[], from: string, to: string): T[] {
  return events.filter((e) => {
    const d = localDay(Date.parse(e.at))
    return d >= from && d <= to
  })
}

const median = (xs: readonly number[]): number | null => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

// ---------- Años ----------

export interface YearRow {
  year: string
  ms: number
  episodes: number
  movies: number
}

/** Un año por fila, sin saltarse los que no viste nada. */
export function yearly(views: readonly NetflixView[]): YearRow[] {
  const m = new Map<number, { ms: number; ep: Set<string>; mov: Set<string> }>()
  let lo = Infinity
  let hi = -Infinity
  for (const v of views) {
    const y = new Date(startT(v)).getFullYear()
    lo = Math.min(lo, y)
    hi = Math.max(hi, y)
    const r = m.get(y) ?? { ms: 0, ep: new Set<string>(), mov: new Set<string>() }
    r.ms += viewMs(v)
    ;(v.show ? r.ep : r.mov).add(v.title.toLowerCase())
    m.set(y, r)
  }
  const out: YearRow[] = []
  for (let y = lo; y <= hi; y++) {
    const r = m.get(y)
    out.push({ year: String(y), ms: r?.ms ?? 0, episodes: r?.ep.size ?? 0, movies: r?.mov.size ?? 0 })
  }
  return out
}

// ---------- Semana × hora ----------

/** Minutos por [día (0 = lunes)][hora], repartiendo cada visionado entre las horas que ocupa. */
export function weekHours(views: readonly NetflixView[]): number[][] {
  const out = Array.from({ length: 7 }, () => Array<number>(24).fill(0))
  for (const v of views) {
    if (!v.timed) continue
    let t = startT(v)
    const end = t + viewMs(v)
    while (t < end) {
      const d = new Date(t)
      const stop = Math.min(end, new Date(t).setMinutes(60, 0, 0))
      out[(d.getDay() + 6) % 7][d.getHours()] += (stop - t) / MIN
      t = stop
    }
  }
  return out.map((r) => r.map((x) => Math.round(x)))
}

// ---------- Sesiones ----------

export interface Sitting {
  start: number
  end: number
  /** Tiempo de vídeo (sin los huecos). */
  ms: number
  titles: string[]
}

const SITTING_GAP = 20 * MIN

/** Sesiones: visionados seguidos con menos de 20 min entre uno y otro. */
export function sittings(views: readonly NetflixView[]): Sitting[] {
  const xs = views.filter((v) => v.timed && v.duration_s !== null).sort((a, b) => startT(a) - startT(b))
  const out: Sitting[] = []
  for (const v of xs) {
    const t = startT(v)
    const end = t + viewMs(v)
    const name = v.show ?? v.title
    const cur = out[out.length - 1]
    if (cur && t - cur.end <= SITTING_GAP) {
      cur.end = Math.max(cur.end, end)
      cur.ms += viewMs(v)
      if (!cur.titles.includes(name)) cur.titles.push(name)
    } else out.push({ start: t, end, ms: viewMs(v), titles: [name] })
  }
  return out
}

export interface SittingStats {
  n: number
  medianMin: number
  /** Nº de sesiones por duración (SITTING_LABELS). */
  buckets: number[]
  longest: Sitting[]
}

export const SITTING_LABELS = ['< 30 min', '30–60', '1–2 h', '2–4 h', '> 4 h']

export function sittingStats(list: readonly Sitting[]): SittingStats | null {
  if (!list.length) return null
  const buckets = [0, 0, 0, 0, 0]
  for (const s of list) {
    const m = s.ms / MIN
    buckets[m < 30 ? 0 : m < 60 ? 1 : m < 120 ? 2 : m < 240 ? 3 : 4]++
  }
  return {
    n: list.length,
    medianMin: Math.round(median(list.map((s) => s.ms / MIN)) ?? 0),
    buckets,
    longest: [...list].sort((a, b) => b.ms - a.ms).slice(0, 5),
  }
}

// ---------- Aparatos y países ----------

/** 'Apple iPhone 16 Plus iPhone' → 'iPhone'. */
export function deviceName(raw: string): string {
  const s = raw.toLowerCase()
  if (s.includes('iphone')) return 'iPhone'
  if (s.includes('ipad')) return 'iPad'
  if (s.includes('quest') || s.includes('oculus')) return 'Gafas VR'
  if (s.includes('chromecast')) return 'Chromecast'
  if (/ps[345]|playstation/.test(s)) return 'PlayStation'
  if (s.includes('xbox')) return 'Xbox'
  if (/fire tv|roku|apple tv|set top/.test(s)) return 'TV box'
  if (/smart tv|\btv\b|dtv|bravia|tizen|webos/.test(s)) return 'Televisor'
  if (s.includes('tablet')) return 'Tablet Android'
  if (s.includes('android')) return 'Móvil Android'
  if (/windows|\bpc\b|\bmac|chrome|edge|firefox|safari|opera|cadmium|html ?5/.test(s)) return 'Ordenador'
  return raw
}

export function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(['es'], { type: 'region' }).of(code) ?? code
  } catch {
    return code
  }
}

export interface Share {
  name: string
  ms: number
  first: string
  last: string
}

function share(views: readonly NetflixView[], key: (v: NetflixView) => string | null): Share[] {
  const m = new Map<string, Share>()
  for (const v of views) {
    const name = key(v)
    if (!name) continue
    const d = localDay(startT(v))
    const r = m.get(name) ?? { name, ms: 0, first: d, last: d }
    r.ms += viewMs(v)
    if (d < r.first) r.first = d
    if (d > r.last) r.last = d
    m.set(name, r)
  }
  return [...m.values()].sort((a, b) => b.ms - a.ms)
}

export const byDevice = (views: readonly NetflixView[]) => share(views, (v) => (v.device ? deviceName(v.device) : null))
export const byCountry = (views: readonly NetflixView[]) => share(views, (v) => (v.country ? countryName(v.country) : null))

// ---------- Series al detalle ----------

export interface ShowDetail {
  show: string
  ms: number
  episodes: number
  first: string
  last: string
  days: number
  seasons: { name: string; episodes: number; ms: number }[]
  /** Último episodio visto y minuto en que lo dejaste. */
  lastEpisode: string
  lastMarkMin: number | null
}

export function showDetail(views: readonly NetflixView[], show: string): ShowDetail | null {
  const key = show.toLowerCase()
  const xs = views.filter((v) => v.show?.toLowerCase() === key).sort((a, b) => startT(a) - startT(b))
  if (!xs.length) return null
  const seasons = new Map<string, { eps: Set<string>; ms: number }>()
  for (const v of xs) {
    const { season } = parseTitle(v.title)
    const name = season ? (/^\d+$/.test(season) ? `Temporada ${season}` : season) : 'Episodios'
    const s = seasons.get(name) ?? { eps: new Set<string>(), ms: 0 }
    s.eps.add(v.title.toLowerCase())
    s.ms += viewMs(v)
    seasons.set(name, s)
  }
  const last = xs[xs.length - 1]
  const p = parseTitle(last.title)
  return {
    show: xs[0].show ?? show,
    ms: xs.reduce((a, v) => a + viewMs(v), 0),
    episodes: new Set(xs.map((v) => v.title.toLowerCase())).size,
    first: localDay(startT(xs[0])),
    last: localDay(startT(last)),
    days: new Set(xs.map((v) => localDay(startT(v)))).size,
    seasons: [...seasons]
      .map(([name, s]) => ({ name, episodes: s.eps.size, ms: s.ms }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true })),
    lastEpisode: [p.season, p.name].filter(Boolean).join(' · ') + (p.episode !== null ? ` (ep. ${p.episode})` : ''),
    lastMarkMin: last.bookmark_s != null ? Math.floor(last.bookmark_s / 60) : null,
  }
}

const REWATCH_GAP_DAYS = 30
const REAL_WATCH_MS = 10 * MIN

export interface Rewatch {
  name: string
  isShow: boolean
  /** Títulos vistos en dos épocas separadas por 30 días o más. */
  titles: number
}

/** Lo que volviste a ver: el mismo título, 10 min o más, en días separados por al menos 30. */
export function rewatched(views: readonly NetflixView[]): Rewatch[] {
  const last = new Map<string, number>()
  const again = new Map<string, NetflixView>()
  for (const v of [...views].sort((a, b) => startT(a) - startT(b))) {
    if (v.timed && viewMs(v) < REAL_WATCH_MS) continue
    const k = v.title.toLowerCase()
    const prev = last.get(k)
    if (prev !== undefined && startT(v) - prev >= REWATCH_GAP_DAYS * DAY) again.set(k, v)
    last.set(k, startT(v))
  }
  const m = new Map<string, Rewatch>()
  for (const v of again.values()) {
    const name = v.show ?? v.title
    const r = m.get(name.toLowerCase()) ?? { name, isShow: Boolean(v.show), titles: 0 }
    r.titles++
    m.set(name.toLowerCase(), r)
  }
  return [...m.values()].sort((a, b) => b.titles - a.titles || a.name.localeCompare(b.name, 'es'))
}

export interface Started {
  show: string
  first: string
  last: string
  episodes: number
  ms: number
}

/** Series que empezaste dentro del periodo (nunca vistas antes), de la más reciente a la más antigua. */
export function discovered(all: readonly NetflixView[], from: string, to: string): Started[] {
  const m = new Map<string, Started & { eps: Set<string> }>()
  for (const v of all) {
    if (!v.show) continue
    const d = localDay(startT(v))
    const k = v.show.toLowerCase()
    const r = m.get(k) ?? { show: v.show, first: d, last: d, episodes: 0, ms: 0, eps: new Set<string>() }
    if (d < r.first) r.first = d
    if (d > r.last) r.last = d
    r.eps.add(v.title.toLowerCase())
    r.ms += viewMs(v)
    m.set(k, r)
  }
  return [...m.values()]
    .filter((r) => r.first >= from && r.first <= to)
    .map(({ eps, ...r }) => ({ ...r, episodes: eps.size }))
    .sort((a, b) => (a.first < b.first ? 1 : a.first > b.first ? -1 : 0))
}

/** Empezadas en el periodo y dejadas con 1–2 episodios hace más de un mes. */
export function dropped(all: readonly NetflixView[], from: string, to: string, today: string): Started[] {
  const limit = localDay(noon(today) - 30 * DAY)
  return discovered(all, from, to).filter((s) => s.episodes <= 2 && s.last < limit)
}

/** Días seguidos con Netflix: la racha más larga. */
export function longestStreak(views: readonly NetflixView[]): { days: number; end: string } | null {
  const days = [...new Set(views.map((v) => localDay(startT(v))))].sort()
  let best: { days: number; end: string } | null = null
  let run = 0
  days.forEach((d, i) => {
    run = i > 0 && Math.round((noon(d) - noon(days[i - 1])) / DAY) === 1 ? run + 1 : 1
    if (!best || run > best.days) best = { days: run, end: d }
  })
  return best
}

/** Día con más tiempo. */
export function topDay(views: readonly NetflixView[]): { date: string; ms: number } | null {
  const m = new Map<string, number>()
  for (const v of views) {
    const d = localDay(startT(v))
    m.set(d, (m.get(d) ?? 0) + viewMs(v))
  }
  let best: { date: string; ms: number } | null = null
  for (const [date, ms] of m) if (ms > 0 && (!best || ms > best.ms)) best = { date, ms }
  return best
}

// ---------- Eventos ----------

export interface SearchStats {
  /** Búsquedas distintas (texto + día). */
  searches: number
  /** Acabaron reproduciendo algo. */
  played: number
  top: { title: string; days: number }[]
  recent: { at: string; q: string; title: string; played: boolean }[]
}

export function searchStats(events: readonly EventOf<'search'>[]): SearchStats {
  const groups = new Map<string, { at: string; q: string; title: string; played: boolean }>()
  const titles = new Map<string, Set<string>>()
  for (const e of events) {
    const day = localDay(Date.parse(e.at))
    // Sin texto escrito (recomendados del buscador) todo lo del día es una misma visita al buscador.
    const k = `${day}|${e.data.q.toLowerCase()}`
    const g = groups.get(k) ?? { at: e.at, q: e.data.q, title: e.title, played: false }
    if (e.data.action === 'play') g.played = true
    else {
      // Solo los resultados elegidos: al reproducir, el título es el del episodio en inglés.
      g.title = e.title
      const t = titles.get(e.title) ?? new Set<string>()
      t.add(day)
      titles.set(e.title, t)
    }
    if (e.at > g.at) g.at = e.at
    groups.set(k, g)
  }
  const list = [...groups.values()].sort((a, b) => (a.at < b.at ? 1 : -1))
  return {
    searches: list.length,
    played: list.filter((g) => g.played).length,
    top: [...titles]
      .map(([title, d]) => ({ title, days: d.size }))
      .filter((t) => t.days > 1)
      .sort((a, b) => b.days - a.days)
      .slice(0, 6),
    recent: list.slice(0, 8),
  }
}

export interface NavStats {
  opens: number
  noPlay: number
  medianDecideS: number | null
  from: string
  to: string
}

/** Aperturas de la app. `noPlay`: entraste y no reprodujiste nada. */
export function navStats(events: readonly EventOf<'nav'>[]): NavStats | null {
  if (!events.length) return null
  const days = events.map((e) => localDay(Date.parse(e.at))).sort()
  return {
    opens: events.length,
    noPlay: events.filter((e) => e.data.plays === 0).length,
    medianDecideS: median(events.flatMap((e) => (e.data.decide_s === null ? [] : [e.data.decide_s]))),
    from: days[0],
    to: days[days.length - 1],
  }
}

export interface PlaybackStats {
  n: number
  hours: number
  pauses: number
  pausedMin: number
  fwd: number
  back: number
  intro: number
  /** Serie o película que más pausas. */
  most: { name: string; pauses: number } | null
  from: string
  to: string
}

export function playbackStats(events: readonly EventOf<'playback'>[]): PlaybackStats | null {
  if (!events.length) return null
  const days = events.map((e) => localDay(Date.parse(e.at))).sort()
  const by = new Map<string, number>()
  const out: PlaybackStats = { n: events.length, hours: 0, pauses: 0, pausedMin: 0, fwd: 0, back: 0, intro: 0, most: null, from: days[0], to: days[days.length - 1] }
  let paused = 0
  let secs = 0
  for (const e of events) {
    secs += e.data.s
    paused += e.data.paused_s
    out.pauses += e.data.pauses
    out.fwd += e.data.fwd
    out.back += e.data.back
    out.intro += e.data.intro
    const name = parseTitle(e.title).show ?? e.title
    by.set(name, (by.get(name) ?? 0) + e.data.pauses)
  }
  out.hours = secs / 3600
  out.pausedMin = Math.round(paused / 60)
  for (const [name, pauses] of by) if (pauses > 0 && (!out.most || pauses > out.most.pauses)) out.most = { name, pauses }
  return out
}

export interface PeekStats {
  n: number
  min: number
  /** Abiertos sin llegar nunca a verlos 2 min. */
  never: { name: string; n: number }[]
}

export function peekStats(events: readonly EventOf<'short'>[], all: readonly NetflixView[]): PeekStats {
  const seen = new Set(all.map((v) => (v.show ?? v.title).toLowerCase()))
  const m = new Map<string, { name: string; n: number }>()
  let s = 0
  for (const e of events) {
    s += e.data.s
    const name = parseTitle(e.title).show ?? e.title
    if (seen.has(name.toLowerCase())) continue
    const r = m.get(name.toLowerCase()) ?? { name, n: 0 }
    r.n++
    m.set(name.toLowerCase(), r)
  }
  return { n: events.length, min: Math.round(s / 60), never: [...m.values()].sort((a, b) => b.n - a.n) }
}
