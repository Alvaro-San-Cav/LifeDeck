// Ocio digital inventado: Spotify, YouTube, Netflix, Steam y libros. Todos los títulos, artistas, canales,
// series y juegos son ficticios (o clásicos de dominio público en el caso de los libros).
import type { ApiHandler, Row, TableSource } from './index'
import { DEMO_USER, day, rng } from './time'

const MIN = 60_000
const DAY_MS = 86_400_000

/** Instante local: hoy + offset días, a `min` minutos desde medianoche (puede pasar de 1440). */
function ts(offset: number, min: number): number {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + offset)
  return d.getTime() + Math.round(min * MIN)
}
const iso = (t: number) => new Date(t).toISOString()
const isWeekend = (offset: number) => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return d.getDay() === 0 || d.getDay() === 6
}
function pick<T>(r: () => number, xs: readonly T[]): T {
  return xs[Math.floor(r() * xs.length) % xs.length]
}
/** Elige por peso (Zipf suave). */
function weighted<T>(r: () => number, xs: readonly T[], w: readonly number[]): T {
  const tot = w.reduce((a, b) => a + b, 0)
  let x = r() * tot
  for (let i = 0; i < xs.length; i++) {
    x -= w[i]
    if (x <= 0) return xs[i]
  }
  return xs[xs.length - 1]
}
const randInt = (r: () => number, a: number, b: number) => a + Math.floor(r() * (b - a + 1))

/** Carátula/portada SVG en data: URI (no sale a la red y no queda un hueco transparente). */
function svgCover(label: string, hue: number, w = 80, h = 80): string {
  const initials = label
    .split(/\s+/)
    .filter((x) => /^[A-Za-zÁÉÍÓÚÑáéíóúñ0-9]/.test(x))
    .slice(0, 2)
    .map((x) => x[0].toUpperCase())
    .join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},55%,42%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360},60%,22%)"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/><text x="50%" y="56%" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="${Math.round(Math.min(w, h) * 0.34)}" fill="rgba(255,255,255,.85)">${initials}</text></svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

// ───────────────────────────── Spotify ─────────────────────────────

type Artist = { name: string; genre: string; albums: { name: string; tracks: string[] }[]; w: number; from: number; past?: { first: string; lastBefore?: string } }

const ARTISTS: Artist[] = [
  { name: 'Los Satélites', genre: 'indie español', w: 14, from: -400, past: { first: '2019-03-14T19:20:00Z' }, albums: [
    { name: 'Órbita baja', tracks: ['Luz de neón', 'Gravedad cero', 'Antenas', 'Domingo eterno'] },
    { name: 'Señales', tracks: ['Radio pirata', 'Frecuencia', 'Volver a casa'] },
  ] },
  { name: 'Marea Alta', genre: 'pop rock', w: 11, from: -400, past: { first: '2018-07-02T10:00:00Z' }, albums: [
    { name: 'Puerto', tracks: ['Faro del norte', 'Sal en la piel', 'Rompeolas', 'Bajamar'] },
  ] },
  { name: 'Nora Vega', genre: 'pop', w: 10, from: -400, past: { first: '2021-01-20T09:00:00Z' }, albums: [
    { name: 'Cristal', tracks: ['Mil colores', 'Despacio', 'Ventanas', 'Primavera rota'] },
    { name: 'Nocturna', tracks: ['Luna de agosto', 'Insomnio'] },
  ] },
  { name: 'Cuarto Creciente', genre: 'indie folk', w: 8, from: -400, past: { first: '2020-05-11T21:00:00Z' }, albums: [
    { name: 'Raíces', tracks: ['Olivo', 'Camino de tierra', 'Hoguera'] },
  ] },
  { name: 'Delta Blue', genre: 'jazz', w: 7, from: -400, past: { first: '2017-11-03T22:00:00Z' }, albums: [
    { name: 'Late Session', tracks: ['Blue Hour', 'Smoke Rings', 'Rain on Fifth', 'Low Lights'] },
  ] },
  { name: 'Kilómetro Cero', genre: 'rock alternativo', w: 7, from: -400, past: { first: '2016-09-01T18:00:00Z' }, albums: [
    { name: 'Asfalto', tracks: ['Carretera', 'Motor', 'Estación de servicio'] },
  ] },
  { name: 'Aurora Synth', genre: 'synthwave', w: 9, from: -400, past: { first: '2022-02-14T23:00:00Z' }, albums: [
    { name: 'Neon Drive', tracks: ['Midnight Grid', 'Chrome Hearts', 'Sunset Boulevard', 'Pulse'] },
  ] },
  { name: 'Lola Brisa', genre: 'flamenco pop', w: 6, from: -400, past: { first: '2020-08-08T12:00:00Z' }, albums: [
    { name: 'Levante', tracks: ['Abanico', 'Soleá de mar', 'Tarifa'] },
  ] },
  { name: 'The Paper Kites Club', genre: 'indie pop', w: 6, from: -400, past: { first: '2019-12-24T20:00:00Z' }, albums: [
    { name: 'Origami', tracks: ['Folded', 'Paper Moon', 'Kites in June'] },
  ] },
  { name: 'Bosque Lento', genre: 'lo-fi', w: 10, from: -400, past: { first: '2021-10-10T08:00:00Z' }, albums: [
    { name: 'Para estudiar', tracks: ['Musgo', 'Café frío', 'Lluvia en el cristal', 'Página 42', 'Hojas'] },
  ] },
  { name: 'Hermanos Ríos', genre: 'cumbia', w: 4, from: -400, past: { first: '2018-06-21T21:00:00Z' }, albums: [
    { name: 'Verbena', tracks: ['Fiesta en el patio', 'Bailando sola'] },
  ] },
  { name: 'Clara Montes', genre: 'cantautora', w: 5, from: -400, past: { first: '2017-04-05T19:00:00Z' }, albums: [
    { name: 'Cartas', tracks: ['Querida tú', 'Remitente', 'Sello de agua'] },
  ] },
  { name: 'Orquesta Mínima', genre: 'clásica moderna', w: 5, from: -400, past: { first: '2022-09-01T07:00:00Z' }, albums: [
    { name: 'Estudios para piano', tracks: ['Estudio nº 1', 'Estudio nº 4', 'Nocturno breve'] },
  ] },
  { name: 'Pulso Urbano', genre: 'hip hop', w: 5, from: -400, past: { first: '2020-02-29T17:00:00Z' }, albums: [
    { name: 'Barrio', tracks: ['Azotea', 'Línea 5', 'Persianas'] },
  ] },
  { name: 'Valle Eléctrico', genre: 'electrónica', w: 6, from: -400, past: { first: '2021-06-15T23:30:00Z' }, albums: [
    { name: 'Turbinas', tracks: ['Viento sur', 'Voltio', 'Subestación'] },
  ] },
  { name: 'Mar de Fondo', genre: 'post-rock', w: 3, from: -400, past: { first: '2016-01-12T22:00:00Z' }, albums: [
    { name: 'Corrientes', tracks: ['Abisal', 'Deriva'] },
  ] },
  // Descubrimientos recientes (primera vez en la vida dentro del periodo).
  { name: 'Selva Roja', genre: 'indie rock', w: 9, from: -24, albums: [{ name: 'Trópico', tracks: ['Calor', 'Liana', 'Tormenta seca'] }] },
  { name: 'Iris Calma', genre: 'dream pop', w: 6, from: -16, albums: [{ name: 'Niebla', tracks: ['Velo', 'Sueño ligero', 'Vapor'] }] },
  { name: 'Los Faroles', genre: 'rumba', w: 4, from: -9, albums: [{ name: 'Callejón', tracks: ['Farolillo', 'Palmas'] }] },
  // Reencuentros: no sonaban desde hace años.
  { name: 'Tierra Firme', genre: 'rock', w: 5, from: -22, past: { first: '2015-05-01T18:00:00Z', lastBefore: '2021-11-03T19:12:00Z' }, albums: [
    { name: 'Cimientos', tracks: ['Roca', 'Ladera', 'Muro de piedra'] },
  ] },
  { name: 'Brisa de Abril', genre: 'pop', w: 3, from: -18, past: { first: '2014-04-10T10:00:00Z', lastBefore: '2020-06-18T08:40:00Z' }, albums: [
    { name: 'Floreciendo', tracks: ['Almendro', 'Lluvia de abril'] },
  ] },
]

type Play = { played_at: string; track_id: string | null; track: string; artist: string; album: string | null; duration_ms: number | null; ms_played: number | null; context: string | null; source: 'api' | 'import' }

const SP_DAYS = 400
const SP_API_DAYS = 12 // los últimos días llegan por la sync (sin ms_played)

function buildSpotify(): Play[] {
  const r = rng(101)
  const trackDur = new Map<string, number>()
  const plays: Play[] = []
  let lastEnd = 0
  const push = (offset: number, startMin: number, n: number, mood?: string[]) => {
    let t = ts(offset, startMin)
    if (t < lastEnd) t = lastEnd + 20_000
    for (let i = 0; i < n; i++) {
      const pool = ARTISTS.filter((a) => a.from <= offset && (!mood || mood.includes(a.genre)))
      const list = pool.length ? pool : ARTISTS.filter((a) => a.from <= offset)
      const a = weighted(r, list, list.map((x) => x.w))
      const al = pick(r, a.albums)
      const tr = pick(r, al.tracks)
      const key = `${a.name}|${tr}`
      if (!trackDur.has(key)) trackDur.set(key, randInt(r, 150, 290) * 1000)
      const dur = trackDur.get(key)!
      const skip = r() < 0.08
      const played = skip ? randInt(r, 6, 28) * 1000 : r() < 0.9 ? dur : Math.round(dur * (0.5 + r() * 0.4))
      t += played
      if (t > Date.now()) return
      const api = offset > -SP_API_DAYS
      plays.push({
        played_at: iso(t + randInt(r, 0, 999)),
        track_id: 'trk' + Math.abs(hash(key)).toString(36),
        track: tr,
        artist: a.name,
        album: al.name,
        duration_ms: dur,
        ms_played: api ? null : played,
        context: r() < 0.5 ? 'playlist' : 'album',
        source: api ? 'api' : 'import',
      })
      t += randInt(r, 1, 8) * 1000
      lastEnd = t
    }
  }
  for (let off = -SP_DAYS; off <= 0; off++) {
    const we = isWeekend(off)
    // Algo de estacionalidad para que los meses no sean idénticos.
    const season = 0.75 + 0.35 * Math.sin((off / 365) * Math.PI * 2 + 1)
    if (r() < 0.07) continue // días sin música
    if (!we && r() < 0.85) push(off, 7 * 60 + 50 + randInt(r, 0, 25), Math.round(randInt(r, 6, 11) * season)) // trayecto
    if (!we && r() < 0.6) push(off, 10 * 60 + randInt(r, 0, 90), Math.round(randInt(r, 5, 14) * season), ['lo-fi', 'jazz', 'clásica moderna', 'synthwave'])
    if (r() < 0.45) push(off, 16 * 60 + randInt(r, 0, 120), Math.round(randInt(r, 4, 10) * season))
    if (r() < (we ? 0.8 : 0.55)) push(off, 20 * 60 + randInt(r, 0, 120), Math.round(randInt(r, 5, 14) * season))
    if (r() < (we ? 0.15 : 0.04)) push(off, 23 * 60 + 30 + randInt(r, 0, 50), randInt(r, 2, 6))
    if (we && r() < 0.6) push(off, 11 * 60 + randInt(r, 0, 120), randInt(r, 8, 18))
  }
  // Un día "en bucle" con la misma canción.
  return plays
}

function hash(s: string): number {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return h
}

const SPOTIFY = buildSpotify()
const playMs = (p: Play) => p.ms_played ?? p.duration_ms ?? 0

function artistHistory(args: Record<string, unknown>): Row[] {
  const from = Date.parse(String(args.p_from))
  const to = Date.parse(String(args.p_to))
  const m = new Map<string, { first: number; lastBefore: number | null; total: number; inMs: number }>()
  for (const p of SPOTIFY) {
    const t = Date.parse(p.played_at)
    const s = m.get(p.artist) ?? { first: t, lastBefore: null, total: 0, inMs: 0 }
    s.first = Math.min(s.first, t)
    s.total += playMs(p)
    if (t < from) s.lastBefore = Math.max(s.lastBefore ?? 0, t)
    else if (t < to) s.inMs += playMs(p)
    m.set(p.artist, s)
  }
  const out: Row[] = []
  for (const [name, s] of m) {
    if (!s.inMs) continue
    const a = ARTISTS.find((x) => x.name === name)
    const first = a?.past ? Math.min(s.first, Date.parse(a.past.first)) : s.first
    const lastBefore = s.lastBefore ?? (a?.past ? Date.parse(a.past.lastBefore ?? a.past.first) : null)
    out.push({
      artist: name,
      first_at: iso(first),
      last_before: lastBefore ? iso(lastBefore) : null,
      total_ms: s.total + (a?.past ? 40 * 3600_000 : 0),
      in_ms: s.inMs,
    })
  }
  return out
}

function sameWindow(args: Record<string, unknown>): Row[] {
  const from = String(args.p_from)
  const to = String(args.p_to)
  const days = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1)
  const r = rng(days * 7 + 3)
  const rows: Row[] = []
  const tops: [string, string][] = [
    ['Marea Alta', 'Faro del norte · Marea Alta'],
    ['Kilómetro Cero', 'Carretera · Kilómetro Cero'],
    ['Clara Montes', 'Querida tú · Clara Montes'],
    ['Mar de Fondo', 'Abisal · Mar de Fondo'],
    ['Delta Blue', 'Blue Hour · Delta Blue'],
  ]
  for (let y = 1; y <= 5; y++) {
    const perDayMin = (95 - y * 12) * (0.75 + r() * 0.5)
    rows.push({ years_ago: y, ms: Math.round(perDayMin * days * MIN), plays: Math.round((perDayMin * days) / 3.4), top_artist: tops[y - 1][0], top_track: tops[y - 1][1] })
  }
  return rows
}

const spotifyTop = () => {
  const ranked = [...ARTISTS].sort((a, b) => b.w - a.w)
  return {
    artists: ranked.slice(0, 10).map((a, i) => ({ name: a.name, image: svgCover(a.name, (i * 37) % 360), genres: [a.genre] })),
    tracks: ranked.slice(0, 10).map((a, i) => ({ name: a.albums[0].tracks[i % a.albums[0].tracks.length], artist: a.name, image: svgCover(a.albums[0].name, (i * 53 + 20) % 360) })),
  }
}

const spotifyApi: ApiHandler = (url) => {
  const op = url.searchParams.get('op')
  if (op === 'status') return { configured: true, connected: true, display_name: DEMO_USER.name, last_sync_at: iso(Date.now() - 12 * MIN) }
  if (op === 'sync') return { added: 0 }
  if (op === 'top') return spotifyTop()
  return { ok: true }
}

// ───────────────────────────── YouTube ─────────────────────────────

type Channel = { name: string; cat: number; dur: [number, number]; w: number; titles: string[]; shorts?: boolean }
const CHANNELS: Channel[] = [
  { name: 'Ciencia Fácil', cat: 28, dur: [480, 1200], w: 10, titles: ['¿Por qué el cielo es azul?', 'El misterio de los agujeros negros', 'Así funciona tu cerebro al dormir', 'La física de una pompa de jabón', '5 experimentos para hacer en casa', 'Cómo se forma un huracán'] },
  { name: 'Cocina en 10 minutos', cat: 26, dur: [420, 780], w: 9, titles: ['Tortilla de patatas perfecta', 'Pasta cremosa sin nata', 'Cena rápida con 3 ingredientes', 'Bizcocho de yogur en taza', 'Lentejas exprés', 'Salsa de tomate casera'] },
  { name: 'Pixel Retro', cat: 20, dur: [900, 2400], w: 8, titles: ['Los 10 mejores juegos de 16 bits', 'Restaurando una consola de 1994', 'Speedrun comentado: Pixel Farm', 'Historia de los plataformas', 'Probando mandos baratos'] },
  { name: 'Ruta Lenta', cat: 19, dur: [700, 1500], w: 6, titles: ['Una semana en los Picos de Europa', 'Tren nocturno a Lisboa', 'Pueblos con encanto de Teruel', 'Mochila de 7 kilos: qué llevo', 'Camino del Norte, etapa 3'] },
  { name: 'Finanzas Claras', cat: 27, dur: [600, 1100], w: 5, titles: ['Cómo hacer un presupuesto que funcione', 'Fondo de emergencia: cuánto y dónde', 'La regla 50/30/20 explicada', 'Errores al pedir una hipoteca'] },
  { name: 'Tecno Sin Humo', cat: 28, dur: [540, 960], w: 8, titles: ['¿Merece la pena el portátil más barato?', 'Configurando mi escritorio minimalista', 'Auriculares de 30 € vs 300 €', 'Mi app de notas favorita', 'Cómo hago copias de seguridad'] },
  { name: 'Entreno en Casa', cat: 17, dur: [600, 1800], w: 6, titles: ['Rutina de 20 minutos sin material', 'Movilidad para corredores', 'Core en 10 minutos', 'Estiramientos antes de dormir'] },
  { name: 'Historia en Viñetas', cat: 27, dur: [900, 1800], w: 5, titles: ['La caída de Constantinopla', 'Los fenicios en 15 minutos', 'El año sin verano', 'Cómo vivía un romano normal'] },
  { name: 'Risas en Serie', cat: 23, dur: [30, 170], w: 9, shorts: true, titles: ['Cuando tu gato te juzga', 'Lunes en la oficina', 'Mi abuela y el WiFi', 'Intentando montar un mueble', 'El vecino del quinto'] },
  { name: 'Datos Rápidos', cat: 27, dur: [25, 60], w: 7, shorts: true, titles: ['¿Sabías esto del pulpo?', 'El país más pequeño del mundo', 'Un dato que no sabías', 'Por qué bostezamos'] },
  { name: 'Noticias en 5', cat: 25, dur: [300, 420], w: 5, titles: ['Resumen de la semana', 'Lo más importante de hoy', 'Claves del día'] },
  { name: 'Taller del Abuelo', cat: 26, dur: [800, 1500], w: 4, titles: ['Restaurando una silla antigua', 'Cómo afilar un cuchillo', 'Banco de trabajo con palés'] },
  { name: 'Astro Noches', cat: 28, dur: [1200, 2700], w: 4, titles: ['Guía del cielo de invierno', 'Fotografiando la Vía Láctea', 'Telescopio para principiantes'] },
  { name: 'Lofi Estudio', cat: 10, dur: [3600, 7200], w: 2, titles: ['2 horas de música para concentrarse', 'Lluvia y piano para estudiar'] },
]

type Watch = { watched_at: string; video_id: string; title: string | null; channel: string | null; music: boolean }
const YT_DAYS = 200

function vidId(r: () => number): string {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
  let s = ''
  for (let i = 0; i < 11; i++) s += abc[Math.floor(r() * 64)]
  return s
}

function buildYoutube(): { watches: Watch[]; videos: Row[] } {
  const r = rng(202)
  const watches: Watch[] = []
  const videos = new Map<string, Row>()
  const newVideo = (c: Channel): { id: string; dur: number; title: string } => {
    const id = vidId(r)
    const dur = randInt(r, c.dur[0], c.dur[1])
    const title = pick(r, c.titles) + (r() < 0.4 ? ` (parte ${randInt(r, 2, 4)})` : '')
    videos.set(id, { user_id: DEMO_USER.id, video_id: id, duration_s: dur, category_id: c.cat, fetched_at: iso(Date.now() - DAY_MS) })
    return { id, dur, title }
  }
  const session = (offset: number, startMin: number, n: number, shortsBias = 0) => {
    let t = ts(offset, startMin)
    for (let i = 0; i < n; i++) {
      const pool = CHANNELS.filter((c) => (shortsBias ? (r() < shortsBias ? c.shorts : true) : !c.shorts || r() < 0.3))
      const c = weighted(r, pool, pool.map((x) => x.w))
      const v = newVideo(c)
      if (t > Date.now() - 30 * MIN) return
      watches.push({ watched_at: iso(t), video_id: v.id, title: v.title, channel: c.name, music: false })
      const watched = r() < 0.75 ? v.dur : v.dur * (0.3 + r() * 0.5)
      t += watched * 1000 + randInt(r, 5, 90) * 1000
    }
  }
  for (let off = -YT_DAYS; off <= 0; off++) {
    const we = isWeekend(off)
    // Último mes algo menos de YouTube que el anterior (la comparativa baja: buena señal).
    const trend = off > -32 ? 0.85 : 1
    if (r() < 0.05) continue
    if (r() < 0.5) session(off, 7 * 60 + 30 + randInt(r, 0, 40), randInt(r, 1, 3), 0.6)
    if (r() < 0.55) session(off, 14 * 60 + randInt(r, 0, 60), Math.round(randInt(r, 2, 6) * trend), 0.7)
    if (r() < (we ? 0.85 : 0.75)) session(off, 21 * 60 + randInt(r, 0, 90), Math.round(randInt(r, 2, 6) * trend))
    if (we && r() < 0.6) session(off, 11 * 60 + randInt(r, 0, 120), randInt(r, 2, 5))
    if (r() < (we ? 0.12 : 0.03)) session(off, 24 * 60 + randInt(r, 0, 40), randInt(r, 1, 4), 0.8)
    // YouTube Music: se cuenta aparte.
    if (r() < 0.2) {
      const t = ts(off, 9 * 60 + randInt(r, 0, 600))
      if (t < Date.now()) watches.push({ watched_at: iso(t), video_id: vidId(r), title: 'Bosque Lento - Musgo', channel: 'Bosque Lento - Topic', music: true })
    }
  }
  watches.sort((a, b) => a.watched_at.localeCompare(b.watched_at))
  return { watches, videos: [...videos.values()] }
}

const YT = buildYoutube()

// ───────────────────────────── Netflix ─────────────────────────────

type Show = { name: string; seasons: { label: string; eps: string[] }[]; len: [number, number] }
const SHOWS: Show[] = [
  { name: 'La Casa del Faro', len: [44, 56], seasons: [
    { label: 'Temporada 1', eps: ['La tormenta', 'El farero', 'Mensajes en la arena', 'Niebla', 'Bajamar', 'La carta', 'Luz apagada', 'El naufragio'] },
    { label: 'Temporada 2', eps: ['El regreso', 'Corrientes', 'La isla', 'Señales', 'El guardián', 'Mar de fondo', 'Marea roja', 'El último faro'] },
  ] },
  { name: 'Distrito Norte', len: [48, 60], seasons: [
    { label: 'Temporada 1', eps: ['Piloto', 'Coartada', 'El testigo', 'Sin rastro', 'La redada', 'Doble juego', 'Expediente 12', 'Cierre'] },
    { label: 'Temporada 2', eps: ['Nuevo caso', 'Infiltrada', 'El topo', 'Frontera', 'Persecución', 'Juicio'] },
  ] },
  { name: 'Cocina de Barrio', len: [28, 35], seasons: [
    { label: 'Temporada 1', eps: ['El primer servicio', 'Croquetas', 'La crítica', 'Menú del día', 'Boda', 'Cierre de cocina'] },
  ] },
  { name: 'Órbita', len: [50, 62], seasons: [
    { label: 'Temporada 1', eps: ['Lanzamiento', 'Ingravidez', 'La sonda', 'Silencio de radio', 'Eclipse', 'Reentrada'] },
    { label: 'Temporada 2', eps: ['Marte', 'Polvo rojo', 'La colonia', 'Tormenta solar', 'Regreso'] },
  ] },
  { name: 'Los Herederos', len: [45, 55], seasons: [
    { label: 'Temporada 1', eps: ['El testamento', 'La finca', 'Secretos de familia', 'La subasta', 'Herencia', 'El retrato', 'Vendimia', 'Despedida'] },
  ] },
  { name: 'Pequeños Detectives', len: [22, 26], seasons: [
    { label: 'Temporada 1', eps: ['El caso del gato', 'La bici perdida', 'El tesoro del parque', 'Misterio en el cole', 'La nota secreta', 'El fantasma del desván', 'Vacaciones', 'El último caso'] },
  ] },
  { name: 'Ciudad de Cristal', len: [40, 52], seasons: [
    { label: 'Serie limitada', eps: ['Reflejos', 'Grietas', 'La torre', 'Vértigo', 'Añicos', 'Transparente'] },
  ] },
  { name: 'Planeta Salvaje', len: [48, 52], seasons: [
    { label: 'Temporada 1', eps: ['Océanos', 'Desiertos', 'Selvas', 'Montañas', 'Polos', 'Ciudades'] },
  ] },
]
const MOVIES = ['El último tren', 'Verano en Cádiz', 'La gran evasión de los Pérez', 'Horizonte rojo', 'Medianoche en el museo', 'Tres días en Lisboa', 'El jardín secreto de Ana', 'Código Ártico', 'La vuelta al cole', 'Sombras del sur', 'Operación Paella', 'El guardián del bosque', 'Nieve en abril', 'Doble o nada', 'Viaje al centro del barrio', 'La última función', 'Dragones de papel', 'Marte puede esperar']

type View = { started_at: string; timed: boolean; duration_s: number; title: string; show: string | null; profile: string; device: string; country: string; bookmark_s: number }
type Ev = { kind: string; at: string; title: string; profile: string; data: Record<string, unknown> }
const NF_DAYS = 820

function buildNetflix(): { views: View[]; events: Ev[] } {
  const r = rng(303)
  const views: View[] = []
  const events: Ev[] = []
  const queue = [...SHOWS].map((s) => ({ s, si: 0, ei: 0 }))
  let cur = 0
  const devices = ['Smart TV', 'Smart TV', 'Smart TV', 'iPhone', 'Navegador (Chrome)', 'iPad']
  let movieI = 0
  for (let off = -NF_DAYS; off <= -2; off++) {
    const we = isWeekend(off)
    // Rachas: semanas de maratón y semanas tranquilas.
    const phase = Math.sin(off / 9) + Math.sin(off / 23)
    const p = (we ? 0.55 : 0.32) + phase * 0.12
    if (r() > p) continue
    let t = ts(off, (we ? 17 * 60 : 21 * 60) + randInt(r, 0, 120))
    const device = pick(r, devices)
    if (r() < 0.16) {
      const title = MOVIES[movieI++ % MOVIES.length]
      const dur = randInt(r, 88, 128) * 60
      views.push({ started_at: iso(t), timed: true, duration_s: dur, title, show: null, profile: DEMO_USER.name, device, country: 'ES', bookmark_s: dur })
      if (r() < 0.5) events.push({ kind: 'rating', at: iso(t + dur * 1000 + 60_000), title, profile: DEMO_USER.name, data: { thumbs: r() < 0.8 ? 2 : 1 } })
      continue
    }
    const n = we ? randInt(r, 1, 5) : randInt(r, 1, 3)
    for (let k = 0; k < n; k++) {
      const q = queue[cur % queue.length]
      const season = q.s.seasons[q.si]
      const ep = season.eps[q.ei]
      const dur = randInt(r, q.s.len[0], q.s.len[1]) * 60
      const watched = r() < 0.9 ? dur : Math.round(dur * 0.5)
      const title = `${q.s.name}: ${season.label}: ${ep} (episodio ${q.ei + 1})`
      views.push({ started_at: iso(t), timed: true, duration_s: watched, title, show: q.s.name, profile: DEMO_USER.name, device, country: 'ES', bookmark_s: watched })
      events.push({ kind: 'playback', at: iso(t), title, profile: DEMO_USER.name, data: { s: watched, pauses: randInt(r, 0, 3), paused_s: randInt(r, 0, 300), fwd: randInt(r, 0, 2), back: randInt(r, 0, 2), intro: r() < 0.6 ? 1 : 0 } })
      t += watched * 1000 + randInt(r, 1, 6) * MIN
      q.ei++
      if (q.ei >= season.eps.length) {
        q.ei = 0
        q.si++
        if (q.si >= q.s.seasons.length) {
          q.si = 0
          cur++
        } else if (r() < 0.5) cur++
      }
      if (new Date(t).getHours() >= 2 && new Date(t).getHours() < 12) break
    }
  }
  // Búsquedas, avances y navegación del último año.
  const queries = ['faro', 'distrito', 'documental', 'comedia', 'orbita', 'peli navidad', 'serie corta', 'herederos', 'cocina']
  for (let i = 0; i < 70; i++) {
    const off = -randInt(r, 2, 360)
    const at = iso(ts(off, 20 * 60 + randInt(r, 0, 180)))
    const roll = r()
    if (roll < 0.35) events.push({ kind: 'search', at, title: pick(r, SHOWS).name, profile: DEMO_USER.name, data: { q: pick(r, queries), action: pick(r, ['select', 'play', 'add'] as const) } })
    else if (roll < 0.7) events.push({ kind: 'promo', at, title: pick(r, MOVIES), profile: DEMO_USER.name, data: { s: randInt(r, 5, 90), auto: r() < 0.8 } })
    else events.push({ kind: 'nav', at, title: '', profile: DEMO_USER.name, data: { end: at, clicks: randInt(r, 3, 40), plays: r() < 0.8 ? 1 : 0, decide_s: r() < 0.8 ? randInt(r, 20, 600) : null } })
  }
  for (const m of MOVIES.slice(-5)) events.push({ kind: 'list', at: iso(ts(-randInt(r, 3, 60), 22 * 60)), title: m, profile: DEMO_USER.name, data: {} })
  views.sort((a, b) => a.started_at.localeCompare(b.started_at))
  events.sort((a, b) => a.at.localeCompare(b.at))
  return { views, events }
}

const NF = buildNetflix()

// ───────────────────────────── Steam ─────────────────────────────

type Game = { appid: number; name: string; forever: number; w: number; recent: boolean }
const GAMES: Game[] = [
  { appid: 910001, name: 'Star Haulers', forever: 312 * 60, w: 10, recent: true },
  { appid: 910002, name: 'Pixel Farm', forever: 188 * 60, w: 7, recent: true },
  { appid: 910003, name: 'Dungeon Lanterns', forever: 96 * 60, w: 5, recent: true },
  { appid: 910004, name: 'Rally Horizonte', forever: 74 * 60, w: 3, recent: true },
  { appid: 910005, name: 'Mini Metrópolis', forever: 141 * 60, w: 3, recent: true },
  { appid: 910006, name: 'Ecos del Abismo', forever: 52 * 60, w: 2, recent: true },
  { appid: 910007, name: 'Tactics of the Tide', forever: 228 * 60, w: 0, recent: false },
  { appid: 910008, name: 'Puzzle Garden', forever: 18 * 60, w: 1, recent: true },
  { appid: 910009, name: 'Neon Runner 2084', forever: 41 * 60, w: 0, recent: false },
  { appid: 910010, name: 'Castillos y Coronas', forever: 167 * 60, w: 0, recent: false },
  { appid: 910011, name: 'Orbital Golf', forever: 9 * 60, w: 0, recent: false },
  { appid: 910012, name: 'La Cripta Olvidada', forever: 33 * 60, w: 0, recent: false },
  { appid: 910013, name: 'Space Cargo Simulator', forever: 61 * 60, w: 0, recent: false },
  { appid: 910014, name: 'Granja de Robots', forever: 4 * 60, w: 0, recent: false },
  { appid: 910015, name: 'Velocity Kart', forever: 27 * 60, w: 0, recent: false },
  { appid: 910016, name: 'Bosque de Faroles', forever: 0, w: 0, recent: false },
  { appid: 910017, name: 'Hollow Tides', forever: 0, w: 0, recent: false },
  { appid: 910018, name: 'Ciudad Vertical', forever: 0, w: 0, recent: false },
  { appid: 910019, name: 'Quest for the Crown', forever: 12 * 60, w: 0, recent: false },
  { appid: 910020, name: 'Deep Sea Diver', forever: 0, w: 0, recent: false },
  { appid: 910021, name: 'Battle Chess Arena', forever: 85, w: 0, recent: false },
  { appid: 910022, name: 'Aldea Pixel', forever: 0, w: 0, recent: false },
]

type Playtime = { appid: number; at: string; minutes: number }
const ST_DAYS = 370

function buildSteam(): { rows: Playtime[]; games: Row[] } {
  const r = rng(404)
  const rows: Playtime[] = []
  const active = GAMES.filter((g) => g.w > 0)
  const last = new Map<number, number>()
  for (let off = -ST_DAYS; off <= 0; off++) {
    const we = isWeekend(off)
    if (r() > (we ? 0.75 : 0.42)) continue
    const nSessions = we && r() < 0.5 ? 2 : 1
    for (let s = 0; s < nSessions; s++) {
      const g = weighted(r, active, active.map((x) => x.w))
      const startMin = s === 0 && we ? 11 * 60 + randInt(r, 0, 180) : 20 * 60 + randInt(r, 0, 150)
      let len = randInt(r, 30, we ? 210 : 140)
      // Filas como las de la sync horaria: minutos jugados antes de cada hora en punto.
      let t = ts(off, startMin)
      while (len > 0) {
        const next = new Date(t)
        next.setMinutes(0, 0, 0)
        next.setHours(next.getHours() + 1)
        const chunk = Math.min(len, Math.round((next.getTime() - t) / MIN))
        if (next.getTime() > Date.now()) break
        if (chunk > 0) rows.push({ appid: g.appid, at: iso(next.getTime() + randInt(r, 0, 50) * 1000), minutes: chunk })
        last.set(g.appid, next.getTime())
        len -= chunk
        t = next.getTime()
      }
    }
  }
  rows.sort((a, b) => a.at.localeCompare(b.at))
  const twoW = Date.now() - 14 * DAY_MS
  const games = GAMES.map((g, i) => {
    const recentMin = rows.filter((x) => x.appid === g.appid && Date.parse(x.at) >= twoW).reduce((a, x) => a + x.minutes, 0)
    const lp = last.get(g.appid) ?? (g.forever ? Date.now() - (200 + i * 40) * DAY_MS : null)
    return {
      appid: g.appid,
      name: g.name,
      playtime_forever: g.forever,
      playtime_2weeks: recentMin,
      img_icon_url: 'demo' + g.appid.toString(16),
      last_played: lp ? iso(lp) : null,
      manual: false,
    }
  })
  return { rows, games }
}

const STEAM = buildSteam()

const steamApi: ApiHandler = (url) => {
  const op = url.searchParams.get('op')
  if (op === 'status')
    return { configured: true, connected: true, verified: true, persona: 'lucia_plays', avatar: null, last_sync_at: iso(Date.now() - 6 * MIN), now_playing: null }
  if (op === 'sync') return { minutes: 0 }
  if (op === 'search') return { items: [] }
  return { ok: true }
}

// ───────────────────────────── Libros ─────────────────────────────

type B = { title: string; author: string; pages: number; status: 'reading' | 'read' | 'want' | 'abandoned'; finished?: number; days?: number; rating?: number; current?: number; note?: string }
const BOOKS: B[] = [
  { title: 'La Regenta', author: 'Leopoldo Alas «Clarín»', pages: 864, status: 'reading', current: 512, days: 40 },
  { title: 'El jardín de las horas lentas', author: 'Inés Albarrán', pages: 312, status: 'reading', current: 98, days: 9 },
  { title: 'Fortunata y Jacinta', author: 'Benito Pérez Galdós', pages: 1100, status: 'read', finished: -12, days: 58, rating: 5, note: 'Madrid entero en un libro.' },
  { title: 'La sombra del faro', author: 'Marta Escudero', pages: 288, status: 'read', finished: -31, days: 10, rating: 4 },
  { title: 'Niebla', author: 'Miguel de Unamuno', pages: 256, status: 'read', finished: -44, days: 8, rating: 4 },
  { title: 'Cuentos de la Alhambra', author: 'Washington Irving', pages: 340, status: 'read', finished: -60, days: 12, rating: 4 },
  { title: 'Algoritmos para la vida cotidiana', author: 'Javier Lumbreras', pages: 400, status: 'read', finished: -78, days: 18, rating: 5 },
  { title: 'Platero y yo', author: 'Juan Ramón Jiménez', pages: 184, status: 'read', finished: -90, days: 5, rating: 5 },
  { title: 'El cartógrafo de nubes', author: 'Daniel Ortuño', pages: 356, status: 'read', finished: -104, days: 13, rating: 3 },
  { title: 'Marianela', author: 'Benito Pérez Galdós', pages: 240, status: 'read', finished: -118, days: 7, rating: 4 },
  { title: 'Rimas y leyendas', author: 'Gustavo Adolfo Bécquer', pages: 296, status: 'read', finished: -135, days: 11, rating: 4 },
  { title: 'Hábitos de montaña', author: 'Lucía Ferrer', pages: 220, status: 'read', finished: -150, days: 6, rating: 3 },
  { title: 'Don Quijote de la Mancha', author: 'Miguel de Cervantes', pages: 1250, status: 'read', finished: -175, days: 70, rating: 5, note: 'Por fin, entero.' },
  { title: 'Pequeña historia del tiempo', author: 'Andrés Saldaña', pages: 210, status: 'read', finished: -190, days: 7, rating: 4 },
  { title: 'Luces de bohemia', author: 'Ramón del Valle-Inclán', pages: 176, status: 'read', finished: -205, days: 4, rating: 4 },
  { title: 'La ciudad sumergida', author: 'Elena Robledo', pages: 432, status: 'read', finished: -222, days: 15, rating: 4 },
  { title: 'Campos de Castilla', author: 'Antonio Machado', pages: 192, status: 'read', finished: -240, days: 6, rating: 5 },
  { title: 'El club de los martes', author: 'Pablo Ibarra', pages: 304, status: 'read', finished: -262, days: 11, rating: 3 },
  { title: 'Doña Perfecta', author: 'Benito Pérez Galdós', pages: 280, status: 'read', finished: -280, days: 9, rating: 4 },
  { title: 'Manual del jardinero urbano', author: 'Sara Quintana', pages: 168, status: 'read', finished: -300, days: 5, rating: 3 },
  { title: 'La vida es sueño', author: 'Pedro Calderón de la Barca', pages: 160, status: 'read', finished: -318, days: 4, rating: 5 },
  { title: 'El lazarillo de Tormes', author: 'Anónimo', pages: 128, status: 'read', finished: -330, days: 3, rating: 4 },
  { title: 'Novelas ejemplares', author: 'Miguel de Cervantes', pages: 420, status: 'read', finished: -126, days: 14, rating: 4 },
  { title: 'El viento entre los pinos', author: 'Rocío Llamas', pages: 236, status: 'read', finished: -212, days: 8, rating: 4 },
  { title: 'La pata de palo y otros cuentos', author: 'José de Espronceda', pages: 140, status: 'read', finished: -250, days: 4, rating: 3 },
  // Años anteriores.
  { title: 'Pepita Jiménez', author: 'Juan Valera', pages: 232, status: 'read', finished: -380, days: 8, rating: 3 },
  { title: 'La Celestina', author: 'Fernando de Rojas', pages: 320, status: 'read', finished: -420, days: 12, rating: 4 },
  { title: 'Trafalgar', author: 'Benito Pérez Galdós', pages: 248, status: 'read', finished: -470, days: 9, rating: 4 },
  { title: 'Cuaderno de bitácora', author: 'Tomás Herrera', pages: 270, status: 'read', finished: -520, days: 10, rating: 3 },
  { title: 'Bodas de sangre', author: 'Federico García Lorca', pages: 144, status: 'read', finished: -610, days: 3, rating: 5 },
  { title: 'Tristana', author: 'Benito Pérez Galdós', pages: 230, status: 'read', finished: -700, days: 9, rating: 4 },
  { title: 'El sí de las niñas', author: 'Leandro Fernández de Moratín', pages: 150, status: 'read', finished: -760, days: 4, rating: 3 },
  // Pendientes y abandonado.
  { title: 'Episodios nacionales: Zaragoza', author: 'Benito Pérez Galdós', pages: 260, status: 'want' },
  { title: 'El mar en calma', author: 'Irene Castells', pages: 344, status: 'want' },
  { title: 'Sonata de otoño', author: 'Ramón del Valle-Inclán', pages: 160, status: 'want' },
  { title: 'Las cosas que no se dicen', author: 'Hugo Marín', pages: 288, status: 'want' },
  { title: 'Crónica de un invierno largo', author: 'Ana Belmonte', pages: 512, status: 'abandoned', current: 140, days: 20 },
]

function buildBooks(): { books: Row[]; progress: Row[] } {
  const r = rng(505)
  const books: Row[] = []
  const progress: Row[] = []
  BOOKS.forEach((b, i) => {
    const id = `00000000-0000-4000-8000-b00c${String(i).padStart(8, '0')}`
    const end = b.status === 'read' ? (b.finished ?? 0) : b.status === 'reading' ? 0 : -150
    const start = b.days ? end - b.days : null
    const created = start ?? -randInt(r, 5, 200)
    // Registro diario de página para los libros recientes (el ritmo de páginas sale de aquí).
    if (start !== null && end > -400) {
      const target = b.status === 'read' ? b.pages : (b.current ?? 0)
      const n = end - start
      // Ritmo irregular: días flojos, días buenos y alguno sin leer; escalado para acabar en `target`.
      const inc = Array.from({ length: n }, () => (r() < 0.15 ? 0 : 0.4 + r() * 1.2))
      const sum = inc.reduce((a, x) => a + x, 0) || 1
      let acc = 0
      progress.push({ user_id: DEMO_USER.id, book_id: id, date: day(start), page: 0 })
      for (let k = 1; k <= n; k++) {
        acc += inc[k - 1]
        if (!inc[k - 1] && k < n) continue
        progress.push({ user_id: DEMO_USER.id, book_id: id, date: day(start + k), page: k === n ? target : Math.round((target * acc) / sum) })
      }
    }
    books.push({
      id,
      user_id: DEMO_USER.id,
      title: b.title,
      author: b.author,
      cover_url: svgCover(b.title, (i * 47 + 15) % 360, 56, 80),
      ol_key: null,
      pages: b.pages,
      status: b.status,
      current_page: b.status === 'read' ? b.pages : (b.current ?? 0),
      started_on: start !== null ? day(start) : null,
      finished_on: b.status === 'read' ? day(end) : null,
      rating: b.rating ?? null,
      note: b.note ?? null,
      created_at: iso(ts(created, 20 * 60)),
      updated_at: iso(ts(b.status === 'reading' ? (i === 0 ? 0 : -1) : end, 22 * 60)),
    })
  })
  // book_progress tiene un registro por libro y día: se quitan duplicados (el último gana).
  const uniq = new Map<string, Row>()
  for (const p of progress) uniq.set(`${p.book_id}|${p.date}`, p)
  return { books, progress: [...uniq.values()] }
}

const BOOKS_DATA = buildBooks()
const YEAR = new Date().getFullYear()

// ───────────────────────────── Registro ─────────────────────────────

export const tables: Record<string, TableSource> = {
  spotify_plays: SPOTIFY.map((p, i) => ({ id: i + 1, user_id: DEMO_USER.id, ...p })),
  youtube_watches: YT.watches.map((w, i) => ({ id: i + 1, user_id: DEMO_USER.id, ...w })),
  youtube_videos: YT.videos,
  netflix_views: NF.views.map((v, i) => ({ id: i + 1, user_id: DEMO_USER.id, ...v })),
  netflix_events: NF.events.map((e, i) => ({ id: i + 1, user_id: DEMO_USER.id, ...e })),
  steam_games: STEAM.games.map((g) => ({ user_id: DEMO_USER.id, ...g })),
  steam_playtime: STEAM.rows.map((p, i) => ({ id: i + 1, user_id: DEMO_USER.id, ...p })),
  books: BOOKS_DATA.books,
  book_progress: BOOKS_DATA.progress,
  book_goals: [
    { user_id: DEMO_USER.id, year: YEAR, target: 24 },
    { user_id: DEMO_USER.id, year: YEAR - 1, target: 20 },
  ],
}

export const rpcs: Record<string, (args: Record<string, unknown>) => unknown> = {
  spotify_artist_history: artistHistory,
  spotify_same_window: sameWindow,
}

export const api: Record<string, ApiHandler> = {
  spotify: spotifyApi,
  steam: steamApi,
  'ext:openlibrary.org': () => ({ numFound: 0, start: 0, docs: [] }),
}
