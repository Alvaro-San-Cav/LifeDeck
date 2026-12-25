import { describe, expect, it } from 'vitest'
import type { Workout } from '../../types/db'
import { addSet, draftToInput, newDraft, parseNum } from './form'
import {
  boxingDuration,
  formatMin,
  exerciseSuggestions,
  formatDuration,
  formatInt,
  formatNum,
  formatSigned,
  formatPace,
  groupByWeek,
  keyDaysLeft,
  keyReminder,
  paceSecPerKm,
  shouldAutoSync,
  strengthVolume,
  weekLabel,
  weekStartOf,
  weekStats,
  dailyMinutes,
  weekStatsUpTo,
  weeklySeries,
  weeklyStreak,
  workoutMetrics,
} from './logic'

const TZ = 'UTC'
const TODAY = '2026-11-15' // domingo; semana del lunes 2026-11-09

function w(over: Partial<Workout>): Workout {
  return {
    id: Math.random().toString(36).slice(2),
    user_id: 'u1',
    kind: 'strength',
    source: 'manual',
    external_id: null,
    title: null,
    started_at: '2026-11-10T18:00:00Z',
    duration_min: 60,
    distance_km: null,
    avg_hr: null,
    max_hr: null,
    calories: null,
    rpe: null,
    note: null,
    data: {},
    created_at: '2026-11-10T19:00:00Z',
    ...over,
  }
}

const squat = { exercises: [{ name: 'Sentadilla', sets: [{ reps: 5, kg: 100 }, { reps: 5, kg: 100 }] }, { name: 'Dominadas', sets: [{ reps: 8, kg: null }] }] }

describe('formato', () => {
  it('ritmo', () => {
    expect(paceSecPerKm(6, 30)).toBe(300)
    expect(paceSecPerKm(0, 30)).toBeNull()
    expect(formatPace(312)).toBe('5:12')
    expect(formatPace(299.6)).toBe('5:00')
    expect(formatPace(null)).toBe('–:––')
  })
  it('duración y números', () => {
    expect(formatDuration(45)).toBe('45 min')
    expect(formatDuration(75)).toBe('1 h 15 min')
    expect(formatDuration(120)).toBe('2 h')
    expect(formatInt(1000)).toBe('1.000')
    expect(formatInt(12500)).toBe('12.500')
  })
  it('formatNum: decimales fijos, punto de millar desde 4 cifras y «−» en negativos', () => {
    expect(formatNum(1234)).toBe('1.234')
    expect(formatNum(1234.56, 1)).toBe('1.234,6')
    expect(formatNum(999)).toBe('999')
    expect(formatNum(8, 1)).toBe('8,0')
    // «−» (U+2212), no el guion ASCII; y un −0,4 que redondea a cero no es «−0».
    expect(formatNum(-3)).toBe('−3')
    expect(formatNum(-1500.5, 1)).toBe('−1.500,5')
    expect(formatNum(-0.4)).toBe('0')
    expect(formatNum(-0)).toBe('0')
  })
  it('formatSigned: diferencias con «+» o «−», y sin signo si redondean a cero', () => {
    expect(formatSigned(1250)).toBe('+1.250')
    expect(formatSigned(-1250)).toBe('−1.250')
    expect(formatSigned(-0.4, 1)).toBe('−0,4')
    expect(formatSigned(0.15, 2)).toBe('+0,15')
    expect(formatSigned(0)).toBe('0')
    expect(formatSigned(0.04, 1)).toBe('0,0')
    expect(formatSigned(-0.3)).toBe('0')
  })
  it('volumen Σ reps × kg (sin peso cuenta 0)', () => {
    expect(strengthVolume(squat)).toBe(1000)
    expect(strengthVolume({})).toBe(0)
  })
})

describe('semana', () => {
  const list = [
    w({ started_at: '2026-11-09T07:00:00Z', kind: 'run', distance_km: 8.2, duration_min: 42 }),
    w({ started_at: '2026-11-10T18:00:00Z', kind: 'strength', data: squat, duration_min: 55 }),
    w({ started_at: '2026-11-10T20:00:00Z', kind: 'boxing', duration_min: 30 }),
    w({ started_at: '2026-11-14T09:00:00Z', kind: 'run', distance_km: 5, duration_min: 26 }),
    w({ started_at: '2026-11-08T09:00:00Z', kind: 'run', distance_km: 20 }), // semana anterior
  ]

  it('weekStats: tipos, km, minutos, volumen y tira L..D', () => {
    const s = weekStats(list, TODAY, TZ)
    expect(s.week).toBe('2026-11-09')
    expect(s.total).toBe(4)
    expect(s.byKind).toEqual({ strength: 1, boxing: 1, run: 2, other: 0 })
    expect(s.km).toBe(13.2)
    expect(s.minutes).toBe(153)
    expect(s.volume).toBe(1000)
    expect(s.days).toEqual([['run'], ['strength', 'boxing'], [], [], [], ['run'], []])
  })

  it('weekStartOf: lunes', () => {
    expect(weekStartOf('2026-11-15')).toBe('2026-11-09')
    expect(weekStartOf('2026-11-09')).toBe('2026-11-09')
  })

  it('racha semanal: consecutivas, y sigue viva si esta semana aún no hay nada', () => {
    const weeks = ['2026-11-12', '2026-11-04', '2026-10-28', '2026-10-14'].map((d) => w({ started_at: d + 'T10:00:00Z' }))
    expect(weeklyStreak(weeks, TODAY, TZ)).toBe(3)
    expect(weeklyStreak(weeks.slice(1), TODAY, TZ)).toBe(2)
    expect(weeklyStreak(weeks.slice(1), '2026-11-23', TZ)).toBe(0)
    expect(weeklyStreak([], TODAY, TZ)).toBe(0)
  })

  it('groupByWeek: semanas y sesiones de más reciente a más antigua', () => {
    const g = groupByWeek(list, TZ)
    expect(g.map((x) => x.week)).toEqual(['2026-11-09', '2026-11-02'])
    expect(g[0].items[0].started_at).toBe('2026-11-14T09:00:00Z')
  })

  it('weeklySeries: 8 semanas con km y sesiones', () => {
    const s = weeklySeries(list, TODAY, 8, TZ)
    expect(s).toHaveLength(8)
    expect(s[7]).toMatchObject({ week: '2026-11-09', km: 13.2, sessions: 4 })
    expect(s[6]).toMatchObject({ week: '2026-11-02', km: 20, sessions: 1 })
  })

  it('weeklySeries: el desglose por deporte suma el total de sesiones', () => {
    for (const p of weeklySeries(list, TODAY, 8, TZ)) expect(Object.values(p.kinds).reduce((a, k) => a + k.sessions, 0)).toBe(p.sessions)
  })

  it('dailyMinutes: antes del primer entreno no hay dato; después, un día sin sesión es 0', () => {
    const xs = [w({ started_at: '2026-11-12T18:00:00Z', duration_min: 40 }), w({ started_at: '2026-11-12T08:00:00Z', duration_min: 20 })]
    const d = dailyMinutes(xs, TODAY, 5, TZ)
    expect(d.map((x) => [x.date, x.value])).toEqual([
      ['2026-11-11', null],
      ['2026-11-12', 60],
      ['2026-11-13', 0],
      ['2026-11-14', 0],
      ['2026-11-15', 0],
    ])
    expect(d[1].items.map((x) => x.duration_min)).toEqual([20, 40])
  })

  it('weekStatsUpTo: compara la semana a medias solo hasta el mismo día', () => {
    const xs = [w({ started_at: '2026-11-03T18:00:00Z' }), w({ started_at: '2026-11-06T18:00:00Z' })]
    expect(weekStatsUpTo(xs, '2026-11-04', TZ).total).toBe(1)
    expect(weekStatsUpTo(xs, '2026-11-08', TZ).total).toBe(2)
  })

  it('weekLabel', () => {
    expect(weekLabel('2026-11-09', TODAY)).toBe('Esta semana')
    expect(weekLabel('2026-11-02', TODAY)).toBe('Semana pasada')
    expect(weekLabel('2026-10-26', TODAY)).toBe('Semana del 26 oct')
    // El historial llega a dos años atrás: sin el año, «Semana del 3 nov» sería ambiguo.
    expect(weekLabel('2025-11-03', TODAY)).toBe('Semana del 3 nov 2025')
  })
})

describe('tarjetas y formulario', () => {
  it('métricas por tipo', () => {
    expect(workoutMetrics(w({ kind: 'run', distance_km: 6, duration_min: 30, avg_hr: 150 }))).toBe('6,0 km · 5:00 /km · 150 ppm')
    expect(workoutMetrics(w({ kind: 'strength', data: squat }))).toBe('2 ejercicios · 1.000 kg')
    expect(workoutMetrics(w({ kind: 'boxing', data: { rounds: 6, round_min: 3, focus: 'tecnica' } }))).toBe('6 × 3 min · Técnica')
    // Minutos decimales con coma, no «2.5».
    expect(workoutMetrics(w({ kind: 'boxing', data: { rounds: 5, round_min: 2.5 } }))).toBe('5 × 2,5 min')
    expect(workoutMetrics(w({ kind: 'boxing', data: { rounds: 5 } }))).toBe('5 × ? min')
    expect(formatMin(boxingDuration(5, 3, 0.5))).toBe('17,5')
    expect(formatMin(24)).toBe('24')
    expect(workoutMetrics(w({ kind: 'other', duration_min: 45 }))).toBe('45 min')
  })

  it('boxeo: duración = asaltos × (asalto + descanso)', () => {
    expect(boxingDuration(6, 3, 1)).toBe(24)
    expect(boxingDuration(0, 3, 1)).toBe(0)
  })

  it('sugerencias de ejercicios por frecuencia', () => {
    const list = [w({ data: squat }), w({ data: { exercises: [{ name: 'sentadilla', sets: [] }, { name: 'Press banca', sets: [] }] } })]
    expect(exerciseSuggestions(list)).toEqual(['Sentadilla', 'Dominadas', 'Press banca'])
  })

  it('"+ serie" duplica la última', () => {
    expect(addSet({ name: 'X', sets: [{ reps: '5', kg: '80' }] }).sets).toEqual([
      { reps: '5', kg: '80' },
      { reps: '5', kg: '80' },
    ])
  })

  it('draftToInput: fuerza, boxeo automático, carrera con ritmo y errores', () => {
    expect(parseNum('6,5')).toBe(6.5)
    const now = new Date('2026-11-15T10:00:00Z')
    const s = { ...newDraft('strength', now), exercises: [{ name: ' Sentadilla ', sets: [{ reps: '5', kg: '100' }, { reps: '', kg: '' }] }] }
    const r = draftToInput(s)
    expect(r.ok && r.value.data).toEqual({ exercises: [{ name: 'Sentadilla', sets: [{ reps: 5, kg: 100 }] }] })
    // sin ejercicios también vale: solo grupos (o nada)
    const g = draftToInput({ ...newDraft('strength', now), groups: ['chest', 'triceps', 'chest'] })
    expect(g.ok && g.value).toMatchObject({ data: {}, muscle_groups: ['chest', 'triceps'] })

    const b = draftToInput({ ...newDraft('boxing', now), focus: 'sacos' })
    expect(b.ok && b.value).toMatchObject({ duration_min: 24, data: { rounds: 6, round_min: 3, rest_min: 1, focus: 'sacos' } })

    const run = draftToInput({ ...newDraft('run', now), distance: '10', duration: '50', avgHr: '155' })
    expect(run.ok && run.value).toMatchObject({ distance_km: 10, duration_min: 50, avg_hr: 155, data: { pace_s_km: 300 } })
    expect(draftToInput({ ...newDraft('run', now), duration: '50' })).toEqual({ ok: false, error: 'Indica la distancia.' })
  })

  it('draftToInput: fuerza no pierde series a medias sin avisar', () => {
    const now = new Date('2026-11-15T10:00:00Z')
    const base = newDraft('strength', now)
    const kgSinReps = { ...base, exercises: [{ name: 'Press', sets: [{ reps: '8', kg: '60' }, { reps: '', kg: '60' }] }] }
    expect(draftToInput(kgSinReps)).toEqual({ ok: false, error: 'Faltan repeticiones en alguna serie.' })
    const sinNombre = { ...base, exercises: [{ name: '  ', sets: [{ reps: '8', kg: '60' }] }] }
    expect(draftToInput(sinNombre)).toEqual({ ok: false, error: 'Ponle nombre al ejercicio.' })
    const repsMal = { ...base, exercises: [{ name: 'Press', sets: [{ reps: 'x', kg: '' }] }] }
    expect(draftToInput(repsMal)).toEqual({ ok: false, error: 'Repeticiones no válidas en alguna serie.' })
    // Filas vacías del todo (y ejercicios vacíos) se descartan sin error.
    const vacios = { ...base, exercises: [{ name: '', sets: [{ reps: '', kg: '' }] }, { name: 'Remo', sets: [{ reps: '10', kg: '' }, { reps: '', kg: '' }] }] }
    const r = draftToInput(vacios)
    expect(r.ok && r.value.data).toEqual({ exercises: [{ name: 'Remo', sets: [{ reps: 10, kg: null }] }] })
  })

  it('auto-sync si nunca o hace más de 15 min', () => {
    const now = Date.parse('2026-11-15T12:00:00Z')
    expect(shouldAutoSync(null, now)).toBe(true)
    expect(shouldAutoSync('2026-11-15T11:50:00Z', now)).toBe(false)
    expect(shouldAutoSync('2026-11-15T11:40:00Z', now)).toBe(true)
  })
})

describe('aviso de clave de Garmin', () => {
  const now = Date.parse('2026-11-15T12:00:00Z')
  const st = (key_expires_at: string | null, extra: object = {}) => ({ connected: true, key_expires_at, ...extra })

  it('keyDaysLeft redondea hacia arriba', () => {
    expect(keyDaysLeft('2026-11-29T12:00:00Z', now)).toBe(14)
    expect(keyDaysLeft('2026-11-15T13:00:00Z', now)).toBe(1)
    expect(keyDaysLeft('2026-11-15T11:00:00Z', now)).toBe(0)
    expect(keyDaysLeft(null, now)).toBeNull()
  })

  it('solo avisa a 14 días o menos, caducada o rechazada', () => {
    expect(keyReminder(st('2026-12-15T12:00:00Z'), now)).toBeNull()
    expect(keyReminder(st('2026-11-29T12:00:00Z'), now)).toEqual({ kind: 'soon', days: 14 })
    expect(keyReminder(st('2026-11-30T12:00:00Z'), now)).toBeNull()
    expect(keyReminder(st('2026-11-15T11:00:00Z'), now)).toEqual({ kind: 'expired' })
    expect(keyReminder(st('2027-01-01T00:00:00Z', { key_expired: true }), now)).toEqual({ kind: 'expired' })
    expect(keyReminder({ connected: false, key_expires_at: '2026-11-16T00:00:00Z' }, now)).toBeNull()
    expect(keyReminder(st(null), now)).toBeNull()
    expect(keyReminder(undefined, now)).toBeNull()
  })
})
