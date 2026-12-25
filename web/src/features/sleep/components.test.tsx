import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { addDays, todayLocal } from '../../lib/dates'
import type { SleepLog, SleepSettings } from './types'
import { DEFAULT_SLEEP_SETTINGS } from './types'

const wakeMutate = vi.fn()
const bedMutate = vi.fn()
const updateLogMutate = vi.fn()
const updateSettingsMutate = vi.fn()
let logs: SleepLog[] | undefined = []
let logsState: { isPending: boolean; error: Error | null } = { isPending: false, error: null }
const refetch = vi.fn()
let settingsError: Error | null = null
let wakeError: Error | null = null
let settings: SleepSettings = { ...DEFAULT_SLEEP_SETTINGS, user_id: 'u', updated_at: '' }
/** false = los ajustes aún no han cargado (o falló la carga): `data` es undefined. */
let settingsLoaded = true

vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: {} }))
vi.mock('../training/api', () => ({
  useEffectiveProfile: () => ({ sex: null, birth_date: null, height_cm: null, weight_kg: null, max_hr: null, vo2max_running: null, vo2max_cycling: null, lthr: null, garmin_synced_at: null }),
  useWorkouts: () => ({ data: undefined }),
}))

vi.mock('./api', () => {
  const mutation = (fn: typeof wakeMutate) => ({ mutate: fn, mutateAsync: fn, isPending: false, error: null })
  return {
    sleepKeys: { logsAll: ['sleep_logs'], settings: ['sleep_settings'] },
    useSleepLogs: () => ({ data: logs, ...logsState, refetch }),
    useSleepSettings: () => ({ data: settingsLoaded ? settings : undefined, isPending: false, error: settingsError }),
    useLogWake: () => ({ ...mutation(wakeMutate), error: wakeError }),
    useLogBed: () => mutation(bedMutate),
    useUpdateSleepLog: () => mutation(updateLogMutate),
    useUpdateSleepSettings: () => mutation(updateSettingsMutate),
  }
})

import { SleepCard } from './SleepCard'
import { SleepDetail } from './SleepDetail'
import { SleepSettings as SleepSettingsView } from './SleepSettings'

function local(date: string, hhmm: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const [h, mi] = hhmm.split(':').map(Number)
  return new Date(y, m - 1, d, h, mi).toISOString()
}

function night(date: string, bed: string | null, wake: string | null, over: Partial<SleepLog> = {}): SleepLog {
  return {
    id: date,
    user_id: 'u',
    date,
    bed_at: bed ? local(addDays(date, -1), bed) : null,
    wake_at: wake ? local(date, wake) : null,
    quality: null,
    note: null,
    updated_at: date,
    ...over,
  }
}

// Fecha fija (solo Date; los temporizadores siguen siendo reales): las noches se construyen con horas locales
// y la duración sale de milisegundos reales, así que con la fecha de hoy los tests fallaban los días de cambio
// de hora. El 16-nov-2026 y los 30 días anteriores no tienen cambio de hora en Europa.
vi.useFakeTimers({ now: new Date(2026, 10, 16, 12, 0), toFake: ['Date'] })
afterAll(() => {
  vi.useRealTimers()
})

const today = todayLocal()

beforeEach(() => {
  wakeMutate.mockReset()
  bedMutate.mockReset()
  updateLogMutate.mockReset()
  updateSettingsMutate.mockReset()
  logs = []
  logsState = { isPending: false, error: null }
  refetch.mockReset()
  settingsError = null
  wakeError = null
  settings = { ...DEFAULT_SLEEP_SETTINGS, user_id: 'u', updated_at: '' }
  settingsLoaded = true
})

describe('SleepCard', () => {
  it('un toque registra levantarse y acostarse', () => {
    render(<SleepCard />)
    fireEvent.click(screen.getByRole('button', { name: /Me he levantado/ }))
    expect(wakeMutate).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: /Me voy a dormir/ }))
    expect(bedMutate).toHaveBeenCalledTimes(1)
  })

  it('si la noche ya tiene esa hora no la pisa: abre la edición (siesta, noche partida)', () => {
    // Son las 12:00: «Me voy a dormir» apunta a la fila de mañana, que ya tiene hora de acostarse.
    const tomorrow = addDays(today, 1)
    logs = [night(today, '23:30', '07:30'), night(tomorrow, '15:30', null)]
    const { unmount } = render(<SleepCard />)
    fireEvent.click(screen.getByRole('button', { name: /Me he levantado/ }))
    expect(wakeMutate).not.toHaveBeenCalled()
    expect(within(screen.getByRole('dialog')).getByLabelText('Me levanté')).toHaveValue('07:30')
    unmount()

    render(<SleepCard />)
    fireEvent.click(screen.getByRole('button', { name: /Me voy a dormir/ }))
    expect(bedMutate).not.toHaveBeenCalled()
    expect(within(screen.getByRole('dialog')).getByLabelText('Me acosté')).toHaveValue('15:30')
  })

  it('tarjeta compacta: tampoco pisa una hora ya registrada', () => {
    logs = [night(today, '23:30', '07:30')]
    render(<SleepCard compact />)
    // A mediodía el botón principal es «Levantado» y el secundario «a dormir» (fila de mañana, vacía).
    fireEvent.click(screen.getByRole('button', { name: /Levantado/ }))
    expect(wakeMutate).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Registrar que me voy a dormir' }))
    expect(bedMutate).toHaveBeenCalledTimes(1)
  })

  it('muestra la duración de anoche y el retraso en color de aviso', () => {
    logs = [night(today, '23:30', '08:12')]
    render(<SleepCard />)
    expect(screen.getByText('Anoche 8 h 42 min')).toBeInTheDocument()
    const dev = screen.getByText('+42 min tarde')
    expect(dev).toHaveClass('text-warning')
  })

  it('sin datos muestra marcadores vacíos y la gráfica', () => {
    render(<SleepCard />)
    expect(screen.getByText('Sin datos de anoche')).toBeInTheDocument()
    expect(screen.getAllByText('--:--')).toHaveLength(2)
    expect(screen.getByRole('group', { name: 'Duración de las últimas noches' })).toBeInTheDocument()
  })

  it('tocar una hora abre la edición y guarda los cambios', () => {
    logs = [night(today, '23:30', '07:30')]
    render(<SleepCard />)
    fireEvent.click(screen.getByRole('button', { name: /Te levantaste: 07:30/ }))
    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Me levanté'), { target: { value: '07:05' } })
    fireEvent.click(within(dialog).getByRole('radio', { name: '4' }))
    expect(within(dialog).getByText('Duración: 7 h 35 min')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    expect(updateLogMutate).toHaveBeenCalledWith({
      date: today,
      patch: {
        wake_at: local(today, '07:05'),
        quality: 4,
        note: null,
      },
    }, { onSuccess: expect.any(Function) })
    // No se cierra hasta que se guarda: si falla, lo escrito sigue ahí.
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    act(() => (updateLogMutate.mock.calls[0][1] as { onSuccess: () => void }).onSuccess())
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('cambiar solo la nota no envía las horas (no marca la noche de Garmin como manual)', () => {
    const garmin = { score: 82, total_s: 25_200, deep_s: 4_800, light_s: 13_200, rem_s: 6_000, awake_s: 1_200 }
    logs = [night(today, '23:30', '07:30', { source: 'garmin', garmin })]
    render(<SleepCard />)
    fireEvent.click(screen.getByRole('button', { name: /Te levantaste: 07:30/ }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Datos del reloj (Garmin).').parentElement).toHaveTextContent('Garmin 82')
    fireEvent.change(within(dialog).getByLabelText('Nota (opcional)'), { target: { value: 'café tarde' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    expect(updateLogMutate).toHaveBeenCalledWith({ date: today, patch: { quality: null, note: 'café tarde' } }, { onSuccess: expect.any(Function) })
  })

  it('noche de Garmin con solo una hora: la duración sale del reloj', () => {
    const garmin = { score: null, total_s: 7 * 3600, deep_s: null, light_s: null, rem_s: null, awake_s: 1800 }
    logs = [night(today, null, '07:30', { garmin })]
    render(<SleepCard />)
    expect(screen.getByText('Anoche 7 h 30 min')).toBeInTheDocument()
  })

  it('mientras carga no dice "sin datos"; con título propio la duración va sin "Anoche"', () => {
    logs = undefined
    logsState = { isPending: true, error: null }
    const { unmount } = render(<SleepCard />)
    expect(screen.getByText('Cargando…')).toBeInTheDocument()
    expect(screen.queryByText('Sin datos de anoche')).not.toBeInTheDocument()
    unmount()
    logs = [night(today, '23:30', '07:30')]
    logsState = { isPending: false, error: null }
    render(<SleepCard heading="Anoche" />)
    expect(screen.getByText('Anoche')).toBeInTheDocument()
    expect(screen.getByText('8 h')).toBeInTheDocument()
  })

  it('si falla guardar la hora lo dice (la vista optimista se deshace sola)', () => {
    wakeError = new Error('offline')
    const { unmount } = render(<SleepCard />)
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo guardar la hora')
    unmount()
    render(<SleepCard compact />)
    expect(screen.getByRole('alert')).toHaveTextContent('No se guardó')
  })

  it('abre el detalle desde la cabecera', () => {
    render(<SleepCard />)
    fireEvent.click(screen.getByRole('button', { name: /Ver historial de sueño/ }))
    expect(screen.getByRole('dialog', { name: 'Sueño · 30 noches' })).toBeInTheDocument()
  })

  it('la cabecera se anuncia con el dato, no solo con la acción', () => {
    const { unmount } = render(<SleepCard />)
    expect(screen.getByRole('button', { name: 'Sueño: sin datos de anoche. Ver historial de sueño' })).toBeInTheDocument()
    unmount()
    logs = [night(today, '23:30', '07:30')]
    const full = render(<SleepCard heading="Anoche" />)
    expect(screen.getByRole('button', { name: 'Anoche: 8 h. Ver historial de sueño' })).toBeInTheDocument()
    full.unmount()
    const compact = render(<SleepCard compact />)
    expect(screen.getByRole('button', { name: 'Sueño: 23:30 a 07:30, 8 h. Ver historial de sueño' })).toBeInTheDocument()
    compact.unmount()
    logs = [night(today, null, '07:30')]
    render(<SleepCard compact />)
    expect(screen.getByRole('button', { name: 'Sueño: sin registrar a 07:30. Ver historial de sueño' })).toBeInTheDocument()
  })
})

describe('SleepDetail', () => {
  it('muestra medias, consistencia, deuda y lista de noches', () => {
    logs = [
      night(addDays(today, -2), '23:30', '07:30'),
      night(addDays(today, -1), '23:30', '07:30'),
      night(today, '23:30', '06:30', { quality: 3 }),
    ]
    render(<SleepDetail open onClose={() => {}} />)
    expect(screen.getByText('23:30')).toBeInTheDocument() // media acostarse
    // Con 3 noches no hay regularidad todavía (mínimo 5).
    expect(screen.getByText('Regularidad (SRI)').nextSibling).toHaveTextContent('—')
    expect(screen.getByText(/al menos 5 noches/)).toBeInTheDocument()
    expect(screen.getByText('Deuda 7 noches').nextSibling).toHaveTextContent('1 h')
    expect(screen.getByText(/calidad 3\/5/)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Horario de sueño por noche' })).toBeInTheDocument()
  })

  it('marca las noches de Garmin aunque no traigan puntuación', () => {
    const garmin = { score: null, total_s: 25_200, deep_s: null, light_s: null, rem_s: null, awake_s: null }
    logs = [night(addDays(today, -1), '23:30', '07:30', { garmin }), night(today, '23:30', '07:30', { garmin: { ...garmin, score: 84 } })]
    render(<SleepDetail open onClose={() => {}} />)
    expect(screen.getByText(/07:30 · Garmin$/)).toBeInTheDocument()
    expect(screen.getByText(/· Garmin 84/)).toBeInTheDocument()
  })

  it('cargando: sin estado vacío ni ceros falsos; con error permite reintentar', () => {
    logs = undefined
    logsState = { isPending: true, error: null }
    const { unmount } = render(<SleepDetail open onClose={() => {}} />)
    expect(screen.queryByText('Aún no hay noches registradas.')).not.toBeInTheDocument()
    expect(screen.getByText('Deuda 7 noches').nextSibling).toHaveTextContent('…')
    unmount()
    logsState = { isPending: false, error: new Error('x') }
    render(<SleepDetail open onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(refetch).toHaveBeenCalled()
  })

  it('sin ninguna noche con duración la deuda es «—», no «0 min»', () => {
    // Solo una hora suelta: no hay duración, así que no se sabe la deuda.
    logs = [night(today, null, '07:30')]
    render(<SleepDetail open onClose={() => {}} />)
    expect(screen.getByText('Deuda 7 noches').nextSibling).toHaveTextContent('—')
    expect(screen.getByText('Deuda 30 noches').nextSibling).toHaveTextContent('—')
    expect(screen.getByText('0 noches completas')).toBeInTheDocument()
  })

  it('una sola noche: «1 noche completa» y deuda real', () => {
    logs = [night(today, '23:30', '07:30')]
    render(<SleepDetail open onClose={() => {}} />)
    expect(screen.getByText('1 noche completa')).toBeInTheDocument()
    expect(screen.getByText('Deuda 30 noches').nextSibling).toHaveTextContent('0 min')
  })

  it('objetivo de horas con coma decimal (es-ES)', () => {
    settings = { ...settings, target_hours: 7.5 }
    render(<SleepDetail open onClose={() => {}} />)
    expect(screen.getByText('Objetivo 7,5 h')).toBeInTheDocument()
  })

  it('cerrado no renderiza nada', () => {
    const { container } = render(<SleepDetail open={false} onClose={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('SleepSettings', () => {
  it('cambia horas objetivo y avisos', () => {
    render(<SleepSettingsView />)
    const wake = screen.getByLabelText('Hora objetivo de levantarse')
    // La rueda de iOS dispara change en cada paso: solo se guarda al salir del campo.
    fireEvent.change(wake, { target: { value: '06:50' } })
    fireEvent.change(wake, { target: { value: '06:45' } })
    expect(updateSettingsMutate).not.toHaveBeenCalled()
    fireEvent.blur(wake)
    expect(updateSettingsMutate).toHaveBeenCalledTimes(1)
    expect(updateSettingsMutate).toHaveBeenCalledWith({ target_wake: '06:45' })
    fireEvent.click(screen.getByRole('switch', { name: 'Aviso de hora de dormir' }))
    expect(updateSettingsMutate).toHaveBeenCalledWith({ bedtime_alert: false })
  })

  it('las horas de sueño se guardan al salir del campo y se acotan', () => {
    render(<SleepSettingsView />)
    const input = screen.getByLabelText('Horas objetivo de sueño')
    fireEvent.change(input, { target: { value: '20' } })
    expect(updateSettingsMutate).not.toHaveBeenCalled()
    fireEvent.blur(input)
    expect(updateSettingsMutate).toHaveBeenCalledWith({ target_hours: 12 })
  })

  it('sin ajustes cargados no guarda nada (los controles enseñan valores por defecto, no los reales)', () => {
    settingsLoaded = false
    settingsError = new Error('x')
    render(<SleepSettingsView />)
    fireEvent.click(screen.getByRole('switch', { name: 'Resumen nocturno' }))
    const wake = screen.getByLabelText('Hora objetivo de levantarse')
    fireEvent.change(wake, { target: { value: '06:45' } })
    fireEvent.blur(wake)
    expect(updateSettingsMutate).not.toHaveBeenCalled()
  })

  it('error al cargar no dice "guardar"', () => {
    settingsError = new Error('x')
    render(<SleepSettingsView />)
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudieron cargar los ajustes.')
  })

  it('oculta el margen si el aviso de despertar está desactivado', () => {
    settings = { ...settings, late_wake_alert: false }
    render(<SleepSettingsView />)
    expect(screen.queryByLabelText('Minutos de margen antes del aviso')).not.toBeInTheDocument()
  })
})

describe('SleepDetail · regularidad', () => {
  it('con horario idéntico 7 noches: SRI 100 y bandas BIEN', () => {
    logs = Array.from({ length: 7 }, (_, i) => night(addDays(today, -i), '23:30', '07:30'))
    render(<SleepDetail open onClose={() => {}} />)
    expect(screen.getByText('Regularidad (SRI)').nextSibling).toHaveTextContent('100/100')
    expect(screen.getByText('Índice de regularidad')).toBeInTheDocument()
    expect(screen.getAllByText('BIEN').length).toBeGreaterThan(0)
  })

  it('horario regular pero corto: el sueño medio se etiqueta «CORTO», no «IRREGULAR»', () => {
    // 01:30 → 07:25 todas las noches: 5 h 55 min en cama, ~5 h 20 min dormido.
    logs = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(today, -i)
      return night(d, null, '07:25', { bed_at: local(d, '01:30') })
    })
    render(<SleepDetail open onClose={() => {}} />)
    const row = screen.getByText('Sueño medio (dormido)').closest('li')!
    expect(within(row).getByText('CORTO')).toHaveClass('text-danger')
    expect(within(row).getByText('Por debajo de 6 h.')).toBeInTheDocument()
    expect(screen.queryByText('IRREGULAR')).not.toBeInTheDocument()
  })
})
