import { describe, expect, it } from 'vitest'
import type { FinanceEntry, Workout } from '../../types/db'
import type { SleepLog } from '../sleep/types'
import type { NetflixView } from '../netflix/types'
import type { StatHabit } from '../progress/compute'
import type { Watch } from '../youtube/takeout'
import { EXPORT_GAP_DAYS, days, fmtHM, fmtMin, metrics, verdict, windows, type WeekData } from './compute'

const empty = (today: string): WeekData => ({ today, sleep: [], workouts: [], habits: [], logs: [], journal: [], finance: [], youtube: [], spotify: [], netflix: [] })
const night = (date: string, bedH: number, hours: number): SleepLog => {
  const bed = new Date(`${date}T00:00:00`)
  bed.setDate(bed.getDate() - 1)
  bed.setHours(bedH, 0, 0, 0)
  const wake = new Date(bed.getTime() + hours * 3_600_000)
  return { id: date, user_id: 'u', date, bed_at: bed.toISOString(), wake_at: wake.toISOString() } as SleepLog
}
const run = (date: string, min: number): Workout => ({ id: date + min, started_at: new Date(`${date}T18:00:00`).toISOString(), duration_min: min, distance_km: 5 }) as Workout
/** `n` vídeos vistos ese día (hora local). */
const videos = (date: string, n: number, music = false): Watch[] =>
  Array.from({ length: n }, (_, i) => ({ watched_at: new Date(`${date}T20:00:00`).toISOString(), video_id: `${date}-${i}`, title: null, channel: null, music }))
const view = (date: string, min: number): NetflixView => ({ started_at: new Date(`${date}T21:00:00`).toISOString(), timed: true, duration_s: min * 60, title: `T ${date}`, show: null, profile: null, device: null })
const habit = (id: string): StatHabit => ({ id, days_of_week: [0, 1, 2, 3, 4, 5, 6], target_qty: 1, created_at: '2026-01-01T00:00:00Z' })

describe('tu semana', () => {
  it('ventanas de 7 días hacia atrás', () => {
    const w = windows('2026-11-16')
    expect(w.cur).toEqual({ from: '2026-11-10', to: '2026-11-16' })
    expect(w.base[0]).toEqual({ from: '2026-11-03', to: '2026-11-09' })
    expect(w.base).toHaveLength(4)
  })

  it('solo métricas con datos y veredicto según dirección', () => {
    const d = empty('2026-11-16')
    // 4 semanas previas: 1 entreno/semana; esta semana: 3.
    d.workouts = ['2026-10-20', '2026-10-27', '2026-11-03', '2026-11-12', '2026-11-13', '2026-11-14'].map((x) => run(x, 40))
    // Sueño: antes 8 h, ahora 6 h.
    d.sleep = ['2026-10-21', '2026-10-22', '2026-10-28', '2026-10-29', '2026-11-04', '2026-11-05'].map((x) => night(x, 23, 8))
      .concat(['2026-11-12', '2026-11-13'].map((x) => night(x, 23, 6)))
    const m = metrics(d, '2026-11-16')
    expect(m.map((x) => x.key)).toEqual(['sleep', 'bed', 'workouts', 'trainMin', 'km'])
    const w = m.find((x) => x.key === 'workouts')!
    expect(w.value).toBe(3)
    expect(w.base).toBe(0.75)
    expect(verdict(w)).toBe('better')
    expect(verdict(m.find((x) => x.key === 'sleep')!)).toBe('worse')
    expect(verdict(m.find((x) => x.key === 'bed')!)).toBe('same')
  })

  it('filas diarias', () => {
    const d = empty('2026-11-16')
    d.workouts = [run('2026-11-14', 30)]
    const r = days(d, '2026-11-16')
    expect(r).toHaveLength(7)
    expect(r[0].date).toBe('2026-11-10')
    expect(r.find((x) => x.date === '2026-11-14')!.trainMin).toBe(30)
  })

  // Hoy = 26/11. Ventanas: 20–26/11 (actual), 13–19/11, 6–12/11, 30/10–5/11 y 23–29/10.
  it('YouTube: tras el último Takeout falta el dato, no son 0 vídeos', () => {
    const d = empty('2026-11-26')
    // Último volcado hace 10 días: 40 vídeos en la semana del 6–12/11 y 3 más hasta el 16/11.
    d.youtube = [...videos('2026-11-08', 40), ...videos('2026-11-16', 3)]
    const yt = metrics(d, '2026-11-26').find((x) => x.key === 'youtube')!
    expect(yt.value).toBeNull()
    expect(yt.delta).toBeNull()
    expect(verdict(yt)).toBe('same') // antes: 0 vídeos, −100 %, «mejor que tu media»
    // Las 4 semanas de la media sí están cubiertas (acaban antes del 23/11): 3, 40, 0 y 0. Las dos
    // primeras no tienen filas, pero YouTube llega recortado a 5 semanas y eso es un 0 real.
    expect(yt.base).toBe(10.75)
    expect(days(d, '2026-11-26').every((r) => r.screens === 0)).toBe(true)
  })

  it('YouTube: la exportación cubre hasta 7 días después de su último dato', () => {
    expect(EXPORT_GAP_DAYS).toBe(7) // igual que GAP_DAYS en web/api/_lib/insights/summary.ts
    const d = empty('2026-11-26')
    const prev = ['2026-10-25', '2026-11-01', '2026-11-08', '2026-11-15'].flatMap((x) => videos(x, 20))
    // Takeout de hoy con el último vídeo hace 4 días: la semana cuenta y sus días vacíos son ceros.
    d.youtube = [...prev, ...videos('2026-11-22', 5), ...videos('2026-11-22', 2, true)]
    const yt = metrics(d, '2026-11-26').find((x) => x.key === 'youtube')!
    expect(yt.value).toBe(5) // la música no cuenta como vídeo
    expect(yt.base).toBe(20)
    expect(yt.delta).toBe(-0.75)
    expect(verdict(yt)).toBe('better')
    expect(days(d, '2026-11-26').map((r) => r.screens)).toEqual([0, 0, 5, 0, 0, 0, 0])
    // Justo en el límite: último dato hace 6 días cuenta (0 vídeos reales), hace 7 ya es un hueco.
    d.youtube = [...prev, ...videos('2026-11-19', 4), ...videos('2026-11-20', 1)]
    expect(metrics(d, '2026-11-26').find((x) => x.key === 'youtube')!.value).toBe(1)
    d.youtube = [...prev, ...videos('2026-11-19', 4)]
    expect(metrics(d, '2026-11-26').find((x) => x.key === 'youtube')!.value).toBeNull()
    // Y la música del mismo Takeout también dice hasta dónde llega lo importado.
    d.youtube = [...d.youtube, ...videos('2026-11-20', 1, true)]
    expect(metrics(d, '2026-11-26').find((x) => x.key === 'youtube')!.value).toBe(0)
  })

  it('YouTube: una semana vacía al principio del rango cargado es un 0 real', () => {
    const d = empty('2026-11-26')
    // Historial completo, pero la página solo carga 5 semanas: nada del 23 al 29/10 y 30 por semana después.
    d.youtube = ['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22'].flatMap((x) => videos(x, 30))
    const yt = metrics(d, '2026-11-26').find((x) => x.key === 'youtube')!
    expect(yt.value).toBe(30)
    expect(yt.base).toBe(22.5) // antes 30: descartaba la semana vacía como «anterior a la importación»
    expect(yt.delta).toBeCloseTo(1 / 3)
    expect(verdict(yt)).toBe('worse')
  })

  it('Netflix: sin exportación de esa semana sale sin dato', () => {
    const d = empty('2026-11-26')
    d.netflix = [view('2026-11-08', 120), view('2026-11-16', 60)]
    const nf = metrics(d, '2026-11-26').find((x) => x.key === 'netflix')!
    expect(nf.value).toBeNull() // último visionado hace 10 días
    expect(nf.delta).toBeNull()
    expect(verdict(nf)).toBe('same')
    // Filas recortadas por fecha (insights): las semanas sin filas del principio cuentan como 0.
    expect(nf.base).toBe(45)
    // Historial entero (la página): antes del primer visionado no había nada importado.
    expect(metrics({ ...d, netflixWhole: true }, '2026-11-26').find((x) => x.key === 'netflix')!.base).toBe(90)
    // La semana que sí cubre la exportación se sigue midiendo.
    expect(metrics(d, '2026-11-16').find((x) => x.key === 'netflix')!.value).toBe(60)
  })

  it('Netflix: un CSV reciente cubre la semana aunque no hubiera visionado ayer', () => {
    const d = empty('2026-11-26')
    // CSV exportado hoy; lo último visto, el 22/11.
    d.netflix = [view('2026-11-22', 120)]
    const nf = metrics(d, '2026-11-26').find((x) => x.key === 'netflix')!
    expect(nf.value).toBe(120) // antes «—»: exigía un visionado ayer u hoy
    expect(nf.fmt(nf.value!)).toBe('2 h')
    // Recortado por fecha: 4 semanas sin ver nada son base 0 y la subida se marca.
    expect(nf.base).toBe(0)
    expect(nf.delta).toBe(1)
    expect(verdict(nf)).toBe('worse')
    // Con el historial entero, esas semanas son anteriores a lo importado: no hay media.
    const whole = metrics({ ...d, netflixWhole: true }, '2026-11-26').find((x) => x.key === 'netflix')!
    expect(whole.value).toBe(120)
    expect(whole.base).toBeNull()
    expect(whole.delta).toBeNull()
  })

  it('hábitos de hoy: sin porcentaje mientras quede alguno pendiente', () => {
    const d = empty('2026-11-26')
    d.habits = ['a', 'b', 'c', 'd', 'e'].map(habit)
    d.logs = [
      { habit_id: 'a', date: '2026-11-26', value: 1 },
      { habit_id: 'a', date: '2026-11-25', value: 1 },
    ]
    const r = days(d, '2026-11-26')
    expect(r[6].habitsRate).toBeNull() // 1 de 5 hechos: antes salía 100 %
    expect(r[5].habitsRate).toBeCloseTo(0.2)
    // Con todo hecho, hoy sí es un 100 % de verdad.
    d.logs = [...d.logs, ...['b', 'c', 'd', 'e'].map((habit_id) => ({ habit_id, date: '2026-11-26', value: 1 }))]
    expect(days(d, '2026-11-26')[6].habitsRate).toBe(1)
  })

  it('los números de 4 cifras llevan punto de millar', () => {
    const d = empty('2026-11-26')
    d.finance = [{ kind: 'GASTO', status: 'confirmed', date: '2026-11-24', amount: 1234.4 }] as unknown as FinanceEntry[]
    d.youtube = videos('2026-11-25', 1500)
    const m = metrics(d, '2026-11-26')
    const spend = m.find((x) => x.key === 'spend')!
    expect(spend.fmt(spend.value!)).toBe('1.234 €')
    const yt = m.find((x) => x.key === 'youtube')!
    expect(yt.fmt(yt.value!)).toBe('1.500')
    // Los de 3 cifras y los decimales siguen igual.
    expect(spend.fmt(980)).toBe('980 €')
    expect(m.find((x) => x.key === 'spend')!.fmtDelta(-0.25)).toBe('−25 %')
  })

  it('formatos de duración redondean sin minutos 60', () => {
    expect(fmtHM(479.6)).toBe('8:00')
    expect(fmtHM(425)).toBe('7:05')
    expect(fmtMin(59.6)).toBe('1 h')
    expect(fmtMin(45)).toBe('45 min')
    expect(fmtMin(125)).toBe('2 h 05')
  })
})
