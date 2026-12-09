import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { EMPTY_PROFILE } from './vo2'

vi.mock('./api', () => ({
  useEffectiveProfile: () => ({ ...EMPTY_PROFILE, sex: 'male', birth_date: '1996-01-01', height_cm: 180, weight_kg: 75 }),
  useWorkouts: () => ({ data: [] }),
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
})
