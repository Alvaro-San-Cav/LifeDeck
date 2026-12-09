import { describe, expect, it } from 'vitest'
import { avgActive, byDay, dayBands, dayStart, fmtAgo, fmtDur, lastSeen, lastUseNight, longestBlock, measuredFrom, minutesPastBed, msBetween, activeShare, type PcKind, type PcSession } from './logic'

const H = 3_600_000
const MIN = 60_000
const day = new Date(2026, 10, 19).getTime()
const s = (kind: PcKind, fromH: number, toH: number): PcSession => ({ kind, start: day + fromH * H, end: day + toH * H })

describe('uso del ordenador', () => {
  it('medianoche local', () => {
    expect(dayStart('2026-11-19')).toBe(day)
  })

  it('suma solo lo que cae dentro del rango y del tipo', () => {
    const list = [s('active', 9, 11), s('active', 23, 25), s('media', 21, 22), s('on', 8, 26)]
    expect(msBetween(list, 'active', day, day + 24 * H)).toBe(3 * H)
    expect(msBetween(list, 'active', day + 24 * H, day + 48 * H)).toBe(1 * H)
    expect(msBetween(list, 'media', day, day + 24 * H)).toBe(1 * H)
    expect(msBetween(list, 'on', day, day + 24 * H)).toBe(16 * H)
    expect(msBetween([], 'on', day, day + 24 * H)).toBe(0)
  })

  it('totales por día: un tramo que cruza la medianoche se reparte', () => {
    const days = byDay([s('active', 9, 11), s('active', 23, 25), s('on', 8, 26)], '2026-11-20', 3)
    expect(days.every((d) => !d.measured || d.date === '2026-11-20')).toBe(true)
    expect(days.map((d) => [d.date, d.active / H, d.on / H])).toEqual([
      ['2026-11-18', 0, 0],
      ['2026-11-19', 3, 16],
      ['2026-11-20', 1, 2],
    ])
  })

  it('histórico de encendido sin medición de uso: no se lee como «no lo usaste»', () => {
    // Encendido tres días (histórico de Windows); el agente empieza a medir el segundo día a las 12:00.
    const list = [s('on', -15, -2), s('on', 8, 22), s('active', 12, 14), s('on', 32, 46), s('active', 33, 38)]
    expect(measuredFrom(list)).toBe(day + 12 * H)
    expect(measuredFrom([s('on', 8, 22)])).toBeNull()
    const days = byDay(list, '2026-11-20', 3)
    // Solo el último día cae entero dentro de lo medido.
    expect(days.map((d) => d.measured)).toEqual([false, false, true])
    // % en uso del día a medias: 2 h de uso sobre las 10 h encendido DESDE que se mide (no sobre las 14).
    expect(activeShare(list, day, day + 24 * H)).toBeCloseTo(0.2)
    expect(activeShare(list, day + 24 * H, day + 48 * H)).toBeCloseTo(5 / 14)
    // Antes de medir no hay porcentaje, y sin medición tampoco.
    expect(activeShare(list, day - 24 * H, day)).toBeNull()
    expect(activeShare([s('on', 8, 22)], day, day + 24 * H)).toBeNull()
    // La media ignora los días sin medir y el día de hoy, que va a medias.
    expect(avgActive(days, '2026-11-21')).toEqual({ avg: 5 * H, n: 1 })
    expect(avgActive(days, '2026-11-20')).toBeNull()
  })

  it('bloque más largo, recortado al día', () => {
    const list = [s('active', 9, 10), s('active', 15, 18.5), s('active', 22, 27), s('on', 0, 30)]
    expect(longestBlock(list, day, day + 24 * H)).toBe(3.5 * H)
    expect(longestBlock([], day, day + 24 * H)).toBe(0)
  })

  it('último uso de la noche: cuenta usar y ver, no estar encendido', () => {
    const list = [s('active', 20, 23.5), s('media', 23.6, 24.75), s('on', 8, 32)]
    expect(lastUseNight(list, '2026-11-19')).toBe(day + 24.75 * H)
    // Pasadas las 05:00 ya no es «anoche».
    expect(lastUseNight([s('active', 22, 31)], '2026-11-19')).toBe(day + 29 * H)
    expect(lastUseNight([s('active', 9, 17), s('on', 8, 32)], '2026-11-19')).toBeNull()
  })

  it('minutos pasada la hora de acostarse', () => {
    expect(minutesPastBed(day + 24.75 * H, '2026-11-19', '23:30')).toBe(75)
    expect(minutesPastBed(day + 23 * H, '2026-11-19', '23:30')).toBe(-30)
    // Objetivo de madrugada: pertenece a la misma noche.
    expect(minutesPastBed(day + 24.75 * H, '2026-11-19', '00:30')).toBe(15)
  })

  it('último dato y franjas del día', () => {
    expect(lastSeen([s('on', 8, 12), s('active', 9, 11)])).toBe(day + 12 * H)
    expect(lastSeen([])).toBeNull()
    const bands = dayBands([s('active', 6, 12), s('on', 0, 36), s('media', 30, 31)], '2026-11-19')
    expect(bands).toEqual([
      { kind: 'on', x: 0, w: 1 },
      { kind: 'active', x: 0.25, w: 0.25 },
    ])
  })

  it('formato', () => {
    expect(fmtDur(25 * MIN)).toBe('25 min')
    expect(fmtDur(2 * H)).toBe('2 h')
    expect(fmtDur(3 * H + 12 * MIN)).toBe('3 h 12 min')
    expect(fmtAgo(day - MIN, day)).toBe('ahora mismo')
    expect(fmtAgo(day - 25 * MIN, day)).toBe('hace 25 min')
    expect(fmtAgo(day - 3 * H, day)).toBe('hace 3 h')
    expect(fmtAgo(day - 72 * H, day)).toBe('hace 3 días')
  })
})
