import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('./api', () => ({
  useSaveEvent: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteEvent: () => ({ mutate: vi.fn(), isPending: false }),
  gcalErrorText: () => 'error',
}))

import { EventSheet } from './EventSheet'

describe('EventSheet', () => {
  it('fechas, horas y notas tienen nombre accesible propio (no «editar fecha» dos veces)', () => {
    render(<EventSheet open onClose={() => {}} event={null} date="2026-11-19" time="10:00" />)
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-11-19')
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-11-19')
    expect(screen.getByLabelText('Empieza')).toHaveValue('10:00')
    expect(screen.getByLabelText('Acaba')).toHaveValue('11:00')
    expect(screen.getByRole('textbox', { name: 'Notas' })).toBeInTheDocument()
  })
})
