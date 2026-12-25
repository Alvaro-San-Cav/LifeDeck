// Pestaña «Rendimiento» de Entreno: VO2max, predicciones, ritmos, récords, carga, intensidad, volumen,
// dinámica de carrera y eficiencia. Todo sale de las actividades de Garmin (ver performance.ts).
import { useId, useMemo, useState, type ReactNode } from 'react'
import { Vo2Sheet } from './Vo2Sheet'
import { ZONE_NAMES, zoneOf, zoneRanges } from './body'
import { EMPTY_PROFILE, LEVEL_LABEL, ageOn, level, maxHr, type AthleteProfile } from './vo2'
import { cx } from '../../components/ui'
import { addDays } from '../../lib/dates'
import type { ISODate, Workout } from '../../types/db'
import { formatDuration, formatNum, formatPace, formatSigned } from './logic'
import {
  DISTANCES,
  LONG_RUN_KM,
  EFFECT_LABEL,
  currentVdot,
  dynamicChange,
  effectCounts,
  efficiencySeries,
  formatTime,
  intensityMix,
  isRun,
  loadStatus,
  m,
  personalBests,
  predictions,
  runningDynamics,
  runWeeks,
  sessionLoad,
  trainingPaces,
  trendPct,
  vo2maxSeries,
  type LoadBand,
  type Point,
  type Tone,
} from './performance'
import { BarChart, LineChart, ShareBar, type TipRow } from '../../components/chart'
import { CountUp } from '../../components/CountUp'
import { pickEvenly } from '../../components/chart/logic'

/** De suave a máximo, con los mismos pasos que el resto de niveles de la app. */
const ZONE_COLORS = ['var(--color-subtle)', 'var(--level-1)', 'var(--level-2)', 'var(--level-3)', 'var(--level-4)']
const TONE_CLS: Record<Tone, string> = { good: 'text-success', ok: 'text-warning', poor: 'text-danger' }
const BAND: Record<LoadBand, { label: string; cls: string; copy: string }> = {
  low: { label: 'BAJA', cls: 'text-warning', copy: 'Entrenas menos que tu media del último mes: buen momento para subir poco a poco.' },
  ok: { label: 'ESTABLE', cls: 'text-success', copy: 'Esta semana entrenas parecido a tu media del último mes.' },
  high: { label: 'ALTA', cls: 'text-warning', copy: 'Subida rápida de carga: vigila el cansancio y no añadas más esta semana.' },
  danger: { label: 'MUY ALTA', cls: 'text-danger', copy: 'Más de 1,5× tu media del último mes: es un salto grande. Mete días suaves.' },
}

type DailyVo2 = { date: string; vo2max: number | null; fitness_age: number | null }
/** Constante (no `[]` en la firma) para que el valor por defecto no invalide los useMemo en cada render. */
const NO_DAILY: readonly DailyVo2[] = []

/** Con el año solo si no es el actual: en los ejes no cabe y no aporta. */
const shortDate = (d: ISODate) => {
  const [y, mo, day] = d.split('-').map(Number)
  return new Date(y, mo - 1, day).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: y === new Date().getFullYear() ? undefined : '2-digit' }).replace('.', '')
}
// Con punto de millar desde las 4 cifras (carga, desnivel, potencia) y «−» en los negativos (temperatura bajo cero).
const fmt = formatNum

function Panel({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section className="panel cut flex flex-col gap-3 p-4" aria-labelledby={id}>
      <header className="flex items-baseline justify-between gap-2">
        <h3 id={id} className="hud min-w-0 text-[11px] text-muted">
          <span className="text-accent" aria-hidden>
            //
          </span>{' '}
          {title}
        </h3>
        {right && <span className="shrink-0">{right}</span>}
      </header>
      {children}
    </section>
  )
}

const at = (d: ISODate) => Date.parse(`${d}T12:00:00`)
const day = (x: number) => new Date(x).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: '2-digit' }).replaceAll('.', '')

function Spark({ points, label, name, digits = 1 }: { points: readonly Point[]; label: string; name: string; digits?: number }) {
  if (points.length < 2) return null
  return (
    <LineChart
      series={[{ label: name, color: 'var(--color-accent)', area: true, pts: points.map((p) => ({ x: at(p.date), y: p.value })) }]}
      height={92}
      label={label}
      fmt={(v) => fmt(v, digits)}
      fmtX={day}
      compare={(a, b) => `${b >= a ? '+' : '−'}${fmt(Math.abs(b - a), digits)}`}
    />
  )
}

function Bars({ values, labels, unit, extra, average }: { values: number[]; labels: string[]; unit: string; extra?: (i: number) => TipRow[]; average?: number }) {
  const ticks = new Set(pickEvenly(labels, 3).map((t) => t.i))
  return (
    <BarChart
      name="en la semana"
      label={values.map((v, i) => `${labels[i]}: ${fmt(v, v % 1 ? 1 : 0)} ${unit}`).join('; ')}
      fmt={(v) => `${fmt(v, v % 1 ? 1 : 0)} ${unit}`}
      fmtTick={(v) => fmt(v, v % 1 ? 1 : 0)}
      bars={values.map((v, i) => ({ key: labels[i], title: `Semana del ${labels[i]}`, value: v, strong: i === values.length - 1, tick: ticks.has(i) ? labels[i] : undefined, extra: extra?.(i) }))}
      height={112}
      refs={average ? [{ y: average }] : []}
    />
  )
}

/** Dónde cae el ratio de carga: el tramo estable (0,8–1,3) en el centro y los saltos a la derecha. Mismos topes que loadBand. */
function RatioScale({ ratio, label }: { ratio: number; label: string }) {
  const top = 2
  const pos = (v: number) => `${(Math.min(top, Math.max(0, v)) / top) * 100}%`
  const zones = [
    { to: 0.8, color: 'var(--color-subtle)', name: 'baja' },
    { to: 1.3, color: 'var(--level-1)', name: 'estable' },
    { to: 1.5, color: 'var(--level-3)', name: 'alta' },
    { to: top, color: 'var(--level-4)', name: 'muy alta' },
  ]
  return (
    <div role="img" aria-label={label}>
      <div className="relative h-5">
        <div className="chart-fill absolute inset-x-0 top-1.5 flex h-2 gap-[2px]">
          {zones.map((z, i) => (
            <span key={z.name} style={{ flex: z.to - (zones[i - 1]?.to ?? 0), background: z.color, opacity: ratio < z.to && ratio >= (zones[i - 1]?.to ?? 0) ? 1 : 0.45 }} />
          ))}
        </div>
        <span className="absolute top-0 -ml-[1.5px] h-5 w-[3px] bg-text shadow-[0_0_0_2px_var(--color-surface)] transition-[left] duration-500" style={{ left: pos(ratio) }} />
      </div>
      <div className="chart-axis relative h-3.5">
        {[0.8, 1.3, 1.5].map((v) => (
          <span key={v} className="absolute -translate-x-1/2" style={{ left: pos(v) }}>
            {fmt(v, 1)}
          </span>
        ))}
      </div>
    </div>
  )
}

function Row({ k, v, sub, cls }: { k: string; v: string; sub?: string; cls?: string }) {
  return (
    <li className="flex items-baseline justify-between gap-3">
      <span className="min-w-0 text-[14px] text-text">
        {k}
        {sub && <span className="block text-[11px] text-subtle">{sub}</span>}
      </span>
      <span className={cx('shrink-0 font-mono text-[14px] tabular-nums', cls ?? 'text-text')}>{v}</span>
    </li>
  )
}

/** Los paneles en dos tandas contiguas (marcas y forma / carga y técnica) para que la página los reparta en columnas. */
export interface PerformanceParts {
  form: ReactNode
  /** null sin carreras: solo queda el aviso de `form`. */
  load: ReactNode | null
}

const stack = ({ form, load }: PerformanceParts) => (
  <div className="flex flex-col gap-4">
    {form}
    {load}
  </div>
)

export function PerformancePanel({
  workouts,
  today,
  daily = NO_DAILY,
  profile = EMPTY_PROFILE,
  children = stack,
}: {
  workouts: readonly Workout[]
  today: ISODate
  /** VO2max diario de Garmin (garmin_metrics). */
  daily?: readonly DailyVo2[]
  /** Sexo, edad, altura, peso y FC máx (athlete_profile). */
  profile?: AthleteProfile
  /** Cómo colocar las dos tandas (por defecto, una columna). */
  children?: (parts: PerformanceParts) => ReactNode
}) {
  const [vo2Open, setVo2Open] = useState(false)
  const runs = useMemo(() => workouts.filter(isRun), [workouts])
  // De todos los deportes, como «Tu cuerpo» y el detalle del entreno: una sola FC máx «de tus entrenos».
  const seenMaxHr = useMemo(() => Math.max(0, ...workouts.map((w) => w.max_hr ?? 0)) || null, [workouts])
  const age = ageOn(profile.birth_date, today)
  const hasAdvanced = useMemo(() => workouts.some((w) => w.data?.m || w.data?.zones), [workouts])
  const vo2 = useMemo(() => vo2maxSeries(workouts, daily), [workouts, daily])
  const fitnessAge = [...daily].reverse().find((d) => d.fitness_age)?.fitness_age ?? null
  const vdot = useMemo(() => currentVdot(workouts, today), [workouts, today])
  const pbs = useMemo(() => personalBests(workouts), [workouts])
  const load = useMemo(() => loadStatus(workouts, today), [workouts, today])
  const mix = useMemo(() => intensityMix(workouts, today), [workouts, today])
  const effects = useMemo(() => effectCounts(workouts, today), [workouts, today])
  const weeks = useMemo(() => runWeeks(workouts, today), [workouts, today])
  const dyn = useMemo(() => runningDynamics(workouts, today), [workouts, today])
  // FC máx dentro del memo: así el React Compiler puede conservarlo (con un valor derivado fuera no podía).
  const eff = useMemo(
    () => efficiencySeries(workouts, maxHr(profile, ageOn(profile.birth_date, today), seenMaxHr)?.value),
    [workouts, profile, today, seenMaxHr],
  )

  if (!runs.length && !hasAdvanced) {
    return children({
      form: (
        <p className="panel cut-sm p-4 text-[14px] text-muted">
          Sin carreras todavía. Conecta Garmin (abajo, en «Diario») y sincroniza para ver VO2max, récords, predicciones y carga.
        </p>
      ),
      load: null,
    })
  }

  const lastVo2 = vo2[vo2.length - 1]
  const vo2Now = lastVo2?.value ?? profile.vo2max_running ?? null
  const vo2Level = vo2Now && age !== null && profile.sex ? level(vo2Now, age, profile.sex) : null
  const vo2Ago = vo2.find((p) => p.date >= addDays(today, -90))
  const vo2Delta = lastVo2 && vo2Ago && vo2Ago !== lastVo2 ? lastVo2.value - vo2Ago.value : null
  const preds = vdot?.solid ? predictions(vdot.vdot, vdot.longestKm) : []
  // Distancias sin fondo suficiente: se dice qué falta en vez de inventar un tiempo.
  const far = vdot?.solid ? DISTANCES.filter((d) => vdot.longestKm < (LONG_RUN_KM[d.key] ?? 0)) : []
  const paces = vdot?.solid ? trainingPaces(vdot.vdot) : null
  const thisWeek = weeks[weeks.length - 1]
  const prev3 = weeks.slice(-4, -1)
  const prevAvg = prev3.reduce((s, w) => s + w.km, 0) / (prev3.length || 1)
  const effTrend = trendPct(eff)
  const recentEff = eff.slice(-30)

  const formPart = (
    <>
      {!hasAdvanced && (
        <p className="panel cut-sm p-3 text-[13px] text-warning">
          Faltan métricas avanzadas: pulsa «Sincronizar» en Garmin (pestaña Diario). La primera vez vuelve a leer todo tu historial.
        </p>
      )}

      <Panel title="Forma aeróbica" right={lastVo2 ? <span className="readout-k">Garmin · {shortDate(lastVo2.date)}</span> : null}>
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setVo2Open(true)}
            aria-label={`VO2max ${vo2Now ? fmt(vo2Now, vo2Now % 1 ? 1 : 0) : 'sin dato'}${vo2Level ? `, ${LEVEL_LABEL[vo2Level]} para tu edad` : ''}${
              fitnessAge !== null ? `, edad física ${fitnessAge}` : ''
            }. Ver detalle`}
            className="-m-1 flex flex-col gap-0.5 p-1 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
          >
            <span className="readout-k">VO2max (Garmin) ›</span>
            <span className="readout-v">{vo2Now ? fmt(vo2Now, vo2Now % 1 ? 1 : 0) : '—'}</span>
            {vo2Level ? (
              <span className="text-[11px] text-accent">
                {LEVEL_LABEL[vo2Level]} para tu edad
              </span>
            ) : (
              <span className="text-[11px] text-accent">Rangos y cómo mejorarlo</span>
            )}
            {vo2Delta !== null && (
              <span className={cx('text-[11px]', vo2Delta > 0 ? 'text-success' : vo2Delta < 0 ? 'text-danger' : 'text-subtle')}>
                {formatSigned(vo2Delta, 1)} en 90 días
              </span>
            )}
            {fitnessAge !== null && <span className="text-[11px] text-subtle">Edad física {fitnessAge}</span>}
          </button>
          <div className="flex flex-col gap-0.5">
            <span className="readout-k">VDOT (tus marcas)</span>
            <span className="readout-v">{vdot ? fmt(vdot.vdot, 1) : '—'}</span>
            {vdot && (
              <span className="text-[11px] text-subtle">
                {vdot.effort.label} en {formatTime(vdot.effort.seconds)} · {shortDate(vdot.effort.date)}
              </span>
            )}
          </div>
        </div>
        <Spark points={vo2.slice(-60)} name="VO2max" label="Evolución del VO2max de Garmin" />
        <p className="text-[11px] text-subtle">
          VO2max: estimación de Garmin con FC y ritmo. VDOT: calculado con tu mejor esfuerzo de 5 km o más de los últimos 90 días (Daniels).
        </p>
        <Vo2Sheet
          open={vo2Open}
          onClose={() => setVo2Open(false)}
          today={today}
          series={vo2.filter((p) => p.date >= addDays(today, -365))}
          vdot={vdot?.vdot ?? null}
          paces={paces}
          profile={profile}
          fitnessAge={fitnessAge}
          seenMaxHr={seenMaxHr}
        />
      </Panel>

      {vdot && (
        <Panel title="Predicciones" right={<span className="readout-k">VDOT {fmt(vdot.vdot, 1)}</span>}>
          <ul className="flex flex-col gap-2">
            {preds.map((p) => {
              const pb = pbs.find((b) => b.key === p.key)
              return (
                <Row
                  key={p.key}
                  k={p.label}
                  sub={pb ? `Récord ${formatTime(pb.seconds)}${pb.exact ? '' : ' (aprox.)'}` : undefined}
                  v={`${formatTime(p.seconds)} · ${formatPace(p.pace)}/km`}
                />
              )
            })}
            {far.map((d) => (
              <Row key={d.key} k={d.label} sub={`Sale cuando hagas una tirada de ${LONG_RUN_KM[d.key]} km o más`} v="—" cls="text-subtle" />
            ))}
          </ul>
          {vdot.solid ? (
            <p className="text-[11px] text-subtle">
              Sale de tu mejor esfuerzo de los últimos 90 días, para un día bueno, en llano y sin calor. Tu tirada más larga: {fmt(vdot.longestKm, 0)} km.
            </p>
          ) : (
            <p className="text-[13px] text-muted">
              En los últimos 90 días solo hay rodajes suaves, y de ahí no sale una marca. Corre 3 km o más a tope y aparecerán aquí.
            </p>
          )}
        </Panel>
      )}

      {paces && (
        <Panel title="Ritmos de entrenamiento">
          <ul className="flex flex-col gap-2">
            <Row k="Suave (E)" sub="Rodajes y tirada larga: la mayor parte del volumen" v={`${formatPace(paces.easy[0])}–${formatPace(paces.easy[1])}`} />
            <Row k="Maratón (M)" sub="Ritmo de carrera de maratón" v={formatPace(paces.marathon)} />
            <Row k="Umbral (T)" sub="20–40 min continuos o series de 5–15 min" v={formatPace(paces.threshold)} />
            <Row k="Intervalos (I)" sub="Series de 3–5 min, recuperación similar" v={formatPace(paces.interval)} />
            <Row k="Repeticiones (R)" sub="200–400 m rápidos, recuperación completa" v={formatPace(paces.repetition)} />
          </ul>
          <p className="text-[11px] text-subtle">Min/km según Daniels' Running Formula para tu VDOT. Se actualizan solos al mejorar tus marcas.</p>
        </Panel>
      )}

      <Panel title="Récords">
        {pbs.length ? (
          <ul className="flex flex-col gap-2">
            {DISTANCES.map((d) => {
              const pb = pbs.find((b) => b.key === d.key)
              if (!pb) return null
              return (
                <Row
                  key={d.key}
                  k={d.label}
                  sub={`${shortDate(pb.date)}${pb.title ? ` · ${pb.title}` : ''}${pb.exact ? '' : ' · aprox. de la carrera entera'}`}
                  v={`${formatTime(pb.seconds)} · ${formatPace(pb.seconds / (d.meters / 1000))}/km`}
                />
              )
            })}
          </ul>
        ) : (
          <p className="text-[13px] text-subtle">Sin marcas todavía.</p>
        )}
      </Panel>
    </>
  )

  const loadPart = (
    <>
      <Panel
        title="Carga de entrenamiento"
        right={load.band ? <span className={cx('readout-k', BAND[load.band].cls)}>{BAND[load.band].label}</span> : null}
      >
        <div className="grid grid-cols-3 gap-2">
          <div className="flex flex-col">
            <span className="readout-k">7 días</span>
            <span className="readout-v"><CountUp text={fmt(load.acute)} /></span>
          </div>
          <div className="flex flex-col">
            <span className="readout-k">Media sem.</span>
            <span className="readout-v"><CountUp text={fmt(load.chronic)} /></span>
          </div>
          <div className="flex flex-col">
            <span className="readout-k">Ratio</span>
            <span className={cx('readout-v', load.band ? BAND[load.band].cls : '')}>{load.ratio === null ? '—' : fmt(load.ratio, 2)}</span>
          </div>
        </div>
        {load.ratio !== null && load.band && <RatioScale ratio={load.ratio} label={`Ratio ${fmt(load.ratio, 2)}: ${BAND[load.band].label.toLowerCase()}`} />}
        <p className="text-[13px] text-muted">
          {load.band
            ? BAND[load.band].copy
            : load.comeback
              ? `Vuelves tras ${load.comeback.gapDays} días sin entrenar: durante 3 semanas no hay media con la que compararte. Sube poco a poco.`
              : 'Hacen falta unas 3 semanas con carga registrada para calcular el ratio.'}
        </p>
        <Bars values={load.weeks.map((w) => w.load)} labels={load.weeks.map((w) => shortDate(w.week))} unit="carga" average={load.chronic} />
        <p className="text-[11px] text-subtle">
          Carga de Garmin por sesión (o, si falta, minutos por zona de FC × 1–5). Ratio = 7 días ÷ media semanal de 28 días; por debajo de 1,3 la
          subida es suave. Sirve para ver saltos de carga, no para predecir lesiones. Incluye todos los deportes.
        </p>
      </Panel>

      {mix && (
        <Panel title="Intensidad · 28 días" right={<span className="readout-k">{Math.round(mix.totalMin / 60)} h con FC</span>}>
          <ShareBar
            cols={1}
            label="Reparto por intensidad"
            items={[
              { key: 'low', label: 'Suave (Z1–Z2)', value: mix.low, color: 'var(--level-1)', detail: formatDuration(Math.round(mix.low * mix.totalMin)) },
              { key: 'mid', label: 'Moderado (Z3)', value: mix.mid, color: 'var(--level-3)', detail: formatDuration(Math.round(mix.mid * mix.totalMin)) },
              { key: 'high', label: 'Intenso (Z4–Z5)', value: mix.high, color: 'var(--level-4)', detail: formatDuration(Math.round(mix.high * mix.totalMin)) },
            ]}
          />
          <p className="text-[13px] text-muted">
            {mix.low >= 0.75
              ? 'Buena base: la mayor parte de tu tiempo es suave, como en el modelo 80/20.'
              : mix.mid > 0.3
                ? 'Mucho tiempo en Z3 («tierra de nadie»): haz los rodajes más suaves y las series más intensas.'
                : 'Poco tiempo suave: los fondistas que más mejoran hacen ~80 % de su tiempo en Z1–Z2.'}
          </p>
          {effects.length > 0 && (
            <p className="text-[12px] text-subtle">
              Efecto principal (Garmin): {effects.map((e) => `${EFFECT_LABEL[e.label] ?? e.label} ×${e.count}`).join(' · ')}
            </p>
          )}
          <p className="text-[11px] text-subtle">Distribución polarizada ~80/20 en fondistas (Seiler 2010; Stöggl y Sperlich 2014). Zonas de FC de Garmin.</p>
        </Panel>
      )}

      <Panel title="Volumen de carrera · 12 semanas">
        <Bars values={weeks.map((w) => w.km)} labels={weeks.map((w) => shortDate(w.week))}
          unit="km"
          extra={(i) =>
            weeks[i].runs
              ? [
                  { label: weeks[i].runs === 1 ? 'carrera' : 'carreras', value: String(weeks[i].runs) },
                  { label: 'la más larga', value: `${fmt(weeks[i].longest, 1)} km` },
                ]
              : []
          }
        />
        <ul className="flex flex-col gap-1">
          <Row
            k="Esta semana"
            v={`${fmt(thisWeek.km, 1)} km · ${thisWeek.runs} ${thisWeek.runs === 1 ? 'carrera' : 'carreras'}`}
            sub={prevAvg > 0 ? `${formatSigned(((thisWeek.km - prevAvg) / prevAvg) * 100)} % vs media de las 3 anteriores (${fmt(prevAvg, 1)} km)` : undefined}
          />
          <Row k="Tirada más larga (12 sem.)" v={`${fmt(Math.max(0, ...weeks.map((w) => w.longest)), 1)} km`} />
        </ul>
      </Panel>

      {dyn.length > 0 && (
        <Panel title="Técnica · 30 días">
          <ul className="flex flex-col gap-2">
            {dyn.map((d) => {
              // Diferencia ya redondeada: 171,8 frente a 172,1 no es «-0 · peor», es «igual».
              const ch = dynamicChange(d)
              const unitSuffix = d.def.unit === '%' ? ' %' : ` ${d.def.unit}`
              return (
                <Row
                  key={d.def.key}
                  k={d.def.label}
                  sub={
                    ch === null
                      ? `${d.n} carreras`
                      : ch.delta === 0
                        ? 'igual que los 30 días anteriores'
                        : `${ch.delta > 0 ? '+' : '−'}${fmt(Math.abs(ch.delta), d.def.digits)} vs 30 días anteriores${ch.better ? ' · mejor' : ' · peor'}`
                  }
                  v={`${fmt(d.value, d.def.digits)}${unitSuffix}`}
                  cls={TONE_CLS[d.def.band(d.value)]}
                />
              )
            })}
          </ul>
          <p className="text-[11px] text-subtle">
            Colores según las bandas de Garmin. Si tu cadencia es baja, subirla un 5–10 % reduce la carga en rodilla y cadera (Heiderscheit
            2011). Contacto, oscilación y ratio vertical necesitan banda de pecho o pod de carrera.
          </p>
        </Panel>
      )}

      {recentEff.length >= 4 && (
        <Panel
          title="Eficiencia aeróbica"
          right={
            effTrend !== null ? (
              <span className={cx('readout-k', effTrend > 0 ? 'text-success' : effTrend < 0 ? 'text-danger' : '')}>
                {formatSigned(effTrend, 1)} %
              </span>
            ) : null
          }
        >
          <Spark points={recentEff} name="m/min por ppm" digits={2} label="Velocidad por pulsación en rodajes suaves" />
          <p className="text-[13px] text-muted">
            {effTrend === null
              ? 'Metros por minuto por pulsación en tus rodajes suaves.'
              : effTrend > 1
                ? 'Corres más rápido con las mismas pulsaciones: tu base aeróbica mejora.'
                : effTrend < -1
                  ? 'Más pulsaciones para el mismo ritmo: cansancio, calor o poca base últimamente.'
                  : 'Estable en tus últimos rodajes suaves.'}
          </p>
          <p className="text-[11px] text-subtle">Factor de eficiencia (velocidad ÷ FC media) de rodajes con menos de 10 % en Z4–Z5. Últimos 5 vs 5 anteriores.</p>
        </Panel>
      )}
    </>
  )

  return children({ form: formPart, load: loadPart })
}

/** Métricas avanzadas de una actividad importada (detalle). */
export function WorkoutAdvanced({ w, hrMax = null }: { w: Workout; hrMax?: number | null }) {
  const x = m(w)
  const z = w.data?.zones
  const zTotal = z ? z.reduce((a, b) => a + b, 0) : 0
  const load = sessionLoad(w)
  const items: [string, string][] = []
  if (x.vo2max) items.push(['VO2max', fmt(x.vo2max, 0)])
  if (x.te_aer) items.push(['Efecto aeróbico', fmt(x.te_aer, 1)])
  if (x.te_anaer) items.push(['Efecto anaeróbico', fmt(x.te_anaer, 1)])
  if (load) items.push(['Carga', fmt(load, 0)])
  if (x.cadence) items.push(['Cadencia', `${fmt(x.cadence, 0)} ppm`])
  if (x.stride_cm) items.push(['Zancada', `${fmt(x.stride_cm / 100, 2)} m`])
  if (x.gct_ms) items.push(['Contacto', `${fmt(x.gct_ms, 0)} ms`])
  if (x.vo_cm) items.push(['Oscilación', `${fmt(x.vo_cm, 1)} cm`])
  if (x.vr_pct) items.push(['Ratio vertical', `${fmt(x.vr_pct, 1)} %`])
  if (x.power) items.push(['Potencia', `${fmt(x.power, 0)} W`])
  if (x.speed_max) items.push(['Ritmo máx.', `${formatPace(1000 / x.speed_max)}/km`])
  if (x.elev_loss) items.push(['Desnivel −', `${fmt(x.elev_loss, 0)} m`])
  if (x.resp) items.push(['Respiración', `${fmt(x.resp, 0)} rpm`])
  if (x.temp_max !== undefined) items.push(['Temperatura', `${fmt(x.temp_min ?? x.temp_max, 0)}–${fmt(x.temp_max, 0)} °C`])
  const splits = DISTANCES.filter((d) => x[d.best]).map((d) => `${d.label} ${formatTime(x[d.best])}`)
  const avgZone = hrMax && w.avg_hr ? zoneOf(w.avg_hr, hrMax) : 0
  if (!items.length && !zTotal && !splits.length && !w.data?.te_label && !avgZone) return null
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-2">
      {w.data?.te_label && (
        <span className="hud text-[10px] text-accent">
          {EFFECT_LABEL[w.data.te_label] ?? w.data.te_label}
          {w.data.pr ? ' · RÉCORD' : ''}
        </span>
      )}
      {items.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
          {items.map(([k, v]) => (
            <div key={k} className="flex items-baseline justify-between gap-2">
              <dt className="text-[12px] text-subtle">{k}</dt>
              <dd className="font-mono text-[12px] text-text tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {zTotal > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-[12px] text-subtle">Zonas de FC</span>
          <ShareBar
            cols={1}
            label="Tiempo en cada zona"
            items={z!.map((s, i) => ({
              key: `z${i + 1}`,
              label: `Z${i + 1} ${ZONE_NAMES[i]}`,
              value: s,
              color: ZONE_COLORS[i],
              detail: `${Math.round(s / 60)} min`,
              hint: hrMax ? `${zoneRanges(hrMax)[i][0]}–${zoneRanges(hrMax)[i][1]} ppm` : undefined,
            }))}
          />
        </div>
      )}
      {avgZone > 0 && (
        <span className="text-[12px] text-muted">
          Media {w.avg_hr} ppm · Z{avgZone} ({ZONE_NAMES[avgZone - 1]}) con tu FC máx {hrMax}
        </span>
      )}
      {splits.length > 0 && <span className="font-mono text-[11px] text-muted">Mejores parciales: {splits.join(' · ')}</span>}
    </div>
  )
}
