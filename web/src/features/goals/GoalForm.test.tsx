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

  it('una meta de peso pide el valor inicial: con 0, «bajar a 75» saldría conseguida', () => {
    const onSubmit = vi.fn()
    render(<GoalForm initial={{ ...emptyForm, title: 'Bajar a 75 kg', target: '75', unit: 'kg' }} submitLabel="Crear meta" onSubmit={onSubmit} />)
    fireEvent.click(screen.getByRole('button', { name: 'Crear meta' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Valor inicial')
    fireEvent.change(screen.getByLabelText(/^Valor inicial/), { target: { value: '82' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear meta' }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ start_value: 82 }))
  })

  it('en las demás, sin valor inicial se parte de 0', () => {
    const onSubmit = vi.fn()
    render(<GoalForm initial={{ ...emptyForm, title: 'Leer libros', target: '12', unit: 'libros' }} submitLabel="Crear meta" onSubmit={onSubmit} />)
    fireEvent.click(screen.getByRole('button', { name: 'Crear meta' }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ start_value: 0 }))
  })

  it('la categoría es un grupo de radios', () => {
    render(<GoalForm initial={emptyForm} submitLabel="Crear meta" onSubmit={vi.fn()} />)
    expect(screen.getByRole('radio', { name: 'Ninguna' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('radio', { name: 'Finanzas' }))
    expect(screen.getByRole('radio', { name: 'Finanzas' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: 'Ninguna' })).toHaveAttribute('aria-checked', 'false')
  })
})
