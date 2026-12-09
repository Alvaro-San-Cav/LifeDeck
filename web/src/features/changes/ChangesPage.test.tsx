import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { FactDay, FactVar } from '../../lib/relations'

const VARS: FactVar[] = [
  { key: 'sleep_hours', label: 'Horas de sueño', unit: 'h', group: 'sueño', better: 'up' },
  { key: 'rhr', label: 'Pulso en reposo', unit: 'ppm', group: 'salud', better: 'down' },
  { key: 'hrv', label: 'VFC nocturna', unit: 'ms', group: 'salud', better: 'up' },
  { key: 'steps', label: 'Pasos', unit: '', group: 'salud', better: 'up' },
  { key: 'caffeine', label: 'Cafeína', unit: 'mg', group: 'consumo', better: 'none' },
]

const wob = (i: number) => [0, 1, -1, 0.5, -0.5, 1, -1][i % 7]
// 60 días hasta ayer (hoy = 2026-11-26 fijado abajo) más hoy, a medias, con pasos por los suelos.
function makeDays(shift: boolean): FactDay[] {
  const out: FactDay[] = Array.from({ length: 60 }, (_, i) => {
    const rec = shift && i >= 53
    return {
      date: new Date(Date.UTC(2026, 8, 27 + i)).toISOString().slice(0, 10),
      weekend: i % 7 >= 5,
      v: {
        sleep_hours: 7.5 + wob(i) * 0.4 - (rec ? 1 : 0),
        rhr: 52 + wob(i) * 1.5 + (rec ? 5 : 0),
        hrv: 48 + wob(i) * 3 - (rec ? 8 : 0),
        steps: 9000 + wob(i) * 1500 + (rec ? 3500 : 0),
        caffeine: rec ? 260 + wob(i) * 20 : 120 + wob(i) * 40,
      },
    }
  })
  out.push({ date: '2026-11-26', weekend: false, v: { sleep_hours: 7, rhr: 52, hrv: 48, steps: 300, caffeine: 0 } })
  return out
}

const state = vi.hoisted(() => ({ facts: {} as Record<string, unknown>, report: null as unknown }))
vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: {} }))
vi.mock('../../lib/dates', async (orig) => ({ ...(await orig<typeof import('../../lib/dates')>()), todayLocal: () => '2026-11-26' }))
vi.mock('../relations/api', () => ({ useFacts: () => state.facts }))
vi.mock('./api', () => ({ useLatestReport: () => ({ data: state.report }) }))
vi.mock('../sleep/api', () => ({
  useSleepSettings: () => ({ data: { weekly_report: true } }),
  useUpdateSleepSettings: () => ({ mutate: vi.fn(), isPending: false }),
}))

const { ChangesPage } = await import('./index')
const show = () =>
  render(
    <MemoryRouter>
      <ChangesPage />
    </MemoryRouter>,
  )
const facts = (shift: boolean) => ({ data: { variables: VARS, days: makeDays(shift), counts: {}, truncated: [], period: { from: '', to: '', days: 61, timezone: 'Europe/Madrid' } }, isPending: false, isError: false })

describe('página Qué ha cambiado', () => {
  it('agrupa a peor, a mejor y neutro, con señales, y no cuenta el día de hoy', () => {
    state.facts = facts(true)
    state.report = { week_start: '2026-11-16', title: 'Tu semana: 2 cambios', body: 'Pasos 11.000 (+2.000)', created_at: '' }
    show()
    expect(screen.getByText(/Del 19 nov al 25 nov/)).toBeInTheDocument()
    expect(screen.getByLabelText('Tu cuerpo va forzado')).toBeInTheDocument()
    expect(screen.getByLabelText('A peor')).toHaveTextContent('Horas de sueño')
    expect(screen.getByLabelText('A peor')).toHaveTextContent('Pulso en reposo')
    // Pasos: la semana va mejor aunque hoy (a medias) lleve 300.
    expect(screen.getByLabelText('A mejor')).toHaveTextContent('Pasos')
    expect(screen.getByLabelText('Distinto, ni mejor ni peor')).toHaveTextContent('Cafeína')
    expect(screen.getByText('Tu semana: 2 cambios')).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Push del informe semanal' })).toBeChecked()
  })
  it('sin cambios lo dice, y sin informe todavía también', () => {
    state.facts = facts(false)
    state.report = null
    show()
    expect(screen.getByText('Sin cambios grandes')).toBeInTheDocument()
    expect(screen.getByText(/Aún no hay ninguno/)).toBeInTheDocument()
  })
  it('estados de carga y error', () => {
    state.facts = { data: undefined, isPending: true, isError: false }
    const a = show()
    expect(screen.getByText('Comparando tus semanas…')).toBeInTheDocument()
    a.unmount()
    state.facts = { data: undefined, isPending: false, isError: true }
    show()
    expect(screen.getByText('No se pudo cargar')).toBeInTheDocument()
  })
})
