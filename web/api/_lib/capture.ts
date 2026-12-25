// Captura rápida: texto libre («café y creatina, me duele la rodilla», «he comido con Marta, su hija se llama Lucía»)
// → acciones concretas que la app apunta: consumo, hábitos, diario, contactos y notas de contexto.
// Claude (Haiku, salida JSON estructurada) solo propone; el servidor valida cada acción contra el catálogo de consumo,
// los hábitos y los contactos del usuario, y la app las muestra para confirmar antes de escribir nada.
// Entrada: POST /api/insights?section=capture con la sesión de la app (ver api/insights.ts).
import Anthropic from '@anthropic-ai/sdk'
import { RELATIONS, type Relation } from '../../src/features/contacts/types.ts'
import { SUBSTANCES, UNITS, type Substance } from '../../src/features/intake/logic.ts'
import { json } from './finance.ts'

export const CAPTURE_MODEL = 'claude-haiku-5-5'
/** Texto máximo por captura: cabe una nota de voz de un par de minutos. */
export const MAX_TEXT = 2000
/** Tomas máximas de una misma cosa por acción («3 cafés»). */
const MAX_COUNT = 10

export interface CaptureHabit {
  id: string
  name: string
  type: 'boolean' | 'quantity' | 'avoid'
  unit: string | null
  target_qty: number
}

export interface CaptureContact {
  id: string
  name: string
  relation: string
  /** Pistas para saber quién es cuando hay varios con el mismo nombre. */
  address?: string | null
  work?: string | null
  /** Lo que ya se sabe de él: solo se manda de los que nombra el texto, para no duplicar y poder quitar o corregir. */
  likes?: string[] | null
  dislikes?: string[] | null
  gifts?: string[] | null
  kids?: string[] | null
  pets?: string[] | null
  topics?: string[] | null
  tags?: string[] | null
  study?: string | null
  partner?: string | null
  phone?: string | null
  notes?: string | null
}

/** Objetivo con progreso manual (los automáticos se rellenan solos). */
export interface CaptureGoal {
  id: string
  title: string
  unit: string | null
  current_value: number
  target_value: number
}

/** Categorías de PersAcc para los apuntes de dinero. */
export interface CaptureCategory {
  kind: string
  name: string
}

export type CaptureDay = 'today' | 'yesterday'

/** Campos de un contacto que la captura sabe tocar. Listas: se añade; texto: se sustituye; notas: se añade una línea. */
export const CONTACT_LIST_FIELDS = ['likes', 'dislikes', 'gifts', 'kids', 'pets', 'topics', 'tags'] as const
export const CONTACT_TEXT_FIELDS = ['phone', 'email', 'work', 'study', 'address', 'partner', 'relation'] as const
export const CONTACT_FIELDS = [...CONTACT_LIST_FIELDS, ...CONTACT_TEXT_FIELDS, 'notes', 'birthday', 'date'] as const
export type ContactField = (typeof CONTACT_FIELDS)[number]

/** Un contacto posible cuando el nombre no basta para saber quién es. */
export interface ContactChoice {
  id: string
  name: string
}

/**
 * A quién va: un contacto que ya existe (contact_id) o uno que se crea en esta misma captura (contact_id null).
 * Con `choices` no se sabe quién es («Óscar» y hay dos, o ninguno): la app pregunta (uno de ellos, otro o nuevo).
 */
interface ContactTarget {
  contact_id: string | null
  contact_name: string
  choices?: ContactChoice[]
  /** De los candidatos, el que Claude ve más probable por el contexto: la hoja lo deja elegido. */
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
  | { type: 'money'; date: string; kind: MoneyKind; amount: number; concept: string; category: string | null }
  | { type: 'weight'; date: string; kg: number }
  | { type: 'goal'; goal_id: string; mode: 'add' | 'set'; value: number }
  | { type: 'workout'; date: string; time: string | null; kind: WorkoutKind; title: string | null; minutes: number | null; km: number | null; rpe: number | null }
  | { type: 'sleep'; date: string; bed: string | null; wake: string | null; quality: number | null; note: string | null }
  | { type: 'event'; title: string; date: string; time: string | null; end_time: string | null; place: string | null }

export const WORKOUT_KINDS = ['run', 'strength', 'boxing', 'other'] as const
export type WorkoutKind = (typeof WORKOUT_KINDS)[number]

export type MoneyKind = 'GASTO' | 'INGRESO'

export interface CaptureResult {
  actions: CaptureAction[]
  /** Lo que no se ha sabido apuntar, para decírselo al usuario. */
  unparsed: string | null
}

const nullable = (t: string) => ({ type: [t, 'null'] })

/** Esquema de la salida de Claude: una lista plana (todos los campos presentes, null si no aplican). */
export const CAPTURE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['actions', 'unparsed'],
  properties: {
    actions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'day', 'date', 'time', 'end_time', 'bed', 'wake', 'minutes', 'km', 'place', 'substance', 'kind', 'count', 'habit_id', 'goal_id', 'mode', 'value', 'amount', 'category', 'mood', 'text', 'contact', 'name', 'relation', 'field', 'month', 'dom', 'year'],
        properties: {
          type: {
            type: 'string',
            enum: ['intake', 'habit', 'mood', 'note', 'contact_new', 'contact_update', 'contact_log', 'contact_remove', 'context_note', 'task', 'money', 'weight', 'goal', 'workout', 'sleep', 'event'],
          },
          day: { type: 'string', enum: ['today', 'yesterday'] },
          date: nullable('string'),
          end_time: nullable('string'),
          bed: nullable('string'),
          wake: nullable('string'),
          minutes: nullable('number'),
          km: nullable('number'),
          place: nullable('string'),
          goal_id: nullable('string'),
          mode: nullable('string'),
          amount: nullable('number'),
          category: nullable('string'),
          time: nullable('string'),
          substance: nullable('string'),
          kind: nullable('string'),
          count: nullable('integer'),
          habit_id: nullable('string'),
          value: nullable('number'),
          mood: nullable('integer'),
          text: nullable('string'),
          contact: nullable('string'),
          name: nullable('string'),
          relation: nullable('string'),
          field: nullable('string'),
          month: nullable('integer'),
          dom: nullable('integer'),
          year: nullable('integer'),
        },
      },
    },
    unparsed: nullable('string'),
  },
} as const

/** Instrucciones + catálogo del usuario (estable entre capturas: va en el system). */
export function capturePrompt(
  habits: readonly CaptureHabit[],
  contacts: readonly CaptureContact[] = [],
  extra: { goals?: readonly CaptureGoal[]; categories?: readonly CaptureCategory[] } = {},
): string {
  const goals = extra.goals ?? []
  const gl = goals.length
    ? goals.map((g, i) => `- g${i + 1}: «${g.title}» (va por ${g.current_value}${g.unit ? ' ' + g.unit : ''} de ${g.target_value})`).join('\n')
    : '(ninguno)'
  const cats = (k: string) => (extra.categories ?? []).filter((c) => c.kind === k).map((c) => c.name).slice(0, 60).join(', ') || '(ninguna)'
  const units = SUBSTANCES.map((s) => `- ${s}: ${UNITS[s].map((u) => `${u.kind} (${u.label})`).join(', ')}`).join('\n')
  const hab = habits.length
    ? habits
        .map((h) => {
          const kind = h.type === 'quantity' ? `cantidad, objetivo ${h.target_qty}${h.unit ? ' ' + h.unit : ''}` : h.type === 'avoid' ? 'evitar (1 = lo hice)' : 'sí/no (1 = hecho)'
          return `- ${h.id}: «${h.name}» (${kind})`
        })
        .join('\n')
    : '(ninguno)'
  const people = contacts.length ? contacts.map((c, i) => `- c${i + 1}: «${c.name}» (${contactHints(c)})`).join('\n') : '(ninguno)'
  return `Eres el apuntador de LifeDeck, una app personal de seguimiento. El usuario escribe o dicta en español lo que ha hecho o cómo está y tú lo conviertes en acciones. No respondes con texto: solo la estructura pedida.

Tipos de acción:
- intake: algo que ha tomado (cafeína, alcohol, nicotina o suplemento). substance y kind del catálogo; count = cuántas (1 si no lo dice). time = "HH:MM" solo si dice la hora («a las 8», «sobre las 17:30»); si dice un momento vago («esta mañana», «después de comer»), estima una hora razonable; si no dice nada, null.
- habit: un hábito suyo de la lista. habit_id exacto de la lista. value: en sí/no y evitar, 1; en cantidad, lo que suma ahora («2 vasos» → 2).
- mood: cómo se siente, 1 (mal) a 5 (genial). Solo si lo expresa claramente («estoy hecho polvo» = 2, «día genial» = 5).
- note: cualquier otra cosa digna de apuntar en el diario: molestias o dolores (con zona y lado, y gravedad si la dice), síntomas, cómo ha dormido, algo que ha pasado. text breve, en primera persona, en español, sin inventar nada.
- contact_update: un dato nuevo de una persona. contact = su ref de la lista de contactos («c12»), o "new" si es alguien que creas en esta captura (y entonces name = su nombre, igual que en su contact_new). field:
  · likes (le gusta), dislikes (no le gusta), gifts (idea de regalo), kids (hijo/a: su nombre), pets (mascota: nombre y animal, «Rex (perro)»), topics (tema para preguntarle la próxima vez), tags (etiqueta: «gym», «uni»): text = UN elemento corto; varios elementos, varias acciones.
  · address (dónde vive: calle, piso, barrio o ciudad, tal cual lo dice: «3º B», «C/ Mayor 3», «Getafe»): text = el valor nuevo.
  · phone, email, work (dónde trabaja o de qué), study (qué estudia o dónde), partner (nombre de su pareja), relation (pareja|familia|amigos|trabajo|otros): text = el valor nuevo.
  · notes: cualquier otro dato suyo que merezca guardarse; text = una frase breve en tercera persona.
  · birthday: su cumpleaños; month (1-12), dom (día), year solo si se sabe el año de nacimiento («cumple 30 este año» también vale).
  · date: otra fecha suya (aniversario, santo…); text = qué es, month, dom y year si lo dice.
- contact_log: ha hablado o quedado con alguien («he comido con Marta», «me ha llamado mi madre»). contact como en contact_update; day; text = de qué hablaron o qué hicieron, breve, o null.
- contact_new: alguien nuevo («he conocido a…», «mi nueva compañera Ana…») que no está en la lista y de quien da datos para guardar. name = nombre como lo dice (con apellido si lo da); relation (pareja|familia|amigos|trabajo|otros; otros si no está claro). Si solo lo menciona de pasada sin nada que guardar, no lo crees.
- contact_remove: algo de una persona que ya no vale («ya no le gusta el sushi», «ha dejado el trabajo», «Rex murió», «borra su teléfono»). contact como en contact_update; field = el campo; text = el elemento a quitar tal como está guardado (mira «Lo que ya sabes»), o null en campos de un solo valor. Si lo que cambia es el valor («ahora trabaja en Correos»), es contact_update, no esto.
- context_note: un hecho duradero sobre el propio usuario, no sobre otra persona (dónde vive él o trabaja, un objetivo, una alergia, un gusto suyo) que sirva para entenderle en el futuro. text breve en segunda persona («Teletrabajas los viernes»). Lo del día va a note, no aquí.
- task: algo que tiene que hacer («tengo que llamar al dentista», «recuérdame comprar pan el viernes», «mañana a las 10 reunión con Pedro»). text = la tarea, breve, en infinitivo o como la diría él («Llamar al dentista»); date = "YYYY-MM-DD" si dice cuándo (calcula «mañana», «el viernes», «el 3» desde la fecha de hoy), si no null; time = "HH:MM" solo con date y si dice la hora.
- money: un gasto o ingreso («he gastado 12 € en el súper», «me han pagado 300 de la clase», «cena 45 euros»). kind = "gasto" o "ingreso"; amount = importe en euros (positivo, con decimales si los dice); text = concepto breve («Súper», «Cena con Ana»); category = una de sus categorías de ese tipo si encaja clara, si no null.
- weight: cuánto pesa («peso 78,4», «me he pesado: 80 kilos»). value = kilos.
- workout: un entreno que ha hecho («he corrido 5 km en 28 minutos», «pesas una hora», «boxeo»). kind = run (correr), strength (pesas, gimnasio, fuerza), boxing (boxeo) u other (lo demás: bici, nadar, pádel…); text = título breve solo si aporta («Pádel», «Pierna»), si no null; minutes y km si los dice; value = esfuerzo 1-10 solo si lo dice («muy duro» = 8); time = "HH:MM" si dice la hora; day o date como en money.
- sleep: cómo ha dormido la noche que acaba ese día («anoche me acosté a la 1 y me levanté a las 7:30», «he dormido fatal»). bed y wake = "HH:MM" si las dice; value = calidad 1-5 solo si la valora («fatal» = 1, «genial» = 5); text = nota breve si cuenta algo (despertares, pesadillas), si no null; day = "today" para la noche pasada.
- event: una cita con hora o día concretos para el calendario («el jueves a las 18 dentista», «cena con Ana el sábado a las 21:30 en La Tagliatella»). text = título; date = "YYYY-MM-DD"; time = inicio "HH:MM" o null si es de todo el día; end_time = fin si lo dice; place = sitio si lo dice. Lo que es un recado sin cita («llamar al dentista») es task.
- goal: avance en uno de sus objetivos de la lista. goal_id = su ref («g3»); mode = "add" si suma («he leído 30 páginas» → 30) o "set" si dice el total («ya voy por 12 km») ; value = el número.

Reglas:
- day = "yesterday" solo si lo dice («ayer», «anoche» para algo de antes de dormir); si no, "today". En money y weight, si dice otro día reciente («el lunes gasté…»), date = "YYYY-MM-DD"; si no, date = null y vale day.
- Elige el kind más cercano: «café» → coffee, «cortado» o «café solo» → espresso, «una cerveza» o «una birra» → beer_m, «una caña» → beer_s, «un cubata» o «un gin-tonic» → mixed, «un red bull» o «un monster» → energy o energy_l.
- Si algo encaja como hábito y como consumo (p. ej. un hábito «Creatina»), apunta solo el consumo, salvo que el hábito no tenga equivalente en el catálogo.
- No dupliques: cada cosa dicha, una acción. No inventes cosas que no ha dicho. Si «Lo que ya sabes» de una persona ya tiene ese dato igual, no lo repitas; si lo contradice («ya no…», «ahora…»), corrígelo con contact_remove o contact_update.
- Si algo encaja en un objetivo y en un hábito, apúntalo en los dos solo si son cosas distintas; si no, en el hábito.
- Lo que no sepas encajar en nada, ponlo literal en unparsed; si todo encaja, unparsed = null.
- Contactos: en contact_update y contact_log, name = siempre el nombre tal como lo dice («Óscar», «mi madre»). Reconoce a la persona aunque la nombre distinto («mi madre» si hay una «Mamá» o familia evidente, solo el nombre de pila si no hay duda). Si puede ser más de uno (hay dos «Óscar»), elige en contact el más probable por lo que dice y por lo que sabes de cada uno (dónde vive, dónde trabaja, relación): la app le enseñará tu elección junto a los demás para que confirme. Si habla de alguien como conocido pero no ves a nadie que encaje, no lo dejes en unparsed ni lo crees: haz la acción igual con contact = null, y la app le preguntará quién es. Datos de alguien que no es un contacto suyo pero sí su familiar (la hija de Marta) van en el contacto de Marta (kids), no en uno nuevo.
- Los campos que no aplican a un tipo van a null.

Catálogo de consumo (substance: kind (nombre)):
${units}

Hábitos del usuario (id: nombre):
${hab}

Objetivos del usuario (ref: nombre (progreso)):
${gl}

Categorías de gasto: ${cats('GASTO')}
Categorías de ingreso: ${cats('INGRESO')}

Contactos del usuario (ref: nombre (relación; dónde vive; trabajo)):
${people}`
}

/** Relación y lo que ayuda a distinguir a dos con el mismo nombre. */
function contactHints(c: CaptureContact): string {
  const bits = [c.relation]
  const address = c.address?.trim()
  const work = c.work?.trim()
  if (address) bits.push(`vive en ${address.slice(0, 60)}`)
  if (work) bits.push(`trabaja en ${work.slice(0, 60)}`)
  return bits.join('; ')
}

/** Personas que nombra el texto (por palabras de su nombre), como mucho estas: de ellas se manda lo que ya se sabe. */
const MAX_KNOWN = 6
const KNOWN_FIELDS: [keyof CaptureContact, string][] = [
  ['likes', 'le gusta'],
  ['dislikes', 'no le gusta'],
  ['gifts', 'ideas de regalo'],
  ['kids', 'hijos'],
  ['pets', 'mascotas'],
  ['topics', 'preguntarle por'],
  ['tags', 'etiquetas'],
  ['work', 'trabajo'],
  ['study', 'estudios'],
  ['address', 'vive en'],
  ['partner', 'pareja'],
  ['phone', 'teléfono'],
  ['notes', 'notas'],
]

/** «Lo que ya sabes» de los contactos que salen en el texto, con su ref; '' si no nombra a nadie conocido. */
export function knownAbout(text: string, contacts: readonly CaptureContact[]): string {
  const said = new Set(words(text))
  const lines: string[] = []
  contacts.forEach((c, i) => {
    if (lines.length >= MAX_KNOWN) return
    if (!words(c.name).some((w) => w.length >= 3 && said.has(w))) return
    const bits = KNOWN_FIELDS.flatMap(([k, label]) => {
      const v = c[k]
      const t = Array.isArray(v) ? v.filter(Boolean).join(', ') : typeof v === 'string' ? v.trim() : ''
      return t ? [`${label}: ${t.replace(/\s+/g, ' ').slice(0, 200)}`] : []
    })
    lines.push(`- c${i + 1} «${c.name}»: ${bits.length ? bits.join('; ') : 'nada guardado aún'}`)
  })
  return lines.length ? `Lo que ya sabes de las personas que nombra:\n${lines.join('\n')}` : ''
}

const ISO = /^\d{4}-\d{2}-\d{2}$/
/** Días entre dos fechas ISO (b - a). */
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
const shiftDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
/** Fecha dicha si es válida y cae en [hoy+from, hoy+to] días; null si no. */
function dateIn(v: unknown, today: string | null, from: number, to: number): string | null {
  if (typeof v !== 'string' || !ISO.test(v) || !today || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) return null
  const d = daysBetween(today, v)
  return d >= from && d <= to ? v : null
}
/** Hasta cuántos días atrás vale una fecha dicha para gastos y peso. */
const PAST_DAYS = 31
/** Día de algo ya hecho: la fecha dicha o, sin ella, hoy/ayer. null = fecha futura o demasiado antigua: no se apunta en otro día. */
function pastDay(r: Record<string, unknown>, day: CaptureDay, today: string): string | null {
  if (typeof r.date === 'string' && r.date.trim()) return dateIn(r.date.trim(), today, -PAST_DAYS, 0)
  return day === 'yesterday' ? shiftDay(today, -1) : today
}
/** Hasta cuándo vale la fecha de una tarea. */
const TASK_DAYS = 366

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
/** Acciones máximas por captura (una nota de voz larga puede traer muchas). */
const MAX_ACTIONS = 30

const clean = (v: unknown, max: number): string | null => {
  const t = typeof v === 'string' ? v.trim().slice(0, max).trim() : ''
  return t || null
}
const normName = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
/** Palabras que no identifican a nadie («mi amigo Óscar», «la de Getafe»). */
const FILLER = new Set(['mi', 'mis', 'el', 'la', 'los', 'las', 'de', 'del', 'y', 'amigo', 'amiga', 'tio', 'tia', 'primo', 'prima'])
const words = (s: string) => normName(s).split(/[^a-z0-9ñ]+/).filter((w) => w && !FILLER.has(w))
/** Contactos cuyo nombre tiene todas las palabras dichas («Óscar» → «Óscar Pérez», «Óscar Navarro»). */
export function contactsNamed(name: string, contacts: readonly CaptureContact[]): CaptureContact[] {
  const said = words(name)
  if (!said.length) return []
  return contacts.filter((c) => {
    const own = words(c.name)
    return said.every((w) => own.includes(w))
  })
}
/** Candidatos que se ofrecen como mucho cuando hay que preguntar quién es. */
const MAX_CHOICES = 8
/** Número en [lo, hi] redondeado a `dec` decimales; null si no. */
const num = (v: unknown, lo: number, hi: number, dec: number): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  if (!Number.isFinite(n) || n < lo || n > hi) return null
  const k = 10 ** dec
  return Math.round(n * k) / k
}
const int = (v: unknown, lo: number, hi: number): number | null => {
  const n = Number(v)
  return Number.isInteger(n) && n >= lo && n <= hi ? n : null
}

/** Valor validado de un campo de contacto; null si no sirve. */
function contactValue(field: ContactField, r: Record<string, unknown>): { text: string | null; month: number | null; dom: number | null; year: number | null } | null {
  const none = { month: null, dom: null, year: null }
  if (field === 'birthday' || field === 'date') {
    const month = int(r.month, 1, 12)
    const dom = int(r.dom, 1, 31)
    if (!month || !dom) return null
    const label = field === 'date' ? clean(r.text, 40) : null
    if (field === 'date' && !label) return null
    return { text: label, month, dom, year: int(r.year, 1900, 2100) }
  }
  const max = field === 'notes' ? 500 : field === 'address' ? 160 : field === 'email' ? 120 : field === 'phone' ? 40 : (CONTACT_LIST_FIELDS as readonly string[]).includes(field) ? 80 : 120
  const text = clean(r.text, max)
  if (!text) return null
  if (field === 'relation' && !RELATIONS.includes(text as Relation)) return null
  if (field === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return null
  return { text, ...none }
}

/** Valida y normaliza lo que devuelve Claude: lo que no cuadra con el catálogo o los hábitos se descarta. */
export function sanitizeCapture(
  raw: unknown,
  habits: readonly CaptureHabit[],
  contacts: readonly CaptureContact[] = [],
  ctx: { goals?: readonly CaptureGoal[]; today?: string | null } = {},
): CaptureResult {
  const today = ctx.today && ISO.test(ctx.today) ? ctx.today : null
  const goalByRef = new Map((ctx.goals ?? []).map((g, i) => [`g${i + 1}`, g]))
  const obj = (raw && typeof raw === 'object' ? raw : {}) as { actions?: unknown; unparsed?: unknown }
  const list = (Array.isArray(obj.actions) ? obj.actions : []).slice(0, MAX_ACTIONS)
  const byId = new Map(habits.map((h) => [h.id, h]))
  const actions: CaptureAction[] = []
  const dropped: string[] = []
  // Contactos: los refs «c12» del prompt → id real; los nuevos de esta captura, por nombre.
  const byRef = new Map(contacts.map((c, i) => [`c${i + 1}`, c]))
  const byName = new Map(contacts.map((c) => [normName(c.name), c]))
  const fresh = new Map<string, string>()
  for (const a of list) {
    const r = (a && typeof a === 'object' ? a : {}) as Record<string, unknown>
    if (r.type !== 'contact_new') continue
    const name = clean(r.name, 80)
    if (!name || byName.has(normName(name)) || fresh.has(normName(name))) continue
    fresh.set(normName(name), name)
    const relation = RELATIONS.includes(r.relation as Relation) ? (r.relation as Relation) : 'otros'
    actions.push({ type: 'contact_new', name, relation })
  }
  const target = (r: Record<string, unknown>): ContactTarget | null => {
    const known = byRef.get(String(r.contact ?? ''))
    const name = clean(r.name, 80)
    if (known) {
      // Ha elegido uno, pero si hay más con ese nombre («Óscar») la hoja pregunta con su elección ya marcada.
      const like = name ? contactsNamed(name, contacts) : []
      if (!name || like.length < 2 || !like.some((c) => c.id === known.id)) return { contact_id: known.id, contact_name: known.name }
      const rest = like.filter((c) => c.id !== known.id).slice(0, MAX_CHOICES - 1)
      return { contact_id: null, contact_name: name, choices: [known, ...rest].map((c) => ({ id: c.id, name: c.name })), suggested: known.id }
    }
    if (!name) return null
    const same = byName.get(normName(name))
    if (same) return { contact_id: same.id, contact_name: same.name }
    const added = fresh.get(normName(name))
    if (added) return { contact_id: null, contact_name: added }
    // Ni ref ni nombre exacto: si solo un contacto encaja («Óscar» → «Óscar Pérez»), es ese; si no, se pregunta.
    const like = contactsNamed(name, contacts)
    if (like.length === 1) return { contact_id: like[0].id, contact_name: like[0].name }
    return { contact_id: null, contact_name: name, choices: like.slice(0, MAX_CHOICES).map((c) => ({ id: c.id, name: c.name })) }
  }
  for (const a of list) {
    if (!a || typeof a !== 'object') continue
    const r = a as Record<string, unknown>
    const day: CaptureDay = r.day === 'yesterday' ? 'yesterday' : 'today'
    if (r.type === 'intake') {
      const substance = r.substance as Substance
      const kind = String(r.kind ?? '')
      if (!SUBSTANCES.includes(substance) || !UNITS[substance].some((u) => u.kind === kind)) {
        if (kind) dropped.push(kind)
        continue
      }
      const count = Math.min(MAX_COUNT, Math.max(1, Math.round(Number(r.count) || 1)))
      const time = typeof r.time === 'string' && HHMM.test(r.time) ? r.time : null
      actions.push({ type: 'intake', day, time, substance, kind, count })
    } else if (r.type === 'habit') {
      const h = byId.get(String(r.habit_id ?? ''))
      const value = Number(r.value)
      if (!h || !(value > 0)) continue
      actions.push({ type: 'habit', day, habit_id: h.id, value: h.type === 'quantity' ? Math.min(value, 10_000) : 1 })
    } else if (r.type === 'mood') {
      const mood = Math.round(Number(r.mood))
      if (mood >= 1 && mood <= 5) actions.push({ type: 'mood', day, mood: mood as 1 | 2 | 3 | 4 | 5 })
    } else if (r.type === 'note') {
      const text = typeof r.text === 'string' ? r.text.trim().slice(0, 300) : ''
      if (text) actions.push({ type: 'note', day, text })
    } else if (r.type === 'context_note') {
      const text = clean(r.text, 300)
      if (text) actions.push({ type: 'context_note', text })
    } else if (r.type === 'contact_log') {
      const t = target(r)
      if (t) actions.push({ type: 'contact_log', day, ...t, text: clean(r.text, 300) })
    } else if (r.type === 'contact_update') {
      const field = r.field as ContactField
      if (!CONTACT_FIELDS.includes(field)) continue
      const t = target(r)
      if (!t) continue
      const u = contactValue(field, r)
      if (u) actions.push({ type: 'contact_update', ...t, field, ...u })
      // Dicho pero no válido (correo mal, día 3 del mes 13): que se vea en «Sin apuntar».
      else dropped.push([t.contact_name, clean(r.text, 120) ?? (r.dom && r.month ? `${String(r.dom)}/${String(r.month)}` : null)].filter(Boolean).join(': '))
    } else if (r.type === 'contact_remove') {
      const field = r.field as ContactField
      // Se quita un elemento de una lista o se vacía un campo de un valor; cumpleaños y fechas, desde la ficha.
      const list = (CONTACT_LIST_FIELDS as readonly string[]).includes(field)
      if (!list && !(CONTACT_TEXT_FIELDS as readonly string[]).includes(field)) continue
      if (field === 'relation') continue
      const text = clean(r.text, 120)
      if (list && !text) continue
      const t = target(r)
      if (t) actions.push({ type: 'contact_remove', ...t, field, text: list ? text : null })
    } else if (r.type === 'task') {
      const title = clean(r.text, 200)
      if (!title) continue
      const date = dateIn(r.date, today, -1, TASK_DAYS)
      const time = date && typeof r.time === 'string' && HHMM.test(r.time) ? r.time : null
      actions.push({ type: 'task', title, date, time })
    } else if (r.type === 'money') {
      const kind: MoneyKind | null = r.kind === 'gasto' ? 'GASTO' : r.kind === 'ingreso' ? 'INGRESO' : null
      const amount = Math.round(Number(r.amount) * 100) / 100
      const concept = clean(r.text, 120)
      if (!kind || !(amount > 0 && amount < 1_000_000) || !today) continue
      const date = pastDay(r, day, today)
      if (!concept || !date) {
        dropped.push([concept, `${String(amount).replace('.', ',')} €`, !date && String(r.date)].filter(Boolean).join(' '))
        continue
      }
      const category = clean(r.category, 100)
      actions.push({ type: 'money', date, kind, amount, concept, category })
    } else if (r.type === 'weight') {
      const kg = Math.round(Number(r.value) * 10) / 10
      if (!(kg >= 20 && kg <= 300) || !today) continue
      const date = pastDay(r, day, today)
      if (!date) {
        dropped.push(`${String(kg).replace('.', ',')} kg ${String(r.date)}`)
        continue
      }
      actions.push({ type: 'weight', date, kg })
    } else if (r.type === 'workout') {
      const kind = WORKOUT_KINDS.includes(r.kind as WorkoutKind) ? (r.kind as WorkoutKind) : null
      if (!kind || !today) continue
      const date = pastDay(r, day, today)
      if (!date) {
        dropped.push(`${clean(r.text, 80) ?? 'entreno'} ${String(r.date)}`)
        continue
      }
      const time = typeof r.time === 'string' && HHMM.test(r.time) ? r.time : null
      const minutes = num(r.minutes, 1, 1440, 0)
      const km = num(r.km, 0.1, 500, 2)
      const rpe = int(r.value, 1, 10)
      actions.push({ type: 'workout', date, time, kind, title: clean(r.text, 80), minutes, km, rpe })
    } else if (r.type === 'sleep') {
      if (!today) continue
      const date = pastDay(r, day, today)
      if (!date) {
        dropped.push(`sueño ${String(r.date)}`)
        continue
      }
      const bed = typeof r.bed === 'string' && HHMM.test(r.bed) ? r.bed : null
      const wake = typeof r.wake === 'string' && HHMM.test(r.wake) ? r.wake : null
      const quality = int(r.value, 1, 5)
      const note = clean(r.text, 300)
      if (bed || wake || quality || note) actions.push({ type: 'sleep', date, bed, wake, quality, note })
    } else if (r.type === 'event') {
      const title = clean(r.text, 200)
      const date = dateIn(r.date, today, 0, TASK_DAYS)
      if (!title || !date) {
        if (title) dropped.push(title)
        continue
      }
      const time = typeof r.time === 'string' && HHMM.test(r.time) ? r.time : null
      const end = time && typeof r.end_time === 'string' && HHMM.test(r.end_time) && r.end_time > time ? r.end_time : null
      actions.push({ type: 'event', title, date, time, end_time: end, place: clean(r.place, 120) })
    } else if (r.type === 'goal') {
      const g = goalByRef.get(String(r.goal_id ?? ''))
      const value = Number(r.value)
      const mode = r.mode === 'set' ? 'set' : 'add'
      if (!g || !Number.isFinite(value) || Math.abs(value) > 1e7 || (mode === 'add' && value === 0)) continue
      actions.push({ type: 'goal', goal_id: g.id, mode, value: Math.round(value * 1000) / 1000 })
    }
  }
  const left = [typeof obj.unparsed === 'string' ? obj.unparsed.trim() : '', ...dropped].filter(Boolean).join(' · ')
  return { actions, unparsed: left ? left.slice(0, 300) : null }
}

export interface CaptureDeps {
  habits: () => Promise<CaptureHabit[]>
  contacts?: () => Promise<CaptureContact[]>
  goals?: () => Promise<CaptureGoal[]>
  categories?: () => Promise<CaptureCategory[]>
  /** Llama al modelo: system + mensaje del usuario → JSON (texto). */
  complete: (system: string, user: string) => Promise<string>
}

/** POST { text, local: "2026-12-01T18:30", weekday: "martes" } → CaptureResult. */
export async function handleCapture(req: Request, deps: CaptureDeps): Promise<Response> {
  if (req.method.toUpperCase() !== 'POST') return json({ error: 'method_not_allowed' }, 405)
  const body = (await req.json().catch(() => null)) as { text?: unknown; local?: unknown; weekday?: unknown } | null
  const text = typeof body?.text === 'string' ? body.text.trim() : ''
  if (!text) return json({ error: 'empty' }, 400)
  if (text.length > MAX_TEXT) return json({ error: 'too_long' }, 400)
  const local = typeof body?.local === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(body.local) ? body.local : null
  const weekday = typeof body?.weekday === 'string' ? body.weekday.slice(0, 12) : ''
  // Objetivos y categorías son extra: si fallan, la captura sigue sin ellos.
  const soft = <T>(f?: () => Promise<T[]>) => (f ? f().catch((e: unknown) => (console.error('capture context', e instanceof Error ? e.message : String(e)), [] as T[])) : Promise.resolve([] as T[]))
  const [habits, contacts, goals, categories] = await Promise.all([deps.habits(), deps.contacts?.() ?? [], soft(deps.goals), soft(deps.categories)])
  const when = local ? `Ahora es ${weekday ? weekday + ' ' : ''}${local.replace('T', ', ')} (hora local).` : ''
  const known = knownAbout(text, contacts)
  const user = [when, known, `<texto>\n${text}\n</texto>`].filter(Boolean).join('\n\n')
  const out = await deps.complete(capturePrompt(habits, contacts, { goals, categories }), user)
  let parsed: unknown
  try {
    parsed = JSON.parse(out)
  } catch {
    return json({ error: 'bad_model_output' }, 502)
  }
  return json(sanitizeCapture(parsed, habits, contacts, { goals, today: local?.slice(0, 10) ?? null }))
}

/** Cliente real: Haiku con salida JSON estructurada. null si falta ANTHROPIC_API_KEY. */
export function anthropicComplete(env: Record<string, string | undefined> = process.env): CaptureDeps['complete'] | null {
  const apiKey = env.ANTHROPIC_API_KEY?.trim()
  if (!apiKey) return null
  const client = new Anthropic({ apiKey, timeout: 25_000, maxRetries: 1 })
  return async (system, user) => {
    const res = await client.messages.create({
      model: CAPTURE_MODEL,
      max_tokens: 4000,
      system,
      messages: [{ role: 'user', content: user }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema: CAPTURE_SCHEMA as unknown as Record<string, unknown> } },
    })
    if (res.stop_reason === 'refusal') return '{"actions":[],"unparsed":null}'
    return res.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
  }
}
