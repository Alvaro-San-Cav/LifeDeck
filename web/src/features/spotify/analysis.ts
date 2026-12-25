// Análisis de lo que escuchas en Spotify. Lógica pura (hora local del dispositivo).
//
// Tiempo escuchado: ms_played de la exportación; en la sync (recently-played) solo hay duración de la
// canción, así que se usa como cota. Máximo 20 min por reproducción (mixes muy largos o datos raros).
// Música de noche y sueño: misma ventana que YouTube (desde tu hora de acostarte − 30 min hasta las 06:00).
// La música relajante puede ayudar a dormir (Jespersen 2022, Cochrane), pero usar el móvil en la cama
// retrasa la hora de acostarse (Hale y Guan 2015): aquí solo se mide la asociación en tus datos.
// Música al correr: la música motivante mejora el rendimiento percibido y algo el real (Terry 2020,
// Psychological Bulletin, metaanálisis).
import { clearDiff, type ClearDiff } from '../sleep/nightGroups.ts'
import { asleepMin, efficiencyOf } from '../sleep/regularity.ts'
import { circularDiff, circularMeanMinutes, minutesOfDay, parseHHMM } from '../sleep/compute.ts'
import type { SleepLog } from '../sleep/types'
import { runPace } from '../training/logic.ts'
import { isRun } from '../training/performance.ts'
import type { Workout } from '../../types/db'
import type { Play } from './types'

const MAX_PLAY_MS = 20 * 60_000
const MIN = 60_000
export const LATE_MIN_MS = 20 * MIN
export const MIN_GROUP = 3

const pad = (n: number) => String(n).padStart(2, '0')
function localDay(t: number): string {
  const d = new Date(t)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
function dayStart(day: string, n = 0): number {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d + n).getTime()
}

export function playedMs(p: Play): number {
  const v = p.ms_played ?? p.duration_ms ?? 0
  return Math.max(0, Math.min(MAX_PLAY_MS, v))
}

const endT = (p: Play) => Date.parse(p.played_at)
/** Inicio local (ms) de la reproducción: fin menos lo escuchado. */
export const startT = (p: Play) => endT(p) - playedMs(p)

/** Minutos por día local de los últimos `days` días (hasta `today`, incluido). */
export function dailyMinutes(plays: readonly Play[], today: string, days: number): { date: string; min: number }[] {
  const out = Array.from({ length: days }, (_, i) => ({ date: localDay(dayStart(today, i - days + 1)), min: 0 }))
  const idx = new Map(out.map((d, i) => [d.date, i]))
  for (const p of plays) {
    const i = idx.get(localDay(startT(p)))
    if (i !== undefined) out[i].min += playedMs(p) / MIN
  }
  for (const d of out) d.min = Math.round(d.min)
  return out
}

/** Minutos por hora local de inicio (0–23). */
export function hourly(plays: readonly Play[]): number[] {
  const h = Array<number>(24).fill(0)
  for (const p of plays) h[new Date(startT(p)).getHours()] += playedMs(p) / MIN
  return h.map((v) => Math.round(v))
}

export interface Ranked {
  name: string
  artist?: string
  ms: number
  plays: number
}

function rank(map: Map<string, Ranked>, n: number): Ranked[] {
  return [...map.values()].sort((a, b) => b.ms - a.ms || b.plays - a.plays).slice(0, n)
}

export function topArtists(plays: readonly Play[], n = 10): Ranked[] {
  const m = new Map<string, Ranked>()
  for (const p of plays) {
    const k = p.artist.toLowerCase()
    const r = m.get(k) ?? { name: p.artist, ms: 0, plays: 0 }
    r.ms += playedMs(p)
    r.plays++
    m.set(k, r)
  }
  return rank(m, n)
}

export function topTracks(plays: readonly Play[], n = 10): Ranked[] {
  const m = new Map<string, Ranked>()
  for (const p of plays) {
    const k = p.track_id ?? `${p.track.toLowerCase()}|${p.artist.toLowerCase()}`
    const r = m.get(k) ?? { name: p.track, artist: p.artist, ms: 0, plays: 0 }
    r.ms += playedMs(p)
    r.plays++
    m.set(k, r)
  }
  return rank(m, n)
}

export interface Summary {
  ms: number
  plays: number
  tracks: number
  artists: number
  activeDays: number
  avgPerActiveDayMin: number
}

export function summary(plays: readonly Play[]): Summary {
  let ms = 0
  const tracks = new Set<string>()
  const artists = new Set<string>()
  const days = new Set<string>()
  for (const p of plays) {
    ms += playedMs(p)
    tracks.add(p.track_id ?? `${p.track.toLowerCase()}|${p.artist.toLowerCase()}`)
    artists.add(p.artist.toLowerCase())
    days.add(localDay(startT(p)))
  }
  return {
    ms,
    plays: plays.length,
    tracks: tracks.size,
    artists: artists.size,
    activeDays: days.size,
    avgPerActiveDayMin: days.size ? Math.round(ms / MIN / days.size) : 0,
  }
}

/** Reproducciones cuyo inicio cae entre dos fechas locales (incluidas). */
export function inRange(plays: readonly Play[], fromDate: string, toDate: string): Play[] {
  const from = dayStart(fromDate)
  const to = dayStart(toDate, 1)
  return plays.filter((p) => {
    const t = startT(p)
    return t >= from && t < to
  })
}

// ---------- Noche y sueño ----------

export interface NightLink extends ClearDiff {
  nights: number
  withN: number
  withoutN: number
  /** Hora media de acostarte (min del día) con / sin música tarde. */
  bedWithMin: number | null
  bedWithoutMin: number | null
  /** Minutos más tarde que te acuestas las noches con música (positivo = más tarde). */
  diffMin: number | null
  /** Minutos dormidos de media con / sin música tarde. */
  sleepWithMin: number | null
  sleepWithoutMin: number | null
}

/** ms de música en la franja nocturna de la noche que acaba en `date` (target_bed − 30 min … 06:00). */
export function lateMsFor(plays: readonly Play[], date: string, targetBed: string): number {
  let bed = parseHHMM(targetBed)
  if (bed < 720) bed += 1440
  const from = dayStart(date, -1) + (bed - 30) * MIN
  const to = dayStart(date) + 6 * 60 * MIN
  return plays.reduce((s, p) => {
    const t = startT(p)
    return t >= from && t < to ? s + playedMs(p) : s
  }, 0)
}

/** Noches con ≥ 20 min de música tarde frente a las demás (solo dentro del rango del historial). */
export function nightLink(plays: readonly Play[], logs: readonly SleepLog[], targetBed: string): NightLink | null {
  if (!plays.length) return null
  // En bucle: con «Todo» son cientos de miles de reproducciones y Math.min(...ts) desborda la pila.
  let lo = Infinity
  let hi = -Infinity
  for (const p of plays) {
    const t = startT(p)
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
    const late = lateMsFor(plays, l.date, targetBed) >= LATE_MIN_MS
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

// ---------- Música al correr ----------

export interface RunMusic {
  runs: { workoutId: string; date: string; minutes: number; topArtist: string | null; tracks: number }[]
  withMusic: { n: number; paceSKm: number | null }
  without: { n: number; paceSKm: number | null }
  topArtists: Ranked[]
}

/** Tramo (ms) en el que empieza una carrera comparable. */
export interface RunRange {
  from: number
  to: number
}

/**
 * Hasta cuándo hay dato de Spotify: la última canción guardada o, con la cuenta conectada, la última
 * sync si es posterior. La sync horaria cubre también las horas en las que no sonó nada: lo que va de
 * la última canción a la última sync es silencio de verdad, no falta de dato. Sin conexión (solo
 * importación) se pasa `lastSyncAt` null: después de la última canción no se sabe nada.
 */
export function historyEnd(last: string | null, lastSyncAt: string | null): string | null {
  if (!last) return null
  const s = lastSyncAt ? Date.parse(lastSyncAt) : NaN
  return Number.isFinite(s) && s > Date.parse(last) ? lastSyncAt : last
}

/**
 * Periodo elegido (días locales, incluidos) recortado al tramo con dato (`first` = played_at más
 * antiguo; `last` = final del historial, ver historyEnd). Sin historial, null.
 */
export function runRange(fromDate: string, toDate: string, first: string | null, last: string | null): RunRange | null {
  if (!first || !last) return null
  // played_at es el FINAL de la reproducción: la primera pudo empezar hasta MAX_PLAY_MS antes.
  return { from: Math.max(dayStart(fromDate), Date.parse(first) - MAX_PLAY_MS), to: Math.min(dayStart(toDate, 1), Date.parse(last)) }
}

/**
 * Qué sonaba en cada carrera; con música = ≥ 50 % de la duración solapada con reproducciones.
 * Solo entran las carreras que empiezan dentro de `range`: fuera de él no hay dato de Spotify, que no
 * es lo mismo que «sin música». Sin `range`, del primer inicio al último final de `plays`.
 */
export function runSoundtrack(plays: readonly Play[], workouts: readonly Workout[], range?: RunRange | null): RunMusic {
  const sorted = [...plays].sort((a, b) => startT(a) - startT(b))
  // El orden es por inicio: la última de la lista no tiene por qué ser la que acaba más tarde.
  let lastEnd = -Infinity
  for (const p of sorted) if (endT(p) > lastEnd) lastEnd = endT(p)
  const from = range ? range.from : sorted.length ? startT(sorted[0]) : Infinity
  const to = range ? range.to : lastEnd
  const runs: RunMusic['runs'] = []
  const withP: number[] = []
  const withoutP: number[] = []
  const during: Play[] = []
  for (const w of workouts) {
    if (!isRun(w) || !w.duration_min || w.duration_min <= 0) continue
    const s = Date.parse(w.started_at)
    if (s < from || s > to) continue
    const e = s + w.duration_min * MIN
    let overlap = 0
    const these: Play[] = []
    for (const p of sorted) {
      const ps = startT(p)
      const pe = endT(p)
      if (ps >= e) break
      if (pe <= s) continue
      overlap += Math.min(pe, e) - Math.max(ps, s)
      these.push(p)
    }
    const pace = runPace(w)
    const hasMusic = overlap >= (e - s) * 0.5
    if (pace) (hasMusic ? withP : withoutP).push(pace)
    if (these.length) {
      during.push(...these)
      runs.push({
        workoutId: w.id,
        date: localDay(s),
        minutes: Math.round(overlap / MIN),
        topArtist: topArtists(these, 1)[0]?.name ?? null,
        tracks: these.length,
      })
    }
  }
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null)
  return {
    runs: runs.sort((a, b) => b.date.localeCompare(a.date)),
    withMusic: { n: withP.length, paceSKm: avg(withP) },
    without: { n: withoutP.length, paceSKm: avg(withoutP) },
    topArtists: topArtists(during, 5),
  }
}

/** '3 h 20 min' / '45 min' */
export function fmtMinutes(min: number): string {
  const m = Math.round(min)
  const h = Math.floor(m / 60)
  return h ? `${h} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`
}
