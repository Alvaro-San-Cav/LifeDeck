// Ficha de un contacto: ver (con «Hablé hoy» e historial) y editar.
import { useState, type ReactNode } from 'react'
import { MapPin, Mail, Phone, Trash2 } from 'lucide-react'
import { Link } from 'react-router'
import { Button, Field, Input, Segmented, Sheet, cx } from '../../components/ui'
import { todayLocal } from '../../lib/dates'
import { usePlaces } from '../map/api'
import { contactPlaces } from '../map/places'
import { useAddContactLog, useContactLogs, useDeleteContact, useDeleteContactLog, useSaveContact } from './api'
import { ageOn, dayMonthText, emptyInput, inDaysText, nextOccurrence, sinceText, tags, validBirthday } from './logic'
import { CIRCLES, CIRCLE_EVERY, CIRCLE_LABEL, RELATIONS, RELATION_LABEL, type Circle, type Contact, type ContactDate, type ContactInput, type Relation } from './types'

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const EVERY: { value: string; label: string }[] = [
  { value: '', label: 'Sin objetivo' },
  { value: '7', label: 'Cada semana' },
  { value: '14', label: 'Cada 2 semanas' },
  { value: '30', label: 'Cada mes' },
  { value: '60', label: 'Cada 2 meses' },
  { value: '90', label: 'Cada 3 meses' },
  { value: '180', label: 'Cada 6 meses' },
  { value: '365', label: 'Cada año' },
]
const SELECT =
  'w-full min-h-12 bg-surface-2 px-3 text-text shadow-[inset_0_0_0_1px_var(--color-border)] outline-none focus:shadow-[inset_0_0_0_1px_var(--color-accent)]'
/** 'YYYY-MM-DD' → 'DD/MM/YYYY'. */
const dmy = (iso: string) => iso.split('-').reverse().join('/')
const AREA =
  'w-full resize-none bg-surface-2 px-3.5 py-3 text-[15px] leading-snug text-text placeholder:text-subtle shadow-[inset_0_0_0_1px_var(--color-border)] outline-none focus:shadow-[inset_0_0_0_1px_var(--color-accent)]'

function Chips({ title, items, tone = 'accent' }: { title: string; items: string[]; tone?: 'accent' | 'muted' | 'warn' }) {
  if (!items.length) return null
  return (
    <div className="flex flex-col gap-1.5">
      <span className="readout-k">{title}</span>
      <ul className="flex flex-wrap gap-1.5">
        {items.map((t) => (
          <li
            key={t}
            className={cx(
              'cut-sm px-2 py-1 text-[13px]',
              tone === 'accent' && 'bg-accent/15 text-text',
              tone === 'muted' && 'bg-surface-2 text-muted line-through decoration-subtle',
              tone === 'warn' && 'bg-warning/15 text-text',
            )}
          >
            {t}
          </li>
        ))}
      </ul>
    </div>
  )
}

function Line({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border py-2 text-[14px] last:border-0">
      <span className="shrink-0 text-muted">{k}</span>
      <span className="min-w-0 text-right text-text">{children}</span>
    </div>
  )
}

function View({ c, all, onEdit, onClose, onOpen }: { c: Contact; all: Contact[]; onEdit: () => void; onClose: () => void; onOpen: (id: string) => void }) {
  const today = todayLocal()
  const logs = useContactLogs(c.id)
  const add = useAddContactLog()
  const delLog = useDeleteContactLog()
  const mine = contactPlaces(c, usePlaces().data ?? [])
  const spots = [...mine.linked, ...mine.maybe]
  const del = useDeleteContact()
  const [note, setNote] = useState('')
  const [date, setDate] = useState(today)
  const bday = c.birth_month && c.birth_day ? nextOccurrence(c.birth_month, c.birth_day, today) : null
  const turning = bday ? ageOn(c.birth_year, bday.year) : null
  const age = bday && turning !== null ? (bday.inDays === 0 ? turning : turning - 1) : null
  const via = c.via_id ? (all.find((x) => x.id === c.via_id) ?? null) : null
  const linked = all.filter((x) => x.via_id === c.id)
  const family = [c.partner ? `Pareja: ${c.partner}` : null, c.kids.length ? `Hijos: ${c.kids.join(', ')}` : null, c.pets.length ? `Mascotas: ${c.pets.join(', ')}` : null].filter(Boolean)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col">
        <span className="readout-k">
          {RELATION_LABEL[c.relation]}
          {c.circle ? ` · ${CIRCLE_LABEL[c.circle]}` : ''}
        </span>
        {c.tags.length > 0 && (
          <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label="Etiquetas">
            {c.tags.map((t) => (
              <li key={t} className="cut-sm bg-surface-2 px-2 py-0.5 text-[12px] text-muted">
                #{t}
              </li>
            ))}
          </ul>
        )}
        {via && (
          <Line k="Vinculado a">
            <button type="button" className="text-accent" onClick={() => onOpen(via.id)}>
              {c.via_label ? `${c.via_label} de ` : ''}
              {via.name}
            </button>
          </Line>
        )}
        {c.work && <Line k="Trabajo">{c.work}</Line>}
        {c.study && <Line k="Estudios">{c.study}</Line>}
        {c.address && <Line k="Vive en">{c.address}</Line>}
        {spots.length > 0 && (
          <Line k="En el mapa">
            {spots.map((p) => (
              <Link key={p.id} to="/map" className="flex items-center gap-1 text-accent">
                <MapPin size={13} aria-hidden /> {p.name}
              </Link>
            ))}
          </Line>
        )}
        {family.length > 0 && (
          <Line k="Familia">
            {family.map((f) => (
              <span key={f} className="block">
                {f}
              </span>
            ))}
          </Line>
        )}
        {bday && (
          <Line k="Cumpleaños">
            {dayMonthText(c.birth_month!, c.birth_day!, c.birth_year)}
            <span className="block text-[12px] text-muted">
              {age !== null ? `${age} años · ` : ''}
              {bday.inDays === 0 ? '¡es hoy!' : `${turning !== null ? `cumple ${turning} ` : ''}${inDaysText(bday.inDays)}`}
            </span>
          </Line>
        )}
        {c.dates.map((d) => {
          const n = nextOccurrence(d.month, d.day, today)
          return (
            <Line key={`${d.label}${d.month}${d.day}`} k={d.label || 'Fecha'}>
              {dayMonthText(d.month, d.day, d.year)}
              <span className="block text-[12px] text-muted">
                {d.year ? `${n.year - d.year} años · ` : ''}
                {inDaysText(n.inDays)}
              </span>
            </Line>
          )
        })}
        {c.phone && (
          <Line k="Teléfono">
            <a href={`tel:${c.phone.replace(/\s/g, '')}`} className="inline-flex items-center gap-1 text-accent">
              <Phone size={13} aria-hidden /> {c.phone}
            </a>
          </Line>
        )}
        {c.email && (
          <Line k="Email">
            <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1 break-all text-accent">
              <Mail size={13} aria-hidden /> {c.email}
            </a>
          </Line>
        )}
        <Line k="Última vez">
          {sinceText(c.last_contact, today)}
          {c.every_days ? <span className="block text-[12px] text-muted">objetivo: {EVERY.find((e) => e.value === String(c.every_days))?.label.toLowerCase() ?? `cada ${c.every_days} días`}</span> : null}
        </Line>
      </div>

      <Chips title="Para hablar la próxima vez" items={c.topics} />
      <Chips title="Le gusta" items={c.likes} />
      <Chips title="No le gusta" items={c.dislikes} tone="muted" />
      <Chips title="Ideas de regalo" items={c.gifts} tone="warn" />
      {c.notes && (
        <div className="flex flex-col gap-1.5">
          <span className="readout-k">Notas</span>
          <p className="whitespace-pre-wrap text-[14px] text-text">{c.notes}</p>
        </div>
      )}

      {linked.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="readout-k">Su gente · {linked.length}</span>
          <ul className="flex flex-wrap gap-1.5">
            {linked.map((x) => (
              <li key={x.id}>
                <button type="button" className="cut-sm bg-accent/15 px-2 py-1 text-[13px] text-text" onClick={() => onOpen(x.id)}>
                  {x.name}
                  {x.via_label ? <span className="text-muted"> · {x.via_label}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <section className="panel cut-sm flex flex-col gap-2 p-3" aria-label="Hablé con">
        <span className="readout-k">Apuntar que hablasteis</span>
        <div className="flex gap-2">
          <Input aria-label="Fecha" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value || today)} className="w-40 shrink-0" />
          <Input aria-label="Nota" placeholder="De qué hablasteis (opcional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
        </div>
        <Button
          variant="tinted"
          disabled={add.isPending}
          onClick={() => add.mutate({ contact: c, date, note }, { onSuccess: () => (setNote(''), setDate(today)) })}
        >
          {add.isPending ? 'Guardando…' : date === today ? 'Hablé hoy' : `Hablé el ${dmy(date)}`}
        </Button>
        {add.isError && (
          <p role="alert" className="text-[13px] text-danger">
            No se pudo guardar. Vuelve a intentarlo.
          </p>
        )}
        {delLog.isError && (
          <p role="alert" className="text-[13px] text-danger">
            No se pudo borrar el registro.
          </p>
        )}
        {logs.isError && <p className="text-[13px] text-danger">No se pudo cargar el historial.</p>}
        {logs.data && logs.data.length > 0 && (
          <ul className="flex flex-col gap-1 border-t border-border pt-2">
            {logs.data.slice(0, 20).map((l) => (
              <li key={l.id} className="flex items-center gap-2 text-[13px]">
                <span className="shrink-0 font-mono text-[12px] text-muted">{dmy(l.date)}</span>
                <span className="min-w-0 flex-1 break-words text-text">{l.note ?? <span className="text-subtle">—</span>}</span>
                <button
                  type="button"
                  className="-mr-2 grid h-11 w-11 shrink-0 place-items-center text-[18px] text-subtle hover:text-danger disabled:opacity-40"
                  aria-label={`Borrar registro del ${dmy(l.date)}`}
                  disabled={delLog.isPending}
                  onClick={() => delLog.mutate({ log: l, remaining: logs.data })}
                >
                  <span aria-hidden>×</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={onEdit}>
          Editar
        </Button>
        <Button
          variant="danger"
          aria-label={`Borrar a ${c.name}`}
          className="min-w-12"
          disabled={del.isPending}
          onClick={() => confirm(`¿Borrar a ${c.name} y su historial? No se puede deshacer.`) && del.mutate(c.id, { onSuccess: onClose })}
        >
          <Trash2 size={16} aria-hidden />
        </Button>
      </div>
    </div>
  )
}

type DateRow = { label: string; date: string }
const toRow = (d: ContactDate): DateRow => ({ label: d.label, date: `${d.year ?? 2000}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}` })

function Form({ initial, all, onDone }: { initial: ContactInput; all: Contact[]; onDone: (c: Contact) => void }) {
  const save = useSaveContact()
  const [v, setV] = useState(initial)
  const [likes, setLikes] = useState(initial.likes.join(', '))
  const [dislikes, setDislikes] = useState(initial.dislikes.join(', '))
  const [gifts, setGifts] = useState(initial.gifts.join(', '))
  const [rows, setRows] = useState<DateRow[]>(initial.dates.map(toRow))
  const [tagText, setTagText] = useState(initial.tags.join(', '))
  const [kids, setKids] = useState(initial.kids.join(', '))
  const [pets, setPets] = useState(initial.pets.join(', '))
  const [topics, setTopics] = useState(initial.topics.join(', '))
  const others = all.filter((x) => x.id !== initial.id)
  const set = <K extends keyof ContactInput>(k: K, val: ContactInput[K]) => setV((p) => ({ ...p, [k]: val }))
  const intOr = (s: string) => (s.trim() ? Number(s) : null)
  const validBday = validBirthday(v.birth_day, v.birth_month, v.birth_year, todayLocal())

  function submit() {
    if (!v.name.trim() || !validBday) return
    const dates = rows
      .filter((r) => r.date)
      .map((r) => {
        const [y, m, d] = r.date.split('-').map(Number)
        return { label: r.label.trim().slice(0, 40) || 'Fecha', month: m, day: d, year: y === 2000 ? null : y }
      })
    save.mutate(
      {
        ...v,
        name: v.name.trim().slice(0, 120),
        phone: v.phone?.trim() || null,
        email: v.email?.trim() || null,
        notes: v.notes?.trim() || null,
        work: v.work?.trim().slice(0, 120) || null,
        study: v.study?.trim().slice(0, 120) || null,
        partner: v.partner?.trim().slice(0, 80) || null,
        via_label: v.via_id ? v.via_label?.trim().slice(0, 60) || null : null,
        tags: tags(tagText).map((t) => t.replace(/^#/, '')),
        kids: tags(kids),
        pets: tags(pets),
        topics: tags(topics),
        likes: tags(likes),
        dislikes: tags(dislikes),
        gifts: tags(gifts),
        dates,
      },
      { onSuccess: onDone },
    )
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <Input label="Nombre" required autoFocus={!initial.id} value={v.name} onChange={(e) => set('name', e.target.value)} maxLength={120} placeholder="Ana García" />
      <Field label="Relación">
        <Segmented label="Relación" value={v.relation} options={RELATIONS.map((r) => ({ value: r, label: RELATION_LABEL[r] }))} onChange={(r) => set('relation', r as Relation)} />
      </Field>
      <Field label="Círculo" hint="Al elegirlo se propone cada cuánto hablar si no lo tenías.">
        <Segmented
          label="Círculo"
          value={v.circle ?? 'none'}
          options={[{ value: 'none', label: 'Sin' }, ...CIRCLES.map((x) => ({ value: x, label: CIRCLE_LABEL[x] }))]}
          onChange={(x) => {
            const circle = x === 'none' ? null : (x as Circle)
            setV((p) => ({ ...p, circle, every_days: p.every_days ?? (circle ? CIRCLE_EVERY[circle] : null) }))
          }}
        />
      </Field>
      <Field label="Etiquetas" hint="Separa con comas: uni, erasmus, pádel…">
        <Input aria-label="Etiquetas" value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder="uni, erasmus" />
      </Field>
      <Field label="Vinculado a" hint="Para saber quién conoce a quién: «primo» de Nora, «pareja» de Javi…">
        <div className="grid grid-cols-[1fr_8rem] gap-2">
          <select aria-label="Vinculado a" className={SELECT} value={v.via_id ?? ''} onChange={(e) => set('via_id', e.target.value || null)}>
            <option value="">Nadie</option>
            {others.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          <Input aria-label="Cómo" placeholder="primo, amiga…" disabled={!v.via_id} value={v.via_label ?? ''} onChange={(e) => set('via_label', e.target.value)} maxLength={60} />
        </div>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Input label="Trabajo" value={v.work ?? ''} onChange={(e) => set('work', e.target.value)} maxLength={120} placeholder="Empresa · puesto" />
        <Input label="Estudios" value={v.study ?? ''} onChange={(e) => set('study', e.target.value)} maxLength={120} placeholder="Qué y dónde" />
      </div>
      <Input label="Vive en" value={v.address ?? ''} onChange={(e) => set('address', e.target.value)} maxLength={160} placeholder="C/ Mayor 3, 3º B" />
      <Input label="Pareja" value={v.partner ?? ''} onChange={(e) => set('partner', e.target.value)} maxLength={80} />
      <div className="grid grid-cols-2 gap-2">
        <Input label="Hijos" value={kids} onChange={(e) => setKids(e.target.value)} placeholder="Leo, Martina" />
        <Input label="Mascotas" value={pets} onChange={(e) => setPets(e.target.value)} placeholder="Rex (perro)" />
      </div>
      <Field label="Para hablar la próxima vez" hint="Qué preguntarle: la entrevista, el viaje, su madre…">
        <textarea aria-label="Para hablar la próxima vez" rows={2} className={AREA} value={topics} onChange={(e) => setTopics(e.target.value)} />
      </Field>
      <Field label="Cumpleaños" hint={
          validBday ? 'El año es opcional: sin él no se calcula la edad.' : <span className="text-warning">Revisa la fecha: día y mes que existan (o ninguno) y un año desde 1900.</span>
        }>
        <div className="grid grid-cols-[4.5rem_1fr_6rem] gap-2">
          <Input aria-label="Día" inputMode="numeric" placeholder="Día" value={v.birth_day ?? ''} onChange={(e) => set('birth_day', intOr(e.target.value.replace(/\D/g, '').slice(0, 2)))} />
          <select aria-label="Mes" className={SELECT} value={v.birth_month ?? ''} onChange={(e) => set('birth_month', intOr(e.target.value))}>
            <option value="">Mes</option>
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
          <Input aria-label="Año" inputMode="numeric" placeholder="Año" value={v.birth_year ?? ''} onChange={(e) => set('birth_year', intOr(e.target.value.replace(/\D/g, '').slice(0, 4)))} />
        </div>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Input label="Teléfono" type="tel" value={v.phone ?? ''} onChange={(e) => set('phone', e.target.value)} maxLength={40} />
        <Input label="Email" type="email" value={v.email ?? ''} onChange={(e) => set('email', e.target.value)} maxLength={200} />
      </div>
      <Field label="Le gusta" hint="Separa con comas: café, jazz, Real Madrid…">
        <textarea aria-label="Le gusta" rows={2} className={AREA} value={likes} onChange={(e) => setLikes(e.target.value)} />
      </Field>
      <Field label="No le gusta / alergias">
        <textarea aria-label="No le gusta" rows={2} className={AREA} value={dislikes} onChange={(e) => setDislikes(e.target.value)} />
      </Field>
      <Field label="Ideas de regalo">
        <textarea aria-label="Ideas de regalo" rows={2} className={AREA} value={gifts} onChange={(e) => setGifts(e.target.value)} />
      </Field>
      <Field label="Otras fechas" hint="Aniversario, santo, cuando os conocisteis… El año 2000 cuenta como «sin año».">
        <div className="flex flex-col gap-2">
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_9.5rem_2.5rem] gap-2">
              <Input aria-label="Qué fecha" placeholder="Aniversario" value={r.label} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              <Input aria-label="Fecha" type="date" value={r.date} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))} />
              <button
                type="button"
                className="grid min-h-11 place-items-center text-[18px] text-subtle hover:text-danger"
                aria-label={r.label.trim() ? `Quitar ${r.label.trim()}` : 'Quitar fecha'}
                onClick={() => setRows(rows.filter((_, j) => j !== i))}
              >
                <span aria-hidden>×</span>
              </button>
            </div>
          ))}
          <Button type="button" variant="secondary" onClick={() => setRows([...rows, { label: '', date: '' }])}>
            Añadir fecha
          </Button>
        </div>
      </Field>
      <Field label="Cada cuánto quieres hablar">
        <select aria-label="Cada cuánto quieres hablar" className={SELECT} value={v.every_days ?? ''} onChange={(e) => set('every_days', intOr(e.target.value))}>
          {EVERY.map((e) => (
            <option key={e.value} value={e.value}>
              {e.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Notas">
        <textarea aria-label="Notas" rows={4} className={AREA} value={v.notes ?? ''} onChange={(e) => set('notes', e.target.value)} maxLength={4000} placeholder="Hijos, trabajo, de qué hablasteis la última vez…" />
      </Field>
      {save.isError && <p className="text-[13px] text-danger">No se pudo guardar.</p>}
      <Button type="submit" variant="tinted" disabled={save.isPending || !v.name.trim() || !validBday}>
        {save.isPending ? 'Guardando…' : 'Guardar'}
      </Button>
    </form>
  )
}

/** `contact` = ficha existente (siempre la versión fresca de la lista); `creating` = nuevo. */
export function ContactSheet({
  contact,
  creating,
  onClose,
  onCreated,
  all,
  onOpen,
}: {
  all: Contact[]
  onOpen: (id: string) => void
  contact: Contact | null
  creating: boolean
  onClose: () => void
  onCreated: (id: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const open = creating || Boolean(contact)
  const showForm = creating || editing
  return (
    <Sheet open={open} onClose={onClose} title={showForm ? (contact ? `Editar ${contact.name}` : 'Nuevo contacto') : (contact?.name ?? '')}>
      {showForm ? (
        <Form
          initial={contact ? { ...contact } : emptyInput('')}
          all={all}
          onDone={(saved) => {
            setEditing(false)
            if (creating) onCreated(saved.id)
          }}
        />
      ) : contact ? (
        <View c={contact} all={all} onEdit={() => setEditing(true)} onClose={onClose} onOpen={onOpen} />
      ) : null}
    </Sheet>
  )
}
