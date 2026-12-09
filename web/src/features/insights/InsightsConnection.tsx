// Ajustes › Acceso de lectura para Claude: token caducable de solo lectura para /api/insights.
import { useEffect, useState } from 'react'
import { Bot, Check, Copy, KeyRound, ShieldOff, TriangleAlert } from 'lucide-react'
import { Button, Group, Row, Segmented, Toggle } from '../../components/ui'
import { relativeTime } from '../finance/logic'
import {
  EXPIRY_DAYS,
  type ExpiryDays,
  expiryLabel,
  useClearInsightsAccess,
  useCreateInsightsToken,
  useInsightsAccess,
  useInsightsToken,
  useRevokeInsightsToken,
  useSetInsightsSensitive,
} from './api'

const LOGIN_CMD = 'node web/scripts/insights.mjs login'
const EXPIRY_OPTIONS = EXPIRY_DAYS.map((d) => ({ value: String(d) as `${ExpiryDays}`, label: d === 1 ? '1 día' : `${d} días` }))

export function InsightsConnection() {
  const token = useInsightsToken()
  const create = useCreateInsightsToken()
  const revoke = useRevokeInsightsToken()
  const setSensitive = useSetInsightsSensitive()
  const clearAccess = useClearInsightsAccess()
  const [days, setDays] = useState<`${ExpiryDays}`>('7')
  const [sensitive, setSensitiveDraft] = useState(false)
  const [shown, setShown] = useState<string | null>(null)
  const [copied, setCopied] = useState<'token' | 'cmd' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [now] = useState(() => Date.now())
  const row = token.data ?? null
  const expired = row ? Date.parse(row.expires_at) <= now : false
  const active = Boolean(row) && !expired
  const access = useInsightsAccess(Boolean(row))

  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(null), 2000)
    return () => clearTimeout(t)
  }, [copied])

  const status = token.isLoading
    ? 'Comprobando…'
    : !row
      ? 'Sin acceso'
      : expired
        ? 'Token caducado · genera otro'
        : [expiryLabel(row.expires_at, new Date(now)), row.last_used_at ? `usado ${relativeTime(row.last_used_at, new Date(now))}` : 'sin usar'].join(' · ')

  function generate() {
    if (active && !shown && !confirm('El token actual dejará de funcionar y habrá que volver a guardarlo en el PC. ¿Generar otro?')) return
    setError(null)
    create.mutate(
      { days: Number(days) as ExpiryDays, sensitive },
      {
        onSuccess: (t) => setShown(t),
        onError: () => setError('No se pudo generar el token. ¿Está aplicada la migración 0055?'),
      },
    )
  }

  function onRevoke() {
    if (!confirm('Claude dejará de poder leer tus datos al momento. ¿Revocar el token?')) return
    setError(null)
    revoke.mutate(undefined, {
      onSuccess: () => setShown(null),
      onError: () => setError('No se pudo revocar. Inténtalo de nuevo.'),
    })
  }

  function onSensitive(v: boolean) {
    if (!active) return setSensitiveDraft(v)
    if (v && !confirm('Claude podrá leer también tu ubicación, sitios, contactos y diario. ¿Seguro?')) return
    setError(null)
    setSensitive.mutate(v, { onError: () => setError('No se pudo cambiar el permiso.') })
  }

  async function copy(what: 'token' | 'cmd', text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(what)
    } catch {
      setError('No se pudo copiar. Mantén pulsado el texto para copiarlo.')
    }
  }

  const sensitiveOn = active ? row!.allow_sensitive : sensitive

  return (
    <Group
      title="Acceso de lectura para Claude"
      footer={
        <>
          Solo lectura y siempre caduca. En el PC, desde la carpeta del proyecto, ejecuta{' '}
          <code className="font-mono text-accent">{LOGIN_CMD}</code> y pega el token: se guarda cifrado con tu usuario de
          Windows. Cada acceso queda registrado aquí.
          {error && (
            <p role="alert" className="mt-1 text-danger">
              {error}
            </p>
          )}
        </>
      }
    >
      <Row icon={<Bot size={18} className={active ? 'text-accent' : 'text-subtle'} aria-hidden />} label="Claude" detail={status} />

      <Row
        label="Ubicación, contactos y diario"
        detail={sensitiveOn ? 'Incluidos' : 'Fuera (recomendado)'}
        trailing={
          <Toggle
            checked={sensitiveOn}
            onChange={onSensitive}
            label="Incluir ubicación, contactos y diario"
            disabled={setSensitive.isPending}
          />
        }
      />

      {!active && (
        <div className="px-4 py-3">
          <Segmented label="Caducidad del token" value={days} options={EXPIRY_OPTIONS} onChange={setDays} />
        </div>
      )}

      {shown && (
        <div className="flex flex-col gap-3 px-4 py-3">
          <p className="flex items-start gap-2 text-[13px] leading-snug text-danger">
            <TriangleAlert size={16} className="mt-px shrink-0" aria-hidden />
            Cópialo ahora: solo se muestra una vez. Quien lo tenga puede leer tus datos hasta que caduque o lo revoques.
          </p>
          <code className="block bg-surface-2 p-3 font-mono text-xs break-all text-text select-all">{shown}</code>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="tinted" onClick={() => copy('token', shown)}>
              {copied === 'token' ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
              {copied === 'token' ? 'Copiado' : 'Token'}
            </Button>
            <Button variant="secondary" onClick={() => copy('cmd', LOGIN_CMD)}>
              {copied === 'cmd' ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
              {copied === 'cmd' ? 'Copiado' : 'Comando'}
            </Button>
          </div>
        </div>
      )}

      <Row
        icon={<KeyRound size={18} className="text-warning" aria-hidden />}
        label={create.isPending ? 'Generando…' : active ? 'Generar token nuevo' : 'Generar token'}
        detail={active ? 'El anterior dejará de funcionar' : `Caduca en ${days === '1' ? '1 día' : `${days} días`}`}
        onClick={generate}
        disabled={create.isPending}
        chevron
      />
      {row && (
        <Row
          icon={<ShieldOff size={18} className="text-danger" aria-hidden />}
          label={revoke.isPending ? 'Revocando…' : 'Revocar acceso'}
          detail="Deja de funcionar al momento"
          onClick={onRevoke}
          disabled={revoke.isPending}
          destructive
        />
      )}

      {row && (access.data?.length ?? 0) > 0 && (
        <div className="flex flex-col gap-1 px-4 py-3">
          <div className="flex items-center justify-between">
            <span className="hud text-[11px] text-muted">Últimos accesos</span>
            <button
              type="button"
              className="text-[12px] text-subtle underline"
              onClick={() => clearAccess.mutate()}
              disabled={clearAccess.isPending}
            >
              Borrar registro
            </button>
          </div>
          <ul className="flex flex-col gap-0.5 font-mono text-[11px] text-muted">
            {access.data!.map((a) => (
              <li key={a.id} className="flex gap-2">
                <span className="shrink-0 text-subtle">{relativeTime(a.at)}</span>
                <span className={a.status >= 400 ? 'text-danger' : 'text-text'}>{a.status}</span>
                <span className="truncate">{a.request}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Group>
  )
}
