// Hoy · el día de tu cumpleaños: felicitación con el resumen de tu último año de entrenos.
import { addDays, todayLocal } from '../../lib/dates'
import { cx } from '../../components/ui'
import { useEffectiveProfile, useGarminMetrics, useWorkouts } from './api'
import { isBirthday, yearSummary } from './body'
import { formatNum as n, formatSigned } from './logic'
import { ageOn } from './vo2'


export function BirthdayCard({ className }: { className?: string }) {
  const profile = useEffectiveProfile()
  const workouts = useWorkouts().data ?? []
  const metrics = useGarminMetrics().data ?? []
  const today = todayLocal()
  if (!isBirthday(profile.birth_date, today)) return null
  const age = ageOn(profile.birth_date, today)
  const from = addDays(today, -365)
  const y = yearSummary(workouts, from, today, profile.weight_kg)
  const vo2 = metrics.filter((m) => m.vo2max && m.date >= from && m.date <= today)
  const delta = vo2.length > 1 ? Math.round((vo2[vo2.length - 1].vo2max! - vo2[0].vo2max!) * 10) / 10 || 0 : null
  const stats = [
    y.sessions ? `${n(y.sessions)} entrenos` : null,
    y.hours ? `${n(y.hours)} h` : null,
    y.runKm ? `${n(y.runKm)} km corriendo` : null,
    y.kcal ? `${n(y.kcal)} kcal` : null,
  ].filter(Boolean)
  return (
    <section className={cx('panel cut flex flex-col gap-1.5 p-4', className)} aria-label="Cumpleaños">
      <h2 className="hud text-[13px] text-accent">¡FELIZ CUMPLEAÑOS!{age !== null ? ` · ${age} AÑOS` : ''}</h2>
      {stats.length > 0 ? (
        <p className="text-[14px] text-text">Tu último año: {stats.join(' · ')}.</p>
      ) : (
        <p className="text-[14px] text-text">Nuevo año, nuevo marcador. A por él.</p>
      )}
      {delta !== null && (
        <p className={cx('text-[13px]', delta > 0 ? 'text-success' : delta < 0 ? 'text-warning' : 'text-muted')}>
          VO2max {formatSigned(delta, 1)} en el año{delta > 0 ? ': cumples años pero tu motor rejuvenece.' : '.'}
        </p>
      )}
    </section>
  )
}
