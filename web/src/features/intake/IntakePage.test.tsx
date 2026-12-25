import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const NOW = new Date(2026, 10, 26, 10).getTime()
const h = vi.hoisted(() => ({ weightKg: null as number | null, profileError: false, weightsError: false, logs: [] as unknown[], sleep: [] as unknown[], habits: [] as unknown[] }))
const createHabit = vi.hoisted(() => vi.fn())
const archiveHabit = vi.hoisted(() => vi.fn(async () => {}))

const addMutate = vi.hoisted(() => vi.fn())
const mutation = () => ({ mutate: vi.fn(), isPending: false, isError: false })

vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: {} }))
vi.mock('../today/hub/useNow', () => ({ useNow: () => new Date(NOW) }))
const ok = (data: unknown) => ({ data, isLoading: false, isError: false })
vi.mock('../sleep/api', () => ({ useSleepSettings: () => ({ data: undefined }), useSleepLogs: () => ok(h.sleep) }))
vi.mock('../habits/api', () => ({
  useHabits: () => ({ data: h.habits, isSuccess: true }),
  useCreateHabit: () => ({ mutate: createHabit, isPending: false, isError: false }),
  useArchiveHabit: () => ({ mutateAsync: archiveHabit, isPending: false, isError: false }),
}))
vi.mock('../habits/AutoHabits', () => ({ AutoHabits: () => null }))
vi.mock('../relations/api', () => ({ useFacts: () => ok(undefined) }))
vi.mock('../training/api', () => ({
  useEffectiveProfile: () => ({ sex: 'male', weight_kg: h.weightKg }),
  useAthleteProfile: () => ({ isError: h.profileError }),
  useBodyWeights: () => ({ data: [], isError: h.weightsError }),
  useGarminDaily: () => ok([]),
  useWorkouts: () => ok([]),
}))
vi.mock('./api', () => ({
  INTAKE_DAYS: 90,
  useIntake: () => ({ data: h.logs, isLoading: false, isError: false, isFetching: false, refetch: vi.fn() }),
  useAddIntake: () => ({ mutate: addMutate, isPending: false, isError: false }),
  useDeleteIntake: mutation,
  useUpdateIntakeTime: mutation,
}))

const { IntakePage } = await import('./index')

function wrap() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <IntakePage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const ASK = /Apunta tu peso en Entreno/
const FAILED = /No se pudo cargar tu peso/

describe('IntakePage · alcohol estimado sin peso', () => {
  beforeEach(() => {
    h.weightKg = null
    h.profileError = false
    h.weightsError = false
  })

  it('sin peso y sin fallos pide apuntarlo', () => {
    wrap()
    expect(screen.getByText(ASK)).toBeInTheDocument()
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument()
  })

  it('si falla la lectura del perfil o de los pesajes no pide apuntarlo: avisa de que no se pudo cargar', () => {
    h.weightsError = true
    const first = wrap()
    expect(screen.getByText(FAILED)).toBeInTheDocument()
    expect(screen.queryByText(ASK)).not.toBeInTheDocument()
    first.unmount()

    h.weightsError = false
    h.profileError = true
    wrap()
    expect(screen.getByText(FAILED)).toBeInTheDocument()
    expect(screen.queryByText(ASK)).not.toBeInTheDocument()
  })

  it('con peso conocido (p. ej. del último pesaje) un fallo de la otra lectura no molesta', () => {
    h.weightKg = 75
    h.profileError = true
    wrap()
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument()
    expect(screen.queryByText(ASK)).not.toBeInTheDocument()
    expect(screen.getByText(/no queda alcohol de lo apuntado/)).toBeInTheDocument()
  })
})

describe('IntakePage · suplementos', () => {
  beforeEach(() => {
    h.weightKg = 75
    h.logs = []
  })

  it('lista los suplementos recientes: tomados hoy y pendientes con botón', () => {
    const iso = (d: number, hour: number) => new Date(2026, 10, d, hour).toISOString()
    h.logs = [
      { id: 's1', substance: 'supplement', kind: 'creatine', amount: 1, taken_at: iso(26, 8) },
      { id: 's2', substance: 'supplement', kind: 'creatine', amount: 1, taken_at: iso(25, 8) },
      { id: 's3', substance: 'supplement', kind: 'omega3', amount: 1, taken_at: iso(25, 14) },
    ]
    wrap()
    expect(screen.getByText('1/2')).toBeInTheDocument()
    expect(screen.getByText('falta omega-3')).toBeInTheDocument()
    const panel = screen.getByText('hoy 1/2').closest('section, div')!.parentElement!
    expect(within(panel).getByText('2 de 30 días · 2 seguidos')).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'Apuntar Omega-3 ahora' })).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'Apuntar Creatina ahora' })).not.toBeInTheDocument()
  })

  it('sin suplementos apuntados no sale el panel', () => {
    wrap()
    expect(screen.queryByText(/hoy \d+\/\d+/)).not.toBeInTheDocument()
  })
})

describe('IntakePage · apuntar rápido', () => {
  it('«lo de siempre» apunta de un toque y avisa con deshacer', () => {
    h.weightKg = 75
    const iso = (d: number, hour: number) => new Date(2026, 10, d, hour).toISOString()
    h.logs = [
      { id: 'c1', substance: 'caffeine', kind: 'coffee', amount: 95, taken_at: iso(25, 8) },
      { id: 's1', substance: 'supplement', kind: 'creatine', amount: 1, taken_at: iso(25, 9) },
    ]
    wrap()
    const shortcuts = screen.getByRole('list', { name: 'Lo de siempre' })
    fireEvent.click(within(shortcuts).getByRole('button', { name: 'Apuntar Creatina ahora' }))
    expect(addMutate).toHaveBeenCalledWith(expect.objectContaining({ substance: 'supplement', kind: 'creatine', amount: 1 }), expect.anything())
    expect(screen.getByRole('status')).toHaveTextContent('Creatina apuntado')
    expect(screen.getByRole('button', { name: 'Deshacer' })).toBeDisabled()
  })
})

describe('IntakePage · simular un café', () => {
  it('dice con cuánto llegarías a la cama y no apunta nada', () => {
    addMutate.mockClear()
    h.logs = [{ id: 'a', substance: 'caffeine', kind: 'coffee', amount: 95, taken_at: new Date(NOW - 3_600_000).toISOString() }]
    wrap()
    const options = within(screen.getByRole('group', { name: 'Simular una toma más' }))
    const coffee = options.getByRole('button', { name: 'Café' })
    fireEvent.click(coffee)
    expect(coffee).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(/Al acostarte pasarías de/)).toBeInTheDocument()
    fireEvent.click(coffee)
    expect(screen.queryByText(/Al acostarte pasarías de/)).not.toBeInTheDocument()
    expect(addMutate).not.toHaveBeenCalled()
    h.logs = []
  })
})

describe('IntakePage · relaciones', () => {
  it('cruza la cafeína al acostarte con la puntuación de sueño', () => {
    h.weightKg = 75
    const logs: unknown[] = []
    const sleep: unknown[] = []
    for (let i = 1; i <= 8; i++) {
      const late = i % 2 === 0
      logs.push({ id: `c${i}`, substance: 'caffeine', kind: 'coffee', amount: 95, taken_at: new Date(2026, 10, 25 - i, late ? 21 : 8).toISOString() })
      sleep.push({
        id: `n${i}`,
        date: `2026-11-${String(26 - i).padStart(2, '0')}`,
        bed_at: new Date(2026, 10, 25 - i, 23, 30).toISOString(),
        wake_at: new Date(2026, 10, 26 - i, 7, 30).toISOString(),
        garmin: { score: late ? 60 : 85, total_s: null, deep_s: null, light_s: null, rem_s: null, awake_s: null },
      })
    }
    h.logs = logs
    h.sleep = sleep
    wrap()
    const panel = screen.getByRole('region', { name: 'Cafeína · relaciones' })
    expect(within(panel).getByText('Puntuación de sueño')).toBeInTheDocument()
    expect(within(panel).getAllByText('noches con 50 mg o más de cafeína al acostarte').length).toBeGreaterThan(0)
    expect(within(panel).getByText(/−25 · se nota/)).toBeInTheDocument()
    h.sleep = []
  })
})

describe('IntakePage · objetivos de suplementos', () => {
  beforeEach(() => {
    h.weightKg = 75
    h.logs = [{ id: 's1', substance: 'supplement', kind: 'creatine', amount: 1, taken_at: new Date(2026, 10, 25, 9).toISOString() }]
    h.habits = []
    createHabit.mockClear()
  })

  it('«+ Objetivo diario» crea un hábito que se marca solo con ese suplemento', () => {
    wrap()
    fireEvent.click(screen.getByRole('button', { name: 'Fijar Creatina como objetivo diario' }))
    expect(createHabit).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Creatina', type: 'boolean', auto: 'supplement', auto_param: 'creatine', days_of_week: [0, 1, 2, 3, 4, 5, 6] }),
    )
  })

  it('un suplemento con objetivo sale marcado aunque no tenga tomas, y no ofrece repetirlo', () => {
    h.habits = [{ id: 'h1', auto: 'supplement', auto_param: 'omega3' }]
    wrap()
    const panel = screen.getByRole('region', { name: 'Suplementos' })
    expect(within(panel).getByText('Omega-3')).toBeInTheDocument()
    expect(within(panel).getByText('objetivo')).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'Fijar Omega-3 como objetivo diario' })).not.toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'Fijar Creatina como objetivo diario' })).toBeInTheDocument()
    expect(screen.getByText('falta creatina, omega-3')).toBeInTheDocument()
  })

  it('«Quitar» archiva su objetivo y lo saca del panel', async () => {
    h.habits = [{ id: 'h1', auto: 'supplement', auto_param: 'hair' }]
    archiveHabit.mockClear()
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true)
    wrap()
    const panel = screen.getByRole('region', { name: 'Suplementos' })
    fireEvent.click(within(panel).getByRole('button', { name: 'Quitar Pastilla del pelo' }))
    expect(ask).toHaveBeenCalledWith(expect.stringContaining('se archiva en Hábitos'))
    expect(archiveHabit).toHaveBeenCalledWith('h1')
    await waitFor(() => expect(within(panel).queryByRole('button', { name: 'Quitar Pastilla del pelo' })).not.toBeInTheDocument())
    ask.mockRestore()
    localStorage.clear()
  })
})

describe('IntakePage · semana y días pasados', () => {
  it('muestra la semana y apunta en el día elegido', () => {
    h.weightKg = 75
    h.logs = [{ id: 'c1', substance: 'caffeine', kind: 'coffee', amount: 95, taken_at: new Date(2026, 10, 24, 8).toISOString() }]
    addMutate.mockClear()
    wrap()
    const week = screen.getByRole('region', { name: 'Semana' })
    expect(within(week).getByText('ESTA SEMANA')).toBeInTheDocument()
    fireEvent.click(within(week).getByRole('button', { name: /martes, 24 de noviembre/ }))
    const day = screen.getByRole('region', { name: 'Día' })
    expect(within(day).getByText('Café')).toBeInTheDocument()
    expect(screen.getByText(/Apuntando en el/)).toHaveTextContent('martes, 24 de noviembre')
    fireEvent.click(within(screen.getByRole('list', { name: 'Lo de siempre' })).getAllByRole('button')[0])
    const row = addMutate.mock.calls[0][0] as { taken_at: string }
    expect(new Date(row.taken_at).getDate()).toBe(24)
    fireEvent.click(screen.getByRole('button', { name: 'VOLVER A HOY' }))
    expect(screen.getByRole('region', { name: 'Hoy' })).toBeInTheDocument()
  })
})

describe('IntakePage · editar Apuntar', () => {
  beforeEach(() => {
    localStorage.clear()
    h.weightKg = 75
    const iso = (d: number, hour: number) => new Date(2026, 10, d, hour).toISOString()
    h.logs = [
      { id: 'c1', substance: 'caffeine', kind: 'coffee', amount: 95, taken_at: iso(25, 8) },
      { id: 'n1', substance: 'nicotine', kind: 'cigarette', amount: 1, taken_at: iso(25, 9) },
    ]
  })

  it('oculta una categoría y una opción, y lo recuerda', () => {
    const first = wrap()
    const panel = screen.getByRole('region', { name: 'Apuntar' })
    fireEvent.click(within(panel).getByRole('button', { name: /EDITAR/ }))
    fireEvent.click(within(panel).getByRole('button', { name: 'Nicotina' }))
    fireEvent.click(within(panel).getByRole('button', { name: 'Mate' }))
    fireEvent.click(within(panel).getByRole('button', { name: /LISTO/ }))

    expect(within(panel).queryByRole('radio', { name: 'Nicotina' })).not.toBeInTheDocument()
    expect(within(panel).getByRole('radio', { name: 'Cafeína' })).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: /Mate/ })).not.toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: /Té/ })).toBeInTheDocument()
    const shortcuts = within(panel).getByRole('list', { name: 'Lo de siempre' })
    expect(within(shortcuts).queryByRole('button', { name: /Cigarrillo/ })).not.toBeInTheDocument()
    first.unmount()

    wrap()
    expect(screen.queryByRole('radio', { name: 'Nicotina' })).not.toBeInTheDocument()
  })
})
