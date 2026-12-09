import { describe, expect, it } from 'vitest'
import { SCREEN_GAP_DAYS, coveredRows, daily, delta, deltaLabel, fmtMin, peakIndex, screenAvg, screenMin, screenUntil, shortDay, staleNote, lateNight, hourly, totals, underStreak, weekdayAvg, type DayRow } from './logic'

const at = (day: string, hh: number) => new Date(`${day}T${String(hh).padStart(2, '0')}:00:00`).getTime()
const M = 60_000
const empty = { youtube: [], netflix: [], spotify: [] }

describe('daily', () => {
  it('suma minutos por día local y fuente; offset da el periodo anterior', () => {
    const data = { ...empty, youtube: [{ t: at('2026-11-16', 10), ms: 30 * M }], spotify: [{ t: at('2026-11-14', 9), ms: 15 * M }] }
    const rows = daily(data, '2026-11-16', 3)
    expect(rows.map((r) => r.date)).toEqual(['2026-11-14', '2026-11-15', '2026-11-16'])
    expect(rows[2].min.youtube).toBe(30)
    expect(rows[0].min.spotify).toBe(15)
    expect(daily(data, '2026-11-16', 1, 2)[0].date).toBe('2026-11-14')
    expect(totals(rows)).toEqual({ youtube: 30, netflix: 0, spotify: 15 })
  })
})

const row = (date: string, yt: number): DayRow => ({ date, min: { youtube: yt, netflix: 0, spotify: 999 } })

describe('underStreak', () => {
  it('cuenta días seguidos bajo el límite (Spotify no cuenta); hoy por encima no rompe hasta ayer', () => {
    expect(underStreak([row('a', 200), row('b', 30), row('c', 50)], 120)).toBe(2)
    expect(underStreak([row('a', 30), row('b', 30), row('c', 300)], 120)).toBe(2)
    expect(underStreak([row('a', 30), row('b', 300), row('c', 300)], 120)).toBe(0)
  })
})

describe('días sin volcado', () => {
  // Último Takeout hasta el 06/11 y hoy es 26/11: 600 min en los 10 primeros días del periodo de 30.
  const today = '2026-11-26'
  const ytDays = ['2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06']
  const yt = ytDays.map((d) => ({ t: at(d, 20), ms: 60 * M }))
  const data = { ...empty, youtube: yt, spotify: [{ t: at('2026-11-25', 9), ms: 30 * M }] }
  it('lo posterior al último día importado falta: no cuenta como 0 min de pantalla', () => {
    expect(screenUntil(data, today)).toBe('2026-11-06')
    const rows = daily(data, today, 30)
    const cov = coveredRows(rows, screenUntil(data, today))
    expect(cov.map((r) => r.date)).toEqual(ytDays)
    expect(screenAvg(cov)).toBe(60)
    // Sin el corte salían 20 min/día, 30/30 días bajo objetivo y una racha de 20 días.
    expect(cov.filter((r) => screenMin(r.min) < 120)).toHaveLength(10)
    expect(delta(screenAvg(cov), 60)).toBe(0)
  })
  it('menos de 7 días sin nada son ceros reales: el periodo llega hasta hoy (regla del servidor)', () => {
    expect(SCREEN_GAP_DAYS).toBe(7) // igual que GAP_DAYS en web/api/_lib/insights/summary.ts
    // Solo Netflix, último visionado el 21/11 y CSV subido hoy: los 5 días siguientes cuentan como 0 min.
    const nf = { ...empty, netflix: [{ t: at('2026-11-21', 22), ms: 120 * M }] }
    expect(screenUntil(nf, today)).toBe(today)
    const cov = coveredRows(daily(nf, today, 30), screenUntil(nf, today))
    expect(cov).toHaveLength(30)
    expect(screenAvg(cov)).toBe(4)
    expect(underStreak(cov, 120)).toBe(5)
    // El corte: 6 días sin nada todavía son ceros; con 7 ya faltan.
    expect(screenUntil({ ...empty, netflix: [{ t: at('2026-11-20', 22), ms: 40 * M }] }, today)).toBe(today)
    expect(screenUntil({ ...empty, netflix: [{ t: at('2026-11-19', 22), ms: 40 * M }] }, today)).toBe('2026-11-19')
  })
  it('vale el último dato de cualquiera de las dos fuentes; Spotify no cuenta como pantalla', () => {
    expect(screenUntil({ ...empty, youtube: yt, netflix: [{ t: at(today, 1), ms: 40 * M }] }, today)).toBe(today)
    expect(screenUntil({ ...empty, spotify: [{ t: at(today, 9), ms: 30 * M }] }, today)).toBeNull()
  })
  it('aviso: de cuándo es lo último y que lo posterior falta', () => {
    expect(staleNote(['youtube', 'netflix'], '2026-11-06')).toBe(
      'Lo último de YouTube y Netflix es del 06/11/2026. Tras 7 días sin nada se da por pendiente de importar: las cifras de pantalla llegan hasta ese día (lo posterior falta, no es cero).',
    )
    expect(staleNote(['netflix'], '2026-11-19')).toContain('Lo último de Netflix es del 19/11/2026.')
  })
  it('sin días con datos la media y la comparativa son un hueco, no 0', () => {
    const rows = daily(data, today, 7)
    const cov = coveredRows(rows, screenUntil(data, today))
    expect(cov).toEqual([])
    expect(screenAvg(cov)).toBeNull()
    expect(delta(screenAvg(cov), 60)).toBeNull()
    expect(coveredRows(rows, null)).toEqual([])
  })
})

describe('resto', () => {
  it('madrugada = 0–5 h', () => {
    const h = hourly({ ...empty, netflix: [{ t: at('2026-11-16', 2), ms: 40 * M }, { t: at('2026-11-16', 22), ms: 60 * M }] }, 0, Infinity)
    expect(lateNight(h).netflix).toBe(40)
  })
  it('media por día de la semana (lunes = 0)', () => {
    expect(weekdayAvg([row('2026-11-16', 60), row('2026-11-23', 120)])[0]).toBe(90)
  })
  it('delta y formato', () => {
    expect(delta(120, 100)).toBeCloseTo(0.2)
    expect(delta(5, 0)).toBeNull()
    expect(fmtMin(45)).toBe('45 min')
    expect(fmtMin(125)).toBe('2 h 5 min')
  })
})

describe('etiquetas', () => {
  it('deltaLabel: signo solo si el redondeo no es 0', () => {
    expect(deltaLabel(null)).toBeUndefined()
    expect(deltaLabel(0.2)).toBe('+20 % vs periodo anterior')
    expect(deltaLabel(0.004)).toBe('0 % vs periodo anterior')
    expect(deltaLabel(-0.004)).toBe('0 % vs periodo anterior')
    expect(deltaLabel(-0.5)).toBe('-50 % vs periodo anterior')
  })
  it('peakIndex: −1 sin datos, primer máximo si hay empate', () => {
    expect(peakIndex([0, 0, 0])).toBe(-1)
    expect(peakIndex([])).toBe(-1)
    expect(peakIndex([1, 5, 5, 2])).toBe(1)
  })
  it('shortDay: día de la semana, día y mes en español', () => {
    expect(shortDay('2026-11-19')).toBe('jue 19 nov')
  })
})
