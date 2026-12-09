// Ajustes › YouTube: historial importado (borrar) y permiso de lectura de YouTube en Google.
import { useEffect } from 'react'
import { Link2, PlaySquare, Trash2 } from 'lucide-react'
import { Group, Row } from '../../components/ui'
import { useConnectYoutube, useDeleteYoutubeData, useYoutubeSummary, useYtStatus } from './api'

export function YoutubeSettings() {
  const summary = useYoutubeSummary()
  const status = useYtStatus()
  const connect = useConnectYoutube()
  const del = useDeleteYoutubeData()
  const s = summary.data
  const st = status.data

  const ready = Boolean(s)
  useEffect(() => {
    if (ready && window.location.hash === '#youtube') document.getElementById('youtube')?.scrollIntoView({ block: 'start' })
  }, [ready])

  const detail = !s
    ? summary.isError
      ? 'No se pudo cargar'
      : 'Comprobando…'
    : s.total
      ? `${s.total.toLocaleString('es-ES')} reproducciones${s.first && s.last ? ` · ${new Date(s.first).toLocaleDateString('es-ES')} – ${new Date(s.last).toLocaleDateString('es-ES')}` : ''}`
      : 'Sin historial importado'
  const perm = !st ? (status.isError ? 'No se pudo comprobar' : 'Comprobando…') : !st.configured ? 'Google sin configurar en el servidor' : st.youtube ? `Permiso dado (${st.email ?? 'Google'})` : 'Sin permiso: duraciones estimadas'

  return (
    <div id="youtube">
      <Group
        title="YouTube"
        footer={
          <>
            El historial se importa desde Google Takeout en la página YouTube. El permiso de solo lectura sirve para saber cuánto dura cada vídeo y su categoría.
            {(del.isError || connect.isError) && (
              <p role="alert" className="mt-1 text-danger">
                {del.isError ? 'No se pudo borrar.' : 'No se pudo abrir Google.'}
              </p>
            )}
          </>
        }
      >
        <Row icon={<PlaySquare size={18} className={s?.total ? 'text-accent' : 'text-subtle'} aria-hidden />} label="Historial" detail={detail} />
        <Row icon={<Link2 size={18} className={st?.youtube ? 'text-accent' : 'text-subtle'} aria-hidden />} label="Duraciones y categorías" detail={perm} />
        {st?.configured && !st.youtube && (
          <Row
            icon={<Link2 size={18} className="text-accent" aria-hidden />}
            label={connect.isPending ? 'Abriendo Google…' : 'Dar permiso de YouTube'}
            onClick={() => connect.mutate()}
            disabled={connect.isPending}
            chevron
          />
        )}
        {Boolean(s?.total) && (
          <Row
            icon={<Trash2 size={18} className="text-danger" aria-hidden />}
            label={del.isPending ? 'Borrando…' : 'Borrar historial importado'}
            destructive
            onClick={() => confirm('¿Borrar todo el historial de YouTube guardado en LifeDeck? Tu cuenta de YouTube no se toca.') && del.mutate()}
            disabled={del.isPending}
          />
        )}
      </Group>
    </div>
  )
}
