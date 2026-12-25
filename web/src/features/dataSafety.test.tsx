// Datos que se perdían o se pisaban solos: lecturas fallidas o a medias, reintentos y escrituras automáticas.
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defer, resetFake, state, writes } from '../test/fakeSupabase'

vi.mock('../lib/supabase', async () => ({ isSupabaseConfigured: true, supabase: (await import('../test/fakeSupabase')).supabase }))

import { addDays, todayLocal } from '../lib/dates'
import { queryKeys } from '../lib/queryClient'
import type { Habit } from '../types/db'
import { WorkScheduleCard } from './calendar/WorkScheduleCard'
import { useImportContacts } from './contacts/api'
import { emptyInput, parseVcf, toVcf } from './contacts/logic'
import type { Contact } from './contacts/types'
import { AutoGoals } from './goals/AutoGoals'
import { AutoHabits } from './habits/AutoHabits'
import { useSetLog } from './habits/api'
import { HabitDetail } from './habits/HabitDetail'
import { JournalCheckIn } from './journal/JournalCheckIn'
import { SleepCard } from './sleep/SleepCard'
import { useBodyWeights } from './training/api'

const today = todayLocal()
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 }, mutations: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  return { qc, wrapper }
}
const wait = (ms = 60) => act(() => new Promise<void>((r) => setTimeout(r, ms)))

beforeEach(() => {
  resetFake()
  vi.stubGlobal('fetch', () => Promise.reject(new Error('sin red')))
})

describe('contactos: descargar y volver a importar', () => {
  const ana = { ...emptyInput('Ana'), id: '11111111-1111-4111-8111-111111111111', address: 'C/ Mayor 3, 2º' } as unknown as Contact
  const reimport = async (vcf: string) => {
    const { wrapper } = setup()
    const { result } = renderHook(() => useImportContacts(), { wrapper })
    await act(async () => void (await result.current.mutateAsync({ incoming: parseVcf(vcf), existing: [ana] })))
    return writes('contacts')[0].payload as Record<string, unknown>
  }
  it('conserva la dirección', async () => {
    expect((await reimport(toVcf([ana]))).address).toBe('C/ Mayor 3, 2º')
  })
  it('un archivo antiguo, sin dirección, no la borra', async () => {
    const old = toVcf([ana]).replace(/X-LIFEDECK-ADDRESS.*\r\n/, '')
    expect(await reimport(old)).not.toHaveProperty('address')
  })
})

it('horario: si no se pudo leer, no deja editar', async () => {
  let fail = true
  state.handler = (o) =>
    o.table === 'work_schedule' && fail ? { data: null, error: { message: '503' } } : { data: o.single ? null : [], error: null }
  const { wrapper } = setup()
  render(<WorkScheduleCard />, { wrapper })
  expect(await screen.findByText('No se pudo cargar tu horario.')).toBeInTheDocument()
  expect(screen.queryByRole('switch')).toBeNull()
  fail = false
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
  expect(await screen.findByRole('switch', { name: 'Trabajo el lunes' })).toBeInTheDocument()
  expect(writes()).toEqual([])
})

it('meta de pasos: no se escribe con los datos de un solo día mientras llegan los demás', async () => {
  const goal = { id: 'g', title: 'Pasos', auto: 'steps', archived: false, start_value: 0, current_value: 900_000, target_value: 3_000_000, start_date: addDays(today, -100), completed_at: null, sort_order: 0, unit: 'pasos', created_at: '' }
  const goals = defer<{ data: unknown; error: null }>()
  const long = defer<{ data: unknown; error: null }>()
  state.handler = (o) => {
    if (o.table === 'goals' && o.kind === 'select') return goals.promise
    if (o.table === 'garmin_daily') {
      const from = o.filters.find((f) => f[0] === 'gte')![2]
      return from === today ? { data: [{ date: today, steps: 8000 }], error: null } : long.promise
    }
    return { data: [], error: null }
  }
  const { wrapper } = setup()
  render(<AutoGoals today={today} />, { wrapper })
  await wait()
  goals.resolve({ data: [goal], error: null })
  await wait(150)
  expect(writes()).toEqual([])
  long.resolve({ data: Array.from({ length: 101 }, (_, i) => ({ date: addDays(today, i - 100), steps: 9000 })), error: null })
  await waitFor(() => expect(writes('goals')[0]?.payload).toMatchObject({ current_value: 909_000 }))
})

it('suplemento: tomar, deshacer y volver a tomar deja el hábito marcado', async () => {
  const habit = { id: 'h', name: 'Creatina', type: 'boolean', auto: 'supplement', auto_param: 'creatine', days_of_week: ALL_DAYS, target_qty: 1, archived: false, created_at: '2026-01-01T00:00:00Z' }
  const logs: Record<string, unknown>[] = []
  let intake: unknown[] = []
  const dose = (id: string) => [{ id, substance: 'supplement', kind: 'creatine', taken_at: new Date().toISOString(), amount: 5 }]
  state.handler = (o) => {
    if (o.table === 'habits') return { data: [habit], error: null }
    if (o.table === 'habit_logs' && o.kind === 'select') return { data: logs.map((l) => ({ ...l })), error: null }
    if (o.table === 'habit_logs') {
      for (const r of o.payload as Record<string, unknown>[]) {
        const old = logs.find((l) => l.date === r.date)
        if (old) Object.assign(old, r)
        else logs.push({ id: 'l', ...r })
      }
      return { data: null, error: null }
    }
    if (o.table.includes('intake')) return { data: intake, error: null }
    return { data: o.single ? null : [], error: null }
  }
  const { qc, wrapper } = setup()
  render(<AutoHabits today={today} />, { wrapper })
  const step = async (rows: unknown[], want: number) => {
    intake = rows
    await act(async () => void (await qc.invalidateQueries()))
    await waitFor(() => expect(logs.find((l) => l.date === today)?.value).toBe(want))
    await wait()
  }
  await step(dose('a'), 1)
  await step([], 0)
  await step(dose('b'), 1)
})

describe('hábito: guardar solo la nota', () => {
  const save = async (auto: boolean | null, vars: { value: number; keepAuto?: boolean }) => {
    resetFake()
    state.handler = (o) => ({ data: { id: 'l', ...(o.payload as object) }, error: null })
    const { qc, wrapper } = setup()
    if (auto !== null) qc.setQueryData(queryKeys.logs(today, today), [{ id: 'l', habit_id: 'h', user_id: 'u', date: today, value: 4000, skipped: false, auto }])
    const { result } = renderHook(() => useSetLog(), { wrapper })
    await act(async () => void (await result.current.mutateAsync({ habitId: 'h', date: today, note: 'rodilla', ...vars })))
    return (writes('habit_logs')[0].payload as { auto: boolean }).auto
  }
  it('el día sigue siendo automático si lo era; tocar el valor lo hace manual', async () => {
    expect(await save(true, { value: 4000, keepAuto: true })).toBe(true)
    expect(await save(null, { value: 0, keepAuto: true })).toBe(true)
    expect(await save(false, { value: 4000, keepAuto: true })).toBe(false)
    expect(await save(true, { value: 5000 })).toBe(false)
  })
})

it('detalle del hábito: si falla el guardado, la nota escrita sigue en el editor', async () => {
  const habit = { id: 'h', name: 'Leer', type: 'boolean', target_qty: 1, days_of_week: ALL_DAYS, color: 'green', emoji: null, unit: null, reminder_time: null, archived: false, created_at: '2026-01-01T00:00:00Z' } as unknown as Habit
  state.handler = (o) => (o.kind === 'select' ? { data: [], error: null } : new Promise((r) => setTimeout(() => r({ data: null, error: { message: 'x' } }), 50)))
  const { wrapper } = setup()
  render(<HabitDetail habit={habit} days={{ values: new Map(), skipped: new Set(), notes: new Map() }} from={addDays(today, -30)} today={today} onEdit={() => {}} onClose={() => {}} />, { wrapper })
  fireEvent.change(screen.getByLabelText('Nota'), { target: { value: 'dos capítulos' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar día' }))
  expect(await screen.findByText(/No se pudo guardar/)).toBeInTheDocument()
  expect(screen.getByLabelText('Nota')).toHaveValue('dos capítulos')
})

it('diario: si falla el guardado, el texto vuelve al cuadro y se puede reintentar', async () => {
  let fail = true
  state.handler = (o) =>
    o.kind === 'select'
      ? { data: [], error: null }
      : new Promise((r) => setTimeout(() => r(fail ? { data: null, error: { message: 'x' } } : { data: { id: 'j', ...(o.payload as object) }, error: null }), 100))
  const { wrapper } = setup()
  render(<JournalCheckIn />, { wrapper })
  await wait()
  const note = screen.getByLabelText('Nota del día')
  fireEvent.change(note, { target: { value: 'un texto largo' } })
  fireEvent.blur(note)
  expect(await screen.findByText(/No se pudo guardar/)).toBeInTheDocument()
  await wait()
  expect(note).toHaveValue('un texto largo')
  fail = false
  fireEvent.blur(note)
  expect(await screen.findByText('Nota guardada')).toBeInTheDocument()
  expect(writes('journal_entries')).toHaveLength(2)
})

it('sueño: «Levantado» espera a saber si ya había hora', async () => {
  const logs = defer<{ data: unknown; error: null }>()
  state.handler = (o) => (o.table === 'sleep_logs' && o.kind === 'select' ? logs.promise : { data: o.single ? null : [], error: null })
  const { wrapper } = setup()
  render(<SleepCard compact />, { wrapper })
  await wait()
  const button = screen.getByRole('button', { name: /levantado/i })
  expect(button).toBeDisabled()
  fireEvent.click(button)
  await wait()
  expect(writes()).toEqual([])
  logs.resolve({ data: [], error: null })
  await waitFor(() => expect(screen.getByRole('button', { name: /levantado/i })).toBeEnabled())
})

it.each([true, false])('sueño: si no se pueden leer las noches, deja reintentar (compacta: %s)', async (compact) => {
  let down = true
  state.handler = (o) => (o.table === 'sleep_logs' && down ? { data: null, error: { message: '503' } } : { data: o.single ? null : [], error: null })
  const { wrapper } = setup()
  render(<SleepCard compact={compact} />, { wrapper })
  const retry = await screen.findByRole('button', { name: 'Reintentar' })
  down = false
  fireEvent.click(retry)
  await waitFor(() => expect(screen.getByRole('button', { name: /levantado/i })).toBeEnabled())
  expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull()
})

it('pesajes: con más de 1000 llega también el último', async () => {
  const all = Array.from({ length: 1095 }, (_, i) => ({ date: addDays(today, i - 1094), weight_kg: 90 - i * 0.01, body_fat: null, source: 'garmin' }))
  // El servidor corta en 1000 filas por petición.
  state.handler = (o) => ({ data: o.table === 'body_weights' ? all.slice(o.range?.[0] ?? 0, Math.min((o.range?.[1] ?? 999) + 1, (o.range?.[0] ?? 0) + 1000)) : [], error: null })
  const { wrapper } = setup()
  const { result } = renderHook(() => useBodyWeights(), { wrapper })
  await waitFor(() => expect(result.current.data).toHaveLength(1095))
  expect(result.current.data!.at(-1)!.date).toBe(today)
})
