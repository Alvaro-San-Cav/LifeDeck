import { render, screen } from '@testing-library/react'
import type { Habit } from '../../types/db'
import { HabitRow } from './HabitRow'

vi.mock('../../lib/sfx', () => ({ playSfx: vi.fn() }))

function habit(over: Partial<Habit>): Habit {
  return {
    id: 'h1',
    user_id: 'u',
    name: 'Leer',
    emoji: 'read',
    color: null,
    type: 'boolean',
    target_qty: 1,
    unit: null,
    days_of_week: [0, 1, 2, 3, 4, 5, 6],
    reminder_time: null,
    sort_order: 0,
    archived: false,
    created_at: '2026-01-01T00:00:00Z',
    ...over,
  }
}

const noop = () => {}

describe('HabitRow', () => {
  it('racha de 1 día en singular en la etiqueta accesible', () => {
    render(<HabitRow habit={habit({})} value={1} done streak={1} history={[]} onTap={noop} onOpen={noop} />)
    expect(screen.getByRole('button', { name: /racha de 1 día(?!s)/ })).toBeInTheDocument()
  })

  it('cantidad con objetivo 0 no pinta NaN', () => {
    const { container } = render(
      <HabitRow habit={habit({ type: 'quantity', target_qty: 0 })} value={2} done={false} streak={0} history={[]} onTap={noop} onOpen={noop} />,
    )
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/)
  })
})
