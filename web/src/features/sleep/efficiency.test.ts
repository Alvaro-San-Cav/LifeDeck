import { describe, expect, it } from 'vitest'
import { asleepMin, efficiencyOf } from './regularity'
import type { SleepLog } from './types'

const night = (d: number, asleepH: number | null) =>
  ({ date: `2026-11-0${d}`, bed_at: `2026-11-0${d}T00:00:00Z`, wake_at: `2026-11-0${d}T08:00:00Z`, garmin: asleepH === null ? null : { total_s: asleepH * 3600 } }) as SleepLog

describe('eficiencia propia', () => {
  it('usa tus noches con reloj; con menos de 3, la típica', () => {
    const mine = [night(1, 7.6), night(2, 7.8), night(3, 7.6)]
    expect(efficiencyOf(mine)).toBeCloseTo(0.95)
    expect(efficiencyOf(mine.slice(0, 2))).toBe(0.9)
    expect(asleepMin(night(4, null), efficiencyOf(mine))).toBe(456)
    expect(asleepMin(night(4, null))).toBe(432)
    expect(asleepMin(night(1, 7.6), 0.5)).toBe(456)
  })
})
