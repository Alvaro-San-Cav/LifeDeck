// Ajustes › Google Calendar: estado de la conexión, conectar y desconectar.
import { CalendarDays, Link2, Unlink } from 'lucide-react'
import { Group, Row } from '../../components/ui'
import { gcalErrorText, useConnectGcal, useDisconnectGcal, useGcalStatus } from './api'

export function GcalSettings() {
  const status = useGcalStatus()
  const connect = useConnectGcal()
  const dis = useDisconnectGcal()
  const st = status.data
  const connected = Boolean(st?.connected)

  const detail = status.isPending
    ? 'Comprobando…'
    : status.isError
      ? 'No se pudo comprobar'
      : !st?.configured
        ? 'Sin configurar en el servidor'
        : connected
          ? (st.email ?? 'Conectado')
          : 'Sin conectar'

  const error = connect.isError ? gcalErrorText(connect.error) : dis.isError ? gcalErrorText(dis.error) : null

  return (
    <Group
      title="Google Calendar"
      footer={
        <>
          La pestaña Agenda muestra y edita tus eventos. Todo se guarda en Google: desconectar no borra nada.
          {error && (
            <p role="alert" className="mt-1 text-danger">
              {error}
            </p>
          )}
        </>
      }
    >
      <Row
        icon={<CalendarDays size={18} className={connected ? 'text-accent' : 'text-subtle'} aria-hidden />}
        label="Google Calendar"
        detail={detail}
      />
      {st?.configured && !connected && (
        <Row
          icon={<Link2 size={18} className="text-accent" aria-hidden />}
          label={connect.isPending ? 'Abriendo Google…' : 'Conectar con Google'}
          onClick={() => connect.mutate()}
          disabled={connect.isPending}
          chevron
        />
      )}
      {connected && (
        <Row
          icon={<Unlink size={18} className="text-danger" aria-hidden />}
          label={dis.isPending ? 'Desconectando…' : 'Desconectar Google'}
          onClick={() => confirm('¿Desconectar Google Calendar? Tus eventos siguen en Google.') && dis.mutate()}
          disabled={dis.isPending}
        />
      )}
    </Group>
  )
}
