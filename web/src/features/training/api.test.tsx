import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Lo que devuelve la consulta de Supabase en cada test. */
let result: { data: unknown; error: { code?: string; message: string } | null }
const from = vi.fn()

vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: { from: (t: string) => from(t) } }))

import { useAthleteProfile, useBodyWeights, useGarminMetrics } from './api'
import { EMPTY_PROFILE } from './vo2'

/** Cadena de PostgREST: cada método devuelve la cadena y al esperarla (o con maybeSingle) da `result`. */
function chain() {
  const c: Record<string, unknown> = {}
  for (const m of ['select', 'order', 'limit', 'range']) c[m] = () => c
  c.maybeSingle = () => Promise.resolve(result)
  c.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(result).then(ok, ko)
  return c
}

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
}

const TIMEOUT = { code: '57014', message: 'canceling statement due to statement timeout' }
const NO_TABLE = { code: 'PGRST205', message: 'Could not find the table in the schema cache' }

beforeEach(() => {
  from.mockReset()
  from.mockImplementation(() => chain())
})

describe('lecturas de entreno: un error no es «sin datos»', () => {
  it('perfil: un fallo de lectura es un error, no un perfil vacío que al guardar borraría los datos', async () => {
    result = { data: null, error: TIMEOUT }
    const { result: q } = renderHook(() => useAthleteProfile(), { wrapper })
    await waitFor(() => expect(q.current.isError).toBe(true))
    expect(q.current.data).toBeUndefined()
    expect(from).toHaveBeenCalledWith('athlete_profile')
  })

  it('perfil: sin fila todavía (o sin la tabla) sí es un perfil vacío', async () => {
    result = { data: null, error: null }
    const a = renderHook(() => useAthleteProfile(), { wrapper })
    await waitFor(() => expect(a.result.current.data).toEqual(EMPTY_PROFILE))
    result = { data: null, error: NO_TABLE }
    const b = renderHook(() => useAthleteProfile(), { wrapper })
    await waitFor(() => expect(b.result.current.data).toEqual(EMPTY_PROFILE))
  })

  it('perfil: la fila se lee con los números como número', async () => {
    result = { data: { sex: 'male', birth_date: '1996-05-02', height_cm: '178', weight_kg: '74.5', max_hr: 192 }, error: null }
    const { result: q } = renderHook(() => useAthleteProfile(), { wrapper })
    await waitFor(() => expect(q.current.data).toMatchObject({ sex: 'male', birth_date: '1996-05-02', height_cm: 178, weight_kg: 74.5, max_hr: 192, lthr: null }))
  })

  it('pesajes: un fallo es un error (antes: lista vacía y avisos falsos de «apunta tu peso»)', async () => {
    result = { data: null, error: TIMEOUT }
    const { result: q } = renderHook(() => useBodyWeights(), { wrapper })
    await waitFor(() => expect(q.current.isError).toBe(true))
    expect(q.current.data).toBeUndefined()
  })

  it('pesajes: la tabla aún no existe → lista vacía; con filas, se leen', async () => {
    result = { data: null, error: NO_TABLE }
    const a = renderHook(() => useBodyWeights(), { wrapper })
    await waitFor(() => expect(a.result.current.data).toEqual([]))
    result = { data: [{ date: '2026-11-20', weight_kg: '75.4', body_fat: null, source: 'garmin' }], error: null }
    const b = renderHook(() => useBodyWeights(), { wrapper })
    await waitFor(() => expect(b.result.current.data).toEqual([{ date: '2026-11-20', weight_kg: 75.4, body_fat: null, source: 'garmin' }]))
  })

  it('VO2max diario: un fallo es un error; la tabla ausente, lista vacía', async () => {
    result = { data: null, error: TIMEOUT }
    const a = renderHook(() => useGarminMetrics(), { wrapper })
    await waitFor(() => expect(a.result.current.isError).toBe(true))
    result = { data: null, error: { code: '42P01', message: 'relation "garmin_metrics" does not exist' } }
    const b = renderHook(() => useGarminMetrics(), { wrapper })
    await waitFor(() => expect(b.result.current.data).toEqual([]))
  })
})
