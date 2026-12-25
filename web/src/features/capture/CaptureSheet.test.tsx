// Guardar la captura: reintentar tras un fallo a medias y no pisar lo que aún no se ha leído.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resetFake, state, writes, type Op } from '../../test/fakeSupabase'
import type { CaptureAction } from './apply'

const S = vi.hoisted(() => ({ actions: [] as unknown[] }))
vi.mock('../../lib/supabase', async () => ({ isSupabaseConfigured: true, supabase: (await import('../../test/fakeSupabase')).supabase }))
vi.mock('./api', () => ({
  useCaptureConfigured: () => ({ data: { configured: true, transcribe: false } }),
  transcribe: vi.fn(),
  captureErrorText: () => '',
  MAX_CAPTURE: 2000,
  useInterpret: () => ({
    isPending: false,
    isError: false,
    reset: vi.fn(),
    mutate: (_t: string, o: { onSuccess: (r: unknown) => void }) => o.onSuccess({ actions: S.actions, unparsed: null }),
  }),
}))
import { CaptureBar } from './CaptureBar'

const TODAY = '2026-12-24'
const open = (actions: CaptureAction[]) => {
  S.actions = actions
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <CaptureBar today={TODAY} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  fireEvent.change(screen.getByRole('textbox', { name: 'Captura rápida' }), { target: { value: 'x' } })
  fireEvent.click(screen.getByRole('button', { name: 'Interpretar' }))
}
const ok = (o: Op) => (o.kind === 'select' ? { data: o.single ? null : [], error: null } : { data: o.single ? { id: 'x', ...(o.payload as object) } : [{ id: 'x' }], error: null })
const inserted = (table: string) => writes(table).filter((o) => o.kind === 'insert' || o.kind === 'upsert')

beforeEach(resetFake)

describe('guardar la captura', () => {
  it('al reintentar solo guarda lo que falta', async () => {
    let fails = 1
    state.handler = (o) => (o.table === 'intake_logs' && o.kind !== 'select' && fails-- > 0 ? { data: null, error: { message: 'red' } } : ok(o))
    open([
      { type: 'money', date: TODAY, kind: 'GASTO', amount: 12, concept: 'súper', category: null },
      { type: 'weight', date: TODAY, kg: 80 },
      { type: 'intake', day: 'today', time: null, substance: 'caffeine', kind: 'coffee', count: 1 },
    ])
    fireEvent.click(await screen.findByRole('button', { name: 'Apuntar 3' }))
    expect(await screen.findByText(/Una parte ya está guardada/)).toBeInTheDocument()
    // Con una parte guardada no se puede cambiar lo elegido.
    expect(screen.getByRole('button', { name: /súper/ })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar lo que falta' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(inserted('finance_entries')).toHaveLength(1)
    expect(inserted('body_weights')).toHaveLength(1)
    expect(inserted('intake_logs')).toHaveLength(2) // el que falló y el bueno
  })

  it('la nota espera a tener la del día: no la sustituye', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    state.handler = async (o) => {
      if (o.table === 'journal_entries' && o.kind === 'select') {
        await gate
        return { data: [{ id: 'j', date: TODAY, mood: 4, note: 'Texto ya escrito' }], error: null }
      }
      return ok(o)
    }
    open([{ type: 'note', day: 'today', text: 'nota nueva' }])
    expect(await screen.findByRole('button', { name: 'Cargando…' })).toBeDisabled()
    await act(async () => release())
    fireEvent.click(await screen.findByRole('button', { name: 'Apuntar 1' }))
    await waitFor(() => expect(inserted('journal_entries')).toHaveLength(1))
    expect(inserted('journal_entries')[0].payload).toMatchObject({ note: 'Texto ya escrito\nnota nueva' })
  })

  it('«he comido con…»: si falla a medias, reintentar no duplica el registro', async () => {
    let fails = 1
    const marta = { id: 'm', name: 'Marta', last_contact: null }
    state.handler = (o) => {
      if (o.table === 'contacts') return o.kind === 'select' ? { data: [marta], error: null } : fails-- > 0 ? { data: null, error: { message: 'red' } } : ok(o)
      return ok(o)
    }
    open([
      { type: 'contact_log', contact_id: 'm', contact_name: 'Marta', day: 'today', text: null },
      { type: 'weight', date: TODAY, kg: 80 },
    ])
    fireEvent.click(await screen.findByRole('button', { name: 'Apuntar 2' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar lo que falta' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(inserted('contact_logs')).toHaveLength(1)
  })

  it('si la nota del día no se puede leer, lo dice, no guarda y deja reintentar', async () => {
    let down = true
    state.handler = (o) => (o.table === 'journal_entries' && down ? { data: null, error: { message: 'red' } } : ok(o))
    open([{ type: 'note', day: 'today', text: 'nota nueva' }])
    expect(await screen.findByText(/No se han podido cargar los datos/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apuntar 1' })).toBeDisabled()
    down = false
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Apuntar 1' })).toBeEnabled())
  })
})
