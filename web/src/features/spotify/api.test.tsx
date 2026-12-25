import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'

const from = vi.fn()
const rpc = vi.fn()

vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: { from: (t: string) => from(t), rpc: (...a: unknown[]) => rpc(...a) },
}))

import { useArtistHistory, useImportPlays } from './api'
import type { Play } from './types'

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  return { wrapper }
}

beforeEach(() => {
  from.mockReset()
  rpc.mockReset()
})

describe('useImportPlays', () => {
  const imp = (played_at: string, track: string, track_id: string | null): Play => ({
    played_at, track_id, track, artist: 'A', album: null, duration_ms: null, ms_played: 180000, context: null, source: 'import',
  })

  it('tras guardar borra las filas de la sync que eran la misma escucha (played_at con milisegundos)', async () => {
    const calls: [string, ...unknown[]][] = []
    const synced = [
      { id: 11, played_at: '2026-10-03T18:23:41.912Z', track_id: 'idA', track: 'Song A', source: 'api' }, // gemela de la importada
      { id: 12, played_at: '2026-10-03T18:40:02.500Z', track_id: 'idC', track: 'Song C', source: 'api' }, // la exportación no la trae
      { id: 13, played_at: '2026-10-03T18:50:00.000Z', track_id: null, track: 'Song D', source: 'import' }, // «Datos de la cuenta»: la misma escucha, al minuto
    ]
    from.mockImplementation(() => {
      let mode: 'select' | 'delete' | null = null
      const c = {
        upsert: (...a: unknown[]) => (calls.push(['upsert', ...a]), Promise.resolve({ error: null })),
        select: (...a: unknown[]) => ((mode = 'select'), calls.push(['select', ...a]), c),
        delete: () => ((mode = 'delete'), c),
        eq: (...a: unknown[]) => (calls.push(['eq', ...a]), c),
        gte: (...a: unknown[]) => (calls.push(['gte', ...a]), c),
        lte: (...a: unknown[]) => (calls.push(['lte', ...a]), c),
        order: () => c,
        range: () => Promise.resolve({ data: mode === 'select' ? synced : null, error: null }),
        in: (...a: unknown[]) => (calls.push(['delete.in', ...a]), Promise.resolve({ error: null })),
      }
      return c
    })
    const { wrapper } = setup()
    const { result } = renderHook(() => useImportPlays(), { wrapper })
    const plays = [imp('2026-10-03T18:23:41.000Z', 'Song A', 'idA'), imp('2026-10-03T18:50:10.000Z', 'Song D', 'idD')]
    await expect(result.current.mutateAsync({ plays })).resolves.toBe(2)

    const names = calls.map((c) => c[0])
    expect(names.indexOf('upsert')).toBeLessThan(names.indexOf('delete.in')) // se borra después de guardar
    // Tramo importado con margen: la gemela de la última fila tiene milisegundos posteriores.
    expect(calls).toContainEqual(['gte', 'played_at', '2026-10-03T18:22:11.000Z'])
    expect(calls).toContainEqual(['lte', 'played_at', '2026-10-03T18:51:40.000Z'])
    expect(calls.filter((c) => c[0] === 'delete.in')).toEqual([['delete.in', 'id', [11, 13]]])
  })

  it('«Datos de la cuenta»: guarda la importada con el id y el álbum de la gemela que va a borrar', async () => {
    const calls: [string, ...unknown[]][] = []
    const synced = [
      { id: 21, played_at: '2026-10-03T18:30:47.120Z', track_id: 'idB', track: 'Song B', album: 'Álbum B', duration_ms: 200000, context: 'spotify:playlist:x', source: 'api' },
    ]
    from.mockImplementation(() => {
      let mode: 'select' | 'delete' | null = null
      const c = {
        upsert: (...a: unknown[]) => (calls.push(['upsert', ...a]), Promise.resolve({ error: null })),
        select: (...a: unknown[]) => ((mode = 'select'), calls.push(['select', ...a]), c),
        delete: () => ((mode = 'delete'), c),
        eq: () => c,
        gte: () => c,
        lte: () => c,
        order: () => c,
        range: () => Promise.resolve({ data: mode === 'select' ? synced : null, error: null }),
        in: (...a: unknown[]) => (calls.push(['delete.in', ...a]), Promise.resolve({ error: null })),
      }
      return c
    })
    const { wrapper } = setup()
    const { result } = renderHook(() => useImportPlays(), { wrapper })
    // StreamingHistory_music_*.json: al minuto, sin id ni álbum.
    const plays = [imp('2026-10-03T18:30:00.000Z', 'Song B', null), imp('2026-10-03T18:50:00.000Z', 'Song D', null)]
    await expect(result.current.mutateAsync({ plays })).resolves.toBe(2)

    const names = calls.map((c) => c[0])
    // Se leen las filas de la sync antes de guardar (para heredar) y se borran después.
    expect(names.indexOf('select')).toBeLessThan(names.indexOf('upsert'))
    expect(names.indexOf('upsert')).toBeLessThan(names.indexOf('delete.in'))
    expect(calls.find((c) => c[0] === 'select')?.[1]).toBe('id, played_at, track_id, track, album, duration_ms, context, source')
    expect(calls.find((c) => c[0] === 'upsert')?.[1]).toEqual([
      { ...plays[0], track_id: 'idB', album: 'Álbum B', duration_ms: 200000, context: 'spotify:playlist:x' },
      plays[1],
    ])
    expect(calls.filter((c) => c[0] === 'delete.in')).toEqual([['delete.in', 'id', [21]]])
  })
})

describe('useArtistHistory', () => {
  it('pagina la RPC: con más de 1000 artistas en el periodo los trae todos', async () => {
    const row = (i: number) => ({ artist: `artista ${String(i).padStart(4, '0')}`, first_at: '2026-01-01T00:00:00Z', last_before: null, total_ms: '60000', in_ms: '60000' })
    const all = Array.from({ length: 1005 }, (_, i) => row(i))
    const order = vi.fn()
    rpc.mockImplementation(() => {
      const c = {
        order: (...a: unknown[]) => (order(...a), c),
        range: (a: number, b: number) => Promise.resolve({ data: all.slice(a, b + 1), error: null }),
      }
      return c
    })
    const { wrapper } = setup()
    const { result } = renderHook(() => useArtistHistory('2026-01-01T00:00:00.000Z', '2026-11-26T00:00:00.000Z'), { wrapper })
    await waitFor(() => expect(result.current.data).toBeDefined())
    expect(result.current.data).toHaveLength(1005)
    expect(result.current.data?.[1004]).toMatchObject({ artist: 'artista 1004', total_ms: 60000, in_ms: 60000 })
    expect(rpc).toHaveBeenCalledTimes(2)
    expect(rpc).toHaveBeenCalledWith('spotify_artist_history', { p_from: '2026-01-01T00:00:00.000Z', p_to: '2026-11-26T00:00:00.000Z' })
    expect(order).toHaveBeenCalledWith('artist') // orden estable: sin él las páginas se solaparían
  })
})
