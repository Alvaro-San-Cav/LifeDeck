import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'

const upsert = vi.fn()
const from = vi.fn()

vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: { from: (t: string) => from(t) } }))

import { sleepKeys, useLogBed, useLogWake, useUpdateSleepSettings } from './api'
import { DEFAULT_SLEEP_SETTINGS, type SleepLog, type SleepSettings } from './types'

const saved: SleepSettings = { ...DEFAULT_SLEEP_SETTINGS, user_id: 'u', updated_at: '', target_bed: '23:00', target_hours: 7.5 }

function chain(result: unknown) {
  const c = {
    upsert: (...args: unknown[]) => {
      upsert(...args)
      return c
    },
    select: () => c,
    single: () => Promise.resolve({ data: result, error: null }),
  }
  return c
}

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  return { qc, wrapper }
}

beforeEach(() => {
  upsert.mockReset()
  from.mockReset()
})

describe('sleep api', () => {
  it('«Me he levantado» hace upsert en la fila de hoy y actualiza la caché al instante', async () => {
    from.mockReturnValue(chain({}))
    const { qc, wrapper } = setup()
    const at = new Date(2026, 10, 15, 7, 52)
    qc.setQueryData<SleepLog[]>(sleepKeys.logs('2026-11-10', '2026-11-16'), [])
    const { result } = renderHook(() => useLogWake(), { wrapper })
    act(() => result.current.mutate(at))
    await waitFor(() => expect(upsert).toHaveBeenCalled())
    expect(from).toHaveBeenCalledWith('sleep_logs')
    const [row, opts] = upsert.mock.calls[0]
    expect(row).toMatchObject({ date: '2026-11-15', wake_at: at.toISOString() })
    expect(row).not.toHaveProperty('bed_at')
    expect(opts).toEqual({ onConflict: 'user_id,date' })
    const cached = qc.getQueryData<SleepLog[]>(sleepKeys.logs('2026-11-10', '2026-11-16'))
    expect(cached?.[0]).toMatchObject({ date: '2026-11-15', wake_at: at.toISOString() })
  })

  it('«Me voy a dormir» por la noche va a la fila de mañana', async () => {
    from.mockReturnValue(chain({}))
    const { wrapper } = setup()
    const at = new Date(2026, 10, 14, 23, 40)
    const { result } = renderHook(() => useLogBed(), { wrapper })
    act(() => result.current.mutate(at))
    await waitFor(() => expect(upsert).toHaveBeenCalled())
    expect(upsert.mock.calls[0][0]).toMatchObject({ date: '2026-11-15', bed_at: at.toISOString() })
  })

  it('ajustes sin cargar: envía solo la columna tocada y no inventa una fila de valores por defecto', async () => {
    from.mockReturnValue(chain({ target_wake: '06:45:00', target_bed: '23:00:00', evening_summary_time: '21:30:00', target_hours: '7.5' }))
    const { qc, wrapper } = setup()
    const { result } = renderHook(() => useUpdateSleepSettings(), { wrapper })
    act(() => result.current.mutate({ evening_summary: false }))
    await waitFor(() => expect(upsert).toHaveBeenCalled())
    const [row, opts] = upsert.mock.calls[0]
    expect(from).toHaveBeenCalledWith('sleep_settings')
    // El resto de columnas (objetivos, «Levántate»…) no viajan: no se pisan con los valores por defecto.
    expect(row).toEqual({ evening_summary: false, updated_at: expect.any(String) })
    expect(opts).toEqual({ onConflict: 'user_id' })
    expect(qc.getQueryData(sleepKeys.settings)).toBeUndefined()
  })

  it('ajustes cargados: el cambio se ve al instante sobre los datos reales', async () => {
    from.mockReturnValue(chain({ ...saved, target_wake: '06:45:00' }))
    const { qc, wrapper } = setup()
    qc.setQueryData<SleepSettings>(sleepKeys.settings, saved)
    const { result } = renderHook(() => useUpdateSleepSettings(), { wrapper })
    act(() => result.current.mutate({ target_wake: '06:45' }))
    await waitFor(() => expect(upsert).toHaveBeenCalled())
    expect(upsert.mock.calls[0][0]).toEqual({ target_wake: '06:45', updated_at: expect.any(String) })
    expect(qc.getQueryData<SleepSettings>(sleepKeys.settings)).toMatchObject({ target_wake: '06:45', target_bed: '23:00', target_hours: 7.5 })
  })
})
