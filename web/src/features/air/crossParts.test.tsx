import { fireEvent, render, screen } from '@testing-library/react'
import { CrossPanel, HeatPanel } from './crossParts'
import type { NightFull } from './sleepCross'

const H = 3_600_000

function night(i: number): NightFull {
  const wake = Date.parse('2026-11-01T07:00:00') + i * 24 * H
  const co2 = 700 + i * 50
  return {
    date: new Date(wake).toISOString().slice(0, 10),
    bed: wake - 8 * H,
    wake,
    nightMin: 480,
    measuredMin: 480,
    measured: true,
    air: { minutes: 480, co2Avg: co2, co2Max: co2, bandMin: { good: 0, ok: 0, stuffy: 0, bad: 0 }, tempAvg: 19 + (i % 3), tempMin: 19, tempMax: 21, humAvg: 45, humMin: 45, humLowMin: 0, humHighMin: 0, pm25Avg: null },
    riseRate: null,
    score: 90 - i * 2 + (i % 2),
    hours: 8,
    deepMin: 80,
    quality: null,
    away: false,
    remMin: null,
    awakeMin: null,
    hrv: null,
    rhr: null,
    confounders: [],
  }
}

describe('CrossPanel', () => {
  it('shows the fit, the headline and a point on tap', () => {
    const { container } = render(<CrossPanel nights={Array.from({ length: 10 }, (_, i) => night(i))} days={[]} journal={[]} daily={[]} />)
    expect(screen.getByText(/Relación fuerte/)).toBeInTheDocument()
    expect(screen.getByText(/Relación fuerte/).parentElement).toHaveTextContent(/cada \+100 ppm, puntuación −/)
    expect(screen.getByRole('button', { name: /CO2.*Puntuación/ })).toBeInTheDocument()
    const dots = container.querySelectorAll('svg g circle')
    fireEvent.pointerEnter(dots[0].parentElement!)
    expect(container.querySelector('figcaption')).toHaveTextContent(/700 ppm → 90 puntuación/)
  })
  it('asks for more data with few points', () => {
    render(<CrossPanel nights={[night(0)]} days={[]} journal={[]} daily={[]} />)
    expect(screen.getByText(/Hacen falta 5 noches/)).toBeInTheDocument()
  })
})

describe('HeatPanel', () => {
  it('draws from the first measured day (at least a week)', () => {
    const { container } = render(<HeatPanel grid={[{ date: '2026-11-30', hours: Array(24).fill(900) }]} today="2026-12-01" homeOnly />)
    expect(container.querySelectorAll('rect')).toHaveLength(7 * 24)
  })
})
