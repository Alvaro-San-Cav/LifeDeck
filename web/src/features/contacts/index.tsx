// /contacts: tu agenda personal. Arriba lo que toca (cumpleaños y fechas cercanas, a quién escribir),
// luego la lista con búsqueda; la importación desde el móvil va al final.
import { useMemo, useRef, useState } from 'react'
import { Cake, Plus, Search } from 'lucide-react'
import { Button, Column, Columns, EmptyState, Input, Page, Segmented, cx } from '../../components/ui'
import { IconPeople } from '../../components/hudIcons'
import { todayLocal } from '../../lib/dates'
import { ContactSheet } from './ContactSheet'
import { useAddContactLog, useContacts, useImportContacts } from './api'
import { due, importSummary, inDaysText, nextOccurrence, overdueText, parseVcf, search, sinceText, toVcf, upcoming } from './logic'
import { CIRCLES, CIRCLE_LABEL, RELATIONS, RELATION_LABEL, type Circle, type Contact, type Relation } from './types'

// Columnas de escritorio que en móvil siguen siendo la misma pila (mismo hueco gap-4).
const COL = 'flex flex-col gap-4'

type Filter = 'all' | Relation
type CircleFilter = 'all' | 'none' | Circle

function Panel({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="panel cut flex flex-col gap-3 p-4" aria-label={title}>
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="hud text-[11px] text-muted">
          <span className="text-accent">//</span> {title}
        </h3>
        {right}
      </header>
      {children}
    </section>
  )
}

function Initials({ name }: { name: string }) {
  const ini = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')
  return (
    <span aria-hidden className="cut-sm grid h-9 w-9 shrink-0 place-items-center bg-accent/15 font-mono text-[12px] text-accent">
      {ini}
    </span>
  )
}

function ImportPanel({ contacts }: { contacts: Contact[] }) {
  const ref = useRef<HTMLInputElement>(null)
  const imp = useImportContacts()
  const [msg, setMsg] = useState<string | null>(null)
  async function onFile(f: File | undefined) {
    if (!f) return
    setMsg(null)
    try {
      const incoming = parseVcf(await f.text())
      if (!incoming.length) {
        setMsg('No hay contactos en el archivo. Tiene que ser un .vcf (vCard).')
        return
      }
      const r = await imp.mutateAsync({ incoming, existing: contacts })
      setMsg(importSummary(r, incoming.filter((c) => c.birth_month).length))
    } catch {
      setMsg('No se pudo importar. Vuelve a intentarlo: lo ya guardado no se duplica.')
    } finally {
      if (ref.current) ref.current.value = ''
    }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([toVcf(contacts)], { type: 'text/vcard;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `lifedeck-contactos-${todayLocal()}.vcf`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <Panel title="Importar y descargar">
      <input ref={ref} type="file" accept=".vcf,text/vcard,text/x-vcard" className="hidden" aria-label="Archivo vCard" onChange={(e) => void onFile(e.target.files?.[0])} />
      {/* Escritorio: el panel va a todo el ancho al final; los botones en fila en vez de estirados a 1.000 px. */}
      <div className="flex flex-col gap-3 lg:flex-row">
        <Button variant="secondary" disabled={imp.isPending} onClick={() => ref.current?.click()}>
          {imp.isPending ? 'Importando…' : 'Importar archivo .vcf'}
        </Button>
        {contacts.length > 0 && (
          <Button variant="secondary" onClick={download}>
            Descargar todos ({contacts.length}) .vcf
          </Button>
        )}
      </div>
      <p className="text-[12px] text-subtle lg:max-w-3xl">
        Para retocar en bloque: descarga, edita el archivo y vuelve a importarlo. Cada contacto lleva su ID, así que se actualiza en vez de duplicarse.
      </p>
      {msg && (
        <p role="status" className="text-[13px] text-text">
          {msg}
        </p>
      )}
      <details className="text-[13px] text-muted">
        <summary className="cursor-pointer text-text">Cómo sacar tus contactos</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            <span className="text-text">iPhone:</span> app Contactos › mantén pulsado «Todos los contactos» (en Listas) › Exportar. O desde icloud.com/contacts › ⚙ › Exportar vCard.
          </li>
          <li>
            <span className="text-text">Android / Google:</span> contacts.google.com › Exportar › vCard.
          </li>
        </ul>
        <p className="mt-2 text-[12px] text-subtle">
          Se procesa en tu dispositivo y solo se guarda nombre, teléfono, email, cumpleaños, empresa, etiquetas y notas. Consejo: exporta solo a la gente que te importa, no los 800 del móvil.
        </p>
      </details>
    </Panel>
  )
}

export function ContactsPage() {
  const today = todayLocal()
  const q = useContacts()
  const log = useAddContactLog()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [circle, setCircle] = useState<CircleFilter>('all')
  const [tag, setTag] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  const contacts = useMemo(() => q.data ?? [], [q.data])
  const soon = useMemo(() => upcoming(contacts, today, 30), [contacts, today])
  const pending = useMemo(() => due(contacts, today), [contacts, today])
  const circleCounts = useMemo(() => {
    const m = new Map<CircleFilter, number>()
    for (const c of contacts) m.set(c.circle ?? 'none', (m.get(c.circle ?? 'none') ?? 0) + 1)
    return m
  }, [contacts])
  const tagCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const c of contacts) for (const t of c.tags) m.set(t, (m.get(t) ?? 0) + 1)
    return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'))
  }, [contacts])
  const counts = useMemo(() => {
    const m = new Map<Relation, number>()
    for (const c of contacts) m.set(c.relation, (m.get(c.relation) ?? 0) + 1)
    return m
  }, [contacts])
  // Si un filtro se queda sin contactos (p. ej. al editar), desaparece su opción: no lo apliques.
  const activeFilter: Filter = filter !== 'all' && counts.get(filter) ? filter : 'all'
  const activeCircle: CircleFilter = circle !== 'all' && circleCounts.get(circle) ? circle : 'all'
  const activeTag = tag && tagCounts.some(([t]) => t === tag) ? tag : null
  const filtered = activeFilter !== 'all' || activeCircle !== 'all' || activeTag !== null
  const list = useMemo(
    () =>
      search(contacts, query).filter(
        (c) =>
          (activeFilter === 'all' || c.relation === activeFilter) &&
          (activeCircle === 'all' || (activeCircle === 'none' ? !c.circle : c.circle === activeCircle)) &&
          (!activeTag || c.tags.includes(activeTag)),
      ),
    [contacts, query, activeFilter, activeCircle, activeTag],
  )
  const clearFilters = () => {
    setQuery('')
    setFilter('all')
    setCircle('all')
    setTag(null)
  }
  const open = openId ? (contacts.find((c) => c.id === openId) ?? null) : null
  const hasSide = soon.length > 0 || pending.length > 0
  const close = () => {
    setOpenId(null)
    setCreating(false)
  }

  return (
    <Page title="Contactos" subtitle="cumpleaños, gustos y a quién escribir">
      <div className="flex flex-col gap-4 pb-6">
        {q.isError && !q.data ? (
          <div role="alert" className="panel cut flex flex-col items-start gap-3 p-4">
            <p className="text-[13px] text-danger">No se pudieron cargar los contactos.</p>
            <Button variant="secondary" disabled={q.isFetching} onClick={() => void q.refetch()}>
              {q.isFetching ? 'Reintentando…' : 'Reintentar'}
            </Button>
          </div>
        ) : q.isPending ? (
          <p role="status" className="text-[13px] text-subtle">
            Cargando contactos…
          </p>
        ) : !contacts.length ? (
          <>
            <EmptyState
              icon={<IconPeople size={26} />}
              title="Tu agenda está vacía"
              hint="Apunta a la gente que te importa: su cumpleaños, qué le gusta, ideas de regalo y cada cuánto quieres hablar. LifeDeck te avisa."
            />
            <Button variant="tinted" className="lg:self-center lg:px-8" onClick={() => setCreating(true)}>
              <Plus size={16} aria-hidden /> Añadir contacto
            </Button>
            <ImportPanel contacts={contacts} />
          </>
        ) : (
          <>
            {/* Escritorio: búsqueda, filtros y lista a la izquierda; lo que toca (fechas cercanas, a quién escribir) a la
                derecha. La importación sigue al final, a todo el ancho. */}
            <Columns layout="main-side" className={COL}>
              {hasSide && (
                <Column className={`${COL} lg:col-start-2 lg:row-start-1 lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto lg:overscroll-contain`}>
                  {soon.length > 0 && (
                    <Panel title="Próximos 30 días" right={<span className="readout-k">{soon.length}</span>}>
                      <ul className="flex flex-col gap-1">
                        {soon.slice(0, 8).map((u) => (
                          <li key={`${u.contact.id}-${u.label}-${u.date}`}>
                            <button type="button" className="flex min-h-11 w-full items-center gap-3 text-left hover:text-accent" onClick={() => setOpenId(u.contact.id)}>
                              <Cake size={16} className={u.inDays <= 1 ? 'text-warning' : 'text-accent'} aria-hidden />
                              <span className="min-w-0 flex-1 truncate text-[14px] text-text">
                                {u.contact.name}
                                <span className="text-muted">
                                  {' '}
                                  · {u.birthday ? (u.years !== null ? `cumple ${u.years}` : 'cumpleaños') : `${u.label}${u.years ? ` (${u.years})` : ''}`}
                                </span>
                              </span>
                              <span className={cx('shrink-0 font-mono text-[12px]', u.inDays <= 1 ? 'text-warning' : 'text-muted')}>
                                {inDaysText(u.inDays)}
                                {u.inDays > 1 && <span className="text-subtle"> · {u.date.slice(8)}/{u.date.slice(5, 7)}</span>}
                              </span>
                            </button>
                            {u.birthday && u.contact.gifts.length > 0 && u.inDays <= 14 && (
                              <p className="-mt-1 pl-7 text-[12px] text-subtle">Ideas: {u.contact.gifts.slice(0, 3).join(', ')}</p>
                            )}
                          </li>
                        ))}
                      </ul>
                    </Panel>
                  )}

                  {pending.length > 0 && (
                    <Panel title="Toca escribir" right={<span className="readout-k">{pending.length}</span>}>
                      <ul className="flex flex-col gap-1">
                        {pending.slice(0, 6).map((d) => (
                          <li key={d.contact.id} className="flex items-center gap-2">
                            <button type="button" className="group flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setOpenId(d.contact.id)}>
                              <Initials name={d.contact.name} />
                              <span className="flex min-w-0 flex-col">
                                <span className="truncate text-[14px] text-text group-hover:text-accent">{d.contact.name}</span>
                                <span className="text-[12px] text-muted">
                                  {sinceText(d.contact.last_contact, today)}
                                  {overdueText(d)}
                                </span>
                              </span>
                            </button>
                            <Button
                              variant="secondary"
                              className="shrink-0"
                              aria-label={`Hablé hoy con ${d.contact.name}`}
                              disabled={log.isPending}
                              onClick={() => log.mutate({ contact: d.contact, date: today })}
                            >
                              Hecho hoy
                            </Button>
                          </li>
                        ))}
                      </ul>
                      {log.isError && (
                        <p role="alert" className="text-[13px] text-danger">
                          No se pudo apuntar. Vuelve a intentarlo.
                        </p>
                      )}
                    </Panel>
                  )}
                </Column>
              )}
              <Column className={cx(COL, hasSide ? 'lg:col-start-1 lg:row-start-1' : 'lg:col-span-2')}>
                <div className="flex items-center gap-2">
                  <label className="relative min-w-0 flex-1">
                    <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-subtle" aria-hidden />
                    <Input aria-label="Buscar contactos" placeholder="Buscar nombre, gusto, regalo…" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-9" />
                  </label>
                  <Button variant="tinted" aria-label="Nuevo contacto" className="h-12 w-12 shrink-0 px-0" onClick={() => setCreating(true)}>
                    <Plus size={18} aria-hidden />
                  </Button>
                </div>
                <div className="-mx-1 overflow-x-auto px-1">
                  <Segmented
                    label="Relación"
                    value={activeFilter}
                    options={[
                      { value: 'all' as Filter, label: `Todos ${contacts.length}` },
                      ...RELATIONS.filter((r) => counts.get(r)).map((r) => ({ value: r as Filter, label: `${RELATION_LABEL[r]} ${counts.get(r)}` })),
                    ]}
                    onChange={setFilter}
                  />
                </div>
                <div className="-mx-1 overflow-x-auto px-1">
                  <Segmented
                    label="Círculo"
                    value={activeCircle}
                    options={[
                      { value: 'all' as CircleFilter, label: 'Cualquier círculo' },
                      ...CIRCLES.filter((x) => circleCounts.get(x)).map((x) => ({ value: x as CircleFilter, label: `${CIRCLE_LABEL[x]} ${circleCounts.get(x)}` })),
                      ...(circleCounts.get('none') ? [{ value: 'none' as CircleFilter, label: `Sin círculo ${circleCounts.get('none')}` }] : []),
                    ]}
                    onChange={setCircle}
                  />
                </div>
                {tagCounts.length > 0 && (
                  <ul className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" aria-label="Etiquetas">
                    {tagCounts.map(([t, n]) => (
                      <li key={t} className="shrink-0">
                        <button
                          type="button"
                          aria-pressed={activeTag === t}
                          className={cx('cut-sm min-h-11 px-3 text-[12px]', activeTag === t ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted hover:text-text')}
                          onClick={() => setTag(activeTag === t ? null : t)}
                        >
                          #{t} <span className="opacity-70">{n}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <section aria-label="Lista de contactos" className="panel cut flex flex-col px-2 py-1">
                  {list.length === 0 ? (
                    <div className="flex flex-col items-start gap-2 p-3">
                      <p className="text-[13px] text-subtle">{query.trim() ? `Nadie coincide con «${query.trim()}».` : 'Nadie con estos filtros.'}</p>
                      {(query.trim() || filtered) && (
                        <Button variant="secondary" onClick={clearFilters}>
                          Quitar búsqueda y filtros
                        </Button>
                      )}
                    </div>
                  ) : (
                    // xl: dos columnas; divide-y no sirve en rejilla, así que cada fila pinta su raya arriba salvo la primera.
                    <ul className="flex flex-col divide-y divide-border xl:grid xl:grid-cols-2 xl:gap-x-6 xl:divide-y-0">
                      {list.map((c) => {
                        const b = c.birth_month && c.birth_day ? nextOccurrence(c.birth_month, c.birth_day, today) : null
                        return (
                          <li key={c.id} className="xl:border-t xl:border-border xl:[&:nth-child(-n+2)]:border-t-0">
                            <button type="button" className="press flex min-h-14 w-full items-center gap-3 px-1 py-2 text-left hover:bg-surface-2/50" onClick={() => setOpenId(c.id)}>
                              <Initials name={c.name} />
                              <span className="flex min-w-0 flex-1 flex-col">
                                <span className="truncate text-[14px] text-text">{c.name}</span>
                                <span className="truncate text-[12px] text-muted">
                                  {[
                                    c.circle ? CIRCLE_LABEL[c.circle] : null,
                                    c.tags.length ? c.tags.slice(0, 3).map((t) => `#${t}`).join(' ') : null,
                                    c.last_contact ? `hablasteis ${sinceText(c.last_contact, today)}` : null,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ') || RELATION_LABEL[c.relation]}
                                </span>
                              </span>
                              {b && (
                                <span className={cx('flex shrink-0 items-center gap-1 font-mono text-[11px]', b.inDays <= 7 ? 'text-warning' : 'text-subtle')}>
                                  <Cake size={12} aria-hidden />
                                  {b.inDays <= 30 ? inDaysText(b.inDays) : `${b.date.slice(8)}/${b.date.slice(5, 7)}`}
                                </span>
                              )}
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </section>
              </Column>
            </Columns>

            <ImportPanel contacts={contacts} />
          </>
        )}
      </div>

      <ContactSheet
        key={creating ? 'new' : (openId ?? 'none')}
        contact={open}
        all={contacts}
        onOpen={setOpenId}
        creating={creating}
        onClose={close}
        onCreated={(id) => {
          setCreating(false)
          setOpenId(id)
        }}
      />
    </Page>
  )
}
