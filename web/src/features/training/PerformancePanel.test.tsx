import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { addDays } from '../../lib/dates'
import type { Workout, WorkoutData } from '../../types/db'
import { PerformancePanel, WorkoutAdvanced } from './PerformancePanel'
import { EMPTY_PROFILE } from './vo2'

const TODAY = '2026-11-18'
let n = 0
/** Entreno a las 08:00 locales de `daysAgo` días antes de TODAY. */
const w = (daysAgo: number, over: Partial<Workout> = {}, data: WorkoutData = {}): Workout => ({
  id: 'w' + ++n,
  user_id: 'u',
  kind: 'run',
  source: 'garmin',
  external_id: String(n),
  title: null,
  started_at: new Date(`${addDays(TODAY, -daysAgo)}T08:00:00`).toISOString(),
  duration_min: 40,
  distance_km: 8,
  avg_hr: 150,
  max_hr: 170,
  calories: null,
  rpe: null,
  note: null,
  data: { sport: 'running', ...data },
  created_at: '',
  ...over,
})

const renderPanel = (workouts: Workout[], props: Partial<Parameters<typeof PerformancePanel>[0]> = {}) =>
  render(
    <MemoryRouter>
      <PerformancePanel workouts={workouts} today={TODAY} {...props} />
    </MemoryRouter>,
  )

describe('PerformancePanel', () => {
  /** Lo que se lee de la semana en curso al recorrer la gráfica de un panel. */
  const reading = (panel: string) => within(screen.getByRole('region', { name: panel })).getByRole('slider').getAttribute('aria-valuetext')

  it('con todas las semanas a cero no inventa escala; con datos, la cifra real', () => {
    // Última carrera hace 200 días: ni volumen ni carga en las semanas que se pintan.
    const { unmount } = renderPanel([w(200)])
    expect(reading('Volumen de carrera · 12 semanas')).toMatch(/ 0 km/)
    // Sin nada que medir no hay marcas en el eje (antes: «máx. 1»).
    expect(within(screen.getByRole('region', { name: 'Volumen de carrera · 12 semanas' })).queryByText('1')).toBeNull()
    unmount()
    renderPanel([w(1)])
    expect(reading('Volumen de carrera · 12 semanas')).toMatch(/ 8 km.*carrera 1.*la más larga 8/)
  })

  it('técnica: una diferencia que redondea a cero es «igual», sin «-0» ni veredicto; el resto con «−» y veredicto', () => {
    renderPanel([
      w(2, {}, { m: { cadence: 171.8, gct_ms: 250, vo_cm: 8 } }),
      w(40, {}, { m: { cadence: 172.1, gct_ms: 245, vo_cm: 8.6 } }),
    ])
    const tech = within(screen.getByRole('region', { name: 'Técnica · 30 días' }))
    // Cadencia 171,8 frente a 172,1: antes «-0 vs 30 días anteriores · peor».
    expect(tech.getByText('igual que los 30 días anteriores')).toBeInTheDocument()
    expect(tech.getByText('+5 vs 30 días anteriores · peor')).toBeInTheDocument()
    expect(tech.getByText('−0,6 vs 30 días anteriores · mejor')).toBeInTheDocument()
    expect(tech.queryByText(/-0/)).toBeNull()
  })

  it('la FC máx «de tus entrenos» sale de todos los deportes, como en «Tu cuerpo»', () => {
    renderPanel([w(1, { max_hr: 185 }), w(3, { kind: 'boxing', max_hr: 197, distance_km: null, data: {} })], {
      profile: { ...EMPTY_PROFILE, birth_date: '1996-01-01' },
    })
    fireEvent.click(screen.getByRole('button', { name: /^VO2max .*Ver detalle$/ }))
    expect(screen.getByText(/FC máx 197 ppm \(la más alta de tus entrenos\)/)).toBeInTheDocument()
  })

  it('el botón del VO2max dice la cifra al lector de pantalla, no solo «Ver detalle»', () => {
    renderPanel([w(1)], {
      daily: [{ date: addDays(TODAY, -2), vo2max: 53.4, fitness_age: 28 }],
      profile: { ...EMPTY_PROFILE, sex: 'male', birth_date: '1996-01-01' },
    })
    expect(screen.getByRole('button', { name: /^VO2max 53,4, .+ para tu edad, edad física 28\. Ver detalle$/ })).toBeInTheDocument()
  })

  it('las barras por semana se leen en es-ES: coma decimal y punto de millar', () => {
    // 8,5 km esta semana; carga de Garmin de 1.250 en una sesión.
    renderPanel([w(1, { distance_km: 8.5 }, { m: { load: 1250 } })])
    // Antes: «…: 8.5 km» y «…: 1250 carga».
    expect(within(screen.getByRole('region', { name: 'Volumen de carrera · 12 semanas' })).getByRole('img', { name: /: 8,5 km$/ })).toBeInTheDocument()
    const load = within(screen.getByRole('region', { name: 'Carga de entrenamiento' }))
    expect(load.getByRole('img', { name: /: 1\.250 carga$/ })).toBeInTheDocument()
    expect(load.getByRole('slider')).toHaveAttribute('aria-valuetext', expect.stringContaining('1.250 carga'))
  })

  it('esta semana por debajo de la media: la diferencia con «−» (U+2212)', () => {
    // 5 km esta semana frente a 10 km de media en las 3 anteriores.
    renderPanel([w(1, { distance_km: 5 }), w(8, { distance_km: 10 }), w(15, { distance_km: 10 }), w(22, { distance_km: 10 })])
    expect(screen.getByText('−50 % vs media de las 3 anteriores (10,0 km)')).toBeInTheDocument()
  })

  it('sin VO2max el botón lo dice', () => {
    renderPanel([w(1)])
    expect(screen.getByRole('button', { name: 'VO2max sin dato. Ver detalle' })).toBeInTheDocument()
  })
})

describe('WorkoutAdvanced', () => {
  it('una máxima de 0 °C es un dato: la fila de temperatura no desaparece', () => {
    // Antes `if (x.temp_max)` escondía «−3–0 °C» por ser 0 la máxima.
    const { unmount } = render(<WorkoutAdvanced w={w(1, {}, { m: { temp_min: -3, temp_max: 0 } })} />)
    expect(screen.getByText('Temperatura')).toBeInTheDocument()
    // El negativo con «−» (U+2212), no con el guion ASCII.
    expect(screen.getByText('−3–0 °C')).toBeInTheDocument()
    unmount()
    render(<WorkoutAdvanced w={w(1, {}, { m: { cadence: 170 } })} />)
    expect(screen.queryByText('Temperatura')).toBeNull()
  })

  it('las métricas de cuatro cifras llevan punto de millar', () => {
    render(<WorkoutAdvanced w={w(1, {}, { m: { load: 1250, elev_loss: 1480, power: 1020 } })} />)
    // Antes: «1250», «1480 m» y «1020 W».
    expect(screen.getByText('1.250')).toBeInTheDocument()
    expect(screen.getByText('1.480 m')).toBeInTheDocument()
    expect(screen.getByText('1.020 W')).toBeInTheDocument()
  })
})
