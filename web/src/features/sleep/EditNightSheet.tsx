import { useState } from 'react'
import { Button, Field, Input, Segmented, Sheet } from '../../components/ui'
import { formatDayEs, garminSleepLine } from './format'
import { estimateNight, useEstimateBasis } from './estimate'
import { useUpdateSleepLog } from './api'
import { bedTimestamp, durationMin, formatDuration, timeOf, wakeTimestamp } from './compute'
import type { SleepLog, SleepLogPatch } from './types'

const QUALITY = [
  { value: '0', label: '—' },
  { value: '1', label: '1' },
  { value: '2', label: '2' },
  { value: '3', label: '3' },
  { value: '4', label: '4' },
  { value: '5', label: '5' },
] as const
type Q = (typeof QUALITY)[number]['value']

/** Hoja para editar una noche: hora de acostarse, de levantarse, calidad y nota. */
export function EditNightSheet({
  date,
  log,
  open,
  onClose,
}: {
  /** Fila 'YYYY-MM-DD' (día en que te levantas). */
  date: string
  log: SleepLog | undefined
  open: boolean
  onClose: () => void
}) {
  if (!open) return null
  // Montar el formulario sólo al abrir: el estado inicial sale del log actual. La clave es solo la noche: con la hora de
  // la última edición se volvía a montar al guardar (cambio optimista) y se perdía lo escrito si fallaba.
  return <EditNightForm key={date} date={date} log={log} onClose={onClose} />
}

function EditNightForm({ date, log, onClose }: { date: string; log: SleepLog | undefined; onClose: () => void }) {
  const update = useUpdateSleepLog()
  const initialBed = timeOf(log?.bed_at)
  const initialWake = timeOf(log?.wake_at)
  const [bed, setBed] = useState(initialBed)
  const [wake, setWake] = useState(initialWake)
  const [quality, setQuality] = useState<Q>(String(log?.quality ?? 0) as Q)
  const [note, setNote] = useState(log?.note ?? '')

  const bedAt = bed ? bedTimestamp(date, bed) : null
  const wakeAt = wake ? wakeTimestamp(date, wake) : null
  const dur = durationMin(bedAt, wakeAt)
  const invalid = Boolean(bedAt && wakeAt && dur === null)
  const basis = useEstimateBasis()
  // Sin datos del reloj esa noche: estimación a partir de tus noches con Garmin.
  const estimate = log?.garmin || invalid ? null : estimateNight({ bed_at: bedAt, wake_at: wakeAt }, basis)
  const watchLine = garminSleepLine(log?.garmin)

  function save() {
    const patch: SleepLogPatch = {
      quality: quality === '0' ? null : Number(quality),
      note: note.trim() ? note.trim().slice(0, 500) : null,
    }
    // Solo las horas que cambias: enviarlas marca la noche como tuya (la sync de Garmin deja de corregirlas)
    // y reescribiría las de Garmin recortadas al minuto.
    if (bed !== initialBed) patch.bed_at = bedAt
    if (wake !== initialWake) patch.wake_at = wakeAt
    // Se cierra al guardar: si falla, lo escrito sigue aquí para reintentar.
    update.mutate({ date, patch }, { onSuccess: onClose })
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={`Noche del ${formatDayEs(date)}`}
      action={
        <Button variant="ghost" className="min-h-11 px-3" onClick={save} disabled={invalid || update.isPending}>
          {update.isPending ? 'Guardando…' : 'Guardar'}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {update.isError && (
          <p role="alert" className="px-1 text-[13px] text-danger">
            No se pudo guardar. Inténtalo de nuevo.
          </p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Input label="Me acosté" type="time" value={bed} onChange={(e) => setBed(e.target.value)} />
          <Input label="Me levanté" type="time" value={wake} onChange={(e) => setWake(e.target.value)} />
        </div>
        <p className={invalid ? 'px-1 text-[13px] text-danger' : 'px-1 text-[13px] text-muted'} role="status">
          {invalid
            ? 'Las horas no cuadran: revisa acostarte y levantarte.'
            : dur !== null
              ? `Duración: ${formatDuration(dur)}`
              : 'Deja en blanco lo que no recuerdes.'}
        </p>
        {watchLine && (
          <p className="-mt-2 px-1 font-mono text-[12px] text-muted">
            {watchLine}
            <span className="block text-subtle">Datos del reloj (Garmin).</span>
          </p>
        )}
        {estimate && (
          <p className="-mt-2 px-1 font-mono text-[12px] text-muted">
            {garminSleepLine(estimate)}
            <span className="block text-subtle">Según tus {estimate.basis} noches con Garmin.</span>
          </p>
        )}
        <Field label="Calidad (opcional)">
          <Segmented label="Calidad del sueño" value={quality} options={QUALITY} onChange={setQuality} />
        </Field>
        <Input
          label="Nota (opcional)"
          value={note}
          maxLength={500}
          placeholder="Café tarde, pantallas, ruido…"
          onChange={(e) => setNote(e.target.value)}
        />
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={() => setBed('')} disabled={!bed}>
            Quitar acostarme
          </Button>
          <Button variant="secondary" className="flex-1" onClick={() => setWake('')} disabled={!wake}>
            Quitar levantarme
          </Button>
        </div>
      </div>
    </Sheet>
  )
}
