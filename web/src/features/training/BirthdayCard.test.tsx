import { render, screen } from '@testing-library/react'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { Workout } from '../../types/db'
import { EMPTY_PROFILE } from './vo2'

// Reloj fijo en el día del cumpleaños. Solo se falsea Date.
vi.useFakeTimers({ now: new Date(2026, 10, 18, 12, 0), toFake: ['Date'] })
afterAll(() => {
  vi.useRealTimers()
})

const run = (id: string, daysAgo: number, calories: number): Workout => ({
  id,
  user_id: 'u',
  kind: 'run',
  source: 'garmin',
  external_id: id,
  title: null,
  started_at: new Date(2026, 10, 18 - daysAgo, 8, 0).toISOString(),
  duration_min: 60,
  distance_km: 600,
  avg_hr: 150,
  max_hr: 170,
  calories,
  rpe: null,
  note: null,
  data: { sport: 'running' },
  created_at: '',
})

vi.mock('./api', () => ({
  useEffectiveProfile: () => ({ ...EMPTY_PROFILE, birth_date: '1996-11-18', weight_kg: 75 }),
  useWorkouts: () => ({ data: [run('a', 10, 900), run('b', 40, 650)] }),
  useGarminMetrics: () => ({
    data: [
      { date: '2026-01-10', vo2max: 53, vo2max_cycling: null, fitness_age: 28 },
      { date: '2026-11-10', vo2max: 51.5, vo2max_cycling: null, fitness_age: 29 },
    ],
  }),
}))

import { BirthdayCard } from './BirthdayCard'

describe('BirthdayCard', () => {
  it('el resumen del año lleva punto de millar y la bajada de VO2max, «−» (U+2212)', () => {
    render(<BirthdayCard />)
    expect(screen.getByText('¡FELIZ CUMPLEAÑOS! · 30 AÑOS')).toBeInTheDocument()
    // Antes: «1200 km corriendo · 1550 kcal» (es-ES no agrupa las 4 cifras por defecto).
    expect(screen.getByText('Tu último año: 2 entrenos · 2 h · 1.200 km corriendo · 1.550 kcal.')).toBeInTheDocument()
    // Antes: «VO2max -1,5 en el año.», con el guion ASCII.
    expect(screen.getByText('VO2max −1,5 en el año.')).toBeInTheDocument()
  })
})
