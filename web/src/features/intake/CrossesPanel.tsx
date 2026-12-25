// Relaciones de la sustancia elegida con sueño, salud, entreno y peso (comparaciones concretas)
// y con el resto de tus datos (tabla diaria y motor de Relaciones).
import { useMemo } from 'react'
import { Panel } from '../../components/media'
import { cx } from '../../components/ui'
import { addDays } from '../../lib/dates'
import { strength } from '../../lib/relations'
import { useFacts } from '../relations/api'
import { lagLabel, sentence, tone as relTone } from '../relations/format'
import { useSleepLogs } from '../sleep/api'
import { useBodyWeights, useGarminDaily, useWorkouts } from '../training/api'
import { FACT_KEY, crossTone, crossesFor, driverRelations, effectLabel, fmtCross, type Compare } from './crosses'
import { SUBSTANCE_LABEL, type IntakeLog, type Substance } from './logic'

const TONE_TEXT = { good: 'text-success', bad: 'text-danger', neutral: 'text-muted' } as const
const TONE_BAR = { good: 'bg-success', bad: 'bg-danger', neutral: 'bg-accent' } as const
const nf2 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2, minimumFractionDigits: 2 })

export function CrossesPanel({ logs, substance, today }: { logs: IntakeLog[]; substance: Substance; today: string }) {
  const sleep = useSleepLogs({ from: addDays(today, -92), to: today })
  const daily = useGarminDaily(today, 92)
  const workouts = useWorkouts()
  const weights = useBodyWeights()
  const facts = useFacts(180)

  const res = useMemo(
    () =>
      crossesFor(substance, {
        logs,
        sleep: sleep.data ?? [],
        daily: daily.data ?? [],
        workouts: workouts.data ?? [],
        weights: weights.data ?? [],
        today,
      }),
    [substance, logs, sleep.data, daily.data, workouts.data, weights.data, today],
  )
  const others = useMemo(() => (facts.data ? driverRelations(facts.data.days, facts.data.variables, FACT_KEY[substance]) : []), [facts.data, substance])

  const loading = sleep.isLoading || daily.isLoading || workouts.isLoading
  const failed = [sleep, daily, workouts].some((q) => q.isError)
  const found = [...res.found].sort((a, b) => Number(b.clear) - Number(a.clear) || Math.abs(b.d) - Math.abs(a.d))
  const label = SUBSTANCE_LABEL[substance]
  const empty = !found.length && !others.length && !res.trend

  return (
    <Panel title={`${label} · relaciones`} right={<span className="text-[11px] text-subtle">sueño · salud · entreno</span>}>
      {loading ? (
        <p className="text-[13px] text-muted" role="status">
          Cruzando con sueño y entrenos…
        </p>
      ) : (
        <>
          {failed && <p className="text-[12px] text-warning">No se pudo cargar todo (sueño, salud o entrenos): faltan algunas comparaciones.</p>}

          {res.trend && (
            <p className="text-[13px]">
              <span className="readout-k block">Dosis y efecto</span>
              {!res.trend.clear || Math.abs(res.trend.rho) < 0.2 ? 'Sin relación clara' : res.trend.rho < 0 ? 'Cuanto más, más baja' : 'Cuanto más, más alta'}:{' '}
              <span className="text-muted">
                {res.trend.label} (rho {nf2.format(res.trend.rho)} · {res.trend.n} noches{res.trend.clear ? `, ${strength(res.trend.rho)}` : ''}).
              </span>
            </p>
          )}

          {found.length > 0 && (
            <ul className="flex flex-col gap-4">
              {found.map((c) => (
                <CompareRow key={c.key} c={c} />
              ))}
            </ul>
          )}

          {others.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="readout-k">Con el resto de tus datos · 180 días</span>
              <ul className="flex flex-col gap-2">
                {others.map(({ rel, target }) => {
                  const driver = facts.data!.variables.find((v) => v.key === FACT_KEY[substance])!
                  const t = relTone(target, rel.diff)
                  return (
                    <li key={`${target.key}:${rel.lag}`} className="flex gap-2 text-[13px]">
                      <span className={cx('mt-1.5 h-2 w-2 shrink-0', t === 'good' ? 'bg-success' : t === 'bad' ? 'bg-danger' : 'bg-subtle')} aria-hidden />
                      <span>
                        {sentence(rel, driver, target)}{' '}
                        <span className="text-[11px] text-subtle">
                          ({lagLabel(rel.lag)}, {strength(rel.rho)}, {rel.n} días)
                        </span>
                      </span>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          {empty && (
            <p className="text-[13px] text-muted">
              Aún no hay bastantes días para cruzar {label.toLowerCase()} con tu sueño y tus entrenos. Hacen falta al menos 3 casos con y 3 sin.
            </p>
          )}

          {res.missing.length > 0 && (
            <details className="text-[12px] text-muted">
              <summary className="cursor-pointer">Aún sin datos suficientes ({res.missing.length})</summary>
              <ul className="mt-1 list-disc pl-4">
                {res.missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      <p className="text-[12px] text-muted">
        Comparan tus propios días desde que apuntas {label.toLowerCase()}: dicen qué va junto, no qué lo causa (café tarde y alcohol, por ejemplo, suelen ir
        juntos).
      </p>
    </Panel>
  )
}

function CompareRow({ c }: { c: Compare }) {
  const t = crossTone(c)
  const max = Math.max(Math.abs(c.a.mean), Math.abs(c.b.mean), 1e-9)
  const diff = c.a.mean - c.b.mean
  const sign = diff > 0 ? '+' : diff < 0 ? '−' : '±'
  const bar = (g: Compare['a'], strong: boolean) => (
    <div className="grid grid-cols-[6.5rem_1fr_4.75rem] items-center gap-2 text-[12px]">
      <span className="truncate text-muted">
        {g.label} <span className="text-subtle">({g.n})</span>
      </span>
      <span className="h-2 bg-surface-2">
        <span className={cx('chart-fill block h-full', strong ? TONE_BAR[t] : 'bg-subtle')} style={{ width: `${Math.max(3, (Math.abs(g.mean) / max) * 100)}%` }} />
      </span>
      <span className="text-right tabular">{fmtCross(g.mean, c.fmt, c.unit)}</span>
    </div>
  )
  return (
    <li className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[14px]">{c.title}</span>
        <span className={cx('shrink-0 text-[12px] tabular', TONE_TEXT[t])}>
          {sign}
          {fmtCross(Math.abs(diff), c.fmt === 'pct' ? 'num' : c.fmt, c.fmt === 'pct' ? 'pts' : c.unit)} · {effectLabel(c.d, c.clear)}
        </span>
      </div>
      <span className="readout-k">{c.context}</span>
      {bar(c.a, true)}
      {bar(c.b, false)}
      {c.note && <p className="text-[12px] text-muted">{c.note}</p>}
    </li>
  )
}
