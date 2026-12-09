import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { WeightPanel } from './WeightPanel'
import { EMPTY_PROFILE } from './vo2'

const del = vi.fn()
const ALL = [
  { date: '2026-10-30', weight_kg: 76.2, body_fat: null, source: 'garmin' },
  { date: '2026-11-10', weight_kg: 75.4, body_fat: 15.1, source: 'garmin' },
  { date: '2026-11-15', weight_kg: 75, body_fat: null, source: 'manual' },
]
let weights = ALL
vi.mock('./api', () => ({
  useBodyWeights: () => ({ data: weights }),
  useLogWeight: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
  useDeleteWeight: () => ({ mutate: del, isPending: false, isError: false }),
}))

describe('historial de peso', () => {
  it('lista Garmin y a mano, con diferencias, y borra los manuales', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<WeightPanel today="2026-11-16" profile={EMPTY_PROFILE} />)
    fireEvent.click(screen.getByRole('button', { name: /Historial de pesajes \(3\)/ }))
    expect(screen.getByText(/^3 pesajes · 2 de Garmin · 1 a mano/)).toBeTruthy()
    expect(screen.getAllByText('GARMIN')).toHaveLength(2)
    // Las diferencias con «−» (U+2212), no con el guion ASCII, también en el resumen por periodos.
    expect(screen.getByText('−0,4')).toBeTruthy()
    expect(screen.getByText('−0,8')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/-\d/)
    fireEvent.click(screen.getByRole('button', { name: /Borrar pesaje del 15\/11\/2026/ }))
    expect(del).toHaveBeenCalledWith('2026-11-15')
    expect(screen.queryByRole('button', { name: /Borrar pesaje del 10\/11/ })).toBeNull()
  })

  it('con un solo pesaje, en singular', () => {
    weights = ALL.slice(2)
    render(<WeightPanel today="2026-11-16" profile={EMPTY_PROFILE} />)
    fireEvent.click(screen.getByRole('button', { name: /Historial de pesajes \(1\)/ }))
    // Antes: «1 pesajes · …».
    expect(screen.getByText(/^1 pesaje · 0 de Garmin · 1 a mano/)).toBeTruthy()
    weights = ALL
  })
})
