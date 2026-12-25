import { describe, expect, it, vi } from 'vitest'
import { emptyHrRows, fetchHr, hrDays, parseHeartRate } from './garminHr'

describe('parseHeartRate', () => {
  it('pares [ms, bpm] con descriptores; descarta nulos y fuera de rango', () => {
    const r = parseHeartRate(
      {
        calendarDate: '2026-11-16',
        heartRateValueDescriptors: [
          { index: 0, key: 'timestamp' },
          { index: 1, key: 'heartrate' },
        ],
        heartRateValues: [
          [1794870000000, 61],
          [1794870120000, null],
          [1794870240000, 300],
          [1794870360000, 72.4],
        ],
      },
      '2026-11-16',
    )
    expect(r).toEqual({ date: '2026-11-16', t: [1794870000, 1794870360], bpm: [61, 72] })
  })
  it('sin valores: null', () => {
    expect(parseHeartRate({ heartRateValues: [] }, '2026-11-16')).toBeNull()
    expect(parseHeartRate(null, '2026-11-16')).toBeNull()
  })
})

describe('hrDays', () => {
  const now = Date.parse('2026-11-16T12:00:00Z')
  const last14 = Array.from({ length: 14 }, (_, i) => new Date(Date.parse('2026-11-03T00:00:00Z') + i * 86_400_000).toISOString().slice(0, 10))
  it('la primera vez, los últimos 14 días', () => {
    expect(hrDays([], now)).toEqual(last14)
  })
  const at = (dates: string[], updated_at: string) => dates.map((date) => ({ date, updated_at }))
  const all = at(last14, '2026-11-16T08:00:00Z')
  it('al día: solo ayer y hoy, que aún pueden crecer', () => {
    expect(hrDays(all, now)).toEqual(['2026-11-15', '2026-11-16'])
  })
  it('vuelve a pedir un día que falta', () => {
    expect(hrDays(all.filter((r) => r.date !== '2026-11-09'), now)).toEqual(['2026-11-09', '2026-11-15', '2026-11-16'])
  })
  it('clave caducada unos días: también el día que el cron en vivo dejó a medias', () => {
    const until9 = last14.filter((d) => d < '2026-11-10')
    const saved = [...at(until9, '2026-11-12T00:00:00Z'), ...at(['2026-11-10'], '2026-11-10T14:00:00Z')]
    expect(hrDays(saved, now)).toEqual(['2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14', '2026-11-15', '2026-11-16'])
  })
  it('sin reloj: el día cerrado se anota vacío; el de ayer y uno con datos, no', () => {
    const saved = at(['2026-11-13'], '2026-11-13T14:00:00Z')
    expect(emptyHrRows(['2026-11-12', '2026-11-13', '2026-11-15'], saved, now)).toEqual([{ date: '2026-11-12', t: [], bpm: [] }])
  })
})

describe('fetchHr', () => {
  it('un día que falla no tumba el resto', async () => {
    const f = vi.fn(async (url: string) =>
      url.includes('2026-11-15') ? new Response('', { status: 500 }) : new Response(JSON.stringify({ heartRateValues: [[1794870000000, 60]] })),
    ) as unknown as typeof fetch
    const { rows, errors } = await fetchHr(f, 't', ['2026-11-15', '2026-11-16'])
    expect(rows.map((r) => r.date)).toEqual(['2026-11-16'])
    expect(errors[0]).toMatch(/^hr 2026-11-15/)
  })
  it('con el límite de peticiones para, pero devuelve lo ya leído', async () => {
    const f = vi.fn(async (url: string) =>
      url.includes('2026-11-15') ? new Response('', { status: 429 }) : new Response(JSON.stringify({ heartRateValues: url.includes('-13') ? null : [[1794870000000, 60]] })),
    )
    const { rows, empty, errors } = await fetchHr(f as unknown as typeof fetch, 't', ['2026-11-13', '2026-11-14', '2026-11-15', '2026-11-16'])
    expect(rows.map((r) => r.date)).toEqual(['2026-11-14'])
    expect(empty).toEqual(['2026-11-13'])
    expect(errors).toHaveLength(1)
    expect(f).toHaveBeenCalledTimes(3)
  })
})
