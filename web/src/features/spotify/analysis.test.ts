import { describe, expect, it } from 'vitest'
import type { SleepLog } from '../sleep/types'
import type { Workout } from '../../types/db'
import { dailyMinutes, fmtMinutes, historyEnd, hourly, inRange, nightLink, playedMs, runRange, runSoundtrack, summary, topArtists, topTracks } from './analysis'
import type { Play } from './types'

/** ISO del instante local y-m-d h:mi (estable en cualquier zona horaria). */
const at = (y: number, m: number, d: number, h: number, mi = 0) => new Date(y, m - 1, d, h, mi).toISOString()
const play = (end: string, ms: number, artist = 'A', track = 'T', id: string | null = null): Play => ({
  played_at: end,
  track_id: id,
  track,
  artist,
  album: null,
  duration_ms: null,
  ms_played: ms,
  context: null,
  source: 'import',
})
const MIN = 60_000

describe('tiempos y rankings', () => {
  const plays = [
    play(at(2026, 11, 10, 9, 5), 5 * MIN, 'Rosalía', 'Malamente', 'id1'),
    play(at(2026, 11, 10, 9, 10), 5 * MIN, 'Rosalía', 'Malamente', 'id1'),
    play(at(2026, 11, 11, 22, 3), 3 * MIN, 'Bad Bunny', 'Tití'),
    play(at(2026, 11, 11, 22, 30), 60 * MIN, 'rosalía', 'Saoko'),
  ]
  it('playedMs con tope de 20 min y fallback a duración', () => {
    expect(playedMs(plays[3])).toBe(20 * MIN)
    expect(playedMs({ ...plays[0], ms_played: null, duration_ms: 200000 })).toBe(200000)
    expect(playedMs({ ...plays[0], ms_played: null })).toBe(0)
  })
  it('minutos por día y por hora de inicio', () => {
    expect(dailyMinutes(plays, '2026-11-11', 3)).toEqual([
      { date: '2026-11-09', min: 0 },
      { date: '2026-11-10', min: 10 },
      { date: '2026-11-11', min: 23 },
    ])
    const h = hourly(plays)
    expect(h[9]).toBe(10)
    expect(h[22]).toBe(23)
    expect(h).toHaveLength(24)
  })
  it('top artistas (sin distinguir mayúsculas) y canciones', () => {
    expect(topArtists(plays, 2)).toEqual([
      { name: 'Rosalía', ms: 30 * MIN, plays: 3 },
      { name: 'Bad Bunny', ms: 3 * MIN, plays: 1 },
    ])
    expect(topTracks(plays, 1)).toEqual([{ name: 'Saoko', artist: 'rosalía', ms: 20 * MIN, plays: 1 }])
  })
  it('resumen y rango', () => {
    expect(summary(plays)).toEqual({ ms: 33 * MIN, plays: 4, tracks: 3, artists: 2, activeDays: 2, avgPerActiveDayMin: 17 })
    expect(inRange(plays, '2026-11-11', '2026-11-11')).toHaveLength(2)
    expect(summary([])).toMatchObject({ plays: 0, avgPerActiveDayMin: 0 })
  })
  it('formato', () => {
    expect(fmtMinutes(45)).toBe('45 min')
    expect(fmtMinutes(200)).toBe('3 h 20 min')
  })
})

describe('nightLink', () => {
  const log = (date: string, bed: string, wake: string): SleepLog =>
    ({ id: date, user_id: 'u', date, bed_at: bed, wake_at: wake, quality: null, note: null, updated_at: '' }) as SleepLog
  it('compara noches con música tarde frente a sin ella', () => {
    const plays: Play[] = []
    const logs: SleepLog[] = []
    // Noches 2..9: las pares con 30 min de música a las 23:30 (objetivo 23:30); te acuestas a la 01:00, si no a las 23:45.
    for (let d = 1; d <= 10; d++) plays.push(play(at(2026, 10, d, 12), 3 * MIN)) // rango del historial
    for (let d = 2; d <= 9; d++) {
      const late = d % 2 === 0
      if (late) plays.push(play(at(2026, 10, d - 1, 23, 50), 30 * MIN))
      const bed = late ? at(2026, 10, d, 1) : at(2026, 10, d - 1, 23, 45)
      logs.push(log(`2026-10-${String(d).padStart(2, '0')}`, bed, at(2026, 10, d, 8)))
    }
    const r = nightLink(plays, logs, '23:30')!
    expect(r.withN).toBe(4)
    expect(r.withoutN).toBe(4)
    expect(r.nights).toBe(8)
    expect(r.diffMin).toBe(75)
    expect(r.sleepWithoutMin! - r.sleepWithMin!).toBe(Math.round(75 * 0.9))
  })
  it('null con pocos datos', () => {
    expect(nightLink([], [], '23:30')).toBeNull()
    expect(nightLink([play(at(2026, 10, 1, 12), MIN)], [], '23:30')).toBeNull()
  })
  it('aguanta el historial entero («Todo»): cientos de miles de reproducciones sin desbordar la pila', () => {
    const p = play(at(2026, 10, 1, 12), MIN)
    const many = Array.from({ length: 200_000 }, () => p)
    expect(() => nightLink(many, [], '23:30')).not.toThrow()
    expect(nightLink(many, [], '23:30')).toBeNull()
  })
})

describe('runSoundtrack', () => {
  const run = (id: string, start: string, min: number, km: number): Workout =>
    ({
      id, user_id: 'u', kind: 'run', source: 'garmin', external_id: null, title: null, started_at: start,
      duration_min: min, distance_km: km, avg_hr: null, max_hr: null, calories: null, rpe: null, note: null, data: {}, created_at: '',
    }) as Workout
  it('marca carreras con música (≥50 % solapado) y compara ritmos', () => {
    const w1 = run('r1', at(2026, 11, 1, 8), 30, 6) // 5:00/km, con música
    const w2 = run('r2', at(2026, 11, 2, 8), 30, 5) // 6:00/km, sin música
    const plays = [
      play(at(2026, 11, 1, 8, 10), 10 * MIN, 'Eminem'),
      play(at(2026, 11, 1, 8, 20), 10 * MIN, 'Eminem'),
      play(at(2026, 11, 2, 8, 5), 5 * MIN, 'Queen'), // solo 5 de 30 min
    ]
    const r = runSoundtrack(plays, [w1, w2])
    expect(r.withMusic).toEqual({ n: 1, paceSKm: 300 })
    expect(r.without).toEqual({ n: 1, paceSKm: 360 })
    expect(r.runs.map((x) => [x.workoutId, x.minutes, x.topArtist, x.tracks])).toEqual([
      ['r2', 5, 'Queen', 1],
      ['r1', 20, 'Eminem', 2],
    ])
    expect(r.topArtists[0].name).toBe('Eminem')
  })
  it('las carreras fuera del tramo con reproducciones no cuentan como «sin música»', () => {
    const plays = [
      play(at(2026, 11, 1, 8, 10), 10 * MIN, 'Eminem'),
      play(at(2026, 11, 1, 8, 20), 10 * MIN, 'Eminem'),
      play(at(2026, 11, 3, 20), 3 * MIN, 'Queen'),
    ]
    const r = runSoundtrack(plays, [
      run('antes', at(2026, 8, 1, 8), 30, 5), // meses antes de la primera reproducción: sin dato
      run('con', at(2026, 11, 1, 8), 30, 6),
      run('sin', at(2026, 11, 2, 8), 30, 5), // dentro del tramo y en silencio: esta sí es «sin música»
      run('despues', at(2026, 11, 20, 8), 30, 5), // después de la última reproducción: sin dato
    ])
    expect(r.withMusic).toEqual({ n: 1, paceSKm: 300 })
    expect(r.without).toEqual({ n: 1, paceSKm: 360 })
    expect(runSoundtrack([], [run('x', at(2026, 11, 2, 8), 30, 5)]).without).toEqual({ n: 0, paceSKm: null })
  })
  it('con un tramo explícito manda el tramo, no las reproducciones que se le pasan', () => {
    // Periodo del 1 al 7 de noviembre con la primera canción el día 3: la carrera en silencio del día 2 cuenta.
    const plays = [play(at(2026, 11, 3, 8, 10), 10 * MIN), play(at(2026, 11, 3, 8, 20), 10 * MIN)]
    const ws = [run('sin', at(2026, 11, 2, 8), 30, 5), run('con', at(2026, 11, 3, 8), 30, 6), run('vieja', at(2026, 10, 20, 8), 30, 5)]
    const range = runRange('2026-11-01', '2026-11-07', at(2026, 1, 1, 12), at(2026, 11, 30, 12))!
    expect(range).toEqual({ from: new Date(2026, 10, 1).getTime(), to: new Date(2026, 10, 8).getTime() })
    const r = runSoundtrack(plays, ws, range)
    expect(r.withMusic.n).toBe(1)
    expect(r.without).toEqual({ n: 1, paceSKm: 360 })
  })
  it('runRange recorta el periodo al historial guardado', () => {
    expect(runRange('2026-11-01', '2026-11-07', null, null)).toBeNull()
    // Historial del 3 (primera canción, que pudo empezar hasta 20 min antes) al 5 de noviembre.
    expect(runRange('2026-11-01', '2026-11-07', at(2026, 11, 3, 9), at(2026, 11, 5, 22))).toEqual({
      from: new Date(2026, 10, 3, 8, 40).getTime(),
      to: new Date(2026, 10, 5, 22).getTime(),
    })
  })
  it('historyEnd: con la cuenta conectada el dato llega hasta la última sync', () => {
    const last = at(2026, 11, 23, 20)
    expect(historyEnd(last, at(2026, 11, 26, 10))).toBe(at(2026, 11, 26, 10))
    expect(historyEnd(last, null)).toBe(last) // sin conexión (solo importación)
    expect(historyEnd(last, at(2026, 11, 20, 10))).toBe(last) // sync anterior a la última canción guardada
    expect(historyEnd(last, 'ayer')).toBe(last) // fecha ilegible
    expect(historyEnd(null, at(2026, 11, 26, 10))).toBeNull() // sin reproducciones no hay historial
  })
  it('las carreras en silencio posteriores a la última canción cuentan si la sync las cubre', () => {
    // Última canción el 23-nov a las 20:00; una carrera con música el 22 y dos en silencio el 24 y el 25.
    const first = at(2026, 1, 1, 12)
    const last = at(2026, 11, 23, 20)
    const plays = [play(at(2026, 11, 22, 8, 10), 10 * MIN), play(at(2026, 11, 22, 8, 20), 10 * MIN), play(last, 3 * MIN)]
    const ws = [run('con', at(2026, 11, 22, 8), 30, 6), run('sin1', at(2026, 11, 24, 8), 30, 5), run('sin2', at(2026, 11, 25, 8), 30, 5)]
    const synced = historyEnd(last, at(2026, 11, 26, 9))
    // Conectada y sincronizada el 26 por la mañana: del 23 al 26 hubo silencio de verdad.
    const conectada = runSoundtrack(plays, ws, runRange('2026-11-20', '2026-11-26', first, synced))
    expect(conectada.withMusic).toEqual({ n: 1, paceSKm: 300 })
    expect(conectada.without).toEqual({ n: 2, paceSKm: 360 })
    // Solo importación: después de la última canción no hay dato y no se cuentan.
    const importada = runSoundtrack(plays, ws, runRange('2026-11-20', '2026-11-26', first, historyEnd(last, null)))
    expect(importada.withMusic.n).toBe(1)
    expect(importada.without).toEqual({ n: 0, paceSKm: null })
    // Una carrera posterior a la última sync sigue sin dato.
    const tarde = runSoundtrack(plays, [...ws, run('hoy', at(2026, 11, 26, 18), 30, 5)], runRange('2026-11-20', '2026-11-26', first, synced))
    expect(tarde.without.n).toBe(2)
  })
})
