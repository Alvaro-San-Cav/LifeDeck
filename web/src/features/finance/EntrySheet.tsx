// Hoja de apunte con control total: tipo, importe, concepto, fecha, categoría y relevancia.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Search, Sparkles, Trash2 } from 'lucide-react'
import { Button, Field, Input, Segmented, Sheet, cx } from '../../components/ui'
import { todayLocal } from '../../lib/dates'
import type { FinanceCategory, FinanceEntry, FinanceRelevance } from '../../types/db'
import {
  entryErrorText,
  useCreateEntry,
  useDeleteEntry,
  useFinanceEntries,
  useFinanceHints,
  useFinanceSnapshots,
  useUpdateEntry,
} from './api'
import {
  KIND_OPTIONS,
  MAX_CONCEPT,
  RELEVANCE_COLOR,
  RELEVANCE_LABEL,
  guessCategory,
  RELEVANCE_OPTIONS,
  amountToInput,
  defaultEntryDate,
  fiscalMonth,
  formToInput,
  fromFormKind,
  monthLabel,
  monthOf,
  toFormKind,
  type EntryForm,
  type TransferDir,
} from './logic'

const DIR_OPTIONS: readonly { value: TransferDir; label: string }[] = [
  { value: 'TRASPASO_SALIDA', label: 'Salida' },
  { value: 'TRASPASO_ENTRADA', label: 'Entrada' },
]

function initialForm(entry: FinanceEntry | null, newDate: string): EntryForm {
  if (!entry) {
    return {
      kind: 'GASTO',
      dir: 'TRASPASO_SALIDA',
      amount: '',
      concept: '',
      date: newDate,
      category: '',
      relevance: null,
    }
  }
  const { kind, dir } = toFormKind(entry.kind)
  return {
    kind,
    dir,
    amount: amountToInput(entry.amount),
    concept: entry.concept,
    date: entry.date,
    category: entry.category ?? '',
    relevance: entry.relevance,
  }
}

export function Chip({
  on,
  onClick,
  children,
  color,
}: {
  on: boolean
  onClick: () => void
  children: ReactNode
  color?: string
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onClick}
      className={cx(
        'cut-sm inline-flex min-h-10 min-w-0 shrink-0 items-center gap-1.5 px-3 text-[13px] font-medium transition select-none',
        on
          ? 'bg-[color-mix(in_srgb,var(--chip)_18%,transparent)] text-text shadow-[inset_0_0_0_1px_var(--chip)]'
          : 'bg-surface-2 text-muted shadow-[inset_0_0_0_1px_var(--color-border)] active:opacity-70',
      )}
      style={{ ['--chip' as string]: color ?? 'var(--color-accent)' }}
    >
      {children}
    </button>
  )
}

/** Abre con `entry` para editar (solo pendientes) o null para uno nuevo. Montar con key para reiniciar. */
export function EntrySheet({
  open,
  entry,
  categories,
  onClose,
}: {
  open: boolean
  entry: FinanceEntry | null
  categories: FinanceCategory[]
  onClose: () => void
}) {
  // PersAcc cierra el mes al cobrar la nómina: si ya va por el siguiente, lo nuevo se fecha el día 1.
  const snapshots = useFinanceSnapshots()
  const today = todayLocal()
  const fiscal = fiscalMonth(snapshots.data ?? [], monthOf(today))
  const newDate = defaultEntryDate(fiscal, today)
  const [form, setForm] = useState<EntryForm>(() => initialForm(entry, newDate))
  // Si los resúmenes llegan después de abrir la hoja, se corrige la fecha mientras no la hayas tocado.
  const dateTouched = useRef(false)
  useEffect(() => {
    if (!entry && !dateTouched.current) setForm((f) => (f.date === newDate ? f : { ...f, date: newDate }))
  }, [entry, newDate])
  const [error, setError] = useState<string | null>(null)
  // Nada elegido por defecto: o una categoría o, explícitamente, «que la clasifique la IA».
  // Al editar un apunte que ya no tenía categoría, esa decisión ya estaba tomada.
  const [aiPicked, setAiPicked] = useState(() => !!entry && !entry.category)
  const create = useCreateEntry()
  const update = useUpdateEntry()
  const del = useDeleteEntry()
  const busy = create.isPending || update.isPending || del.isPending
  const hints = useFinanceHints()
  const history = useFinanceEntries()

  const set = <K extends keyof EntryForm>(k: K, v: EntryForm[K]) => setForm((f) => ({ ...f, [k]: v }))
  const kind = fromFormKind(form.kind, form.dir)
  const names = useMemo(() => {
    const list = categories.filter((c) => c.kind === kind).map((c) => c.name)
    // Si el apunte trae una categoría que ya no está en el catálogo, se conserva como opción
    // (solo la suya y en su tipo original).
    if (entry?.category && kind === entry.kind && !list.includes(entry.category) && list.length) list.unshift(entry.category)
    return list
  }, [categories, kind, entry])

  /** Cambia el tipo (o la dirección del traspaso) y suelta la categoría si no existe en el nuevo tipo. */
  function changeKind(next: Partial<Pick<EntryForm, 'kind' | 'dir'>>) {
    setForm((f) => {
      const nf = { ...f, ...next }
      const nextKind = fromFormKind(nf.kind, nf.dir)
      // Sin catálogo sincronizado la categoría es texto libre: no hay con qué comprobarla.
      if (nextKind === fromFormKind(f.kind, f.dir) || !nf.category || !categories.length) return nf
      const keep =
        categories.some((c) => c.kind === nextKind && c.name === nf.category) ||
        (entry?.kind === nextKind && entry.category === nf.category)
      return keep ? nf : { ...nf, category: '' }
    })
  }

  /** Categorías que más usas en este tipo (para ponerlas primero). */
  const recent = useMemo(() => {
    const count = new Map<string, number>()
    for (const e of history.data ?? []) {
      if (e.kind === kind && e.category && names.includes(e.category)) count.set(e.category, (count.get(e.category) ?? 0) + 1)
    }
    return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n]) => n)
  }, [history.data, kind, names])

  function pickCategory(name: string) {
    setAiPicked(false)
    set('category', name)
  }

  const guess = useMemo(
    () =>
      form.category || form.concept.trim().length < 3
        ? null
        : guessCategory(form.concept, kind, hints.data?.hints ?? [], history.data ?? [], categories),
    [form.category, form.concept, kind, hints.data, history.data, categories],
  )

  function save() {
    if (names.length > 0 && !form.category && !aiPicked) {
      return setError('Elige una categoría (o «Que la clasifique la IA»).')
    }
    const input = formToInput(form)
    if (typeof input === 'string') return setError(input)
    setError(null)
    const opts = { onSuccess: onClose, onError: (e: unknown) => setError(entryErrorText(e)) }
    if (entry) update.mutate({ id: entry.id, input }, opts)
    else create.mutate(input, opts)
  }

  function remove() {
    if (!entry || !confirm('¿Borrar este apunte? PersAcc no llegará a verlo.')) return
    del.mutate(entry.id, { onSuccess: onClose, onError: (e) => setError(entryErrorText(e)) })
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={entry ? 'Editar apunte' : 'Nuevo apunte'}
      action={
        <Button className="min-h-11 px-3" onClick={save} disabled={busy}>
          {busy ? 'Guardando…' : 'Guardar'}
        </Button>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <Segmented label="Tipo" value={form.kind} options={KIND_OPTIONS} onChange={(v) => changeKind({ kind: v })} />
        {form.kind === 'TRASPASO' && (
          <Segmented label="Dirección del traspaso" value={form.dir} options={DIR_OPTIONS} onChange={(v) => changeKind({ dir: v })} />
        )}

        <div className="grid grid-cols-[1fr_auto] gap-3">
          <Input
            label="Importe (€)"
            inputMode="decimal"
            autoFocus={!entry}
            placeholder="12,50"
            autoComplete="off"
            value={form.amount}
            onChange={(e) => set('amount', e.target.value)}
            className="font-mono text-[17px]"
          />
          <Input
            label="Fecha"
            type="date"
            value={form.date}
            onChange={(e) => ((dateTouched.current = true), set('date', e.target.value))}
            className="w-[150px]"
          />
        </div>
        {fiscal > monthOf(today) && monthOf(form.date) < fiscal && (
          <p className="-mt-2 text-[12px] leading-snug text-warning">
            Ese mes ya está cerrado en PersAcc: se apuntará el 1 de {monthLabel(fiscal).split(' ')[0]}.
          </p>
        )}
        {!entry && fiscal > monthOf(today) && form.date === newDate && (
          <p className="-mt-2 text-[12px] leading-snug text-muted">
            Mes de nómina: {monthLabel(fiscal)}. Lo nuevo se fecha el día 1, como en PersAcc.
          </p>
        )}

        <Input
          label="Concepto"
          placeholder="Café, nómina, Netflix…"
          maxLength={MAX_CONCEPT}
          value={form.concept}
          onChange={(e) => set('concept', e.target.value)}
        />
        {guess && (
          <button
            type="button"
            onClick={() =>
              (setAiPicked(false), setForm((f) => ({ ...f, category: guess.category, relevance: f.relevance ?? guess.relevance })))
            }
            className="press panel cut-sm -mt-2 flex min-h-11 items-center gap-2 px-3 py-2 text-left text-[13px] text-text"
          >
            <span className="hud shrink-0 text-[10px] text-accent">SUGERIDA</span>
            <span className="min-w-0 flex-1 truncate">
              {guess.category}
              {guess.relevance && kind === 'GASTO' ? ` · ${RELEVANCE_LABEL[guess.relevance]}` : ''}
              <span className="text-muted"> · {guess.source === 'persacc' ? 'aprendida de PersAcc' : 'como tus apuntes'}</span>
            </span>
            <span className="hud shrink-0 text-[10px] text-accent">USAR</span>
          </button>
        )}

        {names.length > 0 ? (
          <CategoryPicker
            names={names}
            recent={recent}
            value={form.category}
            ai={aiPicked}
            missing={!!error && !form.category && !aiPicked}
            onPick={pickCategory}
            onPickAi={() => {
              set('category', '')
              setAiPicked(true)
            }}
          />
        ) : (
          <Input
            label="Categoría (opcional)"
            hint="Cuando PersAcc sincronice su catálogo podrás elegirla de una lista."
            maxLength={100}
            value={form.category}
            onChange={(e) => set('category', e.target.value)}
          />
        )}

        {form.kind === 'GASTO' && (
          <Field label="Relevancia">
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Relevancia">
              {RELEVANCE_OPTIONS.map((r) => (
                <Chip
                  key={r.value}
                  color={RELEVANCE_COLOR[r.value]}
                  on={form.relevance === r.value}
                  onClick={() => set('relevance', form.relevance === r.value ? null : (r.value as FinanceRelevance))}
                >
                  <span className="h-2 w-2" style={{ background: RELEVANCE_COLOR[r.value] }} aria-hidden />
                  {r.label}
                </Chip>
              ))}
            </div>
          </Field>
        )}

        {!form.category && aiPicked && (
          <p className="hud text-[10px] text-warning">
            Sin categoría: PersAcc la clasificará con IA al importar (tarda más).
          </p>
        )}

        {error && (
          <p role="alert" className="text-[13px] text-danger">
            {error}
          </p>
        )}

        <Button type="submit" disabled={busy}>
          {busy ? 'Guardando…' : entry ? 'Guardar cambios' : 'Añadir a la bandeja'}
        </Button>
        {entry && (
          <Button type="button" variant="danger" onClick={remove} disabled={busy}>
            <Trash2 size={16} aria-hidden />
            Borrar apunte
          </Button>
        )}
      </form>
    </Sheet>
  )
}

/** Selector de categoría: buscador, «más usadas» arriba, rejilla de 2 columnas y la IA como opción explícita. */
function CategoryPicker({
  names,
  recent,
  value,
  ai,
  missing,
  onPick,
  onPickAi,
}: {
  names: string[]
  recent: string[]
  value: string
  ai: boolean
  missing: boolean
  onPick: (name: string) => void
  onPickAi: () => void
}) {
  const [q, setQ] = useState('')
  const norm = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
  const filtered = q.trim() ? names.filter((n) => norm(n).includes(norm(q.trim()))) : names
  const rest = q.trim() ? filtered : filtered.filter((n) => !recent.includes(n))
  const showSearch = names.length > 8
  const chip = (n: string) => (
    <Chip key={n} on={value === n} onClick={() => onPick(n)}>
      <span className="min-w-0 truncate">{n}</span>
    </Chip>
  )
  return (
    <Field label="Categoría" hint={value ? undefined : ai ? undefined : 'Elige una: no se pone ninguna por defecto.'}>
      <div
        className={cx('flex flex-col gap-3', missing && 'cut-sm p-2 shadow-[inset_0_0_0_1px_var(--color-danger)]')}
        role="radiogroup"
        aria-label="Categoría"
      >
        {showSearch && (
          <label className="flex items-center gap-2 bg-surface-2 px-3 shadow-[inset_0_0_0_1px_var(--color-border)] cut-sm">
            <Search size={15} className="shrink-0 text-subtle" aria-hidden />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar categoría…"
              aria-label="Buscar categoría"
              className="min-h-10 w-full bg-transparent text-[16px] text-text outline-none placeholder:text-subtle"
            />
          </label>
        )}
        {!q.trim() && recent.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="readout-k">Más usadas</span>
            <div className="grid grid-cols-2 gap-2">{recent.map(chip)}</div>
          </div>
        )}
        {/* Sin búsqueda y con todas entre las «más usadas», no queda nada que listar en «Todas». */}
        {(q.trim() || rest.length > 0) && (
          <div className="flex flex-col gap-1.5">
            {!q.trim() && recent.length > 0 && <span className="readout-k">Todas</span>}
            {rest.length ? (
              <div className="grid grid-cols-2 gap-2">{rest.map(chip)}</div>
            ) : (
              <span className="text-[13px] text-subtle" role="status">
                Ninguna coincide con «{q.trim()}».
              </span>
            )}
          </div>
        )}
        <button
          type="button"
          role="radio"
          aria-checked={ai}
          onClick={onPickAi}
          className={cx(
            'cut-sm flex min-h-10 items-center gap-2 px-3 text-left text-[13px] transition select-none',
            ai
              ? 'bg-[color-mix(in_srgb,var(--color-warning)_14%,transparent)] text-text shadow-[inset_0_0_0_1px_var(--color-warning)]'
              : 'text-muted shadow-[inset_0_0_0_1px_var(--color-border)] [border-style:dashed] active:opacity-70',
          )}
        >
          <Sparkles size={15} className="shrink-0 text-warning" aria-hidden />
          Que la clasifique la IA
        </button>
      </div>
    </Field>
  )
}
