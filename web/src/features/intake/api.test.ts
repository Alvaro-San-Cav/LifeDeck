import { beforeEach, describe, expect, it, vi } from 'vitest'
import { daysWithout, lastTaken } from './logic'

type Row = { id: string; substance: string; kind: string; amount: unknown; taken_at: string }

/** Lo que usa la consulta del constructor de PostgREST. */
interface Q {
  select(): Q
  eq(c: string, v: unknown): Q
  gte(c: string, v: string): Q
  order(c: string, o: { ascending: boolean }): Q
  lt(c: string, v: string): Q
  range(a: number, b: number): Q
  limit(n: number): Q
  then(ok: (r: unknown) => unknown, ko?: (e: unknown) => unknown): Promise<unknown>
}

const h = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], failEq: false }))

// PostgREST de mentira: filtra, ordena y recorta como la consulta real.
vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: () => {
      let rows = [...h.rows]
      let failed = false
      let max = Infinity
      let lo = 0
      const order: [string, boolean][] = []
      const q: Q = {
        select: () => q,
        eq: (c, v) => {
          failed = h.failEq
          rows = rows.filter((r) => r[c] === v)
          return q
        },
        gte: (c, v) => {
          rows = rows.filter((r) => Date.parse(String(r[c])) >= Date.parse(v))
          return q
        },
        lt: (c, v) => {
          rows = rows.filter((r) => Date.parse(String(r[c])) < Date.parse(v))
          return q
        },
        range: (a, b) => {
          lo = a
          max = b - a + 1
          return q
        },
        order: (c, o) => {
          order.push([c, o.ascending])
          return q
        },
        limit: (n) => {
          max = n
          return q
        },
        then: (ok, ko) => {
          const sorted = [...rows].sort((a, b) => {
            for (const [c, asc] of order) {
              const d = String(a[c]).localeCompare(String(b[c]))
              if (d) return asc ? d : -d
            }
            return 0
          })
          const res = failed ? { data: null, error: new Error('boom') } : { data: sorted.slice(lo, lo + max), error: null }
          return Promise.resolve(res).then(ok, ko)
        },
      }
      return q
    },
  },
}))

const { fetchIntake } = await import('./api')

const TODAY = '2026-11-26'
const at = (y: number, m: number, d: number, hh = 12) => new Date(y, m - 1, d, hh).toISOString()
const row = (id: string, substance: string, taken_at: string, amount: unknown = 1): Row => ({ id, substance, kind: 'x', amount, taken_at })

describe('fetchIntake', () => {
  beforeEach(() => {
    h.rows = []
    h.failEq = false
  })

  it('una racha más larga que la ventana no pasa a «sin registros»', async () => {
    h.rows = [
      row('c1', 'caffeine', at(2026, 11, 26, 8), '95.00'),
      // Última copa hace 98 días y último cigarrillo hace meses: fuera de la ventana de 91 días.
      row('a-old', 'alcohol', at(2026, 5, 1, 20), '13.00'),
      row('a-last', 'alcohol', at(2026, 8, 20, 20), '13.00'),
      row('n-last', 'nicotine', at(2026, 7, 1, 9)),
      row('c-old', 'caffeine', at(2026, 6, 1, 9), '95.00'),
    ]
    const logs = await fetchIntake(TODAY)
    // Ventana primero y las antiguas al final, de reciente a antigua; solo la última de cada una.
    expect(logs.map((l) => l.id)).toEqual(['c1', 'a-last', 'n-last'])
    expect(logs.every((l) => typeof l.amount === 'number')).toBe(true)
    expect(daysWithout(logs, 'alcohol', TODAY)).toBe(98)
    expect(lastTaken(logs, 'nicotine', Date.parse(at(2026, 11, 26, 10)))).toBe(Date.parse(at(2026, 7, 1, 9)))
  })

  it('los suplementos vienen desde la primera toma: ni la racha ni el «antes» dependen de la ventana', async () => {
    h.rows = [row('s2', 'supplement', at(2026, 11, 26, 9)), row('s1', 'supplement', at(2026, 5, 1, 9)), row('c-old', 'caffeine', at(2026, 5, 1, 9))]
    expect((await fetchIntake(TODAY)).map((l) => l.id)).toEqual(['s2', 's1'])
  })

  it('si la última toma ya está en la ventana no se duplica', async () => {
    h.rows = [row('a1', 'alcohol', at(2026, 11, 20, 21), '13.00'), row('n1', 'nicotine', at(2026, 11, 25, 9)), row('a0', 'alcohol', at(2026, 3, 1, 21))]
    const logs = await fetchIntake(TODAY)
    expect(logs.map((l) => l.id)).toEqual(['n1', 'a1'])
  })

  it('sin tomas de alcohol ni nicotina sigue siendo null, no 0', async () => {
    h.rows = [row('c1', 'caffeine', at(2026, 11, 26, 8), '95.00')]
    const logs = await fetchIntake(TODAY)
    expect(daysWithout(logs, 'alcohol', TODAY)).toBeNull()
    expect(lastTaken(logs, 'nicotine', Date.parse(at(2026, 11, 26, 10)))).toBeNull()
  })

  it('un fallo en cualquiera de las consultas se propaga', async () => {
    h.rows = [row('c1', 'caffeine', at(2026, 11, 26, 8))]
    h.failEq = true
    await expect(fetchIntake(TODAY)).rejects.toThrow('boom')
  })
})
