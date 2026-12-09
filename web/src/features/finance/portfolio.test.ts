import { describe, expect, it } from 'vitest'
import { dayMonth, eurRound, eurRoundSigned, pctFmt, pctPlain } from './portfolioFormat'
import { groupPositions, parsePortfolio, readPortfolio, seriesChange } from './portfolio'

const base = {
  as_of: '2026-11-14',
  net_worth: 123456.789,
  portfolio_value: 100000,
  cash: 20000,
  crypto_value: 3456.78,
  invested: 80000,
  gain: 20000,
  return_pct: 25,
  twr_annual_pct: 9.87,
  top: [{ name: 'Vanguard Global', value: 60000, pct: 60 }],
  classes: [{ name: 'Renta variable', value: 90000, pct: 90 }],
  series: [
    { d: '2026-11-14', v: 100000, i: 80000 },
    { d: '2026-10-01', v: 90000, i: 78000 },
  ],
}

describe('portfolio', () => {
  it('valida y normaliza (redondea, ordena la serie)', () => {
    const p = parsePortfolio(base)
    expect(p.ok).toBe(true)
    if (!p.ok) return
    expect(p.value.net_worth).toBe(123456.79)
    expect(p.value.series[0].d).toBe('2026-10-01')
  })

  it('rechaza fechas, importes y listas inválidas', () => {
    expect(parsePortfolio({ ...base, as_of: '14/11/2026' })).toEqual({ ok: false, error: 'invalid_date' })
    expect(parsePortfolio({ ...base, net_worth: 'mucho' })).toEqual({ ok: false, error: 'invalid_net_worth' })
    expect(parsePortfolio({ ...base, top: Array.from({ length: 13 }, () => ({ name: 'x', value: 1 })) })).toMatchObject({ ok: false })
    expect(parsePortfolio({ ...base, series: [{ d: 'x', v: 1 }] })).toEqual({ ok: false, error: 'invalid_series' })
    expect(readPortfolio(null)).toBeNull()
  })

  it('campos opcionales ausentes → null / listas vacías', () => {
    const p = parsePortfolio({ as_of: '2026-11-14', net_worth: 10 })
    expect(p.ok && p.value).toMatchObject({ cash: null, top: [], classes: [], positions: [], series: [] })
  })

  it('rendimiento a 30 días descontando compras', () => {
    const p = parsePortfolio(base)
    if (!p.ok) throw new Error()
    // 100000 - 90000 - (80000 - 78000) = 8000
    expect(seriesChange(p.value.series, 30)).toEqual({ abs: 8000, pct: 8.89 })
    expect(seriesChange([], 30)).toBeNull()
  })

  it('euros agrupando miles también con 4 cifras', () => {
    expect(eurRound(5000).replace(/\s/g, ' ')).toBe('5.000 €')
    expect(eurRound(123456.7).replace(/\s/g, ' ')).toBe('123.457 €')
  })
})

describe('formato de patrimonio', () => {
  const sp = (s: string) => s.replace(/\s/g, ' ')
  it('el signo sale del valor redondeado: nunca «−0 €»', () => {
    expect(sp(eurRoundSigned(-0.4, true))).toBe('0 €')
    expect(sp(eurRoundSigned(-1234.6))).toBe('−1.235 €')
    expect(sp(eurRoundSigned(1234.4, true))).toBe('+1.234 €')
    expect(sp(eurRoundSigned(1234.4))).toBe('1.234 €')
  })
  it('porcentajes con «−» tipográfico y sin «-0,0 %»', () => {
    expect(pctFmt(12.34)).toBe('+12,3 %')
    expect(pctFmt(-4)).toBe('−4,0 %')
    expect(pctFmt(-0.04)).toBe('0,0 %')
    expect(pctPlain(2.06)).toBe('2,1 %')
  })
  it('fecha de precios DD/MM', () => {
    expect(dayMonth('2026-11-07')).toBe('07/11')
    expect(dayMonth('raro')).toBe('—')
  })
})

describe('groupPositions', () => {
  const pos = (name: string, value: number) => ({ name, value, pct: value })
  it('agrupa < 2 % en «Otros» y ordena por valor', () => {
    const p = parsePortfolio({ ...base, portfolio_value: 100, positions: [pos('C', 1), pos('A', 60), pos('B', 38), pos('D', 1)] })
    expect(p.ok).toBe(true)
    if (!p.ok) return
    expect(p.value.positions.map((x) => x.name)).toEqual(['A', 'B', 'C', 'D'])
    const g = groupPositions(p.value)
    expect(g.main.map((x) => x.name)).toEqual(['A', 'B'])
    expect(g.others).toEqual({ name: 'Otros (2)', value: 2, pct: 2 })
  })
  it('sin positions usa top', () => {
    const g = groupPositions({ positions: [], top: [{ name: 'X', value: 10, pct: null }], portfolio_value: 10 })
    expect(g.main).toEqual([{ name: 'X', value: 10, pct: 100 }])
    expect(g.others).toBeNull()
  })
  it('rechaza positions mal formadas', () => {
    expect(parsePortfolio({ ...base, positions: [{ name: '', value: 1 }] })).toMatchObject({ ok: false, error: 'invalid_positions' })
  })
})
