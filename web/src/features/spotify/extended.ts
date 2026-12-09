// Métricas extendidas de Spotify sobre el historial completo (exportación + sync). Lógica pura, hora local.
import { playedMs, startT, type Ranked } from './analysis'
import type { Play } from './types'

const MIN = 60_000
const DAY = 86_400_000
/** Una reproducción de menos de 30 s cuenta como saltada (criterio de Spotify para contar una escucha). */
export const SKIP_MS = 30_000

const pad = (n: number) => String(n).padStart(2, '0')
const localDay = (t: number) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const dayMs = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}
const trackKey = (p: Play) => p.track_id ?? `${p.track.toLowerCase()}|${p.artist.toLowerCase()}`
const artistKey = (p: Play) => p.artist.toLowerCase()

function topBy<T>(items: Iterable<T>, key: (x: T) => string, label: (x: T) => { name: string; artist?: string }, ms: (x: T) => number, n: number): Ranked[] {
  const m = new Map<string, Ranked>()
  for (const x of items) {
    const k = key(x)
    const r = m.get(k) ?? { ...label(x), ms: 0, plays: 0 }
    r.ms += ms(x)
    r.plays++
    m.set(k, r)
  }
  return [...m.values()].sort((a, b) => b.ms - a.ms || b.plays - a.plays).slice(0, n)
}

export function topAlbums(plays: readonly Play[], n = 10): Ranked[] {
  return topBy(
    plays.filter((p) => p.album),
    (p) => `${p.album!.toLowerCase()}|${artistKey(p)}`,
    (p) => ({ name: p.album!, artist: p.artist }),
    playedMs,
    n,
  )
}

export interface Habits {
  /** Días seguidos con música (máximo del periodo) y cuándo fue. */
  streak: { days: number; from: string | null; to: string | null }
  /** Día con más música. */
  record: { date: string; ms: number; top: string | null } | null
  /** % de reproducciones de menos de 30 s (solo las que traen ms_played). */
  skipPct: number | null
  /** % del tiempo que se llevan tus 10 artistas más escuchados (alto = siempre lo mismo). */
  top10Pct: number | null
  /** Canción más repetida en un mismo día. */
  loop: { track: string; artist: string; date: string; plays: number } | null
}

export function habits(plays: readonly Play[]): Habits {
  const perDay = new Map<string, { ms: number; tracks: Map<string, { p: Play; n: number; ms: number }> }>()
  let measured = 0
  let skipped = 0
  for (const p of plays) {
    const d = localDay(startT(p))
    const e = perDay.get(d) ?? { ms: 0, tracks: new Map() }
    const ms = playedMs(p)
    e.ms += ms
    const t = e.tracks.get(trackKey(p)) ?? { p, n: 0, ms: 0 }
    t.n++
    t.ms += ms
    e.tracks.set(trackKey(p), t)
    perDay.set(d, e)
    if (p.ms_played !== null) {
      measured++
      if (p.ms_played < SKIP_MS) skipped++
    }
  }
  const days = [...perDay.keys()].sort()
  let best = { days: 0, from: null as string | null, to: null as string | null }
  let runStart = 0
  for (let i = 0; i < days.length; i++) {
    if (i > 0 && Math.round((dayMs(days[i]) - dayMs(days[i - 1])) / DAY) !== 1) runStart = i
    const len = i - runStart + 1
    if (len > best.days) best = { days: len, from: days[runStart], to: days[i] }
  }
  let record: Habits['record'] = null
  let loop: Habits['loop'] = null
  for (const [date, e] of perDay) {
    if (!record || e.ms > record.ms) {
      const top = [...e.tracks.values()].sort((a, b) => b.ms - a.ms)[0]
      record = { date, ms: e.ms, top: top ? `${top.p.track} · ${top.p.artist}` : null }
    }
    for (const t of e.tracks.values()) if (!loop || t.n > loop.plays) loop = { track: t.p.track, artist: t.p.artist, date, plays: t.n }
  }
  const total = plays.reduce((a, p) => a + playedMs(p), 0)
  const top10 = topBy(plays, artistKey, (p) => ({ name: p.artist }), playedMs, 10).reduce((a, r) => a + r.ms, 0)
  return {
    streak: best,
    record,
    skipPct: measured >= 20 ? Math.round((skipped / measured) * 100) : null,
    top10Pct: total ? Math.round((top10 / total) * 100) : null,
    loop: loop && loop.plays >= 3 ? loop : null,
  }
}

/** Minutos por día de la semana (0 = lunes) × hora. */
export function weekHour(plays: readonly Play[]): number[][] {
  const g = Array.from({ length: 7 }, () => Array<number>(24).fill(0))
  for (const p of plays) {
    const d = new Date(startT(p))
    g[(d.getDay() + 6) % 7][d.getHours()] += playedMs(p) / MIN
  }
  return g.map((r) => r.map((v) => Math.round(v)))
}

export interface YearRow {
  year: number
  ms: number
  plays: number
  artists: number
  newArtists: number
  topArtist: string | null
  topTrack: string | null
}

/** Un resumen por año de todo el historial (el más reciente primero). */
export function byYear(all: readonly Play[]): YearRow[] {
  const first = new Map<string, number>()
  for (const p of all) {
    const k = artistKey(p)
    const y = new Date(startT(p)).getFullYear()
    if (!first.has(k) || y < first.get(k)!) first.set(k, y)
  }
  const groups = new Map<number, Play[]>()
  for (const p of all) {
    const y = new Date(startT(p)).getFullYear()
    const g = groups.get(y) ?? []
    g.push(p)
    groups.set(y, g)
  }
  return [...groups]
    .map(([year, ps]) => {
      const artists = new Set(ps.map(artistKey))
      const ta = topBy(ps, artistKey, (p) => ({ name: p.artist }), playedMs, 1)[0]
      const tt = topBy(ps, trackKey, (p) => ({ name: p.track, artist: p.artist }), playedMs, 1)[0]
      return {
        year,
        ms: ps.reduce((a, p) => a + playedMs(p), 0),
        plays: ps.length,
        artists: artists.size,
        newArtists: [...artists].filter((k) => first.get(k) === year).length,
        topArtist: ta?.name ?? null,
        topTrack: tt ? `${tt.name} · ${tt.artist}` : null,
      }
    })
    .sort((a, b) => b.year - a.year)
}

export interface Forgotten {
  name: string
  ms: number
  last: string
  first: string
}

/** Artistas con muchas horas en total que llevas más de un año sin escuchar. */
export function forgotten(all: readonly Play[], today: string, n = 8, minMs = 5 * 3600_000): Forgotten[] {
  const m = new Map<string, Forgotten & { lastT: number; firstT: number }>()
  for (const p of all) {
    const k = artistKey(p)
    const t = startT(p)
    const e = m.get(k) ?? { name: p.artist, ms: 0, last: '', first: '', lastT: 0, firstT: Infinity }
    e.ms += playedMs(p)
    if (t > e.lastT) e.lastT = t
    if (t < e.firstT) e.firstT = t
    m.set(k, e)
  }
  const cutoff = dayMs(today) - 365 * DAY
  return [...m.values()]
    .filter((e) => e.ms >= minMs && e.lastT < cutoff)
    .sort((a, b) => b.ms - a.ms)
    .slice(0, n)
    .map((e) => ({ name: e.name, ms: e.ms, last: localDay(e.lastT), first: localDay(e.firstT) }))
}
