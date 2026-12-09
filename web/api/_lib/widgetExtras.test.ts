import { describe, expect, it } from 'vitest'
import type { Workout } from '../../src/types/db.ts'
import { buildFinance, buildPortfolio, buildSupplements, buildTraining, downsample, prevMonth } from './widgetExtras.ts'

const w = (over: Partial<Workout>): Workout => ({
  id: Math.random().toString(36),
  user_id: 'u',
  kind: 'run',
  source: 'manual',
  external_id: null,
  title: null,
  started_at: '2026-11-16T08:00:00Z',
  duration_min: 30,
  distance_km: 6,
  avg_hr: 150,
  max_hr: null,
  calories: null,
  rpe: null,
  note: null,
  data: {},
  created_at: '2026-11-16T09:00:00Z',
  ...over,
})

describe('buildTraining', () => {
  it('resume la semana, racha y recientes', () => {
    const today = '2026-11-18' // miércoles
    const list = [
      w({ started_at: '2026-11-16T08:00:00Z', distance_km: 6, duration_min: 30 }),
      w({
        kind: 'strength',
        started_at: '2026-11-17T18:00:00Z',
        distance_km: null,
        duration_min: 60,
        data: { exercises: [{ name: 'Banca', sets: [{ reps: 10, kg: 50 }] }] },
      }),
      w({ kind: 'boxing', started_at: '2026-11-10T18:00:00Z', distance_km: null, data: { rounds: 6 } }),
    ]
    const t = buildTraining(list, today, 'Europe/Madrid')
    expect(t.week.total).toBe(2)
    expect(t.week.km).toBe(6)
    expect(t.week.volume).toBe(500)
    expect(t.week.days[0]).toEqual(['run'])
    expect(t.streakWeeks).toBe(2)
    expect(t.weeks).toHaveLength(8)
    expect(t.recent[0]).toMatchObject({ kind: 'strength', volume: 500, km: null })
    expect(t.recent[1]).toMatchObject({ kind: 'run', km: 6, pace: 300 })
    expect(t.recent[2]).toMatchObject({ kind: 'boxing', rounds: 6 })
  })
})

describe('buildFinance', () => {
  it('elige el resumen del mes y suma pendientes', () => {
    const f = buildFinance(
      [{ month: '2026-11', data: { ingresos: 2000, gastos: 800, por_relevancia: { NE: 500 } }, updated_at: 'x' }],
      [
        { date: '2026-11-14', kind: 'GASTO', amount: 12.5, concept: 'café', status: 'pending', created_at: 'a' },
        { date: '2026-11-15', kind: 'INGRESO', amount: 100, concept: 'venta', status: 'imported', created_at: 'b' },
      ],
      '2026-11-15',
    )
    expect(f.summary).toMatchObject({ ingresos: 2000, gastos: 800, ahorro: 1200 })
    expect(f.summary?.tasa).toBeCloseTo(0.6)
    expect(f.pending).toEqual({ count: 1, gastos: 12.5, ingresos: 0 })
    expect(f.recent[0].concept).toBe('venta')
  })

  it('sin resumen de este mes → null', () => {
    const f = buildFinance([{ month: '2026-10', data: {}, updated_at: 'x' }], [], '2026-11-15')
    expect(f.summary).toBeNull()
  })
})

describe('buildFinance · mes anterior y patrimonio', () => {
  it('sin resumen de este mes manda el del mes anterior', () => {
    const f = buildFinance(
      [{ month: '2026-10', data: { ingresos: 1000, gastos: 400 }, updated_at: 'x' }],
      [],
      '2026-11-02',
    )
    expect(f.summary).toBeNull()
    expect(f.prevSummary).toMatchObject({ month: '2026-10', gastos: 400, ahorro: 600 })
  })

  it('con resumen de este mes no manda el anterior', () => {
    const f = buildFinance(
      [
        { month: '2026-10', data: { gastos: 400 }, updated_at: 'x' },
        { month: '2026-11', data: { gastos: 100 }, updated_at: 'y' },
      ],
      [],
      '2026-11-20',
    )
    expect(f.summary?.gastos).toBe(100)
    expect(f.prevSummary).toBeNull()
  })

  it('incluye el patrimonio de portfolio_snapshots', () => {
    const series = Array.from({ length: 40 }, (_, i) => ({
      d: new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10),
      v: 10_000 + i * 10,
      i: 9_000,
    }))
    const f = buildFinance([], [], '2026-11-15', {
      data: {
        as_of: '2026-11-09',
        net_worth: 25_000,
        portfolio_value: 10_390,
        gain: 1_390,
        return_pct: 15.4,
        classes: [
          { name: 'Fondos', value: 6000, pct: 57.7 },
          { name: 'Acciones', value: 3000, pct: 28.9 },
          { name: 'ETF', value: 1000, pct: 9.6 },
          { name: 'Cripto', value: 300, pct: 2.9 },
          { name: 'Otros', value: 90, pct: 0.9 },
        ],
        series,
      },
      updated_at: '2026-11-09T20:00:00Z',
    })
    const p = f.portfolio!
    expect(p).toMatchObject({ asOf: '2026-11-09', netWorth: 25_000, returnPct: 15.4, updatedAt: '2026-11-09T20:00:00Z' })
    expect(p.change30).toEqual({ abs: 300, pct: 2.97 })
    expect(p.change7?.abs).toBe(70)
    expect(p.spark.length).toBeLessThanOrEqual(24)
    expect(p.spark[p.spark.length - 1]).toBe(10_390)
    expect(p.classes).toHaveLength(4)
    expect(p.classes[0]).toEqual({ name: 'Fondos', pct: 57.7 })
  })

  it('patrimonio inválido o ausente → null', () => {
    expect(buildPortfolio(null)).toBeNull()
    expect(buildPortfolio({ data: { as_of: 'ayer' }, updated_at: 'x' })).toBeNull()
    expect(buildFinance([], [], '2026-11-15').portfolio).toBeNull()
  })
})

describe('helpers', () => {
  it('prevMonth cruza el año', () => {
    expect(prevMonth('2026-01')).toBe('2025-12')
    expect(prevMonth('2026-11')).toBe('2026-10')
  })
  it('downsample conserva extremos y no supera el máximo', () => {
    const v = Array.from({ length: 100 }, (_, i) => i)
    const d = downsample(v, 24)
    expect(d).toHaveLength(24)
    expect(d[0]).toBe(0)
    expect(d[23]).toBe(99)
    expect(downsample([1, 2, 3], 24)).toEqual([1, 2, 3])
  })
})

describe('buildSupplements', () => {
  it('marca lo tomado hoy en la zona del usuario y añade los de hábito automático', () => {
    const logs = [
      // 23:30 UTC del 30 = 00:30 del 1 en Madrid: cuenta como hoy.
      { kind: 'creatine', taken_at: '2026-11-30T23:30:00Z' },
      { kind: 'creatine', taken_at: '2026-11-30T09:00:00Z' },
      { kind: 'magnesium', taken_at: '2026-11-30T20:00:00Z' },
      // Suelto de hace 5 días: no es habitual, no sale.
      { kind: 'zinc', taken_at: '2026-11-26T09:00:00Z' },
    ]
    const out = buildSupplements(logs, ['vitamin_d'], '2026-12-01', 'Europe/Madrid')
    const by = Object.fromEntries(out.map((s) => [s.label, s]))
    expect(Object.values(by).find((s) => s.streak === 2)?.today).toBe(true)
    expect(out.filter((s) => !s.today)).toHaveLength(2)
  })

  it('sin tomas ni hábitos: lista vacía', () => {
    expect(buildSupplements([], [], '2026-12-01', 'UTC')).toEqual([])
  })
})
