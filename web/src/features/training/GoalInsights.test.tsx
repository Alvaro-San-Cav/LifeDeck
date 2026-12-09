import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { addDays, todayLocal } from '../../lib/dates'

vi.mock('./api', () => ({
  useEffectiveProfile: () => ({ sex: null, birth_date: null, height_cm: null, weight_kg: null, max_hr: null, vo2max_running: null, vo2max_cycling: null, lthr: null, garmin_synced_at: null }),
  useWorkouts: () => ({ data: [] }),
}))

import { GoalInsights } from './GoalInsights'

const insights = (start: string, target: string, weeks: number) =>
  render(<GoalInsights title="Peso" unit="kg" start={start} target={target} deadline={addDays(todayLocal(), weeks * 7)} onUseStart={() => {}} />)

describe('GoalInsights · meta de peso', () => {
  it('al subir a ritmo seguro cita el rango de subida (hasta 0,5 %), no el de bajada', () => {
    // 70 → 73 kg en 20 semanas: +0,15 kg/semana (0,2 %).
    insights('70', '73', 20)
    expect(screen.getByText(/\+0,15 kg\/semana \(0,2 % de tu peso\)\. Ritmo seguro \(hasta un 0,5 %\/semana\)\./)).toBeInTheDocument()
    expect(screen.queryByText(/0,5–1 %/)).toBeNull()
  })

  it('al bajar a ritmo seguro cita el rango real del cálculo (0,25–1 %)', () => {
    // 80 → 76 kg en 16 semanas: −0,25 kg/semana (0,3 %), que el rango antiguo «0,5–1 %» dejaba fuera.
    insights('80', '76', 16)
    // La bajada con «−» (U+2212), no con el guion ASCII.
    expect(screen.getByText(/^−0,25 kg\/semana \(0,3 % de tu peso\)\. Ritmo seguro \(0,25–1 %\/semana\)\./)).toBeInTheDocument()
  })
})
