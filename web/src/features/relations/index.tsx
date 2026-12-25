// Relaciones: eliges un objetivo (sueño, ánimo, VFC, gasto…) y ves qué otras variables de TODAS las fuentes se mueven
// con él, el mismo día o el anterior. Solo salen las que se repiten en las dos mitades del periodo y superan al azar.
import { useMemo, useState } from 'react'
import { Panel } from '../../components/media'
import { EmptyState, Page, Segmented, cx } from '../../components/ui'
import { IconChip } from '../../components/hudIcons'
import { todayLocal } from '../../lib/dates'
import { inSentence } from '../../lib/factFormat'
import { MIN_PAIRS, pairs, relations, strength, type FactDay, type FactVar, type Relation } from '../../lib/relations'
import { isSupabaseConfigured } from '../../lib/supabase'
import { WINDOWS, useFacts, type WindowDays } from './api'
import { fmtDiff, fmtValue, lagLabel, sentence, tone } from './format'

const SELECT =
  'w-full min-h-12 bg-surface-2 px-3 text-text shadow-[inset_0_0_0_1px_var(--color-border)] outline-none focus:shadow-[inset_0_0_0_1px_var(--color-accent)]'
const WINDOW_OPTS = WINDOWS.map((d) => ({ value: String(d), label: d === 365 ? '1 año' : `${d} días` }))
/** Objetivo por defecto: el primero de estos que tenga datos de sobra. */
const DEFAULT_TARGETS = ['sleep_score', 'sleep_hours', 'mood', 'hrv', 'steps', 'habit_rate']
const TONE = { good: 'text-success', bad: 'text-warning', neutral: 'text-text' } as const

export function RelationsPage() {
  const [win, setWin] = useState<WindowDays>(180)
  const [picked, setPicked] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const q = useFacts(win)
  const facts = q.data
  const today = todayLocal()
  // Hoy va a medias (pasos parciales, ceros de «aún no» en entreno o gasto): se cruza hasta ayer.
  const days = useMemo(() => (facts?.days ?? []).filter((d) => d.date < today), [facts, today])

  // Los recuentos salen de esos mismos días (los de `facts.counts` cuentan hoy): si no, una variable con 14 días
  // contando hoy entraría como objetivo sin poder cruzarse, y la cobertura no cuadraría con la cabecera.
  const counts = useMemo(
    () => Object.fromEntries((facts?.variables ?? []).map((v): [string, number] => [v.key, days.filter((d) => (d.v[v.key] ?? null) !== null).length])),
    [facts, days],
  )

  const usable = useMemo(() => (facts?.variables ?? []).filter((v) => (counts[v.key] ?? 0) >= MIN_PAIRS), [facts, counts])
  const fallback = DEFAULT_TARGETS.map((k) => usable.find((v) => v.key === k)).find((v): v is FactVar => v !== undefined)
  const target: FactVar | null = usable.find((v) => v.key === picked) ?? fallback ?? usable[0] ?? null
  const result = useMemo(() => (facts && target ? relations(days, facts.variables, target.key) : null), [facts, days, target])
  const byKey = useMemo(() => new Map((facts?.variables ?? []).map((v): [string, FactVar] => [v.key, v])), [facts])
  const groups = useMemo(() => {
    const m = new Map<string, FactVar[]>()
    for (const v of usable) m.set(v.group, [...(m.get(v.group) ?? []), v])
    return [...m.entries()]
  }, [usable])

  return (
    <Page title="Relaciones" subtitle="qué mueve qué · todas tus fuentes">
      <div className="flex flex-col gap-4">
        {!isSupabaseConfigured ? (
          <EmptyState icon={<IconChip size={22} />} title="Sin conexión a datos" hint="Configura Supabase para cruzar tus datos." />
        ) : q.isPending ? (
          <EmptyState icon={<IconChip size={22} />} title="Cruzando tus datos…" hint="Se leen todas las fuentes del periodo; tarda unos segundos." />
        ) : q.isError || !facts ? (
          <EmptyState icon={<IconChip size={22} />} title="No se pudo cargar" hint="Inténtalo de nuevo en un momento." />
        ) : !target ? (
          <EmptyState
            icon={<IconChip size={22} />}
            title="Aún faltan datos"
            hint={`Hace falta alguna variable con al menos ${MIN_PAIRS} días de datos en el periodo. Prueba con un periodo más largo.`}
          />
        ) : (
          // Escritorio: objetivo, periodo y explicación a la izquierda; los factores a la derecha.
          // En móvil los envoltorios son `contents`: todo sigue en la misma columna y con el mismo espaciado.
          <div className="contents lg:grid lg:grid-cols-[minmax(280px,1fr)_minmax(0,1.7fr)] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-8">
            <div className="contents lg:col-start-1 lg:row-start-1 lg:flex lg:flex-col lg:gap-4">
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-1">
                <span className="readout-k">Objetivo</span>
                <select
                  className={SELECT}
                  value={target.key}
                  onChange={(e) => {
                    setPicked(e.target.value)
                    setOpen(null)
                  }}
                >
                  {groups.map(([g, vars]) => (
                    <optgroup key={g} label={g.charAt(0).toUpperCase() + g.slice(1)}>
                      {vars.map((v) => (
                        <option key={v.key} value={v.key}>
                          {v.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <Segmented label="Periodo" value={String(win)} options={WINDOW_OPTS} onChange={(v) => setWin(Number(v) as WindowDays)} />
            </div>

            {result && (
              <p className="text-[12px] text-muted">
                {result.targetDays} días con dato de <span className="text-text">{inSentence(target.label)}</span>.{' '}
                {result.tested === 1 ? 'Se ha mirado 1 factor' : `Se han mirado ${result.tested} factores`}:{' '}
                <span className="text-text">{result.found.length}</span> {result.found.length === 1 ? 'aguanta' : 'aguantan'} la prueba
                {result.discarded > 0 &&
                  ` y ${result.discarded} ${result.discarded === 1 ? 'se descarta (podría ser casualidad)' : 'se descartan (podrían ser casualidad)'}`}
                .
              </p>
            )}

            </div>
            <div className="contents lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:flex lg:flex-col lg:gap-4">
            {result && result.found.length === 0 && (
              <Panel title="Nada firme todavía">
                <p className="text-[13px] text-muted">
                  Nada de lo que se ha mirado se mueve con {inSentence(target.label)} más de lo que se movería por casualidad. Con más semanas de datos
                  puede ir saliendo algo; mientras tanto, mejor no sacar conclusiones.
                </p>
              </Panel>
            )}

            {result?.found.map((r) => {
              const d = byKey.get(r.driver)
              if (!d) return null
              const id = `${r.driver}:${r.lag}`
              const isOpen = open === id
              const tn = tone(target, r.diff)
              return (
                <section key={id} className="panel cut-sm flex flex-col gap-2 p-3">
                  <button type="button" className="press flex flex-col gap-2 text-left" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : id)}>
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="text-[15px] text-text">{d.label}</span>
                      <span className={cx('shrink-0 font-mono text-[15px] tabular', TONE[tn])}>{fmtDiff(target, r.diff)}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="hud text-[10px] text-accent">{lagLabel(r.lag).toUpperCase()}</span>
                      <span className="h-1.5 flex-1 bg-surface-2" role="img" aria-label={`Relación ${strength(r.rho)}`}>
                        <span className={cx('block h-1.5', r.rho > 0 ? 'bg-accent' : 'bg-accent-2')} style={{ width: `${Math.min(100, Math.abs(r.rho) * 100)}%` }} />
                      </span>
                      <span className="shrink-0 text-[11px] text-subtle">
                        {strength(r.rho)} · {r.rho > 0 ? 'a más, más' : 'a más, menos'} · {r.n} días
                      </span>
                    </span>
                    <span className="text-[12px] text-muted">{sentence(r, d, target)}</span>
                  </button>
                  {isOpen && <Scatter days={days} r={r} driver={d} target={target} />}
                </section>
              )
            })}

            </div>
            {/* Escritorio: la explicación y la cobertura bajo los controles, para no dejar vacía la columna izquierda. */}
            <div className="contents lg:col-start-1 lg:row-start-2 lg:mt-4 lg:flex lg:flex-col lg:gap-4">
            <Panel title="Cómo leerlo">
              <ul className="flex list-disc flex-col gap-1 pl-4 text-[12px] text-muted">
                <li>Solo cuentan los días con dato en los dos lados: un hueco es que falta, no un cero.</li>
                <li>
                  Al mirar tantas cosas a la vez, alguna coincide siempre. Aquí solo sale lo que difícilmente sería casualidad: de cada 10 relaciones que
                  veas, como mucho 1 debería ser falsa.
                </li>
                <li>Se quita el efecto «fin de semana» (también de las medias de cada frase), para no confundirlo con el factor.</li>
                <li>«Día anterior» es lo de la víspera; el sueño de un día es el de la noche anterior.</li>
                <li>«Mismo día» puede ir en los dos sentidos (dormir mal y tomar más café, o al revés).</li>
                <li>Es correlación con tus datos, no causa. Para comprobar una, cambia solo eso un par de semanas.</li>
              </ul>
            </Panel>

            <Coverage variables={facts.variables} counts={counts} total={days.length} truncated={facts.truncated} />
            </div>
          </div>
        )}
      </div>
    </Page>
  )
}

const SW = 300
const SH = 150
const PAD = 6

function Scatter({ days, r, driver, target }: { days: readonly FactDay[]; r: Relation; driver: FactVar; target: FactVar }) {
  const ps = useMemo(() => pairs(days, r.driver, target.key, r.lag), [days, r, target])
  const xs = ps.map((p) => p.x)
  const ys = ps.map((p) => p.y)
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const px = (x: number) => PAD + ((x - x0) / (x1 - x0 || 1)) * (SW - 2 * PAD)
  const py = (y: number) => SH - PAD - ((y - y0) / (y1 - y0 || 1)) * (SH - 2 * PAD)
  return (
    <figure className="m-0 flex flex-col gap-1 border-t border-border pt-2">
      <svg viewBox={`0 0 ${SW} ${SH}`} className="block h-auto w-full" role="img" aria-label={`${ps.length} días: ${driver.label} frente a ${target.label}`}>
        <line x1={PAD} x2={SW - PAD} y1={py(r.low.mean)} y2={py(r.low.mean)} stroke="var(--color-border)" strokeDasharray="2 4" />
        <line x1={PAD} x2={SW - PAD} y1={py(r.high.mean)} y2={py(r.high.mean)} stroke="var(--color-accent)" strokeDasharray="2 4" opacity={0.6} />
        {ps.map((p) => (
          <circle key={p.date} cx={px(p.x)} cy={py(p.y)} r={2} fill={p.weekend ? 'var(--color-accent-2)' : 'var(--color-text)'} opacity={0.75} />
        ))}
      </svg>
      <figcaption className="flex flex-wrap justify-between gap-x-3 text-[11px] text-subtle">
        <span>
          → {inSentence(driver.label)} ({fmtValue(driver, x0)} a {fmtValue(driver, x1)})
        </span>
        <span>
          ↑ {inSentence(target.label)} ({fmtValue(target, y0)} a {fmtValue(target, y1)})
        </span>
        <span>
          <span className="text-accent-2">●</span> fin de semana · mitades: {r.halves.map((h) => (h === null ? '—' : h.toFixed(2).replace('.', ','))).join(' y ')}
        </span>
      </figcaption>
    </figure>
  )
}

/** Días con dato de cada variable entre los `total` que se cruzan (hasta ayer). */
function Coverage({ variables, counts, total, truncated }: { variables: readonly FactVar[]; counts: Record<string, number>; total: number; truncated: readonly string[] }) {
  const [all, setAll] = useState(false)
  const list = [...variables].sort((a, b) => (counts[b.key] ?? 0) - (counts[a.key] ?? 0))
  const short = list.filter((v) => (counts[v.key] ?? 0) < MIN_PAIRS)
  const shown = all ? list : list.slice(0, 8)
  return (
    <Panel title="Datos disponibles" right={<span className="text-[11px] text-subtle">días con dato de {total}</span>}>
      <div className="flex flex-col gap-2">
        <ul className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-[12px]">
          {shown.map((v) => {
            const n = counts[v.key] ?? 0
            return (
              <li key={v.key} className="flex items-baseline justify-between gap-2">
                <span className={cx('truncate', n < MIN_PAIRS ? 'text-subtle' : 'text-muted')}>{v.label}</span>
                <span className={cx('font-mono tabular', n < MIN_PAIRS ? 'text-subtle' : 'text-text')}>{n}</span>
              </li>
            )
          })}
        </ul>
        {list.length > 8 && (
          <button type="button" className="press hud min-h-11 self-start text-[11px] text-accent" onClick={() => setAll(!all)}>
            {all ? 'VER MENOS' : `VER LAS ${list.length}`}
          </button>
        )}
        {short.length > 0 && (
          <p className="text-[11px] text-subtle">
            {short.length === 1
              ? `1 variable tiene menos de ${MIN_PAIRS} días con dato y aún no entra en los cruces.`
              : `${short.length} variables tienen menos de ${MIN_PAIRS} días con dato y aún no entran en los cruces.`}
          </p>
        )}
        {truncated.length > 0 && <p className="text-[11px] text-warning">Periodo demasiado largo para: {truncated.join(', ')} (se ha recortado).</p>}
      </div>
    </Panel>
  )
}
