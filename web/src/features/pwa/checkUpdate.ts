export type UpdateCheck = 'unsupported' | 'latest' | 'updating'

/**
 * Pide al navegador que vuelva a descargar sw.js. Si hay versión nueva, el service worker
 * se instala y activa solo (autoUpdate) y el banner ofrece recargar.
 */
export async function checkForUpdate(): Promise<UpdateCheck> {
  if (!('serviceWorker' in navigator)) return 'unsupported'
  const reg = await navigator.serviceWorker.getRegistration()
  if (!reg) return 'unsupported'
  await reg.update()
  return reg.installing || reg.waiting ? 'updating' : 'latest'
}
