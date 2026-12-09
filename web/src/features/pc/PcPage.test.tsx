import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const NOW = new Date(2026, 10, 26, 10).getTime()
const h = vi.hoisted(() => ({ sessions: {} as Record<string, unknown> }))

vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: {} }))
vi.mock('../today/hub/useNow', () => ({ useNow: () => new Date(NOW) }))
vi.mock('../sleep/api', () => ({ useSleepSettings: () => ({ data: undefined }) }))
vi.mock('./api', () => ({
  PC_DAYS: 45,
  usePcSessions: () => h.sessions,
  useHasPcToken: () => ({ data: '2026-11-01T10:00:00Z' }),
  useCreatePcToken: () => ({ mutateAsync: vi.fn(), isPending: false, isError: false }),
}))

const { PcPage } = await import('./index')

function wrap() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <PcPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('PcPage', () => {
  it('si la consulta falla no dice «Aún no hay datos»: avisa y deja reintentar', () => {
    const refetch = vi.fn()
    h.sessions = { data: undefined, isPending: false, isError: true, isFetching: false, refetch }
    wrap()
    expect(screen.getByText('No se pudo cargar el uso del ordenador')).toBeInTheDocument()
    expect(screen.queryByText('Aún no hay datos')).not.toBeInTheDocument()
    expect(screen.queryByText(/Instala el agente/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(refetch).toHaveBeenCalledTimes(1)
  })

  it('sin tramos y sin error sigue diciendo que aún no hay datos', () => {
    h.sessions = { data: [], isPending: false, isError: false, isFetching: false, refetch: vi.fn() }
    wrap()
    expect(screen.getByText('Aún no hay datos')).toBeInTheDocument()
    expect(screen.queryByText('No se pudo cargar el uso del ordenador')).not.toBeInTheDocument()
  })

  it('un fallo al refrescar con datos ya cargados no tapa lo que hay', () => {
    const start = new Date(2026, 10, 26, 9).getTime()
    h.sessions = { data: [{ kind: 'active', start, end: start + 30 * 60_000 }], isPending: false, isError: true, isFetching: false, refetch: vi.fn() }
    wrap()
    expect(screen.queryByText('No se pudo cargar el uso del ordenador')).not.toBeInTheDocument()
    expect(screen.getByText('En uso hoy')).toBeInTheDocument()
  })
})
