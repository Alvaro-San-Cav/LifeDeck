// Resto de la exportación de Netflix (todo lo que no es ViewingActivity) → eventos de UN perfil.
// Corre en el navegador. Solo se leen los archivos de FILES: pagos, IP, correos y dispositivos de la
// cuenta se quedan sin abrir.
import { clip, isoUtc, parseCsv, type MinorView } from './history'
import type { NavData, NetflixEvent, PlaybackData } from './types'

export const VIEWS_FILE = 'viewingactivity.csv'
export const FILES: readonly string[] = [
  VIEWS_FILE,
  'searchhistory.csv',
  'ratings.csv',
  'mylist.csv',
  'indicatedpreferences.csv',
  'playbackrelatedevents.csv',
  'clickstream.csv',
  'messagessentbynetflix.csv',
]

export const baseName = (path: string) => path.split('/').pop()!.toLowerCase()
export const wanted = (path: string) => FILES.includes(baseName(path))

type Row = (name: string) => string

/** Filas del perfil, leídas por nombre de columna. */
function rowsOf(text: string | undefined, profile: string): Row[] {
  if (!text) return []
  const rows = parseCsv(text)
  if (rows.length < 2) return []
  const idx = new Map(rows[0].map((h, i) => [h.trim().toLowerCase(), i]))
  return rows
    .slice(1)
    .map((r): Row => (name) => (r[idx.get(name) ?? -1] ?? '').trim())
    .filter((g) => g('profile name').slice(0, 100) === profile)
}

const dayIso = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d}T12:00:00.000Z` : null)

/** Avances y clips: «Season 1_hook_01_16x9», «Season 1 Clip 8: …», «(Trailer)»… */
const PROMO_NAME = /_hook(_|$)|\bclip ?\d|\bseason \d+ clip\b|\btrailer\b|\bteaser\b|\bclip\d* - primary\b|- CLM \d/i

// ---------- Reproducción ----------

export type Trace = { eventType: string; sessionOffsetMs: number; mediaOffsetMs: number }

/** Pausas y saltos de un visionado. Cada salto llega como paused + reposition + playing: no es una pausa. */
export function playbackOf(traces: readonly Trace[], s: number): PlaybackData {
  const out: PlaybackData = { s, pauses: 0, paused_s: 0, fwd: 0, back: 0, intro: 0 }
  for (let i = 1; i < traces.length; i++) {
    const prev = traces[i - 1]
    const e = traces[i]
    if (e.eventType === 'playing' && prev.eventType === 'paused') {
      const gap = (e.sessionOffsetMs - prev.sessionOffsetMs) / 1000
      if (gap < 2) continue
      out.pauses++
      out.paused_s += Math.min(1800, gap)
    } else if (e.eventType === 'reposition') {
      const jump = (e.mediaOffsetMs - prev.mediaOffsetMs) / 1000
      if (jump >= 60 && jump <= 100) out.intro++
      else if (jump >= 3) out.fwd++
      else if (jump <= -3) out.back++
    }
  }
  out.paused_s = Math.round(out.paused_s)
  return out
}

// ---------- Navegación ----------

const NAV_GAP_MS = 30 * 60_000
const ACCOUNT_PAGE = /^(account|collect|mfa|identification|nmlanding|myprofile|login|signup)/i

/** Clics → aperturas: se separan con 30 min sin clics. */
export function navSessions(clicks: readonly { at: string; level: string }[]): { at: string; data: NavData }[] {
  const xs = clicks.filter((c) => !ACCOUNT_PAGE.test(c.level)).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  const out: { at: string; data: NavData }[] = []
  const seen = new Set<string>()
  for (const c of xs) {
    // Las apps registran cada paso varias veces en el mismo segundo.
    const k = `${c.at}|${c.level}`
    if (seen.has(k)) continue
    seen.add(k)
    const t = Date.parse(c.at)
    let cur = out[out.length - 1]
    if (!cur || t - Date.parse(cur.data.end) > NAV_GAP_MS) {
      cur = { at: c.at, data: { end: c.at, clicks: 0, plays: 0, decide_s: null } }
      out.push(cur)
    }
    cur.data.end = c.at
    cur.data.clicks++
    if (c.level === 'playback') {
      cur.data.plays++
      cur.data.decide_s ??= Math.round((t - Date.parse(cur.at)) / 1000)
    }
  }
  return out
}

// ---------- Todo junto ----------

type ViewRef = { started_at: string; title: string; duration_s: number | null }

/** Eventos del perfil a partir de los archivos (por nombre en minúsculas) y las filas menores de ViewingActivity. */
export function parseExtras(files: ReadonlyMap<string, string>, profile: string, minor: readonly MinorView[], views: readonly ViewRef[]): NetflixEvent[] {
  const out: NetflixEvent[] = []

  for (const m of minor) {
    if (m.profile !== profile) continue
    if (m.promo) out.push({ kind: 'promo', at: m.at, title: m.title, data: { s: m.s, auto: m.auto } })
    // Menos de 2 min sin ser avance: abierto y cerrado. Lo que se reprodujo solo no lo elegiste tú.
    else if (!m.auto) out.push({ kind: 'short', at: m.at, title: m.title, data: { s: m.s } })
  }

  for (const g of rowsOf(files.get('searchhistory.csv'), profile)) {
    const at = isoUtc(g('utc timestamp'))
    const title = clip(g('displayed name'))
    const action = g('action')
    if (!at || !title || PROMO_NAME.test(title) || (action !== 'select' && action !== 'play' && action !== 'add')) continue
    out.push({ kind: 'search', at, title, data: { q: g('query typed').slice(0, 100), action } })
  }

  for (const g of rowsOf(files.get('ratings.csv'), profile)) {
    const at = isoUtc(g('event utc ts'))
    const title = clip(g('title name'))
    if (at && title && g('rating type') === 'thumb') out.push({ kind: 'rating', at, title, data: { thumbs: Number(g('thumbs value')) || 0 } })
  }

  for (const g of rowsOf(files.get('mylist.csv'), profile)) {
    const at = dayIso(g('utc title add date'))
    const title = clip(g('title name'))
    if (at && title) out.push({ kind: 'list', at, title, data: {} })
  }

  for (const g of rowsOf(files.get('indicatedpreferences.csv'), profile)) {
    const at = dayIso(g('event date'))
    const title = clip(g('show'))
    if (at && title) out.push({ kind: 'taste', at, title, data: {} })
  }

  // Los títulos de este archivo van en inglés: se cruza por hora de inicio con los visionados de verdad.
  const byStart = new Map(views.map((v) => [v.started_at, v]))
  for (const g of rowsOf(files.get('playbackrelatedevents.csv'), profile)) {
    const at = isoUtc(g('playback start utc ts'))
    const v = at ? byStart.get(at) : undefined
    if (!at || !v) continue
    try {
      const traces: unknown = JSON.parse(g('playtraces'))
      if (Array.isArray(traces)) out.push({ kind: 'playback', at, title: v.title, data: playbackOf(traces as Trace[], v.duration_s ?? 0) })
    } catch {
      /* fila rota */
    }
  }

  const clicks = rowsOf(files.get('clickstream.csv'), profile).flatMap((g) => {
    const at = isoUtc(g('click utc ts'))
    return at ? [{ at, level: g('navigation level') }] : []
  })
  for (const n of navSessions(clicks)) out.push({ kind: 'nav', at: n.at, title: '', data: n.data })

  for (const g of rowsOf(files.get('messagessentbynetflix.csv'), profile)) {
    const at = isoUtc(g('sent utc ts'))
    if (at) out.push({ kind: 'message', at, title: clip(g('title name')) ?? '', data: { channel: g('channel').slice(0, 30), clicks: Number(g('click cnt')) || 0 } })
  }

  // La tabla no admite dos del mismo tipo, instante y título.
  const seen = new Set<string>()
  return out.filter((e) => {
    const k = `${e.kind}|${e.at}|${e.title}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}
