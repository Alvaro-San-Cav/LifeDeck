// Importar la exportación de Netflix (.zip entero o CSV sueltos), eligiendo tu perfil si la cuenta tiene varios.
import { useRef, useState } from 'react'
import { Button, cx } from '../../components/ui'
import { Panel } from '../../components/media'
import { fmtD } from '../../lib/fmt'
import { unzipText } from '../../lib/unzip'
import { fmtMinutes, importSummary, localDay, startT, viewMs } from './analysis'
import { useDeleteNetflixData, useImportViews, useKeepOnlyProfile } from './api'
import { VIEWS_FILE, baseName, parseExtras, wanted } from './extras'
import { parseNetflixCsv, type ParseResult } from './history'
import { readProfile, saveProfile } from './profile'
import type { NetflixView } from './types'

type Parsed = Extract<ParseResult, { ok: true }>
/** Archivos leídos a la espera de que elijas perfil. */
type Pending = { parsed: Parsed; files: Map<string, string> }

interface ProfileRow {
  name: string
  views: number
  min: number
  last: string
}

function profileRows(views: readonly NetflixView[]): ProfileRow[] {
  const m = new Map<string, ProfileRow>()
  for (const v of views) {
    if (!v.profile) continue
    const r = m.get(v.profile) ?? { name: v.profile, views: 0, min: 0, last: '' }
    r.views++
    r.min += viewMs(v) / 60_000
    const d = localDay(startT(v))
    if (d > r.last) r.last = d
    m.set(v.profile, r)
  }
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }))
}

/** Lista de perfiles para elegir el tuyo. */
function ProfileList({ rows, disabled, onPick }: { rows: ProfileRow[]; disabled: boolean; onPick: (name: string) => void }) {
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((p) => (
        <li key={p.name}>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onPick(p.name)}
            className="press cut-sm flex min-h-12 w-full items-center justify-between gap-3 bg-surface-2 px-3 py-2 text-left shadow-[inset_0_0_0_1px_var(--color-border)] disabled:opacity-40"
          >
            <span className="min-w-0 truncate text-[14px] font-semibold text-text">{p.name}</span>
            <span className="shrink-0 text-right font-mono text-[11px] text-muted">
              {fmtMinutes(p.min)}
              <span className="block text-subtle">último {fmtD(p.last)}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/** Lo guardado mezcla varios perfiles (importaciones antiguas): hay que elegir antes de ver nada. */
export function ProfileGate({ views }: { views: readonly NetflixView[] }) {
  const keep = useKeepOnlyProfile()
  const [pick, setPick] = useState<string | null>(null)
  const others = pick ? views.filter((v) => v.timed && v.profile !== pick).length : 0
  return (
    <Panel title="¿Cuál es tu perfil?">
      <p className="text-[13px] text-muted">Tu historial guardado mezcla a todos los perfiles de la cuenta. Elige el tuyo y aquí, en Ocio digital, en la semana y en el sueño solo contará lo que ves tú.</p>
      {pick ? (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] text-text">
            Se queda solo <span className="font-semibold text-accent">{pick}</span> y se borran de LifeDeck {others.toLocaleString('es-ES')} visionados de los demás. Puedes
            recuperarlos volviendo a importar.
          </p>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" disabled={keep.isPending} onClick={() => setPick(null)}>
              Volver
            </Button>
            <Button className="flex-1" disabled={keep.isPending} onClick={() => keep.mutate(pick, { onSuccess: () => saveProfile(pick) })}>
              {keep.isPending ? 'Limpiando…' : 'Solo el mío'}
            </Button>
          </div>
        </div>
      ) : (
        <ProfileList rows={profileRows(views)} disabled={keep.isPending} onPick={setPick} />
      )}
      {keep.isError && (
        <p role="alert" className="text-[13px] text-danger">
          No se pudo limpiar. Revisa la conexión y vuelve a intentarlo.
        </p>
      )}
    </Panel>
  )
}

function HowTo() {
  return (
    <>
      <p className="mt-2 font-semibold text-text">Completo (recomendado)</p>
      <ol className="mt-1 list-decimal space-y-1 pl-5">
        <li>
          En netflix.com: Cuenta › Seguridad y privacidad › <span className="text-text">«Descargar tu información personal»</span>.
        </li>
        <li>Confirma el correo. Netflix tarda hasta 30 días (suele ser menos).</li>
        <li>
          Sube el <span className="text-text">.zip tal cual</span> y elige tu perfil.
        </li>
      </ol>
      <p className="mt-2 font-semibold text-text">Rápido (solo títulos y días)</p>
      <ol className="mt-1 list-decimal space-y-1 pl-5">
        <li>
          Abre <span className="text-text">netflix.com/viewingactivity</span> con tu perfil y pulsa «Descargar todo» al final.
        </li>
        <li>Sube NetflixViewingHistory.csv. Sin hora no hay cruce con el sueño.</li>
      </ol>
      <p className="mt-2 text-[12px] text-subtle">
        Se procesa en tu dispositivo y solo se guarda tu perfil: visionados, búsquedas, valoraciones, avances, pausas y aperturas. Los pagos, las IP, el correo y los demás perfiles no se
        abren ni se suben.
      </p>
    </>
  )
}

export function ImportPanel({ views }: { views: readonly NetflixView[] }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const importer = useImportViews()
  const del = useDeleteNetflixData()
  const [msg, setMsg] = useState<string | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)
  const busy = importer.isPending || progress !== null

  async function save({ parsed, files }: Pending, profile: string | null) {
    setPending(null)
    setProgress('Preparando…')
    try {
      const mine = profile ? parsed.views.filter((v) => v.profile === profile) : parsed.views
      const events = profile ? parseExtras(files, profile, parsed.minor, mine) : []
      const n = await importer.mutateAsync({
        views: mine,
        events,
        profile,
        onProgress: (d, t) => setProgress(`Guardando ${d.toLocaleString('es-ES')} / ${t.toLocaleString('es-ES')}…`),
      })
      if (profile) saveProfile(profile)
      setMsg(importSummary(n, profile, parsed.kind === 'simple'))
    } catch {
      setMsg('No se pudo importar. Vuelve a intentarlo: lo ya guardado no se duplica.')
    } finally {
      setProgress(null)
    }
  }

  async function onFiles(list: FileList | null) {
    if (!list?.length) return
    setMsg(null)
    setPending(null)
    setProgress('Leyendo archivos…')
    try {
      const files = new Map<string, string>()
      for (const f of list) {
        if (/\.zip$/i.test(f.name)) for (const [path, text] of await unzipText(await f.arrayBuffer(), wanted)) files.set(baseName(path), text)
        else files.set(f.name.toLowerCase(), await f.text())
      }
      // El de visionados por nombre o, si lo han renombrado, el primero que se deje leer.
      const named = files.get(VIEWS_FILE)
      const candidates = named !== undefined ? [named] : [...files.values()]
      const parsed = candidates.map(parseNetflixCsv).find((r): r is Parsed => r.ok)
      if (!parsed) {
        setMsg('No parece la exportación de Netflix. Sube el .zip, ViewingActivity.csv o NetflixViewingHistory.csv.')
        return
      }
      if (parsed.profiles.length > 1) setPending({ parsed, files })
      else await save({ parsed, files }, parsed.profiles[0] ?? null)
    } catch {
      setMsg('No se pudo leer el archivo. Si es el .zip de Netflix, prueba a descomprimirlo y subir los CSV.')
    } finally {
      setProgress(null)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const fileInput = (
    <input
      ref={fileRef}
      type="file"
      multiple
      accept=".zip,.csv,application/zip,text/csv"
      className="hidden"
      aria-label="Exportación de Netflix"
      onChange={(e) => void onFiles(e.target.files)}
    />
  )
  const saved = readProfile()
  const rows = pending ? profileRows(pending.parsed.views) : []
  const chooser = pending && (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] text-text">La cuenta tiene {rows.length} perfiles. ¿Cuál eres tú? Solo se guarda ese.</p>
      <ProfileList rows={[...rows].sort((a, b) => Number(b.name === saved) - Number(a.name === saved))} disabled={busy} onPick={(p) => void save(pending, p)} />
      <Button variant="ghost" onClick={() => setPending(null)}>
        Cancelar
      </Button>
    </div>
  )
  const status = (small: boolean) => (
    <>
      {progress && (
        <p role="status" className={cx(small ? 'text-[12px]' : 'text-[13px]', 'text-accent')}>
          {progress}
        </p>
      )}
      {msg && (
        <p role="status" className={cx(small ? 'text-[12px]' : 'text-[13px]', 'text-text')}>
          {msg}
        </p>
      )}
    </>
  )

  // Sin historial: panel completo con instrucciones.
  if (!views.length) {
    return (
      <Panel id="netflix-import" title="Importar">
        {fileInput}
        {!pending && (
          <Button variant="tinted" disabled={busy} onClick={() => fileRef.current?.click()}>
            Importar .zip de Netflix
          </Button>
        )}
        {chooser}
        {status(false)}
        <details className="text-[13px] text-muted" open>
          <summary className="cursor-pointer text-text">Cómo conseguir tu historial</summary>
          <HowTo />
        </details>
      </Panel>
    )
  }

  // Con historial: una línea discreta; instrucciones y borrado, plegados.
  return (
    <div id="netflix-import" className="panel cut-sm flex flex-col gap-1.5 px-3 py-2">
      {fileInput}
      <div className="flex items-center gap-2 text-[12px]">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-muted">
          {views.find((v) => v.profile)?.profile ?? 'Netflix'} · {views.length.toLocaleString('es-ES')} visionados · {fmtD(localDay(startT(views[0])))} –{' '}
          {fmtD(localDay(startT(views[views.length - 1])))}
        </span>
        <button type="button" className="readout-k min-h-11 shrink-0 px-1 text-accent disabled:opacity-40" disabled={busy} onClick={() => fileRef.current?.click()}>
          {busy ? 'Importando…' : 'Actualizar'}
        </button>
      </div>
      {chooser}
      {status(true)}
      <details className="text-[12px] text-muted">
        <summary className="flex min-h-11 cursor-pointer items-center text-text">Cómo exportar y borrar datos</summary>
        <HowTo />
        <div className="mt-3 border-t border-border pt-3">
          {confirmDel ? (
            <div className="flex flex-col gap-2">
              <p className="text-[13px] text-danger">Se borrará todo lo de Netflix guardado en LifeDeck (tu cuenta de Netflix no se toca).</p>
              <div className="flex gap-2">
                <Button variant="secondary" className="flex-1" onClick={() => setConfirmDel(false)}>
                  Cancelar
                </Button>
                <Button variant="danger" className="flex-1" disabled={del.isPending} onClick={() => del.mutate(undefined, { onSettled: () => setConfirmDel(false) })}>
                  {del.isPending ? 'Borrando…' : 'Borrar'}
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="danger" className="w-full" onClick={() => setConfirmDel(true)}>
              Borrar historial guardado
            </Button>
          )}
          {del.isError && (
            <p role="alert" className="mt-2 text-[13px] text-danger">
              No se pudo borrar. Revisa la conexión y vuelve a intentarlo.
            </p>
          )}
        </div>
      </details>
    </div>
  )
}
