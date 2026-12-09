// Libros: tipos y cálculos puros (progreso, ritmo de páginas, meta anual, búsqueda en Open Library).
import { addDays, daysBetween } from '../../lib/dates.ts'

export type BookStatus = 'reading' | 'read' | 'want' | 'abandoned'

export type Book = {
  id: string
  title: string
  author: string | null
  cover_url: string | null
  ol_key: string | null
  pages: number | null
  status: BookStatus
  current_page: number
  started_on: string | null
  finished_on: string | null
  rating: number | null
  note: string | null
  created_at: string
  updated_at: string
}

export type BookProgress = {
  book_id: string
  date: string
  page: number
}

export const STATUS_LABEL: Record<BookStatus, string> = {
  reading: 'Leyendo',
  read: 'Leído',
  want: 'Pendiente',
  abandoned: 'Abandonado',
}

/** Fracción leída (0..1); null si no se conocen las páginas. */
export function bookPct(b: Pick<Book, 'pages' | 'current_page' | 'status'>): number | null {
  if (b.status === 'read') return 1
  if (!b.pages) return null
  return Math.max(0, Math.min(1, b.current_page / b.pages))
}

/** Libros terminados en un año (por finished_on). */
export function readInYear(books: readonly Book[], year: number): Book[] {
  const y = String(year)
  return books
    .filter((b) => b.status === 'read' && b.finished_on?.startsWith(y))
    .sort((a, b) => (b.finished_on ?? '').localeCompare(a.finished_on ?? ''))
}

export interface GoalPace {
  done: number
  target: number
  /** Libros que "tocarían" a estas alturas del año. */
  expected: number
  /** done - expected (positivo = vas por delante). */
  diff: number
  /** Libros al mes que faltan para llegar (0 si ya está). */
  perMonthLeft: number
}

export function goalPace(done: number, target: number, today: string): GoalPace {
  const year = Number(today.slice(0, 4))
  const start = `${year}-01-01`
  const total = daysBetween(start, `${year + 1}-01-01`)
  const elapsed = daysBetween(start, today) + 1
  const expected = (target * elapsed) / total
  const monthsLeft = (total - elapsed) / (total / 12)
  const left = Math.max(0, target - done)
  return {
    done,
    target,
    expected,
    diff: done - expected,
    perMonthLeft: left === 0 ? 0 : monthsLeft > 0 ? left / monthsLeft : left,
  }
}

/**
 * Páginas leídas por día en los últimos `days` días (hasta `today` incluido).
 * Cada registro cuenta lo que avanza respecto al anterior del mismo libro; el primero de cada libro
 * es la línea base (un libro añadido en la página 150 no suma 150 páginas ese día).
 */
export function pagesByDay(progress: readonly BookProgress[], today: string, days = 30): { date: string; pages: number }[] {
  const from = addDays(today, -(days - 1))
  const byDate = new Map<string, number>()
  const byBook = new Map<string, BookProgress[]>()
  for (const p of progress) {
    const arr = byBook.get(p.book_id)
    if (arr) arr.push(p)
    else byBook.set(p.book_id, [p])
  }
  for (const arr of byBook.values()) {
    arr.sort((a, b) => a.date.localeCompare(b.date))
    for (let i = 1; i < arr.length; i++) {
      const d = arr[i].date
      if (d < from || d > today) continue
      const delta = arr[i].page - arr[i - 1].page
      if (delta > 0) byDate.set(d, (byDate.get(d) ?? 0) + delta)
    }
  }
  const out: { date: string; pages: number }[] = []
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i)
    out.push({ date, pages: byDate.get(date) ?? 0 })
  }
  return out
}

/** Media de páginas al día en la ventana (cuenta los días sin leer). */
export function avgPagesPerDay(series: readonly { pages: number }[]): number {
  if (!series.length) return 0
  return series.reduce((s, d) => s + d.pages, 0) / series.length
}

/** Días que quedan para acabar un libro al ritmo dado; null si no se puede estimar. */
export function daysToFinish(b: Pick<Book, 'pages' | 'current_page'>, perDay: number): number | null {
  if (!b.pages || perDay <= 0) return null
  const left = b.pages - b.current_page
  if (left <= 0) return 0
  return Math.ceil(left / perDay)
}

/** Libros terminados por año, del más reciente al más antiguo. */
export function readByYear(books: readonly Book[]): { year: number; count: number }[] {
  const m = new Map<number, number>()
  for (const b of books) {
    if (b.status !== 'read' || !b.finished_on) continue
    const y = Number(b.finished_on.slice(0, 4))
    m.set(y, (m.get(y) ?? 0) + 1)
  }
  return [...m].map(([year, count]) => ({ year, count })).sort((a, b) => b.year - a.year)
}

/** Orden de la biblioteca: leyendo, pendientes, leídos (recientes primero), abandonados. */
export function sortLibrary(books: readonly Book[]): Book[] {
  const rank: Record<BookStatus, number> = { reading: 0, want: 1, read: 2, abandoned: 3 }
  return [...books].sort(
    (a, b) =>
      rank[a.status] - rank[b.status] ||
      (b.finished_on ?? '').localeCompare(a.finished_on ?? '') ||
      b.updated_at.localeCompare(a.updated_at),
  )
}

/**
 * Patch al fijar la página actual: al llegar al final se marca como leído.
 * Un libro ya leído conserva sus fechas: guardar su ficha no lo «termina» hoy otra vez.
 */
export function pagePatch(b: Pick<Book, 'pages' | 'status' | 'started_on'>, page: number, today: string): Partial<Book> {
  const p = Math.max(0, Math.min(b.pages ?? 20000, Math.round(page)))
  const patch: Partial<Book> = { current_page: p }
  const done = b.status === 'read'
  if (!b.started_on && p > 0 && !done) patch.started_on = today
  if (b.status === 'want' && p > 0) patch.status = 'reading'
  if (b.pages && p >= b.pages && !done) {
    patch.status = 'read'
    patch.finished_on = today
  }
  return patch
}

/** Patch al cambiar de estado (fechas coherentes). */
export function statusPatch(b: Pick<Book, 'pages' | 'current_page' | 'started_on' | 'finished_on'>, status: BookStatus, today: string): Partial<Book> {
  const patch: Partial<Book> = { status }
  if (status === 'reading') {
    patch.started_on = b.started_on ?? today
    patch.finished_on = null
  } else if (status === 'read') {
    patch.finished_on = b.finished_on ?? today
    if (b.pages) patch.current_page = b.pages
  } else if (status === 'want') {
    patch.finished_on = null
  }
  return patch
}

// ── Formato ───────────────────────────────────────────────────────────────────

const dayFmt = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/** 'YYYY-MM-DD' → «19 nov 2026». Se formatea en UTC: es una fecha de calendario, sin hora ni zona. */
export function fmtBookDate(iso: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  if (!m) return null
  return dayFmt.format(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).replace('.', '')
}

/** Páginas al día: entero desde 10, con un decimal (coma) por debajo; «0» sin lectura. */
export function fmtPerDay(perDay: number): string {
  if (!Number.isFinite(perDay) || perDay <= 0) return '0'
  return perDay.toLocaleString('es-ES', { maximumFractionDigits: perDay >= 10 ? 0 : 1 })
}

/** Texto de la meta anual bajo el contador. */
export function goalLabel(pace: GoalPace | null): string {
  if (!pace) return 'fijar meta ›'
  if (pace.done >= pace.target) return 'cumplida'
  if (pace.diff >= -0.5) return 'en camino'
  return `${Math.ceil(-pace.diff)} por detrás`
}

/**
 * Etiqueta accesible del botón de la meta: «Meta 2026: 3 de 24 libros. Cambiar meta».
 * «libro/libros» concuerda con el número que lleva justo delante (la meta, o los leídos si no hay meta).
 */
export function goalAria(year: number, done: number, target: number | null): string {
  const count = target ? `${done} de ${target}` : String(done)
  const noun = (target || done) === 1 ? 'libro' : 'libros'
  return `Meta ${year}: ${count} ${noun}. Cambiar meta`
}

// ── Open Library ──────────────────────────────────────────────────────────────

export interface OlResult {
  ol_key: string
  title: string
  author: string | null
  pages: number | null
  cover_url: string | null
  year: number | null
}

// Las obras de Open Library llevan el título original (Collapse, The Hobbit…); la edición en español
// cuelga de `editions`. Con lang=es esa edición es la primera, y su título y portada son los que valen.
export const OL_FIELDS =
  'key,title,author_name,cover_i,number_of_pages_median,first_publish_year,editions,editions.title,editions.cover_i,editions.number_of_pages'

export function olSearchUrl(q: string, limit = 12, lang = 'es'): string {
  const p = new URLSearchParams({ q: q.trim(), fields: OL_FIELDS, limit: String(limit), lang })
  return `https://openlibrary.org/search.json?${p}`
}

const coverId = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null)
const posInt = (v: unknown): number | null => (typeof v === 'number' && v > 0 && v <= 20000 ? Math.round(v) : null)

/** Normaliza la respuesta de search.json (dato externo: se valida cada campo). */
export function parseOlSearch(json: unknown): OlResult[] {
  const docs = (json as { docs?: unknown })?.docs
  if (!Array.isArray(docs)) return []
  const out: OlResult[] = []
  for (const d of docs as Record<string, unknown>[]) {
    const key = typeof d.key === 'string' ? d.key : null
    const edDocs = (d.editions as { docs?: unknown } | undefined)?.docs
    const ed = Array.isArray(edDocs) && edDocs[0] && typeof edDocs[0] === 'object' ? (edDocs[0] as Record<string, unknown>) : null
    const edTitle = typeof ed?.title === 'string' ? ed.title.trim() : ''
    const workTitle = typeof d.title === 'string' ? d.title.trim() : ''
    const title = (edTitle || workTitle).slice(0, 300)
    if (!key || !title) continue
    const authors = Array.isArray(d.author_name) ? d.author_name.filter((a): a is string => typeof a === 'string') : []
    const cover = coverId(ed?.cover_i) ?? coverId(d.cover_i)
    const pages = posInt(ed?.number_of_pages) ?? posInt(d.number_of_pages_median)
    const year = typeof d.first_publish_year === 'number' ? d.first_publish_year : null
    out.push({
      ol_key: key.slice(0, 100),
      title,
      author: authors.length ? authors.slice(0, 2).join(', ').slice(0, 300) : null,
      pages,
      cover_url: cover ? `https://covers.openlibrary.org/b/id/${cover}-M.jpg` : null,
      year,
    })
  }
  return out
}
