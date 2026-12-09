// eWeLink (CoolKit Open API v2): OAuth, lectura de los monitores SONOFF AirGuard y reparto de la cuota mensual.
// Docs: https://github.com/CoolKit-Technologies/eWeLink-API (OAuth2.0.md, APICenterV2.md).
// Claves de los sensores (como SonoffLAN, UIID 266): co2 (ppm), temperature y humidity (texto) más
// tempCorrection / humCorrection; el modelo PM añade pm2_5 y pm10.
import { createHmac, randomInt } from 'node:crypto'
import type { Fetch } from './gcal.ts'

export interface EwelinkConfig {
  appId: string
  appSecret: string
  /** Clave del servidor para cifrar tokens y firmar el state. */
  secret: string
  /** Debe coincidir con la registrada en dev.ewelink.cc. */
  redirectUrl: string
}

export const REGIONS = ['cn', 'as', 'us', 'eu'] as const
export type Region = (typeof REGIONS)[number]
export const isRegion = (r: unknown): r is Region => typeof r === 'string' && (REGIONS as readonly string[]).includes(r)

export const AUTH_PAGE = 'https://c2ccdn.coolkit.cc/oauth/index.html'

export function apiHost(region: Region): string {
  return region === 'cn' ? 'https://cn-apia.coolkit.cn' : `https://${region}-apia.coolkit.cc`
}

export class EwelinkError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: number | null = null,
  ) {
    super(message)
  }
}

/** HMAC-SHA256 con el secreto de la app, en Base64 (firma del OAuth y de las llamadas sin token). */
export function sign(appSecret: string, message: string): string {
  return createHmac('sha256', appSecret).update(message, 'utf8').digest('base64')
}

const ALNUM = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
export function nonce(): string {
  let s = ''
  for (let i = 0; i < 8; i++) s += ALNUM[randomInt(ALNUM.length)]
  return s
}

/** Página de autorización de eWeLink (vuelve a redirectUrl con code, region y state). */
export function authUrl(cfg: EwelinkConfig, state: string, now = Date.now(), n = nonce()): string {
  const seq = String(now)
  const q = new URLSearchParams({
    clientId: cfg.appId,
    seq,
    authorization: sign(cfg.appSecret, `${cfg.appId}_${seq}`),
    redirectUrl: cfg.redirectUrl,
    grantType: 'authorization_code',
    state,
    nonce: n,
    showQRCode: 'false',
  })
  return `${AUTH_PAGE}?${q}`
}

/** Códigos de error de la API que importan aquí. */
function errorName(code: number): string {
  if (code === 401 || code === 402) return 'token_invalid'
  if (code === 412 || code === 403) return 'quota_exceeded'
  if (code === 406) return 'refresh_invalid'
  return `api_${code}`
}

interface CallOpts {
  method?: 'GET' | 'POST'
  query?: Record<string, string>
  body?: unknown
  token?: string
}

async function call<T>(cfg: EwelinkConfig, region: Region, path: string, fetchFn: Fetch, o: CallOpts = {}): Promise<T> {
  const method = o.method ?? 'GET'
  const qs = o.query ? new URLSearchParams(Object.entries(o.query).sort(([a], [b]) => a.localeCompare(b))).toString() : ''
  const body = o.body === undefined ? undefined : JSON.stringify(o.body)
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-CK-Appid': cfg.appId,
    'X-CK-Nonce': nonce(),
    // Sin sesión se firma el cuerpo (POST) o los parámetros ordenados (GET) con el secreto de la app.
    Authorization: o.token ? `Bearer ${o.token}` : `Sign ${sign(cfg.appSecret, body ?? qs)}`,
  }
  let res: Response
  try {
    res = await fetchFn(`${apiHost(region)}${path}${qs ? `?${qs}` : ''}`, { method, headers, body })
  } catch {
    throw new EwelinkError(502, 'network')
  }
  if (res.status === 403) throw new EwelinkError(403, 'quota_exceeded')
  const json = (await res.json().catch(() => null)) as { error?: unknown; msg?: unknown; data?: unknown } | null
  if (!res.ok) throw new EwelinkError(res.status, `http_${res.status}`)
  if (!json || typeof json !== 'object') throw new EwelinkError(502, 'bad_response')
  const code = Number(json.error ?? 0)
  if (code !== 0) throw new EwelinkError(code === 401 || code === 402 ? 401 : 502, errorName(code), code)
  return json.data as T
}

export interface Tokens {
  accessToken: string
  refreshToken: string
  atExpiresAt: string | null
  rtExpiresAt: string | null
}

const iso = (ms: unknown): string | null => {
  const n = Number(ms)
  return Number.isFinite(n) && n > 0 ? new Date(n).toISOString() : null
}

function readTokens(d: unknown, now: number): Tokens {
  const o = (d ?? {}) as Record<string, unknown>
  const accessToken = String(o.accessToken ?? o.at ?? '')
  const refreshToken = String(o.refreshToken ?? o.rt ?? '')
  if (!accessToken || !refreshToken) throw new EwelinkError(502, 'bad_tokens')
  // El AT dura 30 días y el RT 60 (docs); si la respuesta no trae las fechas, se usan esos plazos.
  return {
    accessToken,
    refreshToken,
    atExpiresAt: iso(o.atExpiredTime) ?? new Date(now + 29 * 86_400_000).toISOString(),
    rtExpiresAt: iso(o.rtExpiredTime) ?? new Date(now + 59 * 86_400_000).toISOString(),
  }
}

export async function exchangeCode(cfg: EwelinkConfig, region: Region, code: string, fetchFn: Fetch, now = Date.now()): Promise<Tokens> {
  const d = await call(cfg, region, '/v2/user/oauth/token', fetchFn, {
    method: 'POST',
    body: { code, redirectUrl: cfg.redirectUrl, grantType: 'authorization_code' },
  })
  return readTokens(d, now)
}

export async function refreshTokens(cfg: EwelinkConfig, region: Region, refreshToken: string, fetchFn: Fetch, now = Date.now()): Promise<Tokens> {
  try {
    return readTokens(await call(cfg, region, '/v2/user/refresh', fetchFn, { method: 'POST', body: { rt: refreshToken } }), now)
  } catch (e) {
    // Si ni el refresh token vale, hay que volver a conectar.
    if (e instanceof EwelinkError && (e.message === 'token_invalid' || e.message === 'refresh_invalid')) throw new EwelinkError(401, 'revoked', e.code)
    throw e
  }
}

/** Todos los dispositivos de la cuenta (propios y compartidos) con sus parámetros actuales, en una sola llamada. */
export async function listThings(cfg: EwelinkConfig, region: Region, accessToken: string, fetchFn: Fetch): Promise<unknown[]> {
  const d = await call<{ thingList?: unknown }>(cfg, region, '/v2/device/thing', fetchFn, { query: { num: '0' }, token: accessToken })
  return Array.isArray(d?.thingList) ? d.thingList : []
}

// ---------- Dispositivos y lecturas ----------

export interface DeviceInfo {
  id: string
  name: string
  model: string | null
  uiid: number | null
  kind: 'co2' | 'pm'
  online: boolean
  fw: string | null
  rssi: number | null
  shared: boolean
  /** Ajustes del aparato tal como los guarda (umbrales de alarma, corrección, luz…). */
  settings: Record<string, unknown>
}

export interface AirReading {
  device_id: string
  co2: number | null
  temp_c: number | null
  humidity: number | null
  pm25: number | null
  pm10: number | null
}

const SETTING_KEYS = [
  'tempCorrection',
  'humCorrection',
  'tempUnit',
  'co2Threshold',
  'tempThreshold',
  'humiThreshold',
  'pm25Threshold',
  'voiceAlarm',
  'sensorLight',
  'sensorLightBr',
] as const

const toNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v))
  return Number.isFinite(n) ? n : null
}
const inRange = (n: number | null, lo: number, hi: number) => (n !== null && n >= lo && n <= hi ? n : null)
const r1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10)

/** Lecturas y foto de los monitores de aire de la lista de eWeLink (ignora enchufes, luces…). */
export function parseThings(list: readonly unknown[]): { devices: DeviceInfo[]; readings: AirReading[] } {
  const devices: DeviceInfo[] = []
  const readings: AirReading[] = []
  for (const item of list) {
    const it = item as { itemType?: unknown; itemData?: unknown }
    if (it.itemType !== 1 && it.itemType !== 2) continue
    const d = (it.itemData ?? {}) as Record<string, unknown>
    const p = (d.params ?? {}) as Record<string, unknown>
    const extra = (d.extra ?? {}) as Record<string, unknown>
    const uiid = toNum(extra.uiid)
    const id = typeof d.deviceid === 'string' ? d.deviceid : ''
    const hasCo2 = 'co2' in p || uiid === 266
    const hasPm = 'pm2_5' in p || 'pm10' in p
    if (!id || (!hasCo2 && !hasPm)) continue
    const online = d.online !== false
    const settings: Record<string, unknown> = {}
    for (const k of SETTING_KEYS) if (k in p) settings[k] = p[k]
    devices.push({
      id,
      name: typeof d.name === 'string' && d.name.trim() ? d.name.trim() : (typeof d.productModel === 'string' ? d.productModel : 'AirGuard'),
      model: typeof d.productModel === 'string' ? d.productModel : null,
      uiid,
      kind: hasCo2 ? 'co2' : 'pm',
      online,
      fw: typeof p.fwVersion === 'string' ? p.fwVersion : null,
      rssi: toNum(p.rssi),
      shared: it.itemType === 2,
      settings,
    })
    // Con el aparato desconectado la nube devuelve el último valor guardado: no es una medida nueva.
    if (!online) continue
    const tCorr = toNum(p.tempCorrection) ?? 0
    const hCorr = toNum(p.humCorrection) ?? 0
    const t = toNum(p.temperature)
    const h = toNum(p.humidity)
    const reading: AirReading = {
      device_id: id,
      co2: inRange(toNum(p.co2) === null ? null : Math.round(toNum(p.co2)!), 250, 40000),
      temp_c: inRange(r1(t === null ? null : t + tCorr), -40, 85),
      humidity: inRange(r1(h === null ? null : h + hCorr), 0, 100),
      pm25: inRange(toNum(p.pm2_5) === null ? null : Math.round(toNum(p.pm2_5)!), 0, 2000),
      pm10: inRange(toNum(p.pm10) === null ? null : Math.round(toNum(p.pm10)!), 0, 2000),
    }
    if (reading.co2 !== null || reading.temp_c !== null || reading.humidity !== null || reading.pm25 !== null || reading.pm10 !== null) readings.push(reading)
  }
  return { devices, readings }
}

// ---------- Cuota ----------

/** De las 50.000 peticiones/mes de la app se reservan 5.000 para conectar, refrescar y «medir ahora». */
export const MONTH_LIMIT = 50_000
export const MONTH_BUDGET = 45_000

export const monthKey = (now: Date) => now.toISOString().slice(0, 7)

export function minutesLeftInMonth(now: Date): number {
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
  return Math.max(1, (end - now.getTime()) / 60_000)
}

export interface QuotaState {
  quotaMonth: string | null
  quotaUsed: number
  lastPollAt: string | null
}

/** Peticiones hechas este mes (si el contador es de otro mes, empieza de cero). */
export const usedThisMonth = (q: QuotaState, now: Date) => (q.quotaMonth === monthKey(now) ? q.quotaUsed : 0)

/**
 * Cada cuánto se puede sondear para gastar el presupuesto del mes sin pasarse: lo que queda repartido entre los
 * minutos que faltan, nunca más de una vez por minuto. Al principio del mes sale ~1 min; si se gasta de más, se espacia.
 */
export function pollPlan(q: QuotaState, now: Date, perPoll = 1): { due: boolean; intervalMin: number; used: number; remaining: number } {
  const used = usedThisMonth(q, now)
  const remaining = MONTH_BUDGET - used
  if (remaining < perPoll) return { due: false, intervalMin: Infinity, used, remaining: Math.max(0, remaining) }
  const intervalMin = Math.max(1, minutesLeftInMonth(now) / (remaining / perPoll))
  const last = q.lastPollAt ? Date.parse(q.lastPollAt) : NaN
  // 15 s de margen: el cron de cada minuto no llega exacto.
  const due = !Number.isFinite(last) || now.getTime() - last >= intervalMin * 60_000 - 15_000
  return { due, intervalMin, used, remaining }
}

/** Instante de la lectura: el minuto del sondeo (la nube no da la hora de la medida). */
export function minuteOf(now: Date): string {
  return new Date(Math.floor(now.getTime() / 60_000) * 60_000).toISOString()
}
