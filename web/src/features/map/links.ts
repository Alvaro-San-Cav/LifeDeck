// Mapa · fase 3: el día de ubicación cruzado con el resto de LifeDeck (entrenos, agenda, sueño, música). Lógica pura.
import type { CalEvent } from '../calendar/logic'
import type { Play } from '../spotify/types'
import type { SleepLog } from '../sleep/types'
import type { Workout } from '../../types/db'
import type { Place } from './api'
import { denoise, pathMeters, pointAt, tracks, type Pt, type Segment } from './logic'
import { placeFor } from './places'

/** Un punto a más de esto de la hora buscada no dice dónde estabas. */
const NEAR_MS = 20 * 60_000

export type MomentKind = 'workout' | 'event' | 'bed' | 'wake'

export interface Moment {
  kind: MomentKind
  id: string
  t: number
  /** Fin (entrenos y eventos con hora). */
  to: number | null
  title: string
  /** Lugar guardado donde estabas, o null. */
  where: string | null
  /** Hay puntos GPS cerca de esa hora, o cae dentro de una parada. */
  located: boolean
  /** Metros con GPS durante el entreno (solo entrenos). */
  gpsM: number | null
}

/**
 * Dónde estabas a la hora `t`: el punto más cercano si está a menos de 20 min. Si no lo hay pero la hora cae
 * dentro de una parada de `segs` (quieto, Overland casi no manda puntos: una noche en casa son dos lecturas),
 * estabas en esa parada. `segs` = segments(points).
 */
export function whereAt(points: readonly Pt[], t: number, places: readonly Place[], segs: readonly Segment[] = []): { pt: Pt | null; place: Place | null } {
  const p = pointAt(points, t)
  if (p && Math.abs(p.t - t) <= NEAR_MS) return { pt: p, place: placeFor(p, places) }
  const s = segs.find((x) => x.kind === 'stay' && t >= x.from && t <= x.to)
  if (!s || s.kind !== 'stay' || !points[s.i]) return { pt: null, place: null }
  return { pt: { ...points[s.i], t, lat: s.lat, lon: s.lon }, place: placeFor(s, places) }
}

/** Puntos dentro de [from, to]. `points` en orden. */
export function between(points: readonly Pt[], from: number, to: number): Pt[] {
  return points.filter((p) => p.t >= from && p.t <= to)
}

export interface MomentInput {
  dayStart: number
  dayEnd: number
  points: readonly Pt[]
  places: readonly Place[]
  /** Tramos del día (segments(points)): sitúan los momentos que caen en una parada sin puntos cerca. */
  segs?: readonly Segment[]
  workouts?: readonly Workout[]
  events?: readonly CalEvent[]
  sleep?: readonly SleepLog[]
}

/** Lo que pasó ese día según otras secciones, con dónde estabas en cada momento. En orden. */
export function dayMoments({ dayStart, dayEnd, points, places, segs = [], workouts = [], events = [], sleep = [] }: MomentInput): Moment[] {
  const out: Moment[] = []
  const inDay = (t: number) => Number.isFinite(t) && t >= dayStart && t < dayEnd
  const add = (m: Omit<Moment, 'where' | 'located'>) => {
    const w = whereAt(points, m.t, places, segs)
    out.push({ ...m, where: w.place?.name ?? null, located: Boolean(w.pt) })
  }

  for (const w of workouts) {
    const t = Date.parse(w.started_at)
    if (!inDay(t)) continue
    const to = w.duration_min ? t + w.duration_min * 60_000 : null
    const seg = to ? between(points, t, to) : []
    const m = seg.length > 1 && !NO_KM.has(w.kind) ? pathMeters(tracks(denoise(seg))) : 0
    // Menos de 400 m no es una carrera: es fuerza, boxeo o el GPS bailando dentro del gimnasio.
    const gpsM = m >= MIN_GPS_M ? m : null
    add({ kind: 'workout', id: `w:${w.id}`, t, to, title: w.title?.trim() || KIND_TITLE[w.kind] || 'Entreno', gpsM })
  }
  for (const e of events) {
    if (e.allDay) continue
    const t = Date.parse(e.start)
    if (!inDay(t)) continue
    const end = Date.parse(e.end)
    add({ kind: 'event', id: `e:${e.id}`, t, to: Number.isFinite(end) ? end : null, title: e.title || 'Evento', gpsM: null })
  }
  for (const s of sleep) {
    const bed = s.bed_at ? Date.parse(s.bed_at) : NaN
    const wake = s.wake_at ? Date.parse(s.wake_at) : NaN
    if (inDay(wake)) add({ kind: 'wake', id: `wk:${s.date}`, t: wake, to: null, title: 'Te despertaste', gpsM: null })
    if (inDay(bed)) add({ kind: 'bed', id: `bd:${s.date}`, t: bed, to: null, title: 'A dormir', gpsM: null })
  }
  return out.sort((a, b) => a.t - b.t)
}

/** Entrenos sin desplazamiento: nunca se les muestran km. */
const NO_KM = new Set(['strength', 'boxing'])
export const MIN_GPS_M = 400

const KIND_TITLE: Record<string, string> = { run: 'Carrera', strength: 'Fuerza', boxing: 'Boxeo', other: 'Entreno' }

export interface Soundtrack {
  /** Artista más escuchado en el tramo. */
  artist: string
  /** Canción más repetida (o la primera). */
  track: string
  plays: number
}

/**
 * Lo que sonó durante un tramo: reproducciones cuyo final cae dentro (Spotify guarda la hora de fin).
 * Null si no sonó nada.
 */
export function soundtrack(seg: Pick<Segment, 'from' | 'to'>, plays: readonly Play[]): Soundtrack | null {
  const artists = new Map<string, number>()
  const tracksN = new Map<string, number>()
  let n = 0
  for (const p of plays) {
    const t = Date.parse(p.played_at)
    if (!(t >= seg.from && t <= seg.to + 2 * 60_000)) continue
    n++
    artists.set(p.artist, (artists.get(p.artist) ?? 0) + 1)
    tracksN.set(p.track, (tracksN.get(p.track) ?? 0) + 1)
  }
  if (!n) return null
  const top = (m: Map<string, number>) => [...m.entries()].reduce((a, b) => (b[1] > a[1] ? b : a))[0]
  return { artist: top(artists), track: top(tracksN), plays: n }
}
