import { fireEvent, render, screen, within } from '@testing-library/react'
import type { DayLine } from './api'
import { dayEnd, dayStart } from './build'
import { timeline, totals, type Cat, type DayInput } from './timeline'

const TODAY = '2026-11-26'
const H = 3_600_000
const NOW = dayStart(TODAY) + 10 * H

function line(date: string, sleepH: number, now?: number): DayLine {
  const start = dayStart(date)
  const at = (h: number) => start + h * H
  const inp: DayInput = {
    start,
    end: start + 24 * H,
    now,
    sleep: [{ from: at(0), to: at(sleepH) }],
    training: [{ from: at(18), to: at(19), label: 'Carrera' }],
    moves: [],
    screens: [{ from: at(21), to: at(23), label: 'Netflix · Serie' }],
    pcActive: [{ from: at(9), to: at(13) }],
    workBlocks: [{ from: at(9), to: at(14) }],
    out: [],
    home: [{ from: at(0), to: at(20) }],
  }
  const segs = timeline(inp)
  return { date, segs, totals: totals(segs), missing: [] }
}

const calls = vi.hoisted(() => ({
  ends: [] as string[],
  loading: false,
  failed: [] as string[],
  scheduled: true,
  /** Cambia la línea de un día concreto (null: la de siempre). */
  tweak: null as null | ((d: DayLine) => DayLine),
}))
vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: {} }))
vi.mock('../today/hub/useNow', () => ({ useNow: () => new Date(NOW) }))
vi.mock('../../lib/dates', async (orig) => ({ ...(await orig<typeof import('../../lib/dates')>()), todayLocal: () => TODAY }))
vi.mock('./api', () => ({
  WEEK_DAYS: 7,
  useWeekLines: (end: string) => {
    calls.ends.push(end)
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(dayStart(end) + 12 * H - (6 - i) * 24 * H)
      const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      const l = line(date, date === '2026-11-25' ? 6 : 8, date === TODAY ? NOW : undefined)
      return calls.tweak ? calls.tweak(l) : l
    })
    return { days, loading: calls.loading, failed: calls.failed, scheduled: calls.scheduled }
  },
}))

const { DayPage } = await import('./index')

afterEach(() => {
  Object.assign(calls, { loading: false, failed: [], scheduled: true, tweak: null })
  vi.restoreAllMocks()
})

describe('página Mi día', () => {
  it('hoy hasta ahora, tramos, y otro día frente a la media de la semana', () => {
    render(<DayPage />)
    expect(screen.getByText('Hoy, hasta ahora')).toBeInTheDocument()
    expect(screen.getByLabelText('Hoy, hasta ahora')).toHaveTextContent('100 % explicado')
    expect(screen.getByLabelText('Tramo a tramo')).toHaveTextContent('Trabajo')
    // Ayer durmió 6 h frente a 8 h de media en los días completos (5 × 8 + 6) / 6.
    const wed = screen.getByRole('button', { name: /miércoles, 25 de noviembre/ })
    expect(wed).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(wed)
    expect(wed).toHaveAttribute('aria-pressed', 'true')
    const panel = screen.getByLabelText(/miércoles, 25 de noviembre/, { selector: 'section' })
    expect(panel).toHaveTextContent('Dormir6 h 00 −1 h 40')
    expect(panel).toHaveTextContent('Entreno1 h 00')
    expect(screen.getByLabelText('Tramo a tramo')).toHaveTextContent('Pantallas de ocio · Netflix · Serie')
    expect(screen.getByLabelText('La semana')).toHaveTextContent('media de 6 días completos')
  })

  it('el selector de día es un grupo de botones, no pestañas sin panel', () => {
    render(<DayPage />)
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.queryByRole('tab')).toBeNull()
    expect(screen.getByRole('group', { name: 'Día' })).toBeInTheDocument()
  })

  it('semana anterior y vuelta; no se pasa de hoy', () => {
    calls.ends.length = 0
    render(<DayPage />)
    expect(screen.getByRole('button', { name: 'Semana siguiente' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Semana anterior' }))
    expect(calls.ends[calls.ends.length - 1]).toBe('2026-11-19')
    fireEvent.click(screen.getByRole('button', { name: 'Semana siguiente' }))
    expect(calls.ends[calls.ends.length - 1]).toBe(TODAY)
  })

  it('mientras cargan las fuentes dice «Montando tu día…» y no pinta un día vacío; la navegación sigue', () => {
    calls.loading = true
    render(<DayPage />)
    expect(screen.getByText('Montando tu día…')).toBeInTheDocument()
    expect(screen.queryByText(/% explicado/)).toBeNull()
    expect(screen.queryByLabelText('Tramo a tramo')).toBeNull()
    expect(screen.getByRole('button', { name: 'Semana anterior' })).toBeInTheDocument()
  })

  it('si una fuente falla, avisa de cuál', () => {
    calls.failed = ['ubicación', 'ordenador']
    render(<DayPage />)
    expect(screen.getByRole('alert')).toHaveTextContent('No se ha podido cargar: ubicación, ordenador. El día puede estar incompleto.')
    expect(screen.getByText('Hoy, hasta ahora')).toBeInTheDocument()
  })

  it('un día sin dato de sueño no baja la media ni se compara con ella', () => {
    // El martes 24 no tiene registro de sueño: Dormir sale a 0 ese día, pero es un hueco.
    calls.tweak = (d) => (d.date === '2026-11-24' ? { ...line(d.date, 0), missing: ['sleep' as Cat] } : d)
    render(<DayPage />)
    // Media con las 5 noches con dato: (4 × 8 + 6) / 5 = 7 h 36, no (4 × 8 + 6 + 0) / 6 = 6 h 20.
    expect(screen.getByLabelText('La semana')).toHaveTextContent('Dormir7 h 36')
    fireEvent.click(screen.getByRole('button', { name: /martes, 24 de noviembre/ }))
    const panel = screen.getByLabelText(/martes, 24 de noviembre/, { selector: 'section' })
    expect(panel).not.toHaveTextContent('Dormir')
    expect(panel).toHaveTextContent('Entreno1 h 00')
  })

  it('sin horario de trabajo el ordenador es «Ordenador», sin «(no trabajo)»', () => {
    calls.scheduled = false
    calls.tweak = (d) => {
      const start = dayStart(d.date)
      const segs = timeline({ start, end: start + 24 * H, sleep: [], training: [], moves: [], screens: [], pcActive: [{ from: start + 9 * H, to: start + 13 * H }], workBlocks: [], out: [], home: [] })
      return { ...d, segs, totals: totals(segs) }
    }
    render(<DayPage />)
    fireEvent.click(screen.getByRole('button', { name: /miércoles, 25 de noviembre/ }))
    const blocks = screen.getByLabelText('Tramo a tramo')
    expect(blocks).toHaveTextContent('Ordenador4 h 00')
    expect(blocks).not.toHaveTextContent('no trabajo')
  })

  it('al tocar un tramo en el móvil la lectura se queda al levantar el dedo; con ratón se quita al salir', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 320, height: 46, right: 320, bottom: 46, x: 0, y: 0, toJSON: () => ({}) })
    render(<DayPage />)
    fireEvent.click(screen.getByRole('button', { name: /miércoles, 25 de noviembre/ }))
    const strip = screen.getByRole('img', { name: /Línea del día/ })
    // 22:00 de 24 h → Netflix (21-23).
    const reading = within(strip.closest('figure')!)
    fireEvent.pointerDown(strip, { clientX: (22 / 24) * 320, pointerType: 'touch' })
    expect(reading.getByText('21:00–23:00')).toBeInTheDocument()
    fireEvent.pointerLeave(strip, { pointerType: 'touch' })
    expect(reading.getByText('21:00–23:00')).toBeInTheDocument()
    fireEvent.pointerLeave(strip, { pointerType: 'mouse' })
    expect(reading.queryByText('21:00–23:00')).toBeNull()
    expect(reading.getByText('Toca la línea para ver un tramo')).toBeInTheDocument()
  })

  it('el día del cambio de hora (25 h en Madrid) cabe entero en la línea y en la barra de la semana', () => {
    const DST = '2026-10-25'
    const start = dayStart(DST)
    const end = dayEnd(DST) // medianoche real del día siguiente: 25 h después en Madrid
    calls.tweak = (d) => {
      if (d.date !== DST) return d
      const segs = timeline({ start, end, sleep: [], training: [], moves: [], screens: [{ from: end - H, to: end, label: 'Netflix · Serie' }], pcActive: [], workBlocks: [], out: [], home: [{ from: start, to: end }] })
      return { ...d, segs, totals: totals(segs) }
    }
    render(<DayPage />)
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole('button', { name: 'Semana anterior' }))
    expect(calls.ends[calls.ends.length - 1]).toBe('2026-10-29')
    fireEvent.click(screen.getByRole('button', { name: /domingo, 25 de octubre/ }))
    const rects = [...screen.getByRole('img', { name: /Línea del día/ }).querySelectorAll('rect')].map((r) => ({ x: Number(r.getAttribute('x')), w: Number(r.getAttribute('width')) }))
    // La última hora (Netflix) acaba justo en el borde derecho, no fuera del dibujo.
    const last = rects[rects.length - 1]
    expect(last.x).toBeCloseTo(((end - H - start) / (end - start)) * 320, 5)
    expect(last.x + last.w).toBeCloseTo(320, 5)
    for (const r of rects) expect(r.x + r.w).toBeLessThanOrEqual(320 + 1e-6)
    // Un día completo llena la barra de la semana, dure lo que dure.
    const bar = screen.getByRole('button', { name: /^Ver domingo,? 25$/ }).querySelector<HTMLElement>('span[style]')!
    expect(parseFloat(bar.style.width)).toBeCloseTo(100, 5)
  })
})
