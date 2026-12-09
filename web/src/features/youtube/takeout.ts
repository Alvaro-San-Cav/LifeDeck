// Parser del historial de YouTube de Google Takeout (watch-history.json). Lógica pura, corre en el navegador:
// el archivo no sale del dispositivo; solo se guardan las reproducciones (id, hora, título, canal).
export type Watch = {
  /** ISO UTC */
  watched_at: string
  video_id: string
  title: string | null
  channel: string | null
  /** Reproducción en YouTube Music (se cuenta aparte: suele ser escucha de fondo). */
  music: boolean
}

export type ParseResult =
  | { ok: true; watches: Watch[]; skipped: { ads: number; other: number }; from: string | null; to: string | null }
  | { ok: false; error: 'html' | 'json' | 'format' }

type Entry = {
  header?: unknown
  title?: unknown
  titleUrl?: unknown
  subtitles?: { name?: unknown }[]
  time?: unknown
  details?: { name?: unknown }[]
}

const ID_RE = /^[A-Za-z0-9_-]{6,20}$/
/** Prefijos de "Has visto …" en los idiomas más probables de la cuenta. */
const TITLE_PREFIXES = ['Has visto ', 'Viste ', 'Watched ', 'Has vist ', 'A regardé ', 'Vous avez regardé ', 'Hai guardato ', 'Assistiu a ', 'Angesehen: ']

/** Id del vídeo desde una URL de YouTube (watch?v=, shorts/, youtu.be/). */
export function videoIdFromUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null
  try {
    const u = new URL(url)
    if (!/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(u.hostname)) return null
    let id: string | null = null
    if (u.pathname === '/watch') id = u.searchParams.get('v')
    else if (u.pathname.startsWith('/shorts/')) id = u.pathname.split('/')[2] ?? null
    else if (u.hostname.endsWith('youtu.be')) id = u.pathname.slice(1)
    return id && ID_RE.test(id) ? id : null
  } catch {
    return null
  }
}

function cleanTitle(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  let t = raw.trim()
  for (const p of TITLE_PREFIXES) {
    if (t.startsWith(p)) {
      t = t.slice(p.length)
      break
    }
  }
  // Vídeos eliminados: el título es la propia URL.
  if (!t || /^https?:\/\//.test(t)) return null
  return t.slice(0, 300)
}

const isAd = (e: Entry) =>
  Array.isArray(e.details) && e.details.some((d) => typeof d?.name === 'string' && /google ads|anuncios de google|anuncio/i.test(d.name))

/** Lee el texto de watch-history.json. Si es la versión HTML de Takeout, avisa para exportar en JSON. */
export function parseTakeout(text: string): ParseResult {
  const head = text.slice(0, 400).trimStart()
  if (head.startsWith('<')) return { ok: false, error: 'html' }
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { ok: false, error: 'json' }
  }
  if (!Array.isArray(data)) return { ok: false, error: 'format' }
  const seen = new Set<string>()
  const watches: Watch[] = []
  let ads = 0
  let other = 0
  for (const raw of data as Entry[]) {
    if (!raw || typeof raw !== 'object') {
      other++
      continue
    }
    if (isAd(raw)) {
      ads++
      continue
    }
    const id = videoIdFromUrl(raw.titleUrl)
    const t = typeof raw.time === 'string' ? Date.parse(raw.time) : NaN
    if (!id || Number.isNaN(t)) {
      other++
      continue
    }
    const watched_at = new Date(t).toISOString()
    const key = id + '|' + watched_at
    if (seen.has(key)) continue
    seen.add(key)
    const ch = raw.subtitles?.[0]?.name
    watches.push({
      watched_at,
      video_id: id,
      title: cleanTitle(raw.title),
      channel: typeof ch === 'string' && ch.trim() ? ch.trim().slice(0, 200) : null,
      music: raw.header === 'YouTube Music',
    })
  }
  if (!watches.length && !ads && data.length) return { ok: false, error: 'format' }
  watches.sort((a, b) => a.watched_at.localeCompare(b.watched_at))
  return {
    ok: true,
    watches,
    skipped: { ads, other },
    from: watches[0]?.watched_at ?? null,
    to: watches[watches.length - 1]?.watched_at ?? null,
  }
}
