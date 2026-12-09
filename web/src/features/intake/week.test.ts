import { describe, expect, it } from 'vitest'
import type { IntakeLog } from './logic'
import { atDayTime, logsOfDay, sumWeek, weekDays, weekStart } from './week'

const log = (id: string, substance: IntakeLog['substance'], amount: number, local: string): IntakeLog => ({
  id,
  substance,
  kind: 'x',
  amount,
  taken_at: new Date(local).toISOString(),
})

const LOGS = [
  log('a', 'caffeine', 95, '2026-11-30T08:00'),
  log('b', 'caffeine', 60, '2026-11-30T15:00'),
  log('c', 'alcohol', 12, '2026-12-05T21:00'),
  log('d', 'nicotine', 1, '2026-12-01T10:00'),
  log('e', 'supplement', 1, '2026-12-01T09:00'),
  log('f', 'caffeine', 95, '2026-11-23T08:00'),
]

describe('weekStart', () => {
  it('goes back to Monday', () => {
    expect(weekStart('2026-12-01')).toBe('2026-11-30')
    expect(weekStart('2026-11-30')).toBe('2026-11-30')
    expect(weekStart('2026-12-06')).toBe('2026-11-30')
  })
})

describe('weekDays', () => {
  it('adds doses for caffeine and alcohol, counts the rest', () => {
    const days = weekDays(LOGS, '2026-11-30')
    expect(days).toHaveLength(7)
    expect(days[0].totals.caffeine).toBe(155)
    expect(days[1].totals.nicotine).toBe(1)
    expect(days[1].totals.supplement).toBe(1)
    expect(days[5].totals.alcohol).toBe(12)
    expect(sumWeek(days)).toEqual({ caffeine: 155, alcohol: 12, nicotine: 1, supplement: 1 })
    expect(sumWeek(weekDays(LOGS, '2026-11-23')).caffeine).toBe(95)
  })
})

describe('logsOfDay', () => {
  it('sorts the day from early to late', () => {
    expect(logsOfDay(LOGS, '2026-11-30').map((l) => l.id)).toEqual(['a', 'b'])
  })
})

describe('atDayTime', () => {
  const now = new Date('2026-12-01T10:30').getTime()
  it('uses the chosen time on a past day', () => {
    expect(atDayTime('2026-11-28', '2026-12-01', '22:15', now)).toBe(new Date('2026-11-28T22:15').getTime())
  })
  it('uses the current clock time on that day when empty', () => {
    expect(atDayTime('2026-11-28', '2026-12-01', '', now)).toBe(new Date('2026-11-28T10:30').getTime())
  })
  it('today, a time still to come is yesterday', () => {
    expect(atDayTime('2026-12-01', '2026-12-01', '23:00', now)).toBe(new Date('2026-11-30T23:00').getTime())
  })
})
