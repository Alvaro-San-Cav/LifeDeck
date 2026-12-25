// Sección "Datos" de Ajustes: exportar copia JSON, registros CSV y restaurar una copia.
import { useRef, useState, type ChangeEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArchiveRestore, FileJson, FileSpreadsheet, Share } from 'lucide-react'
import { Button, Group, Row, Sheet } from '../../components/ui'
import { todayLocal } from '../../lib/dates'
import { Tile } from '../settings/Tile'
import { fetchAllUserData, fetchLogsForCsv, restoreBackup, RestoreError, type RestoreStep } from './api'
import {
  EXTRA_NAMES,
  EXTRA_TABLES,
  MAX_BACKUP_BYTES,
  backupFileName,
  buildBackup,
  friendlyRestoreError,
  parseBackup,
  planRestore,
  type BackupSummary,
  type ExtraTable,
  type RestorePlan,
} from './backup'
import { habitLogsToCsv } from './csv'
import { canShareFile, formatBytes, makeFile, shareOrDownload } from './saveFile'

type Busy = 'json' | 'csv' | null
type Notice = { kind: 'ok' | 'error'; text: string } | null
/** Archivo ya generado, a la espera del toque que abre la hoja de compartir (iOS). */
type Prepared = { file: File; kind: 'json' | 'csv'; okText: string } | null

const STEP_LABELS: Record<RestoreStep, string> = {
  ...(Object.fromEntries(EXTRA_NAMES.map((t) => [t, EXTRA_TABLES[t].label])) as Record<ExtraTable, string>),
  habits: 'hábitos',
  habit_logs: 'registros',
  goals: 'metas',
  goal_entries: 'historial de metas',
  journal_entries: 'diario',
  sleep: 'sueño',
  finance_entries: 'apuntes de finanzas',
  workouts: 'entrenos',
}

function plural(n: number, one: string, many: string) {
  return `${n.toLocaleString('es-ES')} ${n === 1 ? one : many}`
}

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function DataSettings() {
  const queryClient = useQueryClient()
  const fileInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<Busy>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const [pending, setPending] = useState<{ plan: RestorePlan; summary: BackupSummary; name: string } | null>(null)
  const [prepared, setPrepared] = useState<Prepared>(null)

  /**
   * Con hoja de compartir (iPhone), la descarga puede tardar y WebKit pierde la activación del toque:
   * el archivo se deja preparado y un segundo toque lo comparte. Sin ella, se descarga directamente.
   */
  async function deliver(next: NonNullable<Prepared>) {
    if (canShareFile(next.file)) {
      setPrepared(next)
      setNotice({ kind: 'ok', text: 'Archivo listo. Toca «Guardar / Compartir» para guardarlo en Archivos o enviarlo.' })
      return
    }
    const res = await shareOrDownload(next.file)
    if (res !== 'cancelled') setNotice({ kind: 'ok', text: next.okText })
  }

  /** Segundo toque: navigator.share se llama aquí mismo, dentro del gesto. */
  function sharePrepared() {
    if (!prepared) return
    const { file, okText } = prepared
    void shareOrDownload(file).then((res) => {
      if (res === 'cancelled') return
      setPrepared(null)
      setNotice({ kind: 'ok', text: okText })
    })
  }

  async function exportJson() {
    setBusy('json')
    setNotice(null)
    setPrepared(null)
    try {
      const data = await fetchAllUserData()
      const json = JSON.stringify(buildBackup(data), null, 2)
      await deliver({
        file: makeFile(json, backupFileName(todayLocal()), 'application/json'),
        kind: 'json',
        okText: `Copia lista: ${plural(data.habits.length, 'hábito', 'hábitos')}, ${plural(data.habit_logs.length, 'registro', 'registros')}, ${plural(data.goals.length, 'meta', 'metas')}, ${plural(data.finance_entries?.length ?? 0, 'apunte', 'apuntes')} y ${plural(data.workouts?.length ?? 0, 'entreno', 'entrenos')}.`,
      })
    } catch {
      setNotice({ kind: 'error', text: 'No se ha podido exportar. Comprueba tu conexión e inténtalo de nuevo.' })
    } finally {
      setBusy(null)
    }
  }

  async function exportCsv() {
    setBusy('csv')
    setNotice(null)
    setPrepared(null)
    try {
      const { habits, logs } = await fetchLogsForCsv()
      const csv = habitLogsToCsv(logs, habits)
      await deliver({
        file: makeFile(csv, backupFileName(todayLocal(), 'csv', 'registros'), 'text/csv;charset=utf-8'),
        kind: 'csv',
        okText: `CSV listo con ${plural(logs.length, 'registro', 'registros')}.`,
      })
    } catch {
      setNotice({ kind: 'error', text: 'No se ha podido exportar el CSV. Inténtalo de nuevo.' })
    } finally {
      setBusy(null)
    }
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // permite volver a elegir el mismo archivo
    if (!file) return
    setNotice(null)
    if (file.size > MAX_BACKUP_BYTES) {
      setNotice({ kind: 'error', text: 'El archivo es demasiado grande para ser una copia de LifeDeck.' })
      return
    }
    try {
      const res = parseBackup(await file.text())
      if (!res.ok) {
        setNotice({ kind: 'error', text: res.error })
        return
      }
      setPending({ ...planRestore(res.backup), name: file.name })
    } catch {
      setNotice({ kind: 'error', text: 'No se ha podido leer el archivo.' })
    }
  }

  const disabled = busy !== null

  return (
    <>
      <Group
        title="Datos"
        footer={
          <div aria-live="polite">
            {notice ? (
              <p role={notice.kind === 'error' ? 'alert' : undefined} className={notice.kind === 'error' ? 'text-danger' : undefined}>
                {notice.text}
              </p>
            ) : (
              <p>
                La copia incluye hábitos (también archivados), registros, metas, diario, sueño, finanzas, entrenos,
                contactos, lugares, libros, consumos, peso, tareas, horario y contexto para Claude. No incluye el
                recorrido del mapa, el aire, el uso del ordenador ni los historiales de Spotify, Steam, YouTube y
                Netflix. Guárdala en Archivos o iCloud.
              </p>
            )}
          </div>
        }
      >
        <Row
          icon={
            <Tile color="blue">
              <FileJson size={17} strokeWidth={2.25} />
            </Tile>
          }
          label="Exportar copia (JSON)"
          detail={busy === 'json' ? 'Preparando…' : 'Para restaurar en LifeDeck'}
          onClick={() => void exportJson()}
          disabled={disabled}
          chevron
        />
        <Row
          icon={
            <Tile color="green">
              <FileSpreadsheet size={17} strokeWidth={2.25} />
            </Tile>
          }
          label="Exportar registros (CSV)"
          detail={busy === 'csv' ? 'Preparando…' : 'Para Numbers o Excel'}
          onClick={() => void exportCsv()}
          disabled={disabled}
          chevron
        />
        {prepared && (
          <Row
            icon={
              <Tile color="blue">
                <Share size={17} strokeWidth={2.25} />
              </Tile>
            }
            label="Guardar / Compartir"
            detail={`${prepared.kind === 'json' ? 'Copia preparada' : 'CSV preparado'} · ${formatBytes(prepared.file.size)}`}
            onClick={sharePrepared}
            disabled={disabled}
            chevron
          />
        )}
        <Row
          icon={
            <Tile color="orange">
              <ArchiveRestore size={17} strokeWidth={2.25} />
            </Tile>
          }
          label="Restaurar copia…"
          detail="Desde un archivo JSON exportado"
          onClick={() => fileInput.current?.click()}
          disabled={disabled}
          chevron
        />
      </Group>
      <input
        ref={fileInput}
        type="file"
        accept="application/json,.json"
        className="hidden"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => void onFile(e)}
      />
      <RestoreSheet
        pending={pending}
        onClose={() => setPending(null)}
        onDone={(summary, notesLeftOut) => {
          setPending(null)
          void queryClient.invalidateQueries()
          setNotice({
            kind: 'ok',
            text: `Copia restaurada: ${plural(summary.habits, 'hábito', 'hábitos')}, ${plural(summary.habitLogs, 'registro', 'registros')} y ${plural(summary.goals, 'meta', 'metas')}.${notesLeftOut ? ` No caben ${plural(notesLeftOut, 'nota', 'notas')} de contexto (el máximo es 200): borra alguna y vuelve a restaurar.` : ''}`,
          })
        }}
      />
    </>
  )
}

function RestoreSheet({
  pending,
  onClose,
  onDone,
}: {
  pending: { plan: RestorePlan; summary: BackupSummary; name: string } | null
  onClose: () => void
  onDone: (summary: BackupSummary, notesLeftOut: number) => void
}) {
  const [step, setStep] = useState<RestoreStep | null>(null)
  const [error, setError] = useState<string | null>(null)
  const running = step !== null

  async function confirm() {
    if (!pending) return
    setError(null)
    try {
      const { notesLeftOut } = await restoreBackup(pending.plan, setStep)
      setStep(null)
      onDone(pending.summary, notesLeftOut)
    } catch (e) {
      const cause = e instanceof RestoreError ? e.cause : e
      const where = e instanceof RestoreError ? ` (al guardar ${STEP_LABELS[e.step]})` : ''
      setError(`${friendlyRestoreError(cause)}${where}`)
      setStep(null)
    }
  }

  function close() {
    if (running) return
    setError(null)
    onClose()
  }

  const s = pending?.summary
  const exported = s?.exportedAt ? new Date(s.exportedAt) : null
  const exportedLabel =
    exported && !Number.isNaN(exported.getTime())
      ? exported.toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'short' })
      : null

  return (
    <Sheet open={pending !== null} onClose={close} title="Restaurar copia">
      {s && (
        <div className="flex flex-col gap-5">
          <p className="text-[15px] text-muted">
            <span className="font-medium text-text">{pending?.name}</span>
            {exportedLabel && <> · creada el {exportedLabel}</>}
          </p>
          <Group>
            <SummaryRow label="Hábitos" value={s.habits} extra={s.archivedHabits ? plural(s.archivedHabits, 'archivado', 'archivados') : undefined} />
            <SummaryRow label="Registros" value={s.habitLogs} />
            <SummaryRow label="Metas" value={s.goals} />
            <SummaryRow label="Historial de metas" value={s.goalEntries} />
            <SummaryRow label="Entradas de diario" value={s.journalEntries} />
            <SummaryRow label="Noches de sueño" value={s.sleepLogs} />
            <SummaryRow label="Apuntes de finanzas" value={s.financeEntries} />
            <SummaryRow label="Entrenos" value={s.workouts} />
            {EXTRA_NAMES.filter((t) => s.extra[t] > 0).map((t) => (
              <SummaryRow key={t} label={sentence(EXTRA_TABLES[t].label)} value={s.extra[t]} />
            ))}
          </Group>
          <p className="px-1 text-[13px] leading-snug text-muted">
            Se añadirán o actualizarán estos datos. No se borra nada de lo que ya tienes; si un registro existe en
            ambos sitios, gana el de la copia.
            {s.skipped > 0 && ` Se omitirán ${plural(s.skipped, 'fila incompleta o duplicada', 'filas incompletas o duplicadas')}.`}
            {s.exportOnly > 0 &&
              ' Los resúmenes que suben PersAcc y Global-Position (categorías, meses, patrimonio) van en la copia pero no se restauran: esas apps los vuelven a subir.'}
          </p>
          <div aria-live="polite" className="min-h-5 px-1 text-[13px]">
            {running && <p className="text-muted">Guardando {STEP_LABELS[step]}…</p>}
            {error && (
              <p role="alert" className="text-danger">
                {error}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <Button onClick={() => void confirm()} disabled={running}>
              {running ? 'Restaurando…' : 'Restaurar copia'}
            </Button>
            <Button variant="ghost" onClick={close} disabled={running}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  )
}

function SummaryRow({ label, value, extra }: { label: string; value: number; extra?: string }) {
  return (
    <Row
      label={label}
      detail={extra}
      trailing={<span className="text-[15px] tabular-nums text-muted">{value.toLocaleString('es-ES')}</span>}
    />
  )
}
