import { useState } from 'react'
import { Info, RefreshCw } from 'lucide-react'
import { Group, Row } from '../../components/ui'
import { checkForUpdate, type UpdateCheck } from '../pwa/checkUpdate'
import { APP_VERSION } from '../pwa/version'
import { Tile } from './Tile'

const RESULT_TEXT: Record<UpdateCheck, string> = {
  latest: 'Tienes la última versión.',
  updating: 'Descargando la versión nueva… Aparecerá un aviso para actualizar.',
  unsupported: 'Este navegador no admite actualizaciones en segundo plano. Recarga la página.',
}

/** Sección "Acerca de": versión instalada y comprobación manual de actualizaciones. */
export function AboutSettings() {
  const [checking, setChecking] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function onCheck() {
    setChecking(true)
    setMessage(null)
    try {
      setMessage(RESULT_TEXT[await checkForUpdate()])
    } catch {
      setMessage('No se ha podido comprobar. ¿Tienes conexión?')
    } finally {
      setChecking(false)
    }
  }

  return (
    <Group title="Acerca de" footer={<p aria-live="polite">{message}</p>}>
      <Row
        icon={
          <Tile color="slate">
            <Info size={17} strokeWidth={2.25} />
          </Tile>
        }
        label="Versión"
        trailing={<span className="text-[15px] tabular-nums text-muted select-text">{APP_VERSION}</span>}
      />
      <Row
        icon={
          <Tile color="teal">
            <RefreshCw size={17} strokeWidth={2.25} />
          </Tile>
        }
        label={checking ? 'Comprobando…' : 'Buscar actualizaciones'}
        disabled={checking}
        onClick={() => void onCheck()}
      />
    </Group>
  )
}
