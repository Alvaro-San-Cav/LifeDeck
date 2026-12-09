import { describe, expect, it, vi } from 'vitest'
import { fetchHr, hrDays, parseHeartRate } from './garminHr'

describe('parseHeartRate', () => {
  it('pares [ms, bpm] con descriptores; descarta nulos y fuera de rango', () => {
    const r = parseHeartRate(
      {
        calendarDate: '2026-11-16',
        heartRateValueDescriptors: [
          { index: 0, key: 'timestamp' },
          { index: 1, key: 'heartrate' },
        ],
        heartRateValues: [
          [1794870000000, 61],
          [1794870120000, null],
          [1794870240000, 300],
          [1794870360000, 72.4],
        ],
      },
      '2026-11-16',
    )
    expect(r).toEqual({ date: '2026-11-16', t: [1794870000, 1794870360], bpm: [61, 72] })
  })
  it('sin valores: null', () => {
    expect(parseHeartRate({ heartRateValues: [] }, '2026-11-16')).toBeNull()
    expect(parseHeartRate(null, '2026-11-16')).toBeNull()
  })
})

describe('hrDays', () => {
  const now = Date.parse('2026-11-16T12:00:00Z')
  it('14 días la primera vez; luego desde el día antes del último', () => {
    const first = hrDays(null, now)
    expect(first).toHaveLength(14)
    expect(first[13]).toBe('2026-11-16')
    expect(hrDays('2026-11-15', now)).toEqual(['2026-11-14', '2026-11-15', '2026-11-16'])
    expect(hrDays('2026-01-01', now)).toHaveLength(14)
  })
  it('fecha guardada ilegible: backfill en vez de RangeError', () => {
    expect(hrDays('basura', now)).toEqual(hrDays(null, now))
    expect(hrDays('2026-11-15T00:00:00Z', now)).toHaveLength(14)
  })
})

describe('fetchHr', () => {
  it('un día que falla no tumba el resto', async () => {
    const f = vi.fn(async (url: string) =>
      url.includes('2026-11-15') ? new Response('', { status: 500 }) : new Response(JSON.stringify({ heartRateValues: [[1794870000000, 60]] })),
    ) as unknown as typeof fetch
    const { rows, errors } = await fetchHr(f, 't', ['2026-11-15', '2026-11-16'])
    expect(rows.map((r) => r.date)).toEqual(['2026-11-16'])
    expect(errors[0]).toMatch(/^hr 2026-11-15/)
  })
})
