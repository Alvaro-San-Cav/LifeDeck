import { describe, expect, it } from 'vitest'
import type { Playtime, SteamGame } from './api'
import { agoText, dailyMinutes, fmtHours, hourly, lateMinutes, library, parseTs, playedCount, topGames } from './analysis'

const at = (d: string, h: number) => new Date(`${d}T${String(h).padStart(2, '0')}:00:00`).toISOString()
const rows: Playtime[] = [
  { appid: 1, at: at('2026-11-15', 23), minutes: 60 },
  { appid: 1, at: at('2026-11-16', 2), minutes: 60 },
  { appid: 2, at: at('2026-11-16', 20), minutes: 30 },
]
const game = (appid: number, forever: number): SteamGame => ({ appid, name: `G${appid}`, playtime_forever: forever, playtime_2weeks: 0, img_icon_url: null, last_played: null, manual: false })

describe('steam analysis', () => {
  it('minutos por día según el punto medio de cada tramo', () => {
    expect(dailyMinutes(rows, '2026-11-16', 2)).toEqual([
      { date: '2026-11-15', min: 60 },
      { date: '2026-11-16', min: 90 },
    ])
  })
  it('horas y madrugada', () => {
    const h = hourly(rows)
    expect(h[22] + h[1] + h[19]).toBe(150)
    expect(lateMinutes(rows)).toBe(60)
  })
  it('juegos más jugados', () => {
    expect(topGames(rows, [game(1, 500), game(2, 30)]).map((g) => [g.name, g.min, g.days])).toEqual([
      ['G1', 120, 2],
      ['G2', 30, 1],
    ])
  })
  it('juegos jugados: todos los distintos, no solo los 8 de la lista', () => {
    const many: Playtime[] = Array.from({ length: 14 }, (_, i) => ({ appid: i + 1, at: at('2026-11-16', 20), minutes: 10 + i }))
    expect(topGames(many, [])).toHaveLength(8)
    expect(playedCount(many)).toBe(14)
    // Dos tramos del mismo juego cuentan una vez; un tramo de 0 min no es haber jugado.
    expect(playedCount([...rows, { appid: 9, at: at('2026-11-16', 21), minutes: 0 }])).toBe(2)
  })
  it('biblioteca', () => {
    const l = library([game(1, 500), game(2, 0), game(3, 20)])
    expect(l).toMatchObject({ games: 3, played: 2, unplayed: 1, totalMin: 520 })
    expect(l.top.map((g) => g.appid)).toEqual([1, 3, 2])
  })
  it('timestamps de PostgREST con microsegundos y offset corto (Safari)', () => {
    const ms = Date.parse('2026-11-16T22:00:00.123Z')
    expect(parseTs('2026-11-16T22:00:00.123456+00:00')).toBe(ms)
    expect(parseTs('2026-11-16 22:00:00.123456+00')).toBe(ms)
    expect(parseTs('2026-11-17T00:00:00.123+0200')).toBe(ms)
    expect(parseTs(null)).toBeNaN()
    expect(parseTs('basura')).toBeNaN()
  })
  it('filas con fecha inválida no rompen las cuentas', () => {
    const bad: Playtime[] = [...rows, { appid: 3, at: 'basura', minutes: 99 }]
    const h = hourly(bad)
    expect(h.every(Number.isFinite)).toBe(true)
    expect(h.reduce((a, b) => a + b, 0)).toBe(150)
    expect(lateMinutes(bad)).toBe(60)
    expect(topGames(bad, []).find((g) => g.appid === 3)?.days).toBe(0)
  })
  it('hace cuánto', () => {
    const now = Date.parse('2026-11-16T12:00:00Z')
    expect(agoText(null, now)).toBe('nunca')
    expect(agoText('2026-11-16T11:59:50Z', now)).toBe('ahora')
    expect(agoText('2026-11-16T12:05:00Z', now)).toBe('ahora')
    expect(agoText('2026-11-16T11:45:00.000000+00:00', now)).toBe('hace 15 min')
    expect(agoText('2026-11-16T09:00:00Z', now)).toBe('hace 3 h')
    expect(agoText('2026-11-13T12:00:00Z', now)).toBe('hace 3 días')
  })
  it('formato', () => {
    expect(fmtHours(45)).toBe('45 min')
    expect(fmtHours(125)).toBe('2 h 05 min')
    expect(fmtHours(6000)).toBe('100 h')
  })
})
