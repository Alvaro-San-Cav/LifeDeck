import { act, fireEvent, render, screen } from '@testing-library/react'
import { addDays, todayLocal } from '../../lib/dates'

const mutate = vi.fn()
let journalState: { data?: unknown[]; isLoading?: boolean } = { data: [] }
vi.mock('./api', () => ({
  useJournal: () => journalState,
  useUpsertJournal: () => ({ mutate, isError: false }),
}))

import { JournalCheckIn } from './JournalCheckIn'
import { formatJournalDay } from './format'

const today = todayLocal()

beforeEach(() => {
  journalState = { data: [] }
  mutate.mockReset()
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

describe('JournalCheckIn', () => {
  it('guarda la nota con debounce', () => {
    render(<JournalCheckIn />)
    fireEvent.change(screen.getByLabelText('Nota del día'), { target: { value: 'buen día' } })
    expect(mutate).not.toHaveBeenCalled()
    act(() => void vi.advanceTimersByTime(900))
    expect(mutate).toHaveBeenCalledTimes(1)
    expect(mutate).toHaveBeenCalledWith({ date: today, note: 'buen día' }, expect.anything())
  })

  it('al cambiar de día guarda la nota pendiente en la fecha anterior', () => {
    render(<JournalCheckIn />)
    fireEvent.change(screen.getByLabelText('Nota del día'), { target: { value: 'pendiente' } })
    fireEvent.click(screen.getByRole('button', { name: 'Día anterior' }))
    expect(mutate).toHaveBeenCalledTimes(1)
    expect(mutate).toHaveBeenCalledWith({ date: today, note: 'pendiente' }, expect.anything())
    expect(screen.getByText('¿Qué tal ayer?')).toBeInTheDocument()
    // El temporizador antiguo no vuelve a guardar.
    act(() => void vi.advanceTimersByTime(2000))
    expect(mutate).toHaveBeenCalledTimes(1)
  })

  it('al desmontar guarda la nota pendiente', () => {
    const { unmount } = render(<JournalCheckIn initialDate={addDays(today, -2)} />)
    fireEvent.change(screen.getByLabelText('Nota del día'), { target: { value: 'antes de cerrar' } })
    unmount()
    expect(mutate).toHaveBeenCalledWith({ date: addDays(today, -2), note: 'antes de cerrar' }, expect.anything())
  })

  it('el ánimo se guarda al tocar', () => {
    render(<JournalCheckIn />)
    fireEvent.click(screen.getByRole('radio', { name: 'Bien' }))
    expect(mutate).toHaveBeenCalledWith({ date: today, mood: 4 })
  })

  it('mientras carga la nota no se puede escribir encima', () => {
    journalState = { data: undefined, isLoading: true }
    render(<JournalCheckIn />)
    const note = screen.getByLabelText('Nota del día')
    expect(note).toHaveAttribute('readonly')
    expect(note).toHaveAttribute('placeholder', 'Cargando…')
  })

  it('no deja retroceder más allá de un año', () => {
    render(<JournalCheckIn initialDate={addDays(today, -365)} />)
    expect(screen.getByRole('button', { name: 'Día anterior' })).toBeDisabled()
  })
})

describe('formatJournalDay', () => {
  it('hoy, ayer y fecha larga', () => {
    expect(formatJournalDay('2026-11-19', '2026-11-19')).toBe('hoy')
    expect(formatJournalDay('2026-11-18', '2026-11-19')).toBe('ayer')
    expect(formatJournalDay('2026-11-14', '2026-11-19')).toMatch(/^sábado, 14 nov/)
  })
})
