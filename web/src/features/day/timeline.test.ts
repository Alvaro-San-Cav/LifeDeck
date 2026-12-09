import { describe, expect, it } from 'vitest'
import type { Place } from '../map/api'
import type { Pt } from '../map/logic'
import { addDays } from '../../lib/dates'
import { buildDay, dayEnd, dayStart, missingCats, type DaySources } from './build'
import { CAT_LABEL, average, blocks, catLabel, explained, fmtDur, known, timeline, totals, type DayInput } from './timeline'

const DATE = '2026-11-25' // miércoles
const T0 = dayStart(DATE)
const H = 3_600_000
const MIN = 60_000
const at = (h: number, m = 0) => T0 + h * H + m * MIN
const span = (a: number, b: number) => ({ from: at(a), to: at(b) })

const base: DayInput = { start: T0, end: T0 + 24 * H, sleep: [], training: [], moves: [], screens: [], pcActive: [], workBlocks: [], out: [], home: [] }

describe('línea del día', () => {
  it('cada minuto tiene una categoría y gana la más específica', () => {
    const segs = timeline({
      ...base,
      home: [span(0, 24)],
      sleep: [span(0, 7)],
      workBlocks: [span(9, 14)],
      pcActive: [span(9, 13), span(20, 21)],
      screens: [{ ...span(12, 12.5), label: 'YouTube' }, { ...span(21, 23), label: 'Netflix · Serie' }],
      training: [{ ...span(18, 19), label: 'Carrera' }],
      moves: [{ ...span(17.5, 18.25), label: 'Andando' }],
    })
    const t = totals(segs)
    expect(t.sleep).toBe(7 * 60)
    expect(t.work).toBe(3.5 * 60) // 9-13 menos la media hora de YouTube
    expect(t.screen).toBe(2.5 * 60)
    expect(t.computer).toBe(60) // 20-21, fuera del horario
    expect(t.training).toBe(60) // el entreno gana al trayecto que se solapa
    expect(t.move).toBe(30)
    expect(t.unknown).toBe(0)
    expect(Object.values(t).reduce((a, b) => a + b, 0)).toBe(24 * 60)
    expect(segs[0]).toMatchObject({ cat: 'sleep', from: at(0), to: at(7) })
  })

  it('sin datos es «sin clasificar», no tiempo libre; hoy solo cuenta hasta ahora', () => {
    const segs = timeline({ ...base, now: at(10), sleep: [span(0, 7)] })
    const t = totals(segs)
    expect(t).toMatchObject({ sleep: 420, unknown: 180 })
    expect(explained(t)).toBeCloseTo(0.7)
    expect(segs[segs.length - 1].to).toBe(at(10))
  })

  it('en el sitio de trabajo: trabajo dentro del horario, fuera de casa el resto', () => {
    const office = [{ ...span(8, 18), label: 'Oficina', work: true }]
    expect(totals(timeline({ ...base, out: office, workBlocks: [span(9, 17)] }))).toMatchObject({ work: 480, out: 120 })
    expect(totals(timeline({ ...base, out: office }))).toMatchObject({ work: 600, out: 0 }) // sin horario: todo trabajo
  })

  it('con horario, un día sin tramos (sábado, festivo) no es «sin horario»: la oficina es fuera de casa', () => {
    const office = [{ ...span(10, 20), label: 'Oficina', work: true }]
    expect(totals(timeline({ ...base, out: office, hasSchedule: true }))).toMatchObject({ work: 0, out: 600 })
    expect(totals(timeline({ ...base, out: office, hasSchedule: false }))).toMatchObject({ work: 600, out: 0 })
    // El ordenador de ese día tampoco es trabajo.
    expect(totals(timeline({ ...base, pcActive: [span(10, 12)], hasSchedule: true }))).toMatchObject({ work: 0, computer: 120 })
  })

  it('sin horario el ordenador es «Ordenador» a secas: no se sabe si era trabajo', () => {
    expect(catLabel('computer', false)).toBe('Ordenador')
    expect(catLabel('computer', true)).toBe('Ordenador (no trabajo)')
    expect(catLabel('work', false)).toBe(CAT_LABEL.work)
  })

  it('bloques para la lista: une lo seguido y quita lo muy corto', () => {
    const segs = timeline({
      ...base,
      home: [span(0, 24)],
      screens: [{ ...span(21, 22), label: 'Netflix · A' }, { ...span(22, 23), label: 'YouTube' }, { ...span(15, 15.05), label: 'YouTube' }],
    })
    const b = blocks(segs)
    expect(b.map((s) => s.cat)).toEqual(['home', 'home', 'screen', 'screen', 'home'])
    expect(b.filter((s) => s.cat === 'screen').map((s) => s.label)).toEqual(['Netflix · A', 'YouTube'])
  })

  it('media de varios días y formato', () => {
    const a = totals(timeline({ ...base, sleep: [span(0, 8)] }))
    const b = totals(timeline({ ...base, sleep: [span(0, 6)] }))
    expect(average([a, b]).sleep).toBe(420)
    expect(average([]).sleep).toBeNull()
    expect(fmtDur(45)).toBe('45 min')
    expect(fmtDur(425)).toBe('7 h 05')
  })

  it('la media no cuenta como 0 los días sin dato de una fuente', () => {
    const night = totals(timeline({ ...base, sleep: [span(0, 8)] }))
    const gap = totals(timeline(base)) // noche sin registrar: Dormir 0, pero es un hueco
    const days = [night, night, night, night, night, known(gap, ['sleep'])]
    const avg = average(days)
    expect(avg.sleep).toBe(480)
    expect(avg.unknown).toBe((5 * 960 + 1440) / 6) // lo que sí se sabe se promedia con todos los días
    expect(average([known(gap, ['sleep'])]).sleep).toBeNull() // sin ningún día con dato no hay media
    expect(gap.sleep).toBe(0) // known() no toca los totales del día
  })
})

describe('de las fuentes a la línea', () => {
  const HOME: Place = { id: 'h', name: 'Casa', kind: 'casa', lat: 40.4, lon: -3.7, radius_m: 80, private: false, created_at: '' }
  const GYM: Place = { id: 'g', name: 'Gimnasio', kind: 'gimnasio', lat: 40.42, lon: -3.7, radius_m: 80, private: false, created_at: '' }
  const pt = (t: number, lat: number): Pt => ({ t, lat, lon: -3.7, acc: 10, speed: null, motion: null })
  // En casa de 22:00 de la víspera a 17:00 (un punto cada 10 min) y en el gimnasio de 17:30 a 19:00.
  const points = [
    ...Array.from({ length: 115 }, (_, i) => pt(at(-2) + i * 10 * MIN, 40.4)),
    ...Array.from({ length: 10 }, (_, i) => pt(at(17, 30) + i * 10 * MIN, 40.42)),
  ]
  const src: DaySources = {
    sleep: [{ id: 's', user_id: 'u', date: DATE, bed_at: new Date(at(-1)).toISOString(), wake_at: new Date(at(7)).toISOString(), quality: null, note: null, updated_at: '' }],
    workouts: [{ kind: 'strength', title: null, started_at: new Date(at(17, 40)).toISOString(), duration_min: 60 }],
    points,
    places: [HOME, GYM],
    pc: [
      { kind: 'active', start: at(9), end: at(13) },
      { kind: 'media', start: at(15), end: at(16) },
    ],
    netflix: [
      { started_at: new Date(at(22)).toISOString(), timed: true, duration_s: 3000, title: 'Cap. 1', show: 'Serie', profile: null, device: null } as never,
      { started_at: new Date(at(12)).toISOString(), timed: false, duration_s: null, title: 'Sin hora', show: null, profile: null, device: null } as never,
    ],
    youtube: [{ t: at(14), s: 600, watched_at: '', video_id: 'v', title: null, channel: null, music: false, duration: 600, category: null }],
    steam: [{ appid: 7, at: new Date(at(21)).toISOString(), minutes: 45 }],
    games: new Map([[7, 'Juego']]),
    work: [{ start: at(9), end: at(14) }],
  }

  it('monta sueño, sitios, pantallas y trabajo de un día', () => {
    const segs = timeline(buildDay(DATE, src))
    const t = totals(segs)
    expect(t.sleep).toBe(420) // la noche empezó la víspera: solo cuenta lo de este día
    expect(t.work).toBe(240)
    expect(t.training).toBe(60)
    expect(t.screen).toBe(60 + 50 + 10 + 45) // vídeo en el PC, Netflix, YouTube y Steam
    expect(t.out).toBeGreaterThan(20) // gimnasio, fuera del entreno
    expect(t.home).toBe(290) // de 7 a 17 menos trabajo y pantallas
    const labels = segs.map((s) => s.label)
    expect(labels).toContain('Netflix · Serie')
    expect(labels).toContain('Steam · Juego')
    expect(labels).toContain('Gimnasio')
    expect(labels).toContain('Fuerza')
    expect(labels).not.toContain('Netflix · Sin hora') // visionado sin hora: no se puede colocar
  })

  it('un silencio de la ubicación entre dos sitios no es un trayecto de horas', () => {
    const OFFICE: Place = { id: 'o', name: 'Oficina', kind: 'trabajo', lat: 40.45, lon: -3.7, radius_m: 80, private: false, created_at: '' }
    // En la oficina de 09:00 a 13:00; el móvil se apaga y vuelve a enviar a las 21:00 ya en casa, a unos 5,5 km.
    const gapPoints = [
      ...Array.from({ length: 25 }, (_, i) => pt(at(9) + i * 10 * MIN, 40.45)),
      ...Array.from({ length: 13 }, (_, i) => pt(at(21) + i * 10 * MIN, 40.4)),
    ]
    const day = buildDay(DATE, { ...src, sleep: [], workouts: [], netflix: [], youtube: [], steam: [], work: [], points: gapPoints, places: [HOME, OFFICE], pc: [{ kind: 'active', start: at(15), end: at(17) }] })
    expect(day.moves).toEqual([])
    const t = totals(timeline(day))
    expect(t.move).toBe(0)
    expect(t.computer).toBe(120) // el ordenador de esas horas sigue contando
    expect(t.unknown).toBe(9 * 60 + 6 * 60 + 60) // 00-09, 13-21 menos el ordenador y 23-24: huecos, no viaje
  })

  it('un trayecto con puntos seguidos se mantiene; solo se parte en el silencio', () => {
    // Sale de casa a las 10:00, anda 20 min hacia el norte (un punto por minuto), silencio de 3 h y llega al gimnasio.
    const walk = [
      ...Array.from({ length: 13 }, (_, i) => pt(at(8) + i * 10 * MIN, 40.4)),
      ...Array.from({ length: 20 }, (_, i) => pt(at(10, 1) + i * MIN, 40.4 + (i + 1) * 0.0005)),
      ...Array.from({ length: 7 }, (_, i) => pt(at(13, 30) + i * 10 * MIN, 40.42)),
    ]
    const day = buildDay(DATE, { ...src, points: walk })
    expect(day.moves).toHaveLength(1)
    expect(day.moves[0].from).toBeLessThanOrEqual(at(10, 1))
    expect(day.moves[0].to).toBe(at(10, 20))
  })

  it('qué fuentes faltan un día: sueño (las dos noches que lo tocan) y ubicación', () => {
    const log = (date: string) => ({ ...src.sleep[0], id: date, date })
    expect(missingCats(DATE, { sleep: [log(DATE), log(addDays(DATE, 1))], points })).toEqual([])
    expect(missingCats(DATE, { sleep: [log(DATE)], points })).toEqual(['sleep']) // falta la noche que empieza ese día
    expect(missingCats(DATE, { sleep: [{ ...log(DATE), bed_at: null }, log(addDays(DATE, 1))], points })).toEqual(['sleep'])
    expect(missingCats(DATE, { sleep: [log(DATE), log(addDays(DATE, 1))], points: [pt(at(-5), 40.4), pt(at(30), 40.4)] })).toEqual(['move', 'out', 'home'])
  })

  it('el día dura lo que dura de verdad (cambio de hora)', () => {
    expect(dayEnd(DATE) - dayStart(DATE)).toBe(24 * H)
    expect(dayEnd('2026-10-25')).toBe(dayStart('2026-10-26'))
    const d = buildDay('2026-10-25', { ...src, points: [], sleep: [], workouts: [], pc: [], netflix: [], youtube: [], steam: [], work: [] })
    expect(d.end).toBe(dayStart('2026-10-26'))
  })
})
