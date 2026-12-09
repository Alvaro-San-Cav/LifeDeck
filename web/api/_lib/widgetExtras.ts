// Bloques extra del payload del widget: deporte (workouts) y finanzas (resumen de PersAcc + bandeja).
// Puros y testeables; reutilizan la lógica de las pantallas de la app.
import type { FinanceEntry, Workout, WorkoutKind } from '../../src/types/db.ts'
import { localDay, runPace, strengthVolume, weekStats, weeklySeries, weeklyStreak } from '../../src/features/training/logic.ts'
import { monthOf, pendingTotals, pickSnapshot, readSummary } from '../../src/features/finance/logic.ts'
import { readPortfolio, seriesChange } from '../../src/features/finance/portfolio.ts'
import { supplementStatus } from '../../src/features/intake/logic.ts'

/** Días de historial de entrenos que necesita el widget (8 semanas + margen). */
export const TRAINING_WINDOW_DAYS = 63

export interface WidgetWorkout {
  kind: WorkoutKind
  title: string | null
  day: string
  durationMin: number | null
  km: number | null
  /** s/km (solo carrera) */
  pace: number | null
  hr: number | null
  /** Σ reps × kg (solo fuerza) */
  volume: number | null
  rounds: number | null
}

export interface WidgetTraining {
  week: {
    total: number
    byKind: Record<WorkoutKind, number>
    km: number
    minutes: number
    volume: number
    /** lunes..domingo: tipos de las sesiones */
    days: WorkoutKind[][]
  }
  streakWeeks: number
  /** últimas 8 semanas, la más antigua primero */
  weeks: { km: number; sessions: number }[]
  recent: WidgetWorkout[]
}

export function buildTraining(workouts: Workout[], today: string, tz: string): WidgetTraining {
  const ws = weekStats(workouts, today, tz)
  const recent = [...workouts]
    .sort((a, b) => b.started_at.localeCompare(a.started_at))
    .slice(0, 4)
    .map<WidgetWorkout>((w) => ({
      kind: w.kind,
      title: w.title,
      day: localDay(w.started_at, tz),
      durationMin: w.duration_min == null ? null : Math.round(Number(w.duration_min)),
      km: w.kind === 'run' && w.distance_km != null ? Number(w.distance_km) : null,
      pace: w.kind === 'run' ? runPace(w) : null,
      hr: w.avg_hr ?? null,
      volume: w.kind === 'strength' ? strengthVolume(w.data) || null : null,
      rounds: w.kind === 'boxing' ? (w.data?.rounds ?? null) : null,
    }))
  return {
    week: { total: ws.total, byKind: ws.byKind, km: ws.km, minutes: ws.minutes, volume: ws.volume, days: ws.days },
    streakWeeks: weeklyStreak(workouts, today, tz),
    weeks: weeklySeries(workouts, today, 8, tz).map((p) => ({ km: p.km, sessions: p.sessions })),
    recent,
  }
}

export interface WidgetFinance {
  month: string
  /** null si PersAcc aún no ha subido el resumen de este mes */
  summary: null | {
    month: string
    ingresos: number
    gastos: number
    ahorro: number
    tasa: number | null
    relevancia: { NE: number; LI: number; SUP: number; TON: number }
    categorias: { nombre: string; importe: number }[]
    updatedAt: string
  }
  /** Resumen del mes anterior (para los primeros días del mes, antes de que PersAcc suba el nuevo). */
  prevSummary?: null | { month: string; ingresos: number; gastos: number; ahorro: number; tasa: number | null }
  /** Patrimonio de Global-Position (portfolio_snapshots); null si no hay. */
  portfolio?: WidgetPortfolio | null
  pending: { count: number; gastos: number; ingresos: number }
  recent: { day: string; kind: string; amount: number; concept: string; status: string }[]
}

export interface WidgetPortfolio {
  /** Fecha de los precios (YYYY-MM-DD). */
  asOf: string
  netWorth: number
  portfolioValue: number | null
  gain: number | null
  /** rentabilidad total (puntos: 12.3 = 12,3 %) */
  returnPct: number | null
  /** variación de la cartera (descontando aportaciones) en 30 y 7 días */
  change30: { abs: number; pct: number | null } | null
  change7: { abs: number; pct: number | null } | null
  /** valores de la cartera (≤ 24 puntos, el más antiguo primero) para un mini-gráfico */
  spark: number[]
  /** reparto por clase de activo (top 4) */
  classes: { name: string; pct: number | null }[]
  updatedAt: string
}

/** Puntos máximos del mini-gráfico de patrimonio. */
export const PORTFOLIO_SPARK_POINTS = 24

/** Reduce una serie a `max` valores conservando el primero y el último. */
export function downsample(values: number[], max = PORTFOLIO_SPARK_POINTS): number[] {
  if (values.length <= max) return [...values]
  if (max < 2) return values.slice(-1)
  const out: number[] = []
  for (let i = 0; i < max; i++) out.push(values[Math.round((i * (values.length - 1)) / (max - 1))])
  return out
}

/** Bloque de patrimonio a partir de la fila de portfolio_snapshots (null si no encaja). */
export function buildPortfolio(row: { data: unknown; updated_at: string } | null | undefined): WidgetPortfolio | null {
  if (!row) return null
  const p = readPortfolio(row.data)
  if (!p) return null
  // Mini-gráfico: ~últimos 30 días de la serie (si la serie es más espaciada, sus últimos puntos).
  const last = p.series.length ? p.series[p.series.length - 1].d : p.as_of
  const cut = new Date(Date.parse(last + 'T00:00:00Z') - 30 * 86_400_000).toISOString().slice(0, 10)
  let recent = p.series.filter((pt) => pt.d >= cut)
  if (recent.length < 2) recent = p.series.slice(-PORTFOLIO_SPARK_POINTS)
  return {
    asOf: p.as_of,
    netWorth: p.net_worth,
    portfolioValue: p.portfolio_value,
    gain: p.gain,
    returnPct: p.return_pct,
    change30: seriesChange(p.series, 30),
    change7: seriesChange(p.series, 7),
    spark: downsample(recent.map((pt) => pt.v)),
    classes: p.classes.slice(0, 4).map((c) => ({ name: c.name, pct: c.pct })),
    updatedAt: row.updated_at,
  }
}

/** 'YYYY-MM' del mes anterior. */
export function prevMonth(month: string): string {
  const y = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

export function buildFinance(
  snapshots: { month: string; data: Record<string, unknown>; updated_at: string }[],
  entries: Pick<FinanceEntry, 'date' | 'kind' | 'amount' | 'concept' | 'status' | 'created_at'>[],
  today: string,
  portfolio: { data: unknown; updated_at: string } | null = null,
): WidgetFinance {
  const month = monthOf(today)
  const snap = pickSnapshot(snapshots, month)
  const s = snap ? readSummary(snap.data) : null
  const prevSnap = snap ? null : snapshots.find((x) => x.month === prevMonth(month))
  const ps = prevSnap ? readSummary(prevSnap.data) : null
  return {
    month,
    summary:
      snap && s
        ? {
            month: snap.month,
            ingresos: s.ingresos,
            gastos: s.gastos,
            ahorro: s.ahorro,
            tasa: s.tasa,
            relevancia: s.relevancia,
            categorias: s.categorias.slice(0, 4),
            updatedAt: snap.updated_at,
          }
        : null,
    prevSummary:
      prevSnap && ps
        ? { month: prevSnap.month, ingresos: ps.ingresos, gastos: ps.gastos, ahorro: ps.ahorro, tasa: ps.tasa }
        : null,
    portfolio: buildPortfolio(portfolio),
    pending: pendingTotals(entries, month),
    recent: [...entries]
      .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at))
      .slice(0, 4)
      .map((e) => ({ day: e.date, kind: e.kind, amount: Number(e.amount), concept: e.concept, status: e.status })),
  }
}

// ── Suplementos de hoy (Consumo) ─────────────────────────────────────────────

/** Días de tomas que mira el widget (los mismos que el «Parte del día» de la app). */
export const SUPPLEMENT_WINDOW_DAYS = 7
/** Días de los últimos 7 con toma para dar un suplemento por habitual. */
const REGULAR_DAYS = 3

export interface WidgetSupplement {
  label: string
  /** Ya tomado hoy. */
  today: boolean
  /** Días seguidos tomándolo (hasta hoy o ayer). */
  streak: number
}

/**
 * Suplementos de hoy con la misma regla que el «Parte del día» de la app: los de hábito automático (`goals`,
 * auto_param) y los que tomas de seguido (ayer, o 3 o más de los últimos 7 días); uno suelto no sale. Con la zona
 * del usuario (en el servidor la del sistema es UTC).
 */
export function buildSupplements(
  logs: readonly { kind: string; taken_at: string }[],
  goals: readonly string[],
  today: string,
  tz: string,
): WidgetSupplement[] {
  return supplementStatus(
    logs.map((l, i) => ({ id: String(i), substance: 'supplement' as const, kind: l.kind, amount: 1, taken_at: l.taken_at })),
    today,
    SUPPLEMENT_WINDOW_DAYS,
    goals,
    tz,
  )
    .filter((s) => s.today || goals.includes(s.kind) || s.streak > 0 || s.daysTaken >= REGULAR_DAYS)
    .map((s) => ({ label: s.label, today: s.today, streak: s.streak }))
}
