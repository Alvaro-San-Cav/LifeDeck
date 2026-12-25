// Consumo: alcohol, cafeína, nicotina y suplementos de un toque, con cafeína activa al acostarte,
// alcohol estimado y qué suplementos faltan hoy.
import { Check, ChevronLeft, ChevronRight, Coffee, Eye, EyeOff, Pencil, Target, X } from 'lucide-react'
import { useMemo, useRef, useState, type PointerEvent } from 'react'
import { BarChart, LineChart, useSeen } from '../../components/chart'
import { hourTicks } from '../../components/chart/logic'
import { mi } from '../../lib/motion'
import { HourBars, Kpi, Panel } from '../../components/media'
import { Button, Column, Columns, EmptyState, Input, Page, Segmented, Sheet, cx } from '../../components/ui'
import { WEEKDAY_SHORT, addDays, localDateOf, todayLocal } from '../../lib/dates'
import { encodeIconField } from '../../lib/iconCatalog'
import { motionReduced } from '../../lib/theme'
import { isSupabaseConfigured } from '../../lib/supabase'
import { useArchiveHabit, useCreateHabit, useHabits } from '../habits/api'
import { AutoHabits } from '../habits/AutoHabits'
import { ALL_DAYS } from '../habits/schedule'
import { useSleepSettings } from '../sleep/api'
import { useNow } from '../today/hub/useNow'
import { useAthleteProfile, useBodyWeights, useEffectiveProfile } from '../training/api'
import { creatineSaturation, fmtMinute, fmtPct, patterns, relChange, supplementDetail, type Adherence } from './analytics'
import { INTAKE_DAYS, useDeleteIntake, useIntake, useUpdateIntakeTime } from './api'
import { HistoryPanel } from './HistoryPanel'
import { WeekPanel } from './WeekPanel'
import { atDayTime, logsOfDay, weekStart } from './week'
import { CrossesPanel } from './CrossesPanel'
import { isShown, trackKey, trackedSupplements, unitKey, useHiddenIntake, visibleSubstances, visibleUnits } from './hidden'
import { LoggedNotice, QuickPicks } from './QuickLog'
import { useLogIntake } from './useLogIntake'
import {
  SUBSTANCES,
  SUBSTANCE_LABEL,
  UNITS,
  atTime,
  bacAt,
  BAC_ELIM_RANGE,
  CAFFEINE_HALF_LIFE_RANGE_H,
  caffeineActive,
  caffeineBedTone,
  caffeineCurve,
  caffeineCutoff,
  caffeineWindow,
  daysWithout,
  fmtAgo,
  fmtBac,
  fmtClock,
  fmtDay,
  fmtMg,
  fmtUbe,
  fromLocalInput,
  lastTaken,
  nextBedtime,
  quickPicks,
  soberAt,
  supplementStatus,
  toLocalInput,
  unitOf,
  type IntakeLog,
  type Substance,
  type SupplementStatus,
  type Tone,
  type Unit,
} from './logic'

const TONE: Record<Tone, string> = { ok: 'text-success', warn: 'text-warning', bad: 'text-danger' }
const H = 3_600_000

export function IntakePage() {
  const now = useNow().getTime()
  const today = todayLocal(undefined, new Date(now))
  const q = useIntake()
  const logs = useMemo(() => q.data ?? [], [q.data])
  const logger = useLogIntake()
  const del = useDeleteIntake()
  const settings = useSleepSettings().data
  const profile = useEffectiveProfile()
  // useEffectiveProfile siempre devuelve un perfil: sin esto, un fallo de lectura parecería «peso sin apuntar».
  const profileFailed = useAthleteProfile().isError
  const weightsFailed = useBodyWeights().isError
  const [picked, setSubstance] = useState<Substance>('caffeine')
  const { hidden, toggle: toggleHidden, hide, show } = useHiddenIntake()
  /** Modo edición de «Apuntar»: mostrar u ocultar categorías y opciones en vez de apuntar. */
  const [customizing, setCustomizing] = useState(false)
  const shownSubstances = visibleSubstances(hidden)
  // Si ocultas la sustancia elegida, se pasa a la primera visible (todo oculto: se queda, pero sin rejilla).
  const substance = customizing || shownSubstances.includes(picked) ? picked : (shownSubstances[0] ?? picked)
  /** Hora elegida a mano («HH:MM»); vacío = ahora. */
  const [time, setTime] = useState('')
  const [editing, setEditing] = useState<IntakeLog | null>(null)
  /** Día que se mira (y en el que se apunta); por defecto hoy. Más atrás de lo cargado no hay datos. */
  const [pickedDay, setDay] = useState<string | null>(null)
  const minDay = addDays(today, -(INTAKE_DAYS - 1))
  const day = pickedDay && pickedDay <= today && pickedDay >= minDay ? pickedDay : today
  const [pickedWeek, setWeek] = useState<string | null>(null)
  const monday = pickedWeek ?? weekStart(day)
  const isToday = day === today
  const dayRef = useRef<HTMLDivElement>(null)
  const selectDay = (d: string) => {
    setDay(d === today ? null : d)
    setWeek(weekStart(d))
  }

  const bed = nextBedtime(now, settings?.target_bed ?? '23:30')
  const todays = logs.filter((l) => localDateOf(l.taken_at) === today)
  const dayLogs = logsOfDay(logs, day)
  const dayName = new Date(`${day}T12:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
  const sum = (s: Substance) => todays.filter((l) => l.substance === s).reduce((a, l) => a + l.amount, 0)
  const nicotineToday = todays.filter((l) => l.substance === 'nicotine').length
  const bedMg = caffeineActive(logs, bed)
  const body = { weightKg: profile.weight_kg ?? 0, sex: profile.sex }
  const bac = bacAt(logs, now, body)
  const lastNic = lastTaken(logs, 'nicotine', now)
  const freeAlcohol = daysWithout(logs, 'alcohol', today)
  const habits = useHabits()
  const createHabit = useCreateHabit()
  /** Suplementos con objetivo diario: hábitos que se marcan solos al apuntarlos aquí. */
  const goalHabits = useMemo(() => (habits.data ?? []).filter((h) => h.auto === 'supplement' && h.auto_param), [habits.data])
  const goals = useMemo(() => new Set(goalHabits.map((h) => h.auto_param!)), [goalHabits])
  const supps = trackedSupplements(supplementStatus(logs, today, 30, [...goals]), hidden)
  const archiveHabit = useArchiveHabit()
  /** Deja de seguir un suplemento: archiva su objetivo (hábito) y lo saca del panel; las tomas apuntadas se quedan. */
  const untrack = async (kind: string, label: string) => {
    const owned = goalHabits.filter((h) => h.auto_param === kind)
    const msg = owned.length
      ? `¿Quitar «${label}»? Su objetivo diario se archiva en Hábitos (puedes restaurarlo) y deja de salir aquí y en Hoy. Las tomas apuntadas se quedan.`
      : `¿Quitar «${label}» del seguimiento? Deja de salir aquí y en Hoy; lo puedes seguir apuntando arriba.`
    if (!confirm(msg)) return
    try {
      for (const h of owned) await archiveHabit.mutateAsync(h.id)
      hide(trackKey(kind))
    } catch {
      /* se muestra en el panel */
    }
  }
  const setGoal = (kind: string) => {
    show(trackKey(kind))
    const label = unitOf('supplement', kind)?.label ?? kind
    createHabit.mutate({
      name: label,
      type: 'boolean',
      target_qty: 1,
      unit: null,
      days_of_week: ALL_DAYS,
      reminder_time: null,
      emoji: encodeIconField('pill'),
      color: 'green',
      auto: 'supplement',
      auto_param: kind,
    })
  }
  const suppsDone = supps.filter((x) => x.today).length
  const suppsLeft = supps.filter((x) => !x.today).map((x) => x.label)

  const log = (u: Unit, s: Substance = substance, fixed?: number) => {
    const at = fixed ?? (isToday ? (time ? atTime(today, time, now) : now) : atDayTime(day, today, time, now))
    logger.log(s, u, at)
    setTime('')
  }
  const picks = quickPicks(logs, today, 20).filter((p) => isShown(p.substance, p.kind, hidden)).slice(0, 6)
  // El panel de suplementos es siempre el de hoy («Apuntar X ahora»), aunque arriba estés mirando otro día.
  const takeSupplement = (kind: string) => log(unitOf('supplement', kind) ?? { kind, label: kind, hint: '', amount: 1 }, 'supplement', now)

  return (
    <Page title="Consumo" subtitle="cafeína · alcohol · nicotina · suplementos">
      <div className="flex flex-col gap-4 pb-6">
        {!isSupabaseConfigured ? (
          <EmptyState icon={<Coffee size={22} />} title="Sin conexión a datos" hint="Configura Supabase para guardar tu consumo." />
        ) : q.isLoading ? (
          <p className="hud px-1 text-[12px] text-muted" role="status">
            Cargando…
          </p>
        ) : q.isError ? (
          <EmptyState
            icon={<Coffee size={22} />}
            title="No se pudo cargar tu consumo"
            hint="Revisa la conexión. Si acabas de actualizar la app, puede faltar aplicar la migración 0051 en Supabase."
            action={
              <Button variant="secondary" onClick={() => q.refetch()} disabled={q.isFetching}>
                Reintentar
              </Button>
            }
          />
        ) : (
          // Escritorio: cifras de hoy y «Apuntar» fijos a la izquierda (a mano mientras se mira el resto);
          // curva de cafeína, alcohol, tomas de hoy y los 30 días a la derecha, con más ancho para las gráficas.
          <Columns layout="side-main" className="flex flex-col gap-4">
            <Column sticky className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-2">
              <Kpi
                k="Cafeína hoy"
                v={fmtMg(sum('caffeine'))}
                sub={`${fmtMg(bedMg)} al acostarte`}
                tone={caffeineBedTone(bedMg) === 'ok' ? 'success' : caffeineBedTone(bedMg) === 'bad' ? 'danger' : undefined}
              />
              <Kpi
                k="Alcohol hoy"
                v={fmtUbe(sum('alcohol'))}
                sub={bac > 0 ? `≈ ${fmtBac(bac)} ahora` : freeAlcohol === null ? 'sin registros' : freeAlcohol === 0 ? 'a cero' : `${freeAlcohol} ${freeAlcohol === 1 ? 'día' : 'días'} sin beber`}
                tone={bac > 0 ? 'danger' : undefined}
              />
              <Kpi k="Nicotina hoy" v={String(nicotineToday)} sub={lastNic === null ? 'sin registros' : `última ${fmtAgo(lastNic, now)}`} />
              <Kpi
                k="Suplementos hoy"
                v={supps.length ? `${suppsDone}/${supps.length}` : '—'}
                sub={!supps.length ? 'sin registros' : suppsLeft.length ? `falta ${suppsLeft.join(', ').toLowerCase()}` : 'todos tomados'}
                tone={supps.length && !suppsLeft.length ? 'success' : undefined}
              />
            </div>

            <Panel
              title="Apuntar"
              right={
                <button
                  type="button"
                  className="press hud flex min-h-9 items-center gap-1 px-2 text-[11px] text-muted hover:text-accent aria-pressed:text-accent"
                  aria-pressed={customizing}
                  onClick={() => setCustomizing((v) => !v)}
                >
                  {customizing ? <Check size={13} aria-hidden /> : <Pencil size={13} aria-hidden />}
                  {customizing ? 'LISTO' : 'EDITAR'}
                </button>
              }
            >
              {customizing ? (
                <>
                  <p className="text-[12px] text-muted">Toca para mostrar u ocultar. Lo oculto no sale al apuntar ni en «lo de siempre».</p>
                  <div className="flex flex-col gap-2">
                    <span className="readout-k">Categorías</span>
                    <ul className="grid grid-cols-2 gap-2" aria-label="Categorías visibles">
                      {SUBSTANCES.map((s) => {
                        const off = hidden.has(s)
                        return (
                          <li key={s}>
                            <button
                              type="button"
                              aria-pressed={!off}
                              className={cx('panel cut-sm press flex min-h-11 w-full items-center gap-2 px-3 text-[14px] hover:bg-surface-2!', off ? 'text-subtle line-through' : 'text-text')}
                              onClick={() => toggleHidden(s)}
                            >
                              {off ? <EyeOff size={14} className="shrink-0" aria-hidden /> : <Eye size={14} className="shrink-0 text-accent" aria-hidden />}
                              {SUBSTANCE_LABEL[s]}
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                  <span className="readout-k">Opciones de</span>
                  <Segmented<Substance>
                    label="Opciones de"
                    cols={2}
                    value={substance}
                    onChange={setSubstance}
                    options={SUBSTANCES.map((s) => ({ value: s, label: SUBSTANCE_LABEL[s] }))}
                  />
                  <ul className="grid grid-cols-2 gap-2" aria-label={`Opciones de ${SUBSTANCE_LABEL[substance].toLowerCase()}`}>
                    {UNITS[substance].map((u) => {
                      const off = hidden.has(unitKey(substance, u.kind))
                      return (
                        <li key={u.kind}>
                          <button
                            type="button"
                            aria-pressed={!off}
                            className={cx('panel cut-sm press flex min-h-[52px] w-full items-center gap-2 px-3 py-2 text-left hover:bg-surface-2!', off && 'opacity-50')}
                            onClick={() => toggleHidden(unitKey(substance, u.kind))}
                          >
                            {off ? <EyeOff size={14} className="shrink-0 text-subtle" aria-hidden /> : <Eye size={14} className="shrink-0 text-accent" aria-hidden />}
                            <span className={cx('min-w-0 flex-1 truncate text-[14px]', off ? 'text-subtle line-through' : 'text-text')}>{u.label}</span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </>
              ) : (
                <>
              {picks.length > 0 && (
                <div className="flex flex-col gap-2">
                  <span className="readout-k">Lo de siempre · un toque</span>
                  <QuickPicks picks={picks} onPick={(p) => log(p, p.substance)} />
                </div>
              )}
              {!isToday && (
                <p className="flex items-center justify-between gap-2 bg-accent/10 px-3 py-2 text-[12px] text-text" role="status">
                  <span>
                    Apuntando en el <span className="text-accent">{dayName}</span>
                  </span>
                  <button type="button" className="press hud min-h-9 shrink-0 px-2 text-[11px] text-accent" onClick={() => selectDay(today)}>
                    VOLVER A HOY
                  </button>
                </p>
              )}
              <LoggedNotice {...logger} />
              {shownSubstances.length === 0 ? (
                <p className="text-[13px] text-muted">Has ocultado todas las categorías. Toca EDITAR para volver a mostrar alguna.</p>
              ) : (
                <>
              {shownSubstances.length > 1 && (
                <Segmented<Substance>
                  label="Sustancia"
                  // 2 × 2: «SUPLEMENTOS» no cabe con las otras tres en una fila de móvil.
                  cols={2}
                  value={substance}
                  onChange={setSubstance}
                  options={shownSubstances.map((s) => ({ value: s, label: SUBSTANCE_LABEL[s] }))}
                />
              )}
              <div className="grid grid-cols-2 gap-2">
                {visibleUnits(substance, hidden).map((u) => {
                  const done = substance === 'supplement' && supps.some((x) => x.kind === u.kind && x.today)
                  return (
                    <button
                      key={u.kind}
                      type="button"
                      // hover con «!»: .panel es CSS sin capa y ganaría a la utilidad.
                      className="panel cut-sm press flex min-h-[52px] flex-col items-start justify-center gap-0.5 px-3 py-2 text-left hover:bg-surface-2!"
                      onClick={() => log(u)}
                    >
                      <span className="flex w-full items-center gap-1 text-[14px] text-text">
                        <span className="min-w-0 flex-1 truncate">{u.label}</span>
                        {done && <Check size={14} className="shrink-0 text-success" aria-label="ya tomado hoy" />}
                      </span>
                      <span className="readout-k">{u.hint}</span>
                    </button>
                  )
                })}
              </div>
                </>
              )}
              <Input
                type="time"
                label="Hora"
                hint={isToday ? 'Vacío = ahora. Una hora que aún no ha llegado cuenta como de ayer.' : `Vacío = a esta misma hora del ${dayName}.`}
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
                </>
              )}
            </Panel>
            </Column>

            <Column className="flex flex-col gap-4">
            <CaffeinePanel logs={logs} now={now} bed={bed} bedMg={bedMg} />
            <AlcoholPanel logs={logs} now={now} bac={bac} body={body} weightFailed={profileFailed || weightsFailed} />
            <SupplementsPanel
              status={supps}
              onTake={takeSupplement}
              goals={goals}
              onGoal={setGoal}
              goalsReady={habits.isSuccess}
              goalPending={createHabit.isPending}
              goalError={createHabit.isError}
              onRemove={untrack}
              removeError={archiveHabit.isError}
              open={substance === 'supplement'}
            />
            <SupplementAnalysis logs={logs} kinds={supps.map((x) => x.kind)} labels={Object.fromEntries(supps.map((x) => [x.kind, x.label]))} today={today} />

            <WeekPanel logs={logs} today={today} monday={monday} minMonday={weekStart(minDay)} onWeek={setWeek} selected={day} onSelect={selectDay} />

            <div ref={dayRef} className="scroll-mt-4">
            <Panel
              title={isToday ? 'Hoy' : 'Día'}
              right={
                <span className="flex items-center gap-1">
                  <button type="button" className="press grid h-9 w-9 place-items-center text-muted hover:text-accent disabled:opacity-30" aria-label="Día anterior" disabled={day <= minDay} onClick={() => selectDay(addDays(day, -1))}>
                    <ChevronLeft size={16} />
                  </button>
                  <span className="hud min-w-[6.5rem] text-center text-[11px] text-text tabular">
                    {isToday ? 'HOY' : new Date(`${day}T12:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }).toUpperCase()}
                  </span>
                  <button type="button" className="press grid h-9 w-9 place-items-center text-muted hover:text-accent disabled:opacity-30" aria-label="Día siguiente" disabled={isToday} onClick={() => selectDay(addDays(day, 1))}>
                    <ChevronRight size={16} />
                  </button>
                </span>
              }
            >
              {dayLogs.length === 0 ? (
                <p className="text-[13px] text-muted">{isToday ? 'Aún no has apuntado nada hoy.' : `Nada apuntado el ${dayName}. Lo que apuntes arriba irá a este día.`}</p>
              ) : (
                <DayTrack logs={dayLogs} now={isToday ? now : null} />
              )}
              {dayLogs.length > 0 && (
                <ul className="-my-1 flex flex-col">
                  {dayLogs.map((l) => (
                    <LogRow key={l.id} log={l} onEdit={() => setEditing(l)} onDelete={() => del.mutate(l.id)} />
                  ))}
                </ul>
              )}
              {dayLogs.length > 0 && (
                <p className="text-[12px] text-muted">
                  {dayLogs.length} {dayLogs.length === 1 ? 'toma' : 'tomas'}. Toca una para cambiar su hora o su día; la ✕ la borra.
                  {!isToday && ' Lo que apuntes arriba irá a este día.'}
                </p>
              )}
              {del.isError && (
                <p role="alert" className="text-[13px] text-danger">
                  No se pudo borrar. Vuelve a intentarlo.
                </p>
              )}
            </Panel>
            </div>

            <HistoryPanel
              logs={logs}
              substance={substance}
              today={today}
              floor={substance === 'caffeine' ? 200 : substance === 'alcohol' ? 20 : substance === 'supplement' ? Math.max(1, supps.length) : 5}
              onDay={(d) => {
                selectDay(d)
                dayRef.current?.scrollIntoView?.({ behavior: motionReduced() ? 'auto' : 'smooth', block: 'nearest' })
              }}
            />
            <PatternsPanel logs={logs} substance={substance} today={today} />
            <CrossesPanel logs={logs} substance={substance} today={today} />
            </Column>
          </Columns>
        )}
      </div>
      {/* Marca al momento los hábitos de suplementos con lo que se apunta aquí. */}
      {isSupabaseConfigured && <AutoHabits today={today} />}
      {editing && <EditTimeSheet key={editing.id} log={editing} now={now} onClose={() => setEditing(null)} />}
    </Page>
  )
}

const SUBSTANCE_COLOR: Record<Substance, string> = { caffeine: 'var(--chart-3)', alcohol: 'var(--chart-4)', nicotine: 'var(--chart-5)', supplement: 'var(--chart-1)' }

/** Las tomas del día sobre 24 h. Es un vistazo: el detalle (y el lector de pantalla) está en la lista de debajo. */
function DayTrack({ logs, now }: { logs: readonly IntakeLog[]; now: number | null }) {
  const at = (t: number) => {
    const d = new Date(t)
    return ((d.getHours() * 60 + d.getMinutes()) / 1440) * 100
  }
  return (
    <div aria-hidden>
      <div className="relative mx-1.5 h-7">
        <span className="absolute inset-x-0 top-1/2 h-px bg-border" />
        {[0, 25, 50, 75, 100].map((x) => (
          <span key={x} className="absolute top-[30%] h-[40%] w-px bg-border" style={{ left: `${x}%` }} />
        ))}
        {now !== null && <span className="absolute inset-y-0 w-px bg-text/60" style={{ left: `${at(now)}%` }} />}
        {logs.map((l, i) => (
          <span key={l.id} className="absolute top-1/2 -mt-[5px] -ml-[5px]" style={{ left: `${at(Date.parse(l.taken_at))}%` }}>
            <span className="chart-cell block h-2.5 w-2.5 rotate-45 shadow-[0_0_0_2px_var(--color-surface)]" style={mi(i * 8, { background: SUBSTANCE_COLOR[l.substance] })} />
          </span>
        ))}
      </div>
      <div className="chart-axis mx-1.5 flex justify-between">
        {['00', '06', '12', '18', '24'].map((h) => (
          <span key={h}>{h}</span>
        ))}
      </div>
    </div>
  )
}

function LogRow({ log, onEdit, onDelete }: { log: IntakeLog; onEdit: () => void; onDelete: () => void }) {
  const u = unitOf(log.substance, log.kind)
  const label = u?.label ?? log.kind
  const t = Date.parse(log.taken_at)
  return (
    <li className="flex min-h-11 items-center gap-3 text-[14px]">
      <button
        type="button"
        className="press flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left hover:text-accent"
        aria-label={`Cambiar la hora de ${label}, ${fmtClock(t)}`}
        onClick={onEdit}
      >
        <span className="tabular w-11 shrink-0 text-accent underline decoration-dotted underline-offset-4">{fmtClock(t)}</span>
        <span className="h-2 w-2 shrink-0 rotate-45" style={{ background: SUBSTANCE_COLOR[log.substance] }} aria-hidden />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <span className="readout-k shrink-0">
          {log.substance === 'alcohol' ? fmtUbe(log.amount) : log.substance === 'supplement' ? 'suplemento' : fmtMg(log.amount)}
        </span>
      </button>
      <button
        type="button"
        className="press -mr-2 grid h-11 w-11 shrink-0 place-items-center text-subtle hover:text-danger"
        aria-label={`Borrar ${label} de las ${fmtClock(t)}`}
        onClick={onDelete}
      >
        <X size={16} aria-hidden />
      </button>
    </li>
  )
}

/** Hoja para corregir cuándo fue una toma (día y hora), por si se apunta más tarde. */
function EditTimeSheet({ log, now, onClose }: { log: IntakeLog; now: number; onClose: () => void }) {
  const update = useUpdateIntakeTime()
  const [value, setValue] = useState(() => toLocalInput(Date.parse(log.taken_at)))
  const t = fromLocalInput(value, now)
  const label = unitOf(log.substance, log.kind)?.label ?? log.kind
  const save = () => {
    if (t === null) return
    update.mutate({ id: log.id, taken_at: new Date(t).toISOString() }, { onSuccess: onClose })
  }
  return (
    <Sheet
      open
      onClose={onClose}
      title={label}
      action={
        <Button onClick={save} disabled={t === null || update.isPending}>
          Guardar
        </Button>
      }
    >
      <div className="flex flex-col gap-3 pb-2">
        <Input
          type="datetime-local"
          label="Cuándo fue"
          max={toLocalInput(now)}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={t === null}
          hint={t === null ? 'Elige un día y una hora que ya hayan pasado.' : 'Si cambias el día, la toma pasa a ese día.'}
        />
        {update.isError && (
          <p role="alert" className="text-[13px] text-danger">
            No se pudo guardar. Revisa la conexión y vuelve a intentarlo.
          </p>
        )}
      </div>
    </Sheet>
  )
}

/** Curva de cafeína activa desde las 06:00 hasta una hora después de acostarte, con el ahora y la hora de dormir. */
function CaffeinePanel({ logs, now, bed, bedMg }: { logs: IntakeLog[]; now: number; bed: number; bedMg: number }) {
  const { from, to } = caffeineWindow(now, bed)
  // Un punto cada 15 min más los dos bordes de cada toma: la subida sale vertical y a su hora, no en rampa.
  const curve = useMemo(() => {
    const own = logs.flatMap((l) => (l.substance === 'caffeine' ? [Date.parse(l.taken_at)] : [])).filter((t) => t > from && t <= to)
    return [...caffeineCurve(logs, from, to), ...own.flatMap((t) => [t - 1, t]).map((t) => ({ t, mg: caffeineActive(logs, t) }))].sort((a, b) => a.t - b.t)
  }, [logs, from, to])
  const active = caffeineActive(logs, now)
  const tone = caffeineBedTone(bedMg)
  const [fast, slow] = CAFFEINE_HALF_LIFE_RANGE_H.map((h) => caffeineActive(logs, bed, h))
  const cutoff = caffeineCutoff(logs, now, bed)
  // Margen por lo rápido que cada uno la elimina: vida media de 3 h (abajo) a 7 h (arriba).
  const spread = useMemo(() => {
    const [quick, slowest] = CAFFEINE_HALF_LIFE_RANGE_H
    return curve.map((p) => ({ x: p.t, lo: caffeineActive(logs, p.t, quick), hi: caffeineActive(logs, p.t, slowest) }))
  }, [curve, logs])
  // «¿Y si me tomo otro?»: lo que quedaría con una toma más ahora mismo.
  const [extra, setExtra] = useState<string | null>(null)
  const options = useMemo(() => {
    const count = new Map<string, number>()
    for (const l of logs) if (l.substance === 'caffeine') count.set(l.kind, (count.get(l.kind) ?? 0) + 1)
    // Las cuatro que más tomas; a igualdad, el orden del catálogo.
    return [...UNITS.caffeine].filter((u) => u.kind !== 'decaf').sort((a, b) => (count.get(b.kind) ?? 0) - (count.get(a.kind) ?? 0)).slice(0, 4)
  }, [logs])
  const sim = options.find((u) => u.kind === extra)
  const withSim = useMemo<IntakeLog[]>(
    () => (sim ? [...logs, { id: 'sim', substance: 'caffeine', kind: sim.kind, amount: sim.amount, taken_at: new Date(now).toISOString() }] : logs),
    [logs, sim, now],
  )
  const simBed = caffeineActive(withSim, bed)
  const simPts = sim ? [{ x: now, y: caffeineActive(withSim, now) }, ...curve.filter((p) => p.t > now).map((p) => ({ x: p.t, y: caffeineActive(withSim, p.t) }))] : []
  const doses = logs.flatMap((l) => {
    const t = Date.parse(l.taken_at)
    return l.substance === 'caffeine' && t >= from && t <= now ? [{ t, label: unitOf('caffeine', l.kind)?.label ?? l.kind, mg: l.amount }] : []
  })
  const max = Math.max(200, ...spread.map((p) => p.hi), ...simPts.map((p) => p.y)) * 1.12
  const verdict =
    tone === 'ok'
      ? 'No debería notarse en tu sueño.'
      : tone === 'warn'
        ? 'Puede costarte algo más dormirte.'
        : 'Es probable que retrase y aligere tu sueño.'
  return (
    <Panel title="Cafeína activa" right={<span className="text-[11px] text-subtle tabular">ahora {fmtMg(active)}</span>}>
      <figure className="m-0">
        <LineChart
          series={[
            { label: 'activa', color: 'var(--color-accent)', area: true, pts: curve.map((p) => ({ x: p.t, y: p.mg })) },
            ...(sim ? [{ label: `con ${sim.label.toLowerCase()}`, color: 'var(--chart-3)', dash: true, pts: simPts }] : []),
          ]}
          spread={spread}
          marks={doses.map((d) => ({ x: d.t, y: caffeineActive(logs, d.t), color: 'var(--chart-3)' }))}
          refs={[{ y: 50 }]}
          yValues={max > 450 ? [50, 200, 400, 600] : [50, 100, 200, 300]}
          height={148}
          label={`Cafeína activa: ${fmtMg(active)} ahora, ${fmtMg(bedMg)} a las ${fmtClock(bed)}`}
          fmt={fmtMg}
          fmtTick={(v) => String(Math.round(v))}
          fmtX={fmtClock}
          xTicks={hourTicks(from, to).map((x) => ({ x, label: fmtClock(x) }))}
          domainY={[0, max]}
          vlines={[
            { x: now, color: 'var(--color-text)', label: 'ahora' },
            { x: bed, color: 'var(--color-warning)', label: `dormir ${fmtClock(bed)}`, dash: true },
          ]}
          note={(t) => {
            const dose = doses.find((d) => Math.abs(d.t - t) <= 7.5 * 60_000)
            if (dose) return `${dose.label} a las ${fmtClock(dose.t)} (${fmtMg(dose.mg)})`
            const s = spread.find((p) => p.x === t)
            return s && s.hi >= 5 ? `Entre ${fmtMg(s.lo)} y ${fmtMg(s.hi)} según tu metabolismo` : undefined
          }}
          end={false}
        />
        <figcaption className="mt-1.5 text-[11px] text-muted">Rombos: tus tomas. Franja clara: margen según lo rápido que la elimines. - - 50 mg: a partir de ahí se nota al dormir.</figcaption>
      </figure>
      {bed > now && (
        <div className="flex flex-col gap-2">
          <span className="readout-k">¿Y si te tomas ahora…?</span>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" role="group" aria-label="Simular una toma más">
            {options.map((u) => (
              <button
                key={u.kind}
                type="button"
                aria-pressed={extra === u.kind}
                className={cx(
                  'press cut-sm min-h-11 min-w-0 truncate px-2 text-[13px] transition-colors',
                  extra === u.kind ? 'bg-[color-mix(in_srgb,var(--chart-3)_22%,transparent)] text-text shadow-[inset_0_0_0_1px_var(--chart-3)]' : 'bg-surface-2 text-muted hover:text-text',
                )}
                onClick={() => setExtra(extra === u.kind ? null : u.kind)}
              >
                {u.label}
              </button>
            ))}
          </div>
          <p className="min-h-[1.5em] text-[13px]" aria-live="polite">
            {sim ? (
              <>
                Al acostarte pasarías de {fmtMg(bedMg)} a <span className={cx('tabular', TONE[caffeineBedTone(simBed)])}>{fmtMg(simBed)}</span>.{' '}
                {caffeineBedTone(simBed) === 'ok' ? 'No debería notarse en tu sueño.' : caffeineBedTone(simBed) === 'warn' ? 'Puede costarte algo más dormirte.' : 'Es probable que retrase tu sueño.'}
              </>
            ) : (
              <span className="text-muted">Solo lo calcula: no apunta nada.</span>
            )}
          </p>
        </div>
      )}
      <p className="text-[13px]">
        Al acostarte ({fmtClock(bed)}) te quedarán unos <span className={cx('tabular', TONE[tone])}>{fmtMg(bedMg)}</span>
        {bedMg >= 5 && ` (entre ${fmtMg(fast)} y ${fmtMg(slow)}, según lo rápido que la elimines)`}. {verdict}
      </p>
      <p className="text-[12px] text-muted">
        {cutoff === null
          ? 'Con otro café ahora pasarías de 50 mg al acostarte.'
          : cutoff >= bed
            ? 'Hoy aún cabe un café a cualquier hora.'
            : `Último café sin que afecte: antes de las ${fmtClock(cutoff)}.`}{' '}
        Cálculo con una vida media de 5 h; en la gente va de 3 a 7.
      </p>
    </Panel>
  )
}

/**
 * Suplementos que tomas (los apuntados en los últimos 30 días y los que tienen objetivo): si ya tocó hoy, la racha y
 * la constancia. Los pendientes se apuntan desde aquí de un toque, y cada uno puede volverse objetivo diario: un hábito
 * que se marca solo al apuntarlo, con su racha y su recordatorio en Hábitos. Sin ninguno, el panel solo sale con la
 * pestaña Suplementos elegida, para poder fijar el primer objetivo.
 */
function SupplementsPanel({
  status,
  onTake,
  goals,
  onGoal,
  goalsReady,
  goalPending,
  goalError,
  onRemove,
  removeError,
  open,
}: {
  status: SupplementStatus[]
  onTake: (kind: string) => void
  goals: ReadonlySet<string>
  onGoal: (kind: string) => void
  /** Hábitos cargados: sin ellos no se sabe qué tiene ya objetivo. */
  goalsReady: boolean
  goalPending: boolean
  goalError: boolean
  /** Deja de seguirlo (archiva su objetivo si lo tiene). */
  onRemove: (kind: string, label: string) => void
  removeError: boolean
  /** Pestaña Suplementos elegida en «Apuntar». */
  open: boolean
}) {
  if (!status.length && !open) return null
  const done = status.filter((x) => x.today).length
  const free = UNITS.supplement.filter((u) => !goals.has(u.kind) && !status.some((x) => x.kind === u.kind))
  return (
    <Panel title="Suplementos" right={status.length > 0 && <span className="text-[11px] text-subtle tabular">hoy {done}/{status.length}</span>}>
      {status.length === 0 && <p className="text-[13px] text-muted">Ponte un objetivo diario o apunta tu primera toma arriba.</p>}
      <ul className="-my-1 flex flex-col">
        {status.map((x) => {
          const goal = goals.has(x.kind)
          return (
            <li key={x.kind} className="flex min-h-11 items-center gap-3 text-[14px]">
              <span className={cx('grid h-6 w-6 shrink-0 place-items-center', x.today ? 'text-success' : 'text-subtle')} aria-hidden>
                {x.today ? <Check size={16} /> : <span className="block h-2 w-2 rounded-full bg-current" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate">{x.label}</span>
                  {goal && (
                    <span className="flex shrink-0 items-center gap-0.5 font-mono text-[10px] uppercase tracking-wider text-accent">
                      <Target size={11} aria-hidden />
                      objetivo
                    </span>
                  )}
                </span>
                <span className="readout-k">
                  {x.daysTaken} de {x.days} días{x.streak > 1 ? ` · ${x.streak} seguidos` : ''}
                </span>
                {!goal && goalsReady && (
                  <button
                    type="button"
                    className="press -my-1 block min-h-8 font-mono text-[11px] font-semibold uppercase tracking-wider text-accent disabled:opacity-40"
                    onClick={() => onGoal(x.kind)}
                    disabled={goalPending}
                    aria-label={`Fijar ${x.label} como objetivo diario`}
                  >
                    + Objetivo diario
                  </button>
                )}
              </span>
              {x.today ? (
                <span className="shrink-0 text-[12px] text-success">tomado</span>
              ) : (
                <Button variant="secondary" onClick={() => onTake(x.kind)} aria-label={`Apuntar ${x.label} ahora`}>
                  Tomar
                </Button>
              )}
              <button
                type="button"
                className="press -mr-2 grid h-11 w-9 shrink-0 place-items-center text-subtle hover:text-danger"
                onClick={() => onRemove(x.kind, x.label)}
                aria-label={`Quitar ${x.label}`}
                title="Quitar"
              >
                <X size={16} aria-hidden />
              </button>
            </li>
          )
        })}
      </ul>
      {goalsReady && free.length > 0 && (
        <label className="flex min-h-11 items-center justify-between gap-3 text-[13px]">
          <span className="text-muted">Otro objetivo diario</span>
          <select
            className="min-h-9 max-w-[60%] bg-surface-2 px-2.5 text-text shadow-[inset_0_0_0_1px_var(--color-border)]"
            value=""
            disabled={goalPending}
            onChange={(e) => e.target.value && onGoal(e.target.value)}
          >
            <option value="">Elegir…</option>
            {free.map((u) => (
              <option key={u.kind} value={u.kind}>
                {u.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {goalError && (
        <p role="alert" className="text-[13px] text-danger">
          No se pudo crear el objetivo. Vuelve a intentarlo.
        </p>
      )}
      {removeError && (
        <p role="alert" className="text-[13px] text-danger">
          No se pudo quitar. Vuelve a intentarlo.
        </p>
      )}
      {goals.size > 0 && (
        <p className="text-[12px] text-muted">
          Cada objetivo es un hábito diario en Hábitos: se marca solo al apuntarlo aquí o en Hoy (y se desmarca si lo deshaces). Allí tienes su racha y
          puedes ponerle recordatorio.
        </p>
      )}
      {status.some((x) => x.kind === 'creatine') && (
        <p className="text-[12px] text-muted">La creatina funciona por acumulación: lo que cuenta es tomarla cada día, no la hora.</p>
      )}
    </Panel>
  )
}

/** Últimos 30 días de un suplemento: cuadro lleno = tomado, hueco = no, tenue = antes de empezar. Se lee pasando por encima. */
function DayStrip({ days, label, since, today }: { days: (boolean | null)[]; label: string; since: string; today: string }) {
  const [ref, seen] = useSeen<HTMLDivElement>()
  const [sel, setSel] = useState<number | null>(null)
  const taken = days.filter(Boolean).length
  const counted = days.filter((d) => d !== null).length
  const short = (d: string) => new Date(`${d}T12:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }).replaceAll('.', '')
  const read = (e: PointerEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect()
    if (b.width) setSel(Math.max(0, Math.min(days.length - 1, Math.floor(((e.clientX - b.left) / b.width) * days.length))))
  }
  return (
    <div ref={ref} className={cx('flex flex-col gap-1.5', !seen && 'chart-wait')}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[14px]">{label}</span>
        <span className={cx('font-mono text-[11px]', sel === null ? 'text-muted' : 'text-text')}>
          {sel === null ? `desde ${short(since).replace(/^\S+ /, '')}` : `${short(addDays(today, sel - days.length + 1))}: ${days[sel] === null ? 'sin empezar' : days[sel] ? 'tomado' : 'no'}`}
        </span>
      </div>
      <div
        className="chart-plot flex gap-[2px]"
        role="img"
        aria-label={`${label}: ${taken} de ${counted} días en los últimos 30`}
        onPointerMove={read}
        onPointerDown={read}
        onPointerLeave={() => setSel(null)}
      >
        {days.map((d, i) => (
          <span
            key={i}
            className={cx(
              'chart-cell h-4 min-w-0 flex-1',
              d === true ? 'bg-success' : d === false ? 'bg-surface-2 shadow-[inset_0_0_0_1px_var(--color-border)]' : 'bg-surface-2',
              sel === i ? 'outline outline-2 outline-text' : i === days.length - 1 && 'outline outline-1 outline-offset-1 outline-text/50',
            )}
            style={mi(i)}
          />
        ))}
      </div>
    </div>
  )
}

const adh = (a: Adherence) => (a.rate === null ? '—' : fmtPct(a.rate))

/** Constancia de cada suplemento (7/30/90 días, rachas, hora habitual) y saturación de creatina estimada. */
function SupplementAnalysis({ logs, kinds, labels, today }: { logs: IntakeLog[]; kinds: string[]; labels: Record<string, string>; today: string }) {
  const details = useMemo(() => kinds.flatMap((k) => supplementDetail(logs, k, today) ?? []), [logs, kinds, today])
  const creatine = useMemo(() => (kinds.includes('creatine') ? creatineSaturation(logs, today) : null), [logs, kinds, today])
  const creatinePts = useMemo(
    () =>
      kinds.includes('creatine')
        ? Array.from({ length: 60 }, (_, i) => addDays(today, i - 59)).flatMap((d) => {
            const at = creatineSaturation(logs, d)
            return at ? [{ x: Date.parse(`${d}T12:00`), y: at.level }] : []
          })
        : [],
    [logs, kinds, today],
  )
  if (!details.length) return null
  return (
    <Panel title="Suplementos · análisis">
      {creatine && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-2 text-[13px]">
            <span>Saturación de creatina estimada</span>
            <span className={cx('tabular', creatine.level >= 0.9 ? 'text-success' : 'text-text')}>{fmtPct(creatine.level)}</span>
          </div>
          {creatinePts.length > 3 ? (
            <LineChart
              series={[{ label: 'saturación', color: 'var(--color-success)', area: true, pts: creatinePts }]}
              height={84}
              label={`Saturación de creatina estimada: ${fmtPct(creatine.level)}`}
              fmt={fmtPct}
              fmtX={(x) => new Date(x).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replaceAll('.', '')}
              domainY={[0, 1.05]}
              yValues={[0.5, 1]}
              refs={[{ y: 0.9, label: 'saturado: 90 %', below: true }]}
            />
          ) : (
            <div className="h-2 bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(creatine.level * 100)} aria-label="Saturación de creatina estimada">
              <div className="chart-fill h-full bg-success" style={{ width: `${Math.round(creatine.level * 100)}%` }} />
            </div>
          )}
          <p className="text-[12px] text-muted">
            {creatine.level >= 0.9
              ? 'Músculo prácticamente saturado: ahora basta con mantener la toma diaria.'
              : `Tomándola cada día, unos ${creatine.daysTo90} días más hasta el 90 %. Cada día sin ella se pierde algo.`}{' '}
            Modelo orientativo con 3-5 g diarios, sin fase de carga.
          </p>
        </div>
      )}
      <ul className="flex flex-col gap-4">
        {details.map((d) => (
          <li key={d.kind} className="flex flex-col gap-2">
            <DayStrip days={d.last30} label={labels[d.kind] ?? d.kind} since={d.since} today={today} />
            <dl className="grid grid-cols-3 gap-x-3 gap-y-1 text-[12px]">
              <div>
                <dt className="readout-k">7 días</dt>
                <dd className="tabular">{adh(d.d7)}</dd>
              </div>
              <div>
                <dt className="readout-k">30 días</dt>
                <dd className="tabular">{adh(d.d30)}</dd>
              </div>
              <div>
                <dt className="readout-k">90 días</dt>
                <dd className="tabular">{adh(d.d90)}</dd>
              </div>
              <div>
                <dt className="readout-k">Mejor racha</dt>
                <dd className="tabular">
                  {d.best} {d.best === 1 ? 'día' : 'días'}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="readout-k">Hora habitual</dt>
                <dd className="tabular">
                  {d.usualMin === null ? '—' : fmtMinute(d.usualMin)}
                  {d.spreadMin !== null && <span className="text-muted"> ± {Math.round(d.spreadMin)} min</span>}
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
      <p className="text-[12px] text-muted">El % cuenta desde el primer día apuntado; hoy sin tomar aún no cuenta como fallo.</p>
    </Panel>
  )
}

/** Patrones de la sustancia elegida en 90 días: por día de la semana, por hora y frente al mes anterior. */
function PatternsPanel({ logs, substance, today }: { logs: IntakeLog[]; substance: Substance; today: string }) {
  const p = useMemo(() => patterns(logs, substance, today), [logs, substance, today])
  if (!p.last30.daysWith && !p.hours.some(Boolean)) return null
  const fmt = (x: number) => fmtDay(substance, { amount: x, count: Math.round(x * 10) / 10 })
  const change = p.prev30 ? relChange(p.last30.total, p.prev30.total) : null
  const known = p.weekday.filter((v): v is number => v !== null)
  const weekAvg = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 0
  const peak = p.weekday.indexOf(Math.max(...p.weekday.map((v) => v ?? -1)))
  const DAY_NAME = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
  return (
    <Panel title={`${SUBSTANCE_LABEL[substance]} · patrones`} right={<span className="text-[11px] text-subtle tabular">{p.span} días</span>}>
      <div className="grid grid-cols-3 gap-2">
        <Kpi k="Días con consumo" v={`${p.last30.daysWith}/30`} sub={p.prev30 ? `antes ${p.prev30.daysWith}/30` : 'último mes'} />
        <Kpi k="Media del día" v={p.perActiveDay === null ? '—' : fmt(p.perActiveDay)} sub="los días que hubo" />
        <Kpi
          k="vs mes anterior"
          v={change === null ? '—' : `${change > 0 ? '+' : ''}${Math.round(change * 100)} %`}
          sub={p.prev30 ? `${fmt(p.last30.total)} vs ${fmt(p.prev30.total)}` : 'aún sin 2 meses'}
        />
      </div>
      <figure className="m-0 flex flex-col gap-1.5">
        <figcaption className="readout-k">Media por día de la semana</figcaption>
        <BarChart
          name="de media"
          label="Media por día de la semana"
          height={88}
          maxBar={40}
          fmt={fmt}
          bars={p.weekday.map((v, i) => ({
            key: WEEKDAY_SHORT[i] + i,
            title: DAY_NAME[i][0].toUpperCase() + DAY_NAME[i].slice(1),
            value: v,
            strong: i === peak,
            tick: WEEKDAY_SHORT[i],
            note: v && weekAvg ? (Math.round((v / weekAvg - 1) * 100) ? `${v > weekAvg ? '+' : '−'}${Math.abs(Math.round((v / weekAvg - 1) * 100))} % frente a un día medio` : 'Como un día medio') : undefined,
          }))}
          refs={weekAvg ? [{ y: weekAvg }] : []}
        />
        {peak >= 0 && (p.weekday[peak] ?? 0) > 0 && (
          <p className="text-[12px] text-muted">
            Más los {DAY_NAME[peak]}: {fmt(p.weekday[peak] ?? 0)} de media.
          </p>
        )}
      </figure>
      <div className="flex flex-col gap-1">
        <span className="readout-k">A qué hora</span>
        <HourBars hours={p.hours} fmt={fmt} />
      </div>
    </Panel>
  )
}

function AlcoholPanel({
  logs,
  now,
  bac,
  body,
  weightFailed,
}: {
  logs: IntakeLog[]
  now: number
  bac: number
  body: { weightKg: number; sex: 'male' | 'female' | null }
  /** La lectura del perfil o de los pesajes ha fallado: sin peso no es que falte apuntarlo. */
  weightFailed: boolean
}) {
  const week = logs.filter((l) => l.substance === 'alcohol' && now - Date.parse(l.taken_at) < 7 * 24 * H && Date.parse(l.taken_at) <= now).reduce((a, l) => a + l.amount, 0)
  const [late, soon] = BAC_ELIM_RANGE.map((e) => soberAt(logs, now, body, e))
  // Curva desde la primera bebida de las últimas 24 h hasta que, eliminándolo despacio, no quede nada.
  const drinks = logs.flatMap((l) => {
    const t = Date.parse(l.taken_at)
    return l.substance === 'alcohol' && t <= now && now - t < 24 * H ? [{ t, label: unitOf('alcohol', l.kind)?.label ?? l.kind }] : []
  })
  const curve = (() => {
    if (!drinks.length || !(body.weightKg > 0)) return null
    const from = Math.min(...drinks.map((d) => d.t)) - 30 * 60_000
    const to = Math.max(late ?? 0, now) + 30 * 60_000
    const ts = [...new Set([...Array.from({ length: Math.floor((to - from) / 600_000) + 1 }, (_, i) => from + i * 600_000), ...drinks.map((d) => d.t)])].sort((a, b) => a - b)
    const [slow, quick] = BAC_ELIM_RANGE
    return { drinks, pts: ts.map((x) => ({ x, y: bacAt(logs, x, body) })), spread: ts.map((x) => ({ x, lo: bacAt(logs, x, body, quick), hi: bacAt(logs, x, body, slow) })) }
  })()
  return (
    <Panel title="Alcohol estimado" right={<span className="text-[11px] text-subtle tabular">7 días: {fmtUbe(week)}</span>}>
      {!(body.weightKg > 0) ? (
        <p className="text-[13px] text-muted">
          {weightFailed ? 'No se pudo cargar tu peso: sin él no se puede estimar el alcohol en sangre.' : 'Apunta tu peso en Entreno para estimar el alcohol en sangre.'}
        </p>
      ) : late !== null ? (
        <p className="text-[13px]">
          Ahora ≈ <span className="tabular text-danger">{fmtBac(bac)}</span> en sangre.{' '}
          {soon !== null ? `A cero entre las ${fmtClock(soon)} y las ${fmtClock(late)}, según lo rápido que lo elimines.` : `Puede quedarte algo hasta las ${fmtClock(late)}.`}
        </p>
      ) : (
        <p className="text-[13px]">Ahora ≈ {fmtBac(0)}: no queda alcohol de lo apuntado.</p>
      )}
      {curve && (
        <LineChart
          series={[{ label: 'en sangre', color: 'var(--chart-4)', area: true, pts: curve.pts }]}
          spread={curve.spread}
          marks={curve.drinks.map((d) => ({ x: d.t, y: bacAt(logs, d.t, body), color: 'var(--chart-4)' }))}
          height={124}
          label={`Alcohol estimado en las últimas horas: ahora ${fmtBac(bac)}`}
          fmt={fmtBac}
          fmtTick={(v) => v.toLocaleString('es-ES', { maximumFractionDigits: 2 })}
          fmtX={fmtClock}
          xTicks={hourTicks(curve.pts[0].x, curve.pts[curve.pts.length - 1].x).map((x) => ({ x, label: fmtClock(x) }))}
          domainY={[0, Math.max(0.2, ...curve.spread.map((p) => p.hi)) * 1.12]}
          vlines={[{ x: now, color: 'var(--color-text)', label: 'ahora' }]}
          note={(t) => {
            const d = curve.drinks.find((x) => Math.abs(x.t - t) <= 5 * 60_000)
            return d ? `${d.label} a las ${fmtClock(d.t)}` : undefined
          }}
          end={false}
        />
      )}
      <p className="text-[12px] text-muted">
        Estimación orientativa (fórmula de Widmark con tu peso). No sirve para decidir si puedes conducir: si has bebido, no conduzcas.
      </p>
    </Panel>
  )
}
