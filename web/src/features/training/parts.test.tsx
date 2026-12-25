import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { WeeksChart } from './parts'
import type { WeekPoint } from './logic'

const none = { sessions: 0, minutes: 0 }
const week = (w: string, km: number, sessions: number): WeekPoint => ({
  week: w,
  km,
  sessions,
  volume: 0,
  kinds: { strength: none, boxing: none, other: none, run: { sessions, minutes: sessions * 30 } },
})
const points = [week('2026-11-09', 0, 0), week('2026-11-16', 5, 1), week('2026-11-23', 12.5, 2)]

describe('WeeksChart', () => {
  it('se recorre con las flechas y concuerda en número: «1 sesión», «2 sesiones»', () => {
    render(<WeeksChart points={points} />)
    fireEvent.click(screen.getByRole('radio', { name: 'Km' }))
    const chart = screen.getByRole('slider', { name: 'Recorrer la gráfica' })
    expect(chart).toHaveAttribute('aria-valuetext', expect.stringMatching(/Semana en curso: corridos 12,5 km.*2 sesiones/))
    fireEvent.keyDown(chart, { key: 'ArrowLeft' })
    expect(chart).toHaveAttribute('aria-valuetext', expect.stringMatching(/Semana del 16\/11: corridos 5,0 km.*1 sesión/))
  })

  it('por tiempo da el desglose por deporte, e Intro abre la semana elegida', () => {
    const onWeek = vi.fn()
    render(<WeeksChart points={points} onWeek={onWeek} />)
    const chart = screen.getByRole('slider', { name: 'Recorrer la gráfica' })
    expect(chart).toHaveAttribute('aria-valuetext', expect.stringMatching(/entrenados 1 h.*carrera 1 h/))
    fireEvent.keyDown(chart, { key: 'ArrowLeft' })
    fireEvent.keyDown(chart, { key: 'Enter' })
    expect(onWeek).toHaveBeenCalledWith('2026-11-16')
  })
})
