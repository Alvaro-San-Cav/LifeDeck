import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDownRight, ArrowRight, ArrowUpRight, ChartNoAxesColumn, ChevronRight } from 'lucide-react'
import { Button, Card, Column, Columns, EmptyState, Page, ProgressBar, Segmented, cx } from '../../components/ui'
import { ItemIcon } from '../../components/icons'
import { addDays } from '../../lib/dates'
import { streakWindowStart } from '../../lib/domain'
import { colorHex, resolveVisual } from '../../lib/iconCatalog'
import type { Habit } from '../../types/db'
import { JournalCheckIn } from '../journal/JournalCheckIn'
import { useJournal } from '../journal/api'
import { moodDef } from '../journal/mood'
import { useToday } from '../today/hooks'
import { useProgressGoals, useProgressHabits, useProgressLogs } from './api'
import { MoodChart, WeeklyTrendChart } from './charts'
import { moodSummary } from './summaries'
import {
  WEEKDAY_LONG,
  averageMood,
  bestWeekday,
  buildLogIndex,
  dailyTotals,
  formatDelta,
  formatMood,
  formatPct,
  goalsSummary,
  habitStats,
  moodInsight,
  moodSeries,
  totals,
  weekComparison,
  weekdayRates,
  weeklyTrend,
} from './compute'

type RangeKey = '7' | '30' | '90'
const RANGES: readonly { value: RangeKey; label: string }[] = [
  { value: '7', label: '7 días' },
  { value: '30', label: '30 días' },
  { value: '90', label: '90 días' },
]
/** Ventana para la relación ánimo/cumplimiento (más datos = conclusión más fiable). */
const INSIGHT_DAYS = 90

// Columnas de escritorio que en móvil siguen siendo la misma pila (mismo hueco gap-6). empty:hidden: una columna sin
// contenido no deja un hueco de más.
const COL = 'flex flex-col gap-6 empty:hidden'

function Section({ title, trailing, children }: { title: string; trailing?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between px-4">
        <h2 className="text-[13px] font-medium uppercase tracking-wide text-muted">{title}</h2>
        {trailing}
      </div>
      {children}
    </section>
  )
}

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <Card className="flex flex-col gap-0.5 p-4">
      <span className="text-[13px] text-muted">{label}</span>
      <span className="font-display text-[22px] leading-tight font-bold tracking-tight first-letter:uppercase">{value}</span>
      {hint && <span className="text-xs text-subtle">{hint}</span>}
    </Card>
  )
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`
}

export function ProgressPage() {
  const today = useToday()
  const [range, setRange] = useState<RangeKey>('30')
  const days = Number(range)

  const historyFrom = streakWindowStart(today)
  const insightFrom = addDays(today, -(INSIGHT_DAYS - 1))
  const habitsQ = useProgressHabits()
  const logsQ = useProgressLogs(historyFrom, today)
  const goalsQ = useProgressGoals()
  const journalQ = useJournal({ from: insightFrom, to: today })

  const habits = useMemo(() => habitsQ.data ?? [], [habitsQ.data])
  const idx = useMemo(() => buildLogIndex(logsQ.data ?? []), [logsQ.data])

  const week = useMemo(() => weekComparison(habits, idx, today), [habits, idx, today])
  const trend = useMemo(() => weeklyTrend(habits, idx, today, 12), [habits, idx, today])
  const rangeFrom = addDays(today, -(days - 1))
  const perHabit = useMemo(() => habitStats<Habit>(habits, idx, today, days, historyFrom), [habits, idx, today, days, historyFrom])
  const weekdays = useMemo(() => weekdayRates(habits, idx, rangeFrom, today), [habits, idx, rangeFrom, today])
  const bestDay = bestWeekday(weekdays)
  const daily90 = useMemo(() => dailyTotals(habits, idx, insightFrom, today), [habits, idx, insightFrom, today])
  const sums = useMemo(() => totals(daily90.slice(-days)), [daily90, days])

  const entries = useMemo(() => journalQ.data ?? [], [journalQ.data])
  const moodPoints = useMemo(() => moodSeries(entries, rangeFrom, today), [entries, rangeFrom, today])
  const moodAvg = averageMood(moodPoints)
  const insight = useMemo(() => moodInsight(entries, daily90), [entries, daily90])
  const goals = useMemo(() => goalsSummary(goalsQ.data ?? [], today), [goalsQ.data, today])

  const loading = habitsQ.isPending || logsQ.isPending
  const error = habitsQ.error || logsQ.error
  const hasHabits = habits.length > 0

  return (
    <Page title="Progreso" subtitle="Tu evolución">
      {/* Escritorio: hábitos (semana, tendencia, por hábito) a la izquierda; ánimo diario, su evolución y metas a la derecha.
          La segunda fila es 1fr para que el bloque de ánimo quede pegado al registro aunque la izquierda sea más alta. */}
      <Columns layout="main-side" className="flex flex-col gap-6 lg:grid-rows-[auto_1fr]">
        <Column className={`${COL} lg:col-start-2 lg:row-start-1`}>
          {/* Registro diario de ánimo (el sueño se registra en Hoy). */}
          <div className="flex flex-col gap-3" data-slot="daily-cards">
            <JournalCheckIn />
          </div>
        </Column>
        <Column className={`${COL} lg:col-start-1 lg:row-span-2 lg:row-start-1`}>
          {error ? (
            <Card className="flex flex-col items-start gap-3 p-4">
              <p className="text-[15px]">No se pudieron cargar tus datos.</p>
              <Button variant="secondary" onClick={() => void Promise.all([habitsQ.refetch(), logsQ.refetch()])}>
                Reintentar
              </Button>
            </Card>
          ) : loading ? (
            <p className="px-4 text-[15px] text-muted" role="status">
              Cargando…
            </p>
          ) : !hasHabits ? (
            <EmptyState
              icon={<ChartNoAxesColumn size={26} aria-hidden />}
              title="Aún no hay datos"
              hint="Crea un hábito en Hoy y aquí verás cómo evoluciona tu constancia."
            />
          ) : (
            <>
              <Section title="Esta semana">
                <Card className="flex items-center gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-[34px] leading-none font-bold tracking-tight">{formatPct(week.thisWeek.rate)}</p>
                    <p className="mt-1.5 text-[13px] text-muted">
                      {plural(week.thisWeek.done, 'hecho', 'hechos')} de {week.thisWeek.scheduled} · semana pasada {formatPct(week.lastWeek.rate)}
                    </p>
                  </div>
                  {week.delta !== null && <DeltaPill delta={week.delta} />}
                </Card>
              </Section>

              <Section title="Últimas 12 semanas">
                <Card className="p-4">
                  <WeeklyTrendChart weeks={trend} />
                </Card>
              </Section>

              <Segmented label="Periodo" value={range} options={RANGES} onChange={setRange} />

              <Section title="Por hábito">
                <div className="divide-y divide-border overflow-hidden rounded-2xl bg-surface">
                  {perHabit.map((s) => {
                    const { icon, color } = resolveVisual(s.habit)
                    const hex = colorHex(color)
                    return (
                      <div
                        key={s.habit.id}
                        className="flex items-center gap-3 px-4 py-3"
                        aria-label={`${s.habit.name}: ${formatPct(s.rate)} en ${days} días, racha actual de ${plural(s.current, 'día', 'días')}, mejor racha de ${plural(s.best, 'día', 'días')}`}
                        role="group"
                      >
                        <ItemIcon icon={icon} color={color} name={s.habit.name} size={32} />
                        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="truncate text-[15px]">{s.habit.name}</span>
                            <span className="shrink-0 text-[15px] font-semibold tabular-nums">{formatPct(s.rate)}</span>
                          </div>
                          <ProgressBar value={s.rate ?? 0} color={hex} />
                          <span className="text-xs text-muted tabular-nums">
                            Racha {plural(s.current, 'día', 'días')} · Mejor {s.best}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </Section>

              <div className="grid grid-cols-2 gap-3">
                <Stat
                  label="Mejor día"
                  value={bestDay === null ? '—' : WEEKDAY_LONG[bestDay]}
                  hint={bestDay === null ? 'Sin datos' : `${formatPct(weekdays[bestDay].rate)} cumplido`}
                />
                <Stat label="Completados" value={sums.completions} hint={`En ${days} días`} />
                <Stat label="Días activos" value={sums.activeDays} hint={`De ${days}`} />
                <Stat label="Días perfectos" value={sums.perfectDays} hint="Todo lo programado hecho" />
              </div>
            </>
          )}
        </Column>
        <Column className={`${COL} lg:col-start-2 lg:row-start-2`}>
          <Section title="Ánimo">
            <Card className="flex flex-col gap-3 p-4">
              {journalQ.isPending ? (
                <p className="text-[15px] text-muted" role="status">
                  Cargando…
                </p>
              ) : journalQ.isError ? (
                <p className="text-[15px] text-muted">No se pudo cargar tu ánimo.</p>
              ) : moodAvg === null ? (
                <p className="text-[15px] text-muted">Registra cómo te sientes cada día para ver tu evolución.</p>
              ) : (
                <>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 text-[15px]">
                      Media <strong className="font-semibold">{formatMood(moodAvg)}</strong>
                      <span className="text-muted"> · {moodDef(moodAvg).label}</span>
                    </span>
                    <span className="shrink-0 text-xs text-subtle">{days} días</span>
                  </div>
                  <MoodChart points={moodPoints} label={moodSummary(moodPoints, moodAvg, moodDef(moodAvg).label)} />
                </>
              )}
              {insight && (
                <p className="rounded-xl bg-surface-2 px-3.5 py-3 text-[14px] leading-snug">
                  Los días que completas ≥80 % tu ánimo medio es <strong className="font-semibold">{formatMood(insight.high)}</strong> vs{' '}
                  <strong className="font-semibold">{formatMood(insight.low)}</strong> el resto.
                </p>
              )}
            </Card>
          </Section>

          <Section title="Metas">
            <Link
              to="/goals"
              className="block rounded-2xl bg-surface p-4 hover:bg-surface-2/60 active:bg-surface-2"
              aria-label={goalsQ.isPending || goalsQ.error ? 'Abrir metas' : goalsLabel(goals)}
            >
              {goalsQ.isPending ? (
                <p className="text-[15px] text-muted">Cargando…</p>
              ) : goalsQ.error ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[15px] text-muted">No se pudieron cargar tus metas</span>
                  <ChevronRight size={18} className="shrink-0 text-subtle" aria-hidden />
                </div>
              ) : goals.active === 0 ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[15px] text-muted">
                    {goals.done ? `${plural(goals.done, 'meta conseguida', 'metas conseguidas')}. ¿A por otra?` : 'Sin metas activas'}
                  </span>
                  <ChevronRight size={18} className="shrink-0 text-subtle" aria-hidden />
                </div>
              ) : (
                <div className="flex items-center gap-4">
                  <div className="flex flex-1 items-center gap-5">
                    <GoalNum value={goals.active} label={goals.active === 1 ? 'activa' : 'activas'} />
                    <GoalNum value={goals.onTrack} label="en camino" />
                    <GoalNum value={goals.behind} label={goals.behind === 1 ? 'retrasada' : 'retrasadas'} warn={goals.behind > 0} />
                  </div>
                  <ChevronRight size={18} className="shrink-0 text-subtle" aria-hidden />
                </div>
              )}
            </Link>
          </Section>
        </Column>
      </Columns>
    </Page>
  )
}

function goalsLabel(g: ReturnType<typeof goalsSummary>): string {
  if (g.active === 0) {
    return g.done ? `Metas: ${plural(g.done, 'conseguida', 'conseguidas')}, ninguna activa. Abrir metas` : 'Metas: sin metas activas. Abrir metas'
  }
  return `Metas: ${plural(g.active, 'activa', 'activas')}, ${g.onTrack} en camino, ${plural(g.behind, 'retrasada', 'retrasadas')}. Abrir metas`
}

function GoalNum({ value, label, warn }: { value: number; label: string; warn?: boolean }) {
  return (
    <div className="flex flex-col">
      <span className={cx('font-display text-[22px] leading-tight font-bold tabular-nums', warn && 'text-warning')}>{value}</span>
      <span className="text-xs text-muted">{label}</span>
    </div>
  )
}

function DeltaPill({ delta }: { delta: number }) {
  const pts = Math.round(delta * 100)
  const Icon = pts > 0 ? ArrowUpRight : pts < 0 ? ArrowDownRight : ArrowRight
  const word = pts > 0 ? 'más' : pts < 0 ? 'menos' : 'igual'
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[13px] font-semibold tabular-nums',
        pts > 0 ? 'bg-success/15 text-success' : pts < 0 ? 'bg-surface-2 text-muted' : 'bg-surface-2 text-muted',
      )}
      aria-label={pts === 0 ? 'Igual que la semana pasada' : `${Math.abs(pts)} puntos ${word} que la semana pasada`}
    >
      <Icon size={16} strokeWidth={2.5} aria-hidden />
      {formatDelta(delta)}
    </span>
  )
}
