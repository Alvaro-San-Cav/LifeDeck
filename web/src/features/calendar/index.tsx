// Pestaña Agenda: tu Google Calendar dentro de LifeDeck (ver y editar). Los datos viven en Google.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Cake, CalendarDays, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { EmptyState, IconButton, Page, Segmented, cx } from '../../components/ui'
import { useContacts } from '../contacts/api'
import { WEEKDAY_SHORT, addDays } from '../../lib/dates'
import { useProgressHabits, useProgressLogs } from '../progress/api'
import { buildLogIndex, dailyTotals } from '../progress/compute'
import type { ISODate } from '../../types/db'
import { gcalErrorText, useGcalEvents, useGcalStatus } from './api'
import { agendaSummary, buildAgenda, contactDates, dayEntries, tasksByDay } from './agenda'
import { AgendaList, EntryRow, TaskSheet } from './AgendaView'
import { EventSheet } from './EventSheet'
import { MONTHS, dayLabel } from './format'
import { eventColor, eventsByDay, gridRange, monthGrid, type CalEvent } from './logic'
import { DayTimeline, NextUp, QuickAdd } from './parts'
import { fmtBlocks } from './work'
import { useWorkDay } from './workApi'
import { WorkScheduleCard } from './WorkScheduleCard'
import { StressorsCard } from './StressorsCard'
import { useTasks, type Task } from './tasks'
import { useToday } from './useToday'

const CALLBACK_MSG: Record<string, string> = {
  ok: 'Google Calendar conectado.',
  denied: 'Has cancelado el permiso en Google.',
  invalid: 'El enlace de Google caducó o se abrió en otro navegador. Prueba otra vez desde aquí.',
  error: 'Google no completó la conexión. Prueba otra vez.',
  not_configured: 'Google Calendar no está configurado en el servidor.',
}

function ConnectPanel() {
  return (
    <EmptyState
      icon={<CalendarDays size={24} />}
      title="Añade Google Calendar"
      hint="Tus tareas y cumpleaños ya funcionan aquí. Conecta Google en Ajustes para ver y editar también tus eventos."
      action={
        <Link to="/settings" className="press panel cut-sm hud inline-flex min-h-11 items-center justify-center px-4 text-[11px] text-accent">
          Ir a Ajustes
        </Link>
      }
    />
  )
}

type View = 'agenda' | 'month' | 'day'

const VIEW_OPTIONS: readonly { value: View; label: string }[] = [
  { value: 'agenda', label: 'Agenda' },
  { value: 'month', label: 'Mes' },
  { value: 'day', label: 'Día' },
]
const VIEW_OPTIONS_LOCAL = VIEW_OPTIONS.filter((o) => o.value !== 'day')

type AddKind = 'task' | 'event'
const ADD_OPTIONS: readonly { value: AddKind; label: string }[] = [
  { value: 'task', label: 'Tarea' },
  { value: 'event', label: 'Evento' },
]

/** % de hábitos hechos por día (de Progreso), solo hasta hoy. */
function useHabitDays(from: ISODate, to: ISODate, today: ISODate): Map<ISODate, { done: number; scheduled: number; pending: boolean }> {
  const last = to < today ? to : today
  const habits = useProgressHabits()
  const logs = useProgressLogs(from, last)
  return useMemo(() => {
    const m = new Map<ISODate, { done: number; scheduled: number; pending: boolean }>()
    if (!habits.data || !logs.data || from > last) return m
    const idx = buildLogIndex(logs.data)
    for (const d of dailyTotals(habits.data, idx, from, last)) m.set(d.date, { done: d.done, scheduled: d.scheduled, pending: d.pending })
    return m
  }, [habits.data, logs.data, from, last])
}

/** Días que mira el panel "próximo", siempre desde hoy (independiente del mes en pantalla). */
const NEXT_UP_DAYS = 14

function monthOf(d: ISODate): { y: number; m: number } {
  const [y, m] = d.split('-').map(Number)
  return { y, m: m - 1 }
}

/** Aviso de vuelta del consentimiento de Google (?gcal=ok|denied|...), leído una vez al montar. */
function readCallbackNotice(): string | null {
  const r = new URLSearchParams(location.search).get('gcal')
  return r ? (CALLBACK_MSG[r] ?? null) : null
}

export function CalendarPage() {
  const today = useToday()
  const [cursor, setCursor] = useState(() => monthOf(today))
  const [selected, setSelected] = useState<ISODate>(today)
  const [prevToday, setPrevToday] = useState(today)
  const [view, setView] = useState<View>('month')
  const [addKind, setAddKind] = useState<AddKind>('task')
  const [sheet, setSheet] = useState<{ open: boolean; event: CalEvent | null; time?: string }>({ open: false, event: null })
  const [taskSheet, setTaskSheet] = useState<{ open: boolean; task: Task | null; date: ISODate | null }>({ open: false, task: null, date: null })
  const [notice] = useState<string | null>(readCallbackNotice)
  const [slide, setSlide] = useState<'l' | 'r' | null>(null)
  const touch = useRef<{ x: number; y: number } | null>(null)

  // Limpia ?gcal=… de la URL para que el aviso no vuelva al recargar.
  useEffect(() => {
    if (new URLSearchParams(location.search).has('gcal')) history.replaceState(null, '', location.pathname)
  }, [])

  // Pasada la medianoche con la app abierta: si estabas en "hoy", sigue en el nuevo hoy.
  if (prevToday !== today) {
    setPrevToday(today)
    if (selected === prevToday) {
      setSelected(today)
      const old = monthOf(prevToday)
      if (cursor.y === old.y && cursor.m === old.m) setCursor(monthOf(today))
    }
  }

  const status = useGcalStatus()
  const connected = Boolean(status.data?.connected)
  // Sin `data`, cada reintento devuelve la consulta a «pending» (isError pasa a false, isLoading a true);
  // `errorUpdateCount` no se reinicia, así que distingue la primera carga de un reintento tras fallar.
  const statusFailed = status.isError || (status.isPending && status.errorUpdateCount > 0)
  // Solo se invita a conectar cuando se sabe que no lo está: con el estado desconocido (fallo, sin red) sería falso.
  const showConnect = !connected && Boolean(status.data)
  // La vista día es la línea de tiempo de eventos: sin Google solo hay Agenda y Mes.
  const mode: View = connected || view !== 'day' ? view : 'agenda'
  const kind: AddKind = connected ? addKind : 'task'
  const tasksQ = useTasks()
  const contactsQ = useContacts()
  const tasks = useMemo(() => tasksQ.data ?? [], [tasksQ.data])
  const contacts = useMemo(() => contactsQ.data ?? [], [contactsQ.data])
  const summary = useMemo(() => agendaSummary(tasks, today), [tasks, today])
  const grid = useMemo(() => monthGrid(cursor.y, cursor.m), [cursor])
  const range = useMemo(() => gridRange(grid), [grid])
  const events = useGcalEvents(range.from, range.to, connected)
  // "Próximo" con su propia consulta: de hoy a +14 días, estable durante el día.
  const upcomingRange = useMemo(() => gridRange([today, addDays(today, NEXT_UP_DAYS)]), [today])
  const upcoming = useGcalEvents(upcomingRange.from, upcomingRange.to, connected)
  const byDay = useMemo(
    () => eventsByDay(events.data ?? [], { from: grid[0], to: grid[grid.length - 1] }),
    [events.data, grid],
  )
  const habitDays = useHabitDays(grid[0], grid[grid.length - 1], today)
  const dayEvents = useMemo(() => byDay.get(selected) ?? [], [byDay, selected])
  const work = useWorkDay(selected)
  const gridDates = useMemo(() => contactDates(contacts, grid[0], grid[grid.length - 1]), [contacts, grid])
  const gridTasks = useMemo(() => tasksByDay(tasks), [tasks])
  const selectedEntries = useMemo(
    () => dayEntries(selected, tasks, connected ? dayEvents : [], gridDates),
    [selected, tasks, connected, dayEvents, gridDates],
  )
  const agenda = useMemo(
    () => buildAgenda({ tasks, events: connected ? (upcoming.data ?? []) : [], contacts, today, days: NEXT_UP_DAYS + 1 }),
    [tasks, connected, upcoming.data, contacts, today],
  )
  const monthPrefix = `${cursor.y}-${String(cursor.m + 1).padStart(2, '0')}`
  const perfect = [...habitDays].filter(([d, r]) => d.startsWith(monthPrefix) && r.scheduled > 0 && !r.pending && r.done === r.scheduled).length

  function move(delta: number) {
    setSlide(delta > 0 ? 'l' : 'r')
    setCursor((c) => {
      const d = new Date(c.y, c.m + delta, 1)
      return { y: d.getFullYear(), m: d.getMonth() }
    })
  }

  function selectDay(d: ISODate) {
    setSelected(d)
    if (!d.startsWith(monthPrefix)) {
      const [y, m] = d.split('-').map(Number)
      setSlide(d < monthPrefix ? 'r' : 'l')
      setCursor({ y, m: m - 1 })
    }
  }

  function shiftDay(n: number) {
    selectDay(addDays(selected, n))
  }

  function goToday() {
    setCursor(monthOf(today))
    setSelected(today)
  }

  // Deslizar a izquierda/derecha: mes (vista mes) o día (vista día).
  const swipe = {
    onTouchStart: (e: React.TouchEvent) => {
      touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const s = touch.current
      touch.current = null
      if (!s) return
      const dx = e.changedTouches[0].clientX - s.x
      const dy = e.changedTouches[0].clientY - s.y
      if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return
      if (mode === 'month') move(dx < 0 ? 1 : -1)
      else shiftDay(dx < 0 ? 1 : -1)
    },
  }

  // Lo nuevo va al día elegido en Mes/Día; en la Agenda, a hoy (como la entrada rápida).
  const baseDay = mode === 'agenda' ? today : selected
  const open = (event: CalEvent | null, time?: string) => setSheet({ open: true, event, time })
  const openTask = (task: Task | null, date: ISODate | null = baseDay) => setTaskSheet({ open: true, task, date })
  const subtitle = [
    summary.overdue ? `${summary.overdue} ${summary.overdue === 1 ? 'VENCIDA' : 'VENCIDAS'}` : null,
    `${summary.today} ${summary.today === 1 ? 'PENDIENTE' : 'PENDIENTES'} HOY`,
    connected ? 'GCAL ✓' : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <Page
      title="Agenda"
      subtitle={subtitle}
      action={
        <IconButton
          aria-label={kind === 'event' ? 'Nuevo evento' : 'Nueva tarea'}
          variant="primary"
          className="h-11 w-11"
          onClick={() => (kind === 'event' ? open(null) : openTask(null))}
        >
          <Plus size={20} strokeWidth={2.5} />
        </IconButton>
      }
    >
      {notice && (
        <p role="status" className="panel cut-sm mb-4 px-4 py-3 text-[14px] text-text animate-glitch-in">
          {notice}
        </p>
      )}

      {/* Si falla el estado de Google, la agenda propia (tareas, mes, horario) sigue ahí: se avisa y se
          trabaja con el último estado conocido, o solo con lo propio si nunca llegó (sin invitar a conectar). */}
      {statusFailed && (
        <div className="mb-4 flex items-center justify-between gap-3" role="alert">
          <p className="text-[13px] text-danger">No se pudo comprobar Google Calendar.</p>
          <button
            type="button"
            className="min-h-11 shrink-0 px-3 text-[13px] font-semibold text-accent underline disabled:opacity-50"
            disabled={status.isFetching}
            onClick={() => void status.refetch()}
          >
            {status.isFetching ? 'Reintentando…' : 'Reintentar'}
          </button>
        </div>
      )}

      {/* isLoading (no isPending): sin red o sin Supabase la consulta no arranca y no debe quedarse en «Cargando…».
          Y solo en la primera carga: un reintento tras fallar no desmonta la agenda (ni lo escrito en la entrada rápida). */}
      {status.isLoading && !statusFailed ? (
        <p className="hud py-10 text-center text-[12px] text-muted">Cargando…</p>
      ) : (
        // Escritorio: rejilla de 2 columnas con sitio fijo para cada bloque. Izquierda: "próximo",
        // vista y calendario; derecha: entrada rápida (va al día elegido) y el detalle de ese día.
        // Los envoltorios son `contents` en móvil, así que allí todo sigue siendo la misma columna.
        // La fila 2 es 1fr: si la columna izquierda ocupa las filas 1-2 (sin Google), lo que sobre
        // cae ahí y no abre hueco bajo la entrada rápida.
        <div className="flex flex-col gap-4 pb-10 lg:grid lg:grid-cols-[minmax(0,1.45fr)_minmax(300px,1fr)] lg:grid-rows-[auto_1fr_auto] lg:items-start lg:gap-x-8">
          {connected && (
            <div className="lg:col-start-1 lg:row-start-1">
              <NextUp events={upcoming.data ?? []} onOpen={(e) => open(e)} />
            </div>
          )}
          <div className="flex flex-col gap-2 lg:col-start-2 lg:row-start-1">
            {connected && <Segmented label="Añadir" value={addKind} options={ADD_OPTIONS} onChange={setAddKind} />}
            <QuickAdd base={baseDay} today={today} kind={kind} />
          </div>
          <div className={cx('contents lg:col-start-1 lg:flex lg:flex-col lg:gap-4', connected ? 'lg:row-start-2' : 'lg:row-span-2 lg:row-start-1')}>
            <Segmented label="Vista" value={mode} options={connected ? VIEW_OPTIONS : VIEW_OPTIONS_LOCAL} onChange={setView} />

            {mode === 'agenda' ? (
              tasksQ.isError ? (
                <p className="px-1 text-[14px] text-danger">No se pudieron cargar tus tareas.</p>
              ) : (
                <AgendaList agenda={agenda} today={today} onTask={(t) => openTask(t)} onEvent={(e) => open(e)} onNew={(d) => openTask(null, d)} />
              )
            ) : mode === 'month' ? (
              <section className="panel cut p-3 lg:p-4" {...swipe}>
                <div className="mb-3 flex items-center justify-between">
                  <IconButton aria-label="Mes anterior" variant="plain" className="h-11 w-11" onClick={() => move(-1)}>
                    <ChevronLeft size={20} />
                  </IconButton>
                  <button type="button" onClick={goToday} className="press flex min-h-11 min-w-0 flex-col items-center justify-center px-2">
                    <span className="hud text-[13px] text-text">
                      {MONTHS[cursor.m]} <span className="text-accent">{cursor.y}</span>
                    </span>
                    <span className="hud text-[9px] text-subtle">
                      {perfect > 0 ? `${perfect} ${perfect === 1 ? 'día perfecto' : 'días perfectos'}` : 'toca para volver a hoy'}
                    </span>
                  </button>
                  <IconButton aria-label="Mes siguiente" variant="plain" className="h-11 w-11" onClick={() => move(1)}>
                    <ChevronRight size={20} />
                  </IconButton>
                </div>
                <div
                  key={monthPrefix}
                  className={cx('grid grid-cols-7 gap-1', slide === 'l' && 'animate-slide-l', slide === 'r' && 'animate-slide-r')}
                  role="group"
                  aria-label={`${MONTHS[cursor.m]} ${cursor.y}`}
                >
                  {WEEKDAY_SHORT.map((w) => (
                    <span key={w} className="hud pb-1 text-center text-[10px] text-subtle" aria-hidden>
                      {w}
                    </span>
                  ))}
                  {grid.map((d) => {
                    const inMonth = d.startsWith(monthPrefix)
                    const isSel = d === selected
                    const isToday = d === today
                    const evs = byDay.get(d) ?? []
                    const openTasks = (gridTasks.get(d) ?? []).filter((t) => !t.done_at).length
                    const hasDate = gridDates.has(d)
                    const h = habitDays.get(d)
                    // Hoy, con hábitos aún por hacer, no hay porcentaje: con 1 hecho de 5 saldría «100 %».
                    const ratio = h && h.scheduled && !h.pending ? h.done / h.scheduled : null
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={isSel}
                        aria-current={isToday ? 'date' : undefined}
                        aria-label={`${dayLabel(d, today)}${evs.length ? `, ${evs.length} ${evs.length === 1 ? 'evento' : 'eventos'}` : ''}${openTasks ? `, ${openTasks} ${openTasks === 1 ? 'tarea' : 'tareas'}` : ''}${hasDate ? ', cumpleaños o fecha' : ''}${ratio != null ? `, hábitos ${Math.round(ratio * 100)}%` : ''}`}
                        onClick={() => selectDay(d)}
                        onDoubleClick={() => {
                          selectDay(d)
                          setView('day')
                        }}
                        className={cx(
                          'press relative flex h-12 flex-col items-center justify-center gap-1 font-mono text-[13px] tabular',
                          // Escritorio: celdas altas tipo agenda de pared, con los títulos de los eventos.
                          'lg:h-[92px] lg:items-stretch lg:justify-start lg:px-1.5 lg:pt-1.5 lg:pb-2.5 lg:text-left',
                          isSel ? 'bg-accent text-on-accent glow-box cut-sm' : inMonth ? 'text-text lg:hover:bg-surface-2' : 'text-subtle/60 lg:hover:bg-surface-2',
                          isToday && !isSel && 'shadow-[inset_0_0_0_1px_var(--color-accent)] text-accent',
                        )}
                      >
                        <span className="lg:px-0.5">{Number(d.slice(8))}</span>
                        {/* Con ratón y sitio: hasta 2 eventos con título y el resto como contador. */}
                        <span className="hidden min-w-0 flex-col gap-0.5 lg:flex" aria-hidden>
                          {evs.slice(0, 2).map((e) => (
                            <span
                              key={e.id}
                              className="truncate px-1 font-sans text-[11px] leading-4"
                              style={{
                                background: isSel ? 'color-mix(in srgb, var(--color-on-accent) 14%, transparent)' : `color-mix(in srgb, ${eventColor(e)} 18%, transparent)`,
                                boxShadow: `inset 2px 0 0 ${isSel ? 'var(--color-on-accent)' : eventColor(e)}`,
                              }}
                            >
                              {e.title}
                            </span>
                          ))}
                          {(evs.length > 2 || openTasks > 0 || hasDate) && (
                            <span className="flex items-center gap-2 px-1 text-[10px] leading-3">
                              {evs.length > 2 && <span>+{evs.length - 2}</span>}
                              {openTasks > 0 && (
                                <span className="flex items-center gap-1" style={{ color: isSel ? undefined : 'var(--color-accent)' }}>
                                  <span className="h-1.5 w-1.5 shadow-[inset_0_0_0_1px_currentColor]" />
                                  {openTasks}
                                </span>
                              )}
                              {hasDate && <Cake size={10} style={{ color: isSel ? undefined : 'var(--color-warning)' }} />}
                            </span>
                          )}
                        </span>
                        <span className="flex h-1 gap-0.5 lg:hidden" aria-hidden>
                          {hasDate && <span className="h-1 w-1" style={{ background: isSel ? 'var(--color-on-accent)' : 'var(--color-warning)' }} />}
                          {openTasks > 0 && (
                            <span className="h-1 w-1 shadow-[inset_0_0_0_1px_currentColor]" style={{ color: isSel ? 'var(--color-on-accent)' : 'var(--color-accent)' }} />
                          )}
                          {evs.slice(0, hasDate || openTasks ? 2 : 3).map((e) => (
                            <span key={e.id} className="h-1 w-1" style={{ background: isSel ? 'var(--color-on-accent)' : eventColor(e) }} />
                          ))}
                        </span>
                        {ratio != null && (
                          <span
                            aria-hidden
                            className="absolute inset-x-1 bottom-0.5 h-[2px]"
                            style={{
                              background: `linear-gradient(90deg, var(--color-success) ${ratio * 100}%, color-mix(in srgb, var(--color-subtle) 35%, transparent) ${ratio * 100}%)`,
                              opacity: isSel ? 0.9 : 0.75,
                            }}
                          />
                        )}
                      </button>
                    )
                  })}
                </div>
              </section>
            ) : (
              <section className="flex flex-col gap-2" {...swipe}>
                <div className="flex items-center justify-between">
                  <IconButton aria-label="Día anterior" variant="plain" className="h-11 w-11" onClick={() => shiftDay(-1)}>
                    <ChevronLeft size={20} />
                  </IconButton>
                  <button
                    type="button"
                    onClick={goToday}
                    aria-label={selected === today ? dayLabel(selected, today) : `${dayLabel(selected, today)}. Volver a hoy`}
                    className="press hud min-h-11 min-w-0 truncate px-2 text-[12px] text-text first-letter:uppercase"
                  >
                    {dayLabel(selected, today)}
                  </button>
                  <IconButton aria-label="Día siguiente" variant="plain" className="h-11 w-11" onClick={() => shiftDay(1)}>
                    <ChevronRight size={20} />
                  </IconButton>
                </div>
                <DayTimeline
                  key={selected}
                  day={selected}
                  today={today}
                  events={dayEvents}
                  work={work.blocks}
                  off={work.off}
                  onOpen={(e) => open(e)}
                  onNewAt={(t) => open(null, t)}
                />
              </section>
            )}
          </div>

          {/* Columna derecha en escritorio: el día elegido junto al mes y, debajo, lo que te sube el pulso. */}
          <div className="contents lg:col-start-2 lg:row-start-2 lg:flex lg:flex-col lg:gap-4">
            {mode === 'month' && (
              <section>
                <h2 className="hud mb-2 flex min-w-0 items-center px-1 text-[11px] text-muted">
                  <span className="shrink-0 text-accent" aria-hidden>
                    //
                  </span>
                  &nbsp;<span className="min-w-0 truncate">{dayLabel(selected, today)}</span>
                  {work.off ? (
                    <span className="ml-2 shrink-0 text-accent-2">{work.off.toUpperCase()}</span>
                  ) : (
                    work.blocks.length > 0 && <span className="ml-2 min-w-0 truncate text-subtle">TRABAJO {fmtBlocks(work.blocks)}</span>
                  )}
                  {connected && events.isFetching && (
                    <span className="ml-2 shrink-0 text-subtle" aria-label="Sincronizando">
                      sync…
                    </span>
                  )}
                  {connected && (
                    <button type="button" onClick={() => setView('day')} className="press -my-3 ml-auto shrink-0 py-3 pl-3 text-accent">
                      VER DÍA ›
                    </button>
                  )}
                </h2>
                {connected && events.isError && <p className="mb-2 px-1 text-[14px] text-danger">{gcalErrorText(events.error)}</p>}
                {selectedEntries.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => (kind === 'event' ? open(null) : openTask(null))}
                    className="press panel cut-sm flex w-full items-center gap-3 px-4 py-4 text-left text-[14px] text-muted"
                  >
                    <Plus size={16} aria-hidden /> Nada este día. Toca para añadir {kind === 'event' ? 'un evento' : 'una tarea'}.
                  </button>
                ) : (
                  <ul key={selected} className="stagger flex flex-col gap-2">
                    {selectedEntries.map((e) => (
                      <li key={e.key}>
                        <EntryRow entry={e} day={selected} today={today} onTask={(t) => openTask(t)} onEvent={(ev) => open(ev)} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            <StressorsCard />
          </div>

          {/* Configuración (horario, conectar Google) siempre al final, a lo ancho en escritorio. */}
          {/* Con Google ya conectado solo queda el horario: ocupa todo el ancho (sus días van en rejilla). */}
          <div className={cx('contents lg:col-span-2 lg:row-start-3 lg:mt-4 lg:grid lg:items-start lg:gap-8', showConnect && 'lg:grid-cols-2')}>
            <WorkScheduleCard />

            {/* Conectar Google va al final: los hábitos del mes se ven igual sin conexión. */}
            {showConnect && <ConnectPanel />}
          </div>
        </div>
      )}

      <TaskSheet
        open={taskSheet.open}
        task={taskSheet.task}
        date={taskSheet.date}
        today={today}
        onClose={() => setTaskSheet({ open: false, task: null, date: null })}
      />
      <EventSheet
        open={sheet.open}
        event={sheet.event}
        date={baseDay}
        time={sheet.time}
        onClose={() => setSheet({ open: false, event: null })}
      />
    </Page>
  )
}
