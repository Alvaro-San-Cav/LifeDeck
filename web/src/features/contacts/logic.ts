// Lógica pura de Contactos: próximos cumpleaños y fechas, a quién toca escribir, búsqueda e importación vCard.
import { CIRCLES, RELATIONS, type Contact, type ContactInput } from './types.ts'

const pad = (n: number) => String(n).padStart(2, '0')
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0

function daysBetween(a: string, b: string): number {
  const [y1, m1, d1] = a.split('-').map(Number)
  const [y2, m2, d2] = b.split('-').map(Number)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000)
}

/** Próxima vez (hoy incluido) que cae el día/mes. El 29 de febrero se celebra el 28 en años no bisiestos. */
export function nextOccurrence(month: number, day: number, today: string): { date: string; inDays: number; year: number } {
  const ty = Number(today.slice(0, 4))
  for (const y of [ty, ty + 1]) {
    const d = month === 2 && day === 29 && !isLeap(y) ? 28 : day
    const date = iso(y, month, d)
    if (date >= today) return { date, inDays: daysBetween(today, date), year: y }
  }
  /* inalcanzable */
  return { date: today, inDays: 0, year: ty }
}

export function ageOn(birthYear: number | null, year: number): number | null {
  return birthYear ? year - birthYear : null
}

export interface Upcoming {
  contact: Contact
  /** 'Cumpleaños' o la etiqueta de la fecha. */
  label: string
  birthday: boolean
  date: string
  inDays: number
  /** Años que cumple (o que se cumplen de la fecha), si se sabe el año. */
  years: number | null
}

/** Cumpleaños y fechas de los próximos `within` días, del más cercano al más lejano. */
export function upcoming(contacts: readonly Contact[], today: string, within = 30): Upcoming[] {
  const out: Upcoming[] = []
  for (const c of contacts) {
    if (c.birth_month && c.birth_day) {
      const n = nextOccurrence(c.birth_month, c.birth_day, today)
      if (n.inDays <= within) out.push({ contact: c, label: 'Cumpleaños', birthday: true, date: n.date, inDays: n.inDays, years: ageOn(c.birth_year, n.year) })
    }
    for (const d of c.dates ?? []) {
      if (!d.month || !d.day) continue
      const n = nextOccurrence(d.month, d.day, today)
      if (n.inDays <= within) out.push({ contact: c, label: d.label || 'Fecha', birthday: false, date: n.date, inDays: n.inDays, years: d.year ? n.year - d.year : null })
    }
  }
  return out.sort((a, b) => a.inDays - b.inDays || a.contact.name.localeCompare(b.contact.name, 'es'))
}

export interface Due {
  contact: Contact
  /** Días desde la última vez (null = nunca). */
  sinceDays: number | null
  /** Días de retraso respecto a su frecuencia (0 = toca hoy). Sin registros vale la frecuencia, solo para ordenar. */
  overdue: number
}

/** Contactos con frecuencia cuyo plazo ha vencido, los más atrasados primero. */
export function due(contacts: readonly Contact[], today: string): Due[] {
  const out: Due[] = []
  for (const c of contacts) {
    if (!c.every_days) continue
    const since = c.last_contact ? daysBetween(c.last_contact, today) : null
    if (since !== null && since < c.every_days) continue
    out.push({ contact: c, sinceDays: since, overdue: since === null ? c.every_days : since - c.every_days })
  }
  return out.sort((a, b) => b.overdue - a.overdue)
}

/**
 * « · 3 días de retraso», o '' si no hay retraso que contar. Sin ningún registro no hay fecha desde
 * la que contarlo: el `overdue` de ese caso solo sirve para ordenar y no se pinta.
 */
export function overdueText(d: Pick<Due, 'sinceDays' | 'overdue'>): string {
  if (d.sinceDays === null || d.overdue <= 0) return ''
  return ` · ${d.overdue} ${d.overdue === 1 ? 'día' : 'días'} de retraso`
}

export function sinceText(last: string | null, today: string): string {
  if (!last) return 'sin registros'
  const d = daysBetween(last, today)
  if (d <= 0) return 'hoy'
  if (d === 1) return 'ayer'
  if (d < 30) return `hace ${d} días`
  const m = Math.round(d / 30)
  return m < 12 ? `hace ${m} ${m === 1 ? 'mes' : 'meses'}` : `hace ${Math.round(d / 365)} ${Math.round(d / 365) === 1 ? 'año' : 'años'}`
}

export function inDaysText(n: number): string {
  return n === 0 ? 'hoy' : n === 1 ? 'mañana' : `en ${n} días`
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export function dayMonthText(month: number, day: number, year?: number | null): string {
  const name = MONTHS[month - 1]
  if (!name) return `${day}/${month}${year ? `/${year}` : ''}`
  return `${day} de ${name}${year ? ` de ${year}` : ''}`
}

/** Días que tiene el mes; sin año se cuenta como bisiesto para admitir el 29 de febrero. */
export function daysInMonth(month: number, year?: number | null): number {
  return new Date(Date.UTC(year ?? 2000, month, 0)).getUTCDate()
}

/**
 * ¿Es válido el cumpleaños del formulario? Día y mes van juntos (o ninguno), el día tiene que
 * existir en ese mes y el año, si lo hay, entre 1900 y el año en curso.
 */
export function validBirthday(day: number | null, month: number | null, year: number | null, today: string): boolean {
  if (!day && !month) return year === null
  if (!day || !month || month < 1 || month > 12) return false
  if (year !== null && (year < 1900 || year > Number(today.slice(0, 4)))) return false
  return day >= 1 && day <= daysInMonth(month, year)
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Resumen de una importación .vcf, con singulares y plurales bien puestos. */
export function importSummary(r: { added: number; updated: number; linked: number }, birthdays: number): string {
  if (!r.added && !r.updated && !r.linked) return 'Nada nuevo: ya tenías a todos con esos datos.'
  const parts = [plural(r.added, 'contacto nuevo', 'contactos nuevos')]
  if (r.updated) parts.push(plural(r.updated, 'actualizado', 'actualizados'))
  if (r.linked) parts.push(plural(r.linked, 'vinculado', 'vinculados'))
  const b = birthdays ? ` (${plural(birthdays, 'traía', 'traían')} cumpleaños)` : ''
  return `${parts.join(', ')}${b}. Los que ya tenías no se duplican.`
}

/** Sin tildes ni mayúsculas, para buscar. */
export function norm(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}

/** Busca en nombre, etiquetas, trabajo, estudios, familia, gustos, ideas de regalo, notas, teléfono y email. */
export function search(contacts: readonly Contact[], q: string): Contact[] {
  const n = norm(q)
  if (!n) return [...contacts]
  return contacts.filter((c) =>
    norm(
      [c.name, ...(c.tags ?? []), c.work ?? '', c.study ?? '', c.address ?? '', c.partner ?? '', ...(c.kids ?? []), ...(c.pets ?? []), ...(c.topics ?? []), ...c.likes, ...c.dislikes, ...c.gifts, c.notes ?? '', c.phone ?? '', c.email ?? ''].join(' '),
    ).includes(n),
  )
}

/** 'café, vino tinto,  ,jazz' → ['café', 'vino tinto', 'jazz'] (sin repetidos, máx. 40 de 80 caracteres). */
export function tags(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of text.split(/[,\n]/)) {
    const t = raw.trim().slice(0, 80)
    if (!t || seen.has(norm(t))) continue
    seen.add(norm(t))
    out.push(t)
  }
  return out.slice(0, 40)
}

// ---------- vCard (.vcf) ----------

function unescapeV(v: string): string {
  return v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim()
}

/** Fecha vCard → {month, day, year}. Acepta 19900315, 1990-03-15, --0315, --03-15; Apple usa 1604 como «sin año». */
export function parseVDate(v: string): { month: number; day: number; year: number | null } | null {
  const s = v.trim().replace(/T.*$/, '')
  let m = s.match(/^(\d{4})-?(\d{2})-?(\d{2})$/)
  if (m) {
    const y = Number(m[1])
    const mo = Number(m[2])
    const d = Number(m[3])
    const year = y > 1900 && y < 2100 ? y : null
    if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(mo, year)) return null
    return { month: mo, day: d, year }
  }
  m = s.match(/^--(\d{2})-?(\d{2})$/)
  if (m) {
    const mo = Number(m[1])
    const d = Number(m[2])
    return mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(mo) ? { month: mo, day: d, year: null } : null
  }
  return null
}

const emptyInput = (name: string): ContactInput => ({
  name,
  relation: 'amigos',
  birth_month: null,
  birth_day: null,
  birth_year: null,
  phone: null,
  email: null,
  likes: [],
  dislikes: [],
  gifts: [],
  dates: [],
  notes: null,
  every_days: null,
  last_contact: null,
  circle: null,
  tags: [],
  via_id: null,
  via_label: null,
  work: null,
  study: null,
  address: null,
  partner: null,
  kids: [],
  pets: [],
  topics: [],
})
export { emptyInput }

/** Contacto leído de un .vcf; `via_name` se resuelve a `via_id` al importar. */
export type ParsedContact = ContactInput & { via_name?: string }

const CIRCLE_SET = new Set<string>(CIRCLES)
const RELATION_SET = new Set<string>(RELATIONS)

type Cur = {
  fn?: string
  n?: string
  tel?: string
  email?: string
  bday?: string
  note?: string
  org?: string
  title?: string
  cats?: string
  rel?: string
  circle?: string
  via?: string
  viaLabel?: string
  study?: string
  address?: string
  partner?: string
  kids?: string
  pets?: string
  id?: string
  likes?: string
  dislikes?: string
  gifts?: string
  topics?: string
  every?: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Contactos de un .vcf (exportado de iPhone, Android o Google Contacts). Además de lo estándar
 * (FN, N, TEL, EMAIL, BDAY, NOTE, ORG, TITLE, CATEGORIES) entiende los campos X-LIFEDECK-* que
 * genera la limpieza: RELATION, CIRCLE, STUDY, ADDRESS, VIA (nombre del contacto vinculado), VIA-LABEL,
 * PARTNER, KIDS, PETS, LIKES, DISLIKES, GIFTS, TOPICS (listas separadas por comas), EVERY (días)
 * e ID (el de LifeDeck, lo pone `toVcf`: al importar, ese contacto se sobrescribe con el archivo).
 */
export function parseVcf(text: string): ParsedContact[] {
  const lines = text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/)
  const out: ParsedContact[] = []
  let cur: Cur | null = null
  for (const line of lines) {
    const i = line.indexOf(':')
    if (i < 0) continue
    const key = line.slice(0, i).toUpperCase()
    const val = line.slice(i + 1)
    const prop = key.split(';')[0].replace(/^ITEM\d+\./, '')
    if (prop === 'BEGIN' && val.toUpperCase().startsWith('VCARD')) cur = {}
    else if (!cur) continue
    else if (prop === 'END') {
      const name = (cur.fn || (cur.n ? cur.n.split(';').slice(0, 2).reverse().join(' ').trim() : '')).slice(0, 120)
      if (name) {
        const c = emptyInput(name)
        c.phone = cur.tel?.slice(0, 40) ?? null
        c.email = cur.email?.slice(0, 200) ?? null
        const b = cur.bday ? parseVDate(cur.bday) : null
        if (b) {
          c.birth_month = b.month
          c.birth_day = b.day
          c.birth_year = b.year
        }
        c.notes = cur.note?.slice(0, 4000) || null
        const org = cur.org?.split(';').filter(Boolean).join(' · ')
        c.work = [org, cur.title].filter(Boolean).join(' · ').slice(0, 120) || null
        if (cur.cats) c.tags = tags(cur.cats)
        const rel = cur.rel?.toLowerCase()
        if (rel && RELATION_SET.has(rel)) c.relation = rel as ContactInput['relation']
        const circle = cur.circle?.toLowerCase()
        if (circle && CIRCLE_SET.has(circle)) c.circle = circle as ContactInput['circle']
        if (cur.study) c.study = cur.study.slice(0, 120)
        if (cur.address) c.address = cur.address.slice(0, 160)
        if (cur.partner) c.partner = cur.partner.slice(0, 80)
        if (cur.kids) c.kids = tags(cur.kids)
        if (cur.pets) c.pets = tags(cur.pets)
        if (cur.likes) c.likes = tags(cur.likes)
        if (cur.dislikes) c.dislikes = tags(cur.dislikes)
        if (cur.gifts) c.gifts = tags(cur.gifts)
        if (cur.topics) c.topics = tags(cur.topics)
        const every = Number(cur.every)
        if (Number.isInteger(every) && every >= 1 && every <= 3650) c.every_days = every
        if (cur.id && UUID.test(cur.id)) c.id = cur.id.toLowerCase()
        if (cur.viaLabel) c.via_label = cur.viaLabel.slice(0, 60)
        const p: ParsedContact = c
        if (cur.via) p.via_name = cur.via.slice(0, 120)
        out.push(p)
      }
      cur = null
    } else if (prop === 'FN') cur.fn = unescapeV(val)
    else if (prop === 'N') cur.n = unescapeV(val)
    else if (prop === 'TEL' && !cur.tel) cur.tel = unescapeV(val)
    else if (prop === 'EMAIL' && !cur.email) cur.email = unescapeV(val)
    else if (prop === 'BDAY') cur.bday = unescapeV(val)
    else if (prop === 'NOTE') cur.note = unescapeV(val)
    else if (prop === 'ORG') cur.org = unescapeV(val)
    else if (prop === 'TITLE') cur.title = unescapeV(val)
    else if (prop === 'CATEGORIES') cur.cats = unescapeV(val)
    else if (prop === 'X-LIFEDECK-RELATION') cur.rel = unescapeV(val)
    else if (prop === 'X-LIFEDECK-CIRCLE') cur.circle = unescapeV(val)
    else if (prop === 'X-LIFEDECK-VIA') cur.via = unescapeV(val)
    else if (prop === 'X-LIFEDECK-VIA-LABEL') cur.viaLabel = unescapeV(val)
    else if (prop === 'X-LIFEDECK-STUDY') cur.study = unescapeV(val)
    else if (prop === 'X-LIFEDECK-ADDRESS') cur.address = unescapeV(val)
    else if (prop === 'X-LIFEDECK-PARTNER') cur.partner = unescapeV(val)
    else if (prop === 'X-LIFEDECK-KIDS') cur.kids = unescapeV(val)
    else if (prop === 'X-LIFEDECK-PETS') cur.pets = unescapeV(val)
    else if (prop === 'X-LIFEDECK-ID') cur.id = unescapeV(val)
    else if (prop === 'X-LIFEDECK-LIKES') cur.likes = unescapeV(val)
    else if (prop === 'X-LIFEDECK-DISLIKES') cur.dislikes = unescapeV(val)
    else if (prop === 'X-LIFEDECK-GIFTS') cur.gifts = unescapeV(val)
    else if (prop === 'X-LIFEDECK-TOPICS') cur.topics = unescapeV(val)
    else if (prop === 'X-LIFEDECK-EVERY') cur.every = unescapeV(val)
  }
  return out
}

function escV(v: string): string {
  return v.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1')
}
/** Lista → valor vCard. Los elementos no llevan comas (vienen de `tags`), así que la coma separa. */
const listV = (xs: readonly string[]) => xs.map((x) => escV(x.replace(/,/g, ' '))).join(',')

/**
 * Todos tus contactos en un .vcf que `parseVcf` lee entero: lo estándar más los campos X-LIFEDECK-*
 * (incluido el ID, para que al volver a importarlo se actualicen en vez de duplicarse).
 * No lleva fechas señaladas, «última vez» ni el historial de «Hablé con».
 */
export function toVcf(contacts: readonly Contact[]): string {
  const byId = new Map(contacts.map((c) => [c.id, c.name]))
  const out: string[] = []
  for (const c of contacts) {
    const l = ['BEGIN:VCARD', 'VERSION:3.0', `FN:${escV(c.name)}`, `N:;${escV(c.name)};;;`, `X-LIFEDECK-ID:${c.id}`]
    if (c.phone) l.push(`TEL:${escV(c.phone)}`)
    if (c.email) l.push(`EMAIL:${escV(c.email)}`)
    if (c.birth_month && c.birth_day) l.push(`BDAY:${c.birth_year ? `${c.birth_year}-` : '--'}${pad(c.birth_month)}${c.birth_year ? '-' : ''}${pad(c.birth_day)}`)
    if (c.tags.length) l.push(`CATEGORIES:${listV(c.tags)}`)
    if (c.work) l.push(`ORG:${escV(c.work)}`)
    if (c.study) l.push(`X-LIFEDECK-STUDY:${escV(c.study)}`)
    if (c.address) l.push(`X-LIFEDECK-ADDRESS:${escV(c.address)}`)
    l.push(`X-LIFEDECK-RELATION:${c.relation}`)
    if (c.circle) l.push(`X-LIFEDECK-CIRCLE:${c.circle}`)
    const via = c.via_id ? byId.get(c.via_id) : undefined
    if (via) {
      l.push(`X-LIFEDECK-VIA:${escV(via)}`)
      if (c.via_label) l.push(`X-LIFEDECK-VIA-LABEL:${escV(c.via_label)}`)
    }
    if (c.partner) l.push(`X-LIFEDECK-PARTNER:${escV(c.partner)}`)
    if (c.kids.length) l.push(`X-LIFEDECK-KIDS:${listV(c.kids)}`)
    if (c.pets.length) l.push(`X-LIFEDECK-PETS:${listV(c.pets)}`)
    if (c.likes.length) l.push(`X-LIFEDECK-LIKES:${listV(c.likes)}`)
    if (c.dislikes.length) l.push(`X-LIFEDECK-DISLIKES:${listV(c.dislikes)}`)
    if (c.gifts.length) l.push(`X-LIFEDECK-GIFTS:${listV(c.gifts)}`)
    if (c.topics.length) l.push(`X-LIFEDECK-TOPICS:${listV(c.topics)}`)
    if (c.every_days) l.push(`X-LIFEDECK-EVERY:${c.every_days}`)
    if (c.notes) l.push(`NOTE:${escV(c.notes)}`)
    l.push('END:VCARD')
    out.push(...l)
  }
  return out.join('\r\n') + '\r\n'
}
