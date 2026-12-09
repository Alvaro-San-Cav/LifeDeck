import { describe, expect, it } from 'vitest'
import type { Workout } from '../../types/db'
import type { CalEvent } from '../calendar/logic'
import type { SleepLog } from '../sleep/types'
import type { Play } from '../spotify/types'
import type { Place } from './api'
import { dayMoments, soundtrack, whereAt } from './links'
import { segments, type Pt } from './logic'

const D0 = Date.parse('2026-11-16T00:00:00')
const D1 = D0 + 86_400_000
const H = 3600_000
const MIN = 60_000
const pt = (t: number, lat: number, lon = -3.7): Pt => ({ t, lat, lon, acc: 10, speed: null, motion: null })
const casa: Place = { id: 'c', name: 'Casa', kind: 'casa', lat: 40.4, lon: -3.7, radius_m: 100, private: false, created_at: '' }

// En casa hasta las 9; corre de 9:00 a 9:30 hacia el norte (~1 km/5 min); luego en casa.
const run = Array.from({ length: 7 }, (_, i) => pt(D0 + 9 * H + i * 5 * MIN, 40.4 + i * 0.009))
const points: Pt[] = [pt(D0 + 7 * H, 40.4), pt(D0 + 8.5 * H, 40.4), ...run, pt(D0 + 12 * H, 40.4)]

describe('whereAt', () => {
  it('lugar si hay punto cerca de esa hora', () => {
    expect(whereAt(points, D0 + 7 * H + 5 * MIN, [casa]).place?.name).toBe('Casa')
    expect(whereAt(points, D0 + 20 * H, [casa]).pt).toBeNull()
  })
  it('sin punto cerca pero dentro de una parada: estabas en la parada', () => {
    // Noche en casa: quieto, Overland solo manda una lectura a la 1:00 y otra a las 8:05. Luego te vas.
    const night: Pt[] = [pt(D0 + 1 * H, 40.4), pt(D0 + 8 * H + 5 * MIN, 40.4), pt(D0 + 8 * H + 10 * MIN, 40.41), pt(D0 + 8 * H + 15 * MIN, 40.42)]
    const segs = segments(night)
    expect(segs[0]).toMatchObject({ kind: 'stay', from: D0 + 1 * H, to: D0 + 8 * H + 5 * MIN })
    const t = D0 + 7 * H + 15 * MIN
    expect(whereAt(night, t, [casa]).pt).toBeNull()
    const w = whereAt(night, t, [casa], segs)
    expect(w.place?.name).toBe('Casa')
    expect(w.pt).toMatchObject({ t, lat: 40.4 })
    // Fuera de la parada y sin puntos cerca sigue sin saberse.
    expect(whereAt(night, D0 + 20 * H, [casa], segs).pt).toBeNull()
    const sl = { date: '2026-11-16', bed_at: null, wake_at: new Date(t).toISOString() } as SleepLog
    expect(dayMoments({ dayStart: D0, dayEnd: D1, points: night, places: [casa], segs, sleep: [sl] })[0]).toMatchObject({ kind: 'wake', where: 'Casa', located: true })
    expect(dayMoments({ dayStart: D0, dayEnd: D1, points: night, places: [casa], sleep: [sl] })[0]).toMatchObject({ where: null, located: false })
  })
})

describe('dayMoments', () => {
  const w = { id: '1', kind: 'run', title: null, started_at: new Date(D0 + 9 * H).toISOString(), duration_min: 30 } as Workout
  const old = { ...w, id: '2', started_at: new Date(D0 - 5 * H).toISOString() } as Workout
  const ev = { id: 'e', title: 'Médico', start: new Date(D0 + 7 * H).toISOString(), end: new Date(D0 + 8 * H).toISOString(), allDay: false } as CalEvent
  const allDay = { ...ev, id: 'a', allDay: true, start: '2026-11-16', end: '2026-11-17' } as CalEvent
  const sl = { date: '2026-11-16', bed_at: new Date(D0 - 2 * H).toISOString(), wake_at: new Date(D0 + 7 * H).toISOString() } as SleepLog
  const ms = dayMoments({ dayStart: D0, dayEnd: D1, points, places: [casa], workouts: [w, old], events: [ev, allDay], sleep: [sl] })

  it('solo lo del día, ordenado, sin eventos de día entero', () => {
    expect(ms.map((m) => m.kind)).toEqual(['event', 'wake', 'workout'])
  })
  it('dónde estabas y metros GPS del entreno', () => {
    expect(ms[0].where).toBe('Casa')
    const r = ms.find((m) => m.kind === 'workout')!
    expect(r.title).toBe('Carrera')
    expect(r.gpsM).toBeGreaterThan(5000)
    expect(r.gpsM).toBeLessThan(7000)
  })
  it('sin km en fuerza o con menos de 400 m de GPS', () => {
    const gymW = { ...w, id: '3', kind: 'strength' } as Workout
    const shortRun = { ...w, id: '4', started_at: new Date(D0 + 12 * H).toISOString(), duration_min: 20 } as Workout
    const out = dayMoments({ dayStart: D0, dayEnd: D1, points, places: [casa], workouts: [gymW, shortRun] })
    expect(out.map((m) => m.gpsM)).toEqual([null, null])
  })
})

describe('soundtrack', () => {
  const p = (min: number, artist: string, track = 't'): Play =>
    ({
      played_at: new Date(D0 + 9 * H + min * MIN).toISOString(),
      artist,
      track,
      track_id: null,
      album: null,
      duration_ms: null,
      ms_played: null,
      context: null,
      source: 'api',
    }) as Play
  it('artista más escuchado en el tramo', () => {
    const s = soundtrack({ from: D0 + 9 * H, to: D0 + 9.5 * H }, [p(3, 'A', 'x'), p(8, 'B'), p(12, 'A', 'x'), p(90, 'C')])
    expect(s).toEqual({ artist: 'A', track: 'x', plays: 3 })
  })
  it('null si no sonó nada', () => {
    expect(soundtrack({ from: D0, to: D0 + H }, [p(0, 'A')])).toBeNull()
  })
})
