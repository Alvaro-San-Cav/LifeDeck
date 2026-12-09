import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Play } from './types'

const m = vi.hoisted(() => ({
  status: { data: undefined as unknown, isError: false },
  summary: { data: undefined as unknown },
  plays: { data: undefined as unknown, isError: false },
  workouts: { data: undefined as unknown },
  mut: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false, isError: false, error: null }),
}))

vi.mock('./api', () => ({
  useSpotifyStatus: () => m.status,
  useSpotifySummary: () => m.summary,
  useSpotifyPlays: () => m.plays,
  useArtistHistory: () => ({ data: undefined }),
  useSameWindow: () => ({ data: undefined }),
  useSpotifyTop: () => ({ data: undefined, isError: false }),
  useConnectSpotify: () => m.mut(),
  useSyncSpotify: () => m.mut(),
  useImportPlays: () => m.mut(),
  useDeleteSpotifyData: () => m.mut(),
}))
vi.mock('../sleep/api', () => ({
  useSleepLogs: () => ({ data: undefined }),
  useSleepSettings: () => ({ data: undefined }),
}))
vi.mock('../training/api', () => ({ useWorkouts: () => m.workouts }))

import { SpotifyPage } from '.'

const renderPage = () =>
  render(
    <MemoryRouter>
      <SpotifyPage />
    </MemoryRouter>,
  )

function play(daysAgo: number, track: string, artist: string): Play {
  const d = new Date()
  d.setDate(d.getDate() - daysAgo)
  d.setHours(18, 0, 0, 0)
  return { played_at: d.toISOString(), track_id: null, track, artist, album: null, duration_ms: 200_000, ms_played: 200_000, context: null, source: 'api' }
}

describe('SpotifyPage', () => {
  beforeEach(() => {
    m.status = { data: undefined, isError: false }
    m.summary = { data: undefined }
    m.plays = { data: undefined, isError: false }
    m.workouts = { data: undefined }
  })

  it('renders with no data at all', () => {
    renderPage()
    expect(screen.getByText('Spotify')).toBeInTheDocument()
    expect(screen.getByText('Comprobando…')).toBeInTheDocument()
  })

  it('offers to connect when empty and not connected', () => {
    m.status = { data: { configured: true, connected: false, display_name: null, last_sync_at: null }, isError: false }
    m.summary = { data: { total: 0, imported: 0, first: null, last: null } }
    renderPage()
    expect(screen.getByText('Sin música todavía')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Conectar Spotify' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Importar exportación de Spotify' })).toBeInTheDocument()
  })

  it('shows the OAuth callback notice once and cleans the URL', () => {
    window.history.pushState(null, '', '/spotify?spotify=denied')
    m.status = { data: { configured: true, connected: false, display_name: null, last_sync_at: null }, isError: false }
    m.summary = { data: { total: 0, imported: 0, first: null, last: null } }
    renderPage()
    expect(screen.getByText('Has cancelado el permiso de Spotify.')).toBeInTheDocument()
    expect(window.location.search).toBe('')
  })

  it('explains missing server config', () => {
    m.status = { data: { configured: false, connected: false, display_name: null, last_sync_at: null }, isError: false }
    renderPage()
    expect(screen.getByText(/SPOTIFY_CLIENT_ID/)).toBeInTheDocument()
  })

  it('shows stats and tops from plays', () => {
    m.status = { data: { configured: true, connected: true, display_name: 'Ana', last_sync_at: new Date().toISOString() }, isError: false }
    m.summary = { data: { total: 3, imported: 0, first: null, last: null } }
    m.plays = { data: [play(2, 'Uno', 'Banda A'), play(1, 'Uno', 'Banda A'), play(1, 'Dos', 'Banda B')], isError: false }
    renderPage()
    expect(screen.getByText(/Spotify · Ana/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ajustes ›' })).toHaveAttribute('href', '/settings#spotify')
    expect(screen.getByRole('button', { name: 'Importar historial completo' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Desconectar' })).not.toBeInTheDocument()
    expect(screen.getAllByText('3 reproducciones').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Banda A').length).toBeGreaterThan(0)
    expect(screen.getByRole('region', { name: 'Música y sueño' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Música al correr' })).toBeInTheDocument()
  })

  describe('música al correr después de la última canción', () => {
    /** ISO de hace `daysAgo` días a la hora local h:mi. */
    const t = (daysAgo: number, h: number, mi = 0) => {
      const d = new Date()
      d.setDate(d.getDate() - daysAgo)
      d.setHours(h, mi, 0, 0)
      return d.toISOString()
    }
    const song = (played_at: string): Play => ({
      played_at, track_id: null, track: 'Uno', artist: 'Banda A', album: null, duration_ms: 600_000, ms_played: 600_000, context: null, source: 'api',
    })
    const run = (id: string, started_at: string, km: number) => ({ id, kind: 'run', started_at, duration_min: 30, distance_km: km, data: {} })

    beforeEach(() => {
      // Última canción hace 4 días (carrera con música); dos carreras en silencio hace 2 días y ayer.
      m.plays = { data: [song(t(4, 8, 10)), song(t(4, 8, 20))], isError: false }
      m.summary = { data: { total: 2, imported: 0, first: t(40, 12), last: t(4, 8, 20) } }
      m.workouts = { data: [run('con', t(4, 8), 6), run('sin1', t(2, 8), 5), run('sin2', t(1, 8), 5)] }
    })

    it('conectada: la sync cubre esos días y las carreras en silencio cuentan como «sin música»', () => {
      m.status = { data: { configured: true, connected: true, display_name: 'Ana', last_sync_at: new Date().toISOString() }, isError: false }
      renderPage()
      expect(screen.getByText(/Con música: 5:00\/km de media .* sin música: 6:00\/km \(2\)\./)).toBeInTheDocument()
    })

    it('sin conexión (solo importación): después de la última canción no hay dato y no se comparan', () => {
      m.status = { data: { configured: true, connected: false, display_name: null, last_sync_at: null }, isError: false }
      renderPage()
      expect(screen.getByText('Lo que más suena corriendo')).toBeInTheDocument()
      expect(screen.queryByText(/sin música:/)).not.toBeInTheDocument()
    })
  })
})
