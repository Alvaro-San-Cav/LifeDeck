import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { BirthdayCard } from '../training/BirthdayCard'
import { TodayBirthdays } from '../contacts/TodayBirthdays'
import { GarminKeyReminder } from '../training/KeyReminder'
import { Archive, CalendarCheck, CloudOff, Pencil, Plus } from 'lucide-react'
import { Button, Column, Columns, EmptyState, Group, Page, Row } from '../../components/ui'
import { addDays } from '../../lib/dates'
import {
  MAX_PAST_DAYS,
  emptyHabitDays,
  existsOn,
  indexHabitDays,
  isAvoid,
  isCompleted,
  isScheduled,
  streakWindowStart,
  type HabitDays,
} from '../../lib/domain'
import { isSupabaseConfigured } from '../../lib/supabase'
import type { Habit, ISODate } from '../../types/db'
import { ArchivedSheet } from '../habits/ArchivedSheet'
import { HabitDetail } from '../habits/HabitDetail'
import { HabitSheet } from '../habits/HabitSheet'
import { moveItem } from '../habits/order'
import { bestStreak, dayStatus, recentDays } from '../habits/stats'
import { computeStreak } from '../habits/streaks'
import { useHabits, useLogs, useReorderHabits, useSetLog } from '../habits/api'
import type { DayEdit } from '../habits/DayEditor'
import { DayNav } from './DayNav'
import { DaySheet } from './DaySheet'
import { EditRow } from './EditRow'
import { dayTitle, formatDayEs, formatQty } from './format'
import { HabitRow } from './HabitRow'
import { useFlip, useToday, useUndo } from './hooks'
import { SummaryCard } from './SummaryCard'
import { UndoToast } from './UndoToast'
import { Explore, MapCard, QuickActions, StatusLine, Telemetry } from './hub'
import { DayNotes } from '../weather/DayNotes'
import { Briefing } from './hub/Briefing'
import { AdvicePanel } from '../advice/AdvicePanel'
import { AutoHabits } from '../habits/AutoHabits'
import { AutoGoals } from '../goals/AutoGoals'
import { greeting } from '../../lib/greeting'

const HISTORY_DAYS = 7
const EMPTY_DAYS: HabitDays = emptyHabitDays()

/** Estado de una fila en la lista del día (para ordenar: pendientes, hechos, saltados). */
type RowState = 'pending' | 'done' | 'skipped'

type View =
  | { kind: 'form'; habit: Habit | null; n: number }
  | { kind: 'detail'; id: string }
  | { kind: 'day'; id: string }
  | { kind: 'archived' }
  | null

/**
 * Retrasa el reordenado (hechos al final) para que primero se vea el check
 * y después la fila se deslice. La primera carga ordena sin esperar.
 */
function useSettledKey(key: string, ready: boolean, delay = 450): string {
  const [settled, setSettled] = useState<string | null>(null)
  // Primera carga: fijar el orden ya (ajuste de estado durante el render, sin efecto).
  if (ready && settled === null) setSettled(key)
  useEffect(() => {
    if (!ready || settled === null || key === settled) return
    const t = setTimeout(() => setSettled(key), delay)
    return () => clearTimeout(t)
  }, [key, ready, settled, delay])
  return settled ?? key
}

export function TodayPage() {
  const today = useToday()
  const from = streakWindowStart(today)
  const minDate = addDays(today, -MAX_PAST_DAYS)
  const habitsQ = useHabits()
  // Una sola consulta (ventana de rachas) sirve para Hoy, los días pasados y el detalle.
  const logsQ = useLogs(from, today)
  const setLog = useSetLog()
  const reorder = useReorderHabits()
  const undo = useUndo()

  const [editing, setEditing] = useState(false)
  const [view, setView] = useState<View>(null)
  /** Día elegido (null = hoy). Nunca futuro ni más allá de MAX_PAST_DAYS. */
  const [picked, setPicked] = useState<ISODate | null>(null)
  const date = picked && picked < today && picked >= minDate ? picked : today
  const isToday = date === today
  const goTo = (d: ISODate) => {
    setPicked(d >= today ? null : d < minDate ? minDate : d)
    undo.dismiss()
  }

  // Volver a tocar la pestaña Hoy estando en Hoy: vuelta al estado inicial (hoy, sin edición ni aviso).
  const { dismiss: dismissUndo } = undo
  useEffect(() => {
    const reset = () => {
      setPicked(null)
      setEditing(false)
      dismissUndo()
    }
    window.addEventListener('lifedeck:hub-home', reset)
    return () => window.removeEventListener('lifedeck:hub-home', reset)
  }, [dismissUndo])

  const habits = useMemo(() => habitsQ.data ?? [], [habitsQ.data])
  const dayIdx = useMemo(() => indexHabitDays(logsQ.data ?? []), [logsQ.data])
  const daysFor = (id: string) => dayIdx.get(id) ?? EMPTY_DAYS
  const valueOn = (id: string) => daysFor(id).values.get(date) ?? 0
  const noteOn = (id: string) => daysFor(id).notes.get(date) ?? null
  /** Saltado ese día (y no cumplido: si se cumplió, cuenta como hecho). */
  const skippedOn = (h: Habit) => !isAvoid(h) && daysFor(h.id).skipped.has(date) && !isCompleted(h, valueOn(h.id))
  const rowState = (h: Habit): RowState =>
    skippedOn(h) ? 'skipped' : isCompleted(h, valueOn(h.id)) ? 'done' : 'pending'
  const lastDays = useMemo(() => recentDays(date, HISTORY_DAYS), [date])

  // Sólo hábitos que existían ese día y tocaban (los archivados no se cargan).
  const visible = habits.filter((h) => isScheduled(h, date) && existsOn(h, date))
  const states = visible.map((h) => `${h.id}:${rowState(h)}`).join(',')
  // Orden "asentado": el reordenado espera un instante para que primero se vea el check.
  // Al cambiar de día se ordena al momento (el orden asentado de otro día no vale).
  const [settledDate, settledStates = ''] = useSettledKey(`${date}|${states}`, !logsQ.isPending).split('|')
  const settled = new Map(
    settledDate === date
      ? settledStates
          .split(',')
          .filter(Boolean)
          .map((x) => x.split(':') as [string, RowState])
      : [],
  )
  const rank = (h: Habit) => ({ pending: 0, done: 1, skipped: 2 })[settled.get(h.id) ?? rowState(h)]
  const ordered = visible.map((h, i) => ({ h, i })).sort((a, b) => rank(a.h) - rank(b.h) || a.i - b.i).map((x) => x.h)
  const list = editing ? habits : ordered
  const flipRef = useFlip(`${editing}:${list.map((h) => h.id).join('|')}`)

  const close = () => setView(null)
  const openNew = () => setView({ kind: 'form', habit: null, n: Date.now() })
  const openDetail = (h: Habit) => setView({ kind: 'detail', id: h.id })
  const byId = (id: string) => habits.find((h) => h.id === id)

  function onTap(h: Habit) {
    const v = valueOn(h.id)
    const wasSkipped = daysFor(h.id).skipped.has(date)
    let next: number
    let message: string
    if (isAvoid(h)) {
      next = v >= 1 ? 0 : 1
      message = next ? `Recaída registrada: ${h.name}` : `Recaída quitada: ${h.name}`
    } else if (h.type === 'quantity') {
      next = (skippedOn(h) ? 0 : v) + 1
      message = `${h.name}: ${formatQty(next)} de ${formatQty(h.target_qty)}`
    } else {
      next = isCompleted(h, v) ? 0 : 1
      message = next ? `${h.name} hecho` : `${h.name} desmarcado`
    }
    setLog.mutate({ habitId: h.id, date, value: next })
    undo.show(message, () => setLog.mutate({ habitId: h.id, date, value: v, skipped: wasSkipped }))
  }

  function onSaveDay(h: Habit, edit: DayEdit) {
    const prev = { value: valueOn(h.id), skipped: daysFor(h.id).skipped.has(date), note: noteOn(h.id) }
    // Un "Deshacer" anterior (p. ej. de un toque) ya no debe poder pisar lo que se guarda ahora.
    undo.dismiss()
    // Solo la nota: un hábito automático se sigue actualizando ese día.
    const auto = h.auto && edit.value === prev.value && edit.skipped === prev.skipped ? { keepAuto: true } : {}
    setLog.mutate({ habitId: h.id, date, value: edit.value, skipped: edit.skipped, note: edit.note, ...auto })
    const restore = () => setLog.mutate({ habitId: h.id, date, ...prev, ...auto })
    if (edit.skipped && !prev.skipped) {
      undo.show(`${h.name} saltado`, restore)
    } else if (edit.value !== prev.value || edit.skipped !== prev.skipped || (edit.note ?? null) !== prev.note) {
      undo.show(`${h.name}: día guardado`, restore)
    }
    close()
  }

  const error = habitsQ.error || logsQ.error
  // Cargando = aún no hay datos (al cambiar de día se siguen viendo los del día anterior mientras llegan).
  const loading = isSupabaseConfigured && !error && (!habitsQ.data || !logsQ.data)
  const isEmpty = !loading && !error && habits.length === 0
  // Los de evitar son contadores, no tareas: no cuentan en hechos/total (igual que en Progreso).
  const tasks = visible.filter((h) => !isAvoid(h))
  const skippedCount = tasks.filter(skippedOn).length
  const total = tasks.length - skippedCount
  const done = tasks.filter((h) => rowState(h) === 'done').length
  const showHub = isToday && !editing && !error

  const headerAction = editing ? (
    <Button variant="ghost" onClick={() => setEditing(false)}>
      Listo
    </Button>
  ) : !isToday ? (
    <Button variant="secondary" onClick={() => goTo(today)}>
      Volver a hoy
    </Button>
  ) : undefined

  let body
  if (loading) {
    body = (
      <div aria-busy="true" aria-label="Cargando">
        <div className="skel cut mb-4 h-[88px]" />
        <ul className="stagger flex flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <li key={i} className="skel cut-sm h-16" />
          ))}
        </ul>
      </div>
    )
  } else if (error) {
    body = (
      <EmptyState
        icon={<CloudOff size={26} strokeWidth={2} />}
        title="No se pudieron cargar tus hábitos"
        hint="Revisa la conexión e inténtalo de nuevo."
        action={
          <Button
            variant="secondary"
            onClick={() => {
              void habitsQ.refetch()
              void logsQ.refetch()
            }}
          >
            Reintentar
          </Button>
        }
      />
    )
  } else if (isEmpty) {
    // Sin hábitos no hay sección: para crear el primero está «+ HÁBITO» en Acciones.
    body = null
  } else if (editing) {
    body = (
      <>
        <ul className="stagger flex flex-col gap-2">
          {list.map((h, i) => (
            <li key={h.id} ref={flipRef(h.id)}>
              <EditRow
                habit={h}
                first={i === 0}
                last={i === list.length - 1}
                onOpen={() => openDetail(h)}
                onMove={(d) => reorder.mutate(moveItem(habits, i, d))}
              />
            </li>
          ))}
        </ul>
        {reorder.isError && <p className="mt-3 text-center text-sm text-danger">No se pudo guardar el orden.</p>}
        <div className="mt-6">
          <Group footer="Toca un hábito para ver su progreso, editarlo o borrarlo.">
            <Row icon={<RowIcon><Plus size={16} strokeWidth={2.5} /></RowIcon>} label="Nuevo hábito" onClick={openNew} chevron />
            <Row
              icon={<RowIcon><Archive size={16} strokeWidth={2.25} /></RowIcon>}
              label="Archivados"
              onClick={() => setView({ kind: 'archived' })}
              chevron
            />
          </Group>
        </div>
      </>
    )
  } else if (list.length === 0) {
    body = (
      <EmptyState
        icon={<CalendarCheck size={26} strokeWidth={2} />}
        title={isToday ? 'Hoy no toca nada' : 'Ese día no tocaba nada'}
        hint={isToday ? 'Día libre. Puedes ver todos tus hábitos desde Editar.' : 'Ningún hábito estaba programado ese día.'}
      />
    )
  } else {
    body = (
      <>
        {(total > 0 || skippedCount > 0) && <SummaryCard done={done} total={total} skipped={skippedCount} past={!isToday} />}
        <ul className="stagger flex flex-col gap-2">
          {list.map((h) => {
            const d = daysFor(h.id)
            const v = valueOn(h.id)
            const state = rowState(h)
            const streak = computeStreak(h, d.values, today, d.skipped)
            return (
              <li key={h.id} ref={flipRef(h.id)}>
                <HabitRow
                  habit={h}
                  value={v}
                  done={state === 'done'}
                  skipped={state === 'skipped'}
                  hasNote={d.notes.has(date)}
                  streak={streak}
                  best={isAvoid(h) ? bestStreak(h, d.values, from, today) : undefined}
                  history={lastDays.map((day) => dayStatus(h, d.values, day, today, d.skipped))}
                  isToday={isToday}
                  onTap={() => onTap(h)}
                  onLongPress={() => setView({ kind: 'day', id: h.id })}
                  onOpen={() => openDetail(h)}
                />
              </li>
            )
          })}
        </ul>
        {setLog.isError && <p className="mt-3 text-center text-sm text-danger">No se pudo guardar el último cambio.</p>}
        <p className="mt-4 text-center text-[13px] text-subtle">Mantén pulsado un hábito para saltar el día o añadir una nota.</p>
      </>
    )
  }

  const detailHabit = view?.kind === 'detail' ? byId(view.id) : undefined
  const dayHabit = view?.kind === 'day' ? byId(view.id) : undefined
  const showNav = !editing && !loading && !error && !isEmpty
  const habitsMeta = !loading && !isEmpty && (total > 0 || skippedCount > 0) ? `${done}/${total}` : null

  return (
    <Page title={dayTitle(date, today)} subtitle={isToday ? `${greeting()} · ${formatDayEs(date)}` : formatDayEs(date)} action={headerAction}>
      {isToday && <StatusLine />}
      {/* Escritorio: el día (avisos, parte, acciones, hábitos) a la izquierda y la telemetría a la derecha. */}
      {/* Escritorio: la telemetría ocupa dos filas a la derecha; el mapa va en la segunda fila de la izquierda,
          pegado a lo que haya arriba (sin hábitos la columna izquierda es corta y quedaba un hueco enorme). */}
      <Columns layout="main-side" className="pb-8 lg:grid-rows-[auto_1fr]">
        <Column>
          {isToday && <DayNotes />}
          {showNav && (
            <DayNav date={date} today={today} min={minDate} onPrev={() => goTo(addDays(date, -1))} onNext={() => goTo(addDays(date, 1))} />
          )}
          {isToday && <GarminKeyReminder className="mb-3" />}
          {isToday && <BirthdayCard className="mb-3" />}
          {isToday && <TodayBirthdays className="mb-3" />}
          {isSupabaseConfigured && <AutoHabits today={today} />}
          {isSupabaseConfigured && <AutoGoals today={today} />}
          {showHub && <AdvicePanel compact className="mb-3" />}
          {showHub && <Briefing today={today} />}
          {showHub && <QuickActions today={today} habitCount={loading ? null : habits.length} onNewHabit={openNew} />}
          {showHub && !isEmpty && (
            <h2 className="sec">
              <span className="sec-idx">02</span>Hábitos
              {habitsMeta && <span className="sec-meta">{habitsMeta}</span>}
              {!isEmpty && !loading && (
                <button
                  type="button"
                  aria-label="Editar"
                  onClick={() => setEditing(true)}
                  className="press order-3 -my-3 flex min-h-11 items-center gap-1 px-1 text-[9.5px] text-subtle hover:text-accent"
                >
                  <Pencil size={11} strokeWidth={2.25} aria-hidden />
                  EDITAR
                </button>
              )}
            </h2>
          )}
          {body}
        </Column>
        {showHub && (
          <Column className="lg:row-span-2">
            <Telemetry today={today} />
            {/* En escritorio la barra lateral ya lleva a estas pantallas. */}
            <div className="lg:hidden">
              <Explore />
            </div>
          </Column>
        )}
        {showHub && (
          <Column className="lg:col-start-1 lg:row-start-2">
            <MapCard today={today} />
          </Column>
        )}
      </Columns>
      <UndoToast state={undo.state} onDismiss={undo.dismiss} />

      {view?.kind === 'form' && <HabitSheet key={view.n} open habit={view.habit} onClose={close} />}
      {view?.kind === 'archived' && <ArchivedSheet onClose={close} />}
      {detailHabit && (
        <HabitDetail
          habit={detailHabit}
          days={daysFor(detailHabit.id)}
          from={from}
          today={today}
          date={date}
          onClose={close}
          onEdit={() => setView({ kind: 'form', habit: detailHabit, n: Date.now() })}
        />
      )}
      {dayHabit && (
        <DaySheet
          key={`${dayHabit.id}:${date}`}
          habit={dayHabit}
          date={date}
          today={today}
          value={valueOn(dayHabit.id)}
          skipped={daysFor(dayHabit.id).skipped.has(date)}
          note={noteOn(dayHabit.id)}
          onClose={close}
          onDetails={() => openDetail(dayHabit)}
          onSave={(edit) => onSaveDay(dayHabit, edit)}
        />
      )}
    </Page>
  )
}

function RowIcon({ children }: { children: ReactNode }) {
  return <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-surface-2 text-muted">{children}</span>
}
