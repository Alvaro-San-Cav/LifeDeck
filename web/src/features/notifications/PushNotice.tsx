// Cartel con el aviso que acabas de pulsar: así, al entrar desde una notificación, sabes qué era y por qué estás
// en esta sección. Se cierra solo a los 12 s o con la X.
import { Bell, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { PUSH_OPEN, readNotice, stripNotice, type Notice } from './pushLink'

const SHOW_MS = 12_000

export function PushNotice() {
  const { pathname, search, hash } = useLocation()
  const navigate = useNavigate()
  const [notice, setNotice] = useState<Notice | null>(null)
  const [seen, setSeen] = useState('')

  // Aviso en la URL (app abierta desde la notificación): se guarda al renderizar y luego se limpia la URL.
  const fromUrl = readNotice(search)
  if (fromUrl && seen !== search) {
    setSeen(search)
    setNotice(fromUrl)
  } else if (!fromUrl && seen) setSeen('') // URL ya limpia: el mismo aviso, pulsado otra vez, vuelve a salir
  useEffect(() => {
    if (readNotice(search)) navigate(pathname + stripNotice(search) + hash, { replace: true })
  }, [pathname, search, hash, navigate])

  // Con la app ya abierta, el service worker pide navegar sin recargar.
  useEffect(() => {
    const sw = navigator.serviceWorker
    if (!sw) return
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { type?: string; url?: string } | null
      if (d?.type === PUSH_OPEN && typeof d.url === 'string' && d.url.startsWith('/')) navigate(d.url)
    }
    sw.addEventListener('message', onMessage)
    return () => sw.removeEventListener('message', onMessage)
  }, [navigate])

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), SHOW_MS)
    return () => clearTimeout(t)
  }, [notice])

  if (!notice) return null
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center px-3 pt-[calc(env(safe-area-inset-top)+8px)]">
      <div className="panel cut-sm pointer-events-auto flex w-full max-w-md animate-fade-in items-start gap-2.5 p-3 shadow-[inset_0_0_0_1px_var(--color-accent)]">
        <Bell size={16} aria-hidden className="mt-0.5 shrink-0 text-accent" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="readout-k">Has abierto este aviso</span>
          {notice.title && <span className="text-[13px] font-semibold text-text">{notice.title}</span>}
          {notice.body && <span className="text-[12px] text-muted">{notice.body}</span>}
        </div>
        <button type="button" onClick={() => setNotice(null)} aria-label="Cerrar aviso" className="press -m-1 flex h-8 w-8 shrink-0 items-center justify-center text-muted">
          <X size={16} />
        </button>
      </div>
    </div>
  )
}
