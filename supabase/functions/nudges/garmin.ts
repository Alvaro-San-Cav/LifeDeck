// Lógica pura del aviso de caducidad de la clave personal de Garmin (sin dependencias de Deno).

/** Días antes de caducar en los que se manda el primer aviso. */
export const GARMIN_WARN_DAYS = 7

export type GarminExpiryStage = 0 | 1 | 2

export interface GarminAccountRow {
  user_id: string
  key_expires_at: string | null
  expiry_notified_stage: number | null
  expiry_notified_for: string | null
}

/** Días que faltan (redondeo hacia arriba); <= 0 = caducada. */
export function daysLeft(expiresAt: string, now: Date): number {
  return Math.ceil((Date.parse(expiresAt) - now.getTime()) / 86_400_000)
}

/** 0 = nada, 1 = caduca en <= GARMIN_WARN_DAYS días, 2 = caducada. */
export function expiryStage(expiresAt: string, now: Date): GarminExpiryStage {
  const d = daysLeft(expiresAt, now)
  if (d <= 0) return 2
  if (d <= GARMIN_WARN_DAYS) return 1
  return 0
}

/** Mismo instante (las fechas pueden venir con formatos distintos de Postgres). */
const sameInstant = (a: string | null, b: string | null) => a != null && b != null && Date.parse(a) === Date.parse(b)

/** Etapa a avisar ahora, o null si no toca (ya avisada para esta clave o aún lejos). */
export function garminNoticeDue(row: GarminAccountRow, now: Date): GarminExpiryStage | null {
  if (!row.key_expires_at) return null
  const stage = expiryStage(row.key_expires_at, now)
  if (stage === 0) return null
  const already = sameInstant(row.expiry_notified_for, row.key_expires_at) ? (row.expiry_notified_stage ?? 0) : 0
  return stage > already ? stage : null
}

/** Hora local 10:00-21:59: no despertar a nadie por esto. */
export function isDaytime(tz: string, now: Date): boolean {
  let hour: number
  try {
    hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'Europe/Madrid', hour: '2-digit', hourCycle: 'h23' }).format(now))
  } catch {
    hour = now.getUTCHours()
  }
  return hour >= 10 && hour < 22
}

export function garminPayload(stage: GarminExpiryStage, expiresAt: string, now: Date) {
  const d = daysLeft(expiresAt, now)
  return stage === 2
    ? {
        title: 'Clave de Garmin caducada',
        body: 'Los entrenos ya no se sincronizan. Crea una clave nueva en Garmin Connect y pégala en LifeDeck.',
        url: '/training',
        tag: 'garmin-key',
      }
    : {
        title: 'Renueva la clave de Garmin',
        body: `Caduca en ${d} ${d === 1 ? 'día' : 'días'}. Crea una nueva en Garmin Connect → Personal API Key y pégala en Entreno.`,
        url: '/training',
        tag: 'garmin-key',
      }
}
