import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { emptyForm } from './form'

vi.mock('../training/GoalInsights', () => ({ GoalInsights: () => null }))

import { GoalForm } from './GoalForm'

describe('GoalForm', () => {
  it('la pista de la fuente automática baja solo la inicial y respeta la marca', () => {
    render(<GoalForm initial={emptyForm} submitLabel="Crear meta" onSubmit={vi.fn()} />)
    const select = screen.getByLabelText('Se rellena sola con')
    fireEvent.change(select, { target: { value: 'steps' } })
    expect(screen.getByText('Valor inicial + lo que sumes desde hoy en pasos (Garmin).')).toBeInTheDocument()
    fireEvent.change(select, { target: { value: 'weight' } })
    expect(screen.getByText('Toma tu último dato de peso.')).toBeInTheDocument()
  })

  it('la categoría es un grupo de radios', () => {
    render(<GoalForm initial={emptyForm} submitLabel="Crear meta" onSubmit={vi.fn()} />)
    expect(screen.getByRole('radio', { name: 'Ninguna' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('radio', { name: 'Finanzas' }))
    expect(screen.getByRole('radio', { name: 'Finanzas' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: 'Ninguna' })).toHaveAttribute('aria-checked', 'false')
  })
})
