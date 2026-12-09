import { renderHook } from '@testing-library/react'
import type { Place } from '../map/api'
import type { Pt } from '../map/logic'
import { dayEnd, dayStart } from './build'

const TODAY = '2026-11-26' // jueves
const H = 3_600_000
const MIN = 60_000
const iso = (t: number) => new Date(t).toISOString()

type Q = { data?: unknown; isPending?: boolean; isError?: boolean; isPlaceholderData?: boolean }
const ok = (data: unknown): Q => ({ data, isPending: false, isError: false, isPlaceholderData: false })

const st = vi.hoisted(() => ({
  sleep: {} as Record<string, unknown>,
  points: {} as Record<string, unknown>,
  pc: {} as Record<string, unknown>,
  places: [] as unknown[],
  schedule: undefined as unknown,
  /** Lo que devuelve la consulta del ordenador por rango y con qué se pidió la última vez (desde, hasta, activa). */
  pcRange: {} as Record<string, unknown>,
  asked: null as [string, string, boolean] | null,
}))

vi.mock('../calendar/workApi', () => ({ useWorkSchedule: () => ({ data: st.schedule }) }))
vi.mock('../map/api', () => ({ useLocationRange: () => st.points, usePlaces: () => ({ data: st.places }) }))
vi.mock('../netflix/api', () => ({ useNetflixViews: () => ({ data: [], isError: false }) }))
vi.mock('../pc/api', () => ({
  PC_DAYS: 45,
  usePcSessions: () => st.pc,
  usePcSessionsRange: (from: string, to: string, enabled: boolean) => {
    st.asked = [from, to, enabled]
    return st.pcRange
  },
}))
vi.mock('../sleep/api', () => ({ useSleepLogs: () => st.sleep }))
vi.mock('../steam/api', () => ({ useSteamGames: () => ({ data: [] }), useSteamPlaytime: () => ({ data: [], isError: false }) }))
vi.mock('../training/api', () => ({ useWorkouts: () => ({ data: [], isError: false }) }))
vi.mock('../weather/api', () => ({ useHolidaysFor: () => [] }))
vi.mock('../youtube/api', () => ({ useVideoInfo: () => ({ data: new Map() }), useYoutubeWatches: () => ({ data: [], isError: false }) }))

const { useWeekLines } = await import('./api')

function week(end: string) {
  return renderHook(() => useWeekLines(end, TODAY, dayStart(TODAY) + 10 * H))
}

beforeEach(() => {
  Object.assign(st, { sleep: ok([]), points: ok([]), pc: ok([]), places: [], schedule: undefined, pcRange: { data: undefined, isPending: true, isError: false }, asked: null })
})

describe('useWeekLines', () => {
  it('una semana de hace más de 45 días pide el ordenador de ese rango (la consulta compartida no llega tan atrás)', () => {
    const end = '2026-09-20'
    const tue = dayStart('2026-09-15')
    // La consulta compartida trae otra cosa: no es la que vale para esa semana.
    st.pc = ok([{ kind: 'active', start: tue + 14 * H, end: tue + 15 * H }])
    const { result, rerender } = week(end)
    expect(result.current.loading).toBe(true) // el rango aún no ha llegado
    expect(st.asked).toEqual([iso(dayStart('2026-09-14') - 24 * H), iso(dayEnd(end)), true])
    st.pcRange = ok([{ kind: 'active', start: tue + 10 * H, end: tue + 12 * H }])
    rerender()
    expect(result.current.loading).toBe(false)
    expect(result.current.days.find((d) => d.date === '2026-09-15')!.totals.computer).toBe(120)
    // Si el rango falla, el aviso es del ordenador aunque la consulta compartida haya ido bien.
    st.pcRange = { data: undefined, isPending: false, isError: true }
    rerender()
    expect(result.current.failed).toEqual(['ordenador'])
  })

  it('una semana reciente usa las sesiones que ya tiene la página del ordenador', () => {
    const wed = dayStart('2026-11-25')
    st.pc = ok([{ kind: 'active', start: wed + 10 * H, end: wed + 11 * H }])
    const { result } = week(TODAY)
    // El rango queda desactivado (no se pide) y, aunque siga pendiente, no retiene la línea.
    expect(st.asked?.[2]).toBe(false)
    expect(result.current.loading).toBe(false)
    expect(result.current.days.find((d) => d.date === '2026-11-25')!.totals.computer).toBe(60)
  })

  it('carga y fallos: no da el día por montado sin sueño, ordenador o ubicación, y dice qué fuente ha fallado', () => {
    st.sleep = { data: undefined, isPending: true, isError: false }
    expect(week(TODAY).result.current.loading).toBe(true)
    st.sleep = ok([])
    // Al cambiar de semana la ubicación enseña la anterior mientras llega la nueva.
    st.points = { ...ok([]), isPlaceholderData: true }
    expect(week(TODAY).result.current.loading).toBe(true)
    st.points = { data: undefined, isPending: false, isError: true, isPlaceholderData: false }
    st.pc = { data: undefined, isPending: false, isError: true }
    const { result } = week(TODAY)
    expect(result.current.loading).toBe(false)
    expect(result.current.failed).toEqual(['ubicación', 'ordenador'])
    st.points = ok([])
    st.pc = ok([])
    expect(week(TODAY).result.current.failed).toEqual([])
  })

  it('con horario de lunes a viernes, el sábado en la oficina es «fuera de casa», no trabajo', () => {
    const OFFICE: Place = { id: 'o', name: 'Oficina', kind: 'trabajo', lat: 40.45, lon: -3.7, radius_m: 80, private: false, created_at: '' }
    const at = (date: string, h: number) => dayStart(date) + h * H
    // En la oficina de 10:00 a 13:00 el viernes 20 y el sábado 21 (un punto cada 10 min).
    const stay = (date: string): Pt[] => Array.from({ length: 19 }, (_, i) => ({ t: at(date, 10) + i * 10 * MIN, lat: 40.45, lon: -3.7, acc: 10, speed: null, motion: null }))
    st.points = ok([...stay('2026-11-20'), ...stay('2026-11-21')])
    st.places = [OFFICE]
    st.schedule = { blocks: Object.fromEntries([0, 1, 2, 3, 4].map((d) => [String(d), [['09:00', '18:00']]])), use_holidays: true, local: null, days_off: [], region: null }
    const { result } = week(TODAY)
    expect(result.current.scheduled).toBe(true)
    expect(result.current.days.find((d) => d.date === '2026-11-20')!.totals).toMatchObject({ work: 180, out: 0 })
    expect(result.current.days.find((d) => d.date === '2026-11-21')!.totals).toMatchObject({ work: 0, out: 180 })
    // Sin horario configurado, estar en el sitio de trabajo sí cuenta como trabajo.
    st.schedule = undefined
    const none = week(TODAY).result.current
    expect(none.scheduled).toBe(false)
    expect(none.days.find((d) => d.date === '2026-11-21')!.totals).toMatchObject({ work: 180, out: 0 })
  })

  it('marca qué fuentes faltan cada día', () => {
    const log = (date: string) => ({ id: date, user_id: 'u', date, bed_at: iso(dayStart(date) - H), wake_at: iso(dayStart(date) + 7 * H), quality: null, note: null, updated_at: '' })
    st.sleep = ok([log('2026-11-24'), log('2026-11-25')])
    st.points = ok([{ t: dayStart('2026-11-24') + 12 * H, lat: 40.4, lon: -3.7, acc: 10, speed: null, motion: null }])
    const { days } = week(TODAY).result.current
    expect(days.find((d) => d.date === '2026-11-24')!.missing).toEqual([])
    expect(days.find((d) => d.date === '2026-11-23')!.missing).toEqual(['sleep', 'move', 'out', 'home'])
  })
})
