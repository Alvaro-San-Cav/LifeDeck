import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { Goal } from '../../types/db'

type Deferred = { resolve: (v: { error: unknown }) => void; promise: Promise<{ error: unknown }> }
const calls: { patch: unknown; d: Deferred }[] = []

function deferred(): Deferred {
  let resolve!: Deferred['resolve']
  const promise = new Promise<{ error: unknown }>((r) => (resolve = r))
  return { resolve, promise }
}

vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: () => ({
      update: (patch: unknown) => ({
        eq: () => {
          const d = deferred()
          calls.push({ patch, d })
          return d.promise
        },
      }),
    }),
  },
}))

import { useUpdateGoal } from './api'
import { queryKeys } from '../../lib/queryClient'

const goal: Goal = {
  id: 'g1',
  user_id: 'u1',
  title: 't',
  emoji: null,
  start_value: 0,
  current_value: 0,
  target_value: 10,
  unit: null,
  start_date: '2026-01-01',
  deadline: null,
  completed_at: null,
  sort_order: 0,
  archived: false,
  note: null,
  category: null,
  created_at: '',
}

function setup() {
  calls.length = 0
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  qc.setQueryData<Goal[]>(queryKeys.goals, [goal])
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  )
  const { result } = renderHook(() => useUpdateGoal(), { wrapper })
  const value = () => qc.getQueryData<Goal[]>(queryKeys.goals)?.[0].current_value
  return { qc, result, value }
}

describe('useUpdateGoal', () => {
  it('serializa escrituras y un fallo no pisa el valor optimista más reciente', async () => {
    const { result, value } = setup()
    act(() => {
      result.current.mutate({ id: 'g1', patch: { current_value: 1 } })
      result.current.mutate({ id: 'g1', patch: { current_value: 2 } })
    })
    await waitFor(() => expect(value()).toBe(2))
    // Solo la primera llega al servidor mientras está en vuelo (scope).
    await waitFor(() => expect(calls).toHaveLength(1))

    await act(async () => calls[0].d.resolve({ error: new Error('boom') }))
    await waitFor(() => expect(calls).toHaveLength(2))
    expect(value()).toBe(2)

    await act(async () => calls[1].d.resolve({ error: null }))
    expect(value()).toBe(2)
  })

  it('sin otras escrituras pendientes, un fallo revierte la meta', async () => {
    const { result, value } = setup()
    act(() => result.current.mutate({ id: 'g1', patch: { current_value: 5 } }))
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(value()).toBe(5)
    await act(async () => calls[0].d.resolve({ error: new Error('boom') }))
    await waitFor(() => expect(value()).toBe(0))
  })
})
