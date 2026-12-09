// Parser de los CSV de Netflix. Corre en el navegador. Dos formatos:
//  - Exportación completa (Cuenta › Seguridad y privacidad › Descargar tu información personal),
//    CONTENT_INTERACTION/ViewingActivity.csv: Profile Name, Start Time ('YYYY-MM-DD HH:MM:SS' UTC),
//    Duration ('HH:MM:SS'), Attributes, Title, Supplemental Video Type, Device Type, …
//    Tráileres/avances (Supplemental Video Type) y lo visto menos de 2 min no son visionados: salen aparte
//    en `minor` (extras.ts los convierte en eventos).
//  - Actividad de visionado (netflix.com/viewingactivity › Descargar todo): Title, Date (solo día, sin
//    hora ni duración). Se guarda a mediodía local con timed = false.
import type { NetflixView } from './types'

/** Fila que no cuenta como visionado: avance o menos de 2 min. */
export type MinorView = { at: string; title: string; profile: string | null; s: number; promo: boolean; auto: boolean }

export type ParseResult =
  | { ok: true; views: NetflixView[]; skipped: number; kind: 'full' | 'simple'; profiles: string[]; minor: MinorView[] }
  | { ok: false; error: 'format' | 'empty' }

const MAX_STR = 300
const MIN_S = 120

/** CSV con comillas (RFC 4180): campos entre comillas con comas, saltos de línea y "" escapadas. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let q = false
  const s = text.replace(/^﻿/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (q) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"'
          i++
        } else q = false
      } else field += c
    } else if (c === '"') q = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++
      row.push(field)
      if (row.some((f) => f !== '')) rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  row.push(field)
  if (row.some((f) => f !== '')) rows.push(row)
  return rows
}

const SEASON = /^(\d+\s*(st|nd|rd|th|ª|a)?\s+)?(temporada|season|parte|part|libro|book|volumen|volume|serie limitada|limited series|miniserie|colección|collection)(?![\wáéíóúñ])/i
/** En «X: Y» sin más solo una temporada o miniserie es serie («Kill Bill: Volumen 1» o «Dune: Parte dos» son películas). */
const SEASON_2 = /^(temporada|season|serie limitada|limited series|miniserie)\b/i
const EPISODE = /\s*\((?:episodio|episode)\s+(\d+)\)\s*$/i

/** Netflix mezcla espacios duros en los títulos. Se limpia al leer: guardado va tal cual (es parte de la clave). */
export const cleanTitle = (title: string) => title.replace(/\u00a0/g, ' ').trim()

export interface TitleParts {
  /** Serie; null en películas. */
  show: string | null
  season: string | null
  episode: number | null
  /** Nombre del episodio (o de la película). */
  name: string
}

/** 'Serie: Temporada 1: Nombre (episodio 3)' → sus partes. Aguanta series con «:» en el nombre. */
export function parseTitle(title: string): TitleParts {
  const clean = cleanTitle(title)
  const ep = clean.match(EPISODE)
  const base = ep ? clean.slice(0, ep.index) : clean
  const episode = ep ? Number(ep[1]) : null
  const parts = base.split(': ')
  const movie: TitleParts = { show: null, season: null, episode: null, name: clean }
  if (parts.length < 2) return movie
  const join = (xs: string[]) => xs.map((x) => x.trim()).filter(Boolean).join(': ')
  const build = (showEnd: number, seasonEnd: number): TitleParts => {
    const show = join(parts.slice(0, showEnd))
    return show ? { show, season: join(parts.slice(showEnd, seasonEnd)) || null, episode, name: join(parts.slice(seasonEnd)) || clean } : movie
  }
  if (parts.length === 2) {
    if (SEASON_2.test(parts[1])) return build(1, 2)
    return episode !== null ? build(1, 1) : movie
  }
  // Primer tramo que es una temporada («Temporada 2», « 1», « »): todo lo anterior es la serie.
  const i = parts.findIndex((x, n) => n > 0 && n < parts.length - 1 && (SEASON.test(x.trim()) || /^\s*\d*\s*$/.test(x)))
  if (i > 0) return build(i, i + 1)
  if (SEASON_2.test(parts[parts.length - 1].trim())) return build(parts.length - 1, parts.length)
  // Sin «Temporada»: la temporada repite el nombre («Cyberpunk: Edgerunners: Cyberpunk: Edgerunners 2: …»).
  for (let k = 1; k <= parts.length / 2; k++) {
    const head = parts.slice(0, k).join(': ').toLowerCase()
    if (parts.slice(k).join(': ').toLowerCase().startsWith(head)) return build(k, Math.min(parts.length - 1, 2 * k))
  }
  return build(1, 2)
}

/** Serie de un título; películas → null. */
export function showOf(title: string): string | null {
  return parseTitle(title).show
}

function seconds(v: string): number | null {
  const m = v.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})$/)
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null
}

export function isoUtc(v: string): string | null {
  const m = v.trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/)
  if (!m) return null
  const t = Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4] ?? '00'}Z`)
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

/** Fecha del CSV simple: 'DD/MM/YYYY', 'MM/DD/YY' (EE. UU.) o 'YYYY-MM-DD' → mediodía local ISO. */
export function isoFromDay(v: string, monthFirst: boolean): string | null {
  const s = v.trim()
  let y: number, mo: number, d: number
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  else {
    m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/)
    if (!m) return null
    const a = Number(m[1])
    const b = Number(m[2])
    y = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3])
    ;[mo, d] = monthFirst ? [a, b] : [b, a]
  }
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null
  const t = new Date(y, mo - 1, d, 12).getTime()
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

export const clip = (v: string | undefined) => {
  const s = (v ?? '').trim()
  return s ? s.slice(0, MAX_STR) : null
}

export function parseNetflixCsv(text: string): ParseResult {
  const rows = parseCsv(text)
  if (rows.length < 2) return { ok: false, error: rows.length ? 'empty' : 'format' }
  const head = rows[0].map((h) => h.trim().toLowerCase())
  const col = (name: string) => head.indexOf(name)
  const iStart = col('start time')
  const iTitle = col('title')
  if (iTitle < 0) return { ok: false, error: 'format' }

  if (iStart >= 0) {
    const iDur = col('duration')
    const iProf = col('profile name')
    const iSupp = col('supplemental video type')
    const iDev = col('device type')
    const iCountry = col('country')
    const iMark = col('bookmark')
    const iAttr = col('attributes')
    const minor: MinorView[] = []
    const views: NetflixView[] = []
    const profiles = new Set<string>()
    let skipped = 0
    for (const r of rows.slice(1)) {
      const title = clip(r[iTitle])
      const started = isoUtc(r[iStart] ?? '')
      const dur = iDur >= 0 ? seconds(r[iDur] ?? '') : null
      // Filas sin título («Unknown Title»): no se sabe qué era.
      if (!title || !started || /^unknown title$/i.test(title)) {
        skipped++
        continue
      }
      const profile = iProf >= 0 ? clip(r[iProf])?.slice(0, 100) ?? null : null
      const promo = iSupp >= 0 && clip(r[iSupp]) !== null
      if (promo || (dur !== null && dur < MIN_S)) {
        skipped++
        minor.push({ at: started, title, profile, s: dur ?? 0, promo, auto: iAttr >= 0 && /autoplayed/i.test(r[iAttr] ?? '') })
        continue
      }
      if (profile) profiles.add(profile)
      views.push({
        started_at: started,
        timed: true,
        duration_s: dur,
        title,
        show: showOf(title),
        profile,
        device: iDev >= 0 ? clip(r[iDev])?.slice(0, 200) ?? null : null,
        country: iCountry >= 0 ? (r[iCountry] ?? '').trim().match(/^([A-Z]{2})\b/)?.[1] ?? null : null,
        bookmark_s: iMark >= 0 ? seconds(r[iMark] ?? '') : null,
      })
    }
    if (!views.length) return { ok: false, error: 'empty' }
    return { ok: true, views, skipped, kind: 'full', profiles: [...profiles].sort(), minor }
  }

  const iDate = col('date')
  if (iDate < 0) return { ok: false, error: 'format' }
  // Formato de fecha: si algún primer número pasa de 12 es día (DD/MM); si algún segundo pasa de 12, mes primero.
  const dates = rows.slice(1).map((r) => (r[iDate] ?? '').trim())
  const monthFirst = dates.some((d) => Number(d.split(/[/.-]/)[1]) > 12) && !dates.some((d) => Number(d.split(/[/.-]/)[0]) > 12)
  const views: NetflixView[] = []
  let skipped = 0
  for (const r of rows.slice(1)) {
    const title = clip(r[iTitle])
    const started = isoFromDay(r[iDate] ?? '', monthFirst)
    if (!title || !started) {
      skipped++
      continue
    }
    views.push({ started_at: started, timed: false, duration_s: null, title, show: showOf(title), profile: null, device: null })
  }
  if (!views.length) return { ok: false, error: 'empty' }
  return { ok: true, views, skipped, kind: 'simple', profiles: [], minor: [] }
}
