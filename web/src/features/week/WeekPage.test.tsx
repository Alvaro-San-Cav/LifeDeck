import { fireEvent, render, screen, within } from '@testing-library/react'
import type { FinanceEntry, Habit, HabitLog } from '../../types/db'
import type { NetflixView } from '../netflix/types'
import type { Watch } from '../youtube/takeout'

const TODAY = '2026-11-26'
type Q<T> = { data: T | undefined; isPending: boolean; isError: boolean }
const ok = <T,>(data: T): Q<T> => ({ data, isPending: false, isError: false })

const state = vi.hoisted(() => ({
  logs: { data: undefined, isPending: true, isError: false } as { data: unknown; isPending: boolean; isError: boolean },
  spend: [] as [string, string][],
  youtube: [] as unknown[],
  netflix: [] as unknown[],
}))
const habit = { id: 'h', type: 'do', days_of_week: [0, 1, 2, 3, 4, 5, 6], target_qty: 1, created_at: '2026-01-01T00:00:00Z' } as unknown as Habit
const gasto = (date: string, amount: number) => ({ id: date, date, kind: 'GASTO', amount, status: 'imported' }) as FinanceEntry
const videos = (date: string, n: number): Watch[] =>
  Array.from({ length: n }, (_, i) => ({ watched_at: new Date(`${date}T20:00:00`).toISOString(), video_id: `${date}-${i}`, title: null, channel: null, music: false }))
const view = (date: string, min: number): NetflixView => ({ started_at: new Date(`${date}T21:00:00`).toISOString(), timed: true, duration_s: min * 60, title: `T ${date}`, show: null, profile: null, device: null })

vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: {} }))
vi.mock('../../lib/dates', async (orig) => ({ ...(await orig<typeof import('../../lib/dates')>()), todayLocal: () => TODAY }))
vi.mock('../sleep/api', () => ({ useSleepLogs: () => ok([]) }))
vi.mock('../training/api', () => ({ useWorkouts: () => ok([]) }))
vi.mock('../progress/api', () => ({ useProgressHabits: () => ok([habit]), useProgressLogs: () => state.logs }))
vi.mock('../journal/api', () => ({ useJournal: () => ok([]) }))
vi.mock('../journal', () => ({ moodColor: () => '#fff' }))
vi.mock('../youtube/api', () => ({ useYoutubeWatches: () => ok(state.youtube) }))
vi.mock('../spotify/api', () => ({ useSpotifyPlays: () => ok([]) }))
vi.mock('../netflix/api', () => ({ useNetflixViews: () => ok(state.netflix) }))
vi.mock('./api', () => ({
  useWeekSpend: (from: string, to: string) => {
    state.spend.push([from, to])
    // 70 € en cada una de las 4 semanas de la media y 140 € en la actual.
    return ok([gasto('2026-10-25', 70), gasto('2026-11-01', 70), gasto('2026-11-08', 70), gasto('2026-11-15', 70), gasto('2026-11-22', 140)])
  },
}))

const { WeekPage } = await import('./index')

describe('página Tu semana', () => {
  it('espera a los registros de hábitos en vez de pintar un 0 %', () => {
    state.logs = { data: undefined, isPending: true, isError: false }
    render(<WeekPage />)
    expect(screen.getByRole('status')).toHaveTextContent('Cargando…')
    expect(screen.queryByText('Hábitos cumplidos')).not.toBeInTheDocument()
  })

  it('si los registros fallan, avisa y no inventa hábitos a 0 %', () => {
    state.logs = { data: undefined, isPending: false, isError: true }
    render(<WeekPage />)
    expect(screen.getByRole('alert')).toHaveTextContent('Algunos datos no se pudieron cargar')
    expect(screen.queryByText('Hábitos cumplidos')).not.toBeInTheDocument()
    expect(screen.queryByRole('rowheader', { name: 'Hábitos' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Dinero')).toBeInTheDocument()
  })

  it('con los registros cargados, hábitos con su porcentaje', () => {
    const logs: Partial<HabitLog>[] = ['2026-11-24', '2026-11-25'].map((date) => ({ habit_id: 'h', date, value: 1 }))
    state.logs = ok(logs)
    render(<WeekPage />)
    // 2 de los 6 días ya pasados; hoy sigue pendiente y no cuenta.
    expect(screen.getByLabelText('Hábitos y ánimo')).toHaveTextContent('Hábitos cumplidos')
    expect(screen.getByLabelText('Hábitos y ánimo')).toHaveTextContent('33 %')
    expect(screen.getByRole('rowheader', { name: 'Hábitos' })).toBeInTheDocument()
  })

  it('el gasto se pide por rango: las 5 semanas enteras, no los últimos apuntes de la bandeja', () => {
    state.logs = ok([])
    state.spend.length = 0
    render(<WeekPage />)
    expect(state.spend[state.spend.length - 1]).toEqual(['2026-10-23', TODAY])
    const money = screen.getByLabelText('Dinero')
    expect(money).toHaveTextContent('media 4 sem.: 70 €')
    expect(money).toHaveTextContent('140 €')
    expect(money).toHaveTextContent('+100 %')
    fireEvent.click(screen.getByRole('button', { name: 'Semana anterior' }))
    expect(state.spend[state.spend.length - 1]).toEqual(['2026-10-16', '2026-11-19'])
  })

  it('distingue «sin dato esta semana» de «sin media previa»', () => {
    state.logs = ok([])
    // Takeout sin actualizar desde el 16/11: hay media pero falta la semana.
    state.youtube = [...videos('2026-11-08', 40), ...videos('2026-11-16', 3)]
    // Netflix (historial entero) con un único visionado esta semana: hay valor pero no media.
    state.netflix = [view('2026-11-22', 120)]
    render(<WeekPage />)
    const rows = within(screen.getByLabelText('Pantallas')).getAllByRole('listitem')
    const yt = rows.find((r) => r.textContent?.includes('Vídeos de YouTube'))!
    expect(yt).toHaveTextContent('media 4 sem.: 11')
    expect(yt).toHaveTextContent('—')
    expect(yt).toHaveTextContent('sin dato esta semana')
    expect(yt).not.toHaveTextContent('sin media previa')
    const nf = rows.find((r) => r.textContent?.includes('Netflix'))!
    expect(nf).toHaveTextContent('media 4 sem.: —')
    expect(nf).toHaveTextContent('2 h')
    expect(nf).toHaveTextContent('sin media previa')
    expect(nf).not.toHaveTextContent('sin dato esta semana')
    state.youtube = []
    state.netflix = []
  })
})
