import { describe, expect, it } from 'vitest'
import type { SleepLog } from '../sleep/types'
import { analyze, estimate, fmtSeconds, idsKey, lateSecondsFor, sleepLink, unavailableIds, type VideoInfo } from './analysis'
import { parseTakeout, videoIdFromUrl, type Watch } from './takeout'

/** ISO de una hora local. */
const at = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo - 1, d, h, mi).toISOString()

describe('videoIdFromUrl', () => {
  it('reconoce watch, shorts y youtu.be', () => {
    expect(videoIdFromUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ')
    expect(videoIdFromUrl('https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=x')).toBe('dQw4w9WgXcQ')
    expect(videoIdFromUrl('https://www.youtube.com/shorts/abcdefghijk')).toBe('abcdefghijk')
    expect(videoIdFromUrl('https://youtu.be/abcdefghijk')).toBe('abcdefghijk')
    expect(videoIdFromUrl('https://www.youtube.com/post/Ugkx')).toBeNull()
    expect(videoIdFromUrl('https://evil.com/watch?v=dQw4w9WgXcQ')).toBeNull()
    expect(videoIdFromUrl(undefined)).toBeNull()
  })
})

describe('parseTakeout', () => {
  const entry = (o: Record<string, unknown>) => ({
    header: 'YouTube',
    title: 'Has visto Vídeo',
    titleUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    subtitles: [{ name: 'Canal', url: 'https://www.youtube.com/channel/UC1' }],
    time: '2026-11-10T20:00:00.000Z',
    ...o,
  })

  it('extrae reproducciones, quita anuncios y duplicados, y ordena', () => {
    const r = parseTakeout(
      JSON.stringify([
        entry({ time: '2026-11-10T21:00:00Z', title: 'Has visto Segundo' }),
        entry({}),
        entry({}),
        entry({ details: [{ name: 'De Anuncios de Google' }] }),
        entry({ details: [{ name: 'From Google Ads' }] }),
        entry({ header: 'YouTube Music', titleUrl: 'https://music.youtube.com/watch?v=musicvideo1' }),
        entry({ title: 'Has visto https://www.youtube.com/watch?v=removed0001', titleUrl: 'https://www.youtube.com/watch?v=removed0001', subtitles: undefined }),
        { header: 'YouTube', title: 'Has buscado gatos', titleUrl: 'https://www.youtube.com/results?search_query=gatos', time: '2026-11-10T20:00:00Z' },
      ]),
    )
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.skipped).toEqual({ ads: 2, other: 1 })
    expect(r.watches.map((w) => w.title)).toEqual(['Vídeo', 'Vídeo', null, 'Segundo'])
    expect(r.watches.find((w) => w.music)?.video_id).toBe('musicvideo1')
    expect(r.watches.find((w) => w.video_id === 'removed0001')?.channel).toBeNull()
    expect(r.from).toBe('2026-11-10T20:00:00.000Z')
    expect(r.to).toBe('2026-11-10T21:00:00.000Z')
  })

  it('detecta HTML, JSON roto y formato ajeno', () => {
    expect(parseTakeout('<!DOCTYPE html><html>')).toEqual({ ok: false, error: 'html' })
    expect(parseTakeout('{roto')).toEqual({ ok: false, error: 'json' })
    expect(parseTakeout('{"a":1}')).toEqual({ ok: false, error: 'format' })
    expect(parseTakeout('[{"foo":1}]')).toEqual({ ok: false, error: 'format' })
  })
})

const w = (iso: string, id: string, extra: Partial<Watch> = {}): Watch => ({
  watched_at: iso,
  video_id: id,
  title: id,
  channel: 'Canal A',
  music: false,
  ...extra,
})

describe('estimate', () => {
  it('usa min(duración, hueco hasta el siguiente) y 8 min sin duración', () => {
    const info = new Map<string, VideoInfo>([
      ['aaaaaa', { duration_s: 600, category_id: 27 }],
      ['bbbbbb', { duration_s: 60, category_id: 24 }],
      ['cccccc', { duration_s: 20000, category_id: 24 }],
    ])
    const est = estimate(
      [
        w(at(2026, 11, 10, 20, 5), 'bbbbbb'),
        w(at(2026, 11, 10, 20, 0), 'aaaaaa'), // se salta a los 5 min
        w(at(2026, 11, 10, 20, 10), 'dddddd'), // sin duración, 1 h hasta el siguiente → 8 min
        w(at(2026, 11, 10, 21, 10), 'cccccc'), // último: duración larga → tope 3 h
        w(at(2026, 11, 10, 20, 30), 'musicc', { music: true }),
      ],
      info,
    )
    expect(est.map((e) => [e.video_id, e.s])).toEqual([
      ['aaaaaa', 300],
      ['bbbbbb', 60],
      ['dddddd', 480],
      ['cccccc', 3 * 3600],
    ])
  })
})

describe('analyze', () => {
  const info = new Map<string, VideoInfo>([
    ['short1', { duration_s: 50, category_id: 24 }],
    ['long01', { duration_s: 1200, category_id: 27 }],
  ])
  const watches = [
    w(at(2026, 11, 14, 22, 0), 'long01', { channel: 'Ciencia' }),
    w(at(2026, 11, 14, 22, 30), 'short1'),
    w(at(2026, 11, 15, 1, 0), 'long01', { channel: 'Ciencia' }),
    w(at(2026, 11, 16, 9, 0), 'short1'),
    w(at(2026, 11, 5, 12, 0), 'long01'), // periodo anterior (7 días antes)
  ]
  const a = analyze(estimate(watches, info), '2026-11-16', 7)

  it('totales, día a día y comparación', () => {
    expect(a.count).toBe(4)
    expect(a.seconds).toBe(1200 + 50 + 1200 + 50)
    expect(a.dailyAvg).toBe(Math.round(2500 / 7))
    expect(a.perDay).toHaveLength(7)
    expect(a.perDay[6]).toEqual({ date: '2026-11-16', seconds: 50, count: 1 })
    expect(a.perDay.find((d) => d.date === '2026-11-14')?.count).toBe(2)
    expect(a.prev).toEqual({ count: 1, seconds: 1200, dailyAvg: 171 })
  })

  it('canales, categorías, shorts, madrugada y sesiones', () => {
    expect(a.channels[0]).toMatchObject({ label: 'Ciencia', seconds: 2400, count: 2 })
    expect(a.categories[0]).toMatchObject({ label: 'Educación', count: 2 })
    expect(a.shorts).toEqual({ count: 2, seconds: 100 })
    expect(a.long.count).toBe(2)
    expect(a.coverage).toBe(1)
    expect(a.lateNight).toEqual({ count: 1, seconds: 1200, nights: 1 })
    // 22:00–22:20 y 22:30 juntos (hueco 10 min); 01:00 y 09:00 sueltos.
    expect(a.sessions.count).toBe(3)
    expect(a.sessions.longest).toBe(1250)
    expect(a.peakHour).toBe(22)
    expect(a.heat[5][22]).toBe(1250) // sábado 14 nov
  })
})

describe('relación con el sueño', () => {
  const log = (date: string, bedH: number, bedM = 0): SleepLog => {
    const [y, m, d] = date.split('-').map(Number)
    const bed = new Date(y, m - 1, d - 1, bedH, bedM)
    if (bedH < 12) bed.setDate(bed.getDate() + 1)
    return {
      id: date,
      user_id: 'u',
      date,
      bed_at: bed.toISOString(),
      wake_at: new Date(y, m - 1, d, 7, 30).toISOString(),
      quality: null,
      note: null,
      updated_at: '',
    }
  }
  const info = new Map<string, VideoInfo>([['long01', { duration_s: 1800, category_id: 24 }]])

  it('cuenta el YouTube desde target_bed − 30 min', () => {
    const est = estimate([w(at(2026, 11, 9, 23, 0), 'long01'), w(at(2026, 11, 9, 20, 0), 'long01')], info)
    expect(lateSecondsFor(est, '2026-11-10', '23:30')).toBe(1800)
    expect(lateSecondsFor(est, '2026-11-10', '00:30')).toBe(0)
  })

  it('compara noches con y sin YouTube tarde', () => {
    const watches: Watch[] = [w(at(2026, 10, 31, 12, 0), 'long01'), w(at(2026, 11, 20, 12, 0), 'long01')]
    const logs: SleepLog[] = []
    for (let d = 1; d <= 8; d++) {
      const date = `2026-11-${String(d).padStart(2, '0')}`
      const late = d % 2 === 0
      if (late) watches.push(w(at(2026, 11, d - 1, 23, 15), 'long01'))
      logs.push(log(date, late ? 0 : 23, late ? 45 : 15))
    }
    const r = sleepLink(estimate(watches, info), logs, '23:30')
    expect(r).toMatchObject({ withN: 4, withoutN: 4, bedLater: 90 })
    expect(r?.asleepLess).toBe(Math.round(90 * 0.9))
  })

  it('sin datos suficientes no da cifras', () => {
    const r = sleepLink(estimate([w(at(2026, 11, 1, 12), 'long01'), w(at(2026, 11, 5, 12), 'long01')], info), [log('2026-11-03', 23)], '23:30')
    expect(r).toEqual({ withN: 0, withoutN: 1, bedLater: null, asleepLess: null, bedClear: false, sleepClear: false })
  })
})

describe('fmtSeconds', () => {
  it('formatea', () => {
    expect(fmtSeconds(40)).toBe('40 s')
    expect(fmtSeconds(720)).toBe('12 min')
    expect(fmtSeconds(3900)).toBe('1 h 05 min')
  })
})

describe('fmtSeconds: bordes', () => {
  it('redondea antes de decidir la unidad', () => {
    expect(fmtSeconds(59.6)).toBe('1 min')
    expect(fmtSeconds(59.4)).toBe('59 s')
    expect(fmtSeconds(0)).toBe('0 s')
    expect(fmtSeconds(Number.NaN)).toBe('0 s')
  })
})

describe('detalles de vídeos', () => {
  it('ids que la API no devolvió', () => {
    expect(unavailableIds(['a', 'b', 'c'], [{ id: 'b' }])).toEqual(['a', 'c'])
    expect(unavailableIds(['a'], [{ id: 'a' }])).toEqual([])
  })
  it('clave de caché distinta aunque coincidan longitud, primero y último', () => {
    expect(idsKey(['a', 'b', 'z'])).not.toBe(idsKey(['a', 'c', 'z']))
    expect(idsKey(['a', 'b', 'z'])).toBe(idsKey(['a', 'b', 'z']))
    expect(idsKey(['ab', 'c'])).not.toBe(idsKey(['a', 'bc']))
  })
})
