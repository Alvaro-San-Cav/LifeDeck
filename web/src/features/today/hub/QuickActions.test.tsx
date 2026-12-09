import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { todayLocal } from '../../../lib/dates'

const wake = vi.fn()
const bed = vi.fn()
const sfx = vi.fn()
let gcal: { data?: { configured: boolean; connected: boolean; email: string | null }; isPending: boolean } = {
  data: { configured: true, connected: false, email: null },
  isPending: false,
}
let snapshots: { month: string; data: Record<string, unknown> }[] | undefined = []
let moods: { date: string; mood: number | null }[] = []

vi.mock('../../../lib/sfx', () => ({ playSfx: (k: string) => sfx(k) }))
vi.mock('../../sleep/api', () => ({
  useSleepLogs: () => ({ data: [] }),
  useLogWake: () => ({ mutate: wake }),
  useLogBed: () => ({ mutate: bed }),
}))
vi.mock('../../training/api', () => ({ useWorkouts: () => ({ data: [] }) }))
vi.mock('../../finance/api', () => ({
  useFinanceSnapshots: () => ({ data: snapshots }),
  useFinanceCategories: () => ({ data: [] }),
}))
vi.mock('../../calendar/api', () => ({
  useGcalStatus: () => gcal,
  useGcalEvents: () => ({ data: [] }),
}))
vi.mock('../../journal/api', () => ({ useJournal: () => ({ data: moods }) }))
vi.mock('../../training/WorkoutSheet', () => ({ WorkoutSheet: () => <div>hoja-entreno</div> }))
vi.mock('../../finance/EntrySheet', () => ({ EntrySheet: () => <div>hoja-gasto</div> }))
vi.mock('../../calendar/EventSheet', () => ({ EventSheet: () => <div>hoja-evento</div> }))
vi.mock('../../journal/JournalCheckIn', () => ({ JournalCheckIn: () => <div>check-in</div> }))
vi.mock('../../intake/HubRow', () => ({ IntakeQuickRow: () => null }))
vi.mock('../../sleep/tonight', () => ({ useTonightBed: () => null, minutesToHHMM: () => '' }))
vi.mock('../../capture/CaptureBar', () => ({ CaptureBar: () => null }))

import { QuickActions } from './QuickActions'

const today = todayLocal()

function renderActions(onNewHabit = vi.fn(), habitCount: number | null = 3) {
  render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<QuickActions today={today} habitCount={habitCount} onNewHabit={onNewHabit} />} />
        <Route path="/calendar" element={<p>pagina-agenda</p>} />
        <Route path="/sleep" element={<p>pagina-sueno</p>} />
      </Routes>
    </MemoryRouter>,
  )
  return onNewHabit
}

beforeEach(() => {
  wake.mockReset()
  bed.mockReset()
  sfx.mockReset()
  gcal = { data: { configured: true, connected: false, email: null }, isPending: false }
  snapshots = []
  moods = []
})

describe('QuickActions', () => {
  it('muestra los seis atajos con su sección', () => {
    renderActions()
    expect(screen.getByRole('heading', { level: 2, name: /Acciones/ })).toBeInTheDocument()
    for (const name of ['Nuevo entreno', 'Nuevo gasto', 'Abrir agenda', 'Check-in de ánimo', 'Nuevo hábito']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument()
    }
    expect(screen.getAllByRole('button')).toHaveLength(6)
  })

  it('+ HÁBITO llama a onNewHabit y muestra el nº de hábitos', () => {
    const onNew = renderActions(vi.fn(), 7)
    const tile = screen.getByRole('button', { name: 'Nuevo hábito' })
    expect(tile).toHaveTextContent('7')
    fireEvent.click(tile)
    expect(onNew).toHaveBeenCalled()
  })

  it('sin datos aún, la meta es "--"', () => {
    snapshots = undefined
    renderActions(vi.fn(), null)
    expect(screen.getByRole('button', { name: 'Nuevo hábito' })).toHaveTextContent('--')
    expect(screen.getByRole('button', { name: 'Nuevo gasto' })).toHaveTextContent('--')
  })

  it('agenda sin conectar: meta OFF y lleva a /calendar', () => {
    renderActions()
    const tile = screen.getByRole('button', { name: 'Abrir agenda' })
    expect(tile).toHaveTextContent('OFF')
    fireEvent.click(tile)
    expect(screen.getByText('pagina-agenda')).toBeInTheDocument()
  })

  it('agenda conectada: abre la hoja de evento', () => {
    gcal = { data: { configured: true, connected: true, email: 'x' }, isPending: false }
    renderActions()
    const tile = screen.getByRole('button', { name: 'Nuevo evento' })
    expect(tile).toHaveTextContent('0 HOY')
    fireEvent.click(tile)
    expect(screen.getByText('hoja-evento')).toBeInTheDocument()
  })

  it('entreno y gasto abren sus hojas; gasto muestra el del mes', () => {
    snapshots = [{ month: today.slice(0, 7), data: { gastos: 1234 } }]
    renderActions()
    expect(screen.getByRole('button', { name: 'Nuevo gasto' })).toHaveTextContent('1.234')
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo entreno' }))
    expect(screen.getByText('hoja-entreno')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo gasto' }))
    expect(screen.getByText('hoja-gasto')).toBeInTheDocument()
  })

  it('ánimo: muestra el de hoy y abre el check-in', () => {
    moods = [{ date: today, mood: 4 }]
    renderActions()
    const tile = screen.getByRole('button', { name: 'Check-in de ánimo' })
    expect(tile).toHaveTextContent('Bien')
    fireEvent.click(tile)
    expect(screen.getByText('check-in')).toBeInTheDocument()
  })

  it('sueño por la mañana: LEVANTADO destacado registra el despertar con sonido', () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 16, 8, 0), toFake: ['Date'] })
    try {
      renderActions()
      const tile = screen.getByRole('button', { name: 'Registrar que me he levantado' })
      expect(tile).toHaveTextContent('LEVANTADO')
      expect(tile.className).toContain('edge-on')
      fireEvent.click(tile)
      expect(wake).toHaveBeenCalled()
      expect(sfx).toHaveBeenCalledWith('success')
    } finally {
      vi.useRealTimers()
    }
  })

  it('sueño a media tarde: SUEÑO sin destacar lleva a /sleep', () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 16, 15, 0), toFake: ['Date'] })
    try {
      renderActions()
      const tile = screen.getByRole('button', { name: 'Ver sueño' })
      expect(tile.className).not.toContain('edge-on')
      fireEvent.click(tile)
      expect(screen.getByText('pagina-sueno')).toBeInTheDocument()
      expect(wake).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
})
