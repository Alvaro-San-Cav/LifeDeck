// Texto del aviso «Estás cerca de casa de Óscar». Puro: lo prueba web/src/features/map/placeAlert.test.ts.

export interface AlertPlaceInfo {
  id: string
  name: string
}

export interface AlertContactInfo {
  name: string
  address: string | null
}

export interface PlacePush {
  title: string
  body: string
  url: string
  tag: string
}

/** «Casa de Óscar» → «Estás cerca de casa de Óscar»; el cuerpo, de quién es y dónde vive («Óscar Navarro · 3º B»). */
export function placeAlertPayload(place: AlertPlaceInfo, contact: AlertContactInfo | null): PlacePush {
  const name = place.name.trim()
  const lower = /^(casa|piso|chalet|trabajo|oficina|bar|restaurante|tienda)\b/i.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name
  const address = contact?.address?.trim() || null
  const body = contact ? [contact.name.trim(), address].filter(Boolean).join(' · ') : ''
  return { title: `Estás cerca de ${lower}`.slice(0, 120), body: body.slice(0, 240), url: '/map', tag: `place-${place.id}` }
}

export interface PushResult {
  ok: boolean
  status?: number
}

/** Ningún dispositivo lo recibió por un fallo pasajero: se suelta para que el próximo lote lo reintente. */
export function shouldRelease(results: readonly PushResult[]): boolean {
  return results.length > 0 && results.every((r) => !r.ok && r.status !== 404 && r.status !== 410)
}
