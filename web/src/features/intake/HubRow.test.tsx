import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const NOW = new Date(2026, 10, 26, 10, 0).getTime()
const h = vi.hoisted(() => ({
  log: vi.fn(),
  logs: [] as unknown[],
  habits: [] as unknown[],
}))

vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: {} }))
vi.mock('../today/hub/useNow', () => ({ useNow: () => new Date(NOW) }))
vi.mock('./api', () => ({
  useIntake: () => ({ data: h.logs, isError: false }),
}))
vi.mock('../habits/api', () => ({ useHabits: () => ({ data: h.habits }) }))
const COFFEE = { id: 'c1', substance: 'caffeine', kind: 'coffee', amount: 95, taken_at: new Date(2026, 10, 25, 8).toISOString() }
vi.mock('./useLogIntake', () => ({
  useLogIntake: () => ({ log: h.log, last: null, undo: vi.fn(), addError: false, undoError: false }),
}))

const { IntakeQuickRow } = await import('./HubRow')

const wrap = () =>
  render(
    <MemoryRouter>
      <IntakeQuickRow today="2026-11-26" />
    </MemoryRouter>,
  )

describe('IntakeQuickRow · hora', () => {
  beforeEach(() => {
    h.log.mockClear()
    h.logs = [COFFEE]
    h.habits = []
  })

  it('por defecto apunta ahora', () => {
    wrap()
    fireEvent.click(screen.getByRole('button', { name: 'Apuntar Café ahora' }))
    expect(h.log).toHaveBeenCalledWith('caffeine', expect.objectContaining({ kind: 'coffee' }), NOW)
  })

  it('«−30 min» resta media hora y vuelve a «ahora» después', () => {
    wrap()
    fireEvent.click(screen.getByRole('radio', { name: '−30 min' }))
    expect(screen.getByText('se apunta a las 09:30')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Apuntar Café ahora' }))
    expect(h.log).toHaveBeenLastCalledWith('caffeine', expect.anything(), NOW - 30 * 60_000)
    expect(screen.getByRole('radio', { name: 'Ahora' })).toHaveAttribute('aria-checked', 'true')
  })

  it('«otra» usa la hora elegida y no apunta sin ella', () => {
    wrap()
    fireEvent.click(screen.getByRole('radio', { name: 'Otra' }))
    fireEvent.click(screen.getByRole('button', { name: 'Apuntar Café ahora' }))
    expect(h.log).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Hora de la toma'), { target: { value: '07:15' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apuntar Café ahora' }))
    expect(h.log).toHaveBeenCalledWith('caffeine', expect.anything(), new Date(2026, 10, 26, 7, 15).getTime())
  })
})

describe('IntakeQuickRow · suplementos', () => {
  beforeEach(() => h.log.mockClear())

  it('marca lo tomado hoy, toma el resto de un toque y enseña los que tienen objetivo', () => {
    h.logs = [
      COFFEE,
      { id: 's1', substance: 'supplement', kind: 'creatine', amount: 1, taken_at: new Date(2026, 10, 26, 8).toISOString() },
      { id: 's2', substance: 'supplement', kind: 'omega3', amount: 1, taken_at: new Date(2026, 10, 25, 9).toISOString() },
    ]
    h.habits = [{ auto: 'supplement', auto_param: 'vitamin_d' }]
    wrap()
    expect(screen.getByText('1/3')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Creatina: ya tomado hoy/ })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /Tomar Vitamina D/ }))
    expect(h.log).toHaveBeenCalledWith('supplement', expect.objectContaining({ kind: 'vitamin_d' }), NOW)
    // Sin repetir: los suplementos no salen también en «lo de siempre».
    expect(screen.queryByRole('button', { name: 'Apuntar Creatina ahora' })).toBeNull()
  })
})
