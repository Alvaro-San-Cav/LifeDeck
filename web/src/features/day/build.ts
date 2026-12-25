// Convierte los datos de cada fuente en los tramos que pinta la línea del día (timeline.ts). Lógica pura.
import { addDays } from '../../lib/dates'
import type { Workout } from '../../types/db'
import type { Place } from '../map/api'
import { MOTION_LABEL, clean, segments, type Pt } from '../map/logic'
import { placeFor } from '../map/places'
import type { NetflixView } from '../netflix/types'
import type { PcSession } from '../pc/logic'
import type { SleepLog } from '../sleep/types'
import { KIND_LABEL } from '../training/logic'
import type { Est } from '../youtube/analysis'
import type { Cat, DayInput, Labeled, Span } from './timeline'

const MIN = 60_000
const H = 3_600_000
/** Entre dos puntos seguidos de un trayecto: con más silencio que esto no se sabe qué pasó (móvil apagado, sin envío). */
const MAX_MOVE_GAP = 30 * MIN

export interface DaySources {
  sleep: readonly SleepLog[]
  workouts: readonly Pick<Workout, 'kind' | 'title' | 'started_at' | 'duration_min'>[]
  /** Puntos de ubicación (pueden ser de varios días; se usa el día y 3 h a cada lado). */
  points: readonly Pt[]
  places: readonly Place[]
  pc: readonly PcSession[]
  netflix: readonly NetflixView[]
  youtube: readonly Est[]
  steam: readonly { appid: number; at: string; minutes: number }[]
  /** Nombre de cada juego por appid. */
  games: ReadonlyMap<number, string>
  /** Tramos de trabajo del día (ms), ya sin festivos ni días libres. */
  work: readonly { start: number; end: number }[]
  /** Hay horario de trabajo configurado (aunque este día no tenga tramos). Si falta, se deduce de `work`. */
  hasSchedule?: boolean
}

/** Medianoche local de un día 'YYYY-MM-DD' (ms). */
export const dayStart = (date: string) => new Date(date + 'T00:00:00').getTime()

/** Medianoche local del día siguiente (ms): el día dura 23 o 25 h en los cambios de hora. */
export const dayEnd = (date: string) => dayStart(addDays(date, 1))

const overlaps = (s: Span, a: number, b: number) => s.to > a && s.from < b

/**
 * Categorías cuya fuente no tiene dato ese día: en la media de la semana no cuentan como 0.
 * Dormir necesita las dos noches que tocan el día (la que acaba y la que empieza); la ubicación, algún punto en el día.
 */
export function missingCats(date: string, src: Pick<DaySources, 'sleep' | 'points'>): Cat[] {
  const out: Cat[] = []
  const night = (d: string) => src.sleep.some((l) => l.date === d && l.bed_at && l.wake_at)
  if (!night(date) || !night(addDays(date, 1))) out.push('sleep')
  const start = dayStart(date)
  const end = dayEnd(date)
  if (!src.points.some((p) => p.t >= start && p.t < end)) out.push('move', 'out', 'home')
  return out
}

export function buildDay(date: string, src: DaySources, now?: number): DayInput {
  const start = dayStart(date)
  const end = dayEnd(date)
  const inDay = <T extends Span>(xs: T[]) => xs.filter((s) => s.to > s.from && overlaps(s, start, end))

  const sleep = inDay(
    src.sleep
      .filter((l) => l.bed_at && l.wake_at)
      .map((l) => ({ from: Date.parse(l.bed_at!), to: Date.parse(l.wake_at!) })),
  )
  const training = inDay(
    src.workouts
      .filter((w) => (w.duration_min ?? 0) > 0)
      .map((w): Labeled => {
        const from = Date.parse(w.started_at)
        return { from, to: from + w.duration_min! * MIN, label: w.title?.trim() || KIND_LABEL[w.kind] }
      }),
  )

  // Ubicación: paradas (en casa o fuera) y trayectos. Se miran 3 h a cada lado para no cortar una parada a medianoche.
  const pts = src.points.filter((p) => p.t >= start - 3 * H && p.t < end + 3 * H)
  const home: Span[] = []
  const out: (Labeled & { work?: boolean })[] = []
  const moves: Labeled[] = []
  const cleaned = clean(pts)
  for (const s of segments(cleaned)) {
    if (!overlaps(s, start, end)) continue
    if (s.kind === 'move') {
      // Un silencio largo entre dos puntos no es viaje: se parte ahí y el hueco lo explican las demás fuentes (o nadie).
      const label = (s.motion && MOTION_LABEL[s.motion]) || 'Trayecto'
      let a = s.i
      for (let k = s.i + 1; k <= s.j + 1; k++) {
        if (k <= s.j && cleaned[k].t - cleaned[k - 1].t <= MAX_MOVE_GAP) continue
        if (cleaned[k - 1].t > cleaned[a].t) moves.push({ from: cleaned[a].t, to: cleaned[k - 1].t, label })
        a = k
      }
      continue
    }
    const place = placeFor(s, src.places)
    if (place?.kind === 'casa' && !place.contact_id) home.push({ from: s.from, to: s.to })
    else out.push({ from: s.from, to: s.to, label: place?.name ?? 'Sitio sin guardar', work: place?.kind === 'trabajo' })
  }

  const screens: Labeled[] = inDay([
    ...src.pc.filter((p) => p.kind === 'media').map((p) => ({ from: p.start, to: p.end, label: 'Vídeo o audio en el ordenador' })),
    ...src.netflix
      .filter((v) => v.timed && (v.duration_s ?? 0) > 0)
      .map((v) => {
        const from = Date.parse(v.started_at)
        return { from, to: from + v.duration_s! * 1000, label: `Netflix · ${v.show ?? v.title}` }
      }),
    ...src.youtube.filter((e) => e.s > 0).map((e) => ({ from: e.t, to: e.t + e.s * 1000, label: 'YouTube' })),
    ...src.steam
      .filter((p) => p.minutes > 0)
      .map((p) => {
        const to = Date.parse(p.at)
        return { from: to - p.minutes * MIN, to, label: `Steam · ${src.games.get(p.appid) ?? 'juego'}` }
      }),
  ])

  return {
    start,
    end,
    now,
    sleep,
    training,
    moves,
    screens,
    pcActive: inDay(src.pc.filter((p) => p.kind === 'active').map((p) => ({ from: p.start, to: p.end }))),
    workBlocks: src.work.map((w) => ({ from: w.start, to: w.end })),
    hasSchedule: src.hasSchedule,
    out,
    home,
  }
}
