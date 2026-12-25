import { describe, expect, it } from 'vitest'
import type { Workout, WorkoutData } from '../../types/db'
import {
  DYNAMICS,
  currentVdot,
  dynamicChange,
  efficiencySeries,
  formatTime,
  intensityMix,
  loadBand,
  loadStatus,
  personalBests,
  predictions,
  runningDynamics,
  runWeeks,
  sessionLoad,
  timeForVdot,
  trainingPaces,
  trendPct,
  vdotFrom,
  vo2maxSeries,
} from './performance'

let n = 0
const w = (date: string, over: Partial<Workout> = {}, data: WorkoutData = {}): Workout => ({
  id: 'w' + ++n,
  user_id: 'u',
  kind: 'run',
  source: 'garmin',
  external_id: String(n),
  title: null,
  started_at: new Date(`${date}T08:00:00`).toISOString(),
  duration_min: 30,
  distance_km: 6,
  avg_hr: 150,
  max_hr: 175,
  calories: null,
  rpe: null,
  note: null,
  data,
  created_at: '',
  ...over,
})

describe('VDOT (Daniels)', () => {
  it('coincide con las tablas de Daniels', () => {
    expect(vdotFrom(5000, 20 * 60)).toBeCloseTo(49.8, 0)
    const p = predictions(50)
    const get = (k: string) => p.find((x) => x.key === k)!.seconds
    expect(Math.abs(get('5k') - (19 * 60 + 57))).toBeLessThan(15)
    expect(Math.abs(get('10k') - (41 * 60 + 21))).toBeLessThan(30)
    expect(Math.abs(get('half') - (1 * 3600 + 31 * 60 + 35))).toBeLessThan(90)
    expect(Math.abs(get('marathon') - (3 * 3600 + 10 * 60 + 49))).toBeLessThan(180)
    expect(timeForVdot(50, 5000)).toBe(get('5k'))
  })

  it('ritmos de entrenamiento para VDOT 50', () => {
    const t = trainingPaces(50)
    expect(Math.abs(t.threshold - 255)).toBeLessThan(5) // 4:15/km
    expect(Math.abs(t.interval - 235)).toBeLessThan(5) // 3:55/km
    expect(t.easy[0]).toBeGreaterThan(t.easy[1])
    expect(t.easy[1]).toBeGreaterThan(t.marathon)
    expect(t.marathon).toBeGreaterThan(t.threshold)
    expect(t.repetition).toBeLessThan(t.interval)
  })
})

describe('récords', () => {
  const list = [
    w('2026-10-01', {}, { m: { best_1k: 230, best_5k: 1260 } }),
    w('2026-11-01', {}, { m: { best_5k: 1230.4 } }),
    w('2026-11-10', { distance_km: 10.2, duration_min: 50 }, { pace_s_km: 290 }),
  ]

  it('usa el parcial de Garmin y, si no, carreras de la distancia', () => {
    const pb = personalBests(list)
    expect(pb.find((e) => e.key === '5k')).toMatchObject({ seconds: 1230, exact: true, date: '2026-11-01' })
    expect(pb.find((e) => e.key === '1k')?.seconds).toBe(230)
    expect(pb.find((e) => e.key === '10k')).toMatchObject({ seconds: 2900, exact: false })
    expect(pb.find((e) => e.key === 'half')).toBeUndefined()
  })

  it('VDOT actual con el mejor esfuerzo reciente (sin 1 km)', () => {
    const r = currentVdot(list, '2026-11-16')
    expect(r?.effort.key).toBe('5k')
    expect(r?.vdot).toBeCloseTo(vdotFrom(5000, 1230), 0)
    expect(currentVdot(list, '2027-06-01')).toBeNull()
  })
})

describe('marcas creíbles', () => {
  it('de un rodaje suave no sale una marca', () => {
    const fast = w('2026-06-01', { avg_hr: 180, max_hr: 199 })
    const easy = w('2026-11-09', { avg_hr: 143, distance_km: 7.4, duration_min: 57 })
    expect(currentVdot([fast, easy], '2026-11-14')).toMatchObject({ solid: false, longestKm: 7.4 })
    const hard = w('2026-11-15', { avg_hr: 172, distance_km: 10, duration_min: 54 })
    expect(currentVdot([fast, easy, hard], '2026-11-16')).toMatchObject({ solid: true, longestKm: 10 })
  })
  it('media y maratón, solo con fondo', () => {
    expect(predictions(38, 10).map((p) => p.key)).toEqual(['5k', '10k'])
    expect(predictions(38, 16).map((p) => p.key)).toEqual(['5k', '10k', 'half'])
    expect(predictions(38, 28)).toHaveLength(4)
  })
})

describe('VO2max y eficiencia', () => {
  it('serie de VO2max por día', () => {
    expect(vo2maxSeries([w('2026-11-02', {}, { m: { vo2max: 51 } }), w('2026-11-01', {}, { m: { vo2max: 50 } }), w('2026-11-03')])).toEqual([
      { date: '2026-11-01', value: 50 },
      { date: '2026-11-02', value: 51 },
    ])
  })

  it('eficiencia solo en rodajes suaves y tendencia', () => {
    const list = [
      w('2026-11-01', { avg_hr: 140, max_hr: 180 }, { pace_s_km: 330 }),
      w('2026-11-02', { avg_hr: 170 }, { pace_s_km: 270 }), // intenso: fuera
      w('2026-11-03', { avg_hr: 140 }, { pace_s_km: 320, zones: [0, 1800, 0, 0, 0] }),
    ]
    const s = efficiencySeries(list)
    expect(s.map((p) => p.date)).toEqual(['2026-11-01', '2026-11-03'])
    expect(s[1].value).toBeGreaterThan(s[0].value)
    const pts = Array.from({ length: 10 }, (_, i) => ({ date: `2026-11-${10 + i}`, value: i < 5 ? 1 : 1.1 }))
    expect(trendPct(pts)).toBe(10)
    expect(trendPct(pts.slice(0, 4))).toBeNull()
  })

  it('eficiencia: zonas incompletas o ritmo 0 no rompen la serie', () => {
    const list = [
      w('2026-11-01', { avg_hr: 140, max_hr: 180 }, { pace_s_km: 330, zones: [0, 1800, 60] }),
      w('2026-11-02', { avg_hr: 140 }, { pace_s_km: 0 }),
    ]
    const s = efficiencySeries(list)
    expect(s.map((p) => p.date)).toEqual(['2026-11-01'])
    expect(Number.isFinite(s[0].value)).toBe(true)
  })
})

describe('carga', () => {
  it('Garmin, luego TRIMP de Edwards por zonas', () => {
    expect(sessionLoad(w('2026-11-01', {}, { m: { load: 80 } }))).toBe(80)
    expect(sessionLoad(w('2026-11-01', {}, { zones: [600, 1200, 600, 0, 0] }))).toBe(10 + 40 + 30)
    expect(sessionLoad(w('2026-11-01'))).toBeNull()
  })

  it('al volver de un parón no compara con semanas vacías; a las 3 semanas, sí', () => {
    const s = (d: string) => w(d, {}, { m: { load: 100 } })
    const before = ['2026-06-20', '2026-06-25', '2026-06-30'].map(s)
    const back = ['2026-11-01', '2026-11-03', '2026-11-05', '2026-11-08', '2026-11-10', '2026-11-12'].map(s)
    const early = loadStatus([...before, ...back], '2026-11-12')
    expect(early).toMatchObject({ ratio: null, band: null, comeback: { gapDays: 124, since: '2026-11-01' } })
    expect(early.byKind.run).toMatchObject({ ratio: null })
    const later = loadStatus([...before, ...back, ...['2026-11-15', '2026-11-17', '2026-11-19', '2026-11-22'].map(s)], '2026-11-23')
    expect(later.comeback).toBeNull()
    expect(later.band).not.toBe('danger')
  })

  it('ratio agudo:crónico y bandas', () => {
    const list: Workout[] = []
    for (let i = 0; i < 28; i += 2) list.push(w(`2026-11-${String(16 - (i % 16)).padStart(2, '0')}`, {}, { m: { load: 50 } }))
    const s = loadStatus([...list, w('2026-10-20', {}, { m: { load: 50 } }), w('2026-10-25', {}, { m: { load: 50 } })], '2026-11-16')
    expect(s.acute).toBeGreaterThan(0)
    expect(s.ratio).not.toBeNull()
    expect(s.weeks).toHaveLength(8)
    expect(loadBand(0.7)).toBe('low')
    expect(loadBand(1.1)).toBe('ok')
    expect(loadBand(1.4)).toBe('high')
    expect(loadBand(1.6)).toBe('danger')
    expect(loadStatus([w('2026-11-15', {}, { m: { load: 50 } })], '2026-11-16').ratio).toBeNull()
  })
})

describe('intensidad, volumen y dinámica', () => {
  it('mezcla de zonas', () => {
    const r = intensityMix([w('2026-11-10', {}, { zones: [1200, 3600, 600, 600, 0] })], '2026-11-16')
    expect(r?.low).toBeCloseTo(0.8, 5)
    expect(r?.high).toBeCloseTo(0.1, 5)
    expect(intensityMix([], '2026-11-16')).toBeNull()
  })

  it('semanas de carrera', () => {
    const weeks = runWeeks([w('2026-11-16', { distance_km: 8 }), w('2026-11-17', { distance_km: 12 }), w('2026-11-03', { distance_km: 5 })], '2026-11-17', 4)
    expect(weeks).toHaveLength(4)
    expect(weeks[3]).toMatchObject({ week: '2026-11-16', km: 20, runs: 2, longest: 12 })
    expect(weeks[1].km).toBe(5)
  })

  it('dinámica: media actual frente a la anterior', () => {
    const d = runningDynamics(
      [w('2026-11-10', {}, { m: { cadence: 170, stride_cm: 110 } }), w('2026-11-12', {}, { m: { cadence: 174 } }), w('2026-10-05', {}, { m: { cadence: 160 } })],
      '2026-11-16',
    )
    const cad = d.find((x) => x.def.key === 'cadence')!
    expect(cad).toMatchObject({ value: 172, prev: 160, n: 2 })
    expect(cad.def.band(172)).toBe('ok')
    expect(d.find((x) => x.def.key === 'stride_cm')?.value).toBeCloseTo(1.1)
  })

  it('cambio de la dinámica: redondeado a lo que se muestra, sin «-0» ni veredicto si queda en cero', () => {
    const def = (key: string) => DYNAMICS.find((d) => d.key === key)!
    // Cadencia (0 decimales): 171,8 frente a 172,1 no es «−0 · peor».
    const same = dynamicChange({ def: def('cadence'), value: 171.8, prev: 172.1 })!
    expect(same).toEqual({ delta: 0, better: null })
    expect(Object.is(same.delta, -0)).toBe(false)
    expect(dynamicChange({ def: def('cadence'), value: 172.3, prev: 172.1 })).toEqual({ delta: 0, better: null })
    // Zancada (2 decimales): 0,003 m tampoco es un cambio.
    expect(dynamicChange({ def: def('stride_cm'), value: 1.103, prev: 1.1 })).toEqual({ delta: 0, better: null })
    // Cambios reales: mayor es mejor en cadencia, menor en contacto.
    expect(dynamicChange({ def: def('cadence'), value: 174, prev: 170.4 })).toEqual({ delta: 4, better: true })
    expect(dynamicChange({ def: def('gct_ms'), value: 250, prev: 245 })).toEqual({ delta: 5, better: false })
    expect(dynamicChange({ def: def('vo_cm'), value: 8, prev: 8.6 })).toEqual({ delta: -0.6, better: true })
    expect(dynamicChange({ def: def('cadence'), value: 172, prev: null })).toBeNull()
  })

  it('formatTime', () => {
    expect(formatTime(1395)).toBe('23:15')
    expect(formatTime(5025)).toBe('1:23:45')
  })
})
