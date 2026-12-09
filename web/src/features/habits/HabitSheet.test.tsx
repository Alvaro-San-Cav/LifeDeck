import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Habit } from '../../types/db'

vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: {} }))
vi.mock('../training/api', () => ({
  useEffectiveProfile: () => ({ sex: null, birth_date: null, height_cm: null, weight_kg: null, max_hr: null, vo2max_running: null, vo2max_cycling: null, lthr: null, garmin_synced_at: null }),
  useWorkouts: () => ({ data: undefined }),
}))
vi.mock('./api', () => {
  const mutation = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false, isError: false, error: null })
  return { useCreateHabit: mutation, useUpdateHabit: mutation, useDeleteHabit: mutation }
})

import { HabitSheet } from './HabitSheet'

function habit(type: string): Habit {
  return {
    id: 'h1',
    user_id: 'u',
    name: 'No fumar',
    emoji: null,
    color: null,
    type: type as Habit['type'],
    target_qty: 1,
    unit: null,
    days_of_week: [0, 1, 2, 3, 4, 5, 6],
    reminder_time: null,
    sort_order: 0,
    archived: false,
    created_at: '2026-01-01T12:00:00Z',
  }
}

const types = () => screen.getAllByRole('radio').map((r) => r.textContent).filter((t) => ['Sí / No', 'Cantidad', 'Evitar'].includes(t ?? ''))

describe('HabitSheet: tipo al editar', () => {
  it('hábito nuevo: ofrece los tres tipos', () => {
    render(<HabitSheet open onClose={() => {}} />)
    expect(types()).toEqual(['Sí / No', 'Cantidad', 'Evitar'])
  })

  it('editar un Sí/No o de cantidad no deja pasarlo a «Evitar» (invertiría el historial)', () => {
    render(<HabitSheet open habit={habit('boolean')} onClose={() => {}} />)
    expect(types()).toEqual(['Sí / No', 'Cantidad'])
  })

  it('editar un hábito de evitar no deja pasarlo a Sí/No ni a cantidad', () => {
    render(<HabitSheet open habit={habit('avoid')} onClose={() => {}} />)
    expect(types()).toEqual(['Evitar'])
    expect(screen.getByRole('radio', { name: 'Evitar' })).toHaveAttribute('aria-checked', 'true')
  })
})
