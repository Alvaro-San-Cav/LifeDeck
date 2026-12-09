import { useMemo, type ReactNode } from 'react'
import { cx } from '../../../components/ui'
import { IconCalendar, IconDumbbell, IconLedger, IconMoon, IconReticle } from '../../../components/hudIcons'
import { addDays, daysBetween, weekdayMon0 } from '../../../lib/dates'
import type { ISODate } from '../../../types/db'
import { useGcalEvents, useGcalStatus } from '../../calendar/api'
import { agendaSummary } from '../../calendar/agenda'
import { eventColor } from '../../calendar/logic'
import { useTasks } from '../../calendar/tasks'
import { useFinanceSnapshots } from '../../finance/api'
import { formatEur, monthOf, pickSnapshot, readSummary } from '../../finance/logic'
import { useProgressGoals } from '../../progress/api'
import { goalsSummary } from '../../progress/compute'
import { useSleepLogs, useSleepSettings } from '../../sleep/api'
import { dateRange, formatDeviation, nightDurationMin, timeOf, wakeDeviationMin } from '../../sleep/compute'
import { sleepTip } from '../../sleep/tips'
import { DEFAULT_SLEEP_SETTINGS } from '../../sleep/types'
import { useWorkouts } from '../../training/api'
import { KIND_COLOR, formatDuration, formatKm, weekStats, weeklyStreak } from '../../training/logic'
import { compactDuration, monthTag, nextEvent, rateTag, shares, weekRange } from './logic'
import { useNow } from './useNow'
import { Body, Weather } from './Vitals'
import { Module } from './Module'
import { stateOf, TONE } from './moduleState'

// ---------- A · Agenda ----------

function Agenda({ today, now }: { today: ISODate; now: Date }) {
  const status = useGcalStatus()
  const connected = Boolean(status.data?.configured && status.data.connected)
  const range = weekRange(today)
  const events = useGcalEvents(range.from, range.to, connected)
  const next = useMemo(() => (events.data ? nextEvent(events.data, now, today) : null), [events.data, now, today])
  const tasks = useTasks()
  const sum = useMemo(() => (tasks.data ? agendaSummary(tasks.data, today) : null), [tasks.data, today])
  const taskLine = sum
    ? [sum.today ? `${sum.today} ${sum.today === 1 ? 'TAREA' : 'TAREAS'} HOY` : sum.doneToday ? 'TAREAS DE HOY HECHAS' : null, sum.overdue ? `${sum.overdue} ${sum.overdue === 1 ? 'VENCIDA' : 'VENCIDAS'}` : null]
        .filter(Boolean)
        .join(' · ')
    : ''
  const state = status.isError ? 'error' : status.isPending ? 'loading' : connected ? stateOf(events) : 'ready'

  return (
    <Module
      to="/calendar"
      icon={IconCalendar}
      title="Agenda"
      state={state}
      onRetry={() => {
        void status.refetch()
        if (connected) void events.refetch()
      }}
    >
      {!connected || !next ? (
        <span className="flex flex-col gap-1">
          <span className={cx('readout-k', sum?.overdue ? 'text-danger' : undefined)}>{taskLine || 'SIN TAREAS PENDIENTES'}</span>
          {connected && <span className="readout-k">SIN EVENTOS · 7 DÍAS</span>}
        </span>
      ) : (
        <span className="flex items-stretch gap-2.5">
          <span aria-hidden className="w-[3px] shrink-0" style={{ background: eventColor(next.event) }} />
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="truncate text-[15px] font-medium">{next.event.title}</span>
            <span className="flex items-baseline gap-2">
              <span className="readout-v is-live">{next.when}</span>
              {next.moreToday > 0 && <span className="readout-k">+{next.moreToday} HOY</span>}
            </span>
            {taskLine && <span className={cx('readout-k truncate', sum?.overdue ? 'text-danger' : undefined)}>{taskLine}</span>}
          </span>
        </span>
      )}
    </Module>
  )
}

// ---------- B · Entreno ----------

function Training({ today }: { today: ISODate }) {
  const q = useWorkouts()
  const week = q.data ? weekStats(q.data, today) : null
  const streak = q.data ? weeklyStreak(q.data, today) : 0
  const todayIdx = weekdayMon0(today)
  return (
    <Module to="/training" icon={IconDumbbell} title="Entreno" state={stateOf(q)} onRetry={() => void q.refetch()} height="h-[118px]">
      {week && (
        <>
          <span className="readout-v block">{week.total} SES</span>
          <span className="readout-k mt-1 block truncate">
            {formatKm(week.km)} KM · {formatDuration(week.minutes)}
          </span>
          <span className="mt-2 flex gap-1" role="img" aria-label={`Sesiones por día, de lunes a domingo: ${week.days.map((k) => k.length).join(', ')}`}>
            {week.days.map((kinds, i) => (
              <span
                key={i}
                aria-hidden
                className={cx('cut-sm h-2 w-2', !kinds.length && 'bg-surface-2', i === todayIdx && 'outline outline-1 outline-accent')}
                style={kinds.length ? { background: KIND_COLOR[kinds[0]] } : undefined}
              />
            ))}
          </span>
          <span className="readout-k mt-2 block">RACHA {streak} SEM</span>
        </>
      )}
    </Module>
  )
}

// ---------- C · Finanzas ----------

function Finance({ today }: { today: ISODate }) {
  const q = useFinanceSnapshots()
  const month = monthOf(today)
  const snap = q.data ? pickSnapshot(q.data, month) : null
  const s = snap ? readSummary(snap.data) : null
  return (
    <Module to="/finance" icon={IconLedger} title="Finanzas" state={stateOf(q)} onRetry={() => void q.refetch()} height="h-[118px]">
      {!s ? (
        <span className="readout-k">SIN DATOS DEL MES</span>
      ) : (
        <span className="flex flex-col gap-2">
          <span className="flex flex-col gap-1">
            <span className="readout-k">GASTO {monthTag(snap?.month ?? month)}</span>
            <span className="readout-v truncate">{formatEur(s.gastos, false)}</span>
          </span>
          <span className="flex flex-col gap-1">
            <span className="readout-k">AHORRO</span>
            <span className={cx('readout-v', s.tasa !== null && s.tasa < 0 && 'text-warning')}>
              {rateTag(s.tasa)}
            </span>
          </span>
        </span>
      )}
    </Module>
  )
}

// ---------- D · Sueño ----------

const NINE_HOURS = 9 * 60

function Sleep({ today }: { today: ISODate }) {
  const from = addDays(today, -6)
  // 30 noches para tu base personal (recomendación); las barras usan las últimas 7.
  const q = useSleepLogs({ from: addDays(today, -29), to: today })
  const settings = useSleepSettings().data ?? DEFAULT_SLEEP_SETTINGS
  const byDate = useMemo(() => new Map((q.data ?? []).map((l) => [l.date, l])), [q.data])
  // La fila de hoy es la noche que acaba hoy; si aún está vacía (sin levantarte / sin sync de Garmin),
  // se enseña la última noche con datos.
  const hasData = (d: ISODate) => {
    const l = byDate.get(d)
    return !!l && (nightDurationMin(l) !== null || !!l.bed_at || !!l.wake_at)
  }
  const shownDate = [...dateRange(from, today)].reverse().find((d) => {
    const l = byDate.get(d)
    return !!l && nightDurationMin(l) !== null
  }) ?? (hasData(today) ? today : undefined)
  const log = shownDate ? byDate.get(shownDate) : undefined
  const duration = nightDurationMin(log)
  const when = !shownDate ? null : shownDate === today ? 'ANOCHE' : shownDate === addDays(today, -1) ? 'ANTEANOCHE' : `HACE ${daysBetween(shownDate, today)} D`
  const deviation = formatDeviation(wakeDeviationMin(log?.wake_at, settings.target_wake))
  const score = log?.garmin?.score
  const tip = q.data ? sleepTip(log, q.data, settings) : null
  return (
    <Module to="/sleep" icon={IconMoon} title="Sueño" state={stateOf(q)} onRetry={() => void q.refetch()}>
      <span className="flex items-end gap-3">
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          {when && <span className="readout-k">{when}</span>}
          <span className="readout-v">
            {timeOf(log?.bed_at) || '--:--'} <span className="text-subtle">→</span> {timeOf(log?.wake_at) || '--:--'}
          </span>
          <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="readout-k">{compactDuration(duration)}</span>
            {deviation && <span className={cx('readout-k', TONE[deviation.tone])}>{deviation.text}</span>}
            {score != null && <span className="readout-k text-accent">GARMIN {score}</span>}
          </span>
        </span>
        <span aria-hidden className="flex h-8 items-end gap-[3px]">
          {dateRange(from, today).map((d) => {
            const l = byDate.get(d)
            const min = nightDurationMin(l)
            const h = min === null ? 0.06 : Math.max(0.06, Math.min(1, min / NINE_HOURS))
            return (
              <span
                key={d}
                className={cx('w-[3px]', min === null ? 'bg-surface-2' : d === shownDate ? 'bg-accent' : 'bg-muted')}
                style={{ height: `${Math.round(h * 100)}%` }}
              />
            )
          })}
        </span>
      </span>
      {tip && (
        <span className="mt-2 flex flex-col gap-0.5">
          <span className={cx('text-[12px] leading-snug', TONE[tip.tone])}>{tip.text}</span>
          <span className="text-[10.5px] leading-snug text-subtle">{tip.why}</span>
        </span>
      )}
    </Module>
  )
}

// ---------- E · Metas ----------

function Goals({ today }: { today: ISODate }) {
  const q = useProgressGoals()
  const g = useMemo(() => (q.data ? goalsSummary(q.data, today) : null), [q.data, today])
  const [onTrack, behind, rest] = g ? shares([g.onTrack, g.behind, g.noDeadline]) : [0, 0, 0]
  return (
    <Module to="/goals" icon={IconReticle} title="Metas" state={stateOf(q)} onRetry={() => void q.refetch()}>
      {!g || g.active === 0 ? (
        <span className="readout-k">SIN METAS · crear ›</span>
      ) : (
        <>
          <span className="grid grid-cols-3 gap-2">
            <Readout k="ACTIVAS" v={g.active} />
            <Readout k="EN RITMO" v={g.onTrack} />
            <Readout k="ATRASO" v={g.behind} className={g.behind > 0 ? 'text-warning' : undefined} />
          </span>
          <span aria-hidden className="mt-2.5 flex h-1.5 overflow-hidden bg-surface-2">
            <span className="bg-success" style={{ width: `${onTrack * 100}%` }} />
            <span className="bg-warning" style={{ width: `${behind * 100}%` }} />
            <span className="bg-subtle" style={{ width: `${rest * 100}%` }} />
          </span>
        </>
      )}
    </Module>
  )
}

function Readout({ k, v, className }: { k: string; v: ReactNode; className?: string }) {
  return (
    <span className="flex flex-col gap-1">
      <span className="readout-k">{k}</span>
      <span className={cx('readout-v', className)}>{v}</span>
    </span>
  )
}

/** 03 · Telemetría: resumen de cada área; cada módulo carga por su cuenta y enlaza a su página. */
export function Telemetry({ today }: { today: ISODate }) {
  const now = useNow()
  return (
    <section aria-labelledby="hub-telemetry">
      <h2 id="hub-telemetry" className="sec">
        <span className="sec-idx">03</span>Telemetría
      </h2>
      <div className="flex flex-col gap-3">
        <Agenda today={today} now={now} />
        <div className="grid grid-cols-2 gap-3">
          <Training today={today} />
          <Finance today={today} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Body today={today} />
          <Weather today={today} now={now} />
        </div>
        <Sleep today={today} />
        <Goals today={today} />
      </div>
    </section>
  )
}
