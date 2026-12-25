// Rendimiento · gasto diario: el que mide el reloj; sin él, basal (Mifflin-St Jeor) × 1,2 + entrenos.
import { Link } from 'react-router-dom'
import { todayLocal } from '../../lib/dates'
import { useEffectiveProfile, useGarminDaily, useWorkouts } from './api'
import { avgEnergy, dayEnergy, measuredEnergy } from './body'
import { ageOn } from './vo2'

const n = (v: number) => v.toLocaleString('es-ES', { useGrouping: 'always' })

export function EnergyCard({ bare = false }: { bare?: boolean }) {
  const profile = useEffectiveProfile()
  const workouts = useWorkouts().data ?? []
  const today = todayLocal()
  const age = ageOn(profile.birth_date, today)
  const measured = measuredEnergy(useGarminDaily(today, 8).data ?? [], workouts, today, profile.weight_kg)
  const day = dayEnergy(workouts, today, profile, age)
  const week = avgEnergy(workouts, today, profile, age, 7)
  if (!day || !week) {
    return (
      <p className="panel cut-sm p-3 text-[13px] text-muted">
        Para estimar tu gasto diario completa sexo, nacimiento, altura y peso en{' '}
        <Link to="/settings#datos-personales" className="font-semibold text-accent underline">
          Ajustes › Datos personales
        </Link>
        .
      </p>
    )
  }
  const rows: [string, number, number][] = measured
    ? [
        ['Sin entrenar', measured.rest, measured.avg - measured.training],
        ['Entrenos', day.training, measured.training],
      ]
    : [
        ['Basal', day.bmr, week.bmr],
        ['Sin entrenar (×1,2)', day.base, week.base],
        ['Entrenos', day.training, week.training],
      ]
  const total = measured ? [measured.rest + day.training, measured.avg] : [day.total, week.total]
  return (
    <div className={bare ? 'flex flex-col gap-2' : 'panel cut flex flex-col gap-2 p-4'}>
      <div className="grid grid-cols-[1fr_auto_auto] items-baseline gap-x-4 gap-y-1 text-[13px]">
        <span />
        <span className="hud text-right text-[10px] text-subtle">HOY</span>
        <span className="hud text-right text-[10px] text-subtle">MEDIA 7 D</span>
        {rows.map(([k, a, b]) => (
          <div key={k} className="contents">
            <span className="text-muted">{k}</span>
            <span className="text-right font-mono tabular-nums text-text">{n(a)}</span>
            <span className="text-right font-mono tabular-nums text-text">{n(b)}</span>
          </div>
        ))}
        <span className="font-semibold text-text">Total kcal</span>
        <span className="text-right font-mono text-[15px] font-semibold tabular-nums text-accent">{n(total[0])}</span>
        <span className="text-right font-mono text-[15px] font-semibold tabular-nums text-accent">{n(total[1])}</span>
      </div>
      <p className="text-[11px] text-subtle">
        {measured
          ? `Media medida por Garmin en ${measured.days} días completos. Hoy: lo que sueles gastar sin entrenar más tus entrenos de hoy.`
          : 'Estimación: basal de Mifflin-St Jeor con tu sexo, edad, altura y peso; entrenos con las kcal de Garmin o por MET (Compendium 2011).'}
      </p>
    </div>
  )
}
