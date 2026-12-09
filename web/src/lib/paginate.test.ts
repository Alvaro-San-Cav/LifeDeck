// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { fetchAllPages, fetchPagesParallel } from './paginate'

describe('fetchAllPages', () => {
  const rows = Array.from({ length: 5 }, (_, i) => i)
  const fetchPage = vi.fn(async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null }))

  it('junta todas las páginas hasta una incompleta', async () => {
    fetchPage.mockClear()
    expect(await fetchAllPages(fetchPage, 2)).toEqual(rows)
    expect(fetchPage.mock.calls).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
    ])
  })

  it('página exacta: pide una más vacía y para', async () => {
    fetchPage.mockClear()
    expect(await fetchAllPages(fetchPage, 5)).toEqual(rows)
    expect(fetchPage).toHaveBeenCalledTimes(2)
  })

  it('propaga el error', async () => {
    await expect(fetchAllPages(async () => ({ data: null, error: new Error('x') }))).rejects.toThrow('x')
  })
})

describe('fetchPagesParallel', () => {
  const rows = Array.from({ length: 7 }, (_, i) => i)
  it('con total: primera página y el resto en paralelo, en orden', async () => {
    const calls: number[] = []
    const fetchPage = async (from: number, to: number) => {
      calls.push(from)
      await new Promise((r) => setTimeout(r, from === 2 ? 10 : 0))
      return { data: rows.slice(from, to + 1), error: null, count: rows.length }
    }
    expect(await fetchPagesParallel(fetchPage, 2, 2)).toEqual(rows)
    expect(calls.sort()).toEqual([0, 2, 4, 6])
  })
  it('sin total: sigue en serie', async () => {
    const fetchPage = async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null })
    expect(await fetchPagesParallel(fetchPage, 3)).toEqual(rows)
  })
  it('servidor que recorta las páginas (max-rows < pageSize): no deja huecos', async () => {
    const cap = 3
    const fetchPage = async (from: number, to: number) => ({
      data: rows.slice(from, Math.min(to, from + cap - 1) + 1),
      error: null,
      count: rows.length,
    })
    expect(await fetchPagesParallel(fetchPage, 5)).toEqual(rows)
  })
  it('pageSize inválido no se queda en bucle', async () => {
    const fetchPage = async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null })
    expect(await fetchAllPages(fetchPage, 0)).toEqual(rows)
  })
  it('un error en cualquier página falla todo', async () => {
    const fetchPage = async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: from === 4 ? new Error('x') : null, count: 7 })
    await expect(fetchPagesParallel(fetchPage, 2)).rejects.toThrow('x')
  })
})
