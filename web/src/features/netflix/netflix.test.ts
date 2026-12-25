import { describe, expect, it } from 'vitest'
import { binges, dailyMinutes, oncePerDay, dayLink, hourly, importSummary, inRange, lateMsFor, localDayBounds, notCovered, replacedOnLastDay, summary, timedSpan, topTitles, viewMs } from './analysis'
import { navSessions, parseExtras, playbackOf, wanted } from './extras'
import { isoFromDay, parseCsv, parseNetflixCsv, parseTitle, showOf } from './history'
import { deviceName, discovered, dropped, longestStreak, peekStats, rewatched, searchStats, sittings, weekHours, yearly } from './insights'
import { unzipText } from '../../lib/unzip'
import { buckets, calendar, heatStep, showLines, tickIndexes, weekdayCount, weekdays } from './viz'
import type { NetflixView } from './types'

const FULL = [
  'Profile Name,Start Time,Duration,Attributes,Title,Supplemental Video Type,Device Type,Bookmark,Latest Bookmark,Country',
  'Yo,2026-11-14 21:00:00,00:45:00,,"Dark: Temporada 1: Secretos",,Smart TV,00:45:00,00:45:00,ES (Spain)',
  'Yo,2026-11-14 21:50:00,00:50:00,,"Dark: Temporada 1: Mentiras",,Smart TV,00:50:00,00:50:00,ES (Spain)',
  'Yo,2026-11-14 22:45:00,00:40:00,,"Dark: Temporada 1: Pasado y presente",,Smart TV,00:40:00,00:40:00,ES (Spain)',
  'Yo,2026-11-15 20:00:00,00:00:30,,Dark: Tráiler,TRAILER,Smart TV,,,ES (Spain)',
  'Otra,2026-11-15 18:00:00,01:55:00,,"El irlandés",,iPhone,,,ES (Spain)',
  'Yo,2026-11-15 18:00:00,00:01:00,,"Algo",,iPhone,,,ES (Spain)',
].join('\r\n')

const v = (started_at: string, title: string, duration_s: number | null, show: string | null = null, timed = true): NetflixView => ({
  started_at,
  timed,
  duration_s,
  title,
  show,
  profile: null,
  device: null,
})

describe('netflix: parser', () => {
  it('csv con comillas, comas y saltos', () => {
    expect(parseCsv('a,b\r\n"x, y","di ""hola""\nya"\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'di "hola"\nya'],
    ])
  })
  it('serie o película', () => {
    expect(showOf('Dark: Temporada 1: Secretos')).toBe('Dark')
    expect(showOf('Stranger Things: Season 4')).toBe('Stranger Things')
    expect(showOf('Misión imposible: Sentencia mortal')).toBeNull()
    expect(showOf('El irlandés')).toBeNull()
  })
  it('exportación completa: descarta tráileres y < 2 min; perfiles', () => {
    const r = parseNetflixCsv(FULL)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.kind).toBe('full')
    expect(r.views).toHaveLength(4)
    expect(r.skipped).toBe(2)
    expect(r.profiles).toEqual(['Otra', 'Yo'])
    expect(r.views[0]).toMatchObject({ started_at: '2026-11-14T21:00:00.000Z', duration_s: 2700, show: 'Dark', profile: 'Yo', device: 'Smart TV', timed: true })
  })
  it('csv simple: día sin hora, DD/MM o MM/DD', () => {
    const r = parseNetflixCsv('Title,Date\n"Dark: Temporada 1: Secretos",14/11/2026\nEl irlandés,3/11/2026\n')
    expect(r.ok && r.kind).toBe('simple')
    if (!r.ok) return
    expect(new Date(r.views[0].started_at).getDate()).toBe(14)
    expect(r.views[0].timed).toBe(false)
    expect(new Date(isoFromDay('11/14/26', true)!).getMonth()).toBe(10)
  })
  it('rechaza otros CSV', () => {
    expect(parseNetflixCsv('foo,bar\n1,2').ok).toBe(false)
    expect(parseNetflixCsv('').ok).toBe(false)
  })
})

describe('netflix: títulos', () => {
  it('series con «:» en el nombre y temporadas raras', () => {
    expect(showOf('Frieren: Tras finalizar el viaje: Temporada 1: No tenía que ser magia… (episodio 2)')).toBe('Frieren: Tras finalizar el viaje')
    expect(parseTitle('Cyberpunk: Edgerunners: Cyberpunk: Edgerunners 2: 0 + 2 = 1 (episodio 3)')).toEqual({
      show: 'Cyberpunk: Edgerunners',
      season: 'Cyberpunk: Edgerunners 2',
      episode: 3,
      name: '0 + 2 = 1',
    })
    expect(parseTitle('Stranger Things:  1: Capítulo cinco: La pulga (episodio 5)')).toMatchObject({ show: 'Stranger Things', season: '1', episode: 5 })
    expect(showOf('El gran farsante: Temporada 2: Caso 4, parte 6: El mago (episodio 6)')).toBe('El gran farsante')
    expect(showOf('Attack on Titan: The Final Season Parte 1: Guides (episodio 71)')).toBe('Attack on Titan')
    expect(showOf('Horimiya: Horimiya: Página\u00a07: Tú estás aquí (episodio 7)')).toBe('Horimiya')
  })
  it('«Volumen 1» suelto es película', () => {
    expect(showOf('KILL BILL: VOLUMEN 1')).toBeNull()
    expect(showOf('Jeffrey Epstein: Asquerosamente rico: Miniserie: Caza (episodio 1)')).toBe('Jeffrey Epstein: Asquerosamente rico')
  })
})

describe('netflix: solo mi perfil', () => {
  const r = parseNetflixCsv(FULL)
  if (!r.ok) throw new Error('parse')
  const mine = r.views.filter((x) => x.profile === 'Yo')
  const files = new Map([
    [
      'searchhistory.csv',
      'Query Typed,Profile Name,Displayed Name,Utc Timestamp,Action\ndar,Yo,Dark,2026-11-14 20:50:00,select\ndar,Yo,"Dark: Season 1: ""Secrets""",2026-11-14 20:50:05,play\nx,Yo,Dark: Season 1_hook_01_16x9,2026-11-14 20:50:06,select\nsecreto,Otra,Otra cosa,2026-11-14 20:50:07,select\n',
    ],
    ['ratings.csv', 'Profile Name,Rating Type,Title Name,Thumbs Value,Event Utc Ts\nYo,thumb,Dark,3,2026-11-15 10:00:00\nOtra,thumb,Ozark,1,2026-11-15 10:00:00\n'],
    ['mylist.csv', 'Profile Name,Utc Title Add Date,Title Name\nOtra,2026-01-01,Ozark\nYo,2026-01-02,Dark\n'],
    [
      'playbackrelatedevents.csv',
      'Playtraces,Title Description,Profile Name,Playback Start Utc Ts\n"[{""eventType"":""start"",""sessionOffsetMs"":0,""mediaOffsetMs"":0}]",Dark EN,Yo,2026-11-14 21:00:00\n[],Dark: hook,Yo,2026-11-14 20:00:00\n',
    ],
  ])
  const ev = parseExtras(files, 'Yo', r.minor, mine)
  it('nada de otros perfiles ni avances como búsquedas', () => {
    expect(JSON.stringify(ev)).not.toMatch(/Ozark|Otra cosa|hook/)
    expect(ev.map((e) => e.kind).sort()).toEqual(['list', 'playback', 'promo', 'rating', 'search', 'search', 'short'])
    expect(ev.find((e) => e.kind === 'playback')?.title).toBe('Dark: Temporada 1: Secretos')
    const s = searchStats(ev.filter((e) => e.kind === 'search'))
    expect(s).toMatchObject({ searches: 1, played: 1 })
    expect(s.recent[0]).toMatchObject({ q: 'dar', title: 'Dark', played: true })
    expect(peekStats(ev.filter((e) => e.kind === 'short'), mine)).toMatchObject({ n: 1, never: [{ name: 'Algo', n: 1 }] })
  })
  it('del zip solo interesan los archivos del perfil, nunca pagos ni IP', () => {
    expect(wanted('123/CONTENT_INTERACTION/ViewingActivity.csv')).toBe(true)
    expect(wanted('123/PAYMENT_AND_BILLING/BillingHistory.csv')).toBe(false)
    expect(wanted('123/IP_ADDRESSES/IpAddressesStreaming.csv')).toBe(false)
  })
  it('pausas de verdad frente a saltos', () => {
    const t = (eventType: string, s: number, m: number) => ({ eventType, sessionOffsetMs: s * 1000, mediaOffsetMs: m * 1000 })
    const traces = [t('start', 0, 0), t('playing', 1, 0), t('paused', 60, 59), t('playing', 120, 59), t('paused', 130, 69), t('reposition', 130, 79), t('playing', 130, 79), t('reposition', 140, 174), t('playing', 141, 174), t('reposition', 150, 173), t('reposition', 151, 160)]
    expect(playbackOf(traces, 100)).toEqual({ s: 100, pauses: 1, paused_s: 60, fwd: 1, back: 1, intro: 1 })
  })
  it('aperturas: se separan por 30 min y se ignoran las páginas de cuenta', () => {
    const c = (at: string, level: string) => ({ at: `2026-11-14T${at}.000Z`, level })
    const n = navSessions([c('20:00:00', 'profilesGate'), c('20:00:00', 'profilesGate'), c('20:00:30', 'playback'), c('21:00:00', 'browseTitles'), c('22:00:00', 'accountOverview')])
    expect(n.map((x) => [x.data.clicks, x.data.plays, x.data.decide_s])).toEqual([
      [2, 1, 30],
      [1, 0, null],
    ])
  })
})

describe('netflix: zip', () => {
  it('lee un archivo sin comprimir y descarta el resto', async () => {
    const enc = new TextEncoder()
    const body = enc.encode('hola')
    const entry = (name: string, at: number) => {
      const n = enc.encode(name)
      const l = new Uint8Array(30 + n.length + body.length)
      const lv = new DataView(l.buffer)
      lv.setUint32(0, 0x04034b50, true)
      lv.setUint16(26, n.length, true)
      l.set(n, 30)
      l.set(body, 30 + n.length)
      const c = new Uint8Array(46 + n.length)
      const cv = new DataView(c.buffer)
      cv.setUint32(0, 0x02014b50, true)
      cv.setUint32(20, body.length, true)
      cv.setUint32(24, body.length, true)
      cv.setUint16(28, n.length, true)
      cv.setUint32(42, at, true)
      c.set(n, 46)
      return { l, c }
    }
    const a = entry('a.csv', 0)
    const b = entry('b.csv', a.l.length)
    const end = new Uint8Array(22)
    const ev = new DataView(end.buffer)
    ev.setUint32(0, 0x06054b50, true)
    ev.setUint16(10, 2, true)
    ev.setUint32(16, a.l.length + b.l.length, true)
    const zip = new Uint8Array([...a.l, ...b.l, ...a.c, ...b.c, ...end])
    expect([...(await unzipText(zip.buffer, (p) => p === 'b.csv'))]).toEqual([['b.csv', 'hola']])
    await expect(unzipText(new ArrayBuffer(40), () => true)).rejects.toThrow()
  })
})

describe('netflix: más análisis', () => {
  const at = (d: string, h = 20, m = 0) => new Date(`${d}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`).toISOString()
  it('retomar un episodio no es otro episodio ni un maratón', () => {
    const xs = [0, 1, 2].map((i) => v(at('2026-11-02', 18 + i), 'Dark: Temporada 1: A', 600, 'Dark'))
    expect(summary(xs)).toMatchObject({ views: 3, episodes: 1 })
    expect(topTitles(xs, 1)[0]).toMatchObject({ views: 3, episodes: 1 })
    expect(binges(xs)).toEqual([])
    expect(oncePerDay(xs)).toMatchObject([{ duration_s: 1800 }])
  })
  it('años sin saltos, semana × hora y sesiones', () => {
    const xs = [v(at('2023-05-01'), 'P', 3600), v(at('2025-05-05', 22, 30), 'Dark: Temporada 1: A', 3600, 'Dark'), v(at('2025-05-05', 23, 40), 'Dark: Temporada 1: B', 600, 'Dark')]
    expect(yearly(xs).map((y) => [y.year, y.episodes, y.movies])).toEqual([
      ['2023', 0, 1],
      ['2024', 0, 0],
      ['2025', 2, 0],
    ])
    expect(yearly([])).toEqual([])
    const g = weekHours(xs)
    expect([g[0][22], g[0][23]]).toEqual([30, 40])
    expect(sittings(xs).map((s) => s.ms / 60_000)).toEqual([60, 70])
  })
  it('repetidas, nuevas, dejadas y racha', () => {
    const xs = [v(at('2026-01-01'), 'Dark: Temporada 1: A', 3000, 'Dark'), v(at('2026-01-02'), 'P', 3000), v(at('2026-03-01'), 'Dark: Temporada 1: A', 3000, 'Dark'), v(at('2026-11-20'), 'Ozark: Temporada 1: A', 3000, 'Ozark')]
    expect(rewatched(xs)).toEqual([{ name: 'Dark', isShow: true, titles: 1 }])
    expect(discovered(xs, '2026-11-01', '2026-11-25').map((s) => s.show)).toEqual(['Ozark'])
    expect(dropped(xs, '2026-01-01', '2026-11-25', '2026-11-25').map((s) => s.show)).toEqual(['Dark'])
    expect(longestStreak(xs)).toEqual({ days: 2, end: '2026-01-02' })
  })
  it('aparatos', () => {
    expect(
      ['Apple iPhone 16 Plus iPhone', 'Android DefaultWidevineL3Phone Android Phone', 'Chrome PC (Cadmium)', 'LG 2013 MTK Smart TV', 'Meta Quest Browser', 'Google Chromecast Chromecast with GTV 1080P Set Top Box', 'Netflix Windows App - Cadmium Windows Mobile'].map(deviceName),
    ).toEqual(['iPhone', 'Móvil Android', 'Ordenador', 'Televisor', 'Gafas VR', 'Chromecast', 'Ordenador'])
  })
})

describe('netflix: análisis', () => {
  const r = parseNetflixCsv(FULL)
  const views = r.ok ? r.views : []

  it('resumen, top y maratón', () => {
    const s = summary(views)
    expect(s.episodes).toBe(3)
    expect(s.shows).toBe(1)
    expect(s.movies).toBe(1)
    expect(Math.round(s.ms / 60_000)).toBe(45 + 50 + 40 + 115)
    expect(topTitles(views, 5, 'show')[0]).toMatchObject({ name: 'Dark', views: 3, isShow: true })
    expect(topTitles(views, 5, 'movie')[0].name).toBe('El irlandés')
    const b = binges(views)
    expect(b).toHaveLength(1)
    expect(b[0]).toMatchObject({ show: 'Dark', episodes: 3 })
  })

  it('sin duración no suma tiempo ni horas', () => {
    const u = v('2026-11-14T11:00:00.000Z', 'X', null, null, false)
    expect(viewMs(u)).toBe(0)
    expect(hourly([u]).reduce((a, b) => a + b, 0)).toBe(0)
    expect(dailyMinutes([u], '2026-11-14', 1)[0].views).toBe(1)
  })

  it('rango por día local y ventana nocturna', () => {
    const late = new Date(2026, 10, 14, 23, 30).toISOString()
    const day = new Date(2026, 10, 14, 15, 0).toISOString()
    const xs = [v(late, 'A', 3600), v(day, 'B', 3600)]
    expect(inRange(xs, '2026-11-14', '2026-11-14')).toHaveLength(2)
    expect(lateMsFor(xs, '2026-11-15', '23:30')).toBe(3600_000)
  })
})

describe('netflix: sin hora', () => {
  const day = (d: string) => new Date(`${d}T12:00:00`).toISOString()
  it('tiempo estimado y cruce por días', () => {
    const vs = ['2026-11-01', '2026-11-03', '2026-11-05'].map((d) => v(day(d), 'Dark: Temporada 1: X', null, 'Dark', false))
    vs.push(v(day('2026-11-07'), 'Peli', null, null, false))
    expect(Math.round(summary(vs).estMs / 60_000)).toBe(3 * 45 + 110)
    const bed = (date: string, late: boolean) => {
      const prev = new Date(`${date}T00:00:00`)
      prev.setDate(prev.getDate() - 1)
      prev.setHours(late ? 23 : 22, late ? 59 : 0)
      return { date, bed_at: prev.toISOString(), wake_at: null, asleep_min: null } as never
    }
    const logs = ['2026-11-02', '2026-11-04', '2026-11-06', '2026-11-08'].map((d) => bed(d, true))
      .concat(['2026-11-03', '2026-11-05', '2026-11-07'].map((d) => bed(d, false)))
    const r = dayLink(vs, logs)
    expect(r?.withN).toBe(4)
    expect(r?.withoutN).toBe(3)
    expect(r?.diffMin).toBe(119)
  })
})

describe('netflix: CSV simple sobre la exportación completa', () => {
  const day = (d: string) => new Date(`${d}T12:00:00`).toISOString()
  const untimed = (d: string, title: string) => v(day(d), title, null, null, false)
  // La exportación completa guardada va del 10 por la mañana al 14 a las 23:30 (hora local).
  const first = new Date(2026, 10, 10, 9, 0).toISOString()
  const last = new Date(2026, 10, 14, 23, 30).toISOString()
  it('no vuelve a guardar los días que ya cubre; lo anterior y lo posterior sí', () => {
    const batch = ['2026-11-09', '2026-11-10', '2026-11-12', '2026-11-14', '2026-11-15'].map((d) => untimed(d, `Peli ${d}`))
    // 'Peli 2026-11-14' ya está guardada con hora el último día.
    expect(notCovered(batch, first, last, ['Peli 2026-11-14']).map((x) => x.title)).toEqual(['Peli 2026-11-09', 'Peli 2026-11-15'])
  })
  it('el último día solo descarta los títulos ya guardados con hora: lo visto después se guarda', () => {
    // Último visionado con hora el 14 a las 09:00; esa tarde viste dos episodios que la exportación no trae.
    const morning = new Date(2026, 10, 14, 9, 0).toISOString()
    const batch = [
      untimed('2026-11-12', 'Dark: Temporada 1: Uno'),
      untimed('2026-11-14', 'Dark: Temporada 1: Secretos'),
      untimed('2026-11-14', 'Dark: Temporada 1: Mentiras'),
      untimed('2026-11-14', 'Dark: Temporada 1: Pasado y presente'),
    ]
    // Guardado va con los espacios duros de Netflix: se compara limpio y sin mayúsculas.
    const saved = ['DARK: Temporada 1: Secretos']
    expect(notCovered(batch, first, morning, saved).map((x) => x.title)).toEqual(['Dark: Temporada 1: Mentiras', 'Dark: Temporada 1: Pasado y presente'])
    // Exportación de un solo día: también título a título.
    expect(notCovered(batch, morning, morning, saved).map((x) => x.title)).toEqual([
      'Dark: Temporada 1: Uno',
      'Dark: Temporada 1: Mentiras',
      'Dark: Temporada 1: Pasado y presente',
    ])
    // Los títulos se piden del día local del último visionado con hora.
    expect(localDayBounds(morning)).toEqual({ from: new Date(2026, 10, 14).toISOString(), to: new Date(2026, 10, 15).toISOString() })
  })
  it('sin exportación completa guardada se queda todo; las filas con hora no se tocan', () => {
    const batch = [untimed('2026-11-12', 'A'), v(new Date(2026, 10, 12, 21, 0).toISOString(), 'B', 3000)]
    expect(notCovered(batch, null, null, [])).toHaveLength(2)
    expect(notCovered(batch, first, last, []).map((x) => x.title)).toEqual(['B'])
  })
  it('mensaje tras importar: miles con punto también en 4 cifras', () => {
    expect(importSummary({ views: 1234, events: 0, covered: 2500 }, null, true)).toBe(
      '1.234 visionados. Otros 2.500 ya estaban en tu exportación completa y no se repiten. Ese CSV no trae hora ni duración: para tiempo y sueño usa la exportación completa.',
    )
    expect(importSummary({ views: 980, events: 4321, covered: 0 }, 'Yo', false)).toBe('980 visionados de Yo y 4.321 datos más (búsquedas, avances, pausas, aperturas…).')
  })
  it('al importar la completa solo sustituye las filas sin hora de sus días, no las del día anterior ni el siguiente', () => {
    const span = timedSpan([v(first, 'A', 3000), untimed('2026-11-20', 'fuera'), v(last, 'B', 3000)])
    expect(span).toEqual({ from: new Date(2026, 10, 10).toISOString(), to: new Date(2026, 10, 15).toISOString() })
    const replaced = ['2026-11-09', '2026-11-10', '2026-11-14', '2026-11-15'].filter((d) => day(d) >= span!.from && day(d) < span!.to)
    expect(replaced).toEqual(['2026-11-10', '2026-11-14'])
    expect(timedSpan([untimed('2026-11-12', 'solo CSV simple')])).toBeNull()
  })
  it('el último día solo sustituye los títulos que trae la exportación', () => {
    const saved = [untimed('2026-11-14', 'B'), untimed('2026-11-14', 'visto después')]
    expect(replacedOnLastDay(saved, [v(first, 'A', 3000), v(last, 'B', 3000)], '2026-11-14').map((x) => x.title)).toEqual(['B'])
  })
})

describe('netflix: datos de gráficos', () => {
  const day = (d: string) => new Date(`${d}T12:00:00`).toISOString()
  const xs = [
    v(day('2026-11-02'), 'Dark: T1: A', null, 'Dark', false),
    v(day('2026-11-02'), 'Dark: T1: B', null, 'Dark', false),
    v(day('2026-11-08'), 'Peli', null, null, false),
    v(day('2026-10-30'), 'Ozark: T1: A', null, 'Ozark', false),
  ]
  it('calendario por semanas de lunes a domingo', () => {
    const w = calendar(xs, '2026-11-01', '2026-11-08')
    expect(w[0][0].date).toBe('2026-10-26')
    expect(w[w.length - 1][6].date).toBe('2026-11-08')
    const d2 = w.flat().find((c) => c.date === '2026-11-02')!
    expect(d2).toMatchObject({ n: 2, inRange: true, titles: [{ name: 'Dark', n: 2 }] })
    expect(w.flat().find((c) => c.date === '2026-10-30')!.inRange).toBe(false)
  })
  it('semana, tramos y series', () => {
    const wd = weekdays(xs, '2026-11-01', '2026-11-08')
    expect(wd.counts[0]).toBe(2)
    expect(wd.counts[6]).toBe(1)
    expect(wd.days.reduce((a, b) => a + b, 0)).toBe(8)
    const m = buckets(xs, '2026-10-01', '2026-11-30', 'month')
    expect(m.map((b) => [b.key, b.episodes, b.movies])).toEqual([
      ['2026-10', 1, 0],
      ['2026-11', 2, 1],
    ])
    expect(buckets(xs, '2026-11-01', '2026-11-08', 'week').map((b) => b.key)).toEqual(['2026-10-26', '2026-11-02'])
    expect(showLines(xs, '2026-10-01', '2026-11-30')[0]).toMatchObject({ show: 'Dark', episodes: 2, first: '2026-11-02', last: '2026-11-02' })
    expect(heatStep(0)).toBe(0)
    expect(heatStep(5)).toBe(4)
  })
})

describe('netflix: ayudas de gráficos', () => {
  it('etiquetas del eje sin repetir con pocos tramos', () => {
    expect(tickIndexes(0)).toEqual([])
    expect(tickIndexes(1)).toEqual([0])
    expect(tickIndexes(2)).toEqual([0, 1])
    expect(tickIndexes(3)).toEqual([0, 1, 2])
    expect(tickIndexes(10)).toEqual([0, 4, 9])
  })
  it('días de la semana en singular y plural', () => {
    expect(weekdayCount(1, 0)).toBe('1 lunes')
    expect(weekdayCount(3, 2)).toBe('3 miércoles')
    expect(weekdayCount(1, 5)).toBe('1 sábado')
    expect(weekdayCount(4, 6)).toBe('4 domingos')
  })
})
