import { fireEvent, render, screen } from '@testing-library/react'
import { DailyBars, HourBars } from '.'

/** Alto de una barra respecto al de la gráfica. */
const share = (r: Element) => Number(r.getAttribute('height')) / Number(r.closest('svg')!.getAttribute('height'))

describe('DailyBars', () => {
  it('con todo a cero y floor 0 no pinta NaN', () => {
    const data = [{ date: '2026-11-01' }, { date: '2026-11-02' }]
    const { container } = render(<DailyBars data={data} value={() => 0} fmt={(x) => `${x} min`} floor={0} />)
    expect(container.innerHTML).not.toContain('NaN')
  })

  it('rotula el máximo real de los datos, no el suelo del eje', () => {
    const data = [
      { date: '2026-11-01', n: 5 },
      { date: '2026-11-02', n: 12 },
    ]
    render(<DailyBars data={data} value={(d) => d.n} fmt={(x) => `${x} págs`} floor={20} />)
    expect(screen.getByText(/máx\. 12 págs/)).toBeInTheDocument()
    expect(screen.getByRole('img')).toHaveAccessibleName(/máximo 12 págs/)
    expect(screen.queryByText(/20 págs/)).not.toBeInTheDocument()
  })

  it('el suelo sigue marcando la escala: un día flojo no llena el gráfico', () => {
    const data = [{ date: '2026-11-01' }, { date: '2026-11-02' }]
    const { container } = render(<DailyBars data={data} value={() => 10} fmt={(x) => `${x} págs`} floor={20} />)
    // 10 sobre un eje de 20 → en torno a media altura (el eje deja algo de aire arriba), no la altura completa.
    expect(share(container.querySelector('rect')!)).toBeCloseTo(0.5, 1)
  })

  it('un día sin dato (null) es un hueco: sin barra y fuera de la media', () => {
    const data: { date: string; n: number | null }[] = [
      { date: '2026-11-01', n: 10 },
      { date: '2026-11-02', n: null },
      { date: '2026-11-03', n: 20 },
    ]
    const { container } = render(<DailyBars data={data} value={(d) => d.n} fmt={(x) => `${x} págs`} floor={20} />)
    // Media de los dos días con dato (15), no de los tres (10).
    expect(screen.getByText('media 15 págs')).toBeInTheDocument()
    expect(screen.getByRole('img')).toHaveAccessibleName('Media diaria 15 págs; máximo 20 págs.')
    // El hueco conserva su posición, con altura 0.
    const [a, gap, b] = [...container.querySelectorAll('rect')].map(share)
    expect(gap).toBe(0)
    expect(b / a).toBeCloseTo(2)
    // Y al recorrerla se lee «sin datos», no un 0.
    const slider = screen.getByRole('slider', { name: 'Recorrer la gráfica' })
    fireEvent.keyDown(slider, { key: 'ArrowLeft' })
    expect(slider).toHaveAttribute('aria-valuetext', expect.stringContaining('sin datos'))
  })

  it('sin ningún valor no pinta la línea ni rotula media o máximo', () => {
    const data = [{ date: '2026-11-01' }, { date: '2026-11-02' }]
    const { container } = render(<DailyBars data={data} value={() => null} fmt={(x) => `${x} págs`} floor={20} />)
    expect(screen.queryByText(/media/)).not.toBeInTheDocument()
    expect(screen.queryByText(/máx\./)).not.toBeInTheDocument()
    expect(screen.getByRole('img')).toHaveAccessibleName('Sin datos.')
    expect(container.querySelector('line[stroke-dasharray]')).toBeNull()
    expect(container.innerHTML).not.toContain('NaN')
  })

  it('por semanas, la media global es la de los días, no la de los tramos', () => {
    // 92 días → 14 tramos; el primero es parcial (1 día, a 92) y el resto van a 0.
    const data = Array.from({ length: 92 }, (_, i) => ({ date: `d${i}`, n: i === 0 ? 92 : 0 }))
    render(<DailyBars data={data} value={(d) => d.n} fmt={(x) => `${x} min`} floor={0} />)
    // 92 / 92 días = 1; la media de tramos daba 92 / 14.
    expect(screen.getByText('media 1 min')).toBeInTheDocument()
    expect(screen.getByText(/Media diaria por semana · máx\. 92 min/)).toBeInTheDocument()
  })
})

describe('HourBars', () => {
  it('sin datos no inventa una hora punta', () => {
    render(<HourBars hours={Array(24).fill(0)} fmt={(m) => `${m} min`} />)
    expect(screen.getByText('Aún no hay datos por hora.')).toBeInTheDocument()
    expect(screen.queryByText(/Hora punta/)).not.toBeInTheDocument()
  })
  it('con datos señala la hora punta', () => {
    const hours = Array(24).fill(0)
    hours[21] = 90
    render(<HourBars hours={hours} fmt={(m) => `${m} min`} />)
    expect(screen.getByText(/Hora punta 21:00/)).toBeInTheDocument()
  })
})
