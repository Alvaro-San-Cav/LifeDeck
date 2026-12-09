// Crear / editar / borrar un evento de Google Calendar.
import { useState } from 'react'
import { ExternalLink, Repeat, Trash2 } from 'lucide-react'
import { Button, Field, Group, Input, Row, Sheet, Toggle, cx } from '../../components/ui'
import type { ISODate } from '../../types/db'
import { gcalErrorText, useDeleteEvent, useSaveEvent } from './api'
import { addDays } from '../../lib/dates'
import { EVENT_COLORS, emptyForm, formFromEvent, formSpanDays, formToInput, shiftStart, type CalEvent, type EventForm } from './logic'

const inputCls =
  'cut-sm min-h-11 w-full min-w-0 appearance-none bg-surface-2 px-3 text-text shadow-[inset_0_0_0_1px_var(--color-border)] outline-none focus:shadow-[inset_0_0_0_1px_var(--color-accent)]'

function withTime(f: EventForm, time?: string): EventForm {
  if (!time) return f
  const [h, m] = time.split(':').map(Number)
  const end = `${String(Math.min(23, h + 1)).padStart(2, '0')}:${String(h >= 23 ? 59 : m).padStart(2, '0')}`
  return { ...f, startTime: time, endTime: end }
}

function ColorDot({ label, color, on, onClick }: { label: string; color: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cx('press cut-sm h-11 w-11', on && 'ring-2 ring-text ring-offset-2 ring-offset-surface')}
      style={{ background: color, boxShadow: on ? `0 0 12px ${color}` : undefined }}
    />
  )
}

export function EventSheet({
  open,
  onClose,
  event,
  date,
  time,
}: {
  open: boolean
  onClose: () => void
  /** Evento a editar; null = nuevo. */
  event: CalEvent | null
  /** Día preseleccionado al crear. */
  date: ISODate
  /** Hora de inicio preseleccionada al crear ('HH:MM'), p. ej. al tocar una hora en la vista Día. */
  time?: string
}) {
  const [f, setF] = useState<EventForm>(() => (event ? formFromEvent(event) : withTime(emptyForm(date), time)))
  const [error, setError] = useState<string | null>(null)
  const save = useSaveEvent()
  const del = useDeleteEvent()
  // Para qué evento/día/hora se rellenó el formulario: al abrir (o cambiar) se vuelve a rellenar.
  // Por id, para que un refresco de Google con la hoja abierta no borre lo que escribes.
  const fillKey = open ? `${event?.id ?? ''}|${date}|${time ?? ''}` : null
  const [filledFor, setFilledFor] = useState<string | null>(fillKey)

  if (fillKey !== filledFor) {
    setFilledFor(fillKey)
    if (fillKey) {
      setF(event ? formFromEvent(event) : withTime(emptyForm(date), time))
      setError(null)
    }
  }

  const set = <K extends keyof EventForm>(k: K, v: EventForm[K]) => setF((p) => ({ ...p, [k]: v }))
  const busy = save.isPending || del.isPending

  function submit() {
    const input = formToInput(f)
    if (typeof input === 'string') return setError(input)
    setError(null)
    save.mutate(
      { id: event?.id, input },
      { onSuccess: onClose, onError: (e) => setError(gcalErrorText(e)) },
    )
  }

  function remove() {
    if (!event) return
    const msg = event.recurring
      ? '¿Borrar esta repetición del evento en Google Calendar?'
      : '¿Borrar el evento de Google Calendar?'
    if (!confirm(msg)) return
    del.mutate(event.id, { onSuccess: onClose, onError: (e) => setError(gcalErrorText(e)) })
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={event ? 'Editar evento' : 'Nuevo evento'}
      action={
        <Button onClick={submit} disabled={busy} className="min-h-9 px-3">
          {save.isPending ? 'Guardando…' : 'Guardar'}
        </Button>
      }
    >
      <div className="flex flex-col gap-5 pb-6">
        <Input
          label="Título"
          value={f.title}
          maxLength={300}
          autoFocus={!event}
          onChange={(e) => set('title', e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />

        <Group>
          <Row label="Todo el día" trailing={<Toggle label="Todo el día" checked={f.allDay} onChange={(v) => set('allDay', v)} />} />
        </Group>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Desde">
            <input
              type="date"
              aria-label="Desde"
              className={inputCls}
              value={f.date}
              onChange={(e) => {
                const d = e.target.value as ISODate
                if (!d) return
                // Mover el inicio arrastra el fin (mantiene la duración en días).
                setF((p) => ({ ...p, date: d, endDate: addDays(d, formSpanDays(p) - 1) }))
              }}
            />
          </Field>
          <Field label="Hasta">
            <input
              type="date"
              aria-label="Hasta"
              className={inputCls}
              value={f.endDate}
              min={f.date}
              onChange={(e) => e.target.value && set('endDate', e.target.value as ISODate)}
            />
          </Field>
          <div className="col-span-2 -mt-1 flex flex-wrap items-center gap-1.5" role="group" aria-label="Duración en días">
            {[1, 2, 3, 7].map((n) => {
              const on = formSpanDays(f) === n
              return (
                <button
                  key={n}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set('endDate', addDays(f.date, n - 1))}
                  className={cx(
                    'press cut-sm min-h-11 px-3 font-mono text-[11px] uppercase tracking-[0.08em]',
                    on ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted shadow-[inset_0_0_0_1px_var(--color-border)]',
                  )}
                >
                  {n === 1 ? '1 día' : n === 7 ? '1 semana' : `${n} días`}
                </button>
              )
            })}
            {![1, 2, 3, 7].includes(formSpanDays(f)) && (
              <span className="font-mono text-[11px] text-accent">{formSpanDays(f)} días</span>
            )}
          </div>
          {!f.allDay && (
            <>
              <Field label="Empieza">
                <input
                  type="time"
                  aria-label="Empieza"
                  className={inputCls}
                  value={f.startTime}
                  // Mover el inicio arrastra el fin (mantiene la duración).
                  onChange={(e) => {
                    const t = e.target.value
                    setF((p) => shiftStart(p, t))
                  }}
                />
              </Field>
              <Field label="Acaba">
                <input type="time" aria-label="Acaba" className={inputCls} value={f.endTime} onChange={(e) => set('endTime', e.target.value)} />
              </Field>
            </>
          )}
        </div>

        <Field label="Color">
          <div role="radiogroup" aria-label="Color del evento" className="flex flex-wrap gap-2">
            <ColorDot label="Del calendario" color="var(--color-accent)" on={f.colorId == null} onClick={() => set('colorId', null)} />
            {EVENT_COLORS.map((c) => (
              <ColorDot key={c.id} label={c.name} color={c.hex} on={f.colorId === c.id} onClick={() => set('colorId', c.id)} />
            ))}
          </div>
        </Field>

        <Input label="Ubicación" value={f.location} maxLength={500} onChange={(e) => set('location', e.target.value)} />
        <Field label="Notas">
          <textarea
            aria-label="Notas"
            className={inputCls + ' min-h-24 py-2.5'}
            value={f.description}
            maxLength={4000}
            onChange={(e) => set('description', e.target.value)}
          />
        </Field>

        {event?.recurring && (
          <p className="flex items-center gap-2 text-[13px] text-muted">
            <Repeat size={14} aria-hidden /> Evento repetido: los cambios solo afectan a este día.
          </p>
        )}
        {error && (
          <p role="alert" className="text-[14px] text-danger">
            {error}
          </p>
        )}

        {event && (
          <div className="flex flex-col gap-2">
            {event.link && (
              <a
                href={event.link}
                target="_blank"
                rel="noreferrer"
                className="press inline-flex min-h-11 items-center justify-center gap-2 font-mono text-[13px] uppercase tracking-[0.1em] text-muted"
              >
                <ExternalLink size={16} aria-hidden /> Abrir en Google
              </a>
            )}
            <Button variant="danger" onClick={remove} disabled={busy}>
              <Trash2 size={16} aria-hidden /> {del.isPending ? 'Borrando…' : 'Borrar evento'}
            </Button>
          </div>
        )}
      </div>
    </Sheet>
  )
}
