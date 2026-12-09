// Diario · un día de salud de Garmin: pasos, pulso frente a tu base, estrés y curva de pulso con los entrenos marcados.
// Flechas (o el calendario) para ir a días pasados con datos.
import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Kpi, Panel } from '../../components/media'
import { cx } from '../../components/ui'
import { addDays } from '../../lib/dates'
import type { Workout } from '../../types/db'
import { useGarminDaily, useGarminHr } from './api'
import { HrChart, type HrBand } from './HrChart'
import { avgOf, dataDays, dayIntensity, hrvStatusLabel, latestDay, rhrCheck, stepDay, stressLabel } from './health'
import { formatSigned, localDay } from './logic'
import { ReadinessCard } from './ReadinessCard'

// `|| 0` evita «-0» cuando una diferencia redondea a cero.
const n = (v: number) => (Math.round(v) || 0).toLocaleString('es-ES', { useGrouping: 'always' })
/** Historial que se puede recorrer hacia atrás. */
const HISTORY_DAYS = 365

function dayTitle(d: string, today: string): string {
  if (d === today) return 'Hoy'
  if (d === addDays(today, -1)) return 'Ayer'
  const [y, m, day] = d.split('-').map(Number)
  const s = new Date(y, m - 1, day).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: y === Number(today.slice(0, 4)) ? undefined : 'numeric' })
  return s.charAt(0).toUpperCase() + s.slice(1).replace(/\./g, '')
}

export function DailyHealthPanel({ today, workouts }: { today: string; workouts: readonly Workout[] }) {
  const q = useGarminDaily(today, HISTORY_DAYS)
  const rows = useMemo(() => q.data ?? [], [q.data])
  const days = useMemo(() => dataDays(rows, today), [rows, today])
  const latest = latestDay(rows, today)?.date ?? null
  const [picked, setPicked] = useState<string | null>(null)
  const date = picked ?? latest ?? today
  const hr = useGarminHr(date)

  const bands = useMemo<HrBand[]>(
    () =>
      workouts
        .filter((w) => localDay(w.started_at) === date && w.duration_min)
        .map((w) => {
          const from = Date.parse(w.started_at)
          return { from, to: from + (w.duration_min ?? 0) * 60_000, label: w.title || 'Entreno' }
        }),
    [workouts, date],
  )

  if (q.isPending || !latest) return null
  const r = rows.find((x) => x.date === date) ?? null
  const prev = stepDay(days, date, -1)
  const next = stepDay(days, date, 1)
  // Medias de los 7 días anteriores al día visto (sin contarlo).
  const steps7 = avgOf(rows, 'steps', addDays(date, -1))
  const rc = rhrCheck(rows, date)
  const intensity = r ? dayIntensity(r) : null

  const nav = (
    <div className="-my-2 -mr-2 flex items-center">
      <button type="button" className="press grid h-11 w-11 place-items-center text-muted disabled:opacity-30" aria-label="Día anterior" disabled={!prev} onClick={() => prev && setPicked(prev)}>
        <ChevronLeft size={18} aria-hidden />
      </button>
      {/* El input de fecha invisible cubre todo el rótulo: tocarlo abre el calendario nativo. */}
      <label className="relative flex min-h-11 items-center px-1 focus-within:shadow-[inset_0_0_0_1px_var(--color-accent)]">
        <span className="hud text-[11px] whitespace-nowrap text-text">{dayTitle(date, today)}</span>
        <input
          type="date"
          aria-label="Elegir día"
          className="absolute inset-0 w-full opacity-0"
          min={days[0]}
          max={today}
          value={date}
          onChange={(e) => e.target.value && setPicked(e.target.value)}
        />
      </label>
      <button type="button" className="press grid h-11 w-11 place-items-center text-muted disabled:opacity-30" aria-label="Día siguiente" disabled={!next} onClick={() => next && setPicked(next)}>
        <ChevronRight size={18} aria-hidden />
      </button>
    </div>
  )

  return (
    <Panel title="Salud del día" right={nav}>
      <ReadinessCard rows={rows} date={date} workouts={workouts} />
      {!r ? (
        <p className="py-4 text-center text-[13px] text-muted">Sin datos de Garmin este día.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Kpi
            k="Pasos"
            v={r.steps !== null ? n(r.steps) : '—'}
            sub={[
              r.step_goal ? `meta ${n(r.step_goal)}` : null,
              steps7 !== null && r.steps !== null ? `${formatSigned(r.steps - steps7)} vs semana` : null,
              r.distance_m ? `${(r.distance_m / 1000).toFixed(1).replace('.', ',')} km` : null].filter(Boolean).join(' · ') || undefined}
            tone={r.steps !== null && r.step_goal ? (r.steps >= r.step_goal ? 'success' : undefined) : undefined}
          />
          <Kpi
            k="Pulso en reposo"
            v={r.rhr !== null ? `${r.rhr} ppm` : '—'}
            sub={rc ? `${rc.delta > 0 ? '+' : ''}${rc.delta} vs tu base (${rc.base})` : undefined}
            tone={rc?.level === 'high' ? 'danger' : rc?.level === 'low' ? 'success' : undefined}
          />
          <Kpi k="Estrés medio" v={r.stress_avg !== null ? String(r.stress_avg) : '—'} sub={stressLabel(r.stress_avg)} tone={r.stress_avg !== null && r.stress_avg > 50 ? 'danger' : undefined} />
          <Kpi k="Intensidad" v={intensity !== null ? `${intensity} min` : '—'} sub={[r.floors ? `${r.floors} pisos` : null, r.kcal_active ? `${n(r.kcal_active)} kcal activas` : null].filter(Boolean).join(' · ') || undefined} />
        </div>
      )}
      {r && (rc || r.hrv_night !== null) && (
        <p className={cx('text-[13px]', rc?.level === 'high' ? 'text-danger' : rc?.level === 'watch' ? 'text-warning' : 'text-muted')}>
          {rc?.advice}
          {r.hrv_night !== null && (
            <span className="text-subtle">
              {rc ? ' ' : ''}VFC nocturna {r.hrv_night} ms{r.hrv_status ? ` (${hrvStatusLabel(r.hrv_status)})` : ''}.
            </span>
          )}
        </p>
      )}
      {hr.data && hr.data.length > 1 && <HrChart pts={hr.data} date={date} bands={bands} />}
    </Panel>
  )
}
