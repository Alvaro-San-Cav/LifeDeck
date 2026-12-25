import { describe, expect, it } from 'vitest'
import { crossFormat, inheritFromTwins, mergeFiles, parseSpotifyExport, syncTwins } from './history'
import type { Play } from './types'

describe('syncTwins', () => {
  const imp = (played_at: string, track: string, track_id: string | null = null): Play => ({
    played_at, track_id, track, artist: 'A', album: null, duration_ms: null, ms_played: 180000, context: null, source: 'import',
  })
  const api = (id: number, played_at: string, track: string, track_id: string | null = null) => ({ id, played_at, track_id, track })

  it('la fila de la sync (con milisegundos) es gemela de la importada (al segundo o al minuto)', () => {
    const imported = [
      imp('2026-10-03T18:23:41.000Z', 'Song A', 'idA'), // historial ampliado: al segundo
      imp('2026-10-03T18:30:00.000Z', 'Song B'), // datos de la cuenta: al minuto y sin id
    ]
    const synced = [
      api(1, '2026-10-03T18:23:41.912Z', 'Song A', 'idA'),
      api(2, '2026-10-03T18:30:47.120Z', 'song b', 'idB'), // sin id en la exportación: por título
      api(3, '2026-10-03T18:40:02.500Z', 'Song C', 'idC'), // la exportación no la trae: se queda
      api(4, '2026-10-04T09:00:00.300Z', 'Song A', 'idA'), // la misma canción otro día: se queda
    ]
    expect(syncTwins(synced, imported).map((r) => r.id)).toEqual([1, 2])
  })

  it('si played_at es idéntico no hay gemela: el upsert ignoró la importada y esa fila es la única', () => {
    expect(syncTwins([api(1, '2026-10-03T18:23:41.000Z', 'Song A', 'idA')], [imp('2026-10-03T18:23:41.000Z', 'Song A', 'idA')])).toEqual([])
    expect(syncTwins([], [imp('2026-10-03T18:23:41.000Z', 'Song A', 'idA')])).toEqual([])
  })
})

describe('inheritFromTwins', () => {
  const imp = (played_at: string, track: string, track_id: string | null = null, album: string | null = null): Play => ({
    played_at, track_id, track, artist: 'A', album, duration_ms: null, ms_played: 180000, context: null, source: 'import',
  })
  const api = (played_at: string, track: string, track_id: string | null, album: string | null = 'Álbum', context: string | null = 'playlist') => ({
    played_at, track_id, track, album, duration_ms: 200000, context,
  })

  it('«Datos de la cuenta» (sin id ni álbum) hereda id, álbum, duración y contexto de su gemela', () => {
    const imported = [
      imp('2026-10-03T18:30:00.000Z', 'Song B'), // al minuto y sin id: gemela por título
      imp('2026-10-03T18:50:00.000Z', 'Song D'), // sin gemela: se queda como venía
    ]
    const synced = [
      api('2026-10-03T18:30:47.120Z', 'song b', 'idB', 'Álbum B', 'spotify:playlist:x'),
      api('2026-10-04T09:00:00.300Z', 'Song B', 'idB2', 'Otro'), // la misma canción otro día: no es gemela
      api('2026-10-03T18:40:02.500Z', 'Song C', 'idC'),
    ]
    const out = inheritFromTwins(imported, synced)
    expect(out[0]).toEqual({ ...imported[0], track_id: 'idB', album: 'Álbum B', duration_ms: 200000, context: 'spotify:playlist:x' })
    expect(out[0].ms_played).toBe(180000) // lo escuchado de verdad sigue siendo el de la exportación
    expect(out[1]).toBe(imported[1])
    // La fila que syncTwins va a borrar es la que ha dejado su dato.
    expect(syncTwins(synced.map((s, i) => ({ ...s, id: i })), imported).map((r) => r.id)).toEqual([0])
  })

  it('no pisa lo que la exportación ya trae (historial ampliado: id y álbum propios)', () => {
    const p = imp('2026-10-03T18:23:41.000Z', 'Song A', 'idA', 'Album X')
    const [out] = inheritFromTwins([p], [api('2026-10-03T18:23:41.912Z', 'Song A', 'idA', 'Album X (Deluxe)', 'spotify:album:y')])
    expect(out).toEqual({ ...p, duration_ms: 200000, context: 'spotify:album:y' })
  })

  it('con varias candidatas hereda de la más cercana; si played_at es idéntico no hay gemela', () => {
    const p = imp('2026-10-03T18:30:00.000Z', 'Song B')
    const [out] = inheritFromTwins([p], [api('2026-10-03T18:29:00.000Z', 'Song B', 'lejos'), api('2026-10-03T18:30:20.000Z', 'Song B', 'cerca')])
    expect(out.track_id).toBe('cerca')
    // Idéntico: el upsert ignora la importada y la fila de la sync (que no se borra) ya tiene su dato.
    expect(inheritFromTwins([p], [api('2026-10-03T18:30:00.000Z', 'Song B', 'idB')])[0]).toBe(p)
    expect(inheritFromTwins([p], [api('2026-10-03T18:31:30.001Z', 'Song B', 'idB')])[0]).toBe(p) // a más de TWIN_MS
    expect(inheritFromTwins([p], [])).toEqual([p])
  })
})

describe('parseSpotifyExport', () => {
  it('historial ampliado: canciones, id, salta podcasts y saltos <5 s, sin duplicados', () => {
    const r = parseSpotifyExport(
      JSON.stringify([
        {
          ts: '2025-01-10T21:00:00Z',
          ms_played: 180000,
          master_metadata_track_name: 'Song A',
          master_metadata_album_artist_name: 'Artist 1',
          master_metadata_album_album_name: 'Album X',
          spotify_track_uri: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC',
        },
        { ts: '2025-01-10T21:00:00Z', ms_played: 180000, master_metadata_track_name: 'Song A', master_metadata_album_artist_name: 'Artist 1' },
        { ts: '2025-01-10T21:05:00Z', ms_played: 2000, master_metadata_track_name: 'Skip', master_metadata_album_artist_name: 'Artist 1' },
        { ts: '2025-01-10T22:00:00Z', ms_played: 900000, master_metadata_track_name: null, episode_name: 'Podcast' },
      ]),
    )
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.kind).toBe('extended')
    expect(r.plays).toHaveLength(1)
    expect(r.plays[0]).toEqual({
      played_at: '2025-01-10T21:00:00.000Z',
      track_id: '4uLU6hMCjMI75M1A2tKUQC',
      track: 'Song A',
      artist: 'Artist 1',
      album: 'Album X',
      duration_ms: null,
      ms_played: 180000,
      context: null,
      source: 'import',
    })
    expect(r.skipped).toBe(3)
  })

  it('datos de la cuenta: endTime UTC, sin id', () => {
    const r = parseSpotifyExport(
      JSON.stringify([
        { endTime: '2025-03-01 08:15', artistName: 'B', trackName: 'Two', msPlayed: 200000 },
        { endTime: '2025-03-01 08:20', artistName: 'Unknown', trackName: '', msPlayed: 200000 },
      ]),
    )
    expect(r.ok && r.kind).toBe('account')
    if (!r.ok) return
    expect(r.plays).toEqual([
      { played_at: '2025-03-01T08:15:00.000Z', track_id: null, track: 'Two', artist: 'B', album: null, duration_ms: null, ms_played: 200000, context: null, source: 'import' },
    ])
    expect(r.skipped).toBe(1)
  })

  it('errores', () => {
    expect(parseSpotifyExport('{no')).toEqual({ ok: false, error: 'json' })
    expect(parseSpotifyExport('{"a":1}')).toEqual({ ok: false, error: 'format' })
    expect(parseSpotifyExport('[]')).toEqual({ ok: false, error: 'empty' })
    expect(parseSpotifyExport('[{"foo":1}]')).toEqual({ ok: false, error: 'format' })
    expect(parseSpotifyExport('[{"endTime":"2025-03-01 08:15","artistName":"B","trackName":"T","msPlayed":10}]')).toEqual({ ok: false, error: 'empty' })
  })

  it('trunca textos largos', () => {
    const r = parseSpotifyExport(JSON.stringify([{ endTime: '2025-03-01 08:15', artistName: 'B', trackName: 'x'.repeat(500), msPlayed: 9000 }]))
    expect(r.ok && r.plays[0].track.length).toBe(300)
  })

  it('mergeFiles junta, quita duplicados y ordena', () => {
    const a = parseSpotifyExport(JSON.stringify([{ endTime: '2025-03-02 08:15', artistName: 'B', trackName: 'T', msPlayed: 9000 }]))
    const b = parseSpotifyExport(
      JSON.stringify([
        { endTime: '2025-03-01 08:15', artistName: 'B', trackName: 'T', msPlayed: 9000 },
        { endTime: '2025-03-02 08:15', artistName: 'B', trackName: 'T', msPlayed: 9000 },
      ]),
    )
    expect(mergeFiles([a, b, { ok: false, error: 'json' }]).map((p) => p.played_at)).toEqual(['2025-03-01T08:15:00.000Z', '2025-03-02T08:15:00.000Z'])
  })
})

describe('la misma escucha en los dos formatos', () => {
  const account = (hhmm: string, track = 'Song A') => ({ endTime: `2026-10-03 ${hhmm}`, artistName: 'A', trackName: track, msPlayed: 200000 })
  const extended = (time: string, track = 'Song A') => ({
    ts: `2026-10-03T${time}Z`,
    ms_played: 200000,
    master_metadata_track_name: track,
    master_metadata_album_artist_name: 'A',
    master_metadata_album_album_name: 'Alb',
    spotify_track_uri: 'spotify:track:abcdefghijklmnop',
  })
  const parse = (rows: unknown[]) => parseSpotifyExport(JSON.stringify(rows))
  const plays = (rows: unknown[]) => mergeFiles([parse(rows)])
  const acc = [account('18:23'), account('20:00', 'Solo en cuenta')]
  const ext = [extended('18:23:41')]

  it('importados a la vez cuenta una, la del historial ampliado', () => {
    expect(mergeFiles([parse(acc), parse(ext)]).map((p) => p.played_at)).toEqual(['2026-10-03T18:23:41.000Z', '2026-10-03T20:00:00.000Z'])
  })
  it('el ampliado sustituye a los de la cuenta ya guardados', () => {
    const r = crossFormat(plays(ext), plays(acc))
    expect(r.plays).toHaveLength(1)
    expect(r.replaced.map((p) => p.played_at)).toEqual(['2026-10-03T18:23:00.000Z'])
  })
  it('los de la cuenta no se guardan si el ampliado ya está', () => {
    const r = crossFormat(plays(acc), plays(ext))
    expect(r.plays.map((p) => p.track)).toEqual(['Solo en cuenta'])
    expect(r.replaced).toEqual([])
  })
  it('volver a importar lo mismo no borra nada', () => {
    for (const rows of [acc, ext]) expect(crossFormat(plays(rows), plays(rows)).replaced).toEqual([])
  })
})
