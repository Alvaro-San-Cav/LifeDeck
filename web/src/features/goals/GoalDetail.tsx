import { useState, type ReactNode } from 'react'
import {
  Archive,
  ArchiveRestore,
  CalendarCheck,
  CalendarDays,
  CircleCheck,
  Flag,
  Flame,
  Gauge,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  TrendingUp,
  Trophy,
  Undo2,
} from 'lucide-react'
import { Group, IconButton, ProgressRing, Row, Sheet, cx } from '../../components/ui'
import { ItemIcon } from '../../components/icons'
import { localDateOf, todayLocal } from '../../lib/dates'
import { colorHex, resolveVisual } from '../../lib/iconCatalog'
import type { Goal, GoalEntry, ISODate } from '../../types/db'
import {
  isPendingEntry,
  reachesTarget,
  useArchiveGoal,
  useDeleteGoal,
  useGoalEntries,
  useGoalUntouched,
  useSetCurrentValue,
  useUndoEntry,
  useUpdateGoal,
} from './api'
import { categoryLabel, categoryOf } from './category'
import { CategoryIcon } from './CategoryChips'
import { daysLeftLabel, fmt, fmtDate, fmtPerDay, parseNum, pctLabel, projectFinish, round3, signed, toInput } from './format'
import { editPatch, formFromGoal } from './form'
import { GoalChart } from './GoalChart'
import { GoalForm } from './GoalForm'
import { latestEntry, sortEntries, undoValue } from './history'
import type { GoalPace } from './pace'
import { QuickAddChips, StatusLabel } from './parts'
import { goalStats } from './stats'

type DetailGoal = Goal & { category?: string | null }

/** Sheet de detalle: progreso, gráfica, historial, ritmo, estadísticas y acciones. */
export function GoalDetail({
  goal,
  pace,
  today: todayProp,
  onClose,
}: {
  goal: DetailGoal
  pace: GoalPace
  /** Fecha local de la lista (useToday), para que ritmo, gráfica e historial usen el mismo día. */
  today?: ISODate
  onClose: () => void
}) {
  const update = useUpdateGoal()
  const untouched = useGoalUntouched(goal)
  const [editing, setEditing] = useState(false)
  const [fallbackToday] = useState(todayLocal)
  const today = todayProp ?? fallbackToday
  const { icon, color } = resolveVisual(goal)
  const hex = colorHex(color)

  return (
    <Sheet open onClose={onClose} title={editing ? 'Editar meta' : goal.title}>
      {editing ? (
        <GoalForm
          initial={formFromGoal(goal)}
          alwaysShowMore
          submitLabel="Guardar"
          onCancel={() => setEditing(false)}
          onSubmit={(g) => {
            update.mutate({ id: goal.id, patch: editPatch(goal, g, untouched) })
            setEditing(false)
          }}
        />
      ) : (
        <div className="flex flex-col gap-6">
          <Hero goal={goal} pace={pace} hex={hex} icon={<ItemIcon icon={icon} color={color} name={goal.title} size={36} />} />
          {goal.note && (
            <p className="rounded-2xl border border-border bg-surface px-4 py-3 text-[15px] leading-snug whitespace-pre-line text-muted">
              {goal.note}
            </p>
          )}
          {!goal.archived && <ValueStepper goal={goal} hex={hex} />}
          <Progress goal={goal} hex={hex} today={today} />
          <PaceGroup goal={goal} pace={pace} today={today} />
          <Actions goal={goal} update={update} onEdit={() => setEditing(true)} onClose={onClose} />
          {update.error && (
            <p role="alert" className="text-center text-sm text-danger">
              No se pudo guardar. Inténtalo de nuevo.
            </p>
          )}
        </div>
      )}
    </Sheet>
  )
}

function Hero({ goal, pace, hex, icon }: { goal: DetailGoal; pace: GoalPace; hex: string; icon: ReactNode }) {
  const category = categoryOf(goal)
  return (
    <section className="flex flex-col items-center gap-3 pt-2 text-center">
      <ProgressRing value={pace.progress} size={148} stroke={12} color={hex}>
        <span className="flex flex-col items-center gap-1">
          {icon}
          <span className="font-display text-[26px] leading-none font-bold tabular-nums">
            {pctLabel(pace.progress)}
            <span className="text-[17px] font-semibold text-muted"> %</span>
          </span>
        </span>
      </ProgressRing>
      <p className="text-[17px] font-semibold tabular-nums">
        {fmt(goal.current_value)} <span className="font-normal text-muted">de {fmt(goal.target_value)}{goal.unit ? ` ${goal.unit}` : ''}</span>
      </p>
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
        <StatusLabel status={pace.status} />
        {category && (
          <span className="inline-flex items-center gap-1 text-[13px] font-medium text-muted">
            <CategoryIcon category={category} size={13} />
            {categoryLabel(category)}
          </span>
        )}
        {goal.archived && <span className="text-[13px] font-medium text-muted">Archivada</span>}
      </div>
    </section>
  )
}

function ValueStepper({ goal, hex }: { goal: Goal; hex: string }) {
  const setValue = useSetCurrentValue()

  // Borrador del input sincronizado con el valor real cuando cambia desde fuera (+1, atajos).
  const [draft, setDraft] = useState(toInput(goal.current_value))
  const [synced, setSynced] = useState(goal.current_value)
  if (synced !== goal.current_value) {
    setSynced(goal.current_value)
    setDraft(toInput(goal.current_value))
  }

  const commitDraft = () => {
    const n = parseNum(draft)
    if (Number.isFinite(n) && n !== goal.current_value) setValue(goal, round3(n))
    else setDraft(toInput(goal.current_value))
  }
  const bump = (d: number) => setValue(goal, round3(goal.current_value + d))

  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-surface p-3" aria-label="Valor actual">
      <div className="flex items-center gap-2">
        <IconButton aria-label="Restar 1" onClick={() => bump(-1)} className="h-12 w-12">
          <Minus size={20} strokeWidth={2.5} />
        </IconButton>
        <input
          aria-label="Valor actual"
          inputMode="decimal"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitDraft}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className="min-h-12 w-full min-w-0 flex-1 rounded-xl bg-surface-2 px-3 text-center text-2xl font-semibold tabular-nums outline-none focus:shadow-[0_0_0_2px_var(--color-text)]"
        />
        <IconButton aria-label="Sumar 1" onClick={() => bump(1)} className="h-12 w-12">
          <Plus size={20} strokeWidth={2.5} />
        </IconButton>
      </div>
      <QuickAddChips goal={goal} hex={hex} onAdd={bump} />
    </section>
  )
}

const HISTORY_PREVIEW = 8

/** Gráfica + estadísticas + historial (todo depende de goal_entries). */
function Progress({ goal, hex, today }: { goal: Goal; hex: string; today: ISODate }) {
  const q = useGoalEntries(goal.id)
  const undo = useUndoEntry()
  const [showAll, setShowAll] = useState(false)
  const entries = q.data ?? []
  const latest = latestEntry(entries)
  const newestFirst = sortEntries(entries).reverse()
  const visible = showAll ? newestFirst : newestFirst.slice(0, HISTORY_PREVIEW)
  const unit = goal.unit ? ` ${goal.unit}` : ''

  return (
    <>
      <section className="flex flex-col gap-1.5" aria-label="Evolución">
        <h2 className="px-4 text-[13px] font-medium tracking-wide text-muted uppercase">Evolución</h2>
        <div className="rounded-2xl bg-surface p-3">
          {q.isPending && q.fetchStatus !== 'idle' ? (
            <div className="h-44 animate-pulse rounded-xl bg-surface-2" aria-busy="true" aria-label="Cargando" />
          ) : (
            <GoalChart goal={goal} entries={entries} hex={hex} today={today} />
          )}
        </div>
      </section>

      <StatsGroup goal={goal} entries={entries} today={today} />

      <Group
        title="Historial"
        footer={
          q.error
            ? 'No se pudo cargar el historial.'
            : entries.length === 0
              ? 'Cada vez que actualices el progreso quedará registrado aquí.'
              : undo.isError
                ? 'No se pudo deshacer. Inténtalo de nuevo.'
                : undefined
        }
      >
        <Row
          label={fmtDate(goal.start_date, today)}
          detail="Inicio"
          trailing={<Value>{fmt(goal.start_value)}{unit}</Value>}
        />
        {visible.map((e) => (
          <EntryRow
            key={e.id}
            entry={e}
            unit={unit}
            today={today}
            canUndo={latest?.id === e.id && !isPendingEntry(e) && !undo.isPending && !goal.archived}
            onUndo={() => undo.mutate({ goal, entry: e })}
          />
        ))}
        {newestFirst.length > HISTORY_PREVIEW && (
          <Row label={showAll ? 'Ver menos' : `Ver todo (${newestFirst.length})`} onClick={() => setShowAll((s) => !s)} />
        )}
      </Group>
    </>
  )
}

function EntryRow({
  entry,
  unit,
  today,
  canUndo,
  onUndo,
}: {
  entry: GoalEntry
  unit: string
  today: string
  canUndo: boolean
  onUndo: () => void
}) {
  return (
    <div className="flex min-h-12 items-center gap-3 px-4 py-2.5">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[15px]">{fmtDate(entry.date, today)}</span>
        {entry.note && <span className="text-[13px] leading-snug break-words text-muted">{entry.note}</span>}
      </span>
      <span className="flex shrink-0 flex-col items-end tabular-nums">
        <span className="text-[15px] font-semibold">{signed(entry.delta)}</span>
        <span className="text-[13px] text-muted">
          {fmt(entry.value)}
          {unit}
        </span>
      </span>
      {canUndo && (
        <IconButton
          aria-label={`Deshacer (volver a ${fmt(undoValue(entry))}${unit})`}
          title="Deshacer el último registro"
          onClick={onUndo}
          className="-mr-2 h-11 w-11"
        >
          <Undo2 size={16} strokeWidth={2.25} />
        </IconButton>
      )}
    </div>
  )
}

function StatsGroup({ goal, entries, today }: { goal: Goal; entries: readonly GoalEntry[]; today: ISODate }) {
  const s = goalStats(goal, entries, today)
  const unit = goal.unit ? ` ${goal.unit}` : ''
  const iconCls = 'text-muted'
  const avg = (n: number) => (n === 0 ? '0' : `${n < 0 ? '−' : ''}${fmtPerDay(Math.abs(n))}`)

  return (
    <Group title="Estadísticas" footer={`${s.days === 1 ? '1 día' : `${s.days} días`} desde el inicio · ${s.activeDays} con registros`}>
      <Row
        icon={<TrendingUp size={18} className={iconCls} />}
        label="Media semanal"
        trailing={<Value>{avg(s.perWeek)}{unit}</Value>}
      />
      <Row icon={<Gauge size={18} className={iconCls} />} label="Media diaria" trailing={<Value>{avg(s.perDay)}{unit}</Value>} />
      <Row
        icon={<Trophy size={18} className={iconCls} />}
        label="Mejor día"
        detail={s.bestDay ? fmtDate(s.bestDay.date, today) : undefined}
        trailing={<Value>{s.bestDay ? `${fmt(s.bestDay.amount)}${unit}` : 'Sin datos aún'}</Value>}
      />
      <Row
        icon={<Flame size={18} className={iconCls} />}
        label="Racha"
        detail="Semanas seguidas con avance"
        trailing={<Value>{s.weekStreak === 1 ? '1 semana' : `${s.weekStreak} semanas`}</Value>}
      />
    </Group>
  )
}

function PaceGroup({ goal, pace, today }: { goal: Goal; pace: GoalPace; today: ISODate }) {
  if (pace.status === 'done') {
    if (!goal.completed_at) return null
    return (
      <Group title="Ritmo">
        <Row
          icon={<CalendarCheck size={18} className="text-success" />}
          label="Completada"
          // completed_at es un instante (UTC): el día que se muestra es el local, no el del ISO.
          trailing={<Value>{fmtDate(localDateOf(goal.completed_at) ?? goal.completed_at.slice(0, 10), today)}</Value>}
        />
      </Group>
    )
  }
  const finish = projectFinish(goal, pace, today)
  const late = Boolean(finish && goal.deadline && finish > goal.deadline)
  const iconCls = 'text-muted'
  const unit = goal.unit ? ` ${goal.unit}` : ''

  return (
    <Group title="Ritmo">
      <Row icon={<Flag size={18} className={iconCls} />} label="Faltan" trailing={<Value>{fmt(pace.remaining)}{unit}</Value>} />
      {pace.perDay !== null && (
        <Row
          icon={<Gauge size={18} className={iconCls} />}
          label="Necesitas"
          trailing={<Value>{fmtPerDay(pace.perDay)}{unit} al día</Value>}
        />
      )}
      <Row
        icon={<CalendarDays size={18} className={iconCls} />}
        label="Fecha límite"
        detail={goal.deadline ? (pace.status === 'overdue' ? 'Fuera de plazo' : daysLeftLabel(pace)) : undefined}
        trailing={<Value>{goal.deadline ? fmtDate(goal.deadline, today) : 'Sin fecha'}</Value>}
      />
      <Row
        icon={<TrendingUp size={18} className={iconCls} />}
        label="Fin estimado"
        detail={late ? 'A este ritmo, tarde' : 'A este ritmo'}
        trailing={<Value className={late ? 'text-warning' : undefined}>{finish ? fmtDate(finish, today) : 'Sin datos aún'}</Value>}
      />
    </Group>
  )
}

function Value({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx('shrink-0 text-[15px] text-muted tabular-nums', className)}>{children}</span>
}

function Actions({
  goal,
  update,
  onEdit,
  onClose,
}: {
  goal: Goal
  update: ReturnType<typeof useUpdateGoal>
  onEdit: () => void
  onClose: () => void
}) {
  const del = useDeleteGoal()
  const { archive } = useArchiveGoal()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const completed = Boolean(goal.completed_at)
  const atTarget = reachesTarget(goal.start_value, goal.target_value, goal.current_value)

  return (
    <>
      <Group
        footer={
          completed && atTarget
            ? // Con el valor en el objetivo la meta seguiría contando como hecha: reabrir no tendría efecto.
              'Baja el valor por debajo del objetivo para reabrir la meta.'
            : undefined
        }
      >
        <Row icon={<Pencil size={18} className="text-muted" />} label="Editar meta" chevron onClick={onEdit} />
        {completed ? (
          !atTarget && (
            <Row
              icon={<RotateCcw size={18} className="text-muted" />}
              label="Reabrir meta"
              onClick={() => update.mutate({ id: goal.id, patch: { completed_at: null } })}
            />
          )
        ) : (
          <Row
            icon={<CircleCheck size={18} className="text-success" />}
            label="Marcar como completada"
            onClick={() => {
              update.mutate({ id: goal.id, patch: { completed_at: new Date().toISOString() } })
              onClose()
            }}
          />
        )}
        {goal.archived ? (
          <Row
            icon={<ArchiveRestore size={18} className="text-muted" />}
            label="Restaurar meta"
            onClick={() => {
              archive(goal.id, false)
              onClose()
            }}
          />
        ) : (
          <Row
            icon={<Archive size={18} className="text-muted" />}
            label="Archivar meta"
            detail="Se oculta de la lista; conserva su historial"
            onClick={() => {
              archive(goal.id, true)
              onClose()
            }}
          />
        )}
      </Group>

      {confirmDelete ? (
        <Group footer="Se borrará la meta y todo su historial. No se puede deshacer.">
          <Row
            icon={<Trash2 size={18} className="text-danger" />}
            label="Eliminar definitivamente"
            destructive
            onClick={() => {
              del.mutate(goal.id)
              onClose()
            }}
          />
          <Row label="Cancelar" onClick={() => setConfirmDelete(false)} />
        </Group>
      ) : (
        <Group>
          <Row
            icon={<Trash2 size={18} className="text-danger" />}
            label="Eliminar meta"
            destructive
            onClick={() => setConfirmDelete(true)}
          />
        </Group>
      )}
    </>
  )
}
