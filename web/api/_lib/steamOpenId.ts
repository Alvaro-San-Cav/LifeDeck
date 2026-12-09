// Vincular Steam demostrando que la cuenta es tuya: "Iniciar sesión con Steam" (OpenID 2.0).
// Steam redirige de vuelta con una aserción firmada; se valida preguntando a Steam (check_authentication)
// y el SteamID sale del claimed_id. Sin esto, cualquiera podría vincular el SteamID de otra persona.
import type { Fetch } from './gcal.ts'

export const STEAM_OPENID = 'https://steamcommunity.com/openid/login'
const NS = 'http://specs.openid.net/auth/2.0'
const IDENTIFIER_SELECT = 'http://specs.openid.net/auth/2.0/identifier_select'
const CLAIMED_RE = /^https:\/\/steamcommunity\.com\/openid\/id\/(7656119\d{10})$/

/** URL a la que mandar al navegador para iniciar sesión en Steam. */
export function steamLoginUrl(returnTo: string, realm: string): string {
  const q = new URLSearchParams({
    'openid.ns': NS,
    'openid.mode': 'checkid_setup',
    'openid.return_to': returnTo,
    'openid.realm': realm,
    'openid.identity': IDENTIFIER_SELECT,
    'openid.claimed_id': IDENTIFIER_SELECT,
  })
  return `${STEAM_OPENID}?${q}`
}

/**
 * SteamID64 si la vuelta de Steam es auténtica; null si no.
 * `expectedReturnTo`: la URL exacta que se mandó como return_to (incluye el state firmado).
 */
export async function verifySteamAssertion(fetchFn: Fetch, params: URLSearchParams, expectedReturnTo: string): Promise<string | null> {
  if (params.get('openid.ns') !== NS || params.get('openid.mode') !== 'id_res') return null
  if (params.get('openid.op_endpoint') !== STEAM_OPENID) return null
  if (params.get('openid.return_to') !== expectedReturnTo) return null
  const claimed = params.get('openid.claimed_id') ?? ''
  const m = CLAIMED_RE.exec(claimed)
  if (!m || params.get('openid.identity') !== claimed) return null
  // Los campos firmados tienen que incluir lo que usamos.
  const signed = new Set((params.get('openid.signed') ?? '').split(','))
  for (const f of ['op_endpoint', 'claimed_id', 'identity', 'return_to', 'response_nonce', 'assoc_handle']) if (!signed.has(f)) return null

  // Steam confirma la firma (modo sin estado: la asociación la guarda Steam).
  const body = new URLSearchParams()
  for (const [k, v] of params) if (k.startsWith('openid.')) body.set(k, v)
  body.set('openid.mode', 'check_authentication')
  const res = await fetchFn(STEAM_OPENID, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'text/plain' },
    body: body.toString(),
  })
  if (!res.ok) return null
  const text = await res.text()
  return /(^|\n)is_valid:true(\n|$)/.test(text) ? m[1] : null
}
