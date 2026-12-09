// Piezas del calendario: reloj vivo, panel "próximo", entrada rápida, línea de tiempo del día.
import { useEffect, useMemo, useRef, useState } from 'react'
import { CornerDownLeft, Repeat } from 'lucide-react'
import { cx } from '../../components/ui'
import type { ISODate } from '../../types/db'
import { gcalErrorText, useSaveEvent } from './api'
import { useSaveTask } from './tasks'
import { nextUpWhen } from './format'
import { coversWholeDay, eventColor, eventDayCount, formToInput, layoutDay, localTime, parseQuick, timeLabel, type CalEvent } from './logic'
import { useNow } from './useNow'

const pad = (n: number) => String(n).padStart(2, '0')

function countdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return (d ? `${d}D ` : '') + `${pad(h)}:${pad(m)}:${pad(sec)}`
}

/** Panel HUD con el evento en curso o el siguiente y una cuenta atrás que avanza cada segundo. */
export function NextUp({ events, onOpen }: { events: CalEvent[]; onOpen: (e: CalEvent) => void }) {
  const now = useNow()
  const t = now.getTime()
  const timed = events.filter((e) => !e.allDay)
  const current = timed.find((e) => Date.parse(e.start) <= t && Date.parse(e.end) > t)
  const next = timed.filter((e) => Date.parse(e.start) > t).sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0]
  const ev = current ?? next
  if (!ev) {
    return (
      <div className="panel cut-sm flex items-center gap-3 px-4 py-3">
        <span className="hud text-[11px] text-subtle">// SIN EVENTOS PRÓXIMOS</span>
      </div>
    )
  }
  const live = Boolean(current)
  const start = Date.parse(ev.start)
  const end = Date.parse(ev.end)
  const progress = live ? Math.min(1, (t - start) / Math.max(1, end - start)) : 0
  const color = eventColor(ev)
  const s = new Date(ev.start)
  const when = nextUpWhen(s, now)
  return (
    <button
      type="button"
      onClick={() => onOpen(ev)}
      className="press panel cut relative flex w-full flex-col gap-2 overflow-hidden px-4 py-3 text-left"
    >
      <span className="flex items-center justify-between gap-3">
        <span className="hud flex items-center gap-2 text-[11px]" style={{ color }}>
          <span className={cx('inline-block h-2 w-2', live && 'animate-pulse')} style={{ background: color, boxShadow: `0 0 8px ${color}` }} />
          {live ? 'EN CURSO' : 'PRÓXIMO'} · {when} {localTime(s)}
        </span>
        <span className="hud text-[10px] text-subtle">{live ? 'TERMINA EN' : 'EMPIEZA EN'}</span>
      </span>
      <span className="flex items-end justify-between gap-3">
        <span className="min-w-0 truncate text-[18px] font-semibold text-text">{ev.title}</span>
        <span className="font-mono text-[20px] font-bold tabular glow-text" style={{ color }}>
          {countdown(live ? end - t : start - t)}
        </span>
      </span>
      {live && (
        <span className="h-[3px] w-full bg-surface-2" aria-hidden>
          <span className="block h-full transition-[width] duration-1000" style={{ width: `${progress * 100}%`, background: color }} />
        </span>
      )}
    </button>
  )
}

/**
 * Entrada tipo terminal: "mañana 18:00 dentista" + Enter. Con `kind="event"` crea el evento en Google;
 * con `kind="task"` crea una tarea de LifeDeck (con hora solo si la escribes).
 */
export function QuickAdd({ base, today, kind = 'event' }: { base: ISODate; today: ISODate; kind?: 'event' | 'task' }) {
  const [text, setText] = useState('')
  const [msg, setMsgState] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const save = useSaveEvent()
  const saveTask = useSaveTask()
  const pending = save.isPending || saveTask.isPending
  const parsed = useMemo(() => (text.trim() ? parseQuick(text, base, today) : null), [text, base, today])

  // Cada mensaje nuevo cancela el borrado pendiente del anterior (que podría tapar un error reciente).
  function setMsg(m: string | null, clearAfter?: number) {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    setMsgState(m)
    if (m && clearAfter) timer.current = setTimeout(() => setMsgState(null), clearAfter)
  }
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  function submit() {
    if (!parsed || pending) return
    if (kind === 'task') {
      saveTask.mutate(
        { title: parsed.title, notes: null, date: parsed.date, time: parsed.allDay ? null : parsed.startTime },
        {
          onSuccess: () => {
            setText('')
            setMsg(`✓ ${parsed.title} añadida`, 2500)
          },
          onError: () => setMsg('No se pudo guardar la tarea. Inténtalo de nuevo.'),
        },
      )
      return
    }
    const input = formToInput(parsed)
    if (typeof input === 'string') return setMsg(input)
    save.mutate(
      { input },
      {
        onSuccess: () => {
          setText('')
          setMsg(`✓ ${parsed.title} creado`, 2500)
        },
        onError: (e) => setMsg(gcalErrorText(e)),
      },
    )
  }

  const preview = parsed
    ? `${parsed.date === today ? 'HOY' : new Date(parsed.date + 'T12:00').toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }).toUpperCase()} · ${parsed.allDay ? (kind === 'task' ? 'SIN HORA' : 'TODO EL DÍA') : kind === 'task' ? parsed.startTime : `${parsed.startTime}–${parsed.endTime}`} · ${parsed.title}`
    : null

  return (
    <div className="flex flex-col gap-1.5">
      <label className="panel cut-sm flex items-center gap-2 px-3 focus-within:shadow-[inset_0_0_0_1px_var(--color-accent)]">
        <span className="font-mono text-[15px] font-bold text-accent" aria-hidden>
          &gt;
        </span>
        <input
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            if (msg) setMsg(null)
          }}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
          placeholder={kind === 'task' ? 'mañana llamar al banco' : 'mañana 18:00 dentista'}
          aria-label={kind === 'task' ? 'Añadir tarea rápida' : 'Añadir evento rápido'}
          enterKeyHint="send"
          autoComplete="off"
          className="min-h-12 min-w-0 flex-1 bg-transparent font-mono text-[15px] text-text outline-none placeholder:text-subtle"
        />
        <button
          type="button"
          onClick={submit}
          disabled={!parsed || pending}
          aria-label={kind === 'task' ? 'Crear tarea' : 'Crear evento'}
          className="press -mr-1 flex h-11 w-11 items-center justify-center text-accent disabled:text-subtle"
        >
          <CornerDownLeft size={18} />
        </button>
      </label>
      {(preview || msg) && (
        <p
          aria-live="polite"
          className={cx('hud px-1 text-[10px]', msg?.startsWith('✓') ? 'text-success' : msg ? 'text-danger' : 'text-muted')}
        >
          {save.isPending ? 'ENVIANDO A GOOGLE…' : saveTask.isPending ? 'GUARDANDO…' : (msg ?? preview)}
        </p>
      )}
    </div>
  )
}

const HOUR_H = 52

/**
 * Línea de tiempo de un día: horas 0-24, bloques por evento (columnas si se solapan) y la
 * línea de "ahora" que avanza en vivo. Se desplaza sola a la hora actual o al primer evento.
 */
export function DayTimeline({ day, events, today, work = [], off = null, onOpen, onNewAt }: {
  day: ISODate
  events: CalEvent[]
  today: ISODate
  /** Bloques de trabajo del día en minutos (fondo rayado). */
  work?: readonly { s: number; e: number }[]
  /** Festivo o día libre que cae en día de trabajo. */
  off?: string | null
  onOpen: (e: CalEvent) => void
  onNewAt: (time: string) => void
}) {
  const now = useNow(30_000)
  const ref = useRef<HTMLDivElement>(null)
  const allDay = useMemo(() => events.filter((e) => coversWholeDay(e, day)), [events, day])
  const timed = useMemo(() => events.filter((e) => !allDay.includes(e)), [events, allDay])

  // Minutos de reloj del día y columnas por grupo de solapes (ver layoutDay).
  const blocks = useMemo(() => layoutDay(timed, day), [timed, day])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const first = blocks[0]?.s
    const target = day === today ? now.getHours() * 60 - 90 : first != null ? first - 30 : 7 * 60
    el.scrollTo({ top: Math.max(0, (target / 60) * HOUR_H), behavior: 'smooth' })
    // Solo al cambiar de día.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day])

  const nowMin = now.getHours() * 60 + now.getMinutes()

  return (
    <div className="flex flex-col gap-2">
      {off && <p className="hud px-1 text-[10px] text-accent-2">{off.toUpperCase()} · SIN TRABAJO</p>}
      {allDay.length > 0 && (
        <div className="flex flex-col gap-1">
          {allDay.map((e) => (
            <button
              key={e.id}
              type="button"
              onClick={() => onOpen(e)}
              className="press cut-sm flex items-center gap-2 px-3 py-1.5 text-left text-[13px] text-text"
              style={{ background: `color-mix(in srgb, ${eventColor(e)} 22%, transparent)`, boxShadow: `inset 3px 0 0 ${eventColor(e)}` }}
            >
              <span className="hud shrink-0 text-[10px] text-muted">{eventDayCount(e) > 1 ? timeLabel(e, day) : 'DÍA'}</span>
              <span className="truncate">{e.title}</span>
            </button>
          ))}
        </div>
      )}
      <div ref={ref} className="panel cut relative h-[420px] overflow-y-auto overscroll-contain lg:h-[clamp(420px,calc(100dvh-260px),720px)]">
        <div className="relative" style={{ height: 24 * HOUR_H }}>
          {Array.from({ length: 24 }, (_, h) => (
            <button
              key={h}
              type="button"
              aria-label={`Nuevo evento a las ${pad(h)}:00`}
              onClick={() => onNewAt(`${pad(h)}:00`)}
              className="absolute inset-x-0 flex items-start border-t border-dashed border-border/70 text-left active:bg-surface-2"
              style={{ top: h * HOUR_H, height: HOUR_H }}
            >
              <span className="hud w-11 shrink-0 -translate-y-2 bg-surface pl-2 text-[9px] text-subtle">{pad(h)}:00</span>
            </button>
          ))}
          {work.map((b) => (
            <div
              key={b.s}
              aria-hidden
              className="pointer-events-none absolute right-0 left-[52px] border-l-2 border-accent/40"
              style={{
                top: (b.s / 60) * HOUR_H,
                height: ((b.e - b.s) / 60) * HOUR_H,
                background: 'color-mix(in srgb, var(--color-accent) 8%, transparent)',
              }}
            >
              <span className="hud absolute top-1 right-2 text-[9px] text-subtle">TRABAJO</span>
            </div>
          ))}
          {blocks.map(({ e, s, en, col, cols }) => {
            const color = eventColor(e)
            const w = `calc((100% - 52px) / ${cols})`
            return (
              <button
                key={e.id}
                type="button"
                onClick={() => onOpen(e)}
                className="press cut-sm absolute flex flex-col overflow-hidden px-2 py-1 text-left animate-fade-in"
                style={{
                  top: (s / 60) * HOUR_H + 1,
                  height: ((en - s) / 60) * HOUR_H - 2,
                  left: `calc(48px + ${col} * ${w})`,
                  width: `calc(${w} - 4px)`,
                  background: `color-mix(in srgb, ${color} 20%, var(--color-surface))`,
                  boxShadow: `inset 3px 0 0 ${color}, 0 0 10px color-mix(in srgb, ${color} 25%, transparent)`,
                }}
              >
                <span className="hud truncate text-[9px]" style={{ color }}>
                  {timeLabel(e, day)} {e.recurring && <Repeat size={9} className="inline" aria-label="Se repite" />}
                </span>
                <span className="truncate text-[13px] font-semibold text-text">{e.title}</span>
              </button>
            )
          })}
          {day === today && (
            <div className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: (nowMin / 60) * HOUR_H }} aria-hidden>
              <span className="hud ml-1 bg-accent px-1 text-[9px] text-on-accent">{localTime(now)}</span>
              <span className="h-[2px] flex-1 bg-accent glow-box" />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
