import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '../../lib/dates'
import type { GarminDaily } from './health'

let rows: GarminDaily[] = []

vi.mock('./api', () => ({
  useGarminDaily: () => ({ data: rows, isPending: false }),
  useGarminHr: () => ({ data: [] }),
}))
// La nota de «Listo para entrenar» tiene sus propios tests y tira de la API de sueño.
vi.mock('./ReadinessCard', () => ({ ReadinessCard: () => null }))

import { DailyHealthPanel } from './DailyHealthPanel'
import { HealthTrends } from './HealthTrends'

const TODAY = '2026-11-26'
const day = (date: string, p: Partial<GarminDaily> = {}): GarminDaily => ({
  date,
  steps: null,
  step_goal: null,
  distance_m: null,
  rhr: null,
  rhr_7d: null,
  stress_avg: null,
  intensity_moderate: null,
  intensity_vigorous: null,
  floors: null,
  kcal_active: null,
  hrv_night: null,
  hrv_week: null,
  hrv_status: null,
  ...p,
})
/** Valor del KPI con ese rótulo. */
const kpi = (k: string) => screen.getByText(k).nextElementSibling?.textContent

beforeEach(() => {
  rows = []
})

describe('Salud del día', () => {
  it('sin minutos de intensidad de Garmin pinta «—», no «0 min»', () => {
    rows = [day(TODAY, { steps: 5000, step_goal: 8000, kcal_active: 1234, hrv_night: 48 })]
    render(<DailyHealthPanel today={TODAY} workouts={[]} />)
    // Cuatro cifras con punto de millar (es-ES no lo pone por defecto).
    expect(kpi('Pasos')).toBe('5.000')
    expect(screen.getByText(/meta 8\.000/)).toBeInTheDocument()
    expect(screen.getByText(/1\.234 kcal activas/)).toBeInTheDocument()
    expect(kpi('Intensidad')).toBe('—')
    // La variabilidad se llama «VFC», como en el resto de la app.
    expect(screen.getByText(/VFC nocturna 48 ms/)).toBeInTheDocument()
  })

  it('la diferencia de pasos con la semana lleva «−» (U+2212) y punto de millar', () => {
    rows = [day(TODAY, { steps: 5000 }), ...[1, 2, 3].map((i) => day(addDays(TODAY, -i), { steps: 6500 }))]
    const { unmount } = render(<DailyHealthPanel today={TODAY} workouts={[]} />)
    // Antes: «-1.500 vs semana», con el guion ASCII.
    expect(screen.getByText(/−1\.500 vs semana/)).toBeInTheDocument()
    unmount()
    rows = [day(TODAY, { steps: 8000 }), ...[1, 2, 3].map((i) => day(addDays(TODAY, -i), { steps: 6500 }))]
    render(<DailyHealthPanel today={TODAY} workouts={[]} />)
    expect(screen.getByText(/\+1\.500 vs semana/)).toBeInTheDocument()
  })

  it('con minutos, los vigorosos cuentan doble', () => {
    rows = [day(TODAY, { steps: 5000, intensity_moderate: 10, intensity_vigorous: 5 })]
    render(<DailyHealthPanel today={TODAY} workouts={[]} />)
    expect(kpi('Intensidad')).toBe('20 min')
  })
})

describe('Tendencias de salud', () => {
  it('los días sin dato no cuentan como 0 pasos: la media de la gráfica coincide con el KPI', () => {
    // 30 días, 6 sin reloj (sin fila) y uno con fila vacía; el resto a 10.000 pasos.
    rows = Array.from({ length: 30 }, (_, i) => i)
      .filter((i) => i % 5 !== 2)
      .map((i) => day(addDays(TODAY, -i), i === 0 ? {} : { steps: 10000, rhr: 50 }))
    render(<HealthTrends today={TODAY} />)
    expect(kpi('Pasos / día')).toBe('10.000')
    // Antes: «Media diaria 7.667 pasos» (23 días con dato repartidos entre 30).
    expect(screen.getByRole('img', { name: /^Media diaria 10\.000 pasos/ })).toBeInTheDocument()
    expect(screen.getByText('— media 10.000 pasos')).toBeInTheDocument()
  })

  it('la gráfica de pasos conserva el eje temporal: un día sin dato es un hueco en su sitio, no una barra menos', () => {
    // 30 días con 7 seguidos sin reloj a mitad de mes: 23 días con dato.
    rows = Array.from({ length: 30 }, (_, i) => i)
      .filter((i) => i < 10 || i > 16)
      .map((i) => day(addDays(TODAY, -i), { steps: 10000, rhr: 50 }))
    render(<HealthTrends today={TODAY} />)
    const bars = [...screen.getByRole('img', { name: /^Media diaria 10\.000 pasos/ }).querySelectorAll('rect')]
    // Antes: 23 barras pegadas, de modo que cada una ya no caía en su día.
    expect(bars).toHaveLength(30)
    const empty = bars.map((b, i) => (b.getAttribute('height') === '0' ? i : -1)).filter((i) => i >= 0)
    // Hoy es la última barra (29): los días −16…−10 son las posiciones 13…19.
    expect(empty).toEqual([13, 14, 15, 16, 17, 18, 19])
    expect(screen.getByText(/^Por día/)).toBeInTheDocument()
  })

  it('en «1 año» la gráfica va por semanas aunque haya pocos días con dato', () => {
    // 80 días con pasos en todo el año: antes salían 80 barras rotuladas «Por día».
    rows = Array.from({ length: 80 }, (_, i) => day(addDays(TODAY, -i * 4), { steps: 10000, rhr: 50 }))
    render(<HealthTrends today={TODAY} />)
    fireEvent.click(screen.getByRole('radio', { name: '1 año' }))
    expect(screen.getByText(/^Media diaria por semana/)).toBeInTheDocument()
    // 365 días en tramos de 7: 53 barras, no una por día con dato.
    expect(screen.getByRole('img', { name: /^Media diaria 10\.000 pasos/ }).querySelectorAll('rect')).toHaveLength(53)
  })

  it('las tendencias a la baja llevan «−» (U+2212), no el guion ASCII', () => {
    // Pulso de 60 a 50 y estrés de 40 a 30 entre las dos mitades del periodo; hoy, 5 ppm bajo la base.
    rows = Array.from({ length: 30 }, (_, i) => day(addDays(TODAY, -i), { steps: 8000, rhr: i === 0 ? 45 : i < 15 ? 50 : 60, stress_avg: i < 15 ? 30 : 40 }))
    render(<HealthTrends today={TODAY} />)
    expect(screen.getByText('−10 ppm · mejorando')).toBeInTheDocument()
    expect(screen.getByText('−10 en la 2.ª mitad')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/-\d/)
  })

  it('intensidad de 7 días sin ningún dato: «—» y sin tono de objetivo cumplido', () => {
    rows = Array.from({ length: 10 }, (_, i) => day(addDays(TODAY, -i), { steps: 8000, rhr: 50 }))
    const { unmount } = render(<HealthTrends today={TODAY} />)
    expect(kpi('Intensidad 7 días')).toBe('—')
    expect(kpi('Pasos / día')).toBe('8.000')
    unmount()
    rows = rows.map((r, i) => (i < 3 ? { ...r, intensity_moderate: 20, intensity_vigorous: 20 } : r))
    render(<HealthTrends today={TODAY} />)
    expect(kpi('Intensidad 7 días')).toBe('180 min')
  })
})
