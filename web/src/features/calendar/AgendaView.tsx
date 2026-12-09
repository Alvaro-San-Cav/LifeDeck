// Piezas de la vista Agenda: filas de tarea / evento / fecha de contacto, lista por días y ficha de tarea.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Cake, Check, Inbox, MapPin, Repeat, Trash2 } from 'lucide-react'
import { Button, Field, Input, Sheet, cx } from '../../components/ui'
import { addDays } from '../../lib/dates'
import type { ISODate } from '../../types/db'
import type { Agenda, Entry } from './agenda'
import { relDay } from './format'
import { eventColor, timeLabel, type CalEvent } from './logic'
import { useDeleteTask, useSaveTask, useToggleTask, type Task } from './tasks'

export function TaskRow({ task, today, onOpen, showDate }: { task: Task; today: ISODate; onOpen: (t: Task) => void; showDate?: boolean }) {
  const toggle = useToggleTask()
  const done = Boolean(task.done_at)
  const late = !done && task.date !== null && task.date < today
  return (
    <div className={cx('panel cut-sm flex items-stretch', done && 'opacity-60')}>
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={done ? `Desmarcar ${task.title}` : `Marcar hecha ${task.title}`}
        onClick={() => toggle.mutate({ id: task.id, done: !done })}
        className="press flex w-12 shrink-0 items-center justify-center"
      >
        <span
          className={cx(
            'flex h-5 w-5 items-center justify-center transition-colors',
            done ? 'bg-success text-on-accent' : late ? 'shadow-[inset_0_0_0_1.5px_var(--color-danger)]' : 'shadow-[inset_0_0_0_1.5px_var(--color-accent)]',
          )}
        >
          {done && <Check size={14} strokeWidth={3} className="animate-fade-in" />}
        </span>
      </button>
      <button type="button" onClick={() => onOpen(task)} className="press flex min-w-0 flex-1 flex-col gap-0.5 py-3 pr-4 text-left">
        {(task.time || showDate) && (
          <span className={cx('hud text-[11px]', late ? 'text-danger' : 'text-accent')}>
            {[showDate && task.date ? relDay(task.date, today) : null, task.time].filter(Boolean).join(' · ')}
          </span>
        )}
        <span className={cx('truncate text-[16px]', done ? 'text-muted line-through' : 'text-text')}>{task.title}</span>
        {task.notes && <span className="truncate text-[13px] text-muted">{task.notes}</span>}
      </button>
    </div>
  )
}

function EventRow({ event, day, onOpen }: { event: CalEvent; day: ISODate; onOpen: (e: CalEvent) => void }) {
  const color = eventColor(event)
  return (
    <button type="button" onClick={() => onOpen(event)} className="press panel cut-sm flex w-full items-stretch gap-3 py-3 pr-4 pl-3 text-left">
      <span aria-hidden className="w-[3px] shrink-0" style={{ background: color, boxShadow: `0 0 8px ${color}` }} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="hud text-[11px]" style={{ color }}>
          {timeLabel(event, day)}
        </span>
        <span className="truncate text-[16px] text-text">{event.title}</span>
        {(event.location || event.recurring) && (
          <span className="flex items-center gap-2 truncate text-[13px] text-muted">
            {event.recurring && <Repeat size={12} aria-label="Se repite" />}
            {event.location && (
              <>
                <MapPin size={12} aria-hidden /> <span className="truncate">{event.location}</span>
              </>
            )}
          </span>
        )}
      </span>
    </button>
  )
}

function DateRow({ title, sub }: { title: string; sub: string | null }) {
  return (
    <Link to="/contacts" className="press panel cut-sm flex items-center gap-3 px-4 py-3">
      <Cake size={16} className="shrink-0 text-warning" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-[15px] text-text">{title}</span>
      {sub && <span className="hud shrink-0 text-[10px] text-warning">{sub}</span>}
    </Link>
  )
}

export function EntryRow({ entry, day, today, onTask, onEvent }: {
  entry: Entry
  day: ISODate
  today: ISODate
  onTask: (t: Task) => void
  onEvent: (e: CalEvent) => void
}) {
  if (entry.kind === 'task') return <TaskRow task={entry.task} today={today} onOpen={onTask} />
  if (entry.kind === 'event') return <EventRow event={entry.event} day={day} onOpen={onEvent} />
  return <DateRow title={entry.title} sub={entry.sub} />
}

function DayHead({ label, count, tone }: { label: string; count?: number; tone?: 'danger' }) {
  return (
    <h3 className={cx('hud mb-2 flex items-baseline gap-2 px-1 text-[11px]', tone === 'danger' ? 'text-danger' : 'text-muted')}>
      <span className={tone === 'danger' ? 'text-danger' : 'text-accent'}>//</span>
      <span className="first-letter:uppercase">{label}</span>
      {count != null && count > 0 && <span className="text-subtle">· {count}</span>}
    </h3>
  )
}

/** Lista cronológica: vencidas, días con algo (hoy siempre) y bandeja sin fecha al final. */
export function AgendaList({ agenda, today, onTask, onEvent, onNew }: {
  agenda: Agenda
  today: ISODate
  onTask: (t: Task) => void
  onEvent: (e: CalEvent) => void
  onNew: (date: ISODate | null) => void
}) {
  return (
    <div className="flex flex-col gap-5">
      {agenda.overdue.length > 0 && (
        <section aria-label="Vencidas">
          <DayHead label="Vencidas" count={agenda.overdue.length} tone="danger" />
          <ul className="stagger flex flex-col gap-2">
            {agenda.overdue.map((t) => (
              <li key={t.id}>
                <TaskRow task={t} today={today} onOpen={onTask} showDate />
              </li>
            ))}
          </ul>
        </section>
      )}

      {agenda.days.map((d) => (
        <section key={d.date} aria-label={relDay(d.date, today)}>
          <DayHead label={relDay(d.date, today)} count={d.entries.length} />
          {d.entries.length === 0 ? (
            <button
              type="button"
              onClick={() => onNew(d.date)}
              className="press panel cut-sm flex w-full items-center gap-3 px-4 py-4 text-left text-[14px] text-muted"
            >
              Nada para hoy. Escribe arriba o toca para añadir una tarea.
            </button>
          ) : (
            <ul className="stagger flex flex-col gap-2">
              {d.entries.map((e) => (
                <li key={e.key}>
                  <EntryRow entry={e} day={d.date} today={today} onTask={onTask} onEvent={onEvent} />
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}

      <section aria-label="Sin fecha">
        <DayHead label="Sin fecha" count={agenda.undated.length} />
        {agenda.undated.length === 0 ? (
          <button
            type="button"
            onClick={() => onNew(null)}
            className="press panel cut-sm flex w-full items-center gap-3 px-4 py-3 text-left text-[13px] text-subtle"
          >
            <Inbox size={14} aria-hidden /> Ideas y cosas sin día: guárdalas aquí.
          </button>
        ) : (
          <ul className="stagger flex flex-col gap-2">
            {agenda.undated.map((t) => (
              <li key={t.id}>
                <TaskRow task={t} today={today} onOpen={onTask} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

/** Crear / editar una tarea. `task` null = nueva (con `date` como día propuesto). */
export function TaskSheet({ open, task, date, today, onClose }: {
  open: boolean
  task: Task | null
  date: ISODate | null
  today: ISODate
  onClose: () => void
}) {
  const save = useSaveTask()
  const del = useDeleteTask()
  const toggle = useToggleTask()
  const [title, setTitle] = useState('')
  const [notes, setNotes] = useState('')
  const [day, setDay] = useState<string>('')
  const [time, setTime] = useState('')
  const [err, setErr] = useState<string | null>(null)
  // Para qué tarea/día se rellenó el formulario: al abrir (o cambiar de tarea) se vuelve a rellenar.
  // Se compara por id para que un refresco de la lista con la hoja abierta no borre lo que escribes.
  const [filledFor, setFilledFor] = useState<{ id: string | null; date: ISODate | null } | null>(null)
  const taskId = task?.id ?? null

  if (open && (!filledFor || filledFor.id !== taskId || filledFor.date !== date)) {
    setFilledFor({ id: taskId, date })
    setTitle(task?.title ?? '')
    setNotes(task?.notes ?? '')
    setDay(task ? (task.date ?? '') : (date ?? ''))
    setTime(task?.time ?? '')
    setErr(null)
  } else if (!open && filledFor) {
    setFilledFor(null)
  }

  function submit() {
    if (!title.trim()) return setErr('Ponle un título.')
    save.mutate(
      { id: task?.id, title, notes: notes || null, date: (day || null) as ISODate | null, time: day && time ? time : null },
      { onSuccess: onClose, onError: () => setErr('No se pudo guardar. Inténtalo de nuevo.') },
    )
  }

  const quick: { label: string; value: string }[] = [
    { label: 'Hoy', value: today },
    { label: 'Mañana', value: addDays(today, 1) },
    { label: '+1 sem', value: addDays(day && day >= today ? (day as ISODate) : today, 7) },
    { label: 'Sin fecha', value: '' },
  ]

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={task ? 'Tarea' : 'Nueva tarea'}
      action={
        <Button className="min-h-9 px-3" onClick={submit} disabled={save.isPending}>
          Guardar
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Qué" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Llamar al banco" maxLength={200} autoFocus={!task} />
        <Field label="Cuándo">
          <div className="flex flex-wrap gap-2">
            {quick.map((q) => (
              <button
                key={q.label}
                type="button"
                aria-pressed={day === q.value}
                onClick={() => setDay(q.value)}
                className={cx(
                  'press cut-sm hud min-h-11 px-3 text-[11px]',
                  day === q.value ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted shadow-[inset_0_0_0_1px_var(--color-border)]',
                )}
              >
                {q.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Input type="date" aria-label="Día" value={day} onChange={(e) => setDay(e.target.value)} />
            <Input type="time" aria-label="Hora" value={time} onChange={(e) => setTime(e.target.value)} disabled={!day} />
          </div>
        </Field>
        <label className="flex flex-col gap-1.5">
          <span className="hud px-1 text-[11px] text-muted">Notas</span>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            maxLength={2000}
            className="w-full bg-surface-2 px-3.5 py-3 text-text outline-none shadow-[inset_0_0_0_1px_var(--color-border)] focus:shadow-[inset_0_0_0_1px_var(--color-accent)]"
          />
        </label>
        {err && (
          <p role="alert" className="text-[14px] text-danger">
            {err}
          </p>
        )}
        {task && (
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              disabled={toggle.isPending}
              onClick={() =>
                toggle.mutate({ id: task.id, done: !task.done_at }, { onSuccess: onClose, onError: () => setErr('No se pudo actualizar. Inténtalo de nuevo.') })
              }
            >
              {task.done_at ? 'Marcar pendiente' : 'Marcar hecha'}
            </Button>
            <Button
              variant="danger"
              aria-label="Borrar tarea"
              disabled={del.isPending}
              onClick={() => {
                if (!confirm(`¿Borrar «${task.title}»?`)) return
                del.mutate(task.id, { onSuccess: onClose, onError: () => setErr('No se pudo borrar. Inténtalo de nuevo.') })
              }}
            >
              <Trash2 size={16} aria-hidden />
            </Button>
          </div>
        )}
      </div>
    </Sheet>
  )
}
