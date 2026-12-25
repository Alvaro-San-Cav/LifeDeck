import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Bell, Pencil, Trash2 } from 'lucide-react'
import { Button, Card, Segmented, Sheet, cx } from '../../components/ui'
import { ItemIcon } from '../../components/icons'
import { colorHex, resolveVisual } from '../../lib/iconCatalog'
import { creationDate, isAvoid, type HabitDays } from '../../lib/domain'
import type { Habit, ISODate } from '../../types/db'
import { avoidPhrase, dayTitle, formatDayEs, formatDays, formatPercent, formatQty } from '../today/format'
import { useDeleteHabit, useSetLog } from './api'
import { DayEditor, type DayEdit } from './DayEditor'
import { Heatmap } from './Heatmap'
import { MonthCalendar } from './MonthCalendar'
import { formatSchedule } from './schedule'
import { bestStreak, completionRate, monthStart, recentNotes, relapseCount, skippedCount, totalCompletions } from './stats'
import { computeStreak } from './streaks'

const HEATMAP_WEEKS = 16
const NOTES_SHOWN = 8

type CalendarView = 'month' | 'weeks'

/**
 * Detalles de un hábito: rachas, cumplimiento, calendario editable y notas.
 * `days` = logs del hábito en la ventana cargada (desde `from` hasta `today`).
 * `date` = día seleccionado al abrir (el que se ve en Hoy).
 */
export function HabitDetail({
  habit,
  days,
  from,
  today,
  date = today,
  onEdit,
  onClose,
}: {
  habit: Habit
  days: HabitDays
  from: ISODate
  today: ISODate
  date?: ISODate
  onEdit: () => void
  onClose: () => void
}) {
  const remove = useDeleteHabit()
  const setLog = useSetLog()
  const { icon, color } = resolveVisual(habit)
  const hex = colorHex(color)
  const avoid = isAvoid(habit)
  const { values, skipped, notes } = days

  const created = creationDate(habit.created_at)
  const minDate = created && created > from ? created : from
  const [selected, setSelected] = useState<ISODate>(date < minDate ? minDate : date > today ? today : date)
  const [month, setMonth] = useState<ISODate>(() => monthStart(selected))
  const [calView, setCalView] = useState<CalendarView>('month')
  const [savedAt, setSavedAt] = useState<ISODate | null>(null)
  /** Lo último que no se pudo guardar: el editor lo conserva en vez de volver a lo que había. */
  const [failed, setFailed] = useState<(DayEdit & { date: ISODate }) | null>(null)

  useEffect(() => {
    if (!savedAt) return
    const t = setTimeout(() => setSavedAt(null), 2000)
    return () => clearTimeout(t)
  }, [savedAt])

  const select = (d: ISODate) => {
    if (d < minDate || d > today) return
    setSelected(d)
    setMonth(monthStart(d))
  }

  const stats = useMemo(() => {
    const current = computeStreak(habit, values, today, skipped)
    return {
      current,
      best: Math.max(current, bestStreak(habit, values, from, today, skipped)),
      rate: completionRate(habit, values, today, 30, skipped),
      total: totalCompletions(habit, values),
      relapses: relapseCount(values),
      skipped30: skippedCount(habit, values, skipped, today, 30),
    }
  }, [habit, values, skipped, from, today])

  const notesList = useMemo(() => recentNotes(notes, NOTES_SHOWN), [notes])

  const goal = avoid
    ? `Evitar ${avoidPhrase(habit.name)}`
    : habit.type === 'quantity'
      ? `${formatQty(habit.target_qty)}${habit.unit ? ` ${habit.unit}` : ''} al día`
      : 'Sí / No'

  async function onDelete() {
    if (!confirm(`¿Borrar «${habit.name}» y todo su historial? No se puede deshacer.`)) return
    try {
      await remove.mutateAsync(habit.id)
      onClose()
    } catch {
      /* se muestra abajo */
    }
  }

  return (
    <Sheet open onClose={onClose} title={habit.name}>
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <ItemIcon icon={icon} color={color} name={habit.name} size={48} />
          <div className="min-w-0 text-[15px]">
            <p className="truncate">{avoid ? goal : `${formatSchedule(habit.days_of_week)} · ${goal}`}</p>
            <p className="flex items-center gap-1 text-muted">
              {avoid ? (
                'Cada día sin recaída suma'
              ) : habit.reminder_time ? (
                <>
                  <Bell size={14} strokeWidth={2.25} aria-hidden />
                  <span className="tabular-nums">Recordatorio a las {habit.reminder_time.slice(0, 5)}</span>
                </>
              ) : (
                'Sin recordatorio'
              )}
            </p>
          </div>
        </div>

        {avoid ? (
          <div className="grid grid-cols-3 gap-2">
            <Stat label={`Días sin ${avoidPhrase(habit.name)}`} value={formatDays(stats.current)} />
            <Stat label="Récord" value={formatDays(stats.best)} />
            <Stat label="Recaídas" value={stats.relapses} hint="último año" />
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Racha actual" value={formatDays(stats.current)} />
            <Stat label="Mejor racha" value={formatDays(stats.best)} />
            <Stat
              label="Últimos 30 días"
              value={stats.rate.rate === null ? '—' : formatPercent(stats.rate.rate)}
              hint={
                stats.rate.scheduled
                  ? `${stats.rate.done} de ${stats.rate.scheduled}${stats.skipped30 ? ` · ${stats.skipped30} saltados` : ''}`
                  : undefined
              }
            />
          </div>
        )}

        <Card className="p-4">
          <Segmented<CalendarView>
            label="Vista del calendario"
            className="mb-3 w-full"
            value={calView}
            options={[
              { value: 'month', label: 'Mes' },
              { value: 'weeks', label: `${HEATMAP_WEEKS} semanas` },
            ]}
            onChange={setCalView}
          />
          {calView === 'month' ? (
            <MonthCalendar
              habit={habit}
              days={days}
              today={today}
              min={minDate}
              month={month}
              selected={selected}
              hex={hex}
              onMonth={setMonth}
              onSelect={select}
            />
          ) : (
            <>
              <p className="mb-2 text-right text-[13px] text-muted">
                {avoid
                  ? stats.relapses === 1
                    ? '1 recaída'
                    : `${stats.relapses} recaídas`
                  : `Completado ${stats.total === 1 ? '1 vez' : `${stats.total} veces`}`}
              </p>
              <div role="group" aria-label={`Calendario de las últimas ${HEATMAP_WEEKS} semanas`}>
                <Heatmap
                  habit={habit}
                  values={values}
                  skipped={skipped}
                  today={today}
                  hex={hex}
                  weeks={HEATMAP_WEEKS}
                  selected={selected}
                  onSelect={select}
                />
              </div>
            </>
          )}
        </Card>

        <Card className="p-4">
          <div className="mb-4 flex items-baseline justify-between gap-2">
            <h3 className="min-w-0 truncate text-[15px] font-semibold">{dayTitle(selected, today)}</h3>
            <span aria-live="polite" className={cx('text-[13px] first-letter:uppercase', savedAt === selected ? 'font-medium text-accent' : 'text-muted')}>
              {savedAt === selected ? 'Guardado ✓' : formatDayEs(selected)}
            </span>
          </div>
          <DayEditor
            key={`${selected}:${values.get(selected) ?? 0}:${skipped.has(selected)}:${notes.get(selected) ?? ''}:${failed?.date === selected}`}
            habit={habit}
            date={selected}
            today={today}
            value={failed?.date === selected ? failed.value : (values.get(selected) ?? 0)}
            skipped={failed?.date === selected ? failed.skipped : skipped.has(selected)}
            note={failed?.date === selected ? failed.note : (notes.get(selected) ?? null)}
            saveLabel="Guardar día"
            busy={setLog.isPending}
            onSave={(edit) => {
              const keepAuto = Boolean(habit.auto) && edit.value === (values.get(selected) ?? 0) && edit.skipped === skipped.has(selected)
              setFailed(null)
              setLog.mutate(
                { habitId: habit.id, date: selected, ...edit, ...(keepAuto ? { keepAuto } : {}) },
                { onSuccess: () => setSavedAt(selected), onError: () => setFailed({ ...edit, date: selected }) },
              )
            }}
          />
          {setLog.isError && (
            <p role="alert" className="mt-2 text-center text-sm text-danger">
              No se pudo guardar. Inténtalo de nuevo.
            </p>
          )}
        </Card>

        <section aria-labelledby="notes-title" className="flex flex-col gap-1.5">
          <h3 id="notes-title" className="px-4 text-[13px] font-medium tracking-wide text-muted uppercase">
            Notas recientes
          </h3>
          {notesList.length === 0 ? (
            <p className="rounded-2xl bg-surface px-4 py-3 text-[15px] text-muted">
              Aún no hay notas. Añade una desde el editor del día.
            </p>
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-2xl bg-surface">
              {notesList.map((n) => (
                <li key={n.date}>
                  <button
                    type="button"
                    onClick={() => select(n.date)}
                    className="flex w-full flex-col gap-0.5 px-4 py-2.5 text-left active:bg-surface-2"
                  >
                    <span className="text-[13px] text-muted first-letter:uppercase">{formatDayEs(n.date)}</span>
                    <span className="text-[15px] whitespace-pre-line break-words">{n.note}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {remove.isError && (
          <p role="alert" className="text-center text-sm text-danger">
            No se pudo borrar. Inténtalo de nuevo.
          </p>
        )}

        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={onEdit}>
            <Pencil size={17} strokeWidth={2.25} aria-hidden />
            Editar
          </Button>
          <Button variant="secondary" className="text-danger" disabled={remove.isPending} onClick={onDelete}>
            <Trash2 size={17} strokeWidth={2.25} aria-hidden />
            {remove.isPending ? 'Borrando…' : 'Borrar'}
          </Button>
        </div>
        <p className="text-center text-[13px] text-muted">Borrar elimina el hábito y todo su historial.</p>
      </div>
    </Sheet>
  )
}

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <Card className="flex flex-col gap-0.5 p-3">
      <span className="line-clamp-2 min-h-[2lh] text-[12px] leading-tight text-muted">{label}</span>
      <span className="text-[20px] leading-tight font-semibold tabular-nums">{value}</span>
      {hint && <span className="text-[12px] text-subtle tabular-nums">{hint}</span>}
    </Card>
  )
}
