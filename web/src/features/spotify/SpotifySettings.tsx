// Ajustes › Spotify: estado de la conexión, sincronizar, conectar y desconectar.
import { useEffect, useState } from 'react'
import { Link2, Music, RefreshCw, Unlink } from 'lucide-react'
import { Group, Row } from '../../components/ui'
import { useConnectSpotify, useDisconnectSpotify, useSpotifyStatus, useSyncSpotify } from './api'
import { addedMessage, syncErrorMessage } from './format'

export function SpotifySettings() {
  const status = useSpotifyStatus()
  const connect = useConnectSpotify()
  const dis = useDisconnectSpotify()
  const sync = useSyncSpotify()
  const [msg, setMsg] = useState<string | null>(null)
  const st = status.data
  const connected = Boolean(st?.connected)

  const ready = Boolean(st)
  useEffect(() => {
    if (ready && window.location.hash === '#spotify') document.getElementById('spotify')?.scrollIntoView({ block: 'start' })
  }, [ready])

  const detail = status.isPending
    ? 'Comprobando…'
    : status.isError
      ? 'No se pudo comprobar'
      : !st?.configured
        ? 'Sin configurar en el servidor'
        : connected
          ? `${st.display_name ?? 'Conectado'}${st.last_sync_at ? ` · sync ${new Date(st.last_sync_at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}` : ''}`
          : 'Sin conectar'

  const error = sync.isError
    ? syncErrorMessage(sync.error)
    : connect.isError
      ? 'No se pudo iniciar la conexión.'
      : dis.isError
        ? 'No se pudo desconectar.'
        : null

  return (
    <div id="spotify">
      <Group
        title="Spotify"
        footer={
          <>
            Se sincroniza solo cada hora (Spotify solo deja ver las últimas 50 canciones). El historial anterior se importa en la página Spotify.
            Desconectar no borra lo guardado.
            {msg && (
              <p role="status" className="mt-1 text-text">
                {msg}
              </p>
            )}
            {error && (
              <p role="alert" className="mt-1 text-danger">
                {error}
              </p>
            )}
          </>
        }
      >
        <Row icon={<Music size={18} className={connected ? 'text-accent' : 'text-subtle'} aria-hidden />} label="Spotify" detail={detail} />
        {st?.configured && !connected && (
          <Row
            icon={<Link2 size={18} className="text-accent" aria-hidden />}
            label={connect.isPending ? 'Abriendo Spotify…' : 'Conectar Spotify'}
            onClick={() => connect.mutate()}
            disabled={connect.isPending}
            chevron
          />
        )}
        {connected && (
          <Row
            icon={<RefreshCw size={18} className="text-accent" aria-hidden />}
            label={sync.isPending ? 'Sincronizando…' : 'Sincronizar ahora'}
            onClick={() => {
              setMsg(null)
              sync.mutate(undefined, { onSuccess: (r) => setMsg(addedMessage(r.added)) })
            }}
            disabled={sync.isPending}
          />
        )}
        {connected && (
          <Row
            icon={<Unlink size={18} className="text-danger" aria-hidden />}
            label={dis.isPending ? 'Desconectando…' : 'Desconectar Spotify'}
            onClick={() => confirm('¿Desconectar Spotify? Lo ya guardado en LifeDeck se queda.') && dis.mutate()}
            disabled={dis.isPending}
          />
        )}
      </Group>
    </div>
  )
}
