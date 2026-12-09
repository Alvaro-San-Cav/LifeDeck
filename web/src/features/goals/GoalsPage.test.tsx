import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Goal } from '../../types/db'

const increment = vi.fn()
const setValue = vi.fn()
let stepFailed = false
const reorderMutate = vi.fn()
const archive = vi.fn()
let goals: Goal[] = []

vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: {} }))
vi.mock('./AutoGoals', () => ({ AutoGoals: () => null }))
vi.mock('./api', () => ({
  useGoals: () => ({ data: goals, isLoading: false, error: null, refetch: vi.fn() }),
  useIncrementGoal: () => ({ increment, setValue, isError: stepFailed, reset: vi.fn() }),
  useCreateGoal: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  useUpdateGoal: () => ({ mutate: vi.fn(), error: null }),
  useDeleteGoal: () => ({ mutate: vi.fn() }),
  useSetCurrentValue: () => vi.fn(),
  useReorderGoals: () => ({ mutate: reorderMutate, isError: false }),
  useArchiveGoal: () => ({ archive, isError: false }),
  useGoalEntries: () => ({ data: [], isPending: false, fetchStatus: 'idle', error: null }),
  useGoalUntouched: () => true,
  useUndoEntry: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
  isPendingEntry: () => false,
  reachesTarget: () => false,
}))

import { GoalsPage } from './index'

function goal(over: Partial<Goal>): Goal {
  return {
    id: 'g1',
    user_id: 'u1',
    title: 'Leer libros',
    emoji: '📚',
    start_value: 0,
    current_value: 12,
    target_value: 24,
    unit: 'libros',
    start_date: '2026-01-01',
    deadline: null,
    completed_at: null,
    sort_order: 0,
    archived: false,
    note: null,
    category: null,
    created_at: '2026-01-01T00:00:00Z',
    ...over,
  }
}

describe('GoalsPage', () => {
  beforeEach(() => {
    increment.mockClear()
    setValue.mockClear()
    stepFailed = false
    reorderMutate.mockClear()
    archive.mockClear()
  })

  it('la nota de la cantidad personalizada se pasa al incremento', () => {
    goals = [goal({})]
    render(<GoalsPage />)
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Sumar 1 a Leer libros' }))
    fireEvent.change(screen.getByLabelText('Cantidad a sumar (libros)'), { target: { value: '2' } })
    fireEvent.change(screen.getByLabelText('Nota (opcional)'), { target: { value: 'En el tren' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sumar' }))
    expect(increment).toHaveBeenCalledWith(goals[0], 2, 'En el tren')
  })

  it('modo edición: reordena y guarda el nuevo orden', () => {
    goals = [goal({ id: 'a', title: 'A', sort_order: 0 }), goal({ id: 'b', title: 'B', sort_order: 1 })]
    render(<GoalsPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    expect(screen.getByRole('button', { name: 'Subir A' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Subir B' }))
    expect(reorderMutate).toHaveBeenCalledWith([expect.objectContaining({ id: 'b' }), expect.objectContaining({ id: 'a' })])
  })

  it('las archivadas no salen en la lista y se pueden restaurar', () => {
    goals = [goal({ id: 'a', title: 'Activa' }), goal({ id: 'z', title: 'Vieja', archived: true })]
    render(<GoalsPage />)
    expect(screen.queryByText('Vieja')).not.toBeInTheDocument()
    expect(screen.getByText('1 activa')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Archivadas (1)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Restaurar Vieja' }))
    expect(archive).toHaveBeenCalledWith('z', false)
  })

  it('agrupa por categoría y filtra', () => {
    goals = [
      { ...goal({ id: 'a', title: 'Correr' }), category: 'fisico' } as Goal,
      { ...goal({ id: 'b', title: 'Ahorrar' }), category: 'finanzas' } as Goal,
    ]
    render(<GoalsPage />)
    expect(screen.getByRole('heading', { name: 'Físico' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Finanzas' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Finanzas' }))
    expect(screen.getByRole('button', { name: 'Finanzas' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Todas' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByText('Correr')).not.toBeInTheDocument()
    expect(screen.getByText('Ahorrar')).toBeInTheDocument()
  })

  it('+1 incrementa la meta con un toque', () => {
    goals = [goal({})]
    render(<GoalsPage />)
    expect(screen.getByText('12')).toBeInTheDocument()
    expect(screen.getByText('/ 24 libros')).toBeInTheDocument()
    expect(screen.getByText('1 activa')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sumar 1 a Leer libros' }))
    expect(increment).toHaveBeenCalledWith(goals[0], 1)
  })

  it('metas decrecientes muestran −1', () => {
    goals = [goal({ id: 'w', title: 'Peso', unit: 'kg', start_value: 80, current_value: 78, target_value: 75 })]
    render(<GoalsPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Restar 1 a Peso' }))
    expect(increment).toHaveBeenCalledWith(goals[0], -1)
  })

  it('completadas van plegadas y sin botón +1', () => {
    goals = [goal({ current_value: 24, completed_at: '2026-05-01T00:00:00Z' })]
    render(<GoalsPage />)
    expect(screen.getByText('Completadas (1)')).toBeInTheDocument()
    expect(screen.queryByText('Leer libros')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Sumar 1/ })).not.toBeInTheDocument()
  })

  it('estado vacío sugiere un ejemplo', () => {
    goals = []
    render(<GoalsPage />)
    expect(screen.getByRole('button', { name: 'Leer 12 libros este año' })).toBeInTheDocument()
  })

  it('clic secundario en el botón rápido pide una cantidad', () => {
    goals = [goal({})]
    render(<GoalsPage />)
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Sumar 1 a Leer libros' }))
    fireEvent.change(screen.getByLabelText('Cantidad a sumar (libros)'), { target: { value: '3,5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sumar' }))
    expect(increment).toHaveBeenCalledWith(goals[0], 3.5)
  })

  it('tras +1 ofrece deshacer, que vuelve al valor anterior', () => {
    goals = [goal({})]
    increment.mockReturnValueOnce(12)
    render(<GoalsPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Sumar 1 a Leer libros' }))
    expect(screen.getByText('+1 Leer libros')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }))
    expect(setValue).toHaveBeenCalledWith(goals[0], 12)
  })

  it('si falla el último cambio lo avisa', () => {
    goals = [goal({})]
    stepFailed = true
    render(<GoalsPage />)
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo guardar el último cambio.')
  })
})
