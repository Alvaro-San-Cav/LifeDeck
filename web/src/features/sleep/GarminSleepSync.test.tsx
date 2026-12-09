import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

type Status = {
  configured: boolean
  connected: boolean
  display_name: string | null
  key_expires_at: string | null
  key_expired: boolean
  last_sync_at: string | null
  backfill_done: boolean
}

const syncMutate = vi.fn()
const navigate = vi.fn()
let status: { data?: Status; isPending: boolean; error: Error | null }
let sync: { mutate: typeof syncMutate; isPending: boolean; error: Error | null; data?: { imported: number; updated: number; sleep: number } }

vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: {} }))
vi.mock('../training/api', () => ({
  useGarminStatus: () => status,
  useSyncGarmin: () => sync,
  garminErrorText: (e: unknown) => `error: ${(e as Error).message}`,
}))
vi.mock('react-router-dom', async (orig) => ({ ...(await orig<typeof import('react-router-dom')>()), useNavigate: () => navigate }))

import { GarminSleepSync } from './GarminSleepSync'

const connected: Status = {
  configured: true,
  connected: true,
  display_name: 'A',
  key_expires_at: '2099-01-01T00:00:00Z',
  key_expired: false,
  last_sync_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
  backfill_done: true,
}

const view = () =>
  render(
    <MemoryRouter>
      <GarminSleepSync />
    </MemoryRouter>,
  )

beforeEach(() => {
  syncMutate.mockReset()
  navigate.mockReset()
  status = { data: connected, isPending: false, error: null }
  sync = { mutate: syncMutate, isPending: false, error: null }
})

describe('GarminSleepSync', () => {
  it('conectado: muestra la última sync y sincroniza al tocar', () => {
    view()
    expect(screen.getByText('Sincronizado hace 2 h')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sincronizar Garmin' }))
    expect(syncMutate).toHaveBeenCalledTimes(1)
  })

  it('tras sincronizar dice cuántas noches; los errores salen como alerta', () => {
    sync = { ...sync, data: { imported: 0, updated: 0, sleep: 3 } }
    const { unmount } = view()
    expect(screen.getByText('Sincronizado ahora · 3 noches')).toBeInTheDocument()
    unmount()
    sync = { mutate: syncMutate, isPending: false, error: new Error('rate_limited') }
    view()
    expect(screen.getByRole('alert')).toHaveTextContent('error: rate_limited')
  })

  it('sin conexión o con la clave caducada lleva a Entreno', () => {
    status = { data: { ...connected, connected: false }, isPending: false, error: null }
    const { unmount } = view()
    fireEvent.click(screen.getByRole('button', { name: /No conectado/ }))
    expect(navigate).toHaveBeenCalledWith('/training')
    unmount()
    status = { data: { ...connected, key_expired: true }, isPending: false, error: null }
    view()
    fireEvent.click(screen.getByRole('button', { name: /La clave ha caducado/ }))
    expect(navigate).toHaveBeenCalledWith('/training?garmin=renew')
  })

  it('mientras comprueba el estado no ofrece sincronizar', () => {
    status = { isPending: true, error: null }
    view()
    expect(screen.getByText('Comprobando…')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sincronizar Garmin' })).not.toBeInTheDocument()
  })
})
