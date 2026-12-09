import { readBrowserEnv } from '../notifications/usePush'

export type SaveResult = 'shared' | 'downloaded' | 'cancelled'

/** Crea el archivo a guardar a partir del contenido generado en el cliente. */
export function makeFile(content: string, filename: string, type: string): File {
  return new File([new Blob([content], { type })], filename, { type })
}

/**
 * ¿Se guardará con la hoja de compartir (iPhone o pantallas táctiles con Web Share de archivos)?
 * En ese caso hay que llamar a navigator.share dentro del gesto del usuario: WebKit exige activación
 * reciente y la pierde tras una descarga lenta, así que la UI prepara el archivo primero y lo comparte
 * con un segundo toque.
 */
export function canShareFile(file: File): boolean {
  const env = readBrowserEnv()
  const touch = Boolean(window.matchMedia?.('(pointer: coarse)').matches)
  return (env.isIOS || touch) && typeof navigator.share === 'function' && Boolean(navigator.canShare?.({ files: [file] }))
}

/** 1.234.567 → "1,2 MB"; 2048 → "2 KB". */
export function formatBytes(bytes: number): string {
  const kb = Math.max(1, Math.round(bytes / 1024))
  // Se decide tras redondear: 1.048.500 B no debe salir como «1.024 KB».
  if (kb >= 1024) {
    return `${(bytes / (1024 * 1024)).toLocaleString('es-ES', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`
  }
  return `${kb.toLocaleString('es-ES')} KB`
}

function download(file: File): SaveResult {
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.rel = 'noopener'
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
  return 'downloaded'
}

/**
 * Comparte (hoja de compartir: Guardar en Archivos, AirDrop…) o descarga el archivo. Llama a
 * navigator.share de forma síncrona (antes de cualquier await): úsalo directamente en el manejador
 * del toque. Si el navegador rechaza compartir, cae a un enlace de descarga.
 */
export async function shareOrDownload(file: File): Promise<SaveResult> {
  if (canShareFile(file)) {
    try {
      await navigator.share({ files: [file], title: file.name })
      return 'shared'
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'
      // NotAllowedError u otros: probamos con la descarga clásica.
    }
  }
  return download(file)
}
