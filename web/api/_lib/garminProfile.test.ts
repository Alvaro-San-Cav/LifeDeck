import { describe, expect, it } from 'vitest'
import { parseGarminProfile } from './garmin.ts'

describe('parseGarminProfile', () => {
  it('userData: gramos → kg, sexo, nacimiento, VO2max', () => {
    expect(
      parseGarminProfile({
        userData: { gender: 'MALE', weight: 74500, height: 178, birthDate: '1995-03-02', vo2MaxRunning: 53, lactateThresholdHeartRate: 172 },
      }),
    ).toEqual({ sex: 'male', birth_date: '1995-03-02', height_cm: 178, weight_kg: 74.5, vo2max_running: 53, vo2max_cycling: null, lthr: 172 })
  })

  it('valores absurdos o vacío → null', () => {
    expect(parseGarminProfile({ userData: { weight: 5, height: 20 } })).toBeNull()
    expect(parseGarminProfile(null)).toBeNull()
  })
})
