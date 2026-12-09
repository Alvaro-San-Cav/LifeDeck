import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  here: null as { lat: number; lon: number } | null,
  where: { name: null as string | null, saved: false, at: null as number | null },
  loc: { isLoading: false, isError: false, isFetching: false, refetch: vi.fn() },
}))

vi.mock('../map/api', () => ({ useLastLocation: () => m.loc }))
vi.mock('../advice/AdvicePanel', () => ({ AdvicePanel: () => null }))
vi.mock('./api', () => ({
  useHereCoords: () => m.here,
  useHereName: () => m.where,
  useWeather: () => ({ data: undefined, isPending: true, isError: false, isFetching: false, refetch: vi.fn() }),
  useAir: () => ({ data: undefined }),
}))

import { WeatherPage } from '.'

const renderPage = () =>
  render(
    <MemoryRouter>
      <WeatherPage />
    </MemoryRouter>,
  )

describe('WeatherPage · sin coordenadas', () => {
  beforeEach(() => {
    m.here = null
    m.loc = { isLoading: false, isError: false, isFetching: false, refetch: vi.fn() }
  })

  it('sin ubicación (nunca hubo Overland): manda a Mapa', () => {
    renderPage()
    expect(screen.getByText(/Sin ubicación no hay previsión/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Mapa' })).toHaveAttribute('href', '/map')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('si falla la lectura de la ubicación: error con reintento, no «sin ubicación»', () => {
    m.loc = { ...m.loc, isError: true }
    renderPage()
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo leer tu ubicación.')
    expect(screen.queryByText(/Sin ubicación no hay previsión/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(m.loc.refetch).toHaveBeenCalledTimes(1)
  })

  it('al reintentar tras fallar la primera lectura: vuelve el esqueleto, sin aviso', () => {
    // Lo que da TanStack Query v5 sin `data` durante el refetch: la consulta vuelve a «pending» (isError false, isLoading true).
    m.loc = { ...m.loc, isError: false, isLoading: true, isFetching: true }
    renderPage()
    expect(screen.getByRole('status', { name: 'Cargando previsión' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('si falla un refresco con «sin puntos» ya leído (data null), al reintentar el botón queda desactivado', () => {
    // Con `data: null` (no undefined) el refetch conserva el estado de error: isError e isFetching a la vez.
    m.loc = { ...m.loc, isError: true, isFetching: true }
    renderPage()
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo leer tu ubicación.')
    expect(screen.getByRole('button', { name: 'Reintentando…' })).toBeDisabled()
  })

  it('mientras llega la ubicación: esqueleto, sin avisos', () => {
    m.loc = { ...m.loc, isLoading: true }
    renderPage()
    expect(screen.getByRole('status', { name: 'Cargando previsión' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('WeatherPage · desde dónde', () => {
  it('dice el sitio de la última ubicación junto a «previsión»', () => {
    m.here = { lat: 40.43, lon: -3.7 }
    m.where = { name: 'Chamberí, Madrid', saved: false, at: Date.now() }
    renderPage()
    expect(screen.getByText('previsión · Chamberí, Madrid')).toBeInTheDocument()
    m.where = { name: null, saved: false, at: null }
  })
})
