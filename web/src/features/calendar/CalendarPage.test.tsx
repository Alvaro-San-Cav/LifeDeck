import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, todayLocal } from '../../lib/dates'
import type { Task } from './tasks'

const today = todayLocal()
const task = (p: Partial<Task>): Task => ({ id: 't', title: 'T', notes: null, date: today, time: null, done_at: null, created_at: '', ...p })

const m = vi.hoisted(() => ({
  status: { data: undefined as unknown, isPending: false, isError: false } as {
    data: unknown
    isPending: boolean
    isError: boolean
    isLoading?: boolean
    isFetching?: boolean
    errorUpdateCount?: number
    refetch?: () => void
  },
  tasks: [] as unknown[],
  contacts: [] as unknown[],
  habits: [] as unknown[],
  logs: [] as unknown[],
}))

vi.mock('./api', () => ({
  useGcalStatus: () => m.status,
  useGcalEvents: () => ({ data: [], isFetching: false, isError: false, error: null }),
  gcalErrorText: () => 'error',
}))
vi.mock('./tasks', () => ({
  useTasks: () => ({ data: m.tasks, isError: false }),
  useSaveTask: () => ({ mutate: vi.fn(), isPending: false }),
  useToggleTask: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteTask: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock('../contacts/api', () => ({ useContacts: () => ({ data: m.contacts }) }))
vi.mock('../progress/api', () => ({
  useProgressHabits: () => ({ data: m.habits }),
  useProgressLogs: () => ({ data: m.logs }),
}))
vi.mock('./EventSheet', () => ({ EventSheet: () => null }))
vi.mock('./WorkScheduleCard', () => ({ WorkScheduleCard: () => null }))
vi.mock('./StressorsCard', () => ({ StressorsCard: () => null }))
vi.mock('./workApi', () => ({ useWorkDay: () => ({ configured: false, blocks: [], busy: [], off: null }) }))
vi.mock('./parts', () => ({
  NextUp: () => <div>NEXT_UP</div>,
  QuickAdd: ({ kind }: { kind: string }) => <div>QUICK_ADD:{kind}</div>,
  DayTimeline: () => null,
}))

import { CalendarPage } from '.'

const renderPage = () =>
  render(
    <MemoryRouter>
      <CalendarPage />
    </MemoryRouter>,
  )

describe('CalendarPage', () => {
  beforeEach(() => {
    m.status = { data: undefined, isPending: false, isError: false }
    m.tasks = []
    m.contacts = []
    m.habits = []
    m.logs = []
  })

  it('hoy, con hábitos por hacer, no sale como 100 % ni como día perfecto', () => {
    const habit = (id: string) => ({ id, name: id, type: 'boolean', target_qty: 1, days_of_week: [0, 1, 2, 3, 4, 5, 6], archived: false, created_at: `${today}T00:00:00`, sort_order: 0 })
    m.habits = [habit('a'), habit('b')]
    m.logs = [{ habit_id: 'a', date: today, value: 1, skipped: false }]
    const { unmount } = renderPage()
    expect(screen.queryByRole('button', { name: /hábitos 100%/ })).toBeNull()
    expect(screen.queryByText(/día perfecto/)).toBeNull()
    unmount()
    m.logs = ['a', 'b'].map((habit_id) => ({ habit_id, date: today, value: 1, skipped: false }))
    renderPage()
    expect(screen.getByRole('button', { name: /hábitos 100%/ })).toBeInTheDocument()
    expect(screen.getByText('1 día perfecto')).toBeInTheDocument()
  })

  it('sin Google: agenda propia con tareas, vencidas y cumpleaños; conexión al final', () => {
    m.status = { data: { configured: true, connected: false, email: null }, isPending: false, isError: false }
    const [, mo, d] = addDays(today, 2).split('-').map(Number)
    m.tasks = [task({ id: 'a', title: 'Llamar al banco' }), task({ id: 'b', title: 'Pagar luz', date: addDays(today, -3) }), task({ id: 'c', title: 'Idea suelta', date: null })]
    m.contacts = [{ id: 'k', name: 'Ana', birth_month: mo, birth_day: d, birth_year: null, dates: [] }]
    renderPage()
    expect(screen.getByRole('radio', { name: 'Mes' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('radio', { name: 'Agenda' }))
    expect(screen.getByText('QUICK_ADD:task')).toBeInTheDocument()
    expect(screen.queryByText('NEXT_UP')).not.toBeInTheDocument()
    expect(screen.getByText('Llamar al banco')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Vencidas' })).toHaveTextContent('Pagar luz')
    expect(screen.getByRole('region', { name: 'Sin fecha' })).toHaveTextContent('Idea suelta')
    expect(screen.getByText('Cumpleaños de Ana')).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'Día' })).not.toBeInTheDocument()
    expect(screen.getByText('Añade Google Calendar')).toBeInTheDocument()
  })

  it('sin Google: la vista mes enseña las tareas del día elegido', () => {
    m.status = { data: { configured: true, connected: false, email: null }, isPending: false, isError: false }
    m.tasks = [task({ id: 'a', title: 'Llamar al banco' })]
    renderPage()
    fireEvent.click(screen.getByRole('radio', { name: 'Mes' }))
    expect(screen.getByRole('button', { name: 'Mes anterior' })).toBeInTheDocument()
    expect(screen.getByText('Llamar al banco')).toBeInTheDocument()
    expect(screen.queryByText(/VER DÍA/)).not.toBeInTheDocument()
  })

  it('con Google: próximo evento, elegir tarea o evento y sin panel de conexión', () => {
    m.status = { data: { configured: true, connected: true, email: 'x' }, isPending: false, isError: false }
    renderPage()
    expect(screen.getByText('NEXT_UP')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'Evento' }))
    expect(screen.getByText('QUICK_ADD:event')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'Mes' }))
    expect(screen.getByText(/VER DÍA/)).toBeInTheDocument()
    expect(screen.queryByText('Añade Google Calendar')).not.toBeInTheDocument()
  })

  it('subtítulo en singular con una vencida y una pendiente hoy', () => {
    m.status = { data: { configured: true, connected: false, email: null }, isPending: false, isError: false }
    m.tasks = [task({ id: 'a', title: 'Llamar al banco' }), task({ id: 'b', title: 'Pagar luz', date: addDays(today, -3) })]
    renderPage()
    expect(screen.getByText('1 VENCIDA · 1 PENDIENTE HOY')).toBeInTheDocument()
  })

  it('subtítulo en plural', () => {
    m.status = { data: { configured: true, connected: false, email: null }, isPending: false, isError: false }
    m.tasks = [
      task({ id: 'a' }),
      task({ id: 'b' }),
      task({ id: 'c', date: addDays(today, -3) }),
      task({ id: 'd', date: addDays(today, -1) }),
    ]
    renderPage()
    expect(screen.getByText('2 VENCIDAS · 2 PENDIENTES HOY')).toBeInTheDocument()
  })

  it('si falla el estado de Google, la agenda propia sigue visible con aviso y reintento', () => {
    const refetch = vi.fn()
    m.status = { data: undefined, isPending: false, isError: true, isLoading: false, isFetching: false, refetch }
    m.tasks = [task({ id: 'a', title: 'Llamar al banco' })]
    renderPage()
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo comprobar Google Calendar.')
    // Lo que no depende de Google no desaparece.
    expect(screen.getByText('QUICK_ADD:task')).toBeInTheDocument()
    expect(screen.getByText('Llamar al banco')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(refetch).toHaveBeenCalled()
  })

  it('con el estado de Google desconocido (fallo) no invita a conectar: contradiría el aviso', () => {
    m.status = { data: undefined, isPending: false, isError: true, isLoading: false, isFetching: false, errorUpdateCount: 1, refetch: vi.fn() }
    renderPage()
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.queryByText('Añade Google Calendar')).not.toBeInTheDocument()
  })

  it('al reintentar tras fallar la primera carga, la agenda y el aviso siguen ahí (no vuelve a «Cargando…»)', () => {
    // Lo que da TanStack Query v5 sin `data` durante el refetch: vuelve a «pending», pero errorUpdateCount se conserva.
    m.status = { data: undefined, isPending: true, isError: false, isLoading: true, isFetching: true, errorUpdateCount: 1, refetch: vi.fn() }
    m.tasks = [task({ id: 'a', title: 'Llamar al banco' })]
    renderPage()
    expect(screen.queryByText('Cargando…')).not.toBeInTheDocument()
    expect(screen.getByText('QUICK_ADD:task')).toBeInTheDocument()
    expect(screen.getByText('Llamar al banco')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo comprobar Google Calendar.')
    expect(screen.getByRole('button', { name: 'Reintentando…' })).toBeDisabled()
    expect(screen.queryByText('Añade Google Calendar')).not.toBeInTheDocument()
  })

  it('tras fallar y quedarse sin red (consulta en pausa), el aviso se mantiene con «Reintentar»', () => {
    m.status = { data: undefined, isPending: true, isError: false, isLoading: false, isFetching: false, errorUpdateCount: 1, refetch: vi.fn() }
    renderPage()
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeEnabled()
    expect(screen.getByText('QUICK_ADD:task')).toBeInTheDocument()
  })

  it('si falla un refresco del estado, se mantiene el último estado conocido (conectado)', () => {
    m.status = { data: { configured: true, connected: true, email: 'x' }, isPending: false, isError: true, isFetching: false, refetch: vi.fn() }
    renderPage()
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByText('NEXT_UP')).toBeInTheDocument()
  })

  it('sin consulta en marcha (sin red) no se queda en «Cargando…»', () => {
    m.status = { data: undefined, isPending: true, isError: false, isLoading: false }
    renderPage()
    expect(screen.queryByText('Cargando…')).not.toBeInTheDocument()
    expect(screen.getByText('QUICK_ADD:task')).toBeInTheDocument()
    // Sin saber si Google está conectado, ni aviso ni invitación a conectar.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText('Añade Google Calendar')).not.toBeInTheDocument()
  })

  it('mientras llega el estado por primera vez: «Cargando…»', () => {
    m.status = { data: undefined, isPending: true, isError: false, isLoading: true }
    renderPage()
    expect(screen.getByText('Cargando…')).toBeInTheDocument()
  })
})
