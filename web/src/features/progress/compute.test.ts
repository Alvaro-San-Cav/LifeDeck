import { addDays } from '../../lib/dates'
import {
  bestStreak,
  bestWeekday,
  buildLogIndex,
  completionBetween,
  currentStreak,
  dailyTotals,
  dateRange,
  dayState,
  formatDelta,
  formatPct,
  goalsSummary,
  habitStats,
  moodInsight,
  moodSegments,
  moodSeries,
  averageMood,
  totals,
  weekComparison,
  weekStart,
  weekdayRates,
  weeklyTrend,
  type StatHabit,
  type StatLog,
} from './compute'

// 2026-11-15 es domingo; su lunes es 2026-11-09.
const TODAY = '2026-11-15'
const ALL = [0, 1, 2, 3, 4, 5, 6]
const FROM = '2026-01-01'

function habit(over: Partial<StatHabit> = {}): StatHabit {
  return { id: 'h', days_of_week: ALL, target_qty: 1, created_at: '2026-01-01T00:00:00Z', ...over }
}
function log(date: string, value = 1, habit_id = 'h', skipped = false): StatLog {
  return { habit_id, date, value, skipped }
}
function doneDays(from: string, to: string, habit_id = 'h'): StatLog[] {
  return dateRange(from, to).map((d) => log(d, 1, habit_id))
}

describe('fechas', () => {
  it('weekStart devuelve el lunes (semana lunes-domingo)', () => {
    expect(weekStart('2026-11-15')).toBe('2026-11-09') // domingo
    expect(weekStart('2026-11-09')).toBe('2026-11-09') // lunes
    expect(weekStart('2026-11-10')).toBe('2026-11-09')
    expect(weekStart('2026-01-01')).toBe('2025-12-29') // cruza de año
  })

  it('dateRange incluye extremos y es vacío si from > to', () => {
    expect(dateRange('2026-02-27', '2026-03-01')).toEqual(['2026-02-27', '2026-02-28', '2026-03-01'])
    expect(dateRange('2026-03-02', '2026-03-01')).toEqual([])
  })
})

describe('dayState', () => {
  const idx = buildLogIndex([log('2026-11-10'), log('2026-11-11', 1, 'h', true), log('2026-11-12', 0.5)])
  it('clasifica hecho, fallado, saltado, pendiente, futuro y no programado', () => {
    expect(dayState(habit(), idx, '2026-11-10', TODAY)).toBe('done')
    expect(dayState(habit(), idx, '2026-11-11', TODAY)).toBe('off') // skipped, aunque tenga valor
    expect(dayState(habit(), idx, '2026-11-12', TODAY)).toBe('missed') // por debajo del objetivo
    expect(dayState(habit(), idx, TODAY, TODAY)).toBe('pending')
    expect(dayState(habit(), idx, '2026-11-16', TODAY)).toBe('off')
    expect(dayState(habit({ days_of_week: [0] }), idx, '2026-11-10', TODAY)).toBe('off') // martes no toca
  })
  it('antes de la creación no cuenta', () => {
    expect(dayState(habit({ created_at: '2026-11-12T10:00:00Z' }), idx, '2026-11-11', TODAY)).toBe('off')
    expect(dayState(habit({ created_at: '2026-11-12T10:00:00Z' }), idx, '2026-11-12', TODAY)).toBe('missed')
  })
})

describe('completionBetween', () => {
  it('sin hábitos o sin datos no hay tasa', () => {
    expect(completionBetween([], buildLogIndex([]), '2026-11-01', TODAY, TODAY)).toEqual({ done: 0, scheduled: 0, rate: null })
  })
  it('los días saltados no cuentan como programados', () => {
    const idx = buildLogIndex([log('2026-11-09'), log('2026-11-10', 0, 'h', true)])
    expect(completionBetween([habit()], idx, '2026-11-09', '2026-11-11', TODAY)).toEqual({ done: 1, scheduled: 2, rate: 0.5 })
  })
  it('hoy pendiente no cuenta; hoy hecho sí', () => {
    const h = habit()
    expect(completionBetween([h], buildLogIndex([]), TODAY, TODAY, TODAY).scheduled).toBe(0)
    expect(completionBetween([h], buildLogIndex([log(TODAY)]), TODAY, TODAY, TODAY)).toEqual({ done: 1, scheduled: 1, rate: 1 })
  })
  it('no cuenta días futuros', () => {
    const r = completionBetween([habit()], buildLogIndex([]), '2026-11-14', '2026-11-20', TODAY)
    expect(r.scheduled).toBe(1)
  })
})

describe('weekComparison', () => {
  it('compara lunes..hoy con la semana anterior completa', () => {
    const logs = [...doneDays('2026-11-02', '2026-11-05'), ...doneDays('2026-11-09', '2026-11-15')]
    const w = weekComparison([habit()], buildLogIndex(logs), TODAY)
    expect(w.lastWeek).toEqual({ done: 4, scheduled: 7, rate: 4 / 7 })
    expect(w.thisWeek).toEqual({ done: 7, scheduled: 7, rate: 1 })
    expect(w.delta).toBeCloseTo(3 / 7)
  })
  it('el lunes la semana actual sólo incluye hoy (pendiente => sin datos)', () => {
    const w = weekComparison([habit()], buildLogIndex(doneDays('2026-11-02', '2026-11-08')), '2026-11-09')
    expect(w.thisWeek.rate).toBeNull()
    expect(w.lastWeek.rate).toBe(1)
    expect(w.delta).toBeNull()
  })
  it('un hábito creado esta semana no penaliza la anterior', () => {
    const h = habit({ created_at: '2026-11-12T08:00:00Z' })
    const w = weekComparison([h], buildLogIndex(doneDays('2026-11-12', '2026-11-15')), TODAY)
    expect(w.lastWeek.rate).toBeNull()
    expect(w.thisWeek).toEqual({ done: 4, scheduled: 4, rate: 1 })
  })
})

describe('weeklyTrend', () => {
  it('devuelve 12 semanas empezando en lunes, la última es la actual', () => {
    const t = weeklyTrend([habit()], buildLogIndex([]), TODAY, 12)
    expect(t).toHaveLength(12)
    expect(t[11].start).toBe('2026-11-09')
    expect(t[0].start).toBe(addDays('2026-11-09', -77))
    expect(t.every((w) => w.rate === 0 || w.rate === null)).toBe(true)
  })
  it('semanas anteriores a la creación quedan sin datos', () => {
    const h = habit({ created_at: '2026-11-01T12:00:00Z' })
    const t = weeklyTrend([h], buildLogIndex(doneDays('2026-11-01', TODAY)), TODAY, 4)
    expect(t[0].rate).toBeNull() // 19-25 oct
    expect(t[1]).toMatchObject({ start: '2026-10-26', done: 1, scheduled: 1 }) // sólo el domingo 1
    expect(t[3].rate).toBe(1)
  })
})

describe('rachas', () => {
  it('racha actual: hoy pendiente no rompe, saltados no rompen ni suman', () => {
    const logs = [log('2026-11-11'), log('2026-11-12', 0, 'h', true), log('2026-11-13'), log('2026-11-14')]
    const idx = buildLogIndex(logs)
    expect(currentStreak(habit(), idx, TODAY, FROM)).toBe(3)
    expect(currentStreak(habit(), buildLogIndex([...logs, log(TODAY)]), TODAY, FROM)).toBe(4)
  })
  it('días no programados se saltan', () => {
    const h = habit({ days_of_week: [0, 2, 4] }) // L X V
    const idx = buildLogIndex([log('2026-11-09'), log('2026-11-11'), log('2026-11-13')])
    expect(currentStreak(h, idx, TODAY, FROM)).toBe(3)
  })
  it('racha y mejor racha no pasan de la creación', () => {
    const h = habit({ created_at: '2026-11-13T12:00:00Z' })
    const idx = buildLogIndex(doneDays('2026-11-01', '2026-11-14'))
    expect(currentStreak(h, idx, TODAY, FROM)).toBe(2)
    expect(bestStreak(h, idx, TODAY, FROM)).toBe(2)
  })
  it('mejor racha', () => {
    const idx = buildLogIndex([...doneDays('2026-11-01', '2026-11-05'), ...doneDays('2026-11-10', '2026-11-12')])
    expect(bestStreak(habit(), idx, TODAY, FROM)).toBe(5)
    expect(bestStreak(habit(), buildLogIndex([]), TODAY, FROM)).toBe(0)
  })
})

describe('habitStats', () => {
  it('ordena por % (sin datos al final) con rachas', () => {
    const a = habit({ id: 'a' })
    const b = habit({ id: 'b' })
    const c = habit({ id: 'c', created_at: '2026-11-15T09:00:00Z' }) // creado hoy, pendiente
    const logs = [...doneDays('2026-11-09', '2026-11-14', 'b'), log('2026-11-14', 1, 'a')]
    const s = habitStats([a, b, c], buildLogIndex(logs), TODAY, 7, FROM)
    expect(s.map((x) => x.habit.id)).toEqual(['b', 'a', 'c'])
    expect(s[0]).toMatchObject({ done: 6, scheduled: 6, rate: 1, current: 6, best: 6 })
    expect(s[1]).toMatchObject({ done: 1, scheduled: 6, current: 1 })
    expect(s[2].rate).toBeNull()
  })
})

describe('días de la semana', () => {
  it('calcula el mejor día', () => {
    // Sólo se cumple los sábados.
    const logs = dateRange('2026-10-01', TODAY).filter((d) => new Date(d).getUTCDay() === 6).map((d) => log(d))
    const rates = weekdayRates([habit()], buildLogIndex(logs), '2026-10-01', TODAY)
    expect(rates[5].rate).toBe(1)
    expect(rates[0].rate).toBe(0)
    expect(bestWeekday(rates)).toBe(5)
  })
  it('sin datos no hay mejor día; empate gana el de más días', () => {
    expect(bestWeekday(Array.from({ length: 7 }, () => ({ done: 0, scheduled: 0, rate: null })))).toBeNull()
    const r = Array.from({ length: 7 }, () => ({ done: 0, scheduled: 0, rate: null as number | null }))
    r[1] = { done: 1, scheduled: 1, rate: 1 }
    r[3] = { done: 3, scheduled: 3, rate: 1 }
    expect(bestWeekday(r)).toBe(3)
  })
})

describe('totales', () => {
  it('completados, días activos y días perfectos', () => {
    const a = habit({ id: 'a' })
    const b = habit({ id: 'b', days_of_week: [0] }) // sólo lunes
    const logs = [
      log('2026-11-09', 1, 'a'),
      log('2026-11-09', 1, 'b'), // lunes perfecto
      log('2026-11-10', 1, 'a'), // martes perfecto (b no toca)
      log('2026-11-11', 1, 'b'), // b hecho sin tocar: completado, pero a fallado
      log('2026-11-12', 0, 'a', true), // saltado: nada programado, no es perfecto
      log('2026-11-13', 1, 'a', true), // saltado con valor: no cuenta como completado
    ]
    const days = dailyTotals([a, b], buildLogIndex(logs), '2026-11-09', TODAY)
    expect(days).toHaveLength(7)
    expect(totals(days)).toEqual({ completions: 4, activeDays: 3, perfectDays: 2 })
  })
  it('hoy con pendientes no es perfecto; vacío da ceros', () => {
    const days = dailyTotals([habit()], buildLogIndex([]), TODAY, TODAY)
    expect(days[0].pending).toBe(true)
    expect(totals(days)).toEqual({ completions: 0, activeDays: 0, perfectDays: 0 })
    expect(totals([])).toEqual({ completions: 0, activeDays: 0, perfectDays: 0 })
  })
})

describe('ánimo', () => {
  it('serie diaria con huecos y media', () => {
    const s = moodSeries([{ date: '2026-11-13', mood: 4 }, { date: '2026-11-15', mood: 2 }, { date: '2026-11-14', mood: null }], '2026-11-13', TODAY)
    expect(s).toEqual([
      { date: '2026-11-13', mood: 4 },
      { date: '2026-11-14', mood: null },
      { date: '2026-11-15', mood: 2 },
    ])
    expect(averageMood(s)).toBe(3)
    expect(averageMood([])).toBeNull()
  })

  it('tramos de la línea: un hueco largo sin registro la corta, uno corto no', () => {
    // Ánimo el 1, el 3 (día alterno) y el 20: del 3 al 20 no hay dato y no se une.
    const s = moodSeries(
      [{ date: '2026-11-01', mood: 5 }, { date: '2026-11-03', mood: 4 }, { date: '2026-11-20', mood: 1 }, { date: '2026-11-21', mood: 2 }],
      '2026-11-01',
      '2026-11-22',
    )
    expect(moodSegments(s).map((seg) => seg.map((p) => p.date))).toEqual([
      ['2026-11-01', '2026-11-03'],
      ['2026-11-20', '2026-11-21'],
    ])
    expect(moodSegments(s)[1][0]).toEqual({ i: 19, mood: 1, date: '2026-11-20' })
    // Tolerancia: 3 días de distancia aún se unen, 4 ya no; un punto suelto forma su propio tramo.
    const gap = (to: string) => moodSegments(moodSeries([{ date: '2026-11-01', mood: 3 }, { date: to, mood: 3 }], '2026-11-01', to)).length
    expect(gap('2026-11-04')).toBe(1)
    expect(gap('2026-11-05')).toBe(2)
    expect(moodSegments(moodSeries([], '2026-11-01', '2026-11-05'))).toEqual([])
  })

  it('insight: necesita >= 7 días y datos en ambos grupos', () => {
    const h = habit()
    // 10 días: hechos los pares (ánimo 5), fallados los impares (ánimo 2).
    const range = dateRange('2026-11-04', '2026-11-13')
    const logs = range.filter((_, i) => i % 2 === 0).map((d) => log(d))
    const entries = range.map((d, i) => ({ date: d, mood: i % 2 === 0 ? 5 : 2 }))
    const days = dailyTotals([h], buildLogIndex(logs), '2026-11-01', TODAY)
    expect(moodInsight(entries, days)).toEqual({ high: 5, low: 2, highDays: 5, lowDays: 5 })
    expect(moodInsight(entries.slice(0, 6), days)).toBeNull() // pocos datos
    expect(moodInsight(entries.filter((_, i) => i % 2 === 0), days)).toBeNull() // un solo grupo
  })

  it('insight ignora días sin nada programado y hoy pendiente', () => {
    const h = habit({ created_at: '2026-11-15T12:00:00Z' })
    const entries = dateRange('2026-11-01', TODAY).map((d) => ({ date: d, mood: 3 }))
    const days = dailyTotals([h], buildLogIndex([]), '2026-11-01', TODAY)
    expect(moodInsight(entries, days)).toBeNull()
  })
})

describe('goalsSummary', () => {
  const base = { start_value: 0, target_value: 10, start_date: '2026-11-01', completed_at: null }
  it('cuenta activas, en camino y retrasadas; ignora archivadas', () => {
    const s = goalsSummary(
      [
        { ...base, current_value: 9, deadline: '2026-11-30' }, // en camino
        { ...base, current_value: 0, deadline: '2026-11-30' }, // retrasada
        { ...base, current_value: 1, deadline: '2026-11-10' }, // vencida → retrasada
        { ...base, current_value: 2, deadline: null }, // sin fecha
        { ...base, current_value: 10, deadline: null }, // hecha
        { ...base, current_value: 0, deadline: '2026-11-30', archived: true },
      ],
      TODAY,
    )
    expect(s).toEqual({ active: 4, onTrack: 1, behind: 2, noDeadline: 1, done: 1 })
  })
  it('vacío', () => {
    expect(goalsSummary([], TODAY)).toEqual({ active: 0, onTrack: 0, behind: 0, noDeadline: 0, done: 0 })
  })
})

describe('formato', () => {
  it('porcentajes y deltas', () => {
    expect(formatPct(0.834)).toBe('83 %')
    expect(formatPct(null)).toBe('—')
    expect(formatDelta(0.12)).toBe('+12 pts')
    expect(formatDelta(-0.05)).toBe('−5 pts')
    expect(formatDelta(0.001)).toBe('±0 pts')
  })
})
