// Entreno · Rendimiento: «Tu cuerpo». Todo lo que sale de tus datos personales (edad, IMC, FC máx,
// gasto diario, agua, proteína, sueño, zonas). Los datos se meten en Ajustes › Datos personales.
import { Link } from 'react-router-dom'
import type { ISODate, Workout } from '../../types/db'
import { proteinGrams, sleepNeed, trainingMinutes, trainsRegularly, waterLiters, zoneRanges, ZONE_NAMES } from './body'
import { EnergyCard } from './EnergyCard'
import { ageOn, bmi, bmiLabel, maxHr, type AthleteProfile } from './vo2'

const fmt = (v: number, d = 1) => v.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d })

export function BodyPanel({ workouts, today, profile }: { workouts: readonly Workout[]; today: ISODate; profile: AthleteProfile }) {
  const age = ageOn(profile.birth_date, today)
  const seenMax = Math.max(0, ...workouts.map((w) => w.max_hr ?? 0)) || null
  const hr = maxHr(profile, age, seenMax)
  const b = bmi(profile.weight_kg, profile.height_cm)
  const trains = trainsRegularly(workouts, today)
  const trainedToday = trainingMinutes(workouts, today)
  const hasAny = age !== null || profile.weight_kg || hr

  if (!hasAny) {
    return (
      <p className="panel cut-sm p-4 text-[13px] text-muted">
        Mete tu sexo, nacimiento, altura y peso en{' '}
        <Link to="/settings#datos-personales" className="font-semibold text-accent underline">
          Ajustes › Datos personales
        </Link>{' '}
        (o sincroniza Garmin) para ver tu gasto diario, agua, proteína, sueño y zonas de pulso.
      </p>
    )
  }

  const rows: [string, string, string?][] = []
  if (profile.weight_kg) {
    const l = waterLiters(profile.weight_kg, trainedToday)
    rows.push(['Agua', `${fmt(l)} L hoy`, trainedToday ? `${fmt(waterLiters(profile.weight_kg))} L base + 0,5 L por hora entrenada` : '35 ml/kg; +0,5 L por hora entrenada'])
    rows.push(['Proteína', `${proteinGrams(profile.weight_kg, trains)} g/día`, trains ? '1,6 g/kg: entrenas con regularidad' : '0,8 g/kg; 1,6 si entrenas'])
  }
  if (age !== null) {
    const [lo, hi] = sleepNeed(age)
    rows.push(['Sueño', `${lo}–${hi} h`, 'para tu edad'])
  }

  return (
    <section className="panel cut flex flex-col gap-3 p-4" aria-label="Tu cuerpo">
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="hud text-[11px] text-muted">
          <span className="text-accent">//</span> Tu cuerpo
        </h3>
        <Link to="/settings#datos-personales" className="readout-k -my-3 py-3 pl-3 text-accent">
          Editar datos ›
        </Link>
      </header>

      <div className="grid grid-cols-3 gap-3">
        <div className="flex flex-col gap-0.5">
          <span className="readout-k">Edad</span>
          <span className="readout-v">{age ?? '—'}</span>
          <span className="text-[11px] text-subtle">años</span>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="readout-k">IMC</span>
          <span className="readout-v">{b !== null ? fmt(b) : '—'}</span>
          <span className="text-[11px] text-subtle">{b !== null ? bmiLabel(b) : 'falta peso o altura'}</span>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="readout-k">FC máx</span>
          <span className="readout-v">{hr?.value ?? '—'}</span>
          <span className="text-[11px] text-subtle">
            {hr ? (hr.source === 'perfil' ? 'medida' : hr.source === 'entrenos' ? 'de tus entrenos' : 'estimada por edad') : 'falta edad'}
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t border-border pt-3">
        <span className="hud text-[11px] text-muted">Gasto diario</span>
        <EnergyCard bare />
      </div>

      {rows.length > 0 && (
        <ul className="flex flex-col gap-2 border-t border-border pt-3">
          {rows.map(([k, v, sub]) => (
            <li key={k} className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 text-[14px] text-text">
                {k}
                {sub && <span className="block text-[11px] text-subtle">{sub}</span>}
              </span>
              <span className="shrink-0 font-mono text-[14px] text-text tabular-nums">{v}</span>
            </li>
          ))}
        </ul>
      )}

      {hr && (
        <div className="flex flex-col gap-1 border-t border-border pt-3">
          <span className="hud text-[11px] text-muted">Zonas de pulso</span>
          <ul className="flex flex-col gap-1">
            {zoneRanges(hr.value).map(([lo, hi], i) => (
              <li key={i} className="flex justify-between text-[13px]">
                <span className="text-muted">
                  Z{i + 1} · {ZONE_NAMES[i]}
                </span>
                <span className="font-mono tabular-nums text-text">
                  {lo}–{hi} ppm
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-[11px] text-subtle">
        Mifflin-St Jeor · Compendium 2011 · EFSA · ISSN (Morton 2018) · National Sleep Foundation · zonas al 50–100 % de la FC máx.
      </p>
    </section>
  )
}
