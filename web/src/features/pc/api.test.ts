import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Lo que usa la consulta del constructor de PostgREST. */
interface Q {
  select(): Q
  gte(c: string, v: string): Q
  in(c: string, v: string[]): Q
  lt(c: string, v: string): Q
  order(c: string, o: { ascending: boolean }): Q
  limit(n: number): Q
  range(a: number, b: number): Q
  then(ok: (r: unknown) => unknown, ko?: (e: unknown) => unknown): Promise<unknown>
}

const h = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], calls: 0, fail: false }))

/** Tope de filas por respuesta de PostgREST (`max-rows` de Supabase): `.limit()` no lo supera. */
const MAX_ROWS = 1000

// PostgREST de mentira: filtra, ordena, pagina y recorta a MAX_ROWS como el real.
vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: () => {
      // Sin un orden total, Postgres no garantiza el mismo orden entre empates de una petición a otra.
      let rows = h.calls++ % 2 ? [...h.rows] : [...h.rows].reverse()
      let lo = 0
      let hi = Infinity
      const order: [string, boolean][] = []
      const q: Q = {
        select: () => q,
        gte: (c, v) => {
          rows = rows.filter((r) => Date.parse(String(r[c])) >= Date.parse(v))
          return q
        },
        in: (c, v) => {
          rows = rows.filter((r) => v.includes(String(r[c])))
          return q
        },
        lt: (c, v) => {
          rows = rows.filter((r) => Date.parse(String(r[c])) < Date.parse(v))
          return q
        },
        order: (c, o) => {
          order.push([c, o.ascending])
          return q
        },
        limit: (n) => {
          hi = lo + n - 1
          return q
        },
        range: (a, b) => {
          lo = a
          hi = b
          return q
        },
        then: (ok, ko) => {
          const sorted = [...rows].sort((a, b) => {
            for (const [c, asc] of order) {
              const x = a[c] as string | number
              const y = b[c] as string | number
              if (x !== y) return (x < y ? -1 : 1) * (asc ? 1 : -1)
            }
            return 0
          })
          const data = sorted.slice(lo, Math.min(hi + 1, lo + MAX_ROWS))
          return Promise.resolve(h.fail ? { data: null, error: new Error('boom') } : { data, error: null }).then(ok, ko)
        },
      }
      return q
    },
  },
}))

const { fetchPcSessions, fetchPcSessionsRange } = await import('./api')
const { byDay } = await import('./logic')

const TODAY = '2026-11-26'
const MIN = 60_000
const base = new Date(2026, 9, 20).getTime()
let id = 0
const row = (kind: string, start: number, end: number) => ({ id: ++id, kind, started_at: new Date(start).toISOString(), ended_at: new Date(end).toISOString() })

describe('fetchPcSessions', () => {
  beforeEach(() => {
    h.rows = []
    h.calls = 0
    h.fail = false
    id = 0
  })

  it('con más de 1000 tramos llegan todos, también los más recientes', async () => {
    // Un tramo suelto y 1250 parejas active/on con el mismo inicio: 2501 filas, con una pareja en cada salto de página.
    h.rows = [row('on', base - 60 * MIN, base - 50 * MIN)]
    for (let i = 0; i < 1250; i++) {
      const start = base + i * 30 * MIN
      h.rows.push(row('active', start, start + 10 * MIN), row('on', start, start + 20 * MIN))
    }
    // Fuera de la ventana de 46 días: no se pide.
    h.rows.push(row('on', new Date(2026, 8, 1).getTime(), new Date(2026, 8, 1, 2).getTime()))

    const list = await fetchPcSessions(TODAY)
    expect(list).toHaveLength(2501)
    // Ni filas repetidas ni perdidas entre páginas.
    expect(new Set(list.map((s) => `${s.kind}|${s.start}`)).size).toBe(2501)
    // Antiguos primero, y el último tramo es el más reciente.
    expect(list.every((s, i) => i === 0 || list[i - 1].start <= s.start)).toBe(true)
    expect(list[list.length - 1].start).toBe(base + 1249 * 30 * MIN)
    expect(list[0]).toEqual({ kind: 'on', start: base - 60 * MIN, end: base - 50 * MIN })
  })

  it('sin tramos devuelve lista vacía y un fallo se propaga', async () => {
    expect(await fetchPcSessions(TODAY)).toEqual([])
    h.fail = true
    await expect(fetchPcSessions(TODAY)).rejects.toThrow('boom')
  })

  it('la ventana se puede pedir más corta o más larga que la de la página', async () => {
    const at = (m: number, d: number) => new Date(2026, m, d, 10).getTime()
    // 1 de septiembre (fuera de los 45 días), 20 de octubre (dentro) y 20 de noviembre (última semana).
    h.rows = [row('on', at(8, 1), at(8, 1) + 10 * MIN), row('on', at(9, 20), at(9, 20) + 10 * MIN), row('on', at(10, 20), at(10, 20) + 10 * MIN)]
    expect((await fetchPcSessions(TODAY, 7)).map((s) => s.start)).toEqual([at(10, 20)])
    expect((await fetchPcSessions(TODAY)).map((s) => s.start)).toEqual([at(9, 20), at(10, 20)])
    expect((await fetchPcSessions(TODAY, 90)).map((s) => s.start)).toEqual([at(8, 1), at(9, 20), at(10, 20)])
  })

  it('si ya se medía antes de la ventana, lo marca con un tramo sin duración: los días sin uso son ceros de verdad', async () => {
    const at = (m: number, d: number) => new Date(2026, m, d, 10).getTime()
    h.rows = [row('on', at(7, 1), at(7, 1) + MIN), row('active', at(8, 1), at(8, 1) + 10 * MIN), row('active', at(8, 2), at(8, 2) + 10 * MIN), row('active', at(10, 24), at(10, 24) + 60 * MIN)]
    const list = await fetchPcSessions(TODAY, 7)
    expect(list).toEqual([
      { kind: 'active', start: at(8, 1), end: at(8, 1) },
      { kind: 'active', start: at(10, 24), end: at(10, 24) + 60 * MIN },
    ])
    expect(byDay(list, TODAY, 7).every((d) => d.measured)).toBe(true)
  })
})

describe('fetchPcSessionsRange', () => {
  beforeEach(() => {
    h.rows = []
    h.calls = 0
    h.fail = false
    id = 0
  })

  it('trae los tramos que tocan el rango, también el que lo cruza por el principio, y ninguno de fuera', async () => {
    const from = new Date(2026, 8, 7).getTime()
    const to = new Date(2026, 8, 14).getTime()
    h.rows = [
      row('on', from - 120 * MIN, from - 60 * MIN), // acaba antes
      row('on', from - 30 * MIN, from + 30 * MIN), // cruza el inicio
      row('active', from + 60 * MIN, from + 90 * MIN),
      row('on', to - 10 * MIN, to + 10 * MIN), // cruza el final
      row('on', to, to + 10 * MIN), // empieza justo al acabar el rango
    ]
    const list = await fetchPcSessionsRange(new Date(from).toISOString(), new Date(to).toISOString())
    expect(list.map((s) => s.start)).toEqual([from - 30 * MIN, from + 60 * MIN, to - 10 * MIN])
    expect(list[1]).toEqual({ kind: 'active', start: from + 60 * MIN, end: from + 90 * MIN })
  })

  it('pagina igual que la ventana, sin repetir ni perder la pareja que cae en el salto de página', async () => {
    // Un tramo suelto delante y 600 parejas active/on con el mismo inicio: 1201 filas, y la fila 1000 parte una pareja.
    const from = base - 60 * MIN
    h.rows = [row('on', from, base - 50 * MIN)]
    for (let i = 0; i < 600; i++) {
      const start = base + i * 30 * MIN
      h.rows.push(row('active', start, start + 10 * MIN), row('on', start, start + 20 * MIN))
    }
    const to = base + 600 * 30 * MIN
    const list = await fetchPcSessionsRange(new Date(from).toISOString(), new Date(to).toISOString())
    expect(list).toHaveLength(1201)
    expect(new Set(list.map((s) => `${s.kind}|${s.start}`)).size).toBe(1201)
    // Antiguos primero, y el último tramo es el más reciente.
    expect(list.every((s, i) => i === 0 || list[i - 1].start <= s.start)).toBe(true)
    expect(list[list.length - 1].start).toBe(base + 599 * 30 * MIN)
  })

  it('sin tramos devuelve lista vacía y un fallo se propaga', async () => {
    const from = new Date(base).toISOString()
    const to = new Date(base + 60 * MIN).toISOString()
    expect(await fetchPcSessionsRange(from, to)).toEqual([])
    h.fail = true
    await expect(fetchPcSessionsRange(from, to)).rejects.toThrow('boom')
  })
})
