// Piezas de la página de entreno: HUD semanal, gráfica de 8 semanas, tarjeta de sesión y panel de Garmin.
import { Activity, ChevronLeft, ChevronRight, Dumbbell, Flame, Footprints, HandFist, RefreshCw } from 'lucide-react'
import { Button, Field, Input, Segmented, cx } from '../../components/ui'
import { WEEKDAY_SHORT, addDays, weekdayMon0 } from '../../lib/dates'
import type { ISODate, Workout, WorkoutKind } from '../../types/db'
import { useMemo, useState, type FormEvent } from 'react'
import { garminErrorText, useConnectGarmin, useDisconnectGarmin, type GarminStatus } from './api'
import {
  KINDS,
  KIND_COLOR,
  KIND_LABEL,
  dailyMinutes,
  formatDuration,
  formatInt,
  formatKm,
  formatNum,
  formatSigned,
  keyDaysLeft,
  keyReminder,
  relativeAgo,
  sessionWhen,
  weekStartOf,
  workoutMetrics,
  type WeekPoint,
  type WeekStats,
} from './logic'
import { BarChart, ShareBar } from '../../components/chart'
import { CalendarHeat } from '../../components/chart/CalendarHeat'
import { CountUp } from '../../components/CountUp'

/** Nombre completo para el lector de pantalla: la inicial visible («X») se leería «equis». */
const WEEKDAY_LONG = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'] as const

export function KindIcon({ kind, size = 16 }: { kind: WorkoutKind; size?: number }) {
  const p = { size, 'aria-hidden': true as const, strokeWidth: 2.2 }
  if (kind === 'strength') return <Dumbbell {...p} />
  if (kind === 'boxing') return <HandFist {...p} />
  if (kind === 'run') return <Footprints {...p} />
  return <Activity {...p} />
}

function Stat({ label, value, unit, delta }: { label: string; value: string; unit?: string; delta?: string | null }) {
  return (
    <div className="flex min-w-0 flex-col">
      <span className="hud text-[10px] text-muted">{label}</span>
      <span className="font-mono text-[20px] leading-tight font-semibold whitespace-nowrap text-text tabular">
        <CountUp text={value} />
        {unit && <span className="ml-1 text-[11px] text-muted">{unit}</span>}
      </span>
      {delta && <span className="font-mono text-[11px] text-muted tabular">{delta}</span>}
    </div>
  )
}

/** Resumen de la semana actual: tipos, km, minutos, volumen, tira L..D y racha semanal. */
export function WeekHud({
  stats,
  prev,
  streak,
  today,
  onDay,
  label = 'Esta semana',
  onPrev,
  onNext,
  onToday,
}: {
  stats: WeekStats
  /** La semana anterior; si la vista va a medias, solo hasta el mismo día. */
  prev?: WeekStats
  streak: number
  today: ISODate
  /** Pulsar un día (hasta hoy): ver/editar sus sesiones o apuntar una. */
  onDay?: (day: ISODate) => void
  /** "Esta semana", "Semana pasada"… */
  label?: string
  /** Ir a la semana anterior / siguiente (sin onNext = estás en la actual). */
  onPrev?: () => void
  onNext?: () => void
  /** Volver a la semana actual (solo cuando miras una pasada). */
  onToday?: () => void
}) {
  const past = Boolean(onNext)
  const labelText = (
    <>
      <span className="text-accent">//</span> {label}
    </>
  )
  return (
    <section className="panel cut flex flex-col gap-4 p-4" aria-label="Resumen de la semana">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="-my-2 -ml-3 flex items-center">
            {onPrev && (
              <button type="button" aria-label="Semana anterior" onClick={onPrev} className="press flex h-11 w-11 shrink-0 items-center justify-center text-muted">
                <ChevronLeft size={18} aria-hidden />
              </button>
            )}
            {past && onToday ? (
              <button
                type="button"
                onClick={onToday}
                aria-label={`${label}. Volver a esta semana`}
                className="press flex min-h-11 flex-col items-start justify-center text-left"
              >
                <span className="hud text-[11px] text-muted">{labelText}</span>
                <span className="hud text-[9px] text-subtle">toca para volver a hoy</span>
              </button>
            ) : (
              <p className={cx('hud text-[11px] text-muted', !onPrev && 'pl-3')}>{labelText}</p>
            )}
            {onNext && (
              <button type="button" aria-label="Semana siguiente" onClick={onNext} className="press flex h-11 w-11 shrink-0 items-center justify-center text-muted">
                <ChevronRight size={18} aria-hidden />
              </button>
            )}
          </div>
          <p className="font-display text-[36px] leading-none font-bold text-text glow-text tabular">
            <CountUp text={String(stats.total)} />
            <span className="ml-2 font-mono text-[12px] font-normal text-muted">{stats.total === 1 ? 'sesión' : 'sesiones'}</span>
          </p>
        </div>
        <div
          className={cx(
            'cut-sm flex items-center gap-1.5 px-2.5 py-1.5',
            streak > 0 ? 'text-warning' : 'text-subtle',
            // En una semana pasada la racha sigue siendo la de hoy: se atenúa y se rotula "actual".
            past && 'opacity-50',
          )}
          style={{ boxShadow: 'inset 0 0 0 1px currentColor' }}
          role="img"
          aria-label={`Racha${past ? ' actual' : ''}: ${streak} ${streak === 1 ? 'semana' : 'semanas'} seguidas`}
        >
          <Flame size={14} aria-hidden />
          <span className="font-mono text-[13px] font-semibold tabular" aria-hidden>
            {streak}
          </span>
          <span className="hud text-[9px]" aria-hidden>
            {past ? 'actual' : streak === 1 ? 'sem' : 'sems'}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {KINDS.map((k) => (
          <span
            key={k}
            className={cx('cut-sm flex items-center gap-1.5 px-2 py-1 font-mono text-[11px]', stats.byKind[k] ? '' : 'opacity-40')}
            style={{ boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${KIND_COLOR[k]} 45%, transparent)` }}
          >
            <span style={{ color: KIND_COLOR[k] }}>
              <KindIcon kind={k} size={12} />
            </span>
            {KIND_LABEL[k]} <span className="font-semibold tabular">{stats.byKind[k]}</span>
          </span>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Stat label="Km" value={formatKm(stats.km)} delta={prev && prev.km > 0 ? formatSigned(stats.km - prev.km, 1) : null} />
        <Stat
          label="Tiempo"
          value={stats.minutes < 60 ? String(stats.minutes) : `${Math.floor(stats.minutes / 60)}:${String(stats.minutes % 60).padStart(2, '0')}`}
          unit={stats.minutes < 60 ? 'min' : 'h'}
          delta={prev && prev.minutes > 0 ? `${formatSigned(stats.minutes - prev.minutes)} min` : null}
        />
        <Stat label="Volumen" value={formatInt(stats.volume)} unit="kg" delta={prev && prev.volume > 0 ? formatSigned(stats.volume - prev.volume) : null} />
      </div>
      {prev && prev.total > 0 && (
        <p className="-mt-2 text-[11px] text-muted">
          {stats.week === weekStartOf(today) && weekdayMon0(today) < 6 ? 'Diferencia con la semana pasada a estas alturas.' : 'Diferencia con la semana anterior.'}
        </p>
      )}

      <div className="grid grid-cols-7 gap-1" role="list" aria-label="Sesiones por día">
        {stats.days.map((kinds, i) => {
          const day = addDays(stats.week, i)
          const isToday = day === today
          return (
            <div key={day} role="listitem" className="flex">
              <button
                type="button"
                disabled={!onDay || day > today}
                onClick={() => onDay?.(day)}
                aria-label={`${WEEKDAY_LONG[i]}: ${kinds.length ? kinds.map((k) => KIND_LABEL[k]).join(', ') : 'descanso'}${
                  onDay && day <= today ? (kinds.length ? '. Ver o editar' : '. Apuntar sesión') : ''
                }`}
                className={cx(
                  'press flex h-14 w-full flex-col items-center justify-between bg-surface-2 py-1.5 enabled:hover:bg-border/60 disabled:cursor-default',
                  isToday && 'shadow-[inset_0_0_0_1px_var(--color-accent)]',
                )}
              >
                <span className={cx('hud text-[10px]', isToday ? 'text-accent' : day > today ? 'text-subtle/60' : 'text-muted')}>
                  {WEEKDAY_SHORT[i]}
                </span>
                <span className="flex flex-wrap justify-center gap-0.5 px-0.5">
                  {kinds.slice(0, 4).map((k, j) => (
                    <span key={j} className="h-2 w-2" style={{ background: KIND_COLOR[k], boxShadow: `0 0 6px ${KIND_COLOR[k]}` }} />
                  ))}
                </span>
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}

type Metric = 'minutes' | 'sessions' | 'km' | 'volume'
const METRICS: { value: Metric; label: string }[] = [
  { value: 'minutes', label: 'Tiempo' },
  { value: 'sessions', label: 'Sesiones' },
  { value: 'km', label: 'Km' },
  { value: 'volume', label: 'Kilos' },
]
const METRIC_NAME: Record<Metric, string> = { minutes: 'entrenados', sessions: 'en total', km: 'corridos', volume: 'levantados' }
const RANGES = [8, 26] as const

/**
 * Una magnitud cada vez (tiempo, sesiones, km o kilos): dos escalas en el mismo dibujo no se pueden comparar. Tiempo y
 * sesiones van apilados por deporte. Tocar una semana la abre en el diario.
 */
export function WeeksChart({ points, selected, onWeek }: { points: WeekPoint[]; selected?: ISODate; onWeek?: (week: ISODate) => void }) {
  const [metric, setMetric] = useState<Metric>('minutes')
  const [range, setRange] = useState<number>(RANGES[0])
  // Las semanas anteriores al primer entreno apuntado no son semanas a cero: ni se pintan ni bajan la media.
  const start = points.findIndex((p) => p.sessions > 0)
  const known = points.slice(Math.min(Math.max(0, start), Math.max(0, points.length - RANGES[0])))
  const shown = known.slice(-range)
  const last = points[points.length - 1]?.week
  const short = (w: string) => `${Number(w.slice(8))}/${Number(w.slice(5, 7))}`
  const sessions = (n: number) => `${n} ${n === 1 ? 'sesión' : 'sesiones'}`
  /** Tiempo en horas: así las marcas del eje caen en horas redondas. */
  const ofKind = (p: WeekPoint, k: WorkoutKind) => (metric === 'minutes' ? p.kinds[k].minutes / 60 : p.kinds[k].sessions)
  const valueOf = (p: WeekPoint) => (metric === 'minutes' ? KINDS.reduce((a, k) => a + ofKind(p, k), 0) : p[metric])
  const fmt = (v: number) => (metric === 'minutes' ? formatDuration(Math.round(v * 60)) : metric === 'km' ? `${formatKm(v)} km` : metric === 'volume' ? `${formatInt(Math.round(v))} kg` : formatNum(v, v % 1 ? 1 : 0))
  // La semana en curso va a medias: no entra en la media.
  const past = shown.slice(0, -1).filter((p) => start >= 0 && p.week >= points[start].week).map(valueOf)
  const active = past.filter((v) => v > 0)
  const avg = active.length >= 3 ? past.reduce((a, v) => a + v, 0) / past.length : null
  const stacked = metric === 'minutes' || metric === 'sessions'
  const every = shown.length > 8 ? 5 : 1
  return (
    <section className="panel cut flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="hud text-[11px] text-muted">
          <span className="text-accent">//</span> Por semanas
        </h2>
        <div className="-my-2 flex" role="group" aria-label="Semanas que se ven">
          {RANGES.filter((_, i) => i === 0 || known.length > RANGES[0]).map((r) => (
            <button key={r} type="button" aria-pressed={range === r} onClick={() => setRange(r)} className={cx('press hud min-h-11 px-2 text-[10px]', range === r ? 'text-accent' : 'text-muted')}>
              {r} sem
            </button>
          ))}
        </div>
      </div>
      <Segmented<Metric> label="Qué comparar" value={metric} options={METRICS} onChange={setMetric} />
      <BarChart
        name={METRIC_NAME[metric]}
        label={`${METRICS.find((m) => m.value === metric)!.label} de las últimas ${shown.length} semanas`}
        height={124}
        floor={{ minutes: 1, sessions: 3, km: 5, volume: 1000 }[metric]}
        fmt={fmt}
        fmtTick={(v) => (metric === 'minutes' ? `${formatNum(v, v % 1 ? 1 : 0)} h` : metric === 'volume' ? `${formatNum(v / 1000, v % 1000 ? 1 : 0)} t` : formatNum(v))}
        color={metric === 'km' ? KIND_COLOR.run : KIND_COLOR.strength}
        refs={avg !== null ? [{ y: avg }] : []}
        onPick={onWeek}
        bars={shown.map((p, i) => ({
          key: p.week,
          title: p.week === last ? 'Semana en curso' : `Semana del ${p.week.slice(8)}/${p.week.slice(5, 7)}`,
          value: valueOf(p),
          strong: p.week === (selected ?? last),
          tick: (shown.length - 1 - i) % every === 0 ? short(p.week) : undefined,
          parts: stacked ? KINDS.map((k) => ({ key: k, label: KIND_LABEL[k].toLowerCase(), value: ofKind(p, k), color: KIND_COLOR[k] })) : undefined,
          extra: metric === 'sessions' ? [] : [{ label: '', value: sessions(p.sessions) }],
        }))}
      />
      {stacked && (
        <ShareBar
          label="Reparto por deporte"
          items={KINDS.map((k) => {
            const v = shown.reduce((a, p) => a + ofKind(p, k), 0)
            return { key: k, label: KIND_LABEL[k], value: v, color: KIND_COLOR[k], detail: fmt(v) }
          }).filter((x) => x.value > 0)}
        />
      )}
      <p className="text-[11px] text-muted">
        {avg !== null && `- - Media: ${fmt(avg)} por semana. `}
        {onWeek && 'Toca una semana para ver sus sesiones.'}
      </p>
    </section>
  )
}

/** Constancia: cada día de los últimos meses, más encendido cuanto más entrenaste. */
export function TrainingCalendar({ workouts, today, onDay }: { workouts: readonly Workout[]; today: ISODate; onDay: (day: ISODate) => void }) {
  const days = useMemo(() => dailyMinutes(workouts, today, 16 * 7 + weekdayMon0(today) + 1), [workouts, today])
  const by = useMemo(() => new Map(days.map((d) => [d.date, d])), [days])
  const known = days.filter((d) => d.value !== null)
  const trained = known.filter((d) => d.items.length).length
  if (!trained) return null
  return (
    <section className="panel cut flex flex-col gap-3 p-4">
      <h2 className="hud text-[11px] text-muted">
        <span className="text-accent">//</span> Constancia
      </h2>
      <CalendarHeat
        days={days}
        label="Calendario de entrenos"
        text={(date) => {
          const d = by.get(date)
          if (!d || d.value === null) return 'aún sin registros'
          if (!d.items.length) return 'descanso'
          return `${d.items.map((w) => w.title || KIND_LABEL[w.kind]).join(' + ')}${d.value ? `, ${formatDuration(d.value)}` : ''}`
        }}
        idle={`${trained} de ${known.length} días con entreno, ${formatNum((trained / known.length) * 7, 1)} por semana. Toca un día para abrirlo.`}
        onPick={onDay}
      />
    </section>
  )
}

export function WorkoutCard({ w, onOpen }: { w: Workout; onOpen: (w: Workout) => void }) {
  const color = KIND_COLOR[w.kind]
  const metrics = workoutMetrics(w)
  return (
    <button
      type="button"
      onClick={() => onOpen(w)}
      // hover con «!»: .panel es CSS sin capa y ganaría a la utilidad.
      className="press panel cut-sm flex w-full items-center gap-3 py-3 pr-4 pl-3 text-left hover:bg-surface-2!"
      aria-label={`${w.title || KIND_LABEL[w.kind]}, ${sessionWhen(w.started_at)}${metrics ? ', ' + metrics : ''}`}
    >
      <span aria-hidden className="w-[3px] self-stretch" style={{ background: color, boxShadow: `0 0 8px ${color}` }} />
      <span
        className="cut-sm flex h-9 w-9 shrink-0 items-center justify-center"
        style={{ color, background: `color-mix(in srgb, ${color} 12%, transparent)` }}
      >
        <KindIcon kind={w.kind} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center gap-2">
          <span className="truncate text-[15px] text-text">{w.title || KIND_LABEL[w.kind]}</span>
          <SourceBadge source={w.source} />
        </span>
        <span className="truncate font-mono text-[12px] text-muted">{metrics || '—'}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-0.5">
        <span className="hud text-[10px]" style={{ color }}>
          {sessionWhen(w.started_at)}
        </span>
        {w.rpe !== null && <span className="font-mono text-[11px] text-subtle">RPE {w.rpe}</span>}
      </span>
    </button>
  )
}

/** Etiqueta de procedencia de un entreno importado. */
export function SourceBadge({ source }: { source: Workout['source'] }) {
  if (source === 'manual') return null
  return (
    <span className="hud shrink-0 text-[9px] text-accent" title={source === 'garmin' ? 'Importado de Garmin Connect' : 'Importado de Strava'}>
      {source === 'garmin' ? 'vía Garmin' : 'vía Strava'}
    </span>
  )
}

const EXPIRY_OPTIONS = [
  { days: 365, label: '1 año' },
  { days: 180, label: '180 días' },
  { days: 90, label: '90 días' },
  { days: 30, label: '30 días' },
] as const

/** Formulario para pegar la clave personal de Garmin (alta o renovación). La clave nunca se vuelve a mostrar. */
export function GarminConnectForm({ renewing, onDone }: { renewing?: boolean; onDone?: () => void }) {
  const connect = useConnectGarmin()
  const [key, setKey] = useState('')
  const [days, setDays] = useState<number>(365)
  /** Clave guardada sin poder comprobarla (Garmin no da tokens al servidor): se avisa antes de cerrar. */
  const [unverified, setUnverified] = useState(false)

  function submit(e: FormEvent) {
    e.preventDefault()
    const apiKey = key.trim()
    if (!apiKey) return
    const expiresAt = new Date(Date.now() + days * 86_400_000).toISOString()
    connect.mutate(
      { apiKey, expiresAt },
      {
        onSuccess: (r) => {
          setKey('')
          if (r.verified === false) setUnverified(true)
          else onDone?.()
        },
      },
    )
  }

  if (unverified)
    return (
      <div className="panel cut flex flex-col gap-3 p-4" role="status" aria-label="Clave de Garmin guardada">
        <p className="hud text-[11px] text-muted">
          <span className="text-accent">//</span> Clave guardada
        </p>
        <p className="text-[14px] text-text">
          Garmin no deja a LifeDeck comprobar la clave desde su servidor, así que se ha guardado sin comprobar. El token de
          acceso lo piden tu PC o tu iPhone.
        </p>
        <p className="text-[13px] text-muted">
          Pon la misma clave también en ellos: en el PC con <code className="font-mono text-accent">agent\garmin-key.ps1</code> y en el
          iPhone ejecutando «LifeDeck Garmin» en Scriptable (Ajustes › Relevo de Garmin). Si la clave estuviera mal, lo dirán ellos.
        </p>
        <Button onClick={() => onDone?.()}>Entendido</Button>
      </div>
    )

  return (
    <form onSubmit={submit} className="panel cut flex flex-col gap-4 p-4" aria-label="Conectar Garmin">
      <div>
        <p className="hud text-[11px] text-muted">
          <span className="text-accent">//</span> {renewing ? 'Renovar clave de Garmin' : 'Conecta Garmin Connect'}
        </p>
        <p className="mt-1 text-[14px] text-text">
          {renewing
            ? 'Crea una clave nueva en Garmin Connect y pégala aquí: sustituye a la anterior.'
            : 'Tus actividades del reloj (carreras, fuerza, boxeo…) entrarán solas, con todo tu historial.'}
        </p>
      </div>
      <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-[13px] leading-snug text-muted marker:font-mono marker:text-accent">
        <li>
          Abre{' '}
          <a href="https://connect.garmin.com" target="_blank" rel="noreferrer" className="text-accent underline">
            connect.garmin.com
          </a>{' '}
          en el navegador e inicia sesión.
        </li>
        <li>Ve a la página «Personal API Key» de tu perfil.</li>
        <li>Pulsa «Create Key» y acepta los términos.</li>
        <li>Elige la caducidad (recomendado: 1 año).</li>
        <li>Copia la clave: Garmin solo la enseña una vez.</li>
        <li>Pégala aquí abajo y elige la misma caducidad.</li>
      </ol>
      <Input
        label="Clave personal de Garmin"
        type="password"
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        value={key}
        onChange={(e) => setKey(e.target.value)}
        placeholder="Pega la clave"
      />
      <Field label="Caducidad">
        <select
          aria-label="Caducidad de la clave"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          className="min-h-12 w-full bg-surface-2 px-3 text-text shadow-[inset_0_0_0_1px_var(--color-border)] outline-none focus:shadow-[inset_0_0_0_1px_var(--color-accent),var(--glow)]"
        >
          {EXPIRY_OPTIONS.map((o) => (
            <option key={o.days} value={o.days}>
              {o.label}
            </option>
          ))}
        </select>
      </Field>
      <Button type="submit" disabled={connect.isPending || !key.trim()}>
        {connect.isPending ? 'Guardando clave…' : 'Conectar'}
      </Button>
      {connect.isError && (
        <p role="alert" className="text-[13px] text-danger">
          {garminErrorText(connect.error)}
        </p>
      )}
      <p className="text-[12px] text-subtle">
        La clave se guarda cifrada en el servidor y no se vuelve a mostrar. Te avisaremos antes de que caduque. Si renuevas la
        clave, cámbiala también en tu PC y tu iPhone (Ajustes › Relevo de Garmin).
      </p>
    </form>
  )
}

/** Panel de Garmin: formulario de conexión o estado + sincronizar + renovar + desconectar. */
export function GarminPanel({
  status,
  syncing,
  progress,
  syncError,
  lastResult,
  onSync,
  renewing,
  setRenewing,
}: {
  status: GarminStatus
  syncing: boolean
  progress: number
  syncError: unknown
  lastResult: string | null
  onSync: () => void
  renewing: boolean
  setRenewing: (v: boolean) => void
}) {
  const dis = useDisconnectGarmin()
  if (!status.connected) return <GarminConnectForm />
  const expired = keyReminder(status)?.kind === 'expired'
  const days = keyDaysLeft(status.key_expires_at)
  const backfilling = syncing && !status.backfill_done
  return (
    <div className="flex flex-col gap-3">
      <section className="panel cut-sm flex flex-col gap-2 px-4 py-3" aria-label="Garmin">
        <div className="flex items-center gap-3">
          <span
            className={cx('h-2 w-2 shrink-0', expired ? 'bg-danger' : 'bg-success')}
            style={{ boxShadow: `0 0 8px var(--color-${expired ? 'danger' : 'success'})` }}
            aria-hidden
          />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[14px] text-text">Garmin{status.display_name ? ` · ${status.display_name}` : ''}</span>
            <span className="hud text-[10px] text-muted" aria-live="polite">
              {backfilling
                ? `Importando histórico… ${formatInt(progress)} actividades`
                : syncing
                  ? 'Sincronizando…'
                  : `Última sync: ${relativeAgo(status.last_sync_at)}`}
            </span>
          </span>
          <Button
            variant="tinted"
            className="min-h-11 px-3 text-[11px]"
            onClick={onSync}
            disabled={syncing || expired}
          >
            <RefreshCw size={14} className={syncing ? 'animate-spin' : undefined} aria-hidden /> Sincronizar
          </Button>
        </div>
        {lastResult && !syncError && (
          <p role="status" className="text-[12px] text-success">
            {lastResult}
          </p>
        )}
        {Boolean(syncError) && (
          <p role="alert" className="text-[12px] text-danger">
            {garminErrorText(syncError)}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-4">
          {days !== null && !expired && (
            <span className="hud text-[10px] text-subtle">
              Clave: caduca en {days} {days === 1 ? 'día' : 'días'}
            </span>
          )}
          {!expired && (
            <button type="button" aria-expanded={renewing} onClick={() => setRenewing(!renewing)} className="press hud min-h-11 text-[10px] text-accent">
              {renewing ? 'Cancelar' : 'Cambiar clave'}
            </button>
          )}
          <button
            type="button"
            disabled={dis.isPending}
            onClick={() => confirm('¿Desconectar Garmin? Los entrenos ya importados se quedan.') && dis.mutate()}
            className="press hud min-h-11 text-[10px] text-subtle disabled:opacity-40"
          >
            {dis.isPending ? 'Desconectando…' : 'Desconectar Garmin'}
          </button>
        </div>
      </section>
      {(renewing || expired) && <GarminConnectForm renewing onDone={() => setRenewing(false)} />}
    </div>
  )
}
