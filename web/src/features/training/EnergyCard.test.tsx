import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { addDays, todayLocal } from '../../lib/dates'
import { EMPTY_PROFILE } from './vo2'

let daily: { date: string; kcal_total: number }[] = []

vi.mock('./api', () => ({
  useEffectiveProfile: () => ({ ...EMPTY_PROFILE, sex: 'male', birth_date: '1996-01-01', height_cm: 180, weight_kg: 75 }),
  useWorkouts: () => ({ data: [] }),
  useGarminDaily: () => ({ data: daily }),
}))

import { EnergyCard } from './EnergyCard'

describe('EnergyCard', () => {
  it('las kcal de cuatro cifras llevan punto de millar', () => {
    render(
      <MemoryRouter>
        <EnergyCard />
      </MemoryRouter>,
    )
    // Basal ≈ 1.700 y total ≈ 2.000 con este perfil: antes «1730» y «2076».
    expect(screen.getAllByText(/^\d\.\d{3}$/).length).toBeGreaterThanOrEqual(4)
    expect(screen.queryByText(/^\d{4}$/)).toBeNull()
  })

  it('con el gasto medido por el reloj manda ese, no la fórmula', () => {
    daily = [1, 2, 3, 4, 5].map((i) => ({ date: addDays(todayLocal(), -i), kcal_total: 2700 }))
    render(
      <MemoryRouter>
        <EnergyCard />
      </MemoryRouter>,
    )
    expect(screen.getByText(/medida por Garmin en 5 días/)).toBeInTheDocument()
    expect(screen.getAllByText('2.700').length).toBeGreaterThan(0)
    expect(screen.queryByText('Basal')).toBeNull()
  })
})
