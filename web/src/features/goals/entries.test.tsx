import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Goal, GoalEntry } from '../../types/db'

type Op = { table: string; op: string; payload?: unknown; id?: unknown }
const ops: Op[] = []
let insertError: unknown = null

vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: (table: string) => ({
      update: (payload: unknown) => ({
        eq: async (_c: string, id: unknown) => {
          ops.push({ table, op: 'update', payload, id })
          return { error: null }
        },
      }),
      insert: async (payload: unknown) => {
        ops.push({ table, op: 'insert', payload })
        return { error: insertError }
      },
      delete: () => ({
        eq: async (_c: string, id: unknown) => {
          ops.push({ table, op: 'delete', id })
          return { error: null }
        },
      }),
    }),
  },
}))

import { entryKeys, useIncrementGoal, useUndoEntry } from './api'
import { queryKeys } from '../../lib/queryClient'

const goal: Goal = {
  id: 'g1',
  user_id: 'u1',
  title: 'Peso',
  emoji: null,
  start_value: 82,
  current_value: 80,
  target_value: 75,
  unit: 'kg',
  start_date: '2026-01-01',
  deadline: null,
  completed_at: null,
  sort_order: 0,
  archived: false,
  note: null,
  category: null,
  created_at: '',
}

function setup<T>(hook: () => T, entries: GoalEntry[] = []) {
  ops.length = 0
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false } } })
  qc.setQueryData<Goal[]>(queryKeys.goals, [goal])
  qc.setQueryData<GoalEntry[]>(entryKeys.goal('g1'), entries)
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  const { result } = renderHook(hook, { wrapper })
  const current = () => qc.getQueryData<Goal[]>(queryKeys.goals)?.[0].current_value
  return { qc, result, current }
}

describe('historial al cambiar el progreso', () => {
  beforeEach(() => {
    insertError = null
  })

  it('cada cambio inserta una entrada con valor, delta y nota', async () => {
    const { result, current, qc } = setup(() => useIncrementGoal())
    act(() => void result.current.increment(goal, -0.5, 'Buena semana'))
    await waitFor(() => expect(current()).toBe(79.5))
    // Entrada optimista visible en la caché antes de que responda el servidor.
    expect(qc.getQueryData<GoalEntry[]>(entryKeys.goal('g1'))?.length).toBeGreaterThanOrEqual(1)
    await waitFor(() => expect(ops.some((o) => o.op === 'insert')).toBe(true))
    expect(ops[0]).toMatchObject({ table: 'goals', op: 'update', payload: { current_value: 79.5 } })
    expect(ops[1]).toMatchObject({
      table: 'goal_entries',
      op: 'insert',
      payload: { goal_id: 'g1', value: 79.5, delta: -0.5, note: 'Buena semana' },
    })
  })

  it('si falla el historial, la meta se actualiza igualmente', async () => {
    insertError = new Error('boom')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { result, current } = setup(() => useIncrementGoal())
    act(() => void result.current.increment(goal, -1))
    await waitFor(() => expect(ops.some((o) => o.op === 'insert')).toBe(true))
    await waitFor(() => expect(warn).toHaveBeenCalled())
    expect(current()).toBe(79)
    warn.mockRestore()
  })

  it('deshacer borra la última entrada y restaura el valor previo', async () => {
    const last: GoalEntry = {
      id: 'e2',
      goal_id: 'g1',
      user_id: 'u1',
      date: '2026-01-05',
      value: 80,
      delta: -1,
      note: null,
      created_at: '2026-01-05T10:00:00Z',
    }
    const { result, current, qc } = setup(() => useUndoEntry(), [last])
    act(() => result.current.mutate({ goal, entry: last }))
    await waitFor(() => expect(current()).toBe(81))
    expect(qc.getQueryData<GoalEntry[]>(entryKeys.goal('g1'))).toEqual([])
    await waitFor(() => expect(ops).toHaveLength(2))
    expect(ops[0]).toMatchObject({ table: 'goals', op: 'update', payload: { current_value: 81, completed_at: null } })
    expect(ops[1]).toMatchObject({ table: 'goal_entries', op: 'delete', id: 'e2' })
  })
})
