import { useState, type ReactNode } from 'react'
import { Bell, BellOff, BellRing, Settings2, Share, SquarePlus } from 'lucide-react'
import { Group, Row, Toggle } from '../../components/ui'
import { deviceTimezone } from '../../lib/dates'
import { Tile as BaseTile } from '../settings/Tile'
import { showTestNotification } from './testNotification'
import { pushErrorMessage, usePush, type PushStatus } from './usePush'

function Tile({ children, color = 'red' }: { children: ReactNode; color?: string }) {
  return <BaseTile color={color}>{children}</BaseTile>
}

export function NotificationsSettings() {
  const { status, permission, busy, error, enable, disable } = usePush()
  const [testState, setTestState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [testError, setTestError] = useState<string | null>(null)
  const canTest = permission === 'granted' && (status === 'on' || status === 'off' || status === 'missing-config')

  async function sendTest() {
    setTestError(null)
    setTestState('sending')
    try {
      await showTestNotification()
      setTestState('sent')
    } catch (e) {
      setTestError(pushErrorMessage(e, 'No se ha podido mostrar la notificación.'))
      setTestState('idle')
    }
  }

  const shownError = error ?? testError
  const footer = (
    <div aria-live="polite">
      <Footer status={status} />
      {shownError && (
        <p role="alert" className="mt-1 text-danger">
          {shownError}
        </p>
      )}
      {!shownError && testState === 'sent' && (
        <p className="mt-1">Notificación enviada. Si no la ves, revisa Ajustes de iOS › Notificaciones › LifeDeck.</p>
      )}
    </div>
  )

  return (
    <Group title="Recordatorios" footer={footer}>
      <Body status={status} busy={busy} enable={enable} disable={disable} />
      {canTest && (
        <Row
          icon={
            <Tile color="orange">
              <BellRing size={17} strokeWidth={2.25} />
            </Tile>
          }
          label="Notificación de prueba"
          detail={testState === 'sending' ? 'Enviando…' : 'Comprueba cómo llegan los avisos'}
          disabled={testState === 'sending'}
          onClick={() => void sendTest()}
        />
      )}
    </Group>
  )
}

function Body({
  status,
  busy,
  enable,
  disable,
}: Pick<ReturnType<typeof usePush>, 'status' | 'busy' | 'enable' | 'disable'>) {
  const bell = (
    <Tile>
      <Bell size={17} strokeWidth={2.25} />
    </Tile>
  )
  const off = (
    <Tile color="slate">
      <BellOff size={17} strokeWidth={2.25} />
    </Tile>
  )

  switch (status) {
    case 'loading':
      return <Row icon={bell} label="Avisos de hábitos" detail="Comprobando…" />
    case 'unsupported':
      return <Row icon={off} label="Avisos de hábitos" detail="No disponibles en este navegador" />
    case 'needs-install':
      return (
        <>
          <Row icon={bell} label="Instala LifeDeck para recibir avisos" />
          <ol className="flex flex-col gap-3 px-4 py-3 text-[15px]">
            <Step n={1} icon={<Share size={16} />}>
              Pulsa <strong className="font-semibold">Compartir</strong> en Safari.
            </Step>
            <Step n={2} icon={<SquarePlus size={16} />}>
              Elige <strong className="font-semibold">Añadir a pantalla de inicio</strong>.
            </Step>
            <Step n={3}>Abre LifeDeck desde el icono y vuelve aquí.</Step>
          </ol>
        </>
      )
    case 'denied':
      return <Row icon={off} label="Notificaciones bloqueadas" detail="Permiso denegado en este dispositivo" />
    case 'missing-config':
      return (
        <Row
          icon={
            <Tile color="slate">
              <Settings2 size={17} strokeWidth={2.25} />
            </Tile>
          }
          label="Falta configuración"
          detail="Clave VAPID pública no definida"
        />
      )
    case 'off':
    case 'on': {
      const on = status === 'on'
      return (
        <Row
          icon={bell}
          label="Avisos de hábitos"
          detail={busy ? (on ? 'Desactivando…' : 'Activando…') : on ? 'Activados' : 'Desactivados'}
          trailing={
            <Toggle
              label="Avisos de hábitos"
              checked={on}
              disabled={busy}
              onChange={(v) => void (v ? enable() : disable())}
            />
          }
        />
      )
    }
  }
}

function Step({ n, icon, children }: { n: number; icon?: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-center gap-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-2 text-[13px] font-semibold text-muted">
        {n}
      </span>
      <span className="flex-1">{children}</span>
      {icon && <span className="text-muted">{icon}</span>}
    </li>
  )
}

function Footer({ status }: { status: PushStatus }) {
  switch (status) {
    case 'needs-install':
      return <p>En iPhone, las notificaciones sólo funcionan con la app instalada.</p>
    case 'denied':
      return <p>Actívalas en Ajustes de iOS › Notificaciones › LifeDeck.</p>
    case 'missing-config':
      return (
        <p>
          Falta <code>VITE_VAPID_PUBLIC_KEY</code>. Genera las claves con <code>node scripts/gen-vapid.mjs</code> (ver
          docs/push.md).
        </p>
      )
    case 'off':
    case 'on':
      return (
        <p>
          Te avisamos a la hora de cada hábito si aún no lo has hecho. Zona horaria: {deviceTimezone()}.
        </p>
      )
    default:
      return null
  }
}
