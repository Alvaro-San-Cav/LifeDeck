import { describe, expect, it } from 'vitest'
import { byYear, forgotten, habits, topAlbums, weekHour } from './extended'
import type { Play } from './types'

const MIN = 60_000
/** Reproducción que termina a esa hora local con `min` minutos escuchados. */
const play = (local: string, artist: string, track: string, min = 3, album: string | null = 'A'): Play => ({
  played_at: new Date(new Date(local).getTime() + min * MIN).toISOString(),
  track_id: null,
  track,
  artist,
  album,
  duration_ms: null,
  ms_played: min * MIN,
  context: null,
  source: 'import',
})

describe('métricas extendidas', () => {
  const plays = [
    play('2026-11-10T10:00', 'X', 'uno'),
    play('2026-11-11T10:00', 'X', 'uno'),
    play('2026-11-11T11:00', 'X', 'uno'),
    play('2026-11-11T12:00', 'X', 'uno', 10),
    play('2026-11-12T10:00', 'Y', 'dos', 0.2),
    play('2026-11-14T10:00', 'Y', 'dos'),
  ]

  it('racha, día récord, repetición y saltos', () => {
    const h = habits(plays)
    expect(h.streak).toEqual({ days: 3, from: '2026-11-10', to: '2026-11-12' })
    expect(h.record).toMatchObject({ date: '2026-11-11', top: 'uno · X' })
    expect(h.loop).toMatchObject({ track: 'uno', plays: 3, date: '2026-11-11' })
    expect(h.skipPct).toBeNull() // menos de 20 medidas
    expect(h.top10Pct).toBe(100)
  })

  it('semana × hora', () => {
    const g = weekHour([play('2026-11-16T22:00', 'X', 'a', 15)]) // lunes
    expect(g[0][22]).toBe(15)
  })

  it('álbumes', () => {
    expect(topAlbums([play('2026-11-10T10:00', 'X', 'a', 3, 'Disco'), play('2026-11-10T11:00', 'X', 'b', 3, null)])).toEqual([
      { name: 'Disco', artist: 'X', ms: 3 * MIN, plays: 1 },
    ])
  })

  it('por año, con artistas nuevos de ese año', () => {
    const rows = byYear([play('2025-03-01T10:00', 'X', 'a'), play('2026-03-01T10:00', 'X', 'a'), play('2026-03-02T10:00', 'Z', 'b', 10)])
    expect(rows.map((r) => r.year)).toEqual([2026, 2025])
    expect(rows[0]).toMatchObject({ artists: 2, newArtists: 1, topArtist: 'Z' })
    expect(rows[1]).toMatchObject({ newArtists: 1, topArtist: 'X' })
  })

  it('artistas olvidados', () => {
    const all = [play('2020-01-01T10:00', 'Viejo', 'a', 400), play('2026-11-01T10:00', 'Viejo2', 'b', 400)]
    expect(forgotten(all, '2026-11-17', 8, 10 * MIN).map((f) => f.name)).toEqual(['Viejo'])
  })
})
