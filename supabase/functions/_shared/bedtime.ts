// Hora de acostarse de esta noche: tu hora objetivo, adelantada si arrastras deuda de sueño esta semana o si hoy
// has entrenado duro. Nunca la retrasa: el objetivo es tuyo y esto solo te avisa antes cuando hace falta.
// TS plano sin imports: lo usan la Edge Function de avisos (nudges) y la app (tarjeta de sueño).

export interface BedNight {
  bed_at: string | null
  wake_at: string | null
  /** Garmin (s): solo si faltan las horas, como en la app (sleep/compute.ts nightDurationMin). */
  total_s?: number | null
  awake_s?: number | null
}

export interface BedPlan {
  /** Minutos del día (0-1439) de la hora de acostarse de esta noche. */
  bedMin: number
  /** La hora objetivo sin ajustes. */
  targetMin: number
  /** Cuánto se adelanta (0 = tu hora de siempre). */
  earlierMin: number
  /** Deuda de las últimas 7 noches (min); null si hay menos de 3 noches medidas. */
  debtMin: number | null
  /** Por qué se adelanta, en frases cortas. */
  reasons: string[]
}

/** Deuda a partir de la que se adelanta (min). */
const DEBT_FROM = 60
/** Lo máximo que se adelanta por deuda y en total (min). */
const MAX_DEBT_SHIFT = 45
const MAX_SHIFT = 60
/** Tras un entreno duro, algo más de sueño para recuperar. */
const HARD_SHIFT = 15

const parseHHMM = (s: string) => {
  const [h, m] = s.split(':').map(Number)
  return ((h || 0) * 60 + (m || 0)) % 1440
}
const mod = (n: number, m: number) => ((n % m) + m) % m
const fmt = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60}` : ''}` : `${min} min`)

/** Máximo que una noche larga descuenta de la deuda (igual que sleep/compute.ts DEBT_CREDIT_MAX_MIN). */
const DEBT_CREDIT_MAX = 60

/** Minutos de una noche (de acostarte a levantarte; si faltan, Garmin), o null si falta algo o es absurda. */
export function nightMinutes(n: BedNight): number | null {
  if (n.bed_at && n.wake_at) {
    const d = (Date.parse(n.wake_at) - Date.parse(n.bed_at)) / 60_000
    if (d > 0 && d < 20 * 60) return Math.round(d)
  }
  return n.total_s && n.total_s > 0 ? Math.round((n.total_s + (n.awake_s ?? 0)) / 60) : null
}

/**
 * Plan de esta noche. `nights` = las últimas noches (hasta 7, sin la de esta noche); `hardToday` = hoy hubo un
 * entreno duro (20 min o más en zonas 4-5, o esfuerzo percibido 8 o más).
 */
export function planBedtime(nights: readonly BedNight[], targetBed: string, targetHours: number, hardToday: boolean): BedPlan {
  const targetMin = parseHHMM(targetBed)
  const need = Math.round(targetHours * 60)
  const measured = nights
    .slice(-7)
    .map(nightMinutes)
    .filter((m): m is number => m !== null)
  // Misma cuenta que la «Deuda 7 noches» de la página de sueño: dormir de más compensa como mucho 1 h por noche.
  const debtMin = measured.length >= 3 ? Math.max(0, measured.reduce((s, m) => s + Math.max(-DEBT_CREDIT_MAX, need - m), 0)) : null
  const reasons: string[] = []
  let earlier = 0
  if (debtMin !== null && debtMin >= DEBT_FROM) {
    // Un cuarto de la deuda, en tramos de 15 min: devolverla poco a poco, no de golpe en una noche.
    const repay = Math.min(MAX_DEBT_SHIFT, Math.max(15, Math.round(debtMin / 4 / 15) * 15))
    earlier += repay
    reasons.push(`te faltan ${fmt(debtMin)} de sueño en las últimas noches`)
  }
  if (hardToday) {
    earlier += HARD_SHIFT
    reasons.push('hoy has entrenado duro')
  }
  earlier = Math.min(MAX_SHIFT, earlier)
  return { bedMin: mod(targetMin - earlier, 1440), targetMin, earlierMin: earlier, debtMin, reasons }
}

export const minutesToHHMM = (min: number) => `${String(Math.floor(mod(min, 1440) / 60)).padStart(2, '0')}:${String(mod(min, 1440) % 60).padStart(2, '0')}`
