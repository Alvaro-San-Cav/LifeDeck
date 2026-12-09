// Tipos de Contactos (tablas contacts y contact_logs, 0028_contacts.sql + 0039_contacts_more.sql).

export const RELATIONS = ['pareja', 'familia', 'amigos', 'trabajo', 'otros'] as const
export type Relation = (typeof RELATIONS)[number]

export const RELATION_LABEL: Record<Relation, string> = {
  pareja: 'Pareja',
  familia: 'Familia',
  amigos: 'Amigos',
  trabajo: 'Trabajo',
  otros: 'Otros',
}

/** Círculo de cercanía (capas tipo Dunbar), de más a menos cercano. */
export const CIRCLES = ['intimo', 'cercano', 'amigo', 'conocido'] as const
export type Circle = (typeof CIRCLES)[number]
export const CIRCLE_LABEL: Record<Circle, string> = { intimo: 'Íntimo', cercano: 'Cercano', amigo: 'Amigo', conocido: 'Conocido' }
/** Frecuencia sugerida al elegir círculo (días); conocido = sin objetivo. */
export const CIRCLE_EVERY: Record<Circle, number | null> = { intimo: 7, cercano: 30, amigo: 90, conocido: null }

export type ContactDate = { label: string; month: number; day: number; year?: number | null }

export type Contact = {
  id: string
  name: string
  relation: Relation
  birth_month: number | null
  birth_day: number | null
  birth_year: number | null
  phone: string | null
  email: string | null
  likes: string[]
  dislikes: string[]
  gifts: string[]
  dates: ContactDate[]
  notes: string | null
  every_days: number | null
  /** 'YYYY-MM-DD' */
  last_contact: string | null
  circle: Circle | null
  /** Etiquetas libres: uni, erasmus, gym… */
  tags: string[]
  /** Contacto al que está vinculado (p. ej. Nora) y cómo («primo»). */
  via_id: string | null
  via_label: string | null
  work: string | null
  study: string | null
  /** Dónde vive, texto libre («C/ Mayor 3, 3º B»). */
  address: string | null
  partner: string | null
  kids: string[]
  pets: string[]
  /** Temas para hablar o preguntar la próxima vez. */
  topics: string[]
  created_at?: string
}

export type ContactInput = Omit<Contact, 'id' | 'created_at'> & { id?: string }

export type ContactLog = {
  id: string
  contact_id: string
  /** 'YYYY-MM-DD' */
  date: string
  note: string | null
}
