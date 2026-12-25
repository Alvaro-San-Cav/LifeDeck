// Datos de Contactos: contacts y contact_logs (0028_contacts.sql), con RLS por usuario.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import { norm, type ParsedContact } from './logic'
import type { Contact, ContactInput, ContactLog } from './types'

// Tablas sin tipar en el cliente generado.
const db = { from: (t: 'contacts' | 'contact_logs') => supabase.from(t as never) }

export const contactKeys = {
  all: ['contacts'] as const,
  list: ['contacts', 'list'] as const,
  logs: (id: string) => ['contacts', 'logs', id] as const,
}

const COLS = 'id, name, relation, birth_month, birth_day, birth_year, phone, email, likes, dislikes, gifts, dates, notes, every_days, last_contact, circle, tags, via_id, via_label, work, study, address, partner, kids, pets, topics, created_at'

export function useContacts() {
  return useQuery({
    queryKey: contactKeys.list,
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Contact[]> => {
      const { data, error } = await db.from('contacts').select(COLS).order('name', { ascending: true }).limit(5000)
      if (error) throw error
      return ((data ?? []) as Contact[]).map((c) => ({
        ...c,
        likes: c.likes ?? [],
        dislikes: c.dislikes ?? [],
        gifts: c.gifts ?? [],
        dates: c.dates ?? [],
        tags: c.tags ?? [],
        kids: c.kids ?? [],
        pets: c.pets ?? [],
        topics: c.topics ?? [],
      }))
    },
  })
}

export function useSaveContact() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (c: ContactInput): Promise<Contact> => {
      const row = { ...c, updated_at: new Date().toISOString() }
      const q = c.id ? db.from('contacts').update(row as never).eq('id', c.id) : db.from('contacts').insert(row as never)
      const { data, error } = await q.select(COLS).single()
      if (error) throw error
      return data as Contact
    },
    onSettled: () => qc.invalidateQueries({ queryKey: contactKeys.list }),
  })
}

/** Cambia solo unos campos (la captura rápida: «a Marta le gusta el sushi»). */
export function usePatchContact() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<Omit<ContactInput, 'id'>> }) => {
      const { error } = await db
        .from('contacts')
        .update({ ...patch, updated_at: new Date().toISOString() } as never)
        .eq('id', id)
      if (error) throw error
    },
    onSettled: () => qc.invalidateQueries({ queryKey: contactKeys.list }),
  })
}

export function useDeleteContact() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from('contacts').delete().eq('id', id)
      if (error) throw error
    },
    onSettled: () => qc.invalidateQueries({ queryKey: contactKeys.all }),
  })
}

export function useContactLogs(contactId: string | null) {
  return useQuery({
    queryKey: contactKeys.logs(contactId ?? ''),
    enabled: isSupabaseConfigured && Boolean(contactId),
    queryFn: async (): Promise<ContactLog[]> => {
      const { data, error } = await db.from('contact_logs').select('id, contact_id, date, note').eq('contact_id', contactId!).order('date', { ascending: false }).limit(200)
      if (error) throw error
      return (data ?? []) as ContactLog[]
    },
  })
}

/** Apunta que hablaste con alguien y adelanta su «última vez» si es más reciente. */
export function useAddContactLog() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ contact, date, note }: { contact: Pick<Contact, 'id' | 'last_contact'>; date: string; note?: string | null }) => {
      // La ficha primero: repetirla no cambia nada, así que si algo falla se puede reintentar sin duplicar el registro.
      if (!contact.last_contact || date > contact.last_contact) {
        const r = await db.from('contacts').update({ last_contact: date } as never).eq('id', contact.id)
        if (r.error) throw r.error
      }
      const { error } = await db.from('contact_logs').insert({ contact_id: contact.id, date, note: note?.trim() ? note.trim().slice(0, 1000) : null } as never)
      if (error) throw error
    },
    onSettled: (_d, _e, v) => {
      qc.invalidateQueries({ queryKey: contactKeys.list })
      qc.invalidateQueries({ queryKey: contactKeys.logs(v.contact.id) })
    },
  })
}

export function useDeleteContactLog() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ log, remaining }: { log: ContactLog; remaining: ContactLog[] }) => {
      const { error } = await db.from('contact_logs').delete().eq('id', log.id)
      if (error) throw error
      // La «última vez» pasa a ser el registro más reciente que quede.
      const last = remaining.filter((l) => l.id !== log.id).reduce<string | null>((a, l) => (!a || l.date > a ? l.date : a), null)
      const r = await db.from('contacts').update({ last_contact: last } as never).eq('id', log.contact_id)
      if (r.error) throw r.error
    },
    onSettled: (_d, _e, v) => {
      qc.invalidateQueries({ queryKey: contactKeys.list })
      qc.invalidateQueries({ queryKey: contactKeys.logs(v.log.contact_id) })
    },
  })
}

/**
 * Importa un .vcf. Si la tarjeta trae el ID de LifeDeck (archivo sacado con «Descargar») y ese
 * contacto existe, se sobrescribe con lo del archivo (menos fechas señaladas y «última vez»).
 * El resto: contactos nuevos por nombre. Los que ya existen reciben lo que les faltaba (cumpleaños,
 * trabajo, círculo, familia) y suman etiquetas. Después vincula cada uno con su `via_name` si existe.
 */
export function useImportContacts() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ incoming, existing }: { incoming: ParsedContact[]; existing: Contact[] }) => {
      const byName = new Map(existing.map((c) => [norm(c.name), c]))
      const byId = new Map(existing.map((c) => [c.id, c]))
      const ids = new Map(existing.map((c) => [norm(c.name), c.id]))
      const fresh: ContactInput[] = []
      const vias: { name: string; via: string; label: string | null }[] = []
      let updated = 0
      const seen = new Set<string>()
      for (const { via_name, id, ...c } of incoming) {
        const k = norm(c.name)
        if (seen.has(k)) continue
        seen.add(k)
        if (via_name) vias.push({ name: c.name, via: via_name, label: c.via_label })
        const own = id ? byId.get(id) : undefined
        if (own) {
          const { dates: _d, last_contact: _l, via_id: _v, ...rest } = c
          const row: Partial<typeof rest> & Record<string, unknown> = { ...rest, via_id: null, via_label: via_name ? c.via_label : null, updated_at: new Date().toISOString() }
          // Los .vcf descargados antes no llevaban la dirección: que falte no significa que la hayas quitado.
          if (row.address === null) delete row.address
          const { error } = await db.from('contacts').update(row as never).eq('id', own.id)
          if (error) throw error
          ids.delete(norm(own.name))
          ids.set(k, own.id)
          updated++
          continue
        }
        const old = byName.get(k)
        if (!old) {
          fresh.push(c)
          continue
        }
        const patch: Partial<ContactInput> = {}
        if (!old.birth_month && c.birth_month) Object.assign(patch, { birth_month: c.birth_month, birth_day: c.birth_day, birth_year: c.birth_year })
        if (!old.work && c.work) patch.work = c.work
        if (!old.study && c.study) patch.study = c.study
        if (!old.address && c.address) patch.address = c.address
        if (!old.partner && c.partner) patch.partner = c.partner
        if (!old.kids.length && c.kids.length) patch.kids = c.kids
        if (!old.pets.length && c.pets.length) patch.pets = c.pets
        if (!old.circle && c.circle) patch.circle = c.circle
        // «amigos» es el valor por defecto: si el archivo trae otra relación, manda el archivo.
        if (old.relation === 'amigos' && c.relation !== 'amigos') patch.relation = c.relation
        const newTags = c.tags.filter((t) => !old.tags.some((o) => norm(o) === norm(t)))
        if (newTags.length) patch.tags = [...old.tags, ...newTags]
        if (Object.keys(patch).length) {
          const { error } = await db.from('contacts').update(patch as never).eq('id', old.id)
          if (error) throw error
          updated++
        }
      }
      for (let i = 0; i < fresh.length; i += 200) {
        const { data, error } = await db.from('contacts').insert(fresh.slice(i, i + 200) as never).select('id, name')
        if (error) throw error
        for (const r of (data ?? []) as { id: string; name: string }[]) ids.set(norm(r.name), r.id)
      }
      let linked = 0
      for (const v of vias) {
        const id = ids.get(norm(v.name))
        const via = ids.get(norm(v.via))
        if (!id || !via || id === via) continue
        const { error } = await db.from('contacts').update({ via_id: via, via_label: v.label } as never).eq('id', id)
        if (error) throw error
        linked++
      }
      return { added: fresh.length, updated, linked }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: contactKeys.list }),
  })
}
