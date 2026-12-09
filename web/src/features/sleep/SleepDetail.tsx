import { useMemo, useState } from 'react'
import { Button, Group, Row, Sheet, cx } from '../../components/ui'
import { addDays } from '../../lib/dates'
import { useToday } from '../calendar/useToday'
import { useSleepLogs, useSleepSettings } from './api'
import { SleepTimeline } from './charts'
import { dateRange, formatDuration, formatHHMM, nightDurationMin, sleepStats, timeOf } from './compute'
import { EditNightSheet } from './EditNightSheet'
import { estimateNight, useEstimateBasis } from './estimate'
import { formatDayEs, formatHoursEs } from './format'
import { RegularityPanel } from './RegularityPanel'
import { sleepRegularityIndex, sriBand } from './regularity'
import { DEFAULT_SLEEP_SETTINGS, type SleepLog } from './types'

const NIGHTS = 30
const SRI_TONE = { good: undefined, ok: 'warning', poor: 'danger' } as const

/** Hoja de detalle: cronograma de 30 noches, medias, consistencia, deuda y lista editable. */
export function SleepDetail({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null
  return (
    <Sheet open onClose={onClose} title="Sueño · 30 noches">
      <SleepHistory />
    </Sheet>
  )
}

/**
 * Historial de 30 noches (lo usan la hoja de detalle y la página Sueño). Con `page`, en escritorio sus bloques
 * se colocan directamente en la rejilla de la página (SleepPage); en la hoja y en móvil es una sola columna.
 */
export function SleepHistory({ page = false }: { page?: boolean } = {}) {
  // Se renueva a medianoche y al volver a la app: la PWA puede quedarse abierta de un día para otro.
  const today = useToday()
  const from = addDays(today, -(NIGHTS - 1))
  const logs = useSleepLogs({ from, to: today })
  const settings = useSleepSettings().data ?? { ...DEFAULT_SLEEP_SETTINGS, user_id: '', updated_at: '' }
  const [editDate, setEditDate] = useState<string | null>(null)
  const basis = useEstimateBasis()

  const dates = dateRange(from, today)
  const byDate = useMemo(() => new Map((logs.data ?? []).map((l) => [l.date, l])), [logs.data])
  const all = logs.data ?? []
  const last7 = all.filter((l) => l.date > addDays(today, -7))
  const stats = sleepStats(all, settings.target_hours)
  const debt7 = sleepStats(last7, settings.target_hours).debt
  const sri = sleepRegularityIndex(all.filter((l) => l.date > addDays(today, -14)))
  const recent = [...dates].reverse().filter((d) => byDate.has(d))
  // Sin datos todavía (cargando o error): no enseñar 0 min ni "sin noches" como si fueran reales.
  // Cargado pero sin ninguna noche con duración, la deuda es «—» (stats.debt null), no «0 min».
  const noData = logs.data === undefined
  const v = (value: string) => (noData ? '…' : value)

  return (
    <>
      <div className={cx('flex flex-col gap-5', page && 'lg:contents')} aria-busy={logs.isPending || undefined}>
        {/* Escritorio (página): cifras y regularidad en la columna derecha, junto a la tarjeta de anoche. */}
        <div className={cx('contents', page && 'lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:flex lg:flex-col lg:gap-5')}>
          {logs.error ? (
            <div role="alert" className="flex items-center justify-between gap-3 rounded-2xl bg-surface px-3.5 py-3">
              <span className="text-[15px] text-danger">No se pudo cargar el historial.</span>
              <Button variant="secondary" className="min-h-9 shrink-0 px-3" onClick={() => void logs.refetch()}>
                Reintentar
              </Button>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-2">
            <Stat label="Me acuesto (media)" value={v(stats.avgBed === null ? '--:--' : formatHHMM(stats.avgBed))} hint={`Objetivo ${settings.target_bed}`} />
            <Stat label="Me levanto (media)" value={v(stats.avgWake === null ? '--:--' : formatHHMM(stats.avgWake))} hint={`Objetivo ${settings.target_wake}`} />
            <Stat
              label="Duración media"
              value={v(stats.avgDuration === null ? '—' : formatDuration(stats.avgDuration))}
              hint={`Objetivo ${formatHoursEs(settings.target_hours)}`}
            />
            <Stat
              label="Regularidad (SRI)"
              value={v(sri === null ? '—' : `${sri}/100`)}
              hint="14 noches · bien ≥ 85"
              tone={sri === null ? undefined : SRI_TONE[sriBand(sri)]}
            />
            <Stat
              label="Deuda 7 noches"
              value={v(debt7 === null ? '—' : debt7 ? formatDuration(debt7) : '0 min')}
              tone={debt7 !== null && debt7 > 120 ? 'warning' : undefined}
            />
            <Stat
              label="Deuda 30 noches"
              value={v(stats.debt === null ? '—' : stats.debt ? formatDuration(stats.debt) : '0 min')}
              hint={noData ? undefined : `${stats.nights} ${stats.nights === 1 ? 'noche completa' : 'noches completas'}`}
            />
          </div>

          {!noData && <RegularityPanel logs={all} today={today} />}
        </div>

        <section className={cx('rounded-2xl bg-surface p-3', page && 'lg:col-start-1 lg:row-start-2 lg:p-4')}>
          <h3 className="mb-2 px-1 text-[13px] font-medium text-muted">Horario por noche</h3>
          <SleepTimeline dates={dates} byDate={byDate} targetBed={settings.target_bed} targetWake={settings.target_wake} />
          <p className="mt-1 px-1 text-xs text-subtle">Líneas discontinuas: tus horas objetivo. Edita cada noche en la lista de abajo.</p>
        </section>

        <div className={page ? 'lg:col-start-2 lg:row-start-3' : undefined}>
          <Group title="Noches registradas" footer={noData ? (logs.isPending ? 'Cargando…' : undefined) : recent.length ? undefined : 'Aún no hay noches registradas.'}>
            <Row label="Añadir o editar hoy" detail={formatDayEs(today)} chevron onClick={() => setEditDate(today)} />
            {recent.map((d) => (
              <NightRow key={d} log={byDate.get(d)!} basis={basis} onClick={() => setEditDate(d)} />
            ))}
          </Group>
        </div>
      </div>
      {editDate && <EditNightSheet date={editDate} log={byDate.get(editDate)} open onClose={() => setEditDate(null)} />}
    </>
  )
}

function NightRow({ log, basis, onClick }: { log: SleepLog; basis: SleepLog[]; onClick: () => void }) {
  const dur = nightDurationMin(log)
  const est = log.garmin ? null : estimateNight(log, basis)
  const garmin = log.garmin ? (log.garmin.score != null ? ` · Garmin ${log.garmin.score}` : ' · Garmin') : ''
  return (
    <Row
      label={formatDayEs(log.date)}
      detail={`${timeOf(log.bed_at) || '--:--'} → ${timeOf(log.wake_at) || '--:--'}${log.quality ? ` · calidad ${log.quality}/5` : ''}${garmin}${
        est ? (est.score != null ? ` · ≈ ${est.score}` : ' · ≈ estimado') : ''
      }`}
      trailing={<span className="text-[15px] text-muted tabular-nums">{dur === null ? '—' : formatDuration(dur)}</span>}
      chevron
      onClick={onClick}
    />
  )
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'warning' | 'danger' }) {
  return (
    <div className="flex flex-col rounded-2xl bg-surface px-3.5 py-3">
      <span className="text-[13px] text-muted">{label}</span>
      <span className={cx('text-[20px] font-semibold tabular-nums', tone === 'warning' && 'text-warning', tone === 'danger' && 'text-danger')}>
        {value}
      </span>
      {hint && <span className="text-xs text-subtle">{hint}</span>}
    </div>
  )
}
