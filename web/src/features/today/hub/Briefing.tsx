// Tarjeta «Parte del día» en Inicio: sueño, recuperación, suplementos pendientes, agenda, tiempo y a quién escribir.
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Briefcase, CalendarDays, CloudSun, HeartPulse, MessageCircle, Moon, Pill, type LucideIcon } from 'lucide-react'
import { Card, cx } from '../../../components/ui'
import { addDays } from '../../../lib/dates'
import { useGcalEvents, useGcalStatus } from '../../calendar/api'
import { useWorkDay } from '../../calendar/workApi'
import { useHabits } from '../../habits/api'
import { useIntake } from '../../intake/api'
import { supplementStatus } from '../../intake/logic'
import { trackedSupplements, useHiddenIntake } from '../../intake/hidden'
import { useContacts } from '../../contacts/api'
import { due } from '../../contacts/logic'
import { useSleepLogs, useSleepSettings } from '../../sleep/api'
import { asleepMin } from '../../sleep/regularity'
import { useReadinessToday } from '../../training/BestSlot'
import { useHereCoords, useWeather } from '../../weather/api'
import { nextRain } from '../../weather/meteo'
import { briefing, type BriefKey, type Tone } from './briefingLogic'
import { weekRange } from './logic'
import { useNow } from './useNow'

const ICON: Record<BriefKey, LucideIcon> = {
  sleep: Moon,
  ready: HeartPulse,
  pending: Pill,
  work: Briefcase,
  agenda: CalendarDays,
  weather: CloudSun,
  contact: MessageCircle,
}
/** Días de los últimos 7 con toma para dar un suplemento por habitual. */
const REGULAR_DAYS = 3
const TONE: Record<Tone, string> = { ok: 'text-success', warn: 'text-warning', bad: 'text-danger', neutral: 'text-accent' }

export function Briefing({ today }: { today: string }) {
  const night = useSleepLogs({ from: today, to: today }).data?.find((l) => l.date === today) ?? null
  const settings = useSleepSettings().data
  const gcal = useGcalStatus().data
  // Hoy 00:00 → mañana 00:00 en hora local (los días de cambio de hora duran 23 o 25 h).
  const { from: dayFrom, to: dayTo } = weekRange(today, 1)
  const events = useGcalEvents(dayFrom, dayTo, Boolean(gcal?.connected)).data
  const here = useHereCoords()
  const w = useWeather(here, today, addDays(today, 1), today).data
  const r = useReadinessToday(today)
  const contacts = useContacts().data
  const work = useWorkDay(today)
  const habits = useHabits().data
  const intake = useIntake().data
  const { hidden } = useHiddenIntake()
  // Lo programado que hoy aún no tiene toma: suplementos con objetivo diario (hábitos automáticos) o que tomas
  // de seguido (ayer, o 3 o más de los últimos 7 días). Uno suelto de hace semanas no avisa.
  const pending = useMemo(() => {
    if (!intake) return null
    const goals = (habits ?? []).filter((h) => h.auto === 'supplement' && h.auto_param).map((h) => h.auto_param!)
    return trackedSupplements(supplementStatus(intake, today, 7, goals), hidden)
      .filter((x) => !x.today && (goals.includes(x.kind) || x.streak > 0 || x.daysTaken >= REGULAR_DAYS))
      .map((x) => x.label)
  }, [habits, intake, today, hidden])
  // Reloj vivo: «quedan…», «ahora» y la próxima lluvia avanzan solos, sin esperar a otra consulta.
  const nowDate = useNow()

  const lines = useMemo(() => {
    const now = nowDate.getTime()
    const d = w?.days.find((x) => x.date === today)
    const late = due(contacts ?? [], today)
    return briefing({
      now,
      sleep: night ? { minutes: asleepMin(night), score: night.garmin?.score ?? null, targetHours: settings?.target_hours ?? 8 } : null,
      work: work.configured ? { busy: work.busy, off: work.off } : null,
      pending,
      ready: r?.ok ? { score: r.score, title: r.title, level: r.level } : null,
      events: gcal?.connected
        ? (events ?? []).filter((e) => !e.allDay).map((e) => ({ title: e.title || 'Sin título', start: Date.parse(e.start), end: Date.parse(e.end) }))
        : null,
      weather: d ? { max: d.max, min: d.min, rainAt: w ? (nextRain(w.hours, now, 18)?.t ?? null) : null } : null,
      contact: late[0] ? { name: late[0].contact.name, sinceDays: late[0].sinceDays, more: late.length - 1 } : null,
    })
  }, [nowDate, night, settings, gcal, events, w, r, contacts, work, pending, today])

  if (lines.length < 2) return null
  return (
    <Card className="mb-3 flex flex-col gap-2 p-3.5">
      <span className="readout-k">Parte del día</span>
      <ul className="-my-1 flex flex-col">
        {lines.map((l) => {
          const Icon = ICON[l.key]
          return (
            <li key={l.key}>
              <Link to={l.to} className="press flex min-h-8 items-center gap-2.5 text-[13px]">
                <Icon size={15} className={cx('shrink-0', TONE[l.tone])} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{l.text}</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
