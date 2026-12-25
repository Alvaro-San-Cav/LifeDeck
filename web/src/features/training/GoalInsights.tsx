// Consejo al crear/editar una meta con tus datos personales: metas de peso (ritmo seguro, IMC final, fecha
// realista) y de carrera (predicción actual por VDOT y si llegas a tiempo). Nada si la meta no es de ese tipo.
import type { ReactNode } from 'react'
import { todayLocal, daysBetween } from '../../lib/dates'
import { cx } from '../../components/ui'
import { useEffectiveProfile, useWorkouts } from './api'
import { isWeightGoal, raceAdvice, raceDistance, raceTargetSeconds, weightAdvice } from './body'
import { formatSigned } from './logic'
import { LONG_RUN_KM, currentVdot, formatTime } from './performance'
import { bmiLabel } from './vo2'

const fmt = (v: number, d = 1) => v.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d })
const num = (s: string) => {
  const v = Number(s.replace(',', '.'))
  return s.trim() && Number.isFinite(v) ? v : null
}
const dateEs = (d: string) => {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })
}

const weeks = (n: number) => `${n} ${n === 1 ? 'semana' : 'semanas'}`

function Box({ tone = 'muted', children }: { tone?: 'muted' | 'ok' | 'warn' | 'bad'; children: ReactNode }) {
  const cls = tone === 'ok' ? 'text-success' : tone === 'warn' ? 'text-warning' : tone === 'bad' ? 'text-danger' : 'text-muted'
  return <div className={cx('panel cut-sm flex flex-col gap-1.5 p-3 text-[13px]', cls)}>{children}</div>
}

export function GoalInsights({
  title,
  target,
  unit,
  start,
  deadline,
  onUseStart,
}: {
  title: string
  target: string
  unit: string
  start: string
  deadline: string
  onUseStart: (v: string) => void
}) {
  const profile = useEffectiveProfile()
  const workouts = useWorkouts().data
  const today = todayLocal()
  const dl = deadline || null

  if (isWeightGoal(title, unit)) {
    const t = num(target)
    const s = num(start) ?? profile.weight_kg
    const showUse = !start.trim() && profile.weight_kg
    const a = t && s ? weightAdvice(s, t, today, dl, profile.height_cm) : null
    if (!a && !showUse) return null
    const losing = a ? a.perWeek < 0 || (t !== null && s !== null && t < s) : true
    return (
      <Box tone={a?.pace === 'fast' ? 'warn' : a?.pace === 'ok' ? 'ok' : 'muted'}>
        {a && a.pace !== 'none' && (
          <p>
            {formatSigned(a.perWeek, 2)} kg/semana ({fmt(a.pctWeek)} % de tu peso).{' '}
            {a.pace === 'fast'
              ? losing
                ? 'Demasiado rápido: más de un 1 %/semana suele costar músculo y rebote.'
                : 'Demasiado rápido: más de un 0,5 %/semana suele ser grasa más que músculo.'
              : a.pace === 'slow'
                ? 'Ritmo muy suave: sostenible, pero puedes ser algo más ambicioso.'
                : // El rango que se cita es el de weightAdvice: bajar 0,25–1 %/semana, subir hasta 0,5 %.
                  losing
                  ? 'Ritmo seguro (0,25–1 %/semana).'
                  : 'Ritmo seguro (hasta un 0,5 %/semana).'}
          </p>
        )}
        {a && (
          <p className="text-muted">
            {a.bmiTarget !== null && `IMC final ${fmt(a.bmiTarget)} (${bmiLabel(a.bmiTarget)}). `}
            Fecha realista a ritmo seguro: {dateEs(a.realistic)}.
          </p>
        )}
        {showUse && (
          <button type="button" className="-my-2 inline-flex min-h-11 items-center self-start text-left text-[13px] font-semibold text-accent underline focus-visible:outline-2 focus-visible:outline-accent" onClick={() => onUseStart(String(profile.weight_kg).replace('.', ','))}>
            Usar mi peso actual ({fmt(profile.weight_kg!)} kg) como inicial
          </button>
        )}
      </Box>
    )
  }

  const race = raceDistance(title)
  const sec = race ? raceTargetSeconds(target, unit) : null
  if (!race || !sec) return null
  const v = workouts ? currentVdot(workouts, today) : null
  if (!v) {
    return (
      <Box>
        <p>Cuando tengas una carrera de 5 km o más en los últimos 90 días te diré si {formatTime(sec)} en {race.label.toLowerCase()} es realista.</p>
      </Box>
    )
  }
  if (!v.solid) {
    return (
      <Box>
        <p>En los últimos 90 días solo tienes rodajes suaves: con ellos no se sabe si {formatTime(sec)} es realista. Corre 3 km o más a tope y te lo digo.</p>
      </Box>
    )
  }
  const needKm = race.meters > 40_000 ? LONG_RUN_KM.marathon : race.meters > 20_000 ? LONG_RUN_KM.half : 0
  const weeksLeft = dl && dl > today ? Math.floor(daysBetween(today, dl) / 7) : null
  const r = raceAdvice(race.meters, sec, v.vdot, weeksLeft)
  const tone = r.verdict === 'done' || r.verdict === 'ok' ? 'ok' : r.verdict === 'tight' ? 'warn' : 'bad'
  return (
    <Box tone={tone}>
      <p>
        {v.longestKm < needKm
          ? `Por ritmo te daría para ${race.label.toLowerCase()} en ~${formatTime(r.predicted)}, pero tu tirada más larga es de ${fmt(v.longestKm)} km: sin llegar a ${needKm} km no cuentes con ese tiempo.`
          : `Hoy harías ${race.label.toLowerCase()} en ~${formatTime(r.predicted)} (VDOT ${fmt(r.currentVdot)}).`} Para {formatTime(sec)} necesitas VDOT {fmt(r.neededVdot)}.
      </p>
      <p className="text-muted">
        {r.verdict === 'done'
          ? 'Ya tienes el nivel: es cuestión de afinar ritmo y estrategia el día de la carrera.'
          : `Faltan ${fmt(r.gap)} puntos ≈ ${weeks(r.weeksNeeded)} de entrenamiento constante${
              weeksLeft !== null ? ` y te ${weeksLeft === 1 ? 'queda' : 'quedan'} ${weeks(weeksLeft)}` : ''
            }. ${
              r.verdict === 'ok' ? 'Realista.' : r.verdict === 'tight' ? 'Ajustado: necesitas constancia y series específicas.' : 'Muy ambicioso para el plazo: plantéate una meta intermedia.'
            }`}
      </p>
    </Box>
  )
}
