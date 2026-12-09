import { render, screen } from '@testing-library/react'
import { LEVEL_INFO, POLLUTANT_INFO, bestHour } from './airInfo'
import { AirCard } from '.'
import type { Air } from './extras'
import { AQI_LEVELS, pollutantLimits } from './insights'

const H = 3_600_000
const NOW = new Date('2026-11-26T22:30:00').getTime()

const air: Air = {
  now: { aqi: 76, pollen: { olive: 4 }, gases: { pm2_5: 34, ozone: 20 } },
  days: [],
  hours: [
    { t: NOW + H, aqi: 70 },
    { t: NOW + 9 * H, aqi: 38 },
    { t: NOW + 30 * H, aqi: 10 },
  ],
}

describe('qué significa la calidad del aire', () => {
  it('hay explicación para cada nivel y cada contaminante, y los cortes salen de la misma escala', () => {
    expect(LEVEL_INFO).toHaveLength(AQI_LEVELS.length)
    expect(Object.keys(POLLUTANT_INFO)).toEqual(['pm2_5', 'pm10', 'ozone', 'nitrogen_dioxide'])
    expect(pollutantLimits('pm2_5')).toEqual({ good: 10, bad: 25 })
  })

  it('mejor hora: la de menos índice en 24 h, solo si mejora de verdad', () => {
    expect(bestHour(air.hours!, NOW, 76)).toEqual({ t: NOW + 9 * H, aqi: 38 }) // la de dentro de 30 h queda fuera
    expect(bestHour([{ t: NOW + H, aqi: 70 }], NOW, 76)).toBeNull()
    expect(bestHour(air.hours!, NOW, null)).toBeNull()
  })

  it('el recuadro dice qué significa, qué implica, qué pesa más y cuándo salir', () => {
    render(<AirCard air={air} now={NOW} />)
    const card = screen.getByLabelText('Calidad del aire')
    expect(card).toHaveTextContent('El aire es malo. Puede irritar ojos y garganta')
    expect(card).toHaveTextContent('Nivel «malo»: índice 61–80.')
    expect(card).toHaveTextContent('Deporte fueraMejor dentro; fuera, suave y corto.')
    expect(card).toHaveTextContent('VentanasVentila poco rato (3–5 minutos) y cierra.')
    expect(card).toHaveTextContent('Lo que más pesa ahora: Partículas finas (PM2.5).')
    expect(card).toHaveTextContent('Bueno hasta 10 µg/m³ · malo por encima de 25 µg/m³.')
    expect(card).toHaveTextContent('Mejor momento para salir o ventilar: 07:00 (índice 38).')
    expect(card).toHaveTextContent('Granos de polen por m³ de aire')
  })

  it('sin índice no inventa significado; con aire limpio no señala ningún contaminante', () => {
    const none = render(<AirCard air={{ now: { aqi: null, pollen: {} }, days: [] }} now={NOW} />)
    expect(screen.queryByText(/Deporte fuera/)).toBeNull()
    none.unmount()
    render(<AirCard air={{ now: { aqi: 12, pollen: {}, gases: { pm2_5: 5 } }, days: [] }} now={NOW} />)
    expect(screen.getByLabelText('Calidad del aire')).toHaveTextContent('El aire está limpio')
    expect(screen.queryByText(/Lo que más pesa ahora/)).toBeNull()
  })
})
