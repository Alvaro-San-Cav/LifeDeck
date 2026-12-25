// «Listo para entrenar» del día que se está viendo en Diario: nota 0-100, consejo y de dónde sale.
import { useMemo } from 'react'
import { cx } from '../../components/ui'
import type { Workout } from '../../types/db'
import { useSleepLogs, useSleepSettings } from '../sleep/api'
import { nightDurationMin } from '../sleep/compute'
import type { GarminDaily } from './health'
import { loadStatus } from './performance'
import { PLAN_LABEL, withPlan } from './plan'
import { readiness, type ReadinessLevel } from './readiness'

const TONE: Record<ReadinessLevel, string> = {
  push: 'text-success',
  normal: 'text-text',
  easy: 'text-warning',
  rest: 'text-danger',
}
const BAR: Record<ReadinessLevel, string> = {
  push: 'bg-success',
  normal: 'bg-accent',
  easy: 'bg-warning',
  rest: 'bg-danger',
}
const barTone = (s: number) => (s >= 75 ? 'bg-success' : s >= 55 ? 'bg-accent' : s >= 35 ? 'bg-warning' : 'bg-danger')

export function ReadinessCard({ rows, date, workouts }: { rows: readonly GarminDaily[]; date: string; workouts: readonly Workout[] }) {
  const logs = useSleepLogs({ from: date, to: date })
  const settings = useSleepSettings()
  const night = logs.data?.find((l) => l.date === date) ?? null
  const target = settings.data?.target_hours ?? 8

  const r = useMemo(() => {
    const minutes = nightDurationMin(night)
    const sleep = { minutes, garminScore: night?.garmin?.score ?? null, targetHours: target }
    const load = loadStatus(workouts, date)
    const base = readiness(rows, date, sleep, { acute: load.acute, ratio: load.ratio })
    return base?.ok ? withPlan(base, workouts, date, load) : base
  }, [rows, date, night, target, workouts])

  if (!r) return null
  if (!r.ok) {
    return (
      <div className="flex flex-col gap-1.5 border-b border-border/60 pb-3">
        <div className="flex items-baseline justify-between gap-2">
          <span className="readout-k">Listo para entrenar</span>
          <span className="font-mono text-[11px] tabular-nums text-subtle">
            {r.have}/{r.need} días
          </span>
        </div>
        <div className="h-1 overflow-hidden bg-border/60" aria-hidden>
          <div className="h-full bg-accent/60" style={{ width: `${(r.have / r.need) * 100}%` }} />
        </div>
        <p className="text-[12px] text-subtle">Aparece cuando haya {r.need} días de Garmin para conocer tu base.</p>
      </div>
    )
  }

  return (
    <div role="group" className="flex flex-col gap-2.5 border-b border-border/60 pb-3" aria-label={`Listo para entrenar: ${r.score} de 100`}>
      <div className="flex items-center gap-3">
        <div className="flex shrink-0 flex-col items-center">
          <span className={cx('font-mono text-[34px] leading-none tabular-nums', TONE[r.level])}>{r.score}</span>
          <span className="hud mt-1 text-[9px] text-subtle">/ 100</span>
        </div>
        <div className="min-w-0 flex-1">
          <span className="readout-k">Listo para entrenar</span>
          <p className={cx('text-[15px] font-medium', TONE[r.level])}>{r.title}</p>
          {!r.plan.length && <p className="text-[13px] text-muted">{r.advice}</p>}
        </div>
      </div>
      <div className="h-1 overflow-hidden bg-border/60" aria-hidden>
        <div className={cx('h-full transition-[width] duration-500', BAR[r.level])} style={{ width: `${r.score}%` }} />
      </div>
      {r.plan.length > 0 && (
        <ul className="flex flex-col gap-1.5" aria-label="Qué hacer hoy">
          {r.plan.map((p) => (
            <li key={p.kind} className="grid grid-cols-[4.5rem_1fr] gap-2 text-[13px]">
              <span className={cx('font-medium', TONE[p.level])}>{PLAN_LABEL[p.kind]}</span>
              <span className="min-w-0">
                <span className="text-text">{p.what}.</span>
                {p.note && <span className="block text-[12px] text-muted">{p.note[0].toUpperCase() + p.note.slice(1)}.</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      <ul className="grid grid-cols-2 gap-x-3 gap-y-2">
        {r.factors.map((f) => (
          <li key={f.key} className="flex min-w-0 flex-col gap-0.5">
            <span className="flex items-baseline justify-between gap-1">
              <span className="truncate text-[11px] text-subtle">{f.label}</span>
              <span className="font-mono text-[11px] tabular-nums text-muted">{f.score}</span>
            </span>
            <span className="h-0.5 overflow-hidden bg-border/60" aria-hidden>
              <span className={cx('block h-full', barTone(f.score))} style={{ width: `${f.score}%` }} />
            </span>
            <span className="truncate text-[11px] text-muted">{f.detail}</span>
          </li>
        ))}
      </ul>
      {r.missing.length > 0 && (
        <p className="text-[11px] text-subtle">Orientativo: hoy Garmin no ha mandado {r.missing.join(' ni ')}.</p>
      )}
    </div>
  )
}
