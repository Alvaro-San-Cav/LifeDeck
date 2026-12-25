import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { AirRow } from './analysis'
import type { AirStatus } from './api'

const NOW = Date.parse('2026-11-26T10:00:00Z')
const MIN = 60_000

// 30 días de lecturas cada 15 min: CO2 que sube de noche y baja de día.
function rows(from: number, to: number, step: number): AirRow[] {
  const out: AirRow[] = []
  for (let t = Math.ceil(from / (step * 1000)) * step * 1000; t < to; t += step * 1000) {
    const h = new Date(t).getUTCHours()
    const night = h >= 23 || h < 8
    out.push({ t, device: 'd1', n: step / 60, co2: night ? 1150 : 650, co2Max: night ? 1300 : 700, temp: 19.5, hum: night ? 37 : 45, humMin: 36, pm25: null, pm10: null })
  }
  return out
}

const STATUS: AirStatus = {
  configured: true,
  connected: true,
  redirect_url: 'https://x.test/api/ewelink/callback',
  region: 'eu',
  last_poll_at: new Date(NOW - MIN).toISOString(),
  last_ok_at: new Date(NOW - MIN).toISOString(),
  last_error: null,
  devices: [{ id: 'd1', name: 'Habitación', model: 'SNZB-AirGuard', uiid: 266, kind: 'co2', online: true, fw: '1.0.3', rssi: -58, shared: false, settings: { tempCorrection: 0, co2Threshold: { min: 0, max: 1000 } } }],
  quota: { month: '2026-11', used: 36000, budget: 45000, limit: 50000, interval_min: 1 },
}

// Estado de la consulta del periodo elegido (tramo de 1 min): cargando o con error, sin datos todavía.
const range: { state: 'ok' | 'loading' | 'error'; refetch: ReturnType<typeof vi.fn> } = { state: 'ok', refetch: vi.fn() }
// Carga inicial (estado de eWeLink y última lectura): bien, o las dos consultas fallidas y sin ninguna lectura.
const top: { failed: boolean; refetchLatest: ReturnType<typeof vi.fn>; refetchStatus: ReturnType<typeof vi.fn> } = { failed: false, refetchLatest: vi.fn(), refetchStatus: vi.fn() }
const pcSessions = vi.fn((_days?: number) => ({ data: [] }))

vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: {} }))
vi.mock('../today/hub/useNow', () => ({ useNow: () => new Date(NOW) }))
vi.mock('../advice/AdvicePanel', () => ({ AdvicePanel: () => null }))
vi.mock('./api', () => ({
  stepFor: (h: number) => (h <= 36 ? 60 : h <= 192 ? 300 : h <= 840 ? 900 : 3600),
  useAirStatus: () => (top.failed ? { data: undefined, isPending: false, isError: true, isFetching: false, refetch: top.refetchStatus } : { data: STATUS, isPending: false }),
  useAirLatest: () =>
    top.failed
      ? { data: undefined, isPending: false, isError: true, isFetching: false, refetch: top.refetchLatest }
      : { data: [{ device_id: 'd1', at: new Date(NOW - MIN).toISOString(), co2: 1230, temp_c: 20.1, humidity: 38, pm25: null, pm10: null }], isPending: false },
  useAirRange: (from: number, to: number, step: number) =>
    top.failed
      ? { data: undefined, isError: true, refetch: range.refetch }
      : step === 60 && range.state !== 'ok'
        ? { data: undefined, isError: range.state === 'error', refetch: range.refetch }
        : { data: rows(from, to, step) },
  useOutdoor: (from: number, to: number) => ({
    data: Array.from({ length: Math.floor((to - from) / 3_600_000) }, (_, i) => ({ t: from + i * 3_600_000, temp: 4, hum: 85, dew: null, wind: null, rain: null, aqi: 32, pm25: 9, pm10: 14, o3: 35, no2: 22, pollen: {} })),
  }),
  useMeasureNow: () => ({ mutate: vi.fn(), isPending: false, isError: false, data: undefined }),
  useConnectEwelink: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
  useDisconnectEwelink: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteAirData: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock('../map/api', () => ({
  usePlaces: () => ({ data: [{ id: 'h', name: 'Casa', kind: 'casa', lat: 40.4, lon: -3.7, radius_m: 80, private: false, created_at: '' }] }),
  // En casa todo el tiempo salvo ayer de 9 a 18 h (en la oficina).
  useLocationRange: () => ({
    data: Array.from({ length: 31 * 24 }, (_, i) => {
      const t = NOW - i * 3_600_000
      const away = t > NOW - 25 * 3_600_000 && t < NOW - 16 * 3_600_000
      return { t, lat: away ? 40.5 : 40.4, lon: -3.7, acc: 10, speed: null, motion: null }
    }).reverse(),
  }),
}))
vi.mock('../training/api', () => ({ useGarminDaily: () => ({ data: [] }) }))
vi.mock('../intake/api', () => ({ useIntake: () => ({ data: [] }) }))
vi.mock('../pc/api', () => ({ usePcSessions: (days?: number) => pcSessions(days) }))
vi.mock('../sleep/api', () => ({
  useSleepSettings: () => ({ data: { air_alert: true } }),
  useUpdateSleepSettings: () => ({ mutate: vi.fn(), isPending: false }),
  useSleepLogs: () => ({
    data: Array.from({ length: 30 }, (_, i) => {
      const wake = Date.parse('2026-11-26T07:30:00Z') - i * 86_400_000
      return { id: String(i), user_id: 'u', date: new Date(wake).toISOString().slice(0, 10), bed_at: new Date(wake - 8 * 3_600_000).toISOString(), wake_at: new Date(wake).toISOString(), quality: null, note: null, updated_at: '', garmin: { score: 70 + (i % 10), deep_s: 3600 } }
    }),
  }),
}))

const { AirPage } = await import('./index')
const { SleepAirCard } = await import('./SleepAirCard')
const { RoomPanel } = await import('./insightParts')
const { DevicePanel } = await import('./parts')
const { HourProfile } = await import('./charts')

function wrap(ui: React.ReactNode) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('página Aire con datos', () => {
  it('ahora, gráficas, noches, humidificador y monitor', () => {
    wrap(<AirPage />)
    expect(screen.getByLabelText('Aire ahora')).toHaveTextContent('1.230')
    expect(screen.getByText(/Estás en casa: este es el aire que respiras/)).toBeInTheDocument()
    expect(screen.getByText('CO2 en casa')).toBeInTheDocument()
    expect(screen.getByText('Tus noches')).toBeInTheDocument()
    expect(screen.getByText(/Sí merece la pena/)).toBeInTheDocument()
    expect(screen.getByText('Habitación')).toBeInTheDocument()
    expect(screen.getByText(/36\.000 de 45\.000/)).toBeInTheDocument()
    expect(screen.getByText(/EWELINK CONECTADO/)).toBeInTheDocument()
    expect(screen.getByLabelText('¿Ventilo ahora?')).toHaveTextContent(/Ventila ya/)
    expect(screen.getByText('Dentro y fuera')).toBeInTheDocument()
    expect(screen.getByText(/La sequedad viene de ahí/)).toBeInTheDocument()
    expect(screen.getByText('Sueño y habitación')).toBeInTheDocument()
    expect(screen.getByText('Tu temperatura para dormir')).toBeInTheDocument()
    expect(screen.getByText('La habitación')).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Avisos del aire' })).toBeInTheDocument()
  })
  it('con las lecturas del periodo cargadas, lista las ventilaciones', () => {
    wrap(<AirPage />)
    expect(screen.getByText(/de 1\.150 a 650 ppm/)).toBeInTheDocument()
    expect(screen.queryByText(/No se ve ninguna ventilación/)).not.toBeInTheDocument()
  })
  it('el interruptor de avisos dice el umbral de antes de dormir como lo aplica el código (900 ppm o más)', () => {
    wrap(<AirPage />)
    expect(screen.getByText(/«ventila» antes de dormir si está a 900 ppm o más\./)).toBeInTheDocument()
    expect(screen.queryByText(/si pasa de 900/)).not.toBeInTheDocument()
  })
  it('pide el ordenador de los mismos 92 días que las noches, no solo los últimos 45', () => {
    pcSessions.mockClear()
    wrap(<AirPage />)
    expect(pcSessions).toHaveBeenCalledWith(92)
  })
  it('ficha en Sueño con el aire de anoche', () => {
    wrap(<SleepAirCard />)
    expect(screen.getByText('Aire anoche')).toBeInTheDocument()
    expect(screen.getByText('CO2 medio')).toBeInTheDocument()
  })
})

describe('página Aire sin las lecturas del periodo', () => {
  afterEach(() => {
    range.state = 'ok'
  })
  it('mientras carga no dice que faltan datos ni que no hay lecturas', () => {
    range.state = 'loading'
    wrap(<AirPage />)
    expect(screen.getByText(/Cargando las lecturas del periodo/)).toBeInTheDocument()
    expect(screen.queryByText(/Faltan datos/)).not.toBeInTheDocument()
    expect(screen.queryByText(/medidos de/)).not.toBeInTheDocument()
    expect(screen.queryByText('Sin lecturas en este periodo.')).not.toBeInTheDocument()
    expect(screen.queryByText(/No se ve ninguna ventilación/)).not.toBeInTheDocument()
  })
  it('si falla la consulta lo dice y deja reintentar, sin culpar al monitor', () => {
    range.state = 'error'
    wrap(<AirPage />)
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudieron cargar las lecturas de este periodo.')
    expect(screen.queryByText(/Faltan datos/)).not.toBeInTheDocument()
    expect(screen.queryByText(/No se ve ninguna ventilación/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'REINTENTAR' }))
    expect(range.refetch).toHaveBeenCalled()
  })
})

describe('página Aire cuando falla la carga inicial', () => {
  afterEach(() => {
    top.failed = false
  })
  it('lo dice y deja reintentar, en vez de invitar a conectar eWeLink', () => {
    top.failed = true
    wrap(<AirPage />)
    expect(screen.getByText('No se pudieron cargar las lecturas')).toBeInTheDocument()
    expect(screen.queryByText('Aún no hay lecturas')).not.toBeInTheDocument()
    expect(screen.queryByText(/Conecta tu cuenta eWeLink \(abajo\)/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(top.refetchLatest).toHaveBeenCalled()
    expect(top.refetchStatus).toHaveBeenCalled()
  })
})

describe('paneles sueltos', () => {
  it('cuota de eWeLink: punto de millar también con 4 cifras, en el texto y en la etiqueta de la barra', () => {
    wrap(<DevicePanel status={{ ...STATUS, quota: { month: '2026-11', used: 9500, budget: 45000, limit: 50000, interval_min: 1 } }} now={NOW} />)
    expect(screen.getByText(/9\.500 de 45\.000 peticiones este mes \(eWeLink da 50\.000;/)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Cuota del mes: 9.500 de 45.000 peticiones' })).toBeInTheDocument()
  })
  it('moho sin datos de fuera: no dice «sin riesgo», solo la humedad de dentro', () => {
    render(<RoomPanel vents={[]} fresh={null} loss={null} mould={{ minutes: 0, riskMin: 0, condMin: 0, humidMin: 720, worstWallRh: null }} />)
    expect(screen.getByText(/sin datos de fuera para estimar la pared/)).toBeInTheDocument()
    expect(screen.queryByText('sin riesgo')).not.toBeInTheDocument()
    expect(screen.queryByText(/no llega al 80 %/)).not.toBeInTheDocument()
    expect(screen.getByText(/12 h con más del 70 % de humedad dentro/)).toBeInTheDocument()
  })
  it('moho con datos de fuera y la pared seca: sin riesgo', () => {
    render(<RoomPanel vents={[]} fresh={null} loss={null} mould={{ minutes: 600, riskMin: 0, condMin: 0, humidMin: 0, worstWallRh: 60 }} />)
    expect(screen.getByText('sin riesgo')).toBeInTheDocument()
    expect(screen.getByText(/no llega al 80 %/)).toBeInTheDocument()
  })
  it('perfil por horas: cada hora del eje en su propio rótulo y el pico con punto de millar', () => {
    render(<HourProfile hours={Array.from({ length: 24 }, (_, h) => (h === 7 ? 1240 : 700))} />)
    for (const h of ['00', '06', '12', '18', '23']) expect(screen.getByText(h)).toBeInTheDocument()
    expect(screen.getByText(/^Pico: 07:00/)).toHaveTextContent('Pico: 07:00, 1.240 ppm')
  })
})
