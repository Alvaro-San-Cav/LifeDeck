// Entreno · Rendimiento: peso corporal. Pesajes de Garmin (báscula o manuales en Connect) y a mano.
import { useMemo, useState } from 'react'
import { LineChart } from '../../components/chart'
import { Button, Input, Segmented, cx } from '../../components/ui'
import { addDays } from '../../lib/dates'
import type { ISODate } from '../../types/db'
import { useBodyWeights, useDeleteWeight, useLogWeight, type BodyWeight } from './api'
import { formatSigned } from './logic'
import { bmi, bmiLabel, type AthleteProfile } from './vo2'
import { changeSince, movingAvg, weeklyRate } from './weight'

// `|| 0` evita pintar «-0,0» cuando un cambio redondea a cero.
const fmt = (v: number, d = 1) => (v || 0).toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d })
const shortDate = (d: string) => d.slice(0, 10).split('-').reverse().join('/')
type Range = '90' | '365' | 'all'
const RANGES: { value: Range; label: string }[] = [
  { value: '90', label: '3 meses' },
  { value: '365', label: '1 año' },
  { value: 'all', label: 'Todo' },
]

const ms = (d: string) => Date.parse(`${d}T12:00:00`)
const dayMonth = (x: number) => new Date(x).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: '2-digit' }).replaceAll('.', '')

/** La media de 7 días manda (el agua y la cena mueven cada pesaje); los pesajes sueltos van de fondo. */
function Chart({ points }: { points: readonly BodyWeight[] }) {
  const series = useMemo(
    () => [
      { label: 'media 7 días', color: 'var(--color-accent)', area: true, pts: movingAvg(points).map((p) => ({ x: ms(p.date), y: p.value })) },
      { label: 'pesaje', color: 'var(--color-muted)', scatter: true, pts: points.map((p) => ({ x: ms(p.date), y: p.weight_kg })) },
    ],
    [points],
  )
  if (points.length < 2) return null
  const vs = points.map((p) => p.weight_kg)
  return (
    <figure className="m-0">
      <LineChart
        series={series}
        height={128}
        label={`Peso de ${fmt(vs[0])} a ${fmt(vs[vs.length - 1])} kg`}
        fmt={(v) => `${fmt(v)} kg`}
        fmtTick={(v) => fmt(v, v % 1 ? 1 : 0)}
        fmtX={dayMonth}
        compare={(a, b) => `${formatSigned(Math.round((b - a) * 10) / 10, 1)} kg`}
      />
      <figcaption className="mt-1.5 flex justify-between text-[11px] text-muted">
        <span>Línea: media de 7 días · puntos: pesajes</span>
        <span className="font-mono">
          {fmt(Math.min(...vs))}–{fmt(Math.max(...vs))} kg
        </span>
      </figcaption>
    </figure>
  )
}

const MONTH = (d: string) => {
  const [y, m] = d.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })
}
const DAY_LABEL = (d: string) => {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' })
}

/** Historial completo (Garmin + a mano), más reciente primero, por meses, con la diferencia con el pesaje anterior. */
function History({ list }: { list: readonly BodyWeight[] }) {
  const del = useDeleteWeight()
  const [limit, setLimit] = useState(30)
  const desc = [...list].reverse()
  const shown = desc.slice(0, limit)
  const counts = { garmin: list.filter((w) => w.source === 'garmin').length, manual: list.filter((w) => w.source === 'manual').length }
  return (
    <div className="flex flex-col gap-1">
      <p className="text-[12px] text-subtle">
        {list.length} {list.length === 1 ? 'pesaje' : 'pesajes'} · {counts.garmin} de Garmin · {counts.manual} a mano. Si hay dos el mismo día, manda el tuyo.
      </p>
      <ul className="flex flex-col">
        {shown.map((w, i) => {
          const prev = desc[i + 1]
          const delta = prev ? Math.round((w.weight_kg - prev.weight_kg) * 10) / 10 : null
          const m = MONTH(w.date)
          const head = i === 0 || MONTH(shown[i - 1].date) !== m
          return (
            <li key={w.date} className="flex flex-col">
              {head && <span className="hud mt-2 mb-1 text-[10px] text-subtle">{m.toUpperCase()}</span>}
              <div className="flex min-h-10 items-center gap-3 border-b border-border/60 py-1.5">
                <span className="w-16 shrink-0 text-[13px] text-muted">{DAY_LABEL(w.date)}</span>
                <span className="font-mono text-[14px] text-text tabular-nums">{fmt(w.weight_kg)} kg</span>
                {delta !== null && delta !== 0 && (
                  <span className={cx('font-mono text-[12px] tabular-nums', delta < 0 ? 'text-success' : 'text-warning')}>
                    {formatSigned(delta, 1)}
                  </span>
                )}
                {w.body_fat !== null && <span className="font-mono text-[12px] text-subtle">{fmt(w.body_fat)} %</span>}
                <span className="ml-auto flex items-center gap-2">
                  <span className={cx('hud text-[9px]', w.source === 'garmin' ? 'text-accent' : 'text-muted')}>
                    {w.source === 'garmin' ? 'GARMIN' : 'A MANO'}
                  </span>
                  {w.source === 'manual' && (
                    <button
                      type="button"
                      aria-label={`Borrar pesaje del ${shortDate(w.date)}`}
                      disabled={del.isPending}
                      onClick={() => {
                        if (confirm(`¿Borrar el pesaje del ${shortDate(w.date)} (${fmt(w.weight_kg)} kg)?`)) del.mutate(w.date)
                      }}
                      className="press -mr-2 grid h-11 w-11 place-items-center text-[18px] text-subtle hover:text-danger disabled:opacity-40"
                    >
                      <span aria-hidden>×</span>
                    </button>
                  )}
                </span>
              </div>
            </li>
          )
        })}
      </ul>
      {desc.length > limit && (
        <Button variant="secondary" onClick={() => setLimit((l) => l + 60)}>
          Ver más ({desc.length - limit})
        </Button>
      )}
      {del.isError && <p role="alert" className="text-[13px] text-danger">No se pudo borrar.</p>}
    </div>
  )
}

export function WeightPanel({ today, profile }: { today: ISODate; profile: AthleteProfile }) {
  const list = useBodyWeights().data ?? []
  const log = useLogWeight()
  const [range, setRange] = useState<Range>('365')
  const [showHistory, setShowHistory] = useState(false)
  const [kg, setKg] = useState('')
  const [date, setDate] = useState(today)
  const last = list[list.length - 1]
  const shown = range === 'all' ? list : list.filter((w) => w.date >= addDays(today, -Number(range)))
  const deltas = ([7, 30, 90, 365] as const).map((d) => [d, changeSince(list, today, d)] as const).filter(([, c]) => c !== null)
  const rate = weeklyRate(list, today)
  const weight = last?.weight_kg ?? profile.weight_kg
  const b = bmi(weight, profile.height_cm)
  const fat = [...list].reverse().find((w) => w.body_fat !== null)?.body_fat ?? null
  const v = Number(kg.replace(',', '.'))
  const valid = kg.trim() !== '' && Number.isFinite(v) && v >= 20 && v <= 300

  return (
    <section className="panel cut flex flex-col gap-3 p-4" aria-label="Peso">
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="hud text-[11px] text-muted">
          <span className="text-accent">//</span> Peso
        </h3>
        {last && (
          <span className="readout-k">
            {last.source === 'garmin' ? 'Garmin' : 'A mano'} · {shortDate(last.date)}
          </span>
        )}
      </header>

      {weight ? (
        <div className="grid grid-cols-3 gap-3">
          <div className="flex flex-col gap-0.5">
            <span className="readout-k">Actual</span>
            <span className="readout-v">{fmt(weight)}</span>
            <span className="text-[11px] text-subtle">kg</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="readout-k">Ritmo 4 sem.</span>
            <span className={cx('readout-v', rate === null ? '' : Math.abs(rate) < 0.1 ? 'text-text' : rate < 0 ? 'text-success' : 'text-warning')}>
              {rate === null ? '—' : formatSigned(rate, 2)}
            </span>
            <span className="text-[11px] text-subtle">kg/semana</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="readout-k">IMC</span>
            <span className="readout-v">{b !== null ? fmt(b) : '—'}</span>
            <span className="text-[11px] text-subtle">{b !== null ? bmiLabel(b) : 'falta altura'}</span>
          </div>
        </div>
      ) : (
        <p className="text-[13px] text-subtle">Sin pesajes. Llegan de Garmin al sincronizar (báscula o apuntados en Connect) o apúntalos aquí.</p>
      )}

      {deltas.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[12px]">
          {deltas.map(([d, c]) => (
            <li key={d} className={c! < 0 ? 'text-success' : c! > 0 ? 'text-warning' : 'text-muted'}>
              {formatSigned(c!, 1)} kg <span className="text-subtle">{d === 365 ? '1 año' : `${d} d`}</span>
            </li>
          ))}
        </ul>
      )}
      {fat !== null && <p className="text-[12px] text-muted">Grasa corporal (báscula): {fmt(fat)} %</p>}

      {list.length > 1 && (
        <>
          <Segmented label="Periodo del peso" value={range} options={RANGES} onChange={setRange} />
          <Chart points={shown} />
          <p className="text-[11px] text-subtle">Línea: media de 7 días (quita el ruido de agua y comida). Puntos: cada pesaje.</p>
        </>
      )}

      <div className="flex flex-col gap-2 border-t border-border pt-3">
          <button
            type="button"
            aria-expanded={showHistory}
            onClick={() => setShowHistory((s) => !s)}
            className="flex min-h-11 items-center justify-between text-left text-[14px] font-medium text-text"
          >
            Historial de pesajes ({list.length})
            <span aria-hidden className={cx('text-subtle transition-transform', showHistory && 'rotate-90')}>›</span>
          </button>
          {showHistory &&
            (list.length ? (
              <History list={list} />
            ) : (
              <p className="text-[13px] text-subtle">Aún no hay pesajes. Sincroniza Garmin o apunta uno abajo.</p>
            ))}
      </div>

      <form
        className="flex items-end gap-2 border-t border-border pt-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (!valid) return
          log.mutate({ date, weight_kg: Math.round(v * 10) / 10 }, { onSuccess: () => setKg('') })
        }}
      >
        <div className="flex-1">
          <Input label="Fecha" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value || today)} />
        </div>
        <div className="w-24">
          <Input label="Kg" inputMode="decimal" placeholder="74,5" value={kg} onChange={(e) => setKg(e.target.value)} />
        </div>
        <Button type="submit" variant="secondary" disabled={!valid || log.isPending}>
          {log.isPending ? '…' : 'Apuntar'}
        </Button>
      </form>
      {log.isError && <p role="alert" className="text-[13px] text-danger">No se pudo guardar el pesaje.</p>}
    </section>
  )
}
