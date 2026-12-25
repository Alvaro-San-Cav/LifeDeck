import { garminSleepLine } from './format'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ChevronRight, Moon, Sun } from 'lucide-react'
import { Button, Card, IconButton, cx } from '../../components/ui'
import { addDays, todayLocal } from '../../lib/dates'
import { useLogBed, useLogWake, useSleepLogs, useSleepSettings } from './api'
import { DurationBars } from './charts'
import {
  bedDateFor,
  dateRange,
  formatDeviation,
  formatDuration,
  nightDurationMin,
  primaryAction,
  timeOf,
  wakeDeviationMin,
} from './compute'
import { EditNightSheet } from './EditNightSheet'
import { nightStats, useEstimateBasis } from './estimate'
import { SleepDetail } from './SleepDetail'
import { minutesToHHMM, useTonightBed } from './tonight'
import { DEFAULT_SLEEP_SETTINGS } from './types'

const TONE = { success: 'text-success', warning: 'text-warning', danger: 'text-danger', muted: 'text-muted' } as const

/**
 * Tarjeta compacta de sueño: registrar levantarse/acostarse con un toque, última noche,
 * desviación frente al objetivo y las últimas 7 noches. Abre el detalle con el historial.
 */
export function SleepCard({
  className,
  compact = false,
  onOpenHistory,
  heading,
}: {
  className?: string
  compact?: boolean
  /** Título de la tarjeta completa (por defecto 'Sueño'); con título propio la duración va sin "Anoche". */
  heading?: string
  /** Si se pasa, la cabecera llama aquí (p. ej. ir a la página Sueño) en vez de abrir la hoja. */
  onOpenHistory?: () => void
}) {
  const now = useNow()
  const today = todayLocal(undefined, now)
  const range = { from: addDays(today, -7), to: addDays(today, 1) }
  const logs = useSleepLogs(range)
  const settings = useSleepSettings().data ?? { ...DEFAULT_SLEEP_SETTINGS, user_id: '', updated_at: '' }
  const logWake = useLogWake()
  const logBed = useLogBed()
  const [editDate, setEditDate] = useState<string | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const basis = useEstimateBasis()
  const tonight = useTonightBed(now, today)

  const byDate = useMemo(() => new Map((logs.data ?? []).map((l) => [l.date, l])), [logs.data])
  const todayLog = byDate.get(today)
  const bedRow = bedDateFor(now)
  const bedLog = byDate.get(bedRow)
  const duration = nightDurationMin(todayLog)
  const deviation = formatDeviation(wakeDeviationMin(todayLog?.wake_at, settings.target_wake))
  // Misma desviación para la hora de acostarse, frente a tu objetivo (simétrica: antes también cuenta).
  const bedDeviation = formatDeviation(wakeDeviationMin(todayLog?.bed_at, settings.target_bed))
  const primary = primaryAction(now, { wakeLogged: Boolean(todayLog?.wake_at), bedLogged: Boolean(bedLog?.bed_at) })
  const week = dateRange(addDays(today, -6), today)
  const statsLine = garminSleepLine(nightStats(todayLog, basis))
  // La actualización optimista se deshace sola si falla: sin este aviso parecería que el toque no hizo nada.
  const saveFailed = Boolean(logWake.error || logBed.error)
  // Si la fila ya tiene esa hora (siesta, noche partida, segundo toque) no se pisa en silencio: se abre la
  // edición de esa noche para corregirla a mano.
  // Sin las noches cargadas no se sabe si ya había hora: los botones esperan.
  const loading = logs.data === undefined
  const unread = loading && logs.isError
  const onWake = () => (todayLog?.wake_at ? setEditDate(today) : logWake.mutate())
  const onBed = () => (bedLog?.bed_at ? setEditDate(bedRow) : logBed.mutate())

  if (compact) {
    const wakeFirst = primary !== 'bed'
    return (
      <Card className={cx('flex items-center gap-3 p-3', className)}>
        <button
          type="button"
          onClick={() => (onOpenHistory ? onOpenHistory() : setDetailOpen(true))}
          className="flex min-w-0 flex-1 flex-col text-left active:opacity-70"
          aria-label={`Sueño: ${timeOf(todayLog?.bed_at) || 'sin registrar'} a ${timeOf(todayLog?.wake_at) || 'sin registrar'}${duration !== null ? `, ${formatDuration(duration)}` : ''}. Ver historial de sueño`}
        >
          <span className="hud flex items-center gap-1.5 text-[10px] text-muted">
            <Moon size={12} className="text-accent" aria-hidden /> Sueño
            {todayLog?.garmin?.score != null && <span className="text-accent">· Garmin {todayLog.garmin.score}</span>}
          </span>
          <span className="flex items-baseline gap-2 truncate">
            <span className="font-mono text-[15px] font-semibold tabular-nums">
              {timeOf(todayLog?.bed_at) || '--:--'} <span className="text-subtle">→</span> {timeOf(todayLog?.wake_at) || '--:--'}
            </span>
            {unread ? (
              <span role="alert" className="text-[12px] text-danger">
                No se pudo cargar
              </span>
            ) : saveFailed ? (
              <span role="alert" className="text-[12px] text-danger">
                No se guardó
              </span>
            ) : deviation ? (
              <span className={cx('font-mono text-[12px]', TONE[deviation.tone])}>{deviation.text}</span>
            ) : null}
            {!unread && !saveFailed && !deviation && duration !== null && (
              <span className="font-mono text-[12px] text-muted">{formatDuration(duration)}</span>
            )}
          </span>
        </button>
        {unread ? (
          <Button variant="secondary" className="min-h-11 shrink-0 px-3 text-[11px]" onClick={() => void logs.refetch()}>
            Reintentar
          </Button>
        ) : (
          <Button
            variant="primary"
            className="min-h-11 shrink-0 px-3 text-[11px]"
            disabled={loading}
            onClick={() => (wakeFirst ? onWake() : onBed())}
          >
            {wakeFirst ? <Sun size={15} aria-hidden /> : <Moon size={15} aria-hidden />}
            {wakeFirst ? 'Levantado' : 'A dormir'}
          </Button>
        )}
        <IconButton
          aria-label={wakeFirst ? 'Registrar que me voy a dormir' : 'Registrar que me he levantado'}
          disabled={loading}
          onClick={() => (wakeFirst ? onBed() : onWake())}
        >
          {wakeFirst ? <Moon size={16} aria-hidden /> : <Sun size={16} aria-hidden />}
        </IconButton>
        {editDate && (
          <EditNightSheet date={editDate} log={byDate.get(editDate)} open onClose={() => setEditDate(null)} />
        )}
        {!onOpenHistory && <SleepDetail open={detailOpen} onClose={() => setDetailOpen(false)} />}
      </Card>
    )
  }

  return (
    <Card className={cx('flex flex-col gap-3 p-4', className)}>
      <button
        type="button"
        onClick={() => (onOpenHistory ? onOpenHistory() : setDetailOpen(true))}
        className="-m-1 flex items-center gap-2 rounded-xl p-1 text-left active:bg-surface-2"
        aria-label={`${heading ?? 'Sueño'}: ${logs.data === undefined ? (logs.error ? 'no se pudo cargar' : 'cargando') : duration !== null ? formatDuration(duration) : 'sin datos de anoche'}. Ver historial de sueño`}
      >
        <Moon size={18} className="shrink-0 text-muted" aria-hidden />
        <span className="flex-1 text-[15px] font-semibold">{heading ?? 'Sueño'}</span>
        <span className={cx('text-[13px]', logs.error && !logs.data ? 'text-danger' : 'text-muted')}>
          {logs.data === undefined
            ? logs.error
              ? 'No se pudo cargar'
              : 'Cargando…'
            : duration !== null
              ? `${heading ? '' : 'Anoche '}${formatDuration(duration)}`
              : 'Sin datos de anoche'}
        </span>
        <ChevronRight size={16} className="shrink-0 text-subtle" aria-hidden />
      </button>
      {statsLine && <p className="-mt-1 px-1 font-mono text-[12px] text-muted">{statsLine}</p>}

      <div className="grid grid-cols-2 gap-2">
        <Button
          variant={primary === 'wake' ? 'primary' : 'secondary'}
          className="min-h-14 flex-col gap-0.5 py-2"
          disabled={loading}
          onClick={onWake}
        >
          <span className="flex items-center gap-1.5">
            <Sun size={18} aria-hidden />
            Me he levantado
          </span>
        </Button>
        <Button
          variant={primary === 'bed' ? 'primary' : 'secondary'}
          className="min-h-14 flex-col gap-0.5 py-2"
          disabled={loading}
          onClick={onBed}
        >
          <span className="flex items-center gap-1.5">
            <Moon size={18} aria-hidden />
            Me voy a dormir
          </span>
        </Button>
      </div>
      {unread && (
        <Button variant="secondary" onClick={() => void logs.refetch()}>
          Reintentar
        </Button>
      )}
      {saveFailed && (
        <p role="alert" className="-mt-1 px-1 text-[13px] text-danger">
          No se pudo guardar la hora. Vuelve a intentarlo.
        </p>
      )}

      <div className="grid grid-cols-2 gap-2 text-[13px]">
        <TimeChip
          label="Te acostaste"
          value={timeOf(todayLog?.bed_at)}
          target={settings.target_bed.slice(0, 5)}
          extra={bedDeviation && <span className={TONE[bedDeviation.tone]}>{bedDeviation.text}</span>}
          onClick={() => setEditDate(today)}
        />
        <TimeChip
          label="Te levantaste"
          value={timeOf(todayLog?.wake_at)}
          target={settings.target_wake.slice(0, 5)}
          extra={deviation && <span className={TONE[deviation.tone]}>{deviation.text}</span>}
          onClick={() => setEditDate(today)}
        />
      </div>
      {tonight && tonight.earlierMin > 0 && !(bedRow !== today && bedLog?.bed_at) && (
        <p className="-my-1 px-1 text-[13px] text-muted">
          Esta noche, a la cama a las <span className="font-semibold text-accent tabular-nums">{minutesToHHMM(tonight.bedMin)}</span>{' '}
          ({tonight.earlierMin} min antes): {tonight.reasons.join(' y ')}.
        </p>
      )}
      {bedRow !== today && bedLog?.bed_at && (
        <button
          type="button"
          onClick={() => setEditDate(bedRow)}
          className="-my-2 flex min-h-11 items-center text-left text-[13px] text-muted active:opacity-60"
        >
          Esta noche: a dormir a las <span className="font-semibold text-text tabular-nums">{timeOf(bedLog.bed_at)}</span>
        </button>
      )}

      <DurationBars dates={week} byDate={byDate} targetHours={settings.target_hours} onSelect={setEditDate} />

      {editDate && (
        <EditNightSheet date={editDate} log={byDate.get(editDate)} open onClose={() => setEditDate(null)} />
      )}
      {!onOpenHistory && <SleepDetail open={detailOpen} onClose={() => setDetailOpen(false)} />}
    </Card>
  )
}

/** Hora actual, refrescada cada minuto (cambia el botón destacado y "hoy" sin recargar). */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(id)
  }, [])
  return now
}

function TimeChip({
  label,
  value,
  extra,
  target,
  onClick,
}: {
  label: string
  value: string
  extra?: ReactNode
  /** Hora objetivo 'HH:MM'. */
  target?: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${label}: ${value || 'sin registrar'}. Editar`}
      className="flex flex-col rounded-xl bg-surface-2 px-3 py-2 text-left active:opacity-70"
    >
      <span className="text-muted">{label}</span>
      <span className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-[17px] font-semibold tabular-nums">{value || '--:--'}</span>
        {extra}
      </span>
      {target && <span className="text-[11px] text-subtle tabular-nums">Objetivo {target}</span>}
    </button>
  )
}
