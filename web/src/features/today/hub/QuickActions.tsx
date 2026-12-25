import { useMemo, useState, type ComponentType, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import './hub.css'
import { Sheet, cx } from '../../../components/ui'
import {
  IconCalendarPlus,
  IconCheckSq,
  IconCred,
  IconDumbbell,
  IconMoon,
  IconPulse,
  IconSun,
} from '../../../components/hudIcons'
import { addDays } from '../../../lib/dates'
import { playSfx } from '../../../lib/sfx'
import type { ISODate } from '../../../types/db'
import { useGcalEvents, useGcalStatus } from '../../calendar/api'
import { EventSheet } from '../../calendar/EventSheet'
import { useFinanceCategories, useFinanceSnapshots } from '../../finance/api'
import { EntrySheet } from '../../finance/EntrySheet'
import { formatEur, monthOf, pickSnapshot, readSummary } from '../../finance/logic'
import { CaptureBar } from '../../capture/CaptureBar'
import { IntakeQuickRow } from '../../intake/HubRow'
import { JournalCheckIn } from '../../journal/JournalCheckIn'
import { useJournal } from '../../journal/api'
import { moodDef } from '../../journal/mood'
import { useLogBed, useLogWake, useSleepLogs } from '../../sleep/api'
import { bedDateFor, durationMin, primaryAction, timeOf } from '../../sleep/compute'
import { minutesToHHMM, useTonightBed } from '../../sleep/tonight'
import { useWorkouts } from '../../training/api'
import { exerciseSuggestions, weekStats } from '../../training/logic'
import { WorkoutSheet } from '../../training/WorkoutSheet'
import { compactDuration, eventsOn, weekRange } from './logic'
import { useNow } from './useNow'

type IconProps = { size?: number; active?: boolean }
type Open = { kind: 'workout' | 'entry' | 'event' | 'mood'; n: number } | null

const NONE = '--'

function Tile({
  icon: Icon,
  label,
  meta,
  hot = false,
  onClick,
  ariaLabel,
}: {
  icon: ComponentType<IconProps>
  label: string
  meta: ReactNode
  hot?: boolean
  onClick: () => void
  ariaLabel?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      className={cx('hub-tile panel cut-sm press glitch-tap', hot && 'edge-on text-accent')}
    >
      <Icon size={22} active={hot} />
      <span className="hub-tile__meta readout-k tabular-nums">{meta}</span>
      <span className="hub-tile__label hud glitch-label">{label}</span>
    </button>
  )
}

/** 01 · Acciones: seis atajos para registrar sin salir de Hoy (cada uno gestiona su propia hoja) y consumo a un toque. */
export function QuickActions({ today, habitCount, onNewHabit }: { today: ISODate; habitCount: number | null; onNewHabit: () => void }) {
  const navigate = useNavigate()
  const now = useNow()
  const [open, setOpen] = useState<Open>(null)
  const show = (kind: NonNullable<Open>['kind']) => setOpen({ kind, n: Date.now() })
  const close = () => setOpen(null)

  // A1 · Sueño (misma lógica que SleepCard).
  const sleep = useSleepLogs({ from: addDays(today, -1), to: addDays(today, 1) })
  const logWake = useLogWake()
  const logBed = useLogBed()
  const byDate = useMemo(() => new Map((sleep.data ?? []).map((l) => [l.date, l])), [sleep.data])
  const todayLog = byDate.get(today)
  const bedLog = byDate.get(bedDateFor(now))
  // Sin las noches cargadas no se sabe si la hora ya está puesta: el botón lleva a Sueño en vez de pisarla.
  const primary = sleep.data ? primaryAction(now, { wakeLogged: Boolean(todayLog?.wake_at), bedLogged: Boolean(bedLog?.bed_at) }) : null
  const lastNight = durationMin(todayLog?.bed_at, todayLog?.wake_at)
  const sleepMeta = !sleep.data
    ? NONE
    : lastNight !== null
      ? compactDuration(lastNight)
      : todayLog?.wake_at
        ? `✓ ${timeOf(todayLog.wake_at)}`
        : NONE
  // Por la tarde, sin haberte acostado: la hora de esta noche (adelantada si hay deuda o entreno duro).
  const tonight = useTonightBed(now, today)
  const bedMeta = primary === 'bed' && tonight ? minutesToHHMM(tonight.bedMin) : null
  const onSleep = () => {
    if (primary === 'wake') {
      logWake.mutate()
      playSfx('success')
    } else if (primary === 'bed') {
      logBed.mutate()
      playSfx('success')
    } else navigate('/sleep')
  }

  // A2 · Entreno.
  const workouts = useWorkouts()
  const week = workouts.data ? weekStats(workouts.data, today) : null

  // A3 · Gasto del mes (resumen de PersAcc).
  const snapshots = useFinanceSnapshots()
  const categories = useFinanceCategories()
  const month = snapshots.data ? pickSnapshot(snapshots.data, monthOf(today)) : null
  const spentMeta = !snapshots.data ? NONE : month ? formatEur(readSummary(month.data).gastos, false) : NONE

  // A4 · Evento (Google Calendar); sin conexión lleva a Agenda.
  const gcal = useGcalStatus()
  const connected = Boolean(gcal.data?.configured && gcal.data.connected)
  const range = weekRange(today)
  const events = useGcalEvents(range.from, range.to, connected)
  const eventMeta = gcal.isPending ? NONE : !connected ? 'OFF' : events.data ? `${eventsOn(events.data, today)} HOY` : NONE

  // A5 · Ánimo de hoy.
  const journal = useJournal({ from: today, to: today })
  const mood = journal.data?.find((e) => e.date === today)?.mood
  const moodMeta = mood ? moodDef(mood).label : NONE

  return (
    <section aria-labelledby="hub-actions">
      <h2 id="hub-actions" className="sec">
        <span className="sec-idx">01</span>Acciones
      </h2>
      <div className="grid grid-cols-3 gap-2">
        <Tile
          icon={primary === 'wake' ? IconSun : IconMoon}
          label={primary === 'wake' ? 'LEVANTADO' : primary === 'bed' ? 'A DORMIR' : 'SUEÑO'}
          ariaLabel={
            primary === 'wake' ? 'Registrar que me he levantado' : primary === 'bed' ? 'Registrar que me voy a dormir' : 'Ver sueño'
          }
          meta={bedMeta ?? sleepMeta}
          hot={primary !== null}
          onClick={onSleep}
        />
        <Tile
          icon={IconDumbbell}
          label="+ ENTRENO"
          ariaLabel="Nuevo entreno"
          meta={week ? `${week.total}/SEM` : NONE}
          onClick={() => show('workout')}
        />
        <Tile icon={IconCred} label="+ GASTO" ariaLabel="Nuevo gasto" meta={spentMeta} onClick={() => show('entry')} />
        <Tile
          icon={IconCalendarPlus}
          label="+ EVENTO"
          ariaLabel={connected ? 'Nuevo evento' : 'Abrir agenda'}
          meta={eventMeta}
          onClick={() => (connected ? show('event') : navigate('/calendar'))}
        />
        <Tile icon={IconPulse} label="ÁNIMO" ariaLabel="Check-in de ánimo" meta={moodMeta} onClick={() => show('mood')} />
        <Tile
          icon={IconCheckSq}
          label="+ HÁBITO"
          ariaLabel="Nuevo hábito"
          meta={habitCount === null ? NONE : String(habitCount)}
          onClick={onNewHabit}
        />
      </div>
      <CaptureBar today={today} />
      <IntakeQuickRow today={today} />

      {open?.kind === 'workout' && (
        <WorkoutSheet
          key={open.n}
          open
          workout={null}
          day={null}
          suggestions={exerciseSuggestions(workouts.data ?? [])}
          onClose={close}
        />
      )}
      {open?.kind === 'entry' && <EntrySheet key={open.n} open entry={null} categories={categories.data ?? []} onClose={close} />}
      {open?.kind === 'event' && <EventSheet key={open.n} open event={null} date={today} onClose={close} />}
      {open?.kind === 'mood' && (
        <Sheet open onClose={close} title="Check-in">
          <JournalCheckIn key={open.n} initialDate={today} />
        </Sheet>
      )}
    </section>
  )
}
