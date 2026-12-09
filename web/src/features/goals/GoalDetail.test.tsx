import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Goal } from '../../types/db'
import { computePace } from './pace'

const updateMutate = vi.fn()
let untouched = true

vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: {} }))
vi.mock('../training/GoalInsights', () => ({ GoalInsights: () => null }))
vi.mock('./api', async (importActual) => {
  const actual = await importActual<typeof import('./api')>()
  return {
    reachesTarget: actual.reachesTarget,
    useUpdateGoal: () => ({ mutate: updateMutate, error: null }),
    useDeleteGoal: () => ({ mutate: vi.fn() }),
    useSetCurrentValue: () => vi.fn(),
    useArchiveGoal: () => ({ archive: vi.fn(), isError: false }),
    useGoalEntries: () => ({ data: [], isPending: false, fetchStatus: 'idle', error: null }),
    useGoalUntouched: () => untouched,
    useUndoEntry: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
    isPendingEntry: actual.isPendingEntry,
  }
})

import { GoalDetail } from './GoalDetail'

function goal(over: Partial<Goal>): Goal {
  return {
    id: 'g1',
    user_id: 'u1',
    title: 'Leer libros',
    emoji: null,
    start_value: 0,
    current_value: 24,
    target_value: 24,
    unit: 'libros',
    start_date: '2026-01-01',
    deadline: null,
    completed_at: '2026-05-01T00:00:00Z',
    sort_order: 0,
    archived: false,
    note: null,
    category: null,
    created_at: '2026-01-01T00:00:00Z',
    ...over,
  }
}

function renderDetail(g: Goal) {
  render(<GoalDetail goal={g} pace={computePace(g, '2026-06-01')} onClose={() => {}} />)
}

/** Abre «Editar meta», corrige el valor inicial y guarda; devuelve el patch enviado. */
function editStart(g: Goal, start: string) {
  renderDetail(g)
  fireEvent.click(screen.getByRole('button', { name: 'Editar meta' }))
  fireEvent.change(screen.getByLabelText(/^Valor inicial/), { target: { value: start } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
  return updateMutate.mock.calls[0][0].patch
}

describe('GoalDetail', () => {
  beforeEach(() => {
    updateMutate.mockClear()
    untouched = true
  })

  it('corregir el inicio de una meta sin tocar mueve también el valor actual', () => {
    const patch = editStart(goal({ start_value: 0, current_value: 0, target_value: 75, unit: 'kg', completed_at: null }), '82')
    expect(patch).toMatchObject({ start_value: 82, current_value: 82, completed_at: null })
  })

  it('con historial o dato medido, corregir el inicio no toca el valor actual', () => {
    untouched = false
    const patch = editStart(goal({ start_value: 82, current_value: 82, target_value: 75, unit: 'kg', completed_at: null }), '85')
    expect(patch.start_value).toBe(85)
    expect('current_value' in patch).toBe(false)
  })

  it('completada con el valor en el objetivo: sin «Reabrir», con pista', () => {
    renderDetail(goal({}))
    expect(screen.queryByRole('button', { name: 'Reabrir meta' })).not.toBeInTheDocument()
    expect(screen.getByText(/por debajo del objetivo para reabrir/)).toBeInTheDocument()
  })

  it('completada a mano por debajo del objetivo: muestra «Reabrir»', () => {
    renderDetail(goal({ current_value: 20 }))
    expect(screen.getByRole('button', { name: 'Reabrir meta' })).toBeInTheDocument()
  })

  it('usa el «hoy» de la lista para fechas y porcentaje', () => {
    const g = goal({ current_value: 23.9, completed_at: null, deadline: '2027-03-03', start_date: '2027-01-01' })
    render(<GoalDetail goal={g} pace={computePace(g, '2027-01-10')} today="2027-01-10" onClose={() => {}} />)
    // Mismo año que «hoy»: sin año. 23,9 de 24 no se redondea a 100 %.
    expect(screen.getByText('3 de marzo')).toBeInTheDocument()
    expect(screen.getByText('99')).toBeInTheDocument()
  })

  it('«Completada» muestra el día local, no el día UTC del timestamp', () => {
    // 1 de mayo en hora local, pegado a la medianoche del lado en que el día UTC es otro
    // (Madrid: 00:10 local = 30 abr 22:10Z). En una máquina en UTC ambos días coinciden.
    const east = new Date(2026, 4, 1).getTimezoneOffset() < 0
    const completedAt = (east ? new Date(2026, 4, 1, 0, 10) : new Date(2026, 4, 1, 23, 50)).toISOString()
    const g = goal({ completed_at: completedAt })
    render(<GoalDetail goal={g} pace={computePace(g, '2026-06-01')} today="2026-06-01" onClose={() => {}} />)
    expect(screen.getByText('1 de mayo')).toBeInTheDocument()
  })
})
