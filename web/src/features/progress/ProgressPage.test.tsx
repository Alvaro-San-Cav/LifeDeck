import { fireEvent, render, screen, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { Goal, Habit, HabitLog, JournalEntry } from '../../types/db'
import { addDays, todayLocal } from '../../lib/dates'

const upsert = vi.fn()
let habits: Habit[] = []
let logs: HabitLog[] = []
let goals: Goal[] = []
let journal: JournalEntry[] = []

vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: {} }))

vi.mock('../sleep', () => ({ SleepCard: () => null }))

vi.mock('./api', () => ({
  useProgressHabits: () => ({ data: habits, isPending: false, error: null, refetch: vi.fn() }),
  useProgressLogs: () => ({ data: logs, isPending: false, error: null, refetch: vi.fn() }),
  useProgressGoals: () => ({ data: goals, isPending: false, error: null, refetch: vi.fn() }),
}))

vi.mock('../journal/api', () => ({
  useJournal: ({ from, to }: { from: string; to: string }) => ({
    data: journal.filter((e) => e.date >= from && e.date <= to),
    isPending: false,
    error: null,
  }),
  useUpsertJournal: () => ({ mutate: upsert, isPending: false, isError: false }),
}))

import { ProgressPage } from './ProgressPage'

const today = todayLocal()
const ALL = [0, 1, 2, 3, 4, 5, 6]

function habit(over: Partial<Habit>): Habit {
  return {
    id: 'h1',
    user_id: 'u',
    name: 'Leer',
    emoji: 'read',
    color: 'blue',
    type: 'boolean',
    target_qty: 1,
    unit: null,
    days_of_week: ALL,
    reminder_time: null,
    sort_order: 0,
    archived: false,
    created_at: '2026-01-01T00:00:00Z',
    ...over,
  }
}
function log(habit_id: string, date: string, value = 1): HabitLog {
  return { id: `${habit_id}-${date}`, habit_id, user_id: 'u', date, value, note: null, skipped: false, updated_at: '' }
}
function entry(date: string, mood: number | null, note: string | null = null): JournalEntry {
  return { id: date, user_id: 'u', date, mood, note, updated_at: '' }
}
function goal(over: Partial<Goal>): Goal {
  return {
    id: 'g',
    user_id: 'u',
    title: 'Libros',
    emoji: null,
    start_value: 0,
    current_value: 0,
    target_value: 10,
    unit: null,
    start_date: addDays(today, -10),
    deadline: addDays(today, 10),
    completed_at: null,
    sort_order: 0,
    archived: false,
    note: null,
    category: null,
    created_at: '2026-01-01T00:00:00Z',
    ...over,
  }
}

function renderPage() {
  return render(
    <MemoryRouter>
      <ProgressPage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  upsert.mockReset()
  habits = []
  logs = []
  goals = []
  journal = []
})

describe('ProgressPage', () => {
  it('sin hábitos muestra el check-in y un estado vacío', () => {
    renderPage()
    expect(screen.getByText('¿Qué tal hoy?')).toBeInTheDocument()
    expect(screen.getByText('Aún no hay datos')).toBeInTheDocument()
    expect(screen.getByText('Sin metas activas')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Metas: sin metas activas. Abrir metas' })).toBeInTheDocument()
  })

  it('con datos muestra secciones, gráficos accesibles y cambia el periodo', () => {
    habits = [habit({}), habit({ id: 'h2', name: 'Correr', color: 'green', sort_order: 1 })]
    logs = Array.from({ length: 40 }, (_, i) => log('h1', addDays(today, -i)))
    goals = [goal({ current_value: 9 }), goal({ id: 'g2', current_value: 0 })]
    renderPage()
    expect(screen.getByRole('heading', { name: 'Esta semana' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Cumplimiento semanal de las últimas 12 semanas/ })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /Leer: 100 % en 30 días/ })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /Correr: 0 % en 30 días/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Metas: 2 activas, 1 en camino, 1 retrasada\./ })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /Leer: .*racha actual de \d+ días/ })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('radio', { name: '7 días' }))
    expect(screen.getByRole('group', { name: /Leer: 100 % en 7 días/ })).toBeInTheDocument()
  })

  it('muestra el gráfico de ánimo y el insight con suficientes datos', () => {
    habits = [habit({})]
    // Días pares hechos con ánimo 5, impares fallados con ánimo 2.
    for (let i = 1; i <= 12; i++) {
      const d = addDays(today, -i)
      if (i % 2 === 0) logs.push(log('h1', d))
      journal.push(entry(d, i % 2 === 0 ? 5 : 2))
    }
    renderPage()
    expect(screen.getByRole('img', { name: /Ánimo de los últimos 30 días: 12 registros/ })).toBeInTheDocument()
    expect(screen.getByText(/Los días que completas ≥80 % tu ánimo medio es/)).toHaveTextContent('5,0 vs 2,0')
  })

  it('el check-in guarda el ánimo y la nota (debounce y al salir)', () => {
    vi.useFakeTimers()
    try {
      renderPage()
      fireEvent.click(screen.getByRole('radio', { name: 'Bien' }))
      expect(upsert).toHaveBeenCalledWith({ date: today, mood: 4 })

      const note = screen.getByLabelText('Nota del día')
      fireEvent.change(note, { target: { value: 'Buen día' } })
      expect(upsert).toHaveBeenCalledTimes(1)
      act(() => {
        vi.advanceTimersByTime(900)
      })
      expect(upsert).toHaveBeenLastCalledWith({ date: today, note: 'Buen día' }, expect.anything())

      fireEvent.change(note, { target: { value: 'Buen día!' } })
      fireEvent.blur(note)
      expect(upsert).toHaveBeenLastCalledWith({ date: today, note: 'Buen día!' }, expect.anything())
      expect(upsert).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it('el check-in permite ver y editar días anteriores', () => {
    journal = [entry(addDays(today, -1), 2, 'Cansado')]
    renderPage()
    expect(screen.getByRole('button', { name: 'Día siguiente' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Día anterior' }))
    expect(screen.getByText('¿Qué tal ayer?')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Regular' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByLabelText('Nota del día')).toHaveValue('Cansado')
    // Tocar el ánimo seleccionado lo borra.
    fireEvent.click(screen.getByRole('radio', { name: 'Regular' }))
    expect(upsert).toHaveBeenCalledWith({ date: addDays(today, -1), mood: null })
  })

  it('no hay emojis en la interfaz', () => {
    habits = [habit({ emoji: '💧' })]
    const { container } = renderPage()
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u)
  })
})
