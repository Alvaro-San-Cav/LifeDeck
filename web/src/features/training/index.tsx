// Entrenos: actividades de Garmin Connect (Personal API) + fuerza y boxeo apuntados a mano, todo junto.
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Dumbbell, Plus } from 'lucide-react'
import { Button, Column, Columns, EmptyState, IconButton, Page, Segmented, Sheet } from '../../components/ui'
import { addDays } from '../../lib/dates'
import { motionReduced } from '../../lib/theme'
import { useToday } from '../calendar/useToday'
import { BestSlotCard } from './BestSlot'
import { PaceWeather } from './PaceWeatherCard'
import type { Workout } from '../../types/db'
import { useEffectiveProfile, useGarminMetrics, useGarminStatus, useSyncGarmin, useWorkouts } from './api'
import { GarminKeyReminder } from './KeyReminder'
import { exerciseSuggestions, formatKm, groupByWeek, keyReminder, localDay, shouldAutoSync, weekLabel, weekStats, weekStatsUpTo, weekStartOf, weeklySeries, weeklyStreak } from './logic'
import { GarminPanel, TrainingCalendar, WeekHud, WeeksChart, WorkoutCard } from './parts'
import { WorkoutSheet } from './WorkoutSheet'
import { PerformancePanel } from './PerformancePanel'
import { WeightPanel } from './WeightPanel'
import { BodyPanel } from './BodyPanel'
import { DailyHealthPanel } from './DailyHealthPanel'
import { HealthTrends } from './HealthTrends'

export { GarminKeyReminder } from './KeyReminder'

function syncText(r: { imported: number; updated: number; sleep?: number }): string {
  const parts: string[] = []
  if (r.imported) parts.push(`${r.imported} ${r.imported === 1 ? 'actividad nueva' : 'actividades nuevas'}`)
  if (r.updated) parts.push(`${r.updated} ${r.updated === 1 ? 'revisada' : 'revisadas'}`)
  if (r.sleep) parts.push(`${r.sleep} ${r.sleep === 1 ? 'noche de sueño' : 'noches de sueño'}`)
  return parts.length ? parts.join(' · ') + '.' : 'Todo al día.'
}

function weekdayTitle(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  const s = new Date(y, m - 1, d).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short' })
  return s.charAt(0).toUpperCase() + s.slice(1).replace('.', '')
}

type Tab = 'log' | 'perf'
const TABS: { value: Tab; label: string }[] = [
  { value: 'log', label: 'Diario' },
  { value: 'perf', label: 'Rendimiento' },
]
const TAB_KEY = 'lifedeck:training-tab'

function readTab(): Tab {
  try {
    return localStorage.getItem(TAB_KEY) === 'perf' ? 'perf' : 'log'
  } catch {
    return 'log'
  }
}

export function TrainingPage() {
  // Se actualiza al pasar la medianoche con la app abierta (PWA en segundo plano).
  const today = useToday()
  const workouts = useWorkouts()
  const metrics = useGarminMetrics()
  const profile = useEffectiveProfile()
  const status = useGarminStatus()
  const [progress, setProgress] = useState(0)
  const sync = useSyncGarmin(setProgress)
  const [sheet, setSheet] = useState<{ open: boolean; workout: Workout | null; day?: string | null }>({ open: false, workout: null })
  const [dayList, setDayList] = useState<string | null>(null)
  // Desde el aviso de otra página: /training?garmin=renew abre el formulario de clave nueva.
  const [renewing, setRenewing] = useState(() => new URLSearchParams(location.search).get('garmin') === 'renew')
  const autoSynced = useRef(false)
  // Renovar la clave vive en el Diario: si se llega con ?garmin=renew se abre ahí.
  const [tab, setTab] = useState<Tab>(() => (renewing ? 'log' : readTab()))
  useEffect(() => {
    try {
      localStorage.setItem(TAB_KEY, tab)
    } catch {
      /* modo privado */
    }
  }, [tab])
  const panelRef = useRef<HTMLDivElement>(null)
  const hudRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (new URLSearchParams(location.search).has('garmin')) history.replaceState(null, '', location.pathname)
  }, [])

  const st = status.data
  useEffect(() => {
    if (autoSynced.current || !st?.connected || keyReminder(st)?.kind === 'expired') return
    if (!shouldAutoSync(st.last_sync_at) && st.backfill_done) return
    autoSynced.current = true
    // `progress` ya está a 0: la auto-sync es la primera sincronización de la visita.
    sync.mutate()
  }, [st, sync])

  useEffect(() => {
    if (renewing) panelRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }, [renewing])

  const list = useMemo(() => workouts.data ?? [], [workouts.data])
  // 0 = esta semana, -1 = la pasada… (para rellenar días que faltan).
  const [weekOffset, setWeekOffset] = useState(0)
  const weekRef = addDays(today, weekOffset * 7)
  const stats = useMemo(() => weekStats(list, weekRef), [list, weekRef])
  // Una semana a medias se compara con la anterior hasta el mismo día.
  const prevStats = useMemo(() => (weekOffset === 0 ? weekStatsUpTo(list, addDays(today, -7)) : weekStats(list, addDays(weekRef, -7))), [list, today, weekRef, weekOffset])
  const streak = useMemo(() => weeklyStreak(list, today), [list, today])
  const series = useMemo(() => weeklySeries(list, today, 26), [list, today])
  const groups = useMemo(() => groupByWeek(list), [list])
  const shown = groups.find((g) => g.week === stats.week) ?? null
  const oldestWeek = groups.length ? groups[groups.length - 1].week : stats.week
  const prevWeek = () => setWeekOffset((o) => Math.max(-104, o - 1))
  const nextWeek = weekOffset < 0 ? () => setWeekOffset((o) => Math.min(0, o + 1)) : undefined
  const suggestions = useMemo(() => exerciseSuggestions(list), [list])

  const open = (workout: Workout | null, day: string | null = null) => setSheet({ open: true, workout, day })
  const dayItems = (day: string) =>
    list.filter((w) => localDay(w.started_at) === day).sort((a, b) => a.started_at.localeCompare(b.started_at))
  // Día de la semana: sin sesiones → apuntar una; una → abrirla; varias → elegir.
  const onDay = (day: string) => {
    const items = dayItems(day)
    if (items.length === 0) open(null, day)
    else if (items.length === 1) open(items[0])
    else setDayList(day)
  }

  return (
    <Page
      title="Entreno"
      subtitle={st?.connected ? `GARMIN // ${st.display_name ?? 'conectado'}` : 'Fuerza · Boxeo · Carrera'}
      action={
        <IconButton aria-label="Nuevo entreno" variant="primary" className="h-11 w-11" onClick={() => open(null)}>
          <Plus size={20} strokeWidth={2.5} />
        </IconButton>
      }
    >
      <div className="flex flex-col gap-4 pb-10">
        <GarminKeyReminder
          onRenew={() => {
            setTab('log')
            setRenewing(true)
          }}
        />
        {/* En escritorio dos pestañas no necesitan 1100 px: el selector se queda a su tamaño. */}
        <Segmented label="Vista de entreno" value={tab} options={TABS} onChange={setTab} className="lg:w-80" />
        {tab === 'perf' ? (
          <PerformancePanel workouts={list} today={today} daily={metrics.data ?? []} profile={profile}>
            {({ form, load }) => (
              // Escritorio: los paneles fluyen en 2–3 columnas equilibradas (.desk-flow), sin huecos entre paneles
              // de alturas distintas. En móvil, el mismo orden de siempre.
              <div className="desk-flow desk-flow-3 flex flex-col gap-4">
                <HealthTrends today={today} />
                {form}
                {load}
                <PaceWeather workouts={list} today={today} />
                <BodyPanel workouts={list} today={today} profile={profile} />
                <WeightPanel today={today} profile={profile} />
              </div>
            )}
          </PerformancePanel>
        ) : (
        <>
        {/* Escritorio: la salud del día a la izquierda (la curva de pulso gana ancho) y la semana a la derecha.
            Garmin conectado va bajo la salud del día, en la columna izquierda (fila 1fr): así no cae bajo la lista
            de la semana dejando un hueco a la izquierda. En móvil, el orden del código: Garmin al final. */}
        <Columns layout="main-side" className="flex flex-col gap-4 lg:grid-rows-[auto_auto_1fr]">
        {/* empty:hidden: sin datos de Garmin el panel no pinta nada y no debe dejar un hueco de más en móvil. */}
        <Column className="empty:hidden lg:col-start-1 lg:row-start-1">
          <DailyHealthPanel today={today} workouts={list} />
        </Column>
        <Column className="flex flex-col gap-4 lg:col-start-2 lg:row-span-3 lg:row-start-1">
        <div ref={hudRef} className="scroll-mt-4">
        <WeekHud
          stats={stats}
          prev={prevStats}
          streak={streak}
          today={today}
          onDay={onDay}
          label={weekLabel(stats.week, today)}
          onPrev={prevWeek}
          onNext={nextWeek}
          onToday={weekOffset < 0 ? () => setWeekOffset(0) : undefined}
        />
        </div>
        <BestSlotCard today={today} />

        <section className="flex flex-col gap-4">
          {workouts.isPending ? (
            <p role="status" className="hud py-10 text-center text-[12px] text-muted">
              Cargando…
            </p>
          ) : workouts.isError ? (
            <p role="alert" className="py-6 text-center text-[14px] text-danger">
              No se pudieron cargar los entrenos. Revisa la conexión y vuelve a abrir la página.
            </p>
          ) : groups.length === 0 ? (
            <EmptyState
              icon={<Dumbbell size={24} />}
              title="Sin entrenos todavía"
              hint="Apunta tu primera sesión de fuerza o boxeo con el botón +, o conecta Garmin para traer tus actividades."
            />
          ) : (
            (() => {
              const items = shown?.items ?? []
              const km = items.reduce((sum, w) => sum + (w.kind === 'run' ? Number(w.distance_km) || 0 : 0), 0)
              return (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      className="press -mx-1 grid h-11 w-11 shrink-0 place-items-center text-muted disabled:opacity-30"
                      aria-label="Semana anterior"
                      disabled={stats.week <= oldestWeek}
                      onClick={prevWeek}
                    >
                      <ChevronLeft size={18} aria-hidden />
                    </button>
                    <h2 className="hud flex min-w-0 flex-1 items-center gap-2 text-[11px] text-muted">
                      <span className="truncate">
                        <span className="text-accent">//</span>&nbsp;{weekLabel(stats.week, today)}
                      </span>
                      <span className="ml-auto shrink-0 text-subtle">
                        {items.length} {items.length === 1 ? 'sesión' : 'sesiones'}
                        {km > 0 ? ` · ${formatKm(km)} km` : ''}
                      </span>
                    </h2>
                    <button
                      type="button"
                      className="press -mx-1 grid h-11 w-11 shrink-0 place-items-center text-muted disabled:opacity-30"
                      aria-label="Semana siguiente"
                      disabled={!nextWeek}
                      onClick={nextWeek}
                    >
                      <ChevronRight size={18} aria-hidden />
                    </button>
                  </div>
                  {items.length ? (
                    <ul className="stagger flex flex-col gap-2">
                      {items.map((w) => (
                        <li key={w.id}>
                          <WorkoutCard w={w} onOpen={open} />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="panel cut-sm py-4 text-center text-[13px] text-muted">Sin sesiones esta semana.</p>
                  )}
                  {nextWeek && (
                    <button type="button" className="press hud min-h-11 self-center px-3 text-[10px] text-accent" onClick={() => setWeekOffset(0)}>
                      Volver a esta semana
                    </button>
                  )}
                </div>
              )
            })()
          )}
        </section>
        </Column>

        {/* Escritorio: bajo la salud del día, a la izquierda, junto a la lista de sesiones. En móvil, tras la lista. */}
        <Column className="flex flex-col gap-4 empty:hidden lg:col-start-1 lg:row-start-2">
          {list.length > 0 && (
            <WeeksChart
              points={series}
              selected={stats.week}
              onWeek={(week) => {
                setWeekOffset(Math.round((Date.parse(week) - Date.parse(weekStartOf(today))) / (7 * 86_400_000)))
                // En móvil el resumen de la semana queda más arriba: se sube hasta él. A la vista ya, no se mueve nada.
                hudRef.current?.scrollIntoView?.({ behavior: motionReduced() ? 'auto' : 'smooth', block: 'nearest' })
              }}
            />
          )}
          <TrainingCalendar workouts={list} today={today} onDay={onDay} />
        </Column>

        {/* Conexión con Garmin al final: primero los datos. Sin conectar (formulario), a todo el ancho bajo las dos
            columnas y a un ancho de formulario; conectado, compacto bajo la salud del día. */}
        <Column className={st?.connected ? 'lg:col-start-1 lg:row-start-3' : 'lg:col-span-2 lg:row-start-4 lg:max-w-2xl'}>
        <div ref={panelRef} className="scroll-mt-4">
          {status.isPending ? null : status.isError ? (
            <p className="px-1 text-[13px] text-danger">No se pudo comprobar Garmin.</p>
          ) : st ? (
            <GarminPanel
              status={st}
              syncing={sync.isPending}
              progress={progress}
              syncError={sync.error}
              lastResult={sync.data ? syncText(sync.data) : null}
              onSync={() => {
                setProgress(0)
                sync.mutate()
              }}
              renewing={renewing}
              setRenewing={setRenewing}
            />
          ) : null}
        </div>
        </Column>
        </Columns>
        </>
        )}
      </div>

      <WorkoutSheet
        open={sheet.open}
        workout={sheet.workout}
        suggestions={suggestions}
        day={sheet.day}
        onClose={() => setSheet({ open: false, workout: null })}
      />

      {dayList && (
        <Sheet open onClose={() => setDayList(null)} title={weekdayTitle(dayList)}>
          <div className="flex flex-col gap-2">
            {dayItems(dayList).map((w) => (
              <WorkoutCard
                key={w.id}
                w={w}
                onOpen={(x) => {
                  setDayList(null)
                  open(x)
                }}
              />
            ))}
            <Button
              variant="secondary"
              onClick={() => {
                const d = dayList
                setDayList(null)
                open(null, d)
              }}
            >
              <Plus size={16} aria-hidden /> Añadir sesión este día
            </Button>
          </div>
        </Sheet>
      )}
    </Page>
  )
}
