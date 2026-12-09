import { describe, expect, it } from 'vitest'
import { dayDetail, fmtNightMinute, nights, periodSummary, weekHourGrid, weekdayAvg } from './history'
import type { PcSession } from './logic'

const at = (d: string, hhmm: string) => new Date(`${d}T${hhmm}`).getTime()
const s = (kind: PcSession['kind'], d: string, a: string, b: string, d2 = d): PcSession => ({ kind, start: at(d, a), end: at(d2, b) })

// Medido desde el 23 nov (lunes). 2 h de uso cada día a las 10:00; el 28 (sábado), 4 h y hasta tarde.
const SESSIONS: PcSession[] = [
  s('on', '2026-11-20', '09:00', '12:00'),
  ...['23', '24', '25', '26', '27', '29', '30'].map((d) => s('active', `2026-11-${d}`, '10:00', '12:00')),
  s('active', '2026-11-28', '20:00', '00:30', '2026-11-29'),
  s('media', '2026-11-30', '21:00', '22:00'),
]
const TODAY = '2026-12-01'

describe('dayDetail', () => {
  it('sums the day and finds first and last use', () => {
    const d = dayDetail(SESSIONS, '2026-11-30')
    expect(d.active).toBe(2 * 3_600_000)
    expect(d.media).toBe(3_600_000)
    expect(d.first).toBe(at('2026-11-30', '10:00'))
    expect(d.last).toBe(at('2026-11-30', '22:00'))
    expect(d.blocks).toBe(1)
    expect(d.measured).toBe(true)
    expect(dayDetail(SESSIONS, '2026-11-20').measured).toBe(false)
  })
})

describe('periodSummary', () => {
  it('averages measured days and compares with the period before', () => {
    const p = periodSummary(SESSIONS, TODAY, 7)
    expect(p.days).toBe(7)
    // 6 días de 2 h + el 28 con 4 h (el resto de la sesión cae el 29, que suma 30 min).
    expect(p.total).toBe((6 * 2 + 4 + 0.5) * 3_600_000)
    expect(p.best?.date).toBe('2026-11-28')
    expect(p.prevAvg).toBeNull()
  })
})

describe('weekHourGrid and weekdayAvg', () => {
  it('fills Monday at 10 with 60 min and leaves unmeasured weekdays null', () => {
    const g = weekHourGrid(SESSIONS, TODAY, 7)
    expect(g[0][10]).toBe(60)
    expect(g[0][15]).toBe(0)
    expect(g[5][21]).toBe(60)
    const w = weekdayAvg(SESSIONS, TODAY, 7)
    expect(w[0]).toEqual({ avg: 2 * 3_600_000, n: 1 })
    expect(w[5].avg).toBe(4 * 3_600_000)
  })
})

describe('nights', () => {
  it('gives the last use of each measured night, past midnight counted on', () => {
    const n = nights(SESSIONS, TODAY, 3)
    expect(n.map((x) => x.date)).toEqual(['2026-11-28', '2026-11-29', '2026-11-30'])
    expect(n[0].minute).toBe(24 * 60 + 30)
    expect(fmtNightMinute(n[0].minute!)).toBe('00:30')
    expect(n[1].last).toBeNull()
    expect(fmtNightMinute(n[2].minute!)).toBe('22:00')
  })
})
