import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Card, IconButton, cx } from '../../components/ui'
import { addDays, daysBetween } from '../../lib/dates'
import type { ISODate } from '../../types/db'
import { useToday } from '../today/hooks'
import { useJournal, useUpsertJournal } from './api'
import { formatJournalDay } from './format'
import { MOODS, soft } from './mood'

const NOTE_DEBOUNCE_MS = 800
/** Cuántos días atrás se puede editar desde la tarjeta. */
const MAX_DAYS_BACK = 365

/**
 * Tarjeta de check-in diario: ánimo (5 niveles) + nota opcional.
 * Guarda sola (ánimo al tocar; nota con debounce y al salir del campo). Permite ir a días anteriores.
 */
export function JournalCheckIn({ initialDate, className }: { initialDate?: ISODate; className?: string }) {
  const today = useToday()
  const [date, setDate] = useState<ISODate>(initialDate ?? today)
  const isToday = date === today
  const q = useJournal({ from: date, to: date })
  const upsert = useUpsertJournal()
  const entry = q.data?.find((e) => e.date === date)
  // Mientras llega la nota guardada no se puede escribir: lo tecleado la sobrescribiría al guardar.
  const loadingNote = q.isLoading
  const atOldest = daysBetween(date, today) >= MAX_DAYS_BACK

  // Borrador local de la nota; se sincroniza con el servidor mientras no haya cambios sin guardar.
  const [draft, setDraft] = useState('')
  const dirty = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (!dirty.current) setDraft(entry?.note ?? '')
  }, [entry?.note, date])

  const shown = useRef(date)
  useEffect(() => {
    shown.current = date
  }, [date])

  // Guardar la nota pendiente al cambiar de día o desmontar.
  const pending = useRef<{ date: ISODate; text: string } | null>(null)

  const { mutate } = upsert
  const flush = useCallback(
    (d: ISODate, text: string) => {
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
      if (!dirty.current) return
      dirty.current = false
      const note = text.trim() ? text : null
      mutate(
        { date: d, note },
        {
          onSuccess: () => setSaved(true),
          // Al fallar se recupera la nota guardada: lo que acabas de escribir vuelve al cuadro, sin guardar.
          onError: () => {
            if (shown.current !== d || dirty.current) return
            dirty.current = true
            pending.current = { date: d, text }
            setDraft(text)
          },
        },
      )
    },
    [mutate],
  )

  useEffect(() => {
    return () => {
      if (pending.current) flush(pending.current.date, pending.current.text)
    }
  }, [date, flush])

  const onNoteChange = (text: string) => {
    setDraft(text)
    setSaved(false)
    dirty.current = true
    pending.current = { date, text }
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => flush(date, text), NOTE_DEBOUNCE_MS)
  }

  const go = (n: number) => {
    const next = addDays(date, n)
    if (next > today || daysBetween(next, today) > MAX_DAYS_BACK) return
    if (pending.current) flush(pending.current.date, pending.current.text)
    pending.current = null
    dirty.current = false
    setSaved(false)
    setDate(next)
  }

  const selectMood = (value: number) => {
    mutate({ date, mood: entry?.mood === value ? null : value })
  }

  const dayLabel = formatJournalDay(date, today)
  const title = isToday ? '¿Qué tal hoy?' : date === addDays(today, -1) ? '¿Qué tal ayer?' : '¿Qué tal el día?'

  return (
    <Card className={cx('p-4', className)}>
      <section aria-label="Check-in del día" className="flex flex-col gap-3">
        <header className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="text-[17px] font-semibold">{title}</h2>
            <p className="text-[13px] text-muted first-letter:uppercase">{dayLabel}</p>
          </div>
          <IconButton aria-label="Día anterior" onClick={() => go(-1)} disabled={atOldest} className="-my-1.5 h-11 w-11">
            <ChevronLeft size={18} strokeWidth={2.25} aria-hidden />
          </IconButton>
          <IconButton aria-label="Día siguiente" onClick={() => go(1)} disabled={isToday} className="-my-1.5 h-11 w-11">
            <ChevronRight size={18} strokeWidth={2.25} aria-hidden />
          </IconButton>
        </header>

        <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="Ánimo">
          {MOODS.map((m) => {
            const on = entry?.mood === m.value
            return (
              <button
                key={m.value}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={m.label}
                onClick={() => selectMood(m.value)}
                className={cx(
                  'flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-xl text-[12px] font-medium transition active:scale-95',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-text)]',
                  !on && 'bg-surface-2 text-muted',
                )}
                style={on ? { background: soft(m.color, 0.18), color: m.color } : undefined}
              >
                <m.Icon size={24} strokeWidth={on ? 2.25 : 1.75} aria-hidden />
                <span className={on ? 'text-text' : undefined}>{m.label}</span>
              </button>
            )
          })}
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="sr-only">Nota del día</span>
          <textarea
            value={draft}
            onChange={(e) => onNoteChange(e.target.value)}
            onBlur={() => {
              flush(date, draft)
              pending.current = null
            }}
            maxLength={4000}
            rows={2}
            readOnly={loadingNote}
            aria-busy={loadingNote || undefined}
            placeholder={loadingNote ? 'Cargando…' : 'Añade una nota (opcional)'}
            className={cx(
              'min-h-12 w-full resize-none rounded-xl bg-surface-2 px-3.5 py-3 text-text placeholder:text-subtle',
              'outline-none transition focus:bg-surface focus:shadow-[0_0_0_2px_var(--color-text)] read-only:opacity-60',
            )}
          />
        </label>
        <p className="min-h-4 px-1 text-xs text-subtle" aria-live="polite">
          {upsert.isError ? (
            <span className="text-danger">No se pudo guardar. Inténtalo de nuevo.</span>
          ) : saved ? (
            'Nota guardada'
          ) : null}
        </p>
      </section>
    </Card>
  )
}
