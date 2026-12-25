import { describe, expect, it } from 'vitest'
import {
  formatEur,
  formatSignedEur,
  guessCategory,
  normConcept,
  formToInput,
  monthLabel,
  parseAmount,
  parseQuick,
  avgClosedSpend,
  forecastSpend,
  pastMonths,
  defaultEntryDate,
  fiscalMonth,
  historyPoints,
  monthPace,
  monthShort,
  movesToFiscal,
  pendingTotals,
  pickSnapshot,
  rateLabel,
  readSummary,
  relativeTime,
  relevanceShares,
  type EntryForm,
} from './logic'

describe('parseAmount', () => {
  it.each([
    ['12,50', 12.5],
    ['12.50', 12.5],
    ['12', 12],
    ['1.200', 1200],
    ['1.200,5', 1200.5],
    ['1,200.50', 1200.5],
    ['1.234.567', 1234567],
    ['12€', 12],
    ['0,999', 1],
  ])('%s → %s', (raw, n) => {
    expect(parseAmount(raw)).toBe(n)
  })

  it.each(['', 'abc', '0', '0,00', '12,', ',5', '1..2', '1,2,3', '12,5.3.1', '99999999', '-5'])('rechaza %j', (raw) => {
    expect(parseAmount(raw)).toBeNull()
  })
})

describe('parseQuick', () => {
  it('importe delante = gasto', () => {
    expect(parseQuick('12,50 café')).toEqual({ kind: 'GASTO', amount: 12.5, concept: 'café' })
  })
  it('+ delante = ingreso', () => {
    expect(parseQuick('+1200 nómina de noviembre')).toEqual({ kind: 'INGRESO', amount: 1200, concept: 'nómina de noviembre' })
  })
  it('importe al final también vale', () => {
    expect(parseQuick('cena con amigos 30€')).toEqual({ kind: 'GASTO', amount: 30, concept: 'cena con amigos' })
  })
  it('sin importe o sin concepto → null', () => {
    expect(parseQuick('café')).toBeNull()
    expect(parseQuick('12,50')).toBeNull()
    expect(parseQuick('café con leche')).toBeNull()
    expect(parseQuick('   ')).toBeNull()
  })
  it('una cantidad pequeña delante no se toma como importe', () => {
    expect(parseQuick('2 cafés 3,40')).toEqual({ kind: 'GASTO', amount: 3.4, concept: '2 cafés' })
    expect(parseQuick('3 cervezas 9')).toEqual({ kind: 'GASTO', amount: 9, concept: '3 cervezas' })
    expect(parseQuick('12,50 café 2')).toEqual({ kind: 'GASTO', amount: 12.5, concept: 'café 2' })
    expect(parseQuick('+1200 nómina 2')).toMatchObject({ kind: 'INGRESO', amount: 1200 })
    expect(parseQuick('100 gasolina 2')).toMatchObject({ amount: 100, concept: 'gasolina 2' })
  })
})

describe('formToInput', () => {
  const base: EntryForm = {
    kind: 'GASTO',
    dir: 'TRASPASO_SALIDA',
    amount: '9,99',
    concept: ' Netflix ',
    date: '2026-11-15',
    category: '',
    relevance: 'SUP',
  }
  it('gasto con relevancia y sin categoría', () => {
    expect(formToInput(base)).toEqual({
      date: '2026-11-15',
      kind: 'GASTO',
      amount: 9.99,
      concept: 'Netflix',
      category: null,
      relevance: 'SUP',
    })
  })
  it('la relevancia solo aplica a gastos; traspaso usa la dirección', () => {
    const r = formToInput({ ...base, kind: 'TRASPASO', dir: 'TRASPASO_ENTRADA', category: 'Cuenta' })
    expect(r).toMatchObject({ kind: 'TRASPASO_ENTRADA', relevance: null, category: 'Cuenta' })
  })
  it('errores legibles', () => {
    expect(formToInput({ ...base, amount: 'x' })).toMatch(/importe/)
    expect(formToInput({ ...base, concept: '  ' })).toMatch(/concepto/)
  })
})

describe('resumen mensual', () => {
  it('readSummary es defensivo y calcula ahorro/tasa si faltan', () => {
    const s = readSummary({
      ingresos: 2000,
      gastos: '1500',
      por_categoria: [{ nombre: 'Casa', importe: 700 }, { nombre: 'Ocio', importe: 900 }, { nombre: '', importe: 3 }, 'x'],
      por_relevancia: { NE: 700, LI: 500, SUP: 'raro' },
      estado: 'ABIERTO',
    })
    expect(s.ahorro).toBe(500)
    expect(s.tasa).toBe(0.25)
    expect(s.categorias.map((c) => c.nombre)).toEqual(['Ocio', 'Casa'])
    expect(s.relevancia).toEqual({ NE: 700, LI: 500, SUP: 0, TON: 0 })
    expect(s.estado).toBe('ABIERTO')
    expect(readSummary(null).tasa).toBeNull()
  })

  it('readSummary: sin ingresos la tasa es null aunque PersAcc envíe 0', () => {
    expect(readSummary({ ingresos: 0, gastos: 350, ahorro: -350, tasa_ahorro: 0 }).tasa).toBeNull()
    // Con ingresos manda la tasa que envía PersAcc.
    expect(readSummary({ ingresos: 2000, gastos: 1500, ahorro: 500, tasa_ahorro: 0.3 }).tasa).toBe(0.3)
  })

  it('relevanceShares', () => {
    expect(relevanceShares({ NE: 1, LI: 1, SUP: 2, TON: 0 })).toEqual({ NE: 0.25, LI: 0.25, SUP: 0.5, TON: 0 })
    expect(relevanceShares({ NE: 0, LI: 0, SUP: 0, TON: 0 }).NE).toBe(0)
  })

  it('pickSnapshot: el más reciente desde el mes natural (mes fiscal adelantado), nunca uno viejo', () => {
    const s = [{ month: '2026-10' }, { month: '2026-12' }]
    expect(pickSnapshot(s, '2026-11')).toEqual({ month: '2026-12' })
    // Noviembre cerrado al cobrar la nómina y diciembre ya abierto: manda diciembre.
    expect(pickSnapshot([{ month: '2026-11' }, ...s], '2026-11')).toEqual({ month: '2026-12' })
    expect(pickSnapshot([{ month: '2026-11' }, { month: '2026-10' }], '2026-11')).toEqual({ month: '2026-11' })
    expect(pickSnapshot([{ month: '2026-10' }], '2026-11')).toBeNull()
  })

  it('fiscalMonth: mes_activo de PersAcc, o el siguiente a uno cerrado; nunca por detrás del natural', () => {
    const snap = (month: string, data: Record<string, unknown>) => ({ month, data })
    expect(fiscalMonth([], '2026-11')).toBe('2026-11')
    expect(fiscalMonth([snap('2026-11', { estado: 'ABIERTO' })], '2026-11')).toBe('2026-11')
    // PersAcc antiguo: solo sube noviembre CERRADO → ya vamos por diciembre.
    expect(fiscalMonth([snap('2026-11', { estado: 'CERRADO' })], '2026-11')).toBe('2026-12')
    expect(fiscalMonth([snap('2026-12', { estado: 'CERRADO' })], '2026-12')).toBe('2027-01')
    expect(fiscalMonth([snap('2026-12', { estado: 'ABIERTO', mes_activo: '2026-12' })], '2026-11')).toBe('2026-12')
    // Aún sin cerrar noviembre el 2 de diciembre: lo de hoy es de diciembre igualmente.
    expect(fiscalMonth([snap('2026-12', { estado: 'ABIERTO', mes_activo: '2026-11' })], '2026-12')).toBe('2026-12')
  })

  it('defaultEntryDate y movesToFiscal', () => {
    expect(defaultEntryDate('2026-12', '2026-11-27')).toBe('2026-12-01')
    expect(defaultEntryDate('2026-11', '2026-11-27')).toBe('2026-11-27')
    expect(movesToFiscal('2026-11-27', '2026-12')).toBe(true)
    expect(movesToFiscal('2026-12-01', '2026-12')).toBe(false)
  })

  it('pendingTotals: en el mes fiscal suma también lo pendiente de meses ya cerrados', () => {
    const e = [
      { date: '2026-11-27', kind: 'GASTO' as const, amount: 4, status: 'pending' as const },
      { date: '2026-12-01', kind: 'GASTO' as const, amount: 6, status: 'pending' as const },
    ]
    expect(pendingTotals(e, '2026-12', '2026-12')).toEqual({ count: 2, gastos: 10, ingresos: 0 })
    expect(pendingTotals(e, '2026-12')).toEqual({ count: 1, gastos: 6, ingresos: 0 })
  })

  it('pendingTotals solo cuenta pendientes del mes', () => {
    const e = [
      { date: '2026-11-02', kind: 'GASTO' as const, amount: 10.1, status: 'pending' as const },
      { date: '2026-11-03', kind: 'GASTO' as const, amount: 0.2, status: 'pending' as const },
      { date: '2026-11-04', kind: 'INGRESO' as const, amount: 100, status: 'pending' as const },
      { date: '2026-11-04', kind: 'GASTO' as const, amount: 5, status: 'imported' as const },
      { date: '2026-10-30', kind: 'GASTO' as const, amount: 5, status: 'pending' as const },
    ]
    expect(pendingTotals(e, '2026-11')).toEqual({ count: 3, gastos: 10.3, ingresos: 100 })
  })
})

describe('formato', () => {
  it('monthLabel', () => {
    expect(monthLabel('2026-11')).toBe('noviembre 2026')
  })
  it('relativeTime', () => {
    const now = new Date('2026-11-15T12:00:00Z')
    expect(relativeTime('2026-11-15T11:59:40Z', now)).toBe('hace un momento')
    expect(relativeTime('2026-11-15T11:30:00Z', now)).toBe('hace 30 min')
    expect(relativeTime('2026-11-15T09:00:00Z', now)).toBe('hace 3 h')
    expect(relativeTime('2026-11-14T10:00:00Z', now, 'Europe/Madrid')).toBe('ayer')
    expect(relativeTime('2026-11-10T10:00:00Z', now, 'Europe/Madrid')).toBe('hace 5 días')
    expect(relativeTime('nope', now)).toBe('—')
  })
  it('relativeTime cuenta días naturales, no bloques de 24 h', () => {
    const now = new Date('2026-11-15T12:00:00Z')
    // 47 h antes, pero anteayer en Madrid: no es «ayer».
    expect(relativeTime('2026-11-13T13:00:00Z', now, 'Europe/Madrid')).toBe('hace 2 días')
    // El día natural es el de la zona: 25 h que en Madrid van del viernes 23:30 al domingo 00:30.
    expect(relativeTime('2026-11-13T22:30:00Z', new Date('2026-11-14T23:30:00Z'), 'Europe/Madrid')).toBe('hace 2 días')
    expect(relativeTime('2026-11-13T22:30:00Z', new Date('2026-11-14T23:30:00Z'), 'UTC')).toBe('ayer')
    // Menos de 24 h sigue en horas aunque cambie el día.
    expect(relativeTime('2026-11-14T20:00:00Z', now, 'Europe/Madrid')).toBe('hace 16 h')
  })
  it('relativeTime nunca dice «hace 0 días» el día de 25 h del cambio de hora', () => {
    // 24 h 15 min dentro del mismo domingo de Madrid (00:30 CEST → 23:45 CET).
    expect(relativeTime('2026-10-24T22:30:00Z', new Date('2026-10-25T22:45:00Z'), 'Europe/Madrid')).toBe('ayer')
    // Un cuarto de hora antes aún no han pasado 24 h: sigue en horas.
    expect(relativeTime('2026-10-24T22:30:00Z', new Date('2026-10-25T22:15:00Z'), 'Europe/Madrid')).toBe('hace 23 h')
  })
  it('formatEur agrupa también los importes de 4 cifras', () => {
    const n = (x: string) => x.replace(/\s/g, ' ')
    expect(n(formatEur(1200))).toBe('1.200,00 €')
    expect(n(formatEur(12000))).toBe('12.000,00 €')
    expect(n(formatEur(1234567.5))).toBe('1.234.567,50 €')
    expect(n(formatEur(999.5))).toBe('999,50 €')
    expect(n(formatEur(1200, false))).toBe('1.200 €')
    expect(n(formatEur(-1200))).toBe('-1.200,00 €')
    expect(n(formatSignedEur(-1234))).toBe('−1.234,00 €')
    expect(n(formatSignedEur(5))).toBe('5,00 €')
  })
  it('rateLabel: porcentaje es-ES con espacio y «−» tipográfico; «—» sin ingresos', () => {
    expect(rateLabel(0.25)).toBe('25 %')
    expect(rateLabel(-0.12)).toBe('−12 %')
    expect(rateLabel(0)).toBe('0 %')
    // Un negativo que redondea a cero no lleva signo.
    expect(rateLabel(-0.004)).toBe('0 %')
    expect(rateLabel(null)).toBe('—')
  })
})

describe('guessCategory', () => {
  const hints = [
    { c: 'cafe', k: 'GASTO' as const, cat: 'Cafetería', r: 'LI' as const, n: 20 },
    { c: 'compra mercadona', k: 'GASTO' as const, cat: 'Supermercado', r: 'NE' as const, n: 40 },
    { c: 'nomina', k: 'INGRESO' as const, cat: 'Salario', r: null, n: 12 },
    { c: 'cafe', k: 'GASTO' as const, cat: 'Otros', r: 'SUP' as const, n: 1 },
  ]

  it('normaliza conceptos', () => {
    expect(normConcept('Café  Starbucks 2x!')).toBe('cafe starbucks x')
  })

  it('coincidencia exacta: gana la categoría más usada', () => {
    expect(guessCategory('Café', 'GASTO', hints, [])).toEqual({ category: 'Cafetería', relevance: 'LI', source: 'persacc', match: 'exacto' })
  })

  it('coincidencia parecida por palabras', () => {
    expect(guessCategory('mercadona', 'GASTO', hints, [])?.category).toBe('Supermercado')
    expect(guessCategory('mercadona', 'GASTO', hints, [])?.match).toBe('parecido')
  })

  it('respeta el tipo: un ingreso no hereda relevancia', () => {
    expect(guessCategory('nómina noviembre', 'INGRESO', hints, [])).toMatchObject({ category: 'Salario', relevance: null })
    expect(guessCategory('nomina', 'GASTO', hints, [])).toBeNull()
  })

  it('aprende de tus apuntes con categoría', () => {
    const entries = [{ concept: 'Gasolina Repsol', kind: 'GASTO' as const, category: 'Transporte', relevance: 'NE' as const }]
    expect(guessCategory('gasolina', 'GASTO', [], entries)).toMatchObject({ category: 'Transporte', source: 'lifedeck' })
  })

  it('descarta categorías que ya no están en el catálogo', () => {
    const catalog = [{ kind: 'GASTO', name: 'Otros' }]
    expect(guessCategory('cafe', 'GASTO', hints, [], catalog)?.category).toBe('Otros')
  })

  it('sin parecido suficiente → null', () => {
    expect(guessCategory('dentista', 'GASTO', hints, [])).toBeNull()
  })
})

describe('guessCategory · acentos en las pistas', () => {
  it('normaliza el concepto de la pista igual que el escrito', () => {
    const hints = [
      { c: 'café', k: 'GASTO' as const, cat: 'Cafetería', r: 'LI' as const, n: 2 },
      { c: 'Nómina', k: 'INGRESO' as const, cat: 'Salario', r: null, n: 5 },
    ]
    expect(guessCategory('cafe', 'GASTO', hints, [])).toMatchObject({ category: 'Cafetería', match: 'exacto' })
    expect(guessCategory('Café', 'GASTO', hints, [])).toMatchObject({ category: 'Cafetería', match: 'exacto' })
    expect(guessCategory('nomina', 'INGRESO', hints, [])).toMatchObject({ category: 'Salario' })
  })
})

describe('movimientos confirmados', () => {
  it('readSummary lee movimientos válidos, recientes primero', () => {
    const s = readSummary({
      movimientos: [
        { f: '2026-11-02', t: 'GASTO', c: 'Bar', i: 4, cat: 'Ocio' },
        { f: '2026-11-05', t: 'INGRESO', c: 'Nómina', i: '1800', cat: 'Salario' },
        { f: 'mal', t: 'GASTO', c: 'x', i: 1 },
        { f: '2026-11-03', t: 'RARO', c: 'x', i: 1 },
        { f: '2026-11-03', t: 'GASTO', c: 'cero', i: 0 },
      ],
    })
    expect(s.movimientos).toEqual([
      { fecha: '2026-11-05', tipo: 'INGRESO', concepto: 'Nómina', importe: 1800, categoria: 'Salario' },
      { fecha: '2026-11-02', tipo: 'GASTO', concepto: 'Bar', importe: 4, categoria: 'Ocio' },
    ])
    expect(readSummary({}).movimientos).toEqual([])
  })
})

describe('histórico', () => {
  const row = (month: string, ingresos: unknown, gastos: unknown, estado = 'CERRADO') => ({
    month,
    ingresos,
    gastos,
    inversion: 0,
    ahorro: null,
    estado,
  })

  it('historyPoints ordena, recorta y calcula ahorro y tasa', () => {
    const pts = historyPoints([row('2026-12', 2000, 500, 'ABIERTO'), row('2026-10', '1800', 900), row('2026-11', 0, 300), row('raro', 1, 1)], 2)
    expect(pts.map((p) => p.month)).toEqual(['2026-11', '2026-12'])
    expect(pts[0]).toMatchObject({ ingresos: 0, gastos: 300, ahorro: -300, tasa: null, cerrado: true })
    expect(pts[1]).toMatchObject({ ahorro: 1500, tasa: 0.75, cerrado: false })
  })

  it('avgClosedSpend solo con meses cerrados', () => {
    const pts = historyPoints([row('2026-10', 1800, 900), row('2026-11', 1800, 1100), row('2026-12', 2000, 50, 'ABIERTO')])
    expect(avgClosedSpend(pts)).toBe(1000)
    expect(avgClosedSpend([])).toBeNull()
  })

  it('monthShort con año solo si cambia', () => {
    expect(monthShort('2026-11', '2026-12')).toBe('nov')
    expect(monthShort('2025-12', '2026-01')).toBe('dic 25')
  })
})

describe('monthPace', () => {
  const summary = (data: Record<string, unknown>) => readSummary(data)

  it('de cobro a cobro con los datos de PersAcc', () => {
    const s = summary({ gastos: 300, saldo_cuenta: 1500, inicio_nomina: '2026-11-25', proxima_nomina: '2026-12-25' })
    const p = monthPace(s, '2026-12', '2026-11-28', 20)
    expect(p).toMatchObject({
      start: '2026-11-25',
      end: '2026-12-25',
      estimated: false,
      daysElapsed: 4,
      daysTotal: 30,
      daysLeft: 27,
      overdue: false,
      spent: 320,
      perDay: 80,
      projected: null,
      range: null,
      available: 1480,
    })
    expect(p.availablePerDay).toBeCloseTo(54.81, 2)
  })

  it('sin datos de nómina: del día 1 a un mes después; sin saldo no hay disponible', () => {
    const p = monthPace(summary({ gastos: 100 }), '2026-11', '2026-11-10')
    expect(p).toMatchObject({ start: '2026-11-01', end: '2026-12-01', estimated: true, daysElapsed: 10, available: null, availablePerDay: null })
  })

  // Seis meses de 30 días: 20 € diarios y el alquiler (400 €) el día 3 → 1.000 € cada uno, con alguno más caro.
  const past = Array.from({ length: 6 }, (_, k) => ({
    days: 30,
    spend: [{ day: 3, amount: 400 }, ...Array.from({ length: 30 }, (_, i) => ({ day: i + 1, amount: 20 + (k % 3) }))],
  }))

  it('previsión: el alquiler del principio no se repite cada semana', () => {
    // Día 10 con 600 € gastados: el ritmo a secas diría 1.800 €; lo normal es acabar cerca de 1.000-1.300 €.
    const f = forecastSpend(600, 10, 30, past)!
    expect(f.value).toBeLessThan(1400)
    expect(f.lo).toBeLessThanOrEqual(f.value)
    expect(f.hi).toBeGreaterThanOrEqual(f.value)
    expect(f.lo).toBeGreaterThanOrEqual(600)
  })

  it('previsión: ni la primera semana ni con menos de tres meses; al final es casi lo gastado', () => {
    expect(forecastSpend(500, 5, 30, past)).toBeNull()
    expect(forecastSpend(500, 15, 30, past.slice(0, 2))).toBeNull()
    expect(forecastSpend(980, 30, 30, past)!.value).toBeCloseTo(980)
  })

  it('pastMonths: solo meses cerrados con cobro; acaban donde empieza el siguiente', () => {
    const g = (f: string, i: number, t = 'GASTO') => ({ f, i, t, c: 'x', cat: 'y' })
    const rows = [
      { month: '2026-11', data: { estado: 'CERRADO', inicio_nomina: '2026-10-27', movimientos: [g('2026-10-27', 10), g('2026-11-05', 5), g('2026-11-06', 900, 'INGRESO')] } },
      { month: '2026-10', data: { estado: 'CERRADO', inicio_nomina: '2026-09-28', movimientos: [g('2026-09-27', 7)] } },
      { month: '2026-09', data: { estado: 'CERRADO', movimientos: [g('2026-09-01', 7)] } },
      { month: '2026-12', data: { estado: 'ABIERTO', inicio_nomina: '2026-11-26', movimientos: [g('2026-11-27', 7)] } },
    ]
    expect(pastMonths(rows)).toEqual([
      { days: 29, spend: [{ day: 1, amount: 7 }] },
      { days: 30, spend: [{ day: 10, amount: 5 }, { day: 1, amount: 10 }] },
    ])
  })

  it('nómina vencida sin cerrar el mes', () => {
    const s = summary({ gastos: 900, inicio_nomina: '2026-11-25', proxima_nomina: '2026-12-25' })
    const p = monthPace(s, '2026-12', '2026-12-26')
    expect(p.overdue).toBe(true)
    expect(p.daysLeft).toBe(0)
    expect(p.daysElapsed).toBe(p.daysTotal)
  })
})
