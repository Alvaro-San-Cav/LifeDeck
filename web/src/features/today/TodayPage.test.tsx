import { fireEvent, render, screen, act } from '@testing-library/react'
import type { Habit, HabitLog } from '../../types/db'
import { addDays, todayLocal } from '../../lib/dates'

const mutate = vi.fn()
const createMutate = vi.fn()
const reorderMutate = vi.fn()
let habits: Habit[] = []
let logs: HabitLog[] = []

vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: {} }))

vi.mock('../sleep', () => ({ SleepCard: () => null, SleepCardLink: () => null }))
vi.mock('../training/KeyReminder', () => ({ GarminKeyReminder: () => null }))
vi.mock('../training/api', () => ({
  useEffectiveProfile: () => ({ sex: null, birth_date: null, height_cm: null, weight_kg: null, max_hr: null, vo2max_running: null, vo2max_cycling: null, lthr: null, garmin_synced_at: null }),
  useWorkouts: () => ({ data: undefined }),
}))
vi.mock('./hub', () => ({ QuickActions: () => null, Telemetry: () => null, StatusLine: () => null, Explore: () => null, MapCard: () => null }))
vi.mock('../weather/DayNotes', () => ({ DayNotes: () => null }))
vi.mock('./hub/Briefing', () => ({ Briefing: () => null }))
vi.mock('../advice/AdvicePanel', () => ({ AdvicePanel: () => null }))
vi.mock('../habits/AutoHabits', () => ({ AutoHabits: () => null }))
vi.mock('../goals/AutoGoals', () => ({ AutoGoals: () => null }))
vi.mock('../training/BirthdayCard', () => ({ BirthdayCard: () => null }))
vi.mock('../contacts/TodayBirthdays', () => ({ TodayBirthdays: () => null }))

vi.mock('../habits/api', () => {
  const mutation = (fn: typeof mutate) => ({ mutate: fn, mutateAsync: fn, isPending: false, isError: false, error: null })
  return {
    useHabits: () => ({ data: habits, isPending: false, error: null, refetch: vi.fn() }),
    useLogs: () => ({ data: logs, isPending: false, error: null, refetch: vi.fn() }),
    useSetLog: () => mutation(mutate),
    useCreateHabit: () => mutation(createMutate),
    useUpdateHabit: () => mutation(vi.fn()),
    useArchiveHabit: () => mutation(vi.fn()),
    useDeleteHabit: () => mutation(vi.fn()),
    useReorderHabits: () => mutation(reorderMutate),
    useUnarchiveHabit: () => ({ ...mutation(vi.fn()), variables: undefined }),
    useArchivedHabits: () => ({ data: [], isPending: false, fetchStatus: 'idle', error: null, refetch: vi.fn() }),
  }
})

import { formatDayEs } from './format'
import { TodayPage } from './index'

const ALL = [0, 1, 2, 3, 4, 5, 6]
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
    days_of_week: ALL,
    reminder_time: null,
    sort_order: 0,
    archived: false,
    created_at: '2026-01-01T00:00:00Z',
    ...over,
  }
}
function log(habit_id: string, date: string, value: number): HabitLog {
  return { id: `${habit_id}-${date}`, habit_id, user_id: 'u', date, value, note: null, skipped: false, updated_at: '' }
}

const today = todayLocal()

beforeEach(() => {
  mutate.mockReset()
  createMutate.mockReset()
  reorderMutate.mockReset()
  habits = []
  logs = []
})

describe('TodayPage', () => {
  it('formatea la fecha en español', () => {
    expect(formatDayEs('2026-11-15')).toBe('domingo, 15 nov')
  })

  it('un toque marca un hábito sí/no como hecho', () => {
    habits = [habit({})]
    render(<TodayPage />)
    fireEvent.click(screen.getByRole('button', { name: /Leer: pendiente/ }))
    expect(mutate).toHaveBeenCalledWith({ habitId: 'h1', date: today, value: 1 })
  })

  it('un toque sobre un hábito hecho lo deshace', () => {
    habits = [habit({})]
    logs = [log('h1', today, 1)]
    render(<TodayPage />)
    // Anillo del resumen + cabecera de la sección.
    expect(screen.getAllByText('1/1')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: /Leer: hecho/ }))
    expect(mutate).toHaveBeenCalledWith({ habitId: 'h1', date: today, value: 0 })
  })

  it('un toque en cantidad suma 1 y muestra progreso', () => {
    habits = [habit({ id: 'w', name: 'Beber agua', emoji: 'water', type: 'quantity', target_qty: 8, unit: 'vasos' })]
    logs = [log('w', today, 3)]
    render(<TodayPage />)
    expect(screen.getByText('3/8 vasos')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Beber agua:/ }))
    expect(mutate).toHaveBeenCalledWith({ habitId: 'w', date: today, value: 4 })
  })

  it('long-press en cantidad abre el ajuste fino sin sumar', () => {
    vi.useFakeTimers()
    try {
      habits = [habit({ id: 'w', name: 'Beber agua', type: 'quantity', target_qty: 8, unit: 'vasos' })]
      logs = [log('w', today, 3)]
      render(<TodayPage />)
      const row = screen.getByRole('button', { name: /^Beber agua:/ })
      fireEvent.pointerDown(row, { pointerType: 'touch', clientX: 0, clientY: 0 })
      act(() => {
        vi.advanceTimersByTime(600)
      })
      fireEvent.pointerUp(row)
      fireEvent.click(row)
      expect(mutate).not.toHaveBeenCalled()
      const input = screen.getByRole('spinbutton')
      expect(input).toHaveValue(3)
      fireEvent.click(screen.getByRole('button', { name: 'Sumar 1' }))
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
      expect(mutate).toHaveBeenCalledWith({ habitId: 'w', date: today, value: 4, skipped: false, note: null })
    } finally {
      vi.useRealTimers()
    }
  })

  it('muestra la racha', () => {
    habits = [habit({})]
    const y = new Date(today + 'T00:00:00Z')
    y.setUTCDate(y.getUTCDate() - 1)
    logs = [log('h1', y.toISOString().slice(0, 10), 1)]
    render(<TodayPage />)
    expect(screen.getByText('1 día seguido')).toBeInTheDocument()
  })

  it('sin hábitos no pinta la sección Hábitos', () => {
    render(<TodayPage />)
    expect(screen.queryByRole('heading', { name: /Hábitos/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/Sin hábitos/)).not.toBeInTheDocument()
  })

  it('en modo edición un toque abre los detalles y desde ahí se edita', () => {
    habits = [habit({})]
    render(<TodayPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Detalles de Leer' }))
    expect(mutate).not.toHaveBeenCalled()
    expect(screen.getByText('Mejor racha')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Borrar' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    expect(screen.getByText('Editar hábito')).toBeInTheDocument()
    expect(screen.getByLabelText('Nombre')).toHaveValue('Leer')
    expect(screen.getByRole('radio', { name: 'Leer' })).toHaveAttribute('aria-checked', 'true')
  })

  it('el icono de la fila abre los detalles sin marcar', () => {
    habits = [habit({})]
    render(<TodayPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Detalles de Leer' }))
    expect(mutate).not.toHaveBeenCalled()
    expect(screen.getByText('Racha actual')).toBeInTheDocument()
  })

  it('en modo edición se reordena con subir/bajar', () => {
    habits = [habit({ id: 'a', name: 'Leer', sort_order: 0 }), habit({ id: 'b', name: 'Correr', sort_order: 1 })]
    render(<TodayPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    expect(screen.getByRole('button', { name: 'Subir Leer' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Subir Correr' }))
    expect(reorderMutate).toHaveBeenCalledWith([expect.objectContaining({ id: 'b' }), expect.objectContaining({ id: 'a' })])
  })

  it('en modo edición abre los archivados', () => {
    habits = [habit({})]
    render(<TodayPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Archivados' }))
    expect(screen.getByText('Nada archivado')).toBeInTheDocument()
  })

  it('muestra el resumen del día', () => {
    habits = [habit({ id: 'a' }), habit({ id: 'b', name: 'Correr' })]
    logs = [log('a', today, 1)]
    render(<TodayPage />)
    expect(screen.getByText('1 de 2 hechos')).toBeInTheDocument()
    expect(screen.getByText('Te queda 1 hábito')).toBeInTheDocument()
  })

  it('no hay emojis en la interfaz', () => {
    habits = [habit({}), habit({ id: 'w', name: 'Beber agua', emoji: '💧', type: 'quantity', target_qty: 8, unit: 'vasos' })]
    const { container } = render(<TodayPage />)
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u)
  })
})

const yesterday = addDays(today, -1)
function fullLog(habit_id: string, date: string, over: Partial<HabitLog>): HabitLog {
  return { ...log(habit_id, date, 0), ...over }
}
function longPress(el: HTMLElement) {
  vi.useFakeTimers()
  try {
    fireEvent.pointerDown(el, { pointerType: 'touch', clientX: 0, clientY: 0 })
    act(() => {
      vi.advanceTimersByTime(600)
    })
    fireEvent.pointerUp(el)
    fireEvent.click(el)
  } finally {
    vi.useRealTimers()
  }
}

describe('TodayPage: días pasados', () => {
  it('navega a ayer, marca en esa fecha y vuelve a hoy', () => {
    habits = [habit({})]
    render(<TodayPage />)
    expect(screen.getByRole('heading', { level: 1, name: 'Hoy' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Día siguiente' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Día anterior' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Ayer' })).toBeInTheDocument()
    expect(screen.getByText('Quedó 1 sin hacer')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Leer: pendiente/ }))
    expect(mutate).toHaveBeenCalledWith({ habitId: 'h1', date: yesterday, value: 1 })
    fireEvent.click(screen.getByRole('button', { name: 'Volver a hoy' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Hoy' })).toBeInTheDocument()
  })

  it('no muestra hábitos creados después de la fecha elegida', () => {
    habits = [habit({ created_at: `${today}T08:00:00Z` })]
    render(<TodayPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Día anterior' }))
    expect(screen.getByText('Ese día no tocaba nada')).toBeInTheDocument()
  })

  it('no deja ir más atrás del límite', () => {
    habits = [habit({})]
    render(<TodayPage />)
    const prev = screen.getByRole('button', { name: 'Día anterior' })
    for (let i = 0; i < 70; i++) if (!(prev as HTMLButtonElement).disabled) fireEvent.click(prev)
    expect(prev).toBeDisabled()
    expect(screen.getByText('Hace 60 días')).toBeInTheDocument()
  })
})

describe('TodayPage: saltar, notas y deshacer', () => {
  it('un hábito saltado no cuenta en el total y se ve como saltado', () => {
    habits = [habit({ id: 'a' }), habit({ id: 'b', name: 'Correr' })]
    logs = [fullLog('a', today, { skipped: true })]
    render(<TodayPage />)
    expect(screen.getByRole('button', { name: /Leer: saltado/ })).toBeInTheDocument()
    expect(screen.getByText('0 de 1 hecho')).toBeInTheDocument()
    expect(screen.getByText(/1 saltado/)).toBeInTheDocument()
  })

  it('todos saltados = día en pausa', () => {
    habits = [habit({})]
    logs = [fullLog('h1', today, { skipped: true })]
    render(<TodayPage />)
    expect(screen.getByText('Día en pausa')).toBeInTheDocument()
  })

  it('long-press abre el día: saltar hoy guarda skipped y ofrece deshacer', () => {
    habits = [habit({})]
    render(<TodayPage />)
    longPress(screen.getByRole('button', { name: /^Leer:/ }))
    fireEvent.click(screen.getByRole('switch', { name: 'Saltar hoy' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(mutate).toHaveBeenCalledWith({ habitId: 'h1', date: today, value: 0, skipped: true, note: null })
    expect(screen.getByText('Leer saltado')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }))
    expect(mutate).toHaveBeenLastCalledWith({ habitId: 'h1', date: today, value: 0, skipped: false, note: null })
  })

  it('guarda una nota del día', () => {
    habits = [habit({})]
    logs = [log('h1', today, 1)]
    render(<TodayPage />)
    longPress(screen.getByRole('button', { name: /^Leer:/ }))
    fireEvent.change(screen.getByLabelText('Nota'), { target: { value: '  20 páginas  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(mutate).toHaveBeenCalledWith({ habitId: 'h1', date: today, value: 1, skipped: false, note: '20 páginas' })
  })

  it('la fila indica que hay nota', () => {
    habits = [habit({})]
    logs = [fullLog('h1', today, { note: 'bien' })]
    render(<TodayPage />)
    expect(screen.getByRole('button', { name: /Leer: pendiente.*con nota/ })).toBeInTheDocument()
  })

  it('tras marcar aparece "Deshacer" que restaura el valor anterior y se oculta solo', () => {
    vi.useFakeTimers()
    try {
      habits = [habit({})]
      render(<TodayPage />)
      fireEvent.click(screen.getByRole('button', { name: /Leer: pendiente/ }))
      expect(screen.getByText('Leer hecho')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }))
      expect(mutate).toHaveBeenLastCalledWith({ habitId: 'h1', date: today, value: 0, skipped: false })
      expect(screen.queryByRole('button', { name: 'Deshacer' })).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: /Leer: pendiente/ }))
      expect(screen.getByRole('button', { name: 'Deshacer' })).toBeInTheDocument()
      act(() => {
        vi.advanceTimersByTime(4100)
      })
      expect(screen.queryByRole('button', { name: 'Deshacer' })).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('TodayPage: deshacer obsoleto y vuelta a Hoy', () => {
  it('guardar en la hoja del día descarta el "Deshacer" del toque anterior', () => {
    habits = [habit({})]
    render(<TodayPage />)
    fireEvent.click(screen.getByRole('button', { name: /Leer: pendiente/ }))
    expect(screen.getByText('Leer hecho')).toBeInTheDocument()
    longPress(screen.getByRole('button', { name: /^Leer:/ }))
    fireEvent.change(screen.getByLabelText('Nota'), { target: { value: 'nota' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(screen.queryByText('Leer hecho')).not.toBeInTheDocument()
    // El aviso nuevo deshace lo guardado en la hoja, no el toque.
    fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }))
    expect(mutate).toHaveBeenLastCalledWith({ habitId: 'h1', date: today, value: 0, skipped: false, note: null })
  })

  it('el evento lifedeck:hub-home vuelve a hoy y sale de edición', () => {
    habits = [habit({})]
    render(<TodayPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Día anterior' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Ayer' })).toBeInTheDocument()
    act(() => {
      window.dispatchEvent(new CustomEvent('lifedeck:hub-home'))
    })
    expect(screen.getByRole('heading', { level: 1, name: 'Hoy' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    expect(screen.getByRole('button', { name: 'Listo' })).toBeInTheDocument()
    act(() => {
      window.dispatchEvent(new CustomEvent('lifedeck:hub-home'))
    })
    expect(screen.queryByRole('button', { name: 'Listo' })).not.toBeInTheDocument()
  })

  it('muestra la cabecera de hábitos con hechos/total', () => {
    habits = [habit({ id: 'a' }), habit({ id: 'b', name: 'Correr' })]
    logs = [log('a', today, 1)]
    render(<TodayPage />)
    expect(screen.getByRole('heading', { level: 2, name: /Hábitos/ })).toHaveTextContent('1/2')
  })
})

describe('TodayPage: hábitos de evitar', () => {
  const avoid = () =>
    habit({ id: 'f', name: 'Fumar', type: 'avoid' as Habit['type'], days_of_week: [0], created_at: `${addDays(today, -9)}T08:00:00Z` })

  it('muestra los días sin recaer y un toque registra una recaída', () => {
    habits = [avoid()]
    render(<TodayPage />)
    expect(screen.getByText('10 días sin fumar')).toBeInTheDocument()
    // Contadores, no tareas: sin hábitos normales no hay resumen "hechos".
    expect(screen.queryByText('Todo hecho')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Fumar: 10 días sin fumar/ }))
    expect(mutate).toHaveBeenCalledWith({ habitId: 'f', date: today, value: 1 })
    expect(screen.getByText('Recaída registrada: Fumar')).toBeInTheDocument()
  })

  it('no cuentan en el resumen del día (igual que en Progreso)', () => {
    habits = [avoid(), habit({})]
    render(<TodayPage />)
    expect(screen.getByText('0 de 1 hecho')).toBeInTheDocument()
  })

  it('con recaída hoy: 0 días', () => {
    habits = [avoid()]
    logs = [log('f', addDays(today, -3), 1), log('f', today, 1)]
    render(<TodayPage />)
    expect(screen.getByText('0 días sin fumar')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Fumar: recaída hoy/ }))
    expect(mutate).toHaveBeenCalledWith({ habitId: 'f', date: today, value: 0 })
  })
})

describe('HabitDetail: editar historial y notas', () => {
  it('elige ayer en el calendario mensual y lo marca como hecho', () => {
    habits = [habit({})]
    render(<TodayPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Detalles de Leer' }))
    if (yesterday.slice(0, 7) !== today.slice(0, 7)) fireEvent.click(screen.getByRole('button', { name: 'Mes anterior' }))
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${formatDayEs(yesterday)}:`) }))
    expect(screen.getByRole('heading', { level: 3, name: 'Ayer' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'Hecho' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar día' }))
    expect(mutate).toHaveBeenCalledWith(
      { habitId: 'h1', date: yesterday, value: 1, skipped: false, note: null },
      expect.anything(),
    )
  })

  it('lista las notas recientes', () => {
    habits = [habit({})]
    logs = [fullLog('h1', yesterday, { value: 1, note: 'Capítulo 3' })]
    render(<TodayPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Detalles de Leer' }))
    expect(screen.getByText('Notas recientes')).toBeInTheDocument()
    expect(screen.getByText('Capítulo 3')).toBeInTheDocument()
  })

  it('sin notas muestra un estado vacío', () => {
    habits = [habit({})]
    render(<TodayPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Detalles de Leer' }))
    expect(screen.getByText(/Aún no hay notas/)).toBeInTheDocument()
  })
})

describe('HabitSheet: tipo Evitar', () => {
  it('crea un hábito de evitar sin días ni recordatorio', () => {
    habits = [habit({})]
    render(<TodayPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    fireEvent.click(screen.getByRole('button', { name: /Nuevo hábito/ }))
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Fumar' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Evitar' }))
    expect(screen.queryByRole('switch', { name: 'Recordatorio' })).not.toBeInTheDocument()
    expect(screen.queryByText('Días')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Crear' }))
    expect(createMutate).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Fumar', type: 'avoid', target_qty: 1, unit: null, days_of_week: ALL, reminder_time: null }),
    )
  })
})
