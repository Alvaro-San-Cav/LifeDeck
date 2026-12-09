import { describe, expect, it } from 'vitest'
import { perspective } from './perspective'

describe('perspectiva del periodo', () => {
  it('nuevos y reencuentros', () => {
    const p = perspective(
      [
        { artist: 'Nuevo', first_at: '2026-11-12T10:00:00Z', last_before: null, total_ms: 9e5, in_ms: 9e5 },
        { artist: 'Habitual', first_at: '2016-01-01T00:00:00Z', last_before: '2026-11-01T00:00:00Z', total_ms: 9e9, in_ms: 5e5 },
        { artist: 'Vuelve', first_at: '2017-01-01T00:00:00Z', last_before: '2019-05-01T00:00:00Z', total_ms: 9e8, in_ms: 7e5 },
      ],
      '2026-11-10T00:00:00Z',
    )
    expect(p.freshCount).toBe(1)
    expect(p.fresh[0].name).toBe('Nuevo')
    expect(p.returns).toEqual([{ name: 'Vuelve', ms: 7e5, lastBefore: '2019-05-01', yearsAway: 7 }])
  })
})
