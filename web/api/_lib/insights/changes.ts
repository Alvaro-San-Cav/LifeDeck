// «Qué ha cambiado» en el servidor: la sección `changes` de /api/insights y el informe semanal que se guarda cada
// lunes (weekly_reports, 0061) para que la Edge Function `nudges` lo mande por push. Usa la tabla de hechos y el
// mismo motor que la página (src/lib/changes.ts).
import { addDays, timeLocal, todayLocal, weekdayMon0 } from '../../../src/lib/dates.ts'
import { BASE_DAYS, RECENT_DAYS, changes, explain, headline, signals, type Change, type Explanation, type Signal } from '../../../src/lib/changes.ts'
import { reportText } from '../../../src/lib/factFormat.ts'
import type { FactVar } from '../../../src/lib/relations.ts'
import { withTimezone } from './extras.ts'
import { MAX_FACT_DAYS, buildFacts } from './facts.ts'
import { parsePeriod, safeTimezone, type Period } from './period.ts'
import type { InsightsStore } from './store.ts'

/** Días de tabla que se leen: bastan para la base y para que las relaciones (explicaciones) tengan recorrido. */
export const CHANGES_FACT_DAYS = 180

export interface ChangesResult {
  recent: { from: string; to: string; days: number }
  base: { from: string; to: string; days: number }
  variables: FactVar[]
  changes: Change[]
  signals: Signal[]
  explanations: Explanation[]
  /** Los cambios que abren el informe y su texto corto. */
  headline: Change[]
  text: { title: string; body: string }
}

/** Cambios de los 7 días que acaban en `end` (incluido) frente a los 28 anteriores. */
export async function buildChanges(store: InsightsStore, userId: string, end: string, timezone: string, opts: { allowSensitive: boolean; now: Date }): Promise<ChangesResult | null> {
  const pr = parsePeriod(new URLSearchParams({ from: addDays(end, -(CHANGES_FACT_DAYS - 1)), to: end }), timezone, opts.now, MAX_FACT_DAYS)
  if (!pr.ok) return null
  const period: Period = pr.period
  const facts = await withTimezone(timezone, () => buildFacts(store, userId, period, opts))
  const days = facts.days
  const cs = changes(days, facts.variables)
  const sig = signals(cs)
  // En el texto corto (va a la pantalla de bloqueo) no entran las variables sensibles.
  const publicVars = facts.variables.filter((v) => !v.sensitive)
  const pub = cs.filter((c) => publicVars.some((v) => v.key === c.key))
  const top = headline(pub)
  const recentFrom = addDays(end, -(RECENT_DAYS - 1))
  return {
    recent: { from: recentFrom, to: end, days: RECENT_DAYS },
    base: { from: addDays(recentFrom, -BASE_DAYS), to: addDays(recentFrom, -1), days: BASE_DAYS },
    variables: facts.variables,
    changes: cs,
    signals: sig,
    explanations: explain(days, facts.variables, cs),
    headline: top,
    // El título cuenta todos los cambios, no solo los del titular.
    text: reportText(top, publicVars, sig.map((s) => s.title), pub.length),
  }
}

/** Último día completo para la sección `changes`: ayer (hoy va a medias). */
export const lastFullDay = (timezone: string, now: Date) => addDays(todayLocal(timezone, now), -1)

// ---------- Informe semanal ----------

/** Hora local a partir de la cual se genera el informe del lunes. */
export const REPORT_HOUR = 7

export interface WeeklyReport {
  week_start: string
  title: string
  body: string
  data: Pick<ChangesResult, 'recent' | 'base' | 'changes' | 'signals' | 'explanations' | 'headline'> & { labels: Record<string, { label: string; unit: string; better: string }> }
}

/** Lunes de la semana pasada si hoy es lunes y ya es hora; si no, null. */
export function dueWeek(timezone: string, now: Date): string | null {
  const today = todayLocal(timezone, now)
  if (weekdayMon0(today) !== 0) return null
  if (Number(timeLocal(timezone, now).slice(0, 2)) < REPORT_HOUR) return null
  return addDays(today, -7)
}

/** Genera y guarda el informe de cada usuario al que le toca (una vez por semana). Un fallo no para a los demás. */
export async function runWeeklyReports(store: InsightsStore, now: Date): Promise<{ users: number; created: number; failed: number }> {
  let created = 0
  let failed = 0
  const users = await store.reportUsers()
  for (const u of users) {
    try {
      const tz = safeTimezone(u.timezone)
      const week = dueWeek(tz, now)
      if (!week || (await store.hasReport(u.userId, week))) continue
      const r = await buildChanges(store, u.userId, addDays(week, 6), tz, { allowSensitive: true, now })
      if (!r) continue
      const labels = Object.fromEntries(r.variables.map((v) => [v.key, { label: v.label, unit: v.unit, better: v.better }]))
      const report: WeeklyReport = {
        week_start: week,
        title: r.text.title,
        body: r.text.body,
        data: { recent: r.recent, base: r.base, changes: r.changes.slice(0, 20), signals: r.signals, explanations: r.explanations, headline: r.headline, labels },
      }
      if (await store.saveReport(u.userId, report)) created++
    } catch (e) {
      failed++
      console.error('weekly report', e instanceof Error ? e.message : 'unknown')
    }
  }
  return { users: users.length, created, failed }
}
