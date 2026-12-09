import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Workout } from '../../types/db'
import type { GarminStatus } from './api'

const save = vi.fn()
const syncMutate = vi.fn()
const connectMutate = vi.fn()
let workouts: Workout[] = []
let status: GarminStatus

vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: {} }))
vi.mock('./api', () => ({
  useWorkouts: () => ({ data: workouts, isPending: false, isError: false }),
  useAthleteProfile: () => ({ data: undefined }),
  useEffectiveProfile: () => ({ sex: null, birth_date: null, height_cm: null, weight_kg: null, max_hr: null, vo2max_running: null, vo2max_cycling: null, lthr: null, garmin_synced_at: null }),
  useBodyWeights: () => ({ data: [] }),
  useLogWeight: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
  useDeleteWeight: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
  useSaveAthleteProfile: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
  useGarminDaily: () => ({ data: [], isPending: false }),
  useGarminHr: () => ({ data: [] }),
  useGarminMetrics: () => ({ data: [{ date: '2026-11-10', vo2max: 53.4, vo2max_cycling: null, fitness_age: 28 }] }),
  useSaveWorkout: () => ({ mutate: save, isPending: false }),
  useDeleteWorkout: () => ({ mutate: vi.fn(), isPending: false }),
  useGarminStatus: () => ({ data: status, isPending: false, isError: false }),
  useSyncGarmin: () => ({ mutate: syncMutate, isPending: false, error: null, data: undefined }),
  useConnectGarmin: () => ({ mutate: connectMutate, isPending: false, isError: false }),
  useDisconnectGarmin: () => ({ mutate: vi.fn(), isPending: false }),
  garminErrorText: () => 'error',
}))

vi.mock('./BestSlot', () => ({ BestSlotCard: () => null }))
vi.mock('./PaceWeatherCard', () => ({ PaceWeather: () => null }))

import { GarminKeyReminder, TrainingPage } from './index'

// Reloj fijo (miércoles a mediodía): con la hora real, un lunes entre las 00:00 y la 01:00 el entreno de
// «hace 1 hora» caía en la semana anterior y el historial salía vacío. Solo se falsea Date: los temporizadores siguen reales.
vi.useFakeTimers({ now: new Date(2026, 10, 18, 12, 0), toFake: ['Date'] })
afterAll(() => {
  vi.useRealTimers()
})

const now = Date.now()
const iso = (msFromNow: number) => new Date(now + msFromNow).toISOString()
const DAY = 86_400_000

function workout(over: Partial<Workout>): Workout {
  return {
    id: 'w1',
    user_id: 'u1',
    kind: 'run',
    source: 'garmin',
    external_id: '1',
    title: 'Rodaje',
    started_at: iso(-60 * 60_000),
    duration_min: 30,
    distance_km: 6,
    avg_hr: 150,
    max_hr: 170,
    calories: null,
    rpe: null,
    note: null,
    data: { pace_s_km: 300, sport: 'running' },
    created_at: iso(0),
    ...over,
  }
}

const renderPage = () => render(<MemoryRouter><TrainingPage /></MemoryRouter>)

describe('TrainingPage', () => {
  beforeEach(() => {
    localStorage.clear()
    save.mockClear()
    syncMutate.mockClear()
    connectMutate.mockClear()
    workouts = []
    status = {
      configured: true,
      connected: true,
      display_name: 'Ángela',
      key_expires_at: iso(200 * DAY),
      key_expired: false,
      last_sync_at: iso(-60_000),
      backfill_done: true,
    }
  })

  it('pestaña Rendimiento: VO2max, predicciones, récords y detalle', () => {
    localStorage.clear()
    workouts = [
      workout({ data: { pace_s_km: 270, sport: 'running', m: { best_5k: 1230, cadence: 172 }, zones: [300, 1200, 200, 50, 0] } }),
    ]
    renderPage()
    fireEvent.click(screen.getByRole('radio', { name: 'Rendimiento' }))
    expect(screen.getByRole('region', { name: 'Forma aeróbica' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Predicciones' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Récords' })).toBeTruthy()
    expect(screen.getByText('53,4')).toBeTruthy()
    expect(screen.getByText('Edad física 28')).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'Diario' }))
    expect(screen.queryByRole('region', { name: 'Predicciones' })).toBeNull()
  })

  it('historial: solo la semana actual y flechas para ir a semanas pasadas', () => {
    workouts = Array.from({ length: 3 }, (_, k) =>
      workout({ id: `w${k}`, external_id: String(k), title: `Sesión ${k}`, started_at: iso(-k * 7 * DAY - 60_000) }),
    )
    renderPage()
    expect(screen.queryByText('Sesión 1')).toBeNull()
    expect((screen.getAllByRole('button', { name: 'Semana siguiente' }).at(-1) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getAllByRole('button', { name: 'Semana anterior' }).at(-1)!)
    expect(screen.queryByText('Sesión 1')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Volver a esta semana' }))
    expect(screen.queryByText('Sesión 1')).toBeNull()
  })

  it('pinta la carrera importada con su badge y métricas; solo deja editar RPE y nota', () => {
    workouts = [workout({})]
    renderPage()
    expect(screen.getByText('vía Garmin')).toBeInTheDocument()
    expect(screen.getByText('6,0 km · 5:00 /km · 150 ppm')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Rodaje/ }))
    expect(screen.queryByRole('radiogroup', { name: 'Tipo' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'RPE 7' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(save).toHaveBeenCalledWith({ id: 'w1', patch: { rpe: 7, note: null, muscle_groups: [] } }, expect.anything())
    // sync reciente: no auto-sincroniza
    expect(syncMutate).not.toHaveBeenCalled()
  })

  it('detalle del importado: kcal y desnivel de cuatro cifras con punto de millar', () => {
    workouts = [workout({ calories: 1234, data: { pace_s_km: 300, sport: 'running', elev_m: 1520 } })]
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /Rodaje/ }))
    // Antes: «máx 170 ppm · +1520 m · 1234 kcal».
    expect(screen.getByText('máx 170 ppm · +1.520 m · 1.234 kcal')).toBeInTheDocument()
  })

  it('pulsar un día de la semana: vacío → apuntar; con varias sesiones → elegir', () => {
    renderPage()
    // El lector de pantalla oye el día entero, no la inicial («X» se leería «equis»).
    expect(screen.getByRole('button', { name: 'lunes: descanso. Apuntar sesión' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'miércoles: descanso. Apuntar sesión' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'domingo: descanso' })).toBeDisabled()
    fireEvent.click(screen.getAllByRole('button', { name: /Apuntar sesión/ })[0])
    expect(screen.getAllByText('Nuevo entreno').length).toBeGreaterThan(0)
  })

  it('semana anterior: se navega y todos sus días permiten apuntar', () => {
    renderPage()
    expect(screen.queryByRole('button', { name: 'Semana siguiente' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Semana anterior' }))
    expect(screen.getByText('Semana pasada')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Apuntar sesión|Ver o editar/ })).toHaveLength(7)
    fireEvent.click(screen.getByRole('button', { name: 'Semana siguiente' }))
    expect(screen.getByText('Esta semana')).toBeInTheDocument()
    // Varias semanas atrás: tocar la etiqueta vuelve a la actual; la racha se rotula "actual".
    fireEvent.click(screen.getByRole('button', { name: 'Semana anterior' }))
    fireEvent.click(screen.getByRole('button', { name: 'Semana anterior' }))
    expect(screen.getByRole('img', { name: /^Racha actual/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Volver a esta semana/ }))
    expect(screen.getByText('Esta semana')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Semana siguiente' })).toBeNull()
  })

  it('día con dos sesiones abre la lista del día', () => {
    workouts = [
      workout({ id: 'a', external_id: 'a', title: 'Mañana', started_at: iso(-60_000) }),
      workout({ id: 'b', external_id: 'b', title: 'Tarde', started_at: iso(-30_000) }),
    ]
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'miércoles: Carrera, Carrera. Ver o editar' }))
    expect(screen.getByRole('button', { name: /Añadir sesión este día/ })).toBeInTheDocument()
  })

  it('nuevo entreno de fuerza con "+ serie" duplicando la última', () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo entreno' }))
    fireEvent.click(screen.getByRole('button', { name: 'Pierna' }))
    fireEvent.click(screen.getByRole('button', { name: /Ejercicios y pesos/ }))
    fireEvent.change(screen.getByLabelText('Ejercicio 1'), { target: { value: 'Sentadilla' } })
    fireEvent.change(screen.getByLabelText('Repeticiones serie 1 de Sentadilla'), { target: { value: '5' } })
    fireEvent.change(screen.getByLabelText('Kg serie 1 de Sentadilla'), { target: { value: '100' } })
    fireEvent.click(screen.getByRole('button', { name: '+ serie' }))
    expect(screen.getByLabelText('Kg serie 2 de Sentadilla')).toHaveValue('100')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    const arg = save.mock.calls[0][0] as { input: { kind: string; data: unknown } }
    expect(arg.input.kind).toBe('strength')
    expect(arg.input.data).toEqual({ exercises: [{ name: 'Sentadilla', sets: [{ reps: 5, kg: 100 }, { reps: 5, kg: 100 }] }] })
    expect((arg.input as unknown as { muscle_groups: string[] }).muscle_groups).toEqual(['legs'])
  })

  it('la hoja se rellena de nuevo en cada apertura: tras ver un importado, «Nuevo entreno» sale en blanco', () => {
    workouts = [workout({ note: 'Piernas cargadas' })]
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /Rodaje/ }))
    expect(screen.getByDisplayValue('Piernas cargadas')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo entreno' }))
    expect(screen.queryByDisplayValue('Piernas cargadas')).toBeNull()
    expect(screen.getByRole('radiogroup', { name: 'Tipo' })).toBeInTheDocument()
  })

  it('renovar la clave desde Rendimiento salta al Diario con el formulario abierto', () => {
    localStorage.setItem('lifedeck:training-tab', 'perf')
    status = { ...status, key_expires_at: iso(5 * DAY), key_expired: false }
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Renovar' }))
    expect(screen.getByRole('radio', { name: 'Diario' })).toBeChecked()
    expect(screen.getByRole('form', { name: 'Conectar Garmin' })).toBeInTheDocument()
  })

  it('auto-sincroniza al abrir si la última sync es vieja', () => {
    status = { ...status, last_sync_at: iso(-60 * 60_000) }
    renderPage()
    expect(syncMutate).toHaveBeenCalledTimes(1)
  })

  it('sin conectar: formulario con clave tipo password y caducidad 1 año por defecto', () => {
    status = { ...status, connected: false, display_name: null, key_expires_at: null, last_sync_at: null, backfill_done: false }
    renderPage()
    const input = screen.getByLabelText('Clave personal de Garmin')
    expect(input).toHaveAttribute('type', 'password')
    expect(screen.getByLabelText('Caducidad de la clave')).toHaveValue('365')
    fireEvent.change(input, { target: { value: 'gpk_secret_key_123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Conectar' }))
    const arg = connectMutate.mock.calls[0][0] as { apiKey: string; expiresAt: string }
    expect(arg.apiKey).toBe('gpk_secret_key_123456')
    expect(Math.round((Date.parse(arg.expiresAt) - Date.now()) / DAY)).toBe(365)
    expect(syncMutate).not.toHaveBeenCalled()
  })
})

describe('GarminKeyReminder', () => {
  const renderReminder = () => render(<MemoryRouter><GarminKeyReminder /></MemoryRouter>)

  it('no pinta nada con la clave lejos de caducar', () => {
    status = { ...status, key_expires_at: iso(100 * DAY), key_expired: false }
    const { container } = renderReminder()
    expect(container).toBeEmptyDOMElement()
  })

  it('avisa a 14 días o menos y enlaza a /training para renovar', () => {
    status = { ...status, connected: true, key_expires_at: iso(10 * DAY - 60_000), key_expired: false }
    renderReminder()
    expect(screen.getByText('La clave de Garmin caduca en 10 días — renuévala')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Renovar' })).toHaveAttribute('href', '/training?garmin=renew')
  })

  it('caducada', () => {
    status = { ...status, connected: true, key_expires_at: iso(-DAY), key_expired: true }
    renderReminder()
    expect(screen.getByText('La clave de Garmin ha caducado — renuévala')).toBeInTheDocument()
  })
})
