import { useNavigate } from 'react-router-dom'
import { RefreshCw, Watch } from 'lucide-react'
import { Button, Group, Row } from '../../components/ui'
import { garminErrorText, useGarminStatus, useSyncGarmin } from '../training/api'
import { keyReminder, relativeAgo } from '../training/logic'

const icon = <Watch size={20} className="text-muted" aria-hidden />

/**
 * Estado de Garmin en la página Sueño: última sincronización y botón para traer las noches recientes.
 * Reutiliza la sync de Entreno (actividades + sueño); sin conexión o con la clave caducada lleva a Entreno.
 */
export function GarminSleepSync() {
  const navigate = useNavigate()
  const status = useGarminStatus()
  const sync = useSyncGarmin()
  const st = status.data

  let row
  if (status.isPending) {
    row = <Row icon={icon} label="Garmin" detail="Comprobando…" />
  } else if (status.error || !st) {
    row = <Row icon={icon} label="Garmin" detail={garminErrorText(status.error)} />
  } else if (!st.connected) {
    row = (
      <Row icon={icon} label="Garmin" detail="No conectado · conéctalo en Entreno" chevron onClick={() => navigate('/training')} />
    )
  } else if (keyReminder(st)?.kind === 'expired') {
    row = (
      <Row
        icon={icon}
        label="Garmin"
        detail={<span className="text-warning">La clave ha caducado · pega una nueva</span>}
        chevron
        onClick={() => navigate('/training?garmin=renew')}
      />
    )
  } else {
    const detail = sync.isPending
      ? 'Sincronizando…'
      : sync.data
        ? `Sincronizado ahora · ${sync.data.sleep} ${sync.data.sleep === 1 ? 'noche' : 'noches'}`
        : st.last_sync_at
          ? `Sincronizado ${relativeAgo(st.last_sync_at)}`
          : 'Aún sin sincronizar'
    row = (
      <Row
        icon={icon}
        label="Garmin"
        detail={detail}
        trailing={
          <Button
            variant="secondary"
            className="min-h-11 shrink-0 px-3"
            onClick={() => sync.mutate()}
            disabled={sync.isPending}
            aria-label="Sincronizar Garmin"
          >
            <RefreshCw size={15} className={sync.isPending ? 'animate-spin' : undefined} aria-hidden />
            Sincronizar
          </Button>
        }
      />
    )
  }

  return (
    <Group
      title="Reloj"
      footer={
        sync.error ? (
          <span role="alert" className="text-danger">
            {garminErrorText(sync.error)}
          </span>
        ) : (
          'Las noches del reloj traen puntuación y fases, y completan la hora que no hayas marcado.'
        )
      }
    >
      {row}
    </Group>
  )
}
