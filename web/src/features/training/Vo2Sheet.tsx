// Ficha del VO2max (se abre al tocarlo en Rendimiento): tu nivel para tu edad y sexo, historial, peso,
// salud y un plan para subirlo con tus pulsaciones y ritmos. Los datos personales se editan en Ajustes.
import { type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Sheet, cx } from '../../components/ui'
import { addDays } from '../../lib/dates'
import type { ISODate } from '../../types/db'
import { formatPace, formatSigned } from './logic'
import type { Point, TrainingPaces } from './performance'
import {
  LEVELS,
  LEVEL_LABEL,
  LEVEL_PCT,
  absoluteVo2,
  ageOn,
  bmi,
  decadeLabel,
  expectedGain,
  fitnessAgeEstimate,
  hrRange,
  kgForTarget,
  level,
  maxHr,
  nextLevel,
  thresholds,
  vo2AtWeight,
  type AthleteProfile,
  type Vo2Level,
} from './vo2'

const LEVEL_COLOR: Record<Vo2Level, string> = {
  poor: 'var(--color-danger)',
  fair: 'color-mix(in srgb, var(--color-warning) 55%, var(--color-danger))',
  good: 'var(--color-warning)',
  excellent: 'var(--color-success)',
  superior: 'var(--color-accent)',
}
const fmt = (v: number, d = 1) => v.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d })

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-t border-border pt-3" aria-label={title}>
      <h3 className="hud text-[11px] text-muted">
        <span className="text-accent" aria-hidden>
          //
        </span>{' '}
        {title}
      </h3>
      {children}
    </section>
  )
}

/** Barra con las 5 bandas de tu edad/sexo y tu marca. */
function LevelBar({ vo2, t, label }: { vo2: number; t: [number, number, number, number]; label: string }) {
  const lo = Math.min(t[0] - 6, vo2 - 2)
  const hi = Math.max(t[3] + 6, vo2 + 2)
  const pos = (v: number) => ((v - lo) / (hi - lo)) * 100
  const edges = [lo, ...t, hi]
  return (
    <div className="flex flex-col gap-1">
      <div className="relative h-3 w-full" role="img" aria-label={label}>
        {LEVELS.map((lv, i) => (
          <span
            key={lv}
            className="absolute top-0 h-3"
            style={{ left: `${pos(edges[i])}%`, width: `${pos(edges[i + 1]) - pos(edges[i])}%`, background: LEVEL_COLOR[lv], opacity: 0.75 }}
          />
        ))}
        <span
          aria-hidden
          className="absolute -top-1 h-5 w-[3px] bg-text shadow-[0_0_6px_var(--color-text)]"
          style={{ left: `calc(${pos(vo2)}% - 1px)` }}
        />
      </div>
      <div className="relative h-4 font-mono text-[10px] text-subtle" aria-hidden>
        {t.map((v) => (
          <span key={v} className="absolute -translate-x-1/2" style={{ left: `${pos(v)}%` }}>
            {fmt(v)}
          </span>
        ))}
      </div>
    </div>
  )
}

function Spark({ points }: { points: readonly Point[] }) {
  if (points.length < 2) return <p className="text-[13px] text-subtle">Aún no hay suficiente historial.</p>
  const W = 300
  const H = 64
  const vs = points.map((p) => p.value)
  const lo = Math.min(...vs) - 0.5
  const hi = Math.max(...vs) + 0.5
  const t0 = Date.parse(points[0].date)
  const t1 = Date.parse(points[points.length - 1].date)
  const x = (d: string) => ((Date.parse(d) - t0) / Math.max(1, t1 - t0)) * W
  const y = (v: number) => H - 4 - ((v - lo) / (hi - lo)) * (H - 8)
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')
  return (
    <figure className="m-0 chart-scan">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart-line-reveal block h-auto w-full" role="img" aria-label={`VO2max de ${fmt(vs[0])} a ${fmt(vs[vs.length - 1])}`}>
        <path d={d} fill="none" stroke="var(--color-accent)" strokeWidth={1.5} />
      </svg>
      <figcaption className="flex justify-between text-[11px] text-subtle">
        <span>{points[0].date.split('-').reverse().join('/')}</span>
        <span>
          mín. {fmt(Math.min(...vs))} · máx. {fmt(Math.max(...vs))}
        </span>
        <span>{points[points.length - 1].date.split('-').reverse().join('/')}</span>
      </figcaption>
    </figure>
  )
}

export function Vo2Sheet({
  open,
  onClose,
  today,
  series,
  vdot,
  paces,
  profile,
  fitnessAge,
  seenMaxHr,
}: {
  open: boolean
  onClose: () => void
  today: ISODate
  /** VO2max de Garmin por día. */
  series: readonly Point[]
  vdot: number | null
  paces: TrainingPaces | null
  profile: AthleteProfile
  fitnessAge: number | null
  /** FC más alta vista en tus entrenos. */
  seenMaxHr: number | null
}) {
  const last = series[series.length - 1]
  const vo2 = last?.value ?? profile.vo2max_running ?? vdot
  const source = last ? 'Garmin' : profile.vo2max_running ? 'Garmin (perfil)' : vdot ? 'VDOT de tus marcas' : null
  const age = ageOn(profile.birth_date, today)
  const sex = profile.sex
  const lv = vo2 && age !== null && sex ? level(vo2, age, sex) : null
  const t = age !== null && sex ? thresholds(age, sex) : null
  const next = vo2 && age !== null && sex ? nextLevel(vo2, age, sex) : null
  const fAge = fitnessAge ?? (vo2 && sex ? fitnessAgeEstimate(vo2, sex) : null)
  const hrMax = maxHr(profile, age, seenMaxHr)
  const yearAgo = series.find((p) => p.date >= addDays(today, -365))
  const change = last && yearAgo && yearAgo !== last ? last.value - yearAgo.value : null
  const w = profile.weight_kg
  const b = bmi(w, profile.height_cm)
  const needProfile = age === null || !sex
  const kgToNext = vo2 && w && next ? kgForTarget(vo2, w, next.target) : null
  const weightTip =
    b === null ? null : b >= 25 && next && kgToNext ? `Solo con bajar ${fmt(kgToNext)} kg (con la misma forma) llegarías a «${LEVEL_LABEL[next.level]}».` : b < 25 ? 'Con tu peso actual, céntrate en el entrenamiento, no en bajar peso.' : null

  return (
    <Sheet open={open} onClose={onClose} title="VO2max">
      <div className="flex flex-col gap-4 pb-4">
        {vo2 ? (
          <div className="flex flex-col gap-2">
            <div className="flex items-end justify-between gap-3">
              <div className="flex flex-col">
                <span className="readout-k">{source}</span>
                <span className="font-display text-[44px] leading-none font-bold tabular-nums">{fmt(vo2, vo2 % 1 ? 1 : 0)}</span>
                <span className="text-[12px] text-subtle">ml/kg/min</span>
              </div>
              {lv && (
                <div className="flex flex-col items-end">
                  <span className="hud text-[14px]" style={{ color: LEVEL_COLOR[lv] }}>
                    {LEVEL_LABEL[lv].toUpperCase()}
                  </span>
                  <span className="text-[11px] text-subtle">
                    {LEVEL_PCT[lv]} · {sex === 'male' ? 'hombres' : 'mujeres'} {decadeLabel(age!)}
                  </span>
                </div>
              )}
            </div>
            {t && <LevelBar vo2={vo2} t={t} label={`${fmt(vo2)} sobre las bandas de tu edad: ${lv ? LEVEL_LABEL[lv] : ''}`} />}
            {next ? (
              <p className="text-[14px] text-text">
                Te faltan <b>{fmt(next.gap)} puntos</b> para «{LEVEL_LABEL[next.level]}» ({fmt(next.target)}).
              </p>
            ) : lv === 'superior' ? (
              <p className="text-[14px] text-success">Estás en el 5 % más alto para tu edad y sexo.</p>
            ) : null}
            {fitnessAge === null && fAge !== null && fAge <= 20 ? (
              <p className="text-[13px] text-success">Estás en la media de 20–29 años o por encima.</p>
            ) : fAge !== null && age !== null && (
              <p className={cx('text-[13px]', fAge <= age ? 'text-success' : 'text-warning')}>
                Edad física {fAge} años{fitnessAge === null ? ' (aprox.)' : ' (Garmin)'} frente a tus {age}.
              </p>
            )}
          </div>
        ) : (
          <p className="text-[14px] text-muted">
            Garmin aún no ha estimado tu VO2max. Necesita carreras al aire libre con GPS y pulso (de muñeca o banda) de al menos 10 min por
            encima del 70 % de tu FC máxima. Sincroniza después de un par de carreras así.
          </p>
        )}

        {needProfile && (
          <div className="panel cut-sm flex flex-col gap-2 p-3">
            <p className="text-[13px] text-warning">
              Para comparar tu VO2max con gente de tu edad y sexo y calcular tus pulsaciones hacen falta tu sexo y tu fecha de nacimiento.
            </p>
            <Link to="/settings#datos-personales" onClick={onClose} className="text-[14px] font-semibold text-accent underline">
              Completar en Ajustes › Datos personales
            </Link>
          </div>
        )}

        {t && (
          <Block title={`Rangos · ${sex === 'male' ? 'hombres' : 'mujeres'} ${decadeLabel(age!)}`}>
            <ul className="flex flex-col gap-1">
              {[...LEVELS].reverse().map((l) => {
                const i = LEVELS.indexOf(l)
                const range = i === 0 ? `< ${fmt(t[0])}` : i === 4 ? `≥ ${fmt(t[3])}` : `${fmt(t[i - 1])}–${fmt(t[i] - 0.1)}`
                return (
                  <li key={l} className={cx('flex items-center justify-between gap-2 text-[13px]', l === lv ? 'font-semibold text-text' : 'text-muted')}>
                    <span className="flex items-center gap-2">
                      <span aria-hidden className="inline-block h-2 w-2" style={{ background: LEVEL_COLOR[l] }} />
                      {LEVEL_LABEL[l]} <span className="text-[11px] text-subtle">{LEVEL_PCT[l]}</span>
                      {l === lv && <span className="text-[11px] text-accent">← tú</span>}
                    </span>
                    <span className="font-mono tabular-nums">{range}</span>
                  </li>
                )
              })}
            </ul>
            <p className="text-[11px] text-subtle">Tabla de Garmin basada en datos de The Cooper Institute. Percentiles aproximados.</p>
          </Block>
        )}

        {series.length > 1 && (
          <Block title="Historial">
            <Spark points={series} />
            {change !== null && (
              <p className={cx('text-[13px]', change > 0 ? 'text-success' : change < 0 ? 'text-danger' : 'text-muted')}>
                {formatSigned(change, 1)} en el último año.
              </p>
            )}
            {vdot && last && (
              <p className="text-[12px] text-subtle">
                Tu VDOT por marcas es {fmt(vdot)}. {Math.abs(vdot - last.value) <= 3 ? 'Encaja con Garmin.' : vdot > last.value ? 'Tus marcas son mejores que lo que estima Garmin.' : 'Garmin te da más de lo que demuestran tus marcas: para prever tiempos, fíate del VDOT.'}
              </p>
            )}
          </Block>
        )}

        {vo2 && (
          <Block title="Salud">
            <p className="text-[13px] text-text">
              En estudios con mucha gente, cada 3,5 puntos más (1 MET) van con ~13 % menos mortalidad por cualquier causa. Es una media de grupos: no
              dice lo que ganarías tú por subir.
            </p>
            <p className="text-[11px] text-subtle">Kodama 2009 (JAMA); el beneficio sigue hasta los niveles más altos (Mandsager 2018).</p>
          </Block>
        )}

        {vo2 && w && (
          <Block title="Peso y VO2max">
            <p className="text-[13px] text-text">
              El VO2max va por kilo: {fmt(vo2)} × {fmt(w)} kg = <b>{fmt(absoluteVo2(vo2, w), 2)} L/min</b> de oxígeno.
            </p>
            <ul className="flex flex-col gap-1 font-mono text-[12px] text-muted">
              {[-3, -1, 1, 3].map((d) => (
                <li key={d} className="flex justify-between">
                  <span>
                    {d > 0 ? '+' : '−'}
                    {Math.abs(d)} kg ({fmt(w + d)} kg)
                  </span>
                  <span>{fmt(vo2AtWeight(vo2, w, w + d))}</span>
                </li>
              ))}
            </ul>
            {weightTip && <p className="text-[12px] text-subtle">{weightTip}</p>}
          </Block>
        )}

        <Block title="Cómo subirlo">
          {lv && (
            <p className="text-[13px] text-text">
              Con tu nivel es realista ganar {expectedGain(lv)[0]}–{expectedGain(lv)[1]} puntos en 8–12 semanas de entrenamiento constante.
            </p>
          )}
          <ol className="flex list-decimal flex-col gap-2 pl-5 text-[13px] text-text">
            <li>
              <b>1 sesión de 4×4 min</b> al 90–95 % de tu FC máx
              {hrMax ? ` (${hrRange(hrMax.value, 0.9, 0.95).join('–')} ppm)` : ''}
              {paces ? `, ~${formatPace(paces.interval)}/km` : ''}, con 3 min de trote suave entre series. Es lo que más sube el VO2max.
            </li>
            <li>
              <b>1 sesión de umbral</b>: 20–30 min continuos o 3×10 min{paces ? ` a ${formatPace(paces.threshold)}/km` : ''}
              {hrMax ? ` (${hrRange(hrMax.value, 0.85, 0.9).join('–')} ppm)` : ''}.
            </li>
            <li>
              <b>El resto suave</b> (~80 % del tiempo)
              {hrMax ? ` a ${hrRange(hrMax.value, 0.6, 0.75).join('–')} ppm` : ''}
              {paces ? `, ${formatPace(paces.easy[0])}–${formatPace(paces.easy[1])}/km` : ''}, con una tirada larga a la semana.
            </li>
            <li>Sube el volumen semanal poco a poco y deja al menos un día fácil tras cada sesión dura. Dormir bien es parte del plan.</li>
          </ol>
          {hrMax && (
            <p className="text-[11px] text-subtle">
              FC máx {hrMax.value} ppm ({hrMax.source === 'perfil' ? 'la de tu perfil' : hrMax.source === 'entrenos' ? 'la más alta de tus entrenos' : 'estimada por edad: 208 − 0,7 × edad'}).
            </p>
          )}
          <p className="text-[11px] text-subtle">
            4×4 al 90–95 %: Helgerud 2007 (MSSE). HIIT frente a continuo: Milanović 2015 (Sports Med). Ritmos de Daniels para tu VDOT.
          </p>
        </Block>

      </div>
    </Sheet>
  )
}

