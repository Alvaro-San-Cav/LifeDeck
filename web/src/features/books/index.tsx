// Libros: lo que estás leyendo (con página y ritmo), meta anual y biblioteca. Búsqueda en Open Library.
import { BookOpen, Minus, Plus, Search, Star } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { DailyBars, Kpi, Panel } from '../../components/media'
import { Button, EmptyState, IconButton, Input, Page, ProgressBar, Segmented, Sheet, cx } from '../../components/ui'
import { todayLocal } from '../../lib/dates'
import { isSupabaseConfigured } from '../../lib/supabase'
import { useAddBook, useBookGoal, useBookProgress, useBooks, useDeleteBook, useOlSearch, useSetBookGoal, useUpdateBook } from './api'
import {
  STATUS_LABEL,
  avgPagesPerDay,
  bookPct,
  daysToFinish,
  fmtBookDate,
  fmtPerDay,
  goalAria,
  goalLabel,
  goalPace,
  pagePatch,
  pagesByDay,
  readByYear,
  readInYear,
  sortLibrary,
  statusPatch,
  type Book,
  type BookStatus,
  type OlResult,
} from './logic'

type Filter = 'read' | 'want' | 'all'

/**
 * Escritorio: a la izquierda lo de ahora (cifras, leyendo, ritmo) y a la derecha la biblioteca. En móvil `contents`
 * deja los paneles como hijos del flex de la página, así que no cambia nada.
 */
const COLS = 'contents lg:grid lg:grid-cols-[minmax(320px,1fr)_minmax(0,1.45fr)] lg:items-start lg:gap-x-8'
const COL = 'contents lg:flex lg:flex-col lg:gap-4'

export function BooksPage() {
  const today = todayLocal()
  const year = Number(today.slice(0, 4))
  const booksQ = useBooks()
  const progQ = useBookProgress()
  const goalQ = useBookGoal(year)
  const books = useMemo(() => booksQ.data ?? [], [booksQ.data])
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<Book | null>(null)
  const [goalOpen, setGoalOpen] = useState(false)
  const [filter, setFilter] = useState<Filter>('read')

  const reading = books.filter((b) => b.status === 'reading')
  const wantCount = books.filter((b) => b.status === 'want').length
  const series = useMemo(() => pagesByDay(progQ.data ?? [], today, 30), [progQ.data, today])
  /** Escritorio: ¿hay algo para la columna estrecha además de las cifras? */
  const hasSide = reading.length > 0 || series.some((d) => d.pages > 0)
  const perDay = avgPagesPerDay(series)
  const thisYear = readInYear(books, year)
  const target = goalQ.data ?? null
  const pace = target ? goalPace(thisYear.length, target, today) : null
  const byYear = readByYear(books)
  const library = sortLibrary(books.filter((b) => b.status !== 'reading' && (filter === 'all' || b.status === filter)))
  const current = editing ? (books.find((b) => b.id === editing.id) ?? editing) : null

  return (
    <Page
      title="Libros"
      subtitle="lo que lees"
      action={
        <IconButton aria-label="Añadir libro" variant="primary" onClick={() => setAdding(true)}>
          <Plus size={18} strokeWidth={2.5} />
        </IconButton>
      }
    >
      <div className="flex flex-col gap-4 pb-6">
        {!isSupabaseConfigured ? (
          <EmptyState icon={<BookOpen size={22} />} title="Sin conexión a datos" hint="Configura Supabase para guardar tus libros." />
        ) : booksQ.isLoading ? (
          <p className="hud px-1 text-[12px] text-muted" role="status">
            Cargando…
          </p>
        ) : booksQ.isError && books.length === 0 ? (
          <EmptyState
            icon={<BookOpen size={22} />}
            title="No se pudieron cargar tus libros"
            hint="Revisa la conexión e inténtalo de nuevo."
            action={
              <Button variant="secondary" onClick={() => booksQ.refetch()} disabled={booksQ.isFetching}>
                Reintentar
              </Button>
            }
          />
        ) : books.length === 0 ? (
          <EmptyState
            icon={<BookOpen size={22} />}
            title="Tu estantería está vacía"
            hint="Busca un libro por título o autor y apúntalo como leído, leyendo o pendiente."
            action={<Button onClick={() => setAdding(true)}>Añadir libro</Button>}
          />
        ) : (
          // Sin «Leyendo» ni páginas, la columna lateral solo tendría las tres cifras: todo a una columna ancha.
          <div className={hasSide ? COLS : 'contents'}>
            <div className={COL}>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  className="press text-left"
                  onClick={() => setGoalOpen(true)}
                  aria-label={goalAria(year, thisYear.length, target)}
                >
                  <Kpi
                    k={`Meta ${year}`}
                    v={target ? `${thisYear.length}/${target}` : String(thisYear.length)}
                    sub={goalLabel(pace)}
                    tone={pace ? (pace.diff >= -0.5 ? 'success' : 'danger') : undefined}
                  />
                </button>
                <Kpi k="Págs/día" v={fmtPerDay(perDay)} sub="últimos 30 días" />
                <Kpi k="Leyendo" v={String(reading.length)} sub={`${wantCount} ${wantCount === 1 ? 'pendiente' : 'pendientes'}`} />
              </div>

              {reading.length > 0 && (
                <Panel title="Leyendo">
                  <ul className="flex flex-col gap-3">
                    {reading.map((b) => (
                      <ReadingRow key={b.id} book={b} perDay={perDay} today={today} onOpen={() => setEditing(b)} />
                    ))}
                  </ul>
                </Panel>
              )}

              {series.some((d) => d.pages > 0) && (
                <Panel title="Páginas por día" right={<span className="text-[11px] text-subtle">30 días</span>}>
                  <DailyBars data={series} value={(d) => d.pages} fmt={(x) => `${Math.round(x)} págs`} floor={20} />
                </Panel>
              )}
            </div>

            <div className={COL}>
              <Panel
                title="Biblioteca"
                right={
                  byYear.length > 0 ? (
                    <span className="truncate text-[11px] text-subtle tabular">
                      {byYear
                        .slice(0, 3)
                        .map((y) => `${y.year}: ${y.count}`)
                        .join(' · ')}
                    </span>
                  ) : undefined
                }
              >
                <Segmented<Filter>
                  className="lg:w-96 lg:self-start"
                  label="Filtrar biblioteca"
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { value: 'read', label: 'Leídos' },
                    { value: 'want', label: 'Pendientes' },
                    { value: 'all', label: 'Todos' },
                  ]}
                />
                {library.length === 0 ? (
                  <p className="px-1 py-4 text-center text-[13px] text-muted">
                    {filter === 'read' ? 'Aún no has terminado ningún libro.' : filter === 'want' ? 'No tienes libros pendientes.' : 'Nada por aquí todavía.'}
                  </p>
                ) : (
                  // Escritorio: la biblioteca en dos columnas y con hover (sitio de sobra en la columna ancha).
                  <ul className={cx('flex flex-col lg:grid lg:grid-cols-2 lg:gap-x-4', !hasSide && 'xl:grid-cols-3')}>
                    {library.map((b) => (
                      <li key={b.id} className="lg:min-w-0">
                        <button
                          type="button"
                          onClick={() => setEditing(b)}
                          className="press flex w-full items-center gap-3 py-2 text-left lg:px-2 lg:hover:bg-surface-2"
                        >
                          <Cover book={b} size="sm" />
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate text-[14px] text-text">{b.title}</span>
                            <span className="truncate text-[12px] text-muted">
                              {[b.author, b.status === 'read' ? b.finished_on?.slice(0, 4) : STATUS_LABEL[b.status]].filter(Boolean).join(' · ')}
                            </span>
                          </span>
                          {b.rating ? <Stars value={b.rating} /> : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>
          </div>
        )}
      </div>

      <AddSheet open={adding} onClose={() => setAdding(false)} today={today} />
      {current && <BookSheet book={current} today={today} onClose={() => setEditing(null)} />}
      {goalOpen && <GoalSheet year={year} current={target} onClose={() => setGoalOpen(false)} />}
    </Page>
  )
}

function Cover({ book, size }: { book: Pick<Book, 'cover_url' | 'title'>; size: 'sm' | 'md' }) {
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null)
  const box = size === 'sm' ? 'h-12 w-8' : 'h-20 w-14'
  if (!book.cover_url || brokenUrl === book.cover_url)
    return (
      <span aria-hidden className={cx(box, 'cut-sm flex shrink-0 items-center justify-center bg-surface-2 text-subtle')}>
        <BookOpen size={size === 'sm' ? 14 : 18} />
      </span>
    )
  return <img src={book.cover_url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBrokenUrl(book.cover_url)} className={cx(box, 'shrink-0 bg-surface-2 object-cover')} />
}

function Stars({ value }: { value: number }) {
  return (
    <span className="flex shrink-0 text-accent" role="img" aria-label={`${value} de 5 estrellas`}>
      {Array.from({ length: value }, (_, i) => (
        <Star key={i} size={11} fill="currentColor" aria-hidden />
      ))}
    </span>
  )
}

function ReadingRow({ book, perDay, today, onOpen }: { book: Book; perDay: number; today: string; onOpen: () => void }) {
  const update = useUpdateBook()
  const pct = bookPct(book)
  const eta = daysToFinish(book, perDay)
  const step = (d: number) => update.mutate({ id: book.id, patch: pagePatch(book, book.current_page + d, today) })
  return (
    <li className="flex gap-3">
      <button type="button" onClick={onOpen} className="press shrink-0" tabIndex={-1} aria-hidden>
        <Cover book={book} size="md" />
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <button type="button" onClick={onOpen} className="press min-w-0 text-left">
          <p className="truncate text-[15px] text-text">{book.title}</p>
          {book.author && <p className="truncate text-[12px] text-muted">{book.author}</p>}
        </button>
        {pct !== null && <ProgressBar value={pct} />}
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 font-mono text-[11px] leading-snug text-subtle tabular">
            p. {book.current_page}
            {book.pages ? ` / ${book.pages} · ${Math.round((pct ?? 0) * 100)} %` : ''}
            {eta ? ` · ~${eta} ${eta === 1 ? 'día' : 'días'}` : ''}
          </span>
          <IconButton aria-label={`Restar 10 páginas a ${book.title}`} className="h-11 w-11" onClick={() => step(-10)} disabled={book.current_page <= 0}>
            <Minus size={16} />
          </IconButton>
          <IconButton aria-label={`Sumar 10 páginas a ${book.title}`} variant="primary" className="h-11 w-11" onClick={() => step(10)}>
            <Plus size={16} />
          </IconButton>
        </div>
      </div>
    </li>
  )
}

function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v)
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms)
    return () => clearTimeout(t)
  }, [v, ms])
  return d
}

const NEW_STATUS = [
  { value: 'reading', label: 'Leyendo' },
  { value: 'read', label: 'Leído' },
  { value: 'want', label: 'Pendiente' },
] as const satisfies readonly { value: BookStatus; label: string }[]

function AddSheet({ open, onClose, today }: { open: boolean; onClose: () => void; today: string }) {
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<BookStatus>('reading')
  const [manual, setManual] = useState(false)
  const [m, setM] = useState({ title: '', author: '', pages: '' })
  const term = useDebounced(q, 400)
  const search = useOlSearch(term)
  const add = useAddBook()

  const close = () => {
    setQ('')
    setManual(false)
    setM({ title: '', author: '', pages: '' })
    add.reset()
    onClose()
  }
  const save = (b: Pick<OlResult, 'title' | 'author' | 'pages' | 'cover_url'> & { ol_key: string | null }) =>
    add.mutate(
      {
        ...b,
        status,
        started_on: status === 'reading' ? today : null,
        finished_on: status === 'read' ? today : null,
        current_page: status === 'read' && b.pages ? b.pages : 0,
      },
      { onSuccess: close },
    )

  return (
    <Sheet open={open} onClose={close} title="Añadir libro">
      <div className="flex flex-col gap-3">
        <Segmented<BookStatus> label="Estado" value={status} onChange={setStatus} options={NEW_STATUS} />
        {!manual ? (
          <>
            <label className="relative block">
              <Search size={16} aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-subtle" />
              <Input
                className="pl-9"
                type="search"
                autoFocus
                placeholder="Título o autor"
                aria-label="Buscar libro"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </label>
            {search.isFetching && (
              <p className="hud px-1 text-[11px] text-muted" role="status">
                Buscando en Open Library…
              </p>
            )}
            {q.trim().length > 0 && q.trim().length < 3 && <p className="px-1 text-[12px] text-subtle">Escribe al menos 3 letras.</p>}
            {search.isError && <p className="px-1 text-[13px] text-danger">No se pudo buscar. Prueba de nuevo o añádelo a mano.</p>}
            <ul className="flex flex-col">
              {(search.data ?? []).map((r) => (
                <li key={r.ol_key}>
                  <button
                    type="button"
                    disabled={add.isPending}
                    onClick={() => save(r)}
                    aria-label={`Añadir ${r.title}${r.author ? `, de ${r.author}` : ''}`}
                    className="press flex w-full items-center gap-3 py-2 text-left disabled:opacity-40"
                  >
                    <Cover book={r} size="sm" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[14px] text-text">{r.title}</span>
                      <span className="truncate text-[12px] text-muted">
                        {[r.author, r.year, r.pages && `${r.pages} págs.`].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <Plus size={16} className="shrink-0 text-accent" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
            {term.trim().length >= 3 && search.data?.length === 0 && !search.isFetching && (
              <p className="px-1 text-[13px] text-muted">Sin resultados. Prueba con otro título o añádelo a mano.</p>
            )}
            <Button variant="ghost" onClick={() => setManual(true)}>
              Añadir a mano
            </Button>
          </>
        ) : (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              const pages = Number(m.pages)
              save({ title: m.title.trim(), author: m.author.trim() || null, pages: pages > 0 ? Math.round(pages) : null, cover_url: null, ol_key: null })
            }}
          >
            <Input label="Título" required maxLength={300} value={m.title} onChange={(e) => setM({ ...m, title: e.target.value })} />
            <Input label="Autor" maxLength={300} value={m.author} onChange={(e) => setM({ ...m, author: e.target.value })} />
            <Input label="Páginas" inputMode="numeric" value={m.pages} onChange={(e) => setM({ ...m, pages: e.target.value.replace(/\D/g, '') })} />
            <Button type="submit" disabled={!m.title.trim() || add.isPending}>
              Guardar
            </Button>
            <Button type="button" variant="ghost" onClick={() => setManual(false)}>
              Volver a buscar
            </Button>
          </form>
        )}
        {add.isError && <p className="px-1 text-[13px] text-danger">No se pudo guardar el libro.</p>}
      </div>
    </Sheet>
  )
}

function BookSheet({ book, today, onClose }: { book: Book; today: string; onClose: () => void }) {
  const update = useUpdateBook()
  const del = useDeleteBook()
  const [page, setPage] = useState(String(book.current_page))
  const [pages, setPages] = useState(book.pages ? String(book.pages) : '')
  // Si la página o el total cambian fuera del formulario (p. ej. al marcar «Leído»), el campo se actualiza;
  // si no, «Guardar» reescribiría el valor viejo.
  const [seen, setSeen] = useState({ page: book.current_page, pages: book.pages })
  if (seen.page !== book.current_page || seen.pages !== book.pages) {
    setSeen({ page: book.current_page, pages: book.pages })
    setPage(String(book.current_page))
    setPages(book.pages ? String(book.pages) : '')
  }
  const [confirmDel, setConfirmDel] = useState(false)
  const set = (patch: Partial<Book>) => update.mutate({ id: book.id, patch })

  return (
    <Sheet open onClose={onClose} title={book.title}>
      <div className="flex flex-col gap-4">
        <div className="flex gap-3">
          <Cover book={book} size="md" />
          <div className="flex min-w-0 flex-col justify-center gap-1">
            {book.author && <p className="text-[14px] text-muted">{book.author}</p>}
            <p className="text-[12px] text-subtle">
              {[book.started_on && `Empezado el ${fmtBookDate(book.started_on)}`, book.finished_on && `terminado el ${fmtBookDate(book.finished_on)}`]
                .filter(Boolean)
                .join(' · ') || STATUS_LABEL[book.status]}
            </p>
          </div>
        </div>

        <Segmented<BookStatus>
          label="Estado"
          value={book.status}
          onChange={(s) => set(statusPatch(book, s, today))}
          options={[...NEW_STATUS, { value: 'abandoned', label: 'Dejado' }]}
        />

        <form
          className="grid grid-cols-[1fr_1fr_auto] items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            const total = Number(pages) > 0 ? Math.round(Number(pages)) : null
            const withTotal = { ...book, pages: total }
            set({ pages: total, ...pagePatch(withTotal, Number(page) || 0, today) })
          }}
        >
          <Input label="Página" inputMode="numeric" value={page} onChange={(e) => setPage(e.target.value.replace(/\D/g, ''))} />
          <Input label="De" aria-label="Páginas totales" inputMode="numeric" value={pages} onChange={(e) => setPages(e.target.value.replace(/\D/g, ''))} />
          <Button type="submit" variant="tinted" disabled={update.isPending}>
            Guardar
          </Button>
        </form>

        <div className="flex flex-col gap-1.5">
          <span className="hud px-1 text-[11px] text-muted">Valoración</span>
          <div className="flex gap-1" role="radiogroup" aria-label="Valoración">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={book.rating === n}
                aria-label={`${n} de 5 estrellas`}
                onClick={() => set({ rating: book.rating === n ? null : n })}
                className={cx('press flex h-11 w-11 items-center justify-center', (book.rating ?? 0) >= n ? 'text-accent' : 'text-subtle')}
              >
                <Star size={22} fill={(book.rating ?? 0) >= n ? 'currentColor' : 'none'} aria-hidden />
              </button>
            ))}
          </div>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="hud px-1 text-[11px] text-muted">Nota</span>
          <textarea
            defaultValue={book.note ?? ''}
            maxLength={2000}
            rows={3}
            onBlur={(e) => e.target.value !== (book.note ?? '') && set({ note: e.target.value.trim() || null })}
            placeholder="Qué te pareció, una cita…"
            className="w-full bg-surface-2 px-3.5 py-3 text-[16px] text-text placeholder:text-subtle shadow-[inset_0_0_0_1px_var(--color-border)] outline-none focus:shadow-[inset_0_0_0_1px_var(--color-accent)]"
          />
        </label>

        {update.isError && <p className="px-1 text-[13px] text-danger">No se pudo guardar el cambio.</p>}
        {del.isError && <p className="px-1 text-[13px] text-danger">No se pudo borrar el libro.</p>}

        {confirmDel ? (
          <div className="flex gap-2">
            <Button variant="danger" className="flex-1" onClick={() => del.mutate(book.id, { onSuccess: onClose })} disabled={del.isPending}>
              Sí, borrar
            </Button>
            <Button variant="secondary" className="flex-1" onClick={() => setConfirmDel(false)}>
              Cancelar
            </Button>
          </div>
        ) : (
          <Button variant="danger" onClick={() => setConfirmDel(true)}>
            Borrar libro
          </Button>
        )}
      </div>
    </Sheet>
  )
}

/** Se monta solo mientras está abierta: el campo arranca con la meta actual (o 12) cada vez. */
function GoalSheet({ year, current, onClose }: { year: number; current: number | null; onClose: () => void }) {
  const setGoal = useSetBookGoal(year)
  const [v, setV] = useState(current ? String(current) : '12')
  const n = Number(v)
  return (
    <Sheet open onClose={onClose} title={`Meta ${year}`}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (n >= 1 && n <= 1000) setGoal.mutate(Math.round(n), { onSuccess: onClose })
        }}
      >
        <Input label="Libros este año" hint="Entre 1 y 1000." inputMode="numeric" autoFocus value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ''))} />
        <Button type="submit" disabled={!(n >= 1 && n <= 1000) || setGoal.isPending}>
          Guardar meta
        </Button>
        {setGoal.isError && <p className="px-1 text-[13px] text-danger">No se pudo guardar la meta.</p>}
      </form>
    </Sheet>
  )
}
