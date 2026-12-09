import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { todayLocal } from '../../../lib/dates'

type Q = { data?: unknown; isPending: boolean; isError: boolean; refetch: () => void }
const q = (data: unknown, over: Partial<Q> = {}): Q => ({ data, isPending: false, isError: false, refetch: vi.fn(), ...over })

let gcal: Q
let events: Q
let workouts: Q
let snapshots: Q
let sleep: Q
let goals: Q

vi.mock('../../calendar/api', () => ({ useGcalStatus: () => gcal, useGcalEvents: () => events }))
vi.mock('../../calendar/tasks', () => ({ useTasks: () => ({ data: [] }) }))
vi.mock('../../training/api', () => ({ useWorkouts: () => workouts }))
vi.mock('../../finance/api', () => ({ useFinanceSnapshots: () => snapshots }))
vi.mock('../../sleep/api', () => ({ useSleepLogs: () => sleep, useSleepSettings: () => ({ data: undefined }) }))
vi.mock('../../progress/api', () => ({ useProgressGoals: () => goals }))
vi.mock('./Vitals', () => ({ Body: () => null, Weather: () => null }))

import { Telemetry } from './Telemetry'

const today = todayLocal()

function renderTelemetry() {
  return render(
    <MemoryRouter>
      <Telemetry today={today} />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  gcal = q({ configured: true, connected: false, email: null })
  events = q(undefined, { isPending: true })
  workouts = q([])
  snapshots = q([])
  sleep = q([])
  goals = q([])
})

describe('Telemetry', () => {
  it('estados vacíos y enlaces a cada página', () => {
    renderTelemetry()
    expect(screen.getByRole('heading', { level: 2, name: /Telemetría/ })).toBeInTheDocument()
    expect(screen.getByText('SIN TAREAS PENDIENTES')).toBeInTheDocument()
    expect(screen.getByText('0 SES')).toBeInTheDocument()
    expect(screen.getByText('RACHA 0 SEM')).toBeInTheDocument()
    expect(screen.getByText('SIN DATOS DEL MES')).toBeInTheDocument()
    expect(screen.getByText('SIN METAS · crear ›')).toBeInTheDocument()
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'))
    expect(hrefs).toEqual(['/calendar', '/training', '/finance', '/sleep', '/goals'])
  })

  it('mientras carga cada módulo muestra un esqueleto propio', () => {
    workouts = q(undefined, { isPending: true })
    renderTelemetry()
    expect(screen.getByLabelText('Entreno: cargando')).toHaveClass('skel')
    // Los demás no esperan al lento.
    expect(screen.getByText('SIN DATOS DEL MES')).toBeInTheDocument()
  })

  it('si falla, "SIN SEÑAL" y un toque reintenta sin navegar', () => {
    const refetch = vi.fn()
    snapshots = q(undefined, { isError: true, refetch })
    renderTelemetry()
    const mod = screen.getByRole('link', { name: 'Finanzas: sin señal. Reintentar' })
    fireEvent.click(mod)
    expect(refetch).toHaveBeenCalled()
  })

  it('finanzas y metas con datos', () => {
    snapshots = q([{ month: today.slice(0, 7), data: { ingresos: 2000, gastos: 1500 } }])
    goals = q([
      { start_value: 0, current_value: 1, target_value: 10, start_date: '2020-01-01', deadline: null, completed_at: null, archived: false },
    ])
    renderTelemetry()
    expect(screen.getByText(/1\.500/)).toBeInTheDocument()
    expect(screen.getByText('25 %')).toBeInTheDocument()
    expect(screen.getByText('ACTIVAS')).toBeInTheDocument()
  })

  it('agenda conectada sin eventos', () => {
    gcal = q({ configured: true, connected: true, email: 'x' })
    events = q([])
    renderTelemetry()
    expect(screen.getByText('SIN EVENTOS · 7 DÍAS')).toBeInTheDocument()
  })
})
