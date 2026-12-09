import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { HrChart } from './HrChart'

describe('HrChart', () => {
  it('pinta el eje Y en ppm con marcas redondas dentro del rango', () => {
    const day = new Date(2026, 10, 16).getTime()
    const pts = [
      { t: day + 3_600_000, bpm: 48 },
      { t: day + 3_720_000, bpm: 75 },
      { t: day + 3_840_000, bpm: 112 },
    ]
    const { container } = render(<HrChart pts={pts} date="2026-11-16" />)
    expect(screen.getByText('Pulso del día · ppm')).toBeInTheDocument()
    // Rango 43–117: marcas cada 20.
    for (const v of ['60', '80', '100']) expect(screen.getByText(v)).toBeInTheDocument()
    // Una línea de guía por marca, además de las de 06/12/18 h.
    expect(container.querySelectorAll('line[stroke-dasharray="2 3"]')).toHaveLength(3)
  })

  it('las guías de las 06, 12 y 18 van a su hora de reloj en la misma escala que la curva', () => {
    const day = new Date(2026, 10, 16).getTime()
    const pts = [
      { t: day + 6 * 3_600_000, bpm: 50 },
      { t: day + 6 * 3_600_000 + 120_000, bpm: 60 },
    ]
    const { container } = render(<HrChart pts={pts} date="2026-11-16" />)
    const guides = [...container.querySelectorAll('line:not([stroke-dasharray])')].map((l) => Number(l.getAttribute('x1')))
    // Día normal de 24 h sobre 320 de ancho.
    expect(guides).toEqual([80, 160, 240])
    // La primera muestra (06:00) arranca justo en la guía de las 06.
    expect(container.querySelector('path')?.getAttribute('d')).toMatch(/^M80\.0,/)
  })
})
