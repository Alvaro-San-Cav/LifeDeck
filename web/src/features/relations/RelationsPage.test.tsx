import { fireEvent, render, screen, within } from '@testing-library/react'
import type { FactDay, FactVar } from '../../lib/relations'
import { fmtDiff, fmtValue, sentence, tone } from './format'

const VARS: FactVar[] = [
  { key: 'sleep_score', label: 'Puntuación de sueño', unit: '', group: 'sueño', better: 'up' },
  { key: 'caffeine', label: 'Cafeína', unit: 'mg', group: 'consumo', better: 'none' },
  { key: 'steps', label: 'Pasos', unit: '', group: 'salud', better: 'up' },
  { key: 'mood', label: 'Ánimo', unit: '1-5', group: 'ánimo', better: 'up', sensitive: true },
]

// 60 días: más cafeína la víspera, peor puntuación. Pasos: constante (no dice nada). Ánimo: solo 5 días.
const coffee = Array.from({ length: 60 }, (_, i) => ((i * 37) % 11) * 30)
const DAYS: FactDay[] = Array.from({ length: 60 }, (_, i) => ({
  date: new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10),
  weekend: i % 7 >= 5,
  v: { sleep_score: 85 - (i > 0 ? coffee[i - 1] : 0) / 15 + ((i * 7) % 3), caffeine: coffee[i], steps: 8000, mood: i < 5 ? 4 : null },
}))
// Hoy (2026-10-31, fijado abajo) va a medias: no debe entrar en los cruces.
const TODAY: FactDay = { date: '2026-10-31', weekend: true, v: { sleep_score: 20, caffeine: 0, steps: 300, mood: null } }
const facts = { period: { from: '2026-09-01', to: '2026-10-31', days: 61, timezone: 'Europe/Madrid' }, variables: VARS, days: [...DAYS, TODAY], counts: { sleep_score: 61, caffeine: 61, steps: 61, mood: 5 }, truncated: [] }

const state = vi.hoisted(() => ({ result: {} as Record<string, unknown> }))
vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: {} }))
vi.mock('../../lib/dates', async (orig) => ({ ...(await orig<typeof import('../../lib/dates')>()), todayLocal: () => '2026-10-31' }))
vi.mock('./api', () => ({ WINDOWS: [90, 180, 365], useFacts: () => state.result }))

const { RelationsPage } = await import('./index')

describe('página Relaciones', () => {
  it('ordena los factores del objetivo y enseña el efecto en sus unidades', () => {
    state.result = { data: facts, isPending: false, isError: false }
    render(<RelationsPage />)
    expect(screen.getByLabelText('Objetivo')).toHaveValue('sleep_score')
    expect(screen.getByText('DÍA ANTERIOR')).toBeInTheDocument()
    expect(screen.getByText(/El día después de más cafeína/)).toBeInTheDocument()
    // Hoy queda fuera (60 días, no 61) y los números concuerdan: «1 factor», «se repite».
    expect(screen.getByText(/se repite en las dos mitades/)).toHaveTextContent('60 días con dato de puntuación de sueño. Se ha mirado 1 factor: 1 se repite en las dos mitades del periodo.')
    // El ánimo, con 5 días, no entra como objetivo y se avisa en la cobertura.
    expect(screen.queryByRole('option', { name: 'Ánimo' })).toBeNull()
    expect(screen.getByText('1 variable tiene menos de 14 días con dato y aún no entra en los cruces.')).toBeInTheDocument()
    // La cobertura cuenta los mismos días que la cabecera (60, sin hoy), no los 61 de `counts`.
    const coverage = screen.getByText('Datos disponibles').closest('section')!
    expect(within(coverage).getByText('días con dato de 60')).toBeInTheDocument()
    expect(within(coverage).getByText('Puntuación de sueño').nextSibling).toHaveTextContent(/^60$/)
    expect(within(coverage).queryByText('61')).toBeNull()
    // Al tocar la ficha sale la nube de puntos.
    fireEvent.click(screen.getByRole('button', { expanded: false, name: /Cafeína/ }))
    expect(screen.getByRole('img', { name: /Cafeína frente a Puntuación de sueño/ })).toBeInTheDocument()
  })
  it('estados: cargando, error y sin datos suficientes', () => {
    state.result = { data: undefined, isPending: true, isError: false }
    const { unmount } = render(<RelationsPage />)
    expect(screen.getByText('Cruzando tus datos…')).toBeInTheDocument()
    unmount()
    state.result = { data: undefined, isPending: false, isError: true }
    const second = render(<RelationsPage />)
    expect(screen.getByText('No se pudo cargar')).toBeInTheDocument()
    second.unmount()
    const few = DAYS.slice(-3)
    state.result = { data: { ...facts, days: [...few, TODAY], counts: { sleep_score: 4, caffeine: 4, steps: 4, mood: 0 } }, isPending: false, isError: false }
    render(<RelationsPage />)
    expect(screen.getByText('Aún faltan datos')).toBeInTheDocument()
  })
  it('hoy no cuenta para llegar al mínimo: 14 días contando hoy son 13 para cruzar', () => {
    // El servidor cuenta hoy en `counts` (14), pero los cruces van hasta ayer (13): no puede salir como objetivo.
    const last = [...DAYS.slice(-13), TODAY]
    state.result = { data: { ...facts, days: last, counts: { sleep_score: 14, caffeine: 14, steps: 14, mood: 0 } }, isPending: false, isError: false }
    const { unmount } = render(<RelationsPage />)
    expect(screen.getByText('Aún faltan datos')).toBeInTheDocument()
    expect(screen.queryByText(/Se han mirado 0 factores/)).toBeNull()
    unmount()
    // Con 14 días hasta ayer sí entra, y la cobertura dice 14 (no 15).
    state.result = { data: { ...facts, days: [...DAYS.slice(-14), TODAY], counts: { sleep_score: 15, caffeine: 15, steps: 15, mood: 0 } }, isPending: false, isError: false }
    render(<RelationsPage />)
    expect(screen.getByLabelText('Objetivo')).toHaveValue('sleep_score')
    expect(screen.getByText(/14 días con dato de/)).toBeInTheDocument()
    expect(screen.getByText('días con dato de 14')).toBeInTheDocument()
  })
})

describe('textos', () => {
  const [score, caf] = VARS
  const bed: FactVar = { key: 'sleep_bed', label: 'Hora de acostarte', unit: 'min desde 12:00', group: 'sueño', better: 'none' }
  it('valores, relojes y diferencias', () => {
    expect(fmtValue(caf, 190)).toBe('190 mg')
    expect(fmtValue(score, 81.26)).toBe('81,3')
    expect(fmtValue(bed, 690)).toBe('23:30')
    expect(fmtDiff(bed, -25)).toBe('−25 min')
    expect(fmtDiff(score, 4.5)).toBe('+4,5')
  })
  it('tono según qué es mejor para el objetivo', () => {
    expect(tone(score, -5)).toBe('bad')
    expect(tone(score, 5)).toBe('good')
    expect(tone(bed, 20)).toBe('neutral')
  })
  it('frase «sin» frente a «con»', () => {
    const r = { driver: 'caffeine', lag: 0 as const, n: 30, rho: -0.4, halves: [-0.3, -0.4] as [number, number], stable: true, split: 'zero' as const, low: { n: 20, mean: 82, upTo: 0 }, high: { n: 10, mean: 74, from: 60 }, diff: -8 }
    expect(sentence(r, caf, score)).toBe('Los días con cafeína (10 días), puntuación de sueño: 74; sin (20 días): 82.')
  })
  it('frase por tercios: respeta siglas y pinta la escala del ánimo como «/ 5»', () => {
    const co2: FactVar = { key: 'air_co2', label: 'CO2 de la habitación', unit: 'ppm', group: 'aire', better: 'down' }
    const hrv: FactVar = { key: 'hrv', label: 'VFC nocturna', unit: 'ms', group: 'salud', better: 'up' }
    const r = { driver: 'air_co2', lag: 0 as const, n: 60, rho: -0.4, halves: [-0.3, -0.4] as [number, number], stable: true, split: 'thirds' as const, low: { n: 20, mean: 52, upTo: 700 }, high: { n: 20, mean: 48, from: 900 }, diff: -4 }
    expect(sentence(r, co2, hrv)).toBe('Los días con más CO2 de la habitación (900 ppm o más), VFC nocturna: 48 ms; con menos (hasta 700 ppm): 52 ms.')
    const m = { ...r, driver: 'mood', low: { n: 20, mean: 6800, upTo: 3 }, high: { n: 25, mean: 9234, from: 4 }, diff: 2434 }
    expect(sentence(m, VARS[3], VARS[2])).toBe('Los días con más ánimo (4 / 5 o más), pasos: 9.234; con menos (hasta 3 / 5): 6.800.')
  })
})
