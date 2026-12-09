// Metas. Export GoalsPage (lo importa el router).
import { useMemo, useState, type ReactNode } from 'react'
import { Archive, ChevronRight, Pencil, Plus, Target } from 'lucide-react'
import { Button, EmptyState, Group, IconButton, Page, Row, Sheet, cx } from '../../components/ui'
import { ItemIcon } from '../../components/icons'
import { colorHex, resolveVisual } from '../../lib/iconCatalog'
import { isSupabaseConfigured } from '../../lib/supabase'
import { useCreateGoal, useGoals, useIncrementGoal, useReorderGoals } from './api'
import { ArchivedGoalsSheet } from './ArchivedGoalsSheet'
import {
  categoryLabel,
  groupByCategory,
  matchesFilter,
  presentCategories,
  type CategoryFilter,
  type CategoryKey,
  type GoalRow,
} from './category'
import { CategoryFilterRow, CategoryIcon } from './CategoryChips'
import { Celebration } from './Celebration'
import { useCompletionCelebration } from './useCompletionCelebration'
import { emptyForm, endOfYear, type GoalFormValues } from './form'
import { signed, stepFor } from './format'
import { GoalCard } from './GoalCard'
import { GoalDetail } from './GoalDetail'
import { GoalEditRow } from './GoalEditRow'
import { GoalForm } from './GoalForm'
import { AutoGoals } from './AutoGoals'
import { moveItem } from './order'
import { computePace, type GoalPace } from './pace'
import { AmountSheet } from './parts'
import { useToday, useUndo } from '../today/hooks'
import { UndoToast } from '../today/UndoToast'

type Item = { goal: GoalRow; pace: GoalPace }

function exampleForm(today: string): GoalFormValues {
  return {
    ...emptyForm,
    icon: 'read',
    color: 'blue',
    title: 'Leer libros',
    target: '12',
    unit: 'libros',
    deadline: endOfYear(today),
    category: 'mente',
  }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "3 activas · 1 retrasada · 1 vencida" */
function summaryLine(active: Item[], doneCount: number): string | null {
  if (active.length === 0) return doneCount > 0 ? 'Todas completadas' : null
  const behind = active.filter((i) => i.pace.status === 'behind').length
  const overdue = active.filter((i) => i.pace.status === 'overdue').length
  const parts = [plural(active.length, 'activa', 'activas')]
  if (behind) parts.push(plural(behind, 'retrasada', 'retrasadas'))
  if (overdue) parts.push(plural(overdue, 'vencida', 'vencidas'))
  return parts.join(' · ')
}

function CreateGoalSheet({ initial, onClose }: { initial: GoalFormValues; onClose: () => void }) {
  const create = useCreateGoal()
  return (
    <Sheet open onClose={onClose} title="Nueva meta">
      <GoalForm
        initial={initial}
        submitLabel="Crear meta"
        pending={create.isPending}
        serverError={create.error ? 'No se pudo crear la meta. Inténtalo de nuevo.' : null}
        onSubmit={(g) => create.mutate(g, { onSuccess: onClose })}
      />
    </Sheet>
  )
}

function SectionTitle({ category }: { category: CategoryKey | null }) {
  return (
    <h2 className="mt-2 flex items-center gap-1.5 px-1 text-[13px] font-medium tracking-wide text-muted uppercase">
      <CategoryIcon category={category} size={14} />
      {categoryLabel(category)}
    </h2>
  )
}

/** Rejilla de tarjetas: en móvil la misma columna de siempre; en escritorio 2–3 por fila. */
const CARD_GRID = 'flex flex-col gap-3 lg:grid lg:grid-cols-2 lg:gap-4 xl:grid-cols-3'

function RowIcon({ children }: { children: ReactNode }) {
  return <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-surface-2 text-muted">{children}</span>
}

export function GoalsPage() {
  const { data, isLoading, error, refetch } = useGoals()
  const { increment, setValue, isError: stepFailed } = useIncrementGoal()
  const undo = useUndo()
  const reorder = useReorderGoals()
  const [creating, setCreating] = useState<GoalFormValues | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [amountId, setAmountId] = useState<string | null>(null)
  const [showDone, setShowDone] = useState(false)
  const [editing, setEditing] = useState(false)
  const [archivedOpen, setArchivedOpen] = useState(false)
  const [filter, setFilter] = useState<CategoryFilter>('all')
  // Se actualiza al volver a la app o pasada la medianoche (ritmo y estado no se quedan del día anterior).
  const today = useToday()
  const celebrating = useCompletionCelebration(data)

  const all = useMemo<Item[]>(
    () => (data ?? []).map((goal) => ({ goal: goal as GoalRow, pace: computePace(goal, today) })),
    [data, today],
  )
  const live = all.filter((i) => !i.goal.archived)
  const archived = all.filter((i) => i.goal.archived).map((i) => i.goal)
  const present = presentCategories(live.map((i) => i.goal))
  const showFilters = present.length > 1
  // Si el filtro elegido deja de existir (p. ej. se archivó su última meta), vuelve a "Todas".
  const activeFilter: CategoryFilter =
    filter === 'all' || present.includes(filter === 'none' ? null : filter) ? filter : 'all'
  const items = live.filter((i) => matchesFilter(i.goal, activeFilter))
  const active = items.filter((i) => i.pace.status !== 'done')
  const done = items.filter((i) => i.pace.status === 'done')
  const opened = all.find((i) => i.goal.id === openId)
  const amountGoal = all.find((i) => i.goal.id === amountId)?.goal
  const liveGoals = live.map((i) => i.goal)

  /** Suma/resta desde la lista y ofrece deshacer (vuelve al valor anterior). */
  const step = (goal: GoalRow, delta: number, note?: string) => {
    const before = note ? increment(goal, delta, note) : increment(goal, delta)
    undo.show(`${signed(delta)} ${goal.title}`, () => setValue(goal, before))
  }

  const newGoal = () => setCreating({ ...emptyForm, category: activeFilter !== 'all' && activeFilter !== 'none' ? activeFilter : null })

  const headerAction = editing ? (
    <Button variant="ghost" onClick={() => setEditing(false)}>
      Listo
    </Button>
  ) : (
    <>
      {live.length > 0 && (
        <IconButton aria-label="Editar" onClick={() => setEditing(true)} className="h-11 w-11">
          <Pencil size={17} strokeWidth={2.25} />
        </IconButton>
      )}
      <IconButton aria-label="Nueva meta" onClick={newGoal} disabled={!isSupabaseConfigured} className="h-11 w-11">
        <Plus size={22} strokeWidth={2.25} />
      </IconButton>
    </>
  )

  const card = ({ goal, pace }: Item) => (
    <GoalCard
      key={goal.id}
      goal={goal}
      pace={pace}
      onOpen={() => setOpenId(goal.id)}
      onStep={() => step(goal, stepFor(goal))}
      onCustom={() => setAmountId(goal.id)}
    />
  )

  const archivedRow = (
    <Row
      icon={
        <RowIcon>
          <Archive size={16} strokeWidth={2.25} />
        </RowIcon>
      }
      label="Archivadas"
      trailing={archived.length > 0 ? <span className="text-[15px] text-muted tabular-nums">{archived.length}</span> : undefined}
      onClick={() => setArchivedOpen(true)}
      chevron
    />
  )

  let body
  if (!isSupabaseConfigured) {
    body = <EmptyState icon={<Target size={26} />} title="Supabase no está configurado" hint="Configura las variables de entorno para guardar metas." />
  } else if (isLoading) {
    body = (
      <div className={CARD_GRID} aria-busy="true" aria-label="Cargando metas">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-[148px] animate-pulse rounded-2xl bg-surface" />
        ))}
      </div>
    )
  } else if (error) {
    body = (
      <EmptyState
        title="No se pudieron cargar las metas"
        hint="Comprueba tu conexión."
        action={
          <Button variant="secondary" className="w-full" onClick={() => void refetch()}>
            Reintentar
          </Button>
        }
      />
    )
  } else if (live.length === 0) {
    body = (
      <>
        <EmptyState
          icon={<Target size={26} />}
          title="Sin metas todavía"
          hint="Algo medible y con fecha. Por ejemplo:"
          action={
            <button
              type="button"
              onClick={() => setCreating(exampleForm(today))}
              className="mx-auto flex min-h-12 items-center gap-3 rounded-2xl border border-border bg-surface py-1.5 pr-5 pl-1.5 text-[15px] font-medium transition active:scale-[0.98]"
            >
              <ItemIcon icon="read" color="blue" name="Leer" size={36} />
              Leer 12 libros este año
            </button>
          }
        />
        {archived.length > 0 && <Group>{archivedRow}</Group>}
      </>
    )
  } else if (editing) {
    body = (
      <div className="flex flex-col gap-2 pb-8">
        <ul className="stagger flex flex-col gap-2">
          {liveGoals.map((g, i) => (
            <li key={g.id}>
              <GoalEditRow
                goal={g}
                first={i === 0}
                last={i === liveGoals.length - 1}
                onOpen={() => setOpenId(g.id)}
                onMove={(d) => reorder.mutate(moveItem(liveGoals, i, d))}
              />
            </li>
          ))}
        </ul>
        {reorder.isError && <p className="mt-1 text-center text-sm text-danger">No se pudo guardar el orden.</p>}
        <div className="mt-4">
          <Group footer="Toca una meta para ver su progreso, editarla o archivarla.">
            <Row
              icon={
                <RowIcon>
                  <Plus size={16} strokeWidth={2.5} />
                </RowIcon>
              }
              label="Nueva meta"
              onClick={newGoal}
              chevron
            />
            {archivedRow}
          </Group>
        </div>
      </div>
    )
  } else {
    const summary = summaryLine(active, done.length)
    const groups = groupByCategory(active, (i) => i.goal)
    const withHeaders = activeFilter === 'all' && (groups.length > 1 || (groups.length === 1 && groups[0].key !== null))
    body = (
      <div className="flex flex-col gap-3 pb-8">
        {summary && <p className="-mt-3 mb-1 px-1 text-[15px] text-muted">{summary}</p>}
        {stepFailed && (
          <p role="alert" className="text-center text-sm text-danger">
            No se pudo guardar el último cambio.
          </p>
        )}
        {showFilters && <CategoryFilterRow present={present} value={activeFilter} onChange={setFilter} />}
        {withHeaders
          ? groups.map((grp) => (
              <section key={grp.key ?? 'none'} className="flex flex-col gap-3" aria-label={categoryLabel(grp.key)}>
                <SectionTitle category={grp.key} />
                <div className={CARD_GRID}>{grp.items.map(card)}</div>
              </section>
            ))
          : active.length > 0 && <div className={CARD_GRID}>{active.map(card)}</div>}
        {done.length > 0 && (
          <section className="mt-3 flex flex-col gap-3">
            <button
              type="button"
              className="flex min-h-11 items-center gap-1.5 px-1 text-left text-[15px] font-semibold text-muted hover:text-text"
              aria-expanded={showDone}
              onClick={() => setShowDone((s) => !s)}
            >
              <ChevronRight size={18} className={cx('transition-transform duration-200', showDone && 'rotate-90')} aria-hidden />
              <span>Completadas ({done.length})</span>
            </button>
            {showDone && (
              <div className={CARD_GRID}>
                {done.map(({ goal, pace }) => (
                  <GoalCard key={goal.id} goal={goal} pace={pace} onOpen={() => setOpenId(goal.id)} />
                ))}
              </div>
            )}
          </section>
        )}
        {archived.length > 0 && (
          <button
            type="button"
            onClick={() => setArchivedOpen(true)}
            className="mt-2 flex min-h-11 items-center gap-1.5 px-1 text-left text-[15px] font-medium text-muted hover:text-text"
          >
            <Archive size={16} aria-hidden />
            Archivadas ({archived.length})
          </button>
        )}
      </div>
    )
  }

  return (
    // Escritorio: tablero ancho de tarjetas; al reordenar, lista estrecha (subir/bajar en rejilla confunde).
    <Page title="Metas" action={headerAction} width={editing ? 'medium' : 'wide'}>
      {isSupabaseConfigured && <AutoGoals today={today} />}
      {body}
      {creating && <CreateGoalSheet initial={creating} onClose={() => setCreating(null)} />}
      {opened && <GoalDetail key={opened.goal.id} goal={opened.goal} pace={opened.pace} today={today} onClose={() => setOpenId(null)} />}
      {amountGoal && (
        <AmountSheet
          goal={amountGoal}
          hex={colorHex(resolveVisual(amountGoal).color)}
          onAdd={(delta, note) => (note ? step(amountGoal, delta, note) : step(amountGoal, delta))}
          onClose={() => setAmountId(null)}
        />
      )}
      {archivedOpen && <ArchivedGoalsSheet goals={archived} onClose={() => setArchivedOpen(false)} />}
      {celebrating && <Celebration key={celebrating.id} goal={celebrating} />}
      <UndoToast state={undo.state} onDismiss={undo.dismiss} />
    </Page>
  )
}
