import { describe, expect, it } from 'vitest'
import { LOCATION_THIN_CONCURRENCY, locationThinPages, type Row } from './store.ts'

/** RPC falsa con `total` puntos: sirve cada página en otra vuelta del bucle y apunta cuántas hay en vuelo. */
function fakeRpc(total: number) {
  const rows: Row[] = Array.from({ length: total }, (_, i) => ({ t: i }))
  const calls: [number, number][] = []
  let inFlight = 0
  let maxInFlight = 0
  const fetchPage = async (from: number, to: number) => {
    calls.push([from, to])
    inFlight++
    maxInFlight = Math.max(maxInFlight, inFlight)
    await new Promise((r) => setTimeout(r, 0))
    inFlight--
    return { data: rows.slice(from, to + 1), error: null, count: total }
  }
  return { rows, calls, fetchPage, max: () => maxInFlight }
}

describe('locationThinPages', () => {
  it('pide las páginas de insights_location_thin de una en una', async () => {
    const rpc = fakeRpc(4500)
    const out = await locationThinPages(rpc.fetchPage, 1000)
    expect(LOCATION_THIN_CONCURRENCY).toBe(1)
    expect(rpc.max()).toBe(1)
    expect(rpc.calls).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
      [3000, 3999],
      [4000, 4999],
    ])
    expect(out).toEqual(rpc.rows)
  })

  it('un tramo corto sigue siendo una sola llamada', async () => {
    const rpc = fakeRpc(300)
    expect(await locationThinPages(rpc.fetchPage, 1000)).toEqual(rpc.rows)
    expect(rpc.calls).toEqual([[0, 999]])
  })

  it('un error en una página corta la lectura', async () => {
    const rpc = fakeRpc(2500)
    const failing = async (from: number, to: number) => (from === 1000 ? { data: null, error: new Error('timeout'), count: null } : rpc.fetchPage(from, to))
    await expect(locationThinPages(failing, 1000)).rejects.toThrow('timeout')
    // La tercera página no llega a pedirse.
    expect(rpc.calls).toEqual([[0, 999]])
  })
})
