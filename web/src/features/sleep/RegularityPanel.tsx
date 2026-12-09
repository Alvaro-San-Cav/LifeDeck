import { addDays, todayLocal } from '../../lib/dates'
import { formatDuration } from './compute'
import {
  asleepBand,
  type Band,
  durationStdBand,
  jetlagBand,
  MIN_NIGHTS,
  REGULARITY_WINDOW,
  regularity,
  regularityCopy,
  sriBand,
  timingStdBand,
} from './regularity'
import type { SleepLog } from './types'

const BAND_CLS: Record<Band, string> = { good: 'text-success', ok: 'text-warning', poor: 'text-danger' }
const BAND_DOT: Record<Band, string> = { good: 'bg-success', ok: 'bg-warning', poor: 'bg-danger' }
const BAND_LABEL: Record<Band, string> = { good: 'BIEN', ok: 'MEJORABLE', poor: 'IRREGULAR' }

/** `tag` sustituye a la etiqueta de la banda cuando «IRREGULAR» no describe el problema (p. ej. duración corta). */
type Item = { key: string; label: string; value: string; band: Band; copy: string; range: string; tag?: string }

/** Regularidad de las últimas 14 noches con rangos basados en estudios (SRI, desviaciones, jet lag social). */
export function RegularityPanel({ logs, today = todayLocal() }: { logs: readonly SleepLog[]; today?: string }) {
  const recent = logs.filter((l) => l.date > addDays(today, -REGULARITY_WINDOW))
  const r = regularity(recent, logs)
  const items: Item[] = []
  if (r.sri !== null) {
    const b = sriBand(r.sri)
    items.push({ key: 'sri', label: 'Índice de regularidad', value: `${r.sri}`, band: b, copy: regularityCopy('sri', b, r.sri), range: 'Bien ≥ 85 · irregular < 75' })
  }
  if (r.bedStd !== null) {
    const b = timingStdBand(r.bedStd)
    items.push({ key: 'bed', label: 'Hora de acostarte', value: `±${formatDuration(r.bedStd)}`, band: b, copy: regularityCopy('timing', b, r.bedStd), range: 'Bien ≤ 30 min · irregular > 1 h' })
  }
  if (r.wakeStd !== null) {
    const b = timingStdBand(r.wakeStd)
    items.push({ key: 'wake', label: 'Hora de levantarte', value: `±${formatDuration(r.wakeStd)}`, band: b, copy: regularityCopy('timing', b, r.wakeStd), range: 'Bien ≤ 30 min · irregular > 1 h' })
  }
  if (r.durationStd !== null) {
    const b = durationStdBand(r.durationStd)
    items.push({ key: 'dur', label: 'Variación de duración', value: `±${formatDuration(r.durationStd)}`, band: b, copy: regularityCopy('duration', b, r.durationStd), range: 'Bien ≤ 1 h · irregular > 1 h 30' })
  }
  if (r.avgAsleep !== null) {
    const b = asleepBand(r.avgAsleep)
    // Fuera de rango aquí es dormir poco o demasiado, no un horario irregular.
    const tag = b === 'poor' ? (r.avgAsleep < 420 ? 'CORTO' : 'LARGO') : undefined
    items.push({ key: 'asleep', label: 'Sueño medio (dormido)', value: formatDuration(r.avgAsleep), band: b, copy: regularityCopy('asleep', b, r.avgAsleep), range: 'Bien 7–9 h', tag })
  }
  if (r.socialJetlag !== null) {
    const b = jetlagBand(r.socialJetlag)
    items.push({ key: 'jet', label: 'Jet lag social', value: formatDuration(r.socialJetlag), band: b, copy: regularityCopy('jetlag', b, r.socialJetlag), range: 'Bien < 1 h · irregular ≥ 2 h' })
  }

  return (
    <section className="panel cut flex flex-col gap-3 p-4" aria-label="Regularidad">
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="hud text-[11px] text-muted">
          <span className="text-accent">//</span> Regularidad · {REGULARITY_WINDOW} noches
        </h3>
        <span className="readout-k">{r.nights} {r.nights === 1 ? 'completa' : 'completas'}</span>
      </header>
      {items.length === 0 ? (
        <p className="text-[13px] text-subtle">
          Hacen falta al menos {MIN_NIGHTS} noches con hora de acostarte y levantarte para calcularla.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((it) => (
            <li key={it.key} className="flex flex-col gap-0.5">
              <span className="flex items-baseline justify-between gap-3">
                <span className="flex items-center gap-2 text-[14px] text-text">
                  <span aria-hidden className={`inline-block h-1.5 w-1.5 ${BAND_DOT[it.band]}`} />
                  {it.label}
                </span>
                <span className="flex items-baseline gap-2">
                  <span className={`readout-v ${BAND_CLS[it.band]}`}>{it.value}</span>
                  <span className={`readout-k ${BAND_CLS[it.band]}`}>{it.tag ?? BAND_LABEL[it.band]}</span>
                </span>
              </span>
              <span className="pl-3.5 text-[12px] text-muted">{it.copy}</span>
              <span className="pl-3.5 text-[11px] text-subtle">{it.range}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11px] text-subtle">
        Rangos según estudios de regularidad del sueño (SRI: Phillips 2017, Windred 2024; variabilidad: Huang y Redline 2020;
        duración: AASM 2015). Orientativo, no es consejo médico.
      </p>
    </section>
  )
}
