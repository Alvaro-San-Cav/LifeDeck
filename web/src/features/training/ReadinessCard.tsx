// «Listo para entrenar» del día que se está viendo en Diario: nota 0-100, consejo y de dónde sale.
import { useMemo } from 'react'
import { CountUp } from '../../components/CountUp'
import { cx } from '../../components/ui'
import { mi } from '../../lib/motion'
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
const RING: Record<ReadinessLevel, string> = {
  push: 'var(--color-success)',
  normal: 'var(--color-accent)',
  easy: 'var(--color-warning)',
  rest: 'var(--color-danger)',
}
const barTone = (s: number) => (s >= 75 ? 'bg-success' : s >= 55 ? 'bg-accent' : s >= 35 ? 'bg-warning' : 'bg-danger')

/** Nota de 0 a 100 en un arco de 270°, con marcas en los cortes de nivel (35, 55 y 75). */
function ScoreRing({ score, color }: { score: number; color: string }) {
  const R = 34
  const ARC = 0.75
  const len = 2 * Math.PI * R
  const tick = (v: number) => {
    const a = ((135 + (v / 100) * 270) * Math.PI) / 180
    return `M${40 + Math.cos(a) * 27},${40 + Math.sin(a) * 27}L${40 + Math.cos(a) * 30},${40 + Math.sin(a) * 30}`
  }
  return (
    <div className="relative h-20 w-20 shrink-0" aria-hidden>
      <svg viewBox="0 0 80 80" className="block h-full w-full">
        <g fill="none" strokeWidth={5} transform="rotate(135 40 40)">
          <circle cx={40} cy={40} r={R} stroke="var(--color-border)" strokeDasharray={`${len * ARC} ${len}`} />
          <circle className="ring-fill" cx={40} cy={40} r={R} stroke={color} strokeDasharray={`${len * ARC * (score / 100)} ${len}`} style={{ ['--len' as string]: `${len}px` }} />
        </g>
        <path d={[35, 55, 75].map(tick).join('')} stroke="var(--color-muted)" strokeWidth={1.5} />
      </svg>
      <span className="absolute inset-0 grid place-items-center font-mono text-[26px] leading-none font-semibold text-text tabular-nums">
        <CountUp text={String(score)} />
      </span>
      <span className="hud absolute inset-x-0 bottom-0.5 text-center text-[9px] text-muted">de 100</span>
    </div>
  )
}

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
        <ScoreRing score={r.score} color={RING[r.level]} />
        <div className="min-w-0 flex-1">
          <span className="readout-k">Listo para entrenar</span>
          <p className={cx('text-[15px] font-medium', TONE[r.level])}>{r.title}</p>
          {!r.plan.length && <p className="text-[13px] text-muted">{r.advice}</p>}
        </div>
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
        {r.factors.map((f, i) => (
          <li key={f.key} className="flex min-w-0 flex-col gap-0.5">
            <span className="flex items-baseline justify-between gap-1">
              <span className="truncate text-[11px] text-subtle">{f.label}</span>
              <span className="font-mono text-[11px] tabular-nums text-muted">{f.score}</span>
            </span>
            <span className="h-0.5 overflow-hidden bg-border/60" aria-hidden>
              <span className={cx('chart-fill block h-full', barTone(f.score))} style={mi(i, { width: `${f.score}%` })} />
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
