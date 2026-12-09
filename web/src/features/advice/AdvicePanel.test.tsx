import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { Advice } from '../../../../supabase/functions/_shared/advice'
import { nightFrom, outsideFrom, roomFrom } from './build'

const state = vi.hoisted(() => ({ list: [] as Advice[] }))
vi.mock('./api', () => ({ useAdvice: () => state.list }))

const { AdvicePanel } = await import('./AdvicePanel')
const { OUTDOOR_KEYS } = await import('./keys')

const air: Advice = { key: 'air_bad', severity: 'warn', title: 'Aire malo fuera (índice 76)', body: 'Mejor entrena dentro.', url: '/weather' }
const sleep: Advice = { key: 'sleep_short', severity: 'warn', title: 'Has dormido poco: 5 h 40', body: 'Sin café tarde.', url: '/sleep' }
const show = (ui: React.ReactNode, path = '/') => render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>)

describe('panel «Qué hacer ahora»', () => {
  it('enseña los consejos con su gravedad y enlaza a su página', () => {
    state.list = [air, sleep]
    show(<AdvicePanel />)
    expect(screen.getByLabelText('Qué hacer ahora')).toHaveTextContent('Ojo: Aire malo fuera (índice 76)Mejor entrena dentro.')
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/weather', '/sleep'])
  })
  it('en su propia página no enlaza; filtra y se esconde si no queda nada', () => {
    state.list = [air, sleep]
    const a = show(<AdvicePanel only={OUTDOOR_KEYS} />, '/weather')
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByText(/Has dormido poco/)).toBeNull()
    a.unmount()
    state.list = [sleep]
    show(<AdvicePanel only={OUTDOOR_KEYS} />)
    expect(screen.queryByLabelText('Qué hacer ahora')).toBeNull()
  })
})

describe('panel compacto de Inicio', () => {
  it('solo titulares; al tocar sale el detalle y el enlace', () => {
    state.list = [air, sleep]
    show(<AdvicePanel compact />)
    expect(screen.queryByText('Mejor entrena dentro.')).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
    const item = screen.getByRole('button', { name: /Aire malo fuera/ })
    expect(item).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(item)
    expect(screen.getByText('Mejor entrena dentro.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'ABRIR' })).toHaveAttribute('href', '/weather')
    fireEvent.click(item)
    expect(screen.queryByText('Mejor entrena dentro.')).toBeNull()
  })
  it('tres como mucho y el resto bajo «N más»', () => {
    state.list = [air, sleep, { ...air, key: 'rain', title: 'Lluvia hacia las 18:00' }, { ...air, key: 'uv', title: 'Sol fuerte' }, { ...air, key: 'cold', title: 'Heladas' }]
    show(<AdvicePanel compact />)
    expect(screen.queryByText('Sol fuerte')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '2 MÁS' }))
    expect(screen.getByText('Sol fuerte')).toBeInTheDocument()
  })
})

describe('datos de la app → motor', () => {
  it('une previsión y aire por hora, con los gases de ahora', () => {
    const t = Date.parse('2026-11-26T15:00:00Z')
    const o = outsideFrom(
      { now: null, days: [], hours: [{ t, temp: 12, code: 0, rainProb: 10, rainMm: 0, uv: 2 }] } as never,
      { now: { aqi: 76, pollen: { olive: 3 }, gases: { pm2_5: 34, ozone: 50 } }, days: [], hours: [{ t, aqi: 76 }] } as never,
    )!
    expect(o).toMatchObject({ aqi: 76, pm25: 34, o3: 50, no2: null, pollen: { olive: 3 } })
    expect(o.hours).toEqual([{ t, aqi: 76, temp: 12, rainProb: 10, rainMm: 0, uv: 2 }])
    expect(outsideFrom(undefined, undefined)).toBeNull()
  })
  it('noche entera de hoy y lectura reciente del monitor', () => {
    const logs = [{ date: '2026-11-26', bed_at: '2026-11-25T23:00:00Z', wake_at: '2026-11-26T05:30:00Z', garmin: { score: 60 } }] as never
    expect(nightFrom(logs, '2026-11-26', 8)).toEqual({ hours: 6.5, targetHours: 8, score: 60 })
    expect(nightFrom(logs, '2026-11-27', 8)).toBeNull()
    const now = Date.parse('2026-11-26T15:00:00Z')
    const r = { at: '2026-11-26T14:50:00Z', co2: 900, temp_c: 20, humidity: 45 }
    expect(roomFrom([r], now)).toEqual({ co2: 900, temp: 20, hum: 45 })
    expect(roomFrom([r], now + 3_600_000)).toBeNull()
  })
})
