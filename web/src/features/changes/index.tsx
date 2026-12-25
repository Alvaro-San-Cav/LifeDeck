// Qué ha cambiado: los últimos 7 días completos frente a tu base de las 4 semanas anteriores, en todas las fuentes.
// Señales cuando varias cosas se mueven a la vez y pistas de con qué coincide cada cambio.
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Panel } from '../../components/media'
import { EmptyState, Page, Toggle, cx } from '../../components/ui'
import { IconPulse } from '../../components/hudIcons'
import { BASE_DAYS, RECENT_DAYS, changes, explain, signals, type Change, type Explanation } from '../../lib/changes'
import { fmtDiff, fmtValue, inSentence } from '../../lib/factFormat'
import type { FactDay, FactVar } from '../../lib/relations'
import { isSupabaseConfigured } from '../../lib/supabase'
import { todayLocal } from '../../lib/dates'
import { useFacts } from '../relations/api'
import { useSleepSettings, useUpdateSleepSettings } from '../sleep/api'
import { useLatestReport } from './api'

const TONE = { good: 'text-success', bad: 'text-warning', neutral: 'text-text' } as const
const shortDate = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })

export function ChangesPage() {
  const q = useFacts(180)
  const facts = q.data
  const today = todayLocal()
  // Hoy va a medias (pasos, gasto…): se compara hasta ayer.
  const days = useMemo(() => (facts?.days ?? []).filter((d) => d.date < today), [facts, today])
  const vars = useMemo(() => facts?.variables ?? [], [facts])
  const byKey = useMemo(() => new Map(vars.map((v): [string, FactVar] => [v.key, v])), [vars])
  const cs = useMemo(() => changes(days, vars), [days, vars])
  const sig = useMemo(() => signals(cs), [cs])
  const why = useMemo(() => explain(days, vars, cs), [days, vars, cs])
  const recent = days.slice(-RECENT_DAYS)
  const groups: [string, Change[]][] = [
    ['A peor', cs.filter((c) => c.tone === 'bad')],
    ['A mejor', cs.filter((c) => c.tone === 'good')],
    ['Distinto, ni mejor ni peor', cs.filter((c) => c.tone === 'neutral')],
  ]

  return (
    <Page title="Qué ha cambiado" subtitle="7 días vs tus 4 semanas anteriores">
      <div className="flex flex-col gap-4">
        {!isSupabaseConfigured ? (
          <EmptyState icon={<IconPulse size={22} />} title="Sin conexión a datos" hint="Configura Supabase para comparar tus datos." />
        ) : q.isPending ? (
          <EmptyState icon={<IconPulse size={22} />} title="Comparando tus semanas…" hint="Se leen todas las fuentes; tarda unos segundos." />
        ) : q.isError || !facts ? (
          <EmptyState icon={<IconPulse size={22} />} title="No se pudo cargar" hint="Inténtalo de nuevo en un momento." />
        ) : (
          <>
            {recent.length > 0 && (
              <p className="text-[12px] text-muted">
                Del {shortDate(recent[0].date)} al {shortDate(recent[recent.length - 1].date)}, frente a los {BASE_DAYS} días anteriores. Solo sale lo que
                difícilmente sería tu vaivén normal; un hueco sin datos no cuenta como cambio.
              </p>
            )}

            {sig.map((s) => (
              <section key={s.key} className="panel cut-sm flex flex-col gap-1 p-3" aria-label={s.title}>
                <h3 className="hud text-[11px] text-warning">
                  <span className="text-accent">//</span> {s.title}
                </h3>
                <p className="text-[13px] text-muted">{s.text}</p>
              </section>
            ))}

            {cs.length === 0 ? (
              <Panel title="Sin cambios grandes">
                <p className="text-[13px] text-muted">
                  Nada se ha movido más de lo que se mueve solo de una semana a otra. Si acabas de empezar a medir algo, necesita unos 10 días de base antes de aparecer
                  aquí.
                </p>
              </Panel>
            ) : (
              groups.map(([title, list]) =>
                list.length ? (
                  <Panel key={title} title={title} right={<span className="text-[11px] text-subtle">{list.length}</span>}>
                    <ul className="flex flex-col divide-y divide-border">
                      {list.map((c) => {
                        const v = byKey.get(c.key)
                        return v ? <ChangeRow key={c.key} c={c} v={v} days={days} why={why.filter((w) => w.target === c.key)} byKey={byKey} /> : null
                      })}
                    </ul>
                  </Panel>
                ) : null,
              )
            )}

            <p className="text-[12px] text-muted">
              «Coincide con» sale de{' '}
              <Link to="/relaciones" className="text-accent underline">
                Relaciones
              </Link>
              : factores que también han cambiado y que en tus datos suelen ir con ese resultado. Son pistas, no causas.
            </p>

            <ReportPanel />
          </>
        )}
      </div>
    </Page>
  )
}

function ChangeRow({ c, v, days, why, byKey }: { c: Change; v: FactVar; days: readonly FactDay[]; why: readonly Explanation[]; byKey: Map<string, FactVar> }) {
  return (
    <li className="flex flex-col gap-1.5 py-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate text-[14px] text-text">{v.label}</span>
        <span className={cx('shrink-0 font-mono text-[14px] tabular', TONE[c.tone])}>{fmtDiff(v, c.diff)}</span>
      </div>
      <div className="flex items-center gap-3">
        <Spark days={days} k={v.key} base={c.base} tone={c.tone} label={v.label} />
        <span className="flex min-w-0 flex-col text-[11px] text-subtle">
          <span>
            ahora <span className="font-mono tabular text-muted">{fmtValue(v, c.recent)}</span> · antes <span className="font-mono tabular text-muted">{fmtValue(v, c.base)}</span>
          </span>
          <span>
            cambio {c.level}
            {c.streak >= 3 && ` · ${c.streak} días seguidos`}
            {c.n < RECENT_DAYS && ` · ${c.n} días con dato`}
          </span>
        </span>
      </div>
      {why.length > 0 && (
        <p className="text-[12px] text-muted">
          Coincide con:{' '}
          {why
            .slice(0, 3)
            .map((w) => `${w.rho > 0 === c.diff > 0 ? 'más' : 'menos'} ${inSentence(byKey.get(w.driver)?.label ?? w.driver)}${w.lag === 1 ? ' (víspera)' : ''}`)
            .join(', ')}
          .
        </p>
      )}
    </li>
  )
}

const SW = 120
const SH = 32

/** Los últimos 35 días: base en gris, la semana reciente en color y la media de la base en discontinua. */
function Spark({ days, k, base, tone, label }: { days: readonly FactDay[]; k: string; base: number; tone: Change['tone']; label: string }) {
  const win = days.slice(-(RECENT_DAYS + BASE_DAYS))
  const pts = win.map((d, i) => ({ i, x: d.v[k] })).filter((p): p is { i: number; x: number } => p.x !== null && p.x !== undefined)
  if (pts.length < 2) return null
  const xs = pts.map((p) => p.x)
  const lo = Math.min(...xs, base)
  const hi = Math.max(...xs, base)
  const px = (i: number) => (i / Math.max(1, win.length - 1)) * SW
  const py = (x: number) => SH - 2 - ((x - lo) / (hi - lo || 1)) * (SH - 4)
  const cut = win.length - RECENT_DAYS
  const color = tone === 'good' ? 'var(--color-success)' : tone === 'bad' ? 'var(--color-warning)' : 'var(--color-accent)'
  return (
    <svg viewBox={`0 0 ${SW} ${SH}`} className="h-8 w-[120px] shrink-0" role="img" aria-label={`${label}: últimos ${win.length} días`}>
      <line x1={0} x2={SW} y1={py(base)} y2={py(base)} stroke="var(--color-border)" strokeDasharray="2 3" />
      {pts.map((p) => (
        <circle key={p.i} cx={px(p.i)} cy={py(p.x)} r={p.i >= cut ? 1.8 : 1.1} fill={p.i >= cut ? color : 'var(--color-subtle)'} />
      ))}
    </svg>
  )
}

function ReportPanel() {
  const report = useLatestReport().data
  const settings = useSleepSettings().data
  const update = useUpdateSleepSettings()
  return (
    <Panel title="Informe semanal">
      <div className="flex flex-col gap-3 text-[13px]">
        {report ? (
          <div className="flex flex-col gap-0.5">
            <span className="text-text">{report.title}</span>
            <span className="text-muted">{report.body}</span>
            <span className="text-[11px] text-subtle">Semana del {shortDate(report.week_start)}</span>
          </div>
        ) : (
          <p className="text-muted">Cada lunes por la mañana se guarda aquí el resumen de la semana anterior. Aún no hay ninguno.</p>
        )}
        {settings && (
          <div className="flex min-h-11 items-center justify-between gap-3 border-t border-border pt-2 text-text">
            <span className="flex flex-col">
              Avisarme del informe
              <span className="text-[11px] text-subtle">Un push los lunes con los tres cambios más grandes.</span>
            </span>
            <Toggle label="Push del informe semanal" checked={settings.weekly_report} disabled={update.isPending} onChange={(v) => update.mutate({ weekly_report: v })} />
          </div>
        )}
      </div>
    </Panel>
  )
}
