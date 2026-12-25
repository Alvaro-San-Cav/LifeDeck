// Paneles de cruces: sueño frente a la habitación, temperatura ideal, la habitación (aire fresco, calor, moho) y teletrabajo.
import { Panel } from '../../components/media'
import { cx } from '../../components/ui'
import { bandLabel, fmtMin } from './analysis'
import { BAND_COLOR, signed } from './format'
import { FRESH_AIR_GOAL, type MouldRisk, type NightVent } from './room'
import { CONFOUNDER_LABEL, METRICS, type Confounder, type Split, type TempBin } from './sleepCross'
import type { WorkBand } from './work'

export function SleepRoomPanel({ splits, clean, excluded }: { splits: Split[]; clean: number; excluded: Record<Confounder, number> }) {
  const ex = (Object.entries(excluded) as [Confounder, number][]).filter(([, n]) => n > 0)
  return (
    <Panel title="Sueño y habitación" right={<span className="text-[11px] text-subtle">90 días · {clean} noches limpias</span>}>
      <div className="flex flex-col gap-3 text-[13px]">
        {!splits.length ? (
          <p className="text-muted">
            Aún no hay bastantes noches para comparar: hacen falta al menos 3 en cada lado (p. ej. 3 con CO2 alto y 3 con CO2 bajo), medidas en más
            de la mitad de la noche.
          </p>
        ) : (
          splits.map((s) => (
            <div key={s.factor} className="flex flex-col gap-1">
              <p className="text-text">
                {s.factor}: <span className="text-muted">{s.a.label}</span> ({s.a.n}) frente a <span className="text-muted">{s.b.label}</span> ({s.b.n})
              </p>
              {!s.clear.length && <p className="text-[12px] text-muted">Sin diferencia clara: lo que hay cabe en el vaivén normal de una noche a otra.</p>}
              <dl className="grid grid-cols-3 gap-x-3 gap-y-0.5 text-[12px]">
                {METRICS.filter((m) => s.clear.includes(m.key)).map((m) => {
                  const d = s.diff[m.key]
                  if (d === null) return null
                  const good = d * m.better > 0
                  const small = Math.abs(d) < (m.key === 'score' ? 2 : m.key === 'hrv' || m.key === 'rhr' ? 1 : 5)
                  return (
                    <div key={m.key} className="flex items-baseline justify-between gap-1">
                      <dt className="text-subtle">{m.label}</dt>
                      <dd className={cx('font-mono tabular', small ? 'text-muted' : good ? 'text-success' : 'text-warning')}>
                        {signed(d)}
                        {m.unit && <span className="text-subtle"> {m.unit}</span>}
                      </dd>
                    </div>
                  )
                })}
              </dl>
            </div>
          ))
        )}
        <p className="text-[11px] text-subtle">
          Diferencia del primer grupo frente al segundo, solo si difícilmente es casualidad. Fuera quedan las noches con{' '}
          {ex.length ? ex.map(([c, n]) => `${CONFOUNDER_LABEL[c]} (${n})`).join(', ') : 'alcohol, café tarde u ordenador hasta tarde (ninguna por ahora)'}, para
          no echarle al aire la culpa de otra cosa. Es una comparación, no prueba causa.
        </p>
      </div>
    </Panel>
  )
}

export function IdealTempPanel({ bins, best, nights }: { bins: TempBin[]; best: TempBin | null; nights: number }) {
  const max = Math.max(...bins.map((b) => b.score ?? 0), 1)
  return (
    <Panel title="Tu temperatura para dormir" right={<span className="text-[11px] text-subtle">puntuación media por grado</span>}>
      <div className="flex flex-col gap-2 text-[13px]">
        {best ? (
          <p className="text-text">
            Duermes mejor con la habitación a{' '}
            <span className="font-mono tabular text-success">
              {best.from}–{best.from + 1} °C
            </span>{' '}
            (puntuación media {Math.round(best.score!)} en {best.n} noches).
          </p>
        ) : bins.length > 0 && bins.every((b) => b.score === null) ? (
          <p className="text-muted">No se puede calcular: hace falta la puntuación de sueño de Garmin y no está llegando.</p>
        ) : nights >= 8 && bins.filter((b) => b.n >= 3 && b.score !== null).length >= 2 ? (
          <p className="text-muted">Ninguna temperatura destaca con claridad en tus {nights} noches limpias.</p>
        ) : (
          <p className="text-muted">Hacen falta 8 noches limpias y al menos dos franjas de 1 °C con 3 noches cada una (llevas {nights}).</p>
        )}
        {bins.length > 0 && (
          <ul className="flex flex-col gap-1">
            {bins.map((b) => (
              <li key={b.from} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-2 text-[12px]">
                <span className="font-mono tabular text-muted">
                  {b.from}–{b.from + 1} °C
                </span>
                <span className="h-2 bg-surface-2">
                  <span
                    className={cx('block h-2', best?.from === b.from ? 'bg-success' : 'bg-accent')}
                    style={{ width: `${((b.score ?? 0) / max) * 100}%`, opacity: b.n < 3 ? 0.4 : 1 }}
                  />
                </span>
                <span className="font-mono tabular text-subtle">
                  {b.score !== null ? Math.round(b.score) : '—'} · {b.n} {b.n === 1 ? 'noche' : 'noches'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  )
}

export function RoomPanel({
  vents,
  fresh,
  loss,
  mould,
}: {
  vents: readonly NightVent[]
  fresh: number | null
  loss: { per10: number; nights: number; heatedNights: number } | null
  mould: MouldRisk | null
}) {
  if (fresh === null && !loss && !mould) return null
  return (
    <Panel title="La habitación" right={<span className="text-[11px] text-subtle">estimaciones</span>}>
      <div className="flex flex-col gap-3 text-[13px]">
        {fresh !== null && (
          <div className="flex flex-col gap-0.5">
            <p className="text-text">
              Aire fresco de noche: <span className={cx('font-mono tabular', fresh < FRESH_AIR_GOAL ? 'text-warning' : 'text-success')}>{fresh.toFixed(1).replace('.', ',')} L/s</span> por persona
            </p>
            <p className="text-[12px] text-muted">
              {fresh < FRESH_AIR_GOAL
                ? `Por debajo de los ~${FRESH_AIR_GOAL} L/s recomendables: la puerta entreabierta o una rendija en la ventana bastan para doblarlo.`
                : 'Suficiente: el CO2 se estabiliza en valores sanos.'}{' '}
              Sale del CO2 al que se estabiliza la habitación al final de la noche ({vents.length} noches); supone que duermes solo (acompañado, el doble).
            </p>
          </div>
        )}
        {loss && (
          <div className="flex flex-col gap-0.5">
            <p className="text-text">
              Pierde <span className="font-mono tabular">{loss.per10.toFixed(1).replace('.', ',')} °C/h</span> por cada 10 °C de diferencia con fuera
            </p>
            <p className="text-[12px] text-muted">
              {loss.per10 > 0.6 ? 'Aísla poco: revisa ventanas, persiana y burletes.' : loss.per10 > 0.3 ? 'Aislamiento normal.' : 'Aísla bien.'} Mediana de {loss.nights}{' '}
              noches sin calefacción{loss.heatedNights ? `; ${loss.heatedNights} noches con la calefacción encendida` : ''}.
            </p>
          </div>
        )}
        {mould && (
          <div className="flex flex-col gap-0.5">
            <p className="text-text">
              Moho y condensación:{' '}
              {mould.minutes > 0 ? (
                <span className={cx(mould.condMin > 0 ? 'text-danger' : mould.riskMin > 60 ? 'text-warning' : 'text-success')}>
                  {mould.condMin > 0 ? 'hay condensación' : mould.riskMin > 60 ? 'riesgo' : 'sin riesgo'}
                </span>
              ) : (
                // Sin temperatura de fuera no hay pared que estimar: falta el dato, no es «sin riesgo».
                <span className="text-muted">sin datos de fuera para estimar la pared</span>
              )}
            </p>
            <p className="text-[12px] text-muted">
              {mould.minutes > 0 &&
                (mould.riskMin > 0
                  ? `${fmtMin(Math.round(mould.riskMin))} con la parte más fría de la pared por encima del 80 % de humedad${mould.condMin > 0 ? ` (${fmtMin(Math.round(mould.condMin))} condensando)` : ''}. Ventila tras ducharte o tender y no pegues muebles a la pared exterior.`
                  : 'La parte más fría de la pared no llega al 80 % de humedad.')}
              {mould.humidMin > 0 && ` ${fmtMin(Math.round(mould.humidMin))} con más del 70 % de humedad dentro.`}
            </p>
          </div>
        )}
      </div>
    </Panel>
  )
}

export function WorkPanel({ bands }: { bands: readonly WorkBand[] }) {
  const shown = bands.filter((b) => b.minutes >= 60)
  if (!shown.length) return null
  return (
    <Panel title="Teletrabajo" right={<span className="text-[11px] text-subtle">L-V 9-18 h en casa · 30 días</span>}>
      <div className="flex flex-col gap-2 text-[13px]">
        <ul className="flex flex-col gap-1">
          {shown.map((b) => (
            <li key={b.band} className="grid grid-cols-[6rem_1fr_auto] items-center gap-2 text-[12px]">
              <span style={{ color: BAND_COLOR[b.band] }}>{bandLabel(b.band)}</span>
              <span className="h-2 bg-surface-2">
                <span className="block h-2" style={{ width: `${b.activeShare * 100}%`, background: BAND_COLOR[b.band] }} />
              </span>
              <span className="font-mono tabular text-muted">
                {Math.round(b.activeShare * 100)} % · {fmtMin(Math.round(b.minutes))}
              </span>
            </li>
          ))}
        </ul>
        <p className="text-[11px] text-subtle">
          Qué parte del tiempo estabas con teclado o ratón según el CO2 de la habitación. Solo días con datos del ordenador. Influyen muchas cosas (reuniones,
          tipo de tarea): mira la tendencia con semanas de datos.
        </p>
      </div>
    </Panel>
  )
}
