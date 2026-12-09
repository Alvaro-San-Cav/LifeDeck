import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { WeeksChart } from './parts'

describe('WeeksChart', () => {
  it('el título de cada semana concuerda en número: «1 sesión», «2 sesiones»', () => {
    const { container } = render(
      <WeeksChart
        points={[
          { week: '2026-11-09', km: 0, sessions: 0 },
          { week: '2026-11-16', km: 5, sessions: 1 },
          { week: '2026-11-23', km: 12.5, sessions: 2 },
        ]}
      />,
    )
    const titles = [...container.querySelectorAll('title')].map((t) => t.textContent)
    expect(titles).toEqual(['Semana del 09/11: 0,0 km, 0 sesiones', 'Semana del 16/11: 5,0 km, 1 sesión', 'Semana del 23/11: 12,5 km, 2 sesiones'])
  })
})
