import { describe, expect, it } from 'vitest'
import scriptSource from '../../../../scriptable/widget.js?raw'
import loaderSource from '../../../../scriptable/loader.js?raw'

// widget.js corre en Scriptable (globals propios + top-level await): extraemos solo la función pura.
type Split = (url: string) => { base: string; token: string | null }
const start = scriptSource.indexOf('function splitToken')
const end = scriptSource.indexOf('async function loadData')
const splitToken = new Function(`${scriptSource.slice(start, end)}; return splitToken`)() as Split

describe('scriptable splitToken', () => {
  it('saca el token de la query y deja la URL base', () => {
    expect(splitToken('https://a.app/api/widget?token=abc_-D')).toEqual({
      base: 'https://a.app/api/widget',
      token: 'abc_-D',
    })
  })

  it('conserva otros parámetros y quita el fragmento', () => {
    expect(splitToken('https://a.app/api/widget?x=1&token=abc&y=2#h')).toEqual({
      base: 'https://a.app/api/widget?x=1&y=2',
      token: 'abc',
    })
  })

  it('sin token: URL tal cual (compatibilidad)', () => {
    expect(splitToken('https://a.app/api/widget')).toEqual({ base: 'https://a.app/api/widget', token: null })
  })
})

// Bloque de lógica pura de widget.js (entre "LÓGICA PURA:" y "// FIN LÓGICA PURA").
type Ev = { title: string; start: Date; end: Date; allDay: boolean }
type Habit = { done?: boolean; color?: string; kind?: string; week?: string[] }
interface Pure {
  sortEvents: (events: Ev[], now: Date, maxAllDay?: number) => Ev[]
  counts: (data: object) => { done: number; total: number; more: number }
  segmentItems: (regs: Habit[], done: number, total: number, max: number, fallback: string) => { done: boolean; color: string | null }[]
  isStale: (data: object, now: Date) => boolean
  staleLabel: (data: object, now: Date) => string
  fmtEur: (n: number, decimals?: boolean) => string
  fmtPct: (p: number | null) => string
  dayTag: (iso: string, today: string) => string
  bedState: (target: string, now: Date) => { at: Date; late: boolean; since: Date }
  freshWake: (wakeAt: string | null, now: Date) => Date | null
  sleepLine: (s: object) => { text: string; warn: boolean } | null
  stampOf: (ts: string) => string
  tapUrl: (origin: string | null, path: string, mode: string) => string | null
  weekTotals: (data: object) => (number | null)[]
  nextRefresh: (now: Date, candidates: (Date | null)[], maxMin?: number) => Date
  ellipsize: (s: string, max: number) => string
  fitChars: (width: number, size: number) => number
  fmtInt: (n: number) => string
}
const pureStart = scriptSource.indexOf('// LÓGICA PURA:')
const pureEnd = scriptSource.indexOf('// FIN LÓGICA PURA')
const pure = new Function(
  `${scriptSource.slice(pureStart, pureEnd)}; return { sortEvents, counts, segmentItems, isStale, staleLabel, fmtEur, fmtPct, dayTag, bedState, freshWake, sleepLine, stampOf, tapUrl, weekTotals, nextRefresh, ellipsize, fitChars, fmtInt }`,
)() as Pure

describe('scriptable · lógica pura', () => {
  const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m)
  const ev = (title: string, start: Date, end: Date, allDay = false): Ev => ({ title, start, end, allDay })

  it('agenda: un evento de día entero de mañana no va antes que los de hoy', () => {
    const now = at(16, 9)
    const out = pure.sortEvents(
      [ev('Cumpleaños', at(17, 0), at(18, 0), true), ev('Reunión', at(16, 10), at(16, 11)), ev('Festivo', at(16, 0), at(17, 0), true)],
      now,
    )
    expect(out.map((e) => e.title)).toEqual(['Festivo', 'Reunión', 'Cumpleaños'])
  })

  it('agenda: como mucho 2 de día entero por día y los terminados fuera', () => {
    const now = at(16, 12)
    const allDay = [1, 2, 3, 4].map((i) => ev('D' + i, at(16, 0), at(17, 0), true))
    const out = pure.sortEvents([...allDay, ev('Pasado', at(16, 8), at(16, 9)), ev('Tarde', at(16, 18), at(16, 19))], now)
    expect(out.map((e) => e.title)).toEqual(['D1', 'D2', 'Tarde'])
  })

  it('counts usa los totales del servidor aunque la lista venga recortada', () => {
    const data = { habits: [{ done: true }, { done: false }], regularDone: 7, regularTotal: 10 }
    expect(pure.counts(data)).toEqual({ done: 7, total: 10, more: 8 })
  })

  it('segmentItems cuadra con el contador (7/10), no con la lista recortada', () => {
    const regs = [{ done: true, color: '#ff0000' }, { done: false }]
    const seg = pure.segmentItems(regs, 7, 10, 12, '#00ff00')
    expect(seg).toHaveLength(10)
    expect(seg.filter((x) => x.done)).toHaveLength(7)
    expect(seg[0].color).toBe('#ff0000')
    expect(seg[1].color).toBe('#00ff00')
    // Con más hábitos que bloques: proporcional, sin llenar del todo si falta alguno.
    const big = pure.segmentItems([], 29, 30, 12, '#0f0')
    expect(big).toHaveLength(12)
    expect(big.filter((x) => x.done)).toHaveLength(11)
    expect(pure.segmentItems([], 0, 0, 12, '#0f0')).toEqual([])
  })

  it('isStale / staleLabel con datos de ayer', () => {
    const now = at(16, 8)
    expect(pure.isStale({ date: '2026-11-15' }, now)).toBe(true)
    expect(pure.isStale({ date: '2026-11-16' }, now)).toBe(false)
    expect(pure.staleLabel({ date: '2026-11-15' }, now)).toBe('DATOS DE AYER')
    expect(pure.staleLabel({ date: '2026-11-12' }, now)).toBe('SIN SINCRONIZAR')
  })

  it('fmtEur y fmtPct', () => {
    expect(pure.fmtEur(-1234.5, true)).toBe('-1.234,50 €')
    expect(pure.fmtEur(25000)).toBe('25.000 €')
    expect(pure.fmtPct(1.234)).toBe('+1,2%')
    expect(pure.fmtPct(-0.06)).toBe('-0,1%')
    expect(pure.fmtPct(null)).toBe('--')
  })

  it('dayTag', () => {
    expect(pure.dayTag('2026-11-16', '2026-11-16')).toBe('HOY')
    expect(pure.dayTag('2026-11-15', '2026-11-16')).toBe('AYER')
    expect(pure.dayTag('2026-11-12', '2026-11-16')).toBe('JUE 12')
  })

  it('bedState: antes de la hora cuenta atrás; pasada, retraso desde la de hoy', () => {
    const soon = pure.bedState('23:30', at(16, 22))
    expect(soon.late).toBe(false)
    expect(soon.at.getTime()).toBe(at(16, 23, 30).getTime())
    const late = pure.bedState('23:30', at(16, 23, 45))
    expect(late.late).toBe(true)
    expect(late.since.getTime()).toBe(at(16, 23, 30).getTime())
  })

  it('freshWake ignora una hora de levantarse de hace más de 20 h', () => {
    const now = at(16, 9)
    expect(pure.freshWake(at(16, 7).toISOString(), now)?.getTime()).toBe(at(16, 7).getTime())
    expect(pure.freshWake(at(15, 7).toISOString(), now)).toBeNull()
    expect(pure.freshWake(null, now)).toBeNull()
  })

  it('sleepLine prefiere el sueño de Garmin y añade la puntuación', () => {
    expect(pure.sleepLine({ lastNightMin: 480, sleptMin: 432, score: 82 })).toEqual({ text: 'NOCHE 7H12 · 82', warn: false })
    expect(pure.sleepLine({ lastNightMin: 480, sleptMin: 450, score: 55 })?.warn).toBe(true)
    expect(pure.sleepLine({ lastNightMin: 370 })).toEqual({ text: 'NOCHE 6H10', warn: true })
    expect(pure.sleepLine({})).toBeNull()
  })

  it('weekTotals usa data.week del servidor (todos los hábitos) y si no, la lista recortada', () => {
    const week = [0, 0.5, null, 1, 0.25, 0.75, 0.1]
    const habits: Habit[] = [{ done: true, week: ['done', 'done', 'done', 'done', 'done', 'done', 'done'] }]
    expect(pure.weekTotals({ habits, week })).toEqual(week)
    expect(pure.weekTotals({ habits })).toEqual([1, 1, 1, 1, 1, 1, 1])
    const offHabits: Habit[] = [{ week: ['off', 'missed', 'done', 'off', 'off', 'off', 'today'] }]
    expect(pure.weekTotals({ habits: offHabits })).toEqual([null, 0, 1, null, null, null, 0])
    // Un week incompleto (servidor raro) no se usa.
    expect(pure.weekTotals({ habits, week: [1, 1] })).toEqual([1, 1, 1, 1, 1, 1, 1])
  })

  it('nextRefresh: lo antes posible entre 15 min y los candidatos futuros', () => {
    const now = at(16, 23, 20)
    expect(pure.nextRefresh(now, []).getTime()).toBe(at(16, 23, 35).getTime())
    // Dormir a las 23:30 (+5 s): antes que los 15 min.
    const bed = new Date(at(16, 23, 30).getTime() + 5000)
    expect(pure.nextRefresh(now, [bed, null, at(17, 0, 1)]).getTime()).toBe(bed.getTime())
    // Candidatos pasados o lejanos no cuentan.
    expect(pure.nextRefresh(now, [at(16, 22), at(17, 9)], 15).getTime()).toBe(at(16, 23, 35).getTime())
    expect(pure.nextRefresh(now, [], 60).getTime()).toBe(at(17, 0, 20).getTime())
  })

  it('ellipsize / fitChars recortan a una línea', () => {
    expect(pure.ellipsize('BUENAS NOCHES, ÁNGELA', 30)).toBe('BUENAS NOCHES, ÁNGELA')
    expect(pure.ellipsize('BUENAS NOCHES, MARÍA JOSEFINA', 15)).toBe('BUENAS NOCHES,…')
    expect(pure.ellipsize('ABCDEF', 1)).toBe('…')
    expect(pure.ellipsize('ABC', 0)).toBe('')
    expect(pure.fitChars(337, 22)).toBe(24)
    expect(pure.fitChars(5, 22)).toBe(1)
  })

  it('fmtInt agrupa miles también con 4 cifras', () => {
    expect(pure.fmtInt(6420.4)).toBe('6.420')
    expect(pure.fmtInt(1234567)).toBe('1.234.567')
    expect(pure.fmtInt(999)).toBe('999')
    expect(pure.fmtInt(-1500)).toBe('-1.500')
  })

  it('stampOf formatea en hora local (no corta la fecha UTC)', () => {
    const local = new Date(2026, 10, 16, 0, 30)
    expect(pure.stampOf(local.toISOString())).toBe('LUN 16.11')
  })
})

describe('scriptable loader', () => {
  it('la marca que valida la descarga coincide con el inicio de widget.js', () => {
    const mark = /const MARK = '([^']+)'/.exec(loaderSource)?.[1]
    expect(mark).toBeTruthy()
    expect(scriptSource.startsWith(mark!)).toBe(true)
  })

  it('widget.js lee la URL que deja el cargador', () => {
    expect(loaderSource).toContain('globalThis.LIFEDECK_WIDGET_URL = url')
    expect(scriptSource).toContain('globalThis.LIFEDECK_WIDGET_URL')
  })

  it('widget y cargador separan la URL de la vista también con coma o punto y coma', () => {
    expect(scriptSource).toContain(String.raw`.split(/[\s|,;]+/).find((t) => /^https?:`)
    expect(loaderSource).toContain(String.raw`.split(/[\s|,;]+/).find((t) => /^https?:`)
    expect(scriptSource).not.toContain(String.raw`.split(/[\s|]+/)`)
    expect(loaderSource).not.toContain(String.raw`.split(/[\s|]+/)`)
  })

  it('el cargador no lleva URL ni token dentro', () => {
    expect(loaderSource).toContain("const WIDGET_URL = ''")
  })
})

describe('scriptable · tapUrl', () => {
  it('safari: https con ruta', () => {
    expect(pure.tapUrl('https://a.app', '/training', 'safari')).toBe('https://a.app/training')
  })
  it('app: esquema webapp:// (iOS 26) con la misma ruta', () => {
    expect(pure.tapUrl('https://a.app', '/training', 'app')).toBe('webapp://a.app/training')
    expect(pure.tapUrl('https://a.app', '', 'app')).toBe('webapp://a.app/')
  })
  it('sin origen: null', () => {
    expect(pure.tapUrl(null, '/', 'app')).toBeNull()
  })
})

describe('scriptable · cargador pasa los argumentos', () => {
  it('el loader entrega el Parameter al código descargado y el widget lo lee de ahí', () => {
    expect(loaderSource).toContain('globalThis.LIFEDECK_ARGS')
    expect(loaderSource).toContain("new AsyncFunction('args', code)(args)")
    expect(scriptSource).toContain('globalThis.LIFEDECK_ARGS')
    expect(scriptSource).not.toMatch(/[^A-Z]args\.widgetParameter/)
  })
})

// Panel grande: mismos textos que la skin de Rainmeter (rainmeter/LifeDeck/@Resources/LifeDeck.lua).
type Deck = Record<string, any>
const deck = new Function(`${scriptSource.slice(pureStart, pureEnd)}; return { deckModel, deckOldDay, deckMoreGoals, deckNum, deckDur }`)() as {
  deckOldDay: (m: Deck, todayISO: string, label: string) => Deck
  deckMoreGoals: (total: number, shown: number) => string
  deckModel: (d: object, o?: object) => Deck
  deckNum: (n: number | null, dec?: number) => string
  deckDur: (m: number | null) => string
}

describe('scriptable · panel deck (como la skin)', () => {
  const iso = (h: number, m: number) => new Date(2026, 11, 4, h, m).toISOString()
  const data = {
    date: '2026-12-04',
    name: 'Ana',
    updatedAt: iso(14, 49),
    briefing: [
      { key: 'recovery', tone: 'ok', text: 'Recuperación 85 · Listo para apretar' },
      { key: 'work', tone: 'neutral', text: 'Trabajando · acabas a las 17:00 (quedan 2 h 11)' },
      { key: 'sleep', tone: 'ok', text: 'oculta: tiene tarjeta propia' },
    ],
    supplements: [
      { label: 'Creatina', today: false },
      { label: 'Omega-3', today: false },
    ],
    sleep: { sleptMin: 427, targetBed: '01:30', targetWake: '09:00', bedAt: iso(1, 52), wakeAt: iso(9, 0) },
    weather: { max: 12.2, min: 4.8, now: 11, rainAt: null },
    room: { temp: 21.3 },
    training: { streakWeeks: 4, week: { total: 3, minutes: 150 }, recent: [{ kind: 'other', durationMin: 57 }] },
    agenda: { events: [] },
    goals: [{ title: 'AWS architect course', progress: 0 }],
    finance: { summary: { month: '2026-12', gastos: 96, ingresos: 3669, tasa: 0.78 }, portfolio: { netWorth: 126784, change30: { pct: -9 } } },
  }

  it('reproduce las tarjetas de la skin', () => {
    const m = deck.deckModel(data)
    expect(m.date).toBe('VIE 4 DIC')
    expect(m.hello).toBe('Hola, Ana')
    expect(m.brief.lines.map((l: Deck) => l.text)).toEqual([
      'Recuperación 85 · Listo para apretar',
      'Trabajando · acabas a las 17:00 (quedan 2 h 11)',
    ])
    expect(m.sleep).toMatchObject({ big: '7 h 07', tail: '01:52 → 09:00', sub: '−23 min vs objetivo  ·  cama 01:30' })
    expect(m.supplements).toMatchObject({ right: 'faltan 2', missing: true })
    expect(m.weather).toMatchObject({ big: '12° / 5°', tail: 'ahora 11°', sub: 'sin lluvia hoy', room: '21,3°' })
    expect(m.training).toMatchObject({ right: 'racha 4 sem', big: '3', tail: 'sesiones · 2 h 30', sub: 'Último: Otro  ·  57 min' })
    expect(m.agenda.lines).toEqual([{ time: '', text: 'Libre el resto del día' }])
    expect(m.goals.rows).toEqual([{ title: 'AWS architect course', pct: '0 %', frac: 0 }])
    expect(m.finance).toMatchObject({
      label: 'FINANZAS · DIC',
      right: 'ahorro 78 %',
      big: '96 €',
      tail: 'gastado  ·  ingresos 3.669 €',
      sub: 'Patrimonio 126.784 €  ·  -9,0 % en 30 d',
    })
    expect(m.habits).toBeNull()
    expect(m.updated).toBe('act. 14:49')
  })

  it('con datos guardados de otro día no enseña lo de ese día como si fuera de hoy', () => {
    const habit = { name: 'Leer', kind: 'quantity', target: 10, value: 10, done: true, streak: 5, week: ['done', 'today'] }
    const m = deck.deckModel({ ...data, regularTotal: 3, regularDone: 2, habits: [habit] })
    const old = deck.deckOldDay(m, '2026-12-05', 'DATOS DE AYER')
    expect(old.date).toBe('SÁB 5 DIC')
    expect(old.updated).toBe('datos de ayer · act. 14:49')
    expect(old.habits).toMatchObject({ big: '--/3', tail: 'sin datos de hoy', right: '', frac: 0 })
    expect(old.habits.rows).toEqual([{ done: false, name: 'Leer', amount: '', week: [], streak: '' }])
    for (const k of ['brief', 'sleep', 'supplements', 'weather', 'agenda']) expect(old[k], k).toBeNull()
    for (const k of ['training', 'goals', 'finance']) expect(old[k], k).toEqual(m[k])
    expect(deck.deckOldDay(deck.deckModel(data), '2026-12-05', 'DATOS DE AYER').habits).toBeNull()
    expect(m.habits.big).toBe('2/3') // no toca el original
  })

  it('«+N más» de metas cuenta las que no se ven', () => {
    expect(deck.deckMoreGoals(4, 1)).toBe('+3 más')
    expect(deck.deckMoreGoals(2, 2)).toBe('')
  })

  it('una sección sin datos no sale', () => {
    const m = deck.deckModel({ date: '2026-12-04' })
    for (const k of ['brief', 'habits', 'supplements', 'sleep', 'weather', 'training', 'agenda', 'goals', 'finance']) expect(m[k]).toBeNull()
  })

  it('formatea números y duraciones como la skin', () => {
    expect(deck.deckNum(126784)).toBe('126.784')
    expect(deck.deckNum(-9, 1)).toBe('-9,0')
    expect(deck.deckDur(45)).toBe('45 min')
    expect(deck.deckDur(120)).toBe('2 h')
  })
})
