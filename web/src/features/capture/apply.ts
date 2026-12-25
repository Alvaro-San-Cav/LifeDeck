// Captura rápida: de las acciones que propone el servidor (api/_lib/capture.ts) a lo que se escribe en cada tabla.
// Lógica pura: etiquetas para la vista previa y las escrituras concretas (tomas, hábitos, diario, contactos, contexto).
import { addDays } from '../../lib/dates.ts'
import type { Habit, HabitLog, JournalEntry } from '../../types/db'
import { dayMonthText, emptyInput, norm } from '../contacts/logic.ts'
import { RELATION_LABEL, type Contact, type ContactInput, type Relation } from '../contacts/types.ts'
import { unitOf, type Substance } from '../intake/logic.ts'
import { atDayTime } from '../intake/week.ts'
import { moodDef } from '../journal/mood.ts'
import { localIso, type CalEventInput } from '../calendar/logic.ts'
import { bedTimestamp, wakeTimestamp } from '../sleep/compute.ts'
import type { SleepLogPatch } from '../sleep/types.ts'
import { KIND_LABEL } from '../training/logic.ts'
import type { WorkoutInput } from '../training/form.ts'
import type { WorkoutKind } from '../../types/db'

export type CaptureDay = 'today' | 'yesterday'

// Igual que en api/_lib/capture.ts.
const LIST_FIELDS = ['likes', 'dislikes', 'gifts', 'kids', 'pets', 'topics', 'tags'] as const
type ListField = (typeof LIST_FIELDS)[number]
type TextField = 'phone' | 'email' | 'work' | 'study' | 'address' | 'partner' | 'relation'
export type ContactField = ListField | TextField | 'notes' | 'birthday' | 'date'

export interface ContactChoice {
  id: string
  name: string
}

/**
 * contact_id null = el contacto que se crea en esta misma captura con ese nombre. Con `choices` no se sabe quién es:
 * la hoja pregunta (uno de los candidatos, otro contacto o uno nuevo) antes de apuntarlo.
 */
interface ContactTarget {
  contact_id: string | null
  contact_name: string
  choices?: ContactChoice[]
  /** El candidato que Claude ve más probable: la hoja lo deja elegido (se puede cambiar). */
  suggested?: string
}

export type CaptureAction =
  | { type: 'intake'; day: CaptureDay; time: string | null; substance: Substance; kind: string; count: number }
  | { type: 'habit'; day: CaptureDay; habit_id: string; value: number }
  | { type: 'mood'; day: CaptureDay; mood: 1 | 2 | 3 | 4 | 5 }
  | { type: 'note'; day: CaptureDay; text: string }
  | { type: 'contact_new'; name: string; relation: Relation }
  | ({ type: 'contact_update'; field: ContactField; text: string | null; month: number | null; dom: number | null; year: number | null } & ContactTarget)
  | ({ type: 'contact_log'; day: CaptureDay; text: string | null } & ContactTarget)
  | ({ type: 'contact_remove'; field: ContactField; text: string | null } & ContactTarget)
  | { type: 'context_note'; text: string }
  | { type: 'task'; title: string; date: string | null; time: string | null }
  | { type: 'money'; date: string; kind: 'GASTO' | 'INGRESO'; amount: number; concept: string; category: string | null }
  | { type: 'weight'; date: string; kg: number }
  | { type: 'goal'; goal_id: string; mode: 'add' | 'set'; value: number }
  | { type: 'workout'; date: string; time: string | null; kind: WorkoutKind; title: string | null; minutes: number | null; km: number | null; rpe: number | null }
  | { type: 'sleep'; date: string; bed: string | null; wake: string | null; quality: number | null; note: string | null }
  | { type: 'event'; title: string; date: string; time: string | null; end_time: string | null; place: string | null }

/** Lo mínimo de un objetivo para enseñar y apuntar su avance. */
export interface CaptureGoalRef {
  id: string
  title: string
  emoji?: string | null
  unit: string | null
  current_value: number
  target_value: number
}

const FIELD_LABEL: Record<ContactField, string> = {
  likes: 'le gusta',
  dislikes: 'no le gusta',
  gifts: 'idea de regalo',
  kids: 'hijo/a',
  pets: 'mascota',
  topics: 'preguntarle por',
  tags: 'etiqueta',
  phone: 'teléfono',
  email: 'email',
  work: 'trabajo',
  study: 'estudios',
  address: 'vive en',
  partner: 'pareja',
  relation: 'relación',
  notes: 'nota',
  birthday: 'cumpleaños',
  date: 'fecha',
}
const isList = (f: ContactField): f is ListField => (LIST_FIELDS as readonly string[]).includes(f)

export interface CaptureResult {
  actions: CaptureAction[]
  unparsed: string | null
}

const dateOf = (day: CaptureDay, today: string) => (day === 'yesterday' ? addDays(today, -1) : today)

/** Valor legible de un campo de contacto (para enseñar el antes → después). */
function shown(field: ContactField, v: { text: string | null; month: number | null; dom: number | null; year: number | null }): string {
  if (field === 'birthday' || field === 'date') return `${field === 'date' && v.text ? v.text + ': ' : ''}${dayMonthText(v.month ?? 0, v.dom ?? 0, v.year)}`
  if (field === 'relation') return RELATION_LABEL[v.text as Relation] ?? v.text ?? ''
  return v.text ?? ''
}

/** Lo que había antes en ese campo, si se va a sustituir y es distinto. */
function previous(c: Contact | undefined, a: Extract<CaptureAction, { type: 'contact_update' }>): string | null {
  if (!c) return null
  if (a.field === 'birthday') return c.birth_month && c.birth_day ? dayMonthText(c.birth_month, c.birth_day, c.birth_year) : null
  if (isList(a.field) || a.field === 'notes' || a.field === 'date') return null
  const old = c[a.field]
  if (!old || old === a.text) return null
  return a.field === 'relation' ? RELATION_LABEL[old as Relation] : old
}

/** Texto de una acción para la lista de confirmación. */
export function actionLabel(
  a: CaptureAction,
  habits: readonly Habit[],
  contacts: readonly Contact[] = [],
  extra: { goals?: readonly CaptureGoalRef[]; today?: string; gcal?: boolean } = {},
): { what: string; detail: string | null } {
  const day = 'day' in a && a.day === 'yesterday' ? 'ayer' : null
  const when = (d: string | null) => (!d || d === extra.today ? null : extra.today && d === addDays(extra.today, -1) ? 'ayer' : extra.today && d === addDays(extra.today, 1) ? 'mañana' : shortDate(d))
  const join = (...xs: (string | null)[]) => xs.filter(Boolean).join(' · ') || null
  switch (a.type) {
    case 'intake': {
      const u = unitOf(a.substance, a.kind)
      return { what: `${a.count > 1 ? `${a.count} × ` : ''}${u?.label ?? a.kind}`, detail: join(day, a.time ? `a las ${a.time}` : null, u?.hint ?? null) }
    }
    case 'habit': {
      const h = habits.find((x) => x.id === a.habit_id)
      const name = h ? `${h.emoji ? h.emoji + ' ' : ''}${h.name}` : 'Hábito'
      return { what: name, detail: join(day, h?.type === 'quantity' ? `+${a.value}${h.unit ? ' ' + h.unit : ''}` : 'hecho') }
    }
    case 'mood':
      return { what: `Ánimo: ${moodDef(a.mood).label}`, detail: day }
    case 'note':
      return { what: a.text, detail: join(day, 'nota del diario') }
    case 'context_note':
      return { what: a.text, detail: 'contexto para Claude' }
    case 'contact_new':
      return { what: `Nuevo contacto: ${a.name}`, detail: RELATION_LABEL[a.relation] }
    case 'contact_log':
      return { what: `${a.contact_name}: habéis hablado${a.day === 'yesterday' ? ' ayer' : ' hoy'}`, detail: a.text }
    case 'contact_update': {
      const now = shown(a.field, a)
      const old = previous(
        contacts.find((c) => c.id === a.contact_id),
        a,
      )
      return { what: `${a.contact_name} · ${FIELD_LABEL[a.field]}: ${old ? `${old} → ${now}` : now}`, detail: a.contact_id ? null : 'contacto nuevo' }
    }
    case 'contact_remove': {
      const c = contacts.find((x) => x.id === a.contact_id)
      // En las listas se enseña lo que de verdad se va a quitar de la ficha, no lo que se dijo.
      if (c && isList(a.field)) {
        const out = removedFrom(c[a.field] ?? [], a.text ?? '')
        return { what: `${a.contact_name} · quitar ${FIELD_LABEL[a.field]}: ${out.length ? out.join(', ') : a.text}`, detail: out.length ? null : 'no está en su ficha' }
      }
      const was = a.text ?? (c && !isList(a.field) ? (c[a.field as TextField] ?? null) : null)
      return { what: `${a.contact_name} · quitar ${FIELD_LABEL[a.field]}${was ? `: ${was}` : ''}`, detail: null }
    }
    case 'task':
      return { what: a.title, detail: join('tarea', when(a.date) ?? (a.date ? 'hoy' : 'sin fecha'), a.date && a.time ? `a las ${a.time}` : null) }
    case 'money':
      return {
        what: `${a.kind === 'GASTO' ? 'Gasto' : 'Ingreso'}: ${a.amount.toLocaleString('es-ES', { minimumFractionDigits: a.amount % 1 ? 2 : 0, maximumFractionDigits: 2 })} € · ${a.concept}`,
        detail: join(when(a.date), a.category),
      }
    case 'weight':
      return { what: `Peso: ${a.kg.toLocaleString('es-ES')} kg`, detail: when(a.date) }
    case 'workout': {
      const fmt = (n: number) => n.toLocaleString('es-ES')
      return {
        what: `${a.title ?? KIND_LABEL[a.kind]}${a.km ? ` · ${fmt(a.km)} km` : ''}${a.minutes ? ` · ${fmt(a.minutes)} min` : ''}`,
        detail: join('entreno', when(a.date), a.time ? `a las ${a.time}` : null, a.rpe ? `esfuerzo ${a.rpe}/10` : null),
      }
    }
    case 'sleep': {
      const hours = a.bed && a.wake ? `${a.bed} → ${a.wake}` : a.bed ? `a la cama a las ${a.bed}` : a.wake ? `en pie a las ${a.wake}` : null
      return { what: `Sueño${hours ? ': ' + hours : ''}`, detail: join(a.date === extra.today ? 'anoche' : when(a.date), a.quality ? `calidad ${a.quality}/5` : null, a.note) }
    }
    case 'event':
      return {
        what: a.title,
        detail: join(extra.gcal === false ? 'tarea (Google Calendar sin conectar)' : 'calendario', when(a.date) ?? 'hoy', a.time ? `${a.time}${a.end_time ? '–' + a.end_time : ''}` : 'todo el día', a.place),
      }
    case 'goal': {
      const g = extra.goals?.find((x) => x.id === a.goal_id)
      const unit = g?.unit ? ` ${g.unit}` : ''
      const name = g ? `${g.emoji ? g.emoji + ' ' : ''}${g.title}` : 'Objetivo'
      const next = g ? goalValue(g, a) : null
      return { what: name, detail: a.mode === 'add' ? join(`${a.value > 0 ? '+' : ''}${a.value}${unit}`, next !== null && g ? `${next} de ${g.target_value}` : null) : `ahora ${a.value}${unit}` }
    }
  }
}

/** Valor del objetivo tras el avance. */
export function goalValue(g: Pick<CaptureGoalRef, 'current_value'>, a: Extract<CaptureAction, { type: 'goal' }>): number {
  return a.mode === 'set' ? a.value : Math.round((g.current_value + a.value) * 1000) / 1000
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const shortDate = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1] ?? ''}`

export interface IntakeWrite {
  substance: Substance
  kind: string
  amount: number
  taken_at: string
}
export interface HabitWrite {
  habitId: string
  date: string
  value: number
}
export interface JournalWrite {
  date: string
  mood?: number
  note?: string
}

export interface ContactLogWrite {
  /** null = el contacto nuevo de nombre contact_name (su id llega al crearlo). */
  contact_id: string | null
  contact_name: string
  date: string
  note: string | null
}

export type ContactPatch = Partial<Omit<ContactInput, 'id'>>

export interface Writes {
  intake: IntakeWrite[]
  habits: HabitWrite[]
  journal: JournalWrite[]
  /** Contactos que se crean, ya con los datos que se dijeron de ellos. */
  contactsNew: ContactInput[]
  /** Cambios a contactos que ya existen: solo los campos tocados. */
  contactPatches: { id: string; patch: ContactPatch }[]
  contactLogs: ContactLogWrite[]
  contextNotes: string[]
  tasks: { title: string; notes: null; date: string | null; time: string | null }[]
  money: { date: string; kind: 'GASTO' | 'INGRESO'; amount: number; concept: string; category: string | null; relevance: null }[]
  /** Un peso por día (el último dicho). */
  weights: { date: string; weight_kg: number }[]
  /** Valor final de cada objetivo tocado (varios avances del mismo se suman). */
  goals: { goal_id: string; value: number }[]
  workouts: WorkoutInput[]
  /** Una por noche (fecha en que te levantas), solo lo dicho. */
  sleep: { date: string; patch: SleepLogPatch }[]
  /** A Google Calendar; sin él conectado, los eventos van a tasks. */
  events: CalEventInput[]
}

/** Fin de un evento sin hora de fin: una hora después, sin pasar de las 23:59. */
function endOf(time: string): string {
  const [h, m] = time.split(':').map(Number)
  const t = Math.min(h * 60 + m + 60, 23 * 60 + 59)
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
}

export function emptyContact(name: string, relation: Relation): ContactInput {
  return { ...emptyInput(name), relation }
}

/** Respuesta a «¿quién es Óscar?»: el id de un contacto, o 'new' para crearlo. Va por nombre dicho (norm). */
export type Picks = Readonly<Record<string, string>>

const isAsk = (a: CaptureAction): a is Extract<CaptureAction, { choices?: ContactChoice[] }> & { choices: ContactChoice[] } =>
  (a.type === 'contact_update' || a.type === 'contact_log' || a.type === 'contact_remove') && Array.isArray(a.choices)

/** Nombres por los que hay que preguntar, con sus candidatos (una vez cada nombre). */
export function askedNames(actions: readonly CaptureAction[]): { name: string; choices: ContactChoice[]; suggested?: string }[] {
  const out = new Map<string, { name: string; choices: ContactChoice[]; suggested?: string }>()
  for (const a of actions) {
    if (!isAsk(a) || out.has(norm(a.contact_name))) continue
    const suggested = a.suggested && a.choices.some((c) => c.id === a.suggested) ? a.suggested : undefined
    out.set(norm(a.contact_name), { name: a.contact_name, choices: a.choices, suggested })
  }
  return [...out.values()]
}

/** Elección de partida: lo que Claude ve más probable («Óscar» → el que vive por Chamberí). */
export function defaultPicks(actions: readonly CaptureAction[]): Picks {
  const out: Record<string, string> = {}
  for (const a of askedNames(actions)) if (a.suggested) out[norm(a.name)] = a.suggested
  return out
}

/**
 * La acción con la persona ya elegida; null si aún falta elegir. Elegir «nuevo» la deja como contacto que se crea
 * en esta captura (newContacts() añade su contact_new).
 */
export function resolveAction(a: CaptureAction, picks: Picks, contacts: readonly Contact[]): CaptureAction | null {
  if (!isAsk(a)) return a
  const pick = picks[norm(a.contact_name)]
  if (!pick) return null
  const { choices: _c, suggested: _s, ...rest } = a
  if (pick === 'new') return { ...rest, contact_id: null }
  const c = contacts.find((x) => x.id === pick)
  return c ? { ...rest, contact_id: c.id, contact_name: c.name } : null
}

/** contact_new de los nombres para los que se ha elegido «nuevo». */
export function newContacts(picks: Picks, asked: readonly { name: string }[]): CaptureAction[] {
  return asked.filter((x) => picks[norm(x.name)] === 'new').map((x) => ({ type: 'contact_new', name: x.name, relation: 'amigos' }))
}

/** Aplica un dato a un contacto (el de verdad más lo ya cambiado en esta captura) y devuelve los campos cambiados. */
function contactChange(c: ContactInput, a: Extract<CaptureAction, { type: 'contact_update' }>): ContactPatch {
  const f = a.field
  if (isList(f)) {
    const list = c[f] ?? []
    return list.some((x) => norm(x) === norm(a.text ?? '')) ? {} : { [f]: [...list, a.text!] }
  }
  if (f === 'notes') return { notes: c.notes?.trim() ? `${c.notes.trimEnd()}\n${a.text}` : a.text }
  if (f === 'birthday') return { birth_month: a.month, birth_day: a.dom, ...(a.year ? { birth_year: a.year } : {}) }
  if (f === 'date') {
    const dates = (c.dates ?? []).filter((d) => norm(d.label) !== norm(a.text ?? ''))
    return { dates: [...dates, { label: a.text!, month: a.month!, day: a.dom!, year: a.year }] }
  }
  return { [f]: a.text }
}

/** Texto como palabras sueltas: « el sushi de nori ». */
const words = (s: string) => ` ${norm(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `

/**
 * Elementos de la lista que se quitarían: el igual (sin tildes ni mayúsculas) o, si no hay, los que comparten las
 * palabras enteras («sushi» ↔ «el sushi»). Nunca por trozos de palabra: «chocolate» contiene «té».
 */
function removedFrom(list: readonly string[], text: string): string[] {
  const t = words(text)
  if (!t.trim()) return []
  const exact = list.filter((x) => words(x) === t)
  return exact.length ? exact : list.filter((x) => words(x).trim() && (words(x).includes(t) || t.includes(words(x))))
}

/** Quitar un elemento de una lista (ver removedFrom) o vaciar un campo de un valor. */
function contactRemoval(c: ContactInput, a: Extract<CaptureAction, { type: 'contact_remove' }>): ContactPatch {
  const f = a.field
  if (isList(f)) {
    const list = c[f] ?? []
    const out = removedFrom(list, a.text ?? '')
    return out.length ? { [f]: list.filter((x) => !out.includes(x)) } : {}
  }
  if (f === 'notes' || f === 'birthday' || f === 'date' || f === 'relation') return {}
  return c[f] ? { [f]: null } : {}
}

/**
 * Escrituras de las acciones elegidas. Los hábitos de cantidad suman a lo que ya hubiera ese día; las notas se
 * añaden a la del diario (una línea cada una), y el ánimo la sustituye.
 */
export function planWrites(
  actions: readonly CaptureAction[],
  ctx: {
    today: string
    now: number
    habits: readonly Habit[]
    logs: readonly HabitLog[]
    journal: readonly JournalEntry[]
    contacts?: readonly Contact[]
    goals?: readonly CaptureGoalRef[]
    /** ¿Está Google Calendar conectado? false: los eventos se apuntan como tareas. */
    gcal?: boolean
  },
): Writes {
  const out: Writes = { intake: [], habits: [], journal: [], contactsNew: [], contactPatches: [], contactLogs: [], contextNotes: [], tasks: [], money: [], weights: [], goals: [], workouts: [], sleep: [], events: [] }
  const nights = new Map<string, SleepLogPatch>()
  const weights = new Map<string, number>()
  const goalVals = new Map<string, number>()
  const fresh = new Map<string, ContactInput>()
  const patched = new Map<string, { base: Contact; patch: ContactPatch }>()
  const contacts = ctx.contacts ?? []
  for (const a of actions) if (a.type === 'contact_new' && !fresh.has(norm(a.name))) fresh.set(norm(a.name), emptyContact(a.name, a.relation))
  const habitVal = new Map<string, HabitWrite>()
  const jour = new Map<string, JournalWrite>()
  const journalOf = (date: string) => {
    let j = jour.get(date)
    if (!j) jour.set(date, (j = { date }))
    return j
  }
  for (const a of actions) {
    const date = dateOf('day' in a ? a.day : 'today', ctx.today)
    if (a.type === 'intake') {
      const u = unitOf(a.substance, a.kind)
      if (!u) continue
      const t = atDayTime(date, ctx.today, a.time ?? '', ctx.now)
      // Varias de golpe («3 cafés») sin hora: un minuto de separación para que no se pisen en las listas.
      for (let i = 0; i < a.count; i++) out.intake.push({ substance: a.substance, kind: a.kind, amount: u.amount, taken_at: new Date(t - i * 60_000).toISOString() })
    } else if (a.type === 'habit') {
      const h = ctx.habits.find((x) => x.id === a.habit_id)
      if (!h) continue
      const key = `${h.id}|${date}`
      const prev = habitVal.get(key)?.value ?? ctx.logs.find((l) => l.habit_id === h.id && l.date === date)?.value ?? 0
      habitVal.set(key, { habitId: h.id, date, value: h.type === 'quantity' ? Number(prev) + a.value : 1 })
    } else if (a.type === 'mood') {
      journalOf(date).mood = a.mood
    } else if (a.type === 'context_note') {
      out.contextNotes.push(a.text)
    } else if (a.type === 'contact_new') {
      continue
    } else if (a.type === 'contact_log') {
      if (!a.contact_id && !fresh.has(norm(a.contact_name))) continue
      out.contactLogs.push({ contact_id: a.contact_id, contact_name: a.contact_name, date, note: a.text })
    } else if (a.type === 'contact_update') {
      if (a.contact_id) {
        const base = contacts.find((c) => c.id === a.contact_id)
        if (!base) continue
        const p = patched.get(base.id) ?? { base, patch: {} }
        Object.assign(p.patch, contactChange({ ...base, ...p.patch }, a))
        patched.set(base.id, p)
      } else {
        const c = fresh.get(norm(a.contact_name))
        if (c) Object.assign(c, contactChange(c, a))
      }
    } else if (a.type === 'contact_remove') {
      const base = a.contact_id ? contacts.find((c) => c.id === a.contact_id) : null
      if (!base) continue
      const p = patched.get(base.id) ?? { base, patch: {} }
      Object.assign(p.patch, contactRemoval({ ...base, ...p.patch }, a))
      patched.set(base.id, p)
    } else if (a.type === 'task') {
      out.tasks.push({ title: a.title, notes: null, date: a.date, time: a.date ? a.time : null })
    } else if (a.type === 'money') {
      out.money.push({ date: a.date, kind: a.kind, amount: a.amount, concept: a.concept, category: a.category, relevance: null })
    } else if (a.type === 'weight') {
      weights.set(a.date, a.kg)
    } else if (a.type === 'workout') {
      out.workouts.push({
        kind: a.kind,
        title: a.title,
        started_at: new Date(atDayTime(a.date, ctx.today, a.time ?? '', ctx.now)).toISOString(),
        duration_min: a.minutes,
        distance_km: a.km,
        avg_hr: null,
        rpe: a.rpe,
        note: null,
        data: {},
        muscle_groups: [],
      })
    } else if (a.type === 'sleep') {
      const n = nights.get(a.date) ?? {}
      if (a.bed) n.bed_at = bedTimestamp(a.date, a.bed)
      if (a.wake) n.wake_at = wakeTimestamp(a.date, a.wake)
      if (a.quality) n.quality = a.quality
      if (a.note) n.note = n.note ? `${n.note} ${a.note}` : a.note
      nights.set(a.date, n)
    } else if (a.type === 'event') {
      if (ctx.gcal === false) {
        out.tasks.push({ title: a.place ? `${a.title} (${a.place})` : a.title, notes: null, date: a.date, time: a.time })
        continue
      }
      out.events.push(
        a.time
          ? { title: a.title, allDay: false, start: localIso(a.date, a.time), end: localIso(a.date, a.end_time ?? endOf(a.time)), location: a.place, description: null, colorId: null }
          : { title: a.title, allDay: true, start: a.date, end: addDays(a.date, 1), location: a.place, description: null, colorId: null },
      )
    } else if (a.type === 'goal') {
      const g = ctx.goals?.find((x) => x.id === a.goal_id)
      if (!g) continue
      goalVals.set(g.id, goalValue({ current_value: goalVals.get(g.id) ?? g.current_value }, a))
    } else {
      const j = journalOf(date)
      const base = j.note ?? ctx.journal.find((e) => e.date === date)?.note ?? ''
      j.note = base.trim() ? `${base.trimEnd()}\n${a.text}` : a.text
    }
  }
  out.habits = [...habitVal.values()]
  out.journal = [...jour.values()]
  out.contactsNew = [...fresh.values()]
  out.weights = [...weights.entries()].map(([date, weight_kg]) => ({ date, weight_kg }))
  out.sleep = [...nights.entries()].map(([date, patch]) => ({ date, patch }))
  out.goals = [...goalVals.entries()].map(([goal_id, value]) => ({ goal_id, value }))
  out.contactPatches = [...patched.entries()].filter(([, p]) => Object.keys(p.patch).length).map(([id, p]) => ({ id, patch: p.patch }))
  return out
}
