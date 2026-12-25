// Consumo (alcohol, cafeína, nicotina, suplementos): catálogo de unidades y cálculos puros.
// Dosis por toma: gramos de alcohol puro, mg de cafeína, mg de nicotina; un suplemento cuenta 1 por dosis.
import { addDays, localDateOf } from '../../lib/dates.ts'

export type Substance = 'alcohol' | 'caffeine' | 'nicotine' | 'supplement'

export type IntakeLog = {
  id: string
  substance: Substance
  kind: string
  amount: number
  /** ISO con zona. */
  taken_at: string
}

export interface Unit {
  kind: string
  label: string
  /** Detalle corto bajo la etiqueta («330 ml · 5 %»). */
  hint: string
  amount: number
}

/** Gramos de alcohol puro: ml × graduación × densidad del etanol. */
export const ethanolG = (ml: number, abv: number) => Math.round(ml * (abv / 100) * 0.789 * 10) / 10

export const SUBSTANCES: readonly Substance[] = ['caffeine', 'alcohol', 'nicotine', 'supplement']

export const SUBSTANCE_LABEL: Record<Substance, string> = { caffeine: 'Cafeína', alcohol: 'Alcohol', nicotine: 'Nicotina', supplement: 'Suplementos' }

export const UNITS: Record<Substance, readonly Unit[]> = {
  caffeine: [
    { kind: 'espresso', label: 'Espresso', hint: '65 mg', amount: 65 },
    { kind: 'coffee', label: 'Café', hint: 'taza · 95 mg', amount: 95 },
    { kind: 'double', label: 'Café doble', hint: '105 mg', amount: 105 },
    { kind: 'decaf', label: 'Descafeinado', hint: '5 mg', amount: 5 },
    { kind: 'tea', label: 'Té', hint: '40 mg', amount: 40 },
    { kind: 'mate', label: 'Mate', hint: '80 mg', amount: 80 },
    { kind: 'cola', label: 'Cola', hint: '330 ml · 35 mg', amount: 35 },
    { kind: 'energy', label: 'Energética', hint: '250 ml · 80 mg', amount: 80 },
    { kind: 'energy_l', label: 'Energética grande', hint: '500 ml · 160 mg', amount: 160 },
    { kind: 'preworkout', label: 'Pre-entreno', hint: '200 mg', amount: 200 },
  ],
  alcohol: [
    { kind: 'beer_s', label: 'Caña', hint: '200 ml · 5 %', amount: ethanolG(200, 5) },
    { kind: 'beer_m', label: 'Tercio', hint: '330 ml · 5 %', amount: ethanolG(330, 5) },
    { kind: 'beer_l', label: 'Pinta', hint: '500 ml · 5 %', amount: ethanolG(500, 5) },
    { kind: 'wine', label: 'Copa de vino', hint: '125 ml · 13 %', amount: ethanolG(125, 13) },
    { kind: 'vermouth', label: 'Vermut', hint: '100 ml · 15 %', amount: ethanolG(100, 15) },
    { kind: 'mixed', label: 'Copa', hint: '50 ml · 40 %', amount: ethanolG(50, 40) },
    { kind: 'shot', label: 'Chupito', hint: '30 ml · 40 %', amount: ethanolG(30, 40) },
    { kind: 'cocktail', label: 'Cóctel', hint: '≈ 20 g', amount: 20 },
  ],
  nicotine: [
    { kind: 'cigarette', label: 'Cigarrillo', hint: '≈ 1 mg', amount: 1 },
    { kind: 'rolled', label: 'De liar', hint: '≈ 1 mg', amount: 1 },
    { kind: 'vape', label: 'Vapeo', hint: 'sesión · ≈ 1 mg', amount: 1 },
    { kind: 'heated', label: 'Tabaco calentado', hint: '≈ 0,7 mg', amount: 0.7 },
    { kind: 'cigar', label: 'Puro', hint: '≈ 3 mg', amount: 3 },
    { kind: 'pouch', label: 'Bolsa / snus', hint: '≈ 3 mg', amount: 3 },
    { kind: 'gum', label: 'Chicle', hint: '2 mg', amount: 2 },
  ],
  // Una toma = la dosis del día (las cápsulas que tocan de una vez), no cada cápsula.
  supplement: [
    { kind: 'creatine', label: 'Creatina', hint: 'dosis del día · 3-5 g', amount: 1 },
    { kind: 'omega3', label: 'Omega-3', hint: 'cápsulas', amount: 1 },
    { kind: 'hair', label: 'Pastilla del pelo', hint: 'dosis del día', amount: 1 },
    { kind: 'vitamin_d', label: 'Vitamina D', hint: 'dosis del día', amount: 1 },
    { kind: 'magnesium', label: 'Magnesio', hint: 'dosis del día', amount: 1 },
    { kind: 'multivitamin', label: 'Multivitamínico', hint: 'dosis del día', amount: 1 },
  ],
}

export function unitOf(substance: Substance, kind: string): Unit | null {
  return UNITS[substance].find((u) => u.kind === kind) ?? null
}

const H = 3_600_000
const ms = (iso: string) => Date.parse(iso)
const of = (logs: readonly IntakeLog[], s: Substance) => logs.filter((l) => l.substance === s)

// ── Cafeína ──────────────────────────────────────────────────────────────────

/** Vida media de la cafeína en un adulto sano (h). Varía entre 3 y 7 según la persona. */
export const CAFFEINE_HALF_LIFE_H = 5
/** De quien la elimina rápido a quien la elimina despacio (h). */
export const CAFFEINE_HALF_LIFE_RANGE_H = [3, 7] as const

/** mg de cafeína aún activos en el instante `at` (decaimiento exponencial desde cada toma). */
export function caffeineActive(logs: readonly IntakeLog[], at: number, halfLifeH = CAFFEINE_HALF_LIFE_H): number {
  let mg = 0
  for (const l of of(logs, 'caffeine')) {
    const dt = at - ms(l.taken_at)
    if (dt < 0) continue
    mg += l.amount * 0.5 ** (dt / H / halfLifeH)
  }
  return mg
}

/** Curva de cafeína activa entre `from` y `to` (un punto cada `stepMin`). */
export function caffeineCurve(logs: readonly IntakeLog[], from: number, to: number, stepMin = 15): { t: number; mg: number }[] {
  const out: { t: number; mg: number }[] = []
  for (let t = from; t <= to; t += stepMin * 60_000) out.push({ t, mg: caffeineActive(logs, t) })
  return out
}

/**
 * Próxima hora de acostarse a partir de «HH:MM». Si se pasó hace menos de 4 h, sigue contando la
 * de esta noche (a las 00:30 con objetivo 23:30, la referencia es la de hace una hora).
 */
export function nextBedtime(now: number, hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  const base = new Date(now)
  for (const off of [-1, 0, 1]) {
    const c = new Date(base.getFullYear(), base.getMonth(), base.getDate() + off, h || 0, m || 0).getTime()
    if (c >= now - 4 * H) return c
  }
  return now
}

/** 06:00 (hora local) del día en que cae `t`. */
const sixAm = (t: number) => {
  const d = new Date(t)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 6).getTime()
}

/**
 * Tramo que pinta la curva de cafeína: desde las 06:00 del día de la noche que se mide (la de `bed`,
 * no el día natural) hasta una hora después de acostarte o de ahora. Pasada la medianoche las 06:00
 * de «hoy» aún no han llegado: se sigue viendo el día anterior, con el ahora y el dormir dentro.
 */
export function caffeineWindow(now: number, bed: number): { from: number; to: number } {
  // bed − 6 h: una hora de acostarse de madrugada (00:30, 01:00) pertenece al día anterior.
  return { from: Math.min(sixAm(bed - 6 * H), sixAm(now), now), to: Math.max(bed + H, now + H) }
}

export type Tone = 'ok' | 'warn' | 'bad'

/** Por debajo de ~50 mg al acostarte apenas afecta; por encima de 100 mg suele retrasar y aligerar el sueño. */
export function caffeineBedTone(mg: number): Tone {
  return mg < 50 ? 'ok' : mg < 100 ? 'warn' : 'bad'
}

/** Hasta qué hora cabe una toma de `dose` mg sin pasar de `limit` mg al acostarte. null = ya no cabe. */
export function caffeineCutoff(logs: readonly IntakeLog[], now: number, bed: number, dose = 95, limit = 50): number | null {
  const room = limit - caffeineActive(logs, bed)
  if (room <= 0) return null
  if (dose <= room) return bed
  // dose · 0.5^(h/vida) = room → h = vida · log2(dose/room)
  const t = bed - CAFFEINE_HALF_LIFE_H * Math.log2(dose / room) * H
  return t >= now ? t : null
}

// ── Alcohol ──────────────────────────────────────────────────────────────────

/** Una UBE (unidad de bebida estándar) en España: 10 g de alcohol puro. */
export const UBE_G = 10
/** Eliminación media: 0,15 g/l de sangre por hora. */
export const BAC_ELIM_PER_H = 0.15
/** Eliminación en la gente, de lenta a rápida (g/l por hora). */
export const BAC_ELIM_RANGE = [0.1, 0.2] as const

export interface Body {
  weightKg: number
  sex: 'male' | 'female' | null
}

/**
 * Alcohol en sangre estimado (g/l) en `at` con la fórmula de Widmark: cada toma suma
 * gramos / (peso × r) y el cuerpo elimina a ritmo constante mientras quede alcohol.
 * Supone absorción inmediata, así que el pico real llega algo más tarde y más bajo.
 */
export function bacAt(logs: readonly IntakeLog[], at: number, body: Body, elim = BAC_ELIM_PER_H): number {
  const r = body.sex === 'female' ? 0.55 : 0.68
  if (!(body.weightKg > 0)) return 0
  let bac = 0
  let last = 0
  const drinks = of(logs, 'alcohol')
    .map((l) => ({ t: ms(l.taken_at), g: l.amount }))
    .filter((d) => d.t <= at)
    .sort((a, b) => a.t - b.t)
  for (const d of drinks) {
    if (last) bac = Math.max(0, bac - (elim * (d.t - last)) / H)
    bac += d.g / (body.weightKg * r)
    last = d.t
  }
  return last ? Math.max(0, bac - (elim * (at - last)) / H) : 0
}

/** Instante en que el alcohol estimado llega a cero; null si ya es cero. */
export function soberAt(logs: readonly IntakeLog[], now: number, body: Body, elim = BAC_ELIM_PER_H): number | null {
  const bac = bacAt(logs, now, body, elim)
  return bac > 0 ? now + (bac / elim) * H : null
}

// ── Resúmenes ────────────────────────────────────────────────────────────────

export interface DayTotal {
  date: string
  /** Suma de dosis (g, mg o mg). */
  amount: number
  /** Número de tomas. */
  count: number
}

/** Totales por día local de los últimos `days` días (incluido hoy), antiguos primero. */
export function byDay(logs: readonly IntakeLog[], s: Substance, today: string, days: number): DayTotal[] {
  const map = new Map<string, DayTotal>()
  for (let i = days - 1; i >= 0; i--) {
    const date = addDays(today, -i)
    map.set(date, { date, amount: 0, count: 0 })
  }
  for (const l of of(logs, s)) {
    const d = map.get(localDateOf(l.taken_at) ?? '')
    if (!d) continue
    d.amount += l.amount
    d.count += 1
  }
  return [...map.values()]
}

/** Días completos sin consumir (0 si hubo hoy); null si no hay ninguna toma registrada. */
export function daysWithout(logs: readonly IntakeLog[], s: Substance, today: string): number | null {
  const last = of(logs, s).reduce<string | null>((max, l) => {
    const d = localDateOf(l.taken_at)
    return d && (!max || d > max) ? d : max
  }, null)
  if (!last) return null
  return Math.max(0, Math.round((Date.parse(`${today}T12:00`) - Date.parse(`${last}T12:00`)) / 86_400_000))
}

/** Última toma de la sustancia (la más reciente no posterior a `now`). */
export function lastTaken(logs: readonly IntakeLog[], s: Substance, now: number): number | null {
  let max: number | null = null
  for (const l of of(logs, s)) {
    const t = ms(l.taken_at)
    if (t <= now && (max === null || t > max)) max = t
  }
  return max
}

// ── Suplementos ──────────────────────────────────────────────────────────────

export interface SupplementStatus {
  kind: string
  label: string
  /** Tomado hoy (día local). */
  today: boolean
  /** Días seguidos tomándolo hasta hoy; si hoy aún no, cuenta hasta ayer (la racha sigue viva). */
  streak: number
  /** Días con alguna toma en los últimos `days` (incluido hoy). */
  daysTaken: number
  days: number
}

/**
 * Los suplementos «tuyos» (los apuntados en los últimos `days` días, más los de `also`, p. ej. los que tienen
 * objetivo), en el orden del catálogo, con si ya tocó hoy, la racha y cuántos días de la ventana se tomaron.
 */
export function supplementStatus(
  logs: readonly IntakeLog[],
  today: string,
  days = 30,
  also: readonly string[] = [],
  /** Zona de los días (por defecto la del dispositivo; el widget pasa la del perfil). */
  tz?: string,
): SupplementStatus[] {
  const from = addDays(today, -(days - 1))
  const dates = new Map<string, Set<string>>()
  for (const l of of(logs, 'supplement')) {
    const d = tz ? localDateOf(l.taken_at, tz) : localDateOf(l.taken_at)
    if (!d || d > today) continue
    let set = dates.get(l.kind)
    if (!set) dates.set(l.kind, (set = new Set()))
    set.add(d)
  }
  const order = UNITS.supplement.map((u) => u.kind)
  const rank = (k: string) => (order.indexOf(k) < 0 ? order.length : order.indexOf(k))
  for (const k of also) if (!dates.has(k)) dates.set(k, new Set())
  return [...dates.entries()]
    .filter(([kind, set]) => also.includes(kind) || [...set].some((d) => d >= from))
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([kind, set]) => {
      let streak = 0
      let d = set.has(today) ? today : addDays(today, -1)
      while (set.has(d)) {
        streak++
        d = addDays(d, -1)
      }
      return {
        kind,
        label: unitOf('supplement', kind)?.label ?? kind,
        today: set.has(today),
        streak,
        daysTaken: [...set].filter((x) => x >= from).length,
        days,
      }
    })
}

// ── Formato ──────────────────────────────────────────────────────────────────

// `useGrouping: 'always'`: en es-ES los números de 4 cifras no llevan punto de millar por defecto («1200», no «1.200»).
const nf = (digits: number) => new Intl.NumberFormat('es-ES', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: 'always' })

export const fmtMg = (mg: number) => `${nf(0).format(Math.round(mg))} mg`
export const fmtUbe = (g: number) => `${nf(1).format(Math.round((g / UBE_G) * 10) / 10)} UBE`
export const fmtBac = (bac: number) => `${nf(2).format(bac)} g/l`
export const fmtClock = (t: number) => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })

/** «hace 25 min», «hace 3 h», «hace 2 días». */
export function fmtAgo(t: number, now: number): string {
  const min = Math.max(0, Math.round((now - t) / 60_000))
  if (min < 1) return 'ahora'
  if (min < 60) return `hace ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `hace ${h} h`
  const d = Math.round(h / 24)
  return `hace ${d} ${d === 1 ? 'día' : 'días'}`
}

/** Cantidad del día en la unidad natural de cada sustancia. */
export function fmtDay(s: Substance, d: { amount: number; count: number }): string {
  if (s === 'caffeine') return fmtMg(d.amount)
  if (s === 'alcohol') return fmtUbe(d.amount)
  // Nicotina y suplementos cuentan tomas.
  // La media diaria llega con un decimal: coma, como el resto («1,2»); los enteros siguen saliendo «3».
  return d.count.toLocaleString('es-ES', { maximumFractionDigits: 1, useGrouping: 'always' })
}

/** Instante de hoy (día local `today`) a la hora «HH:MM»; si queda en el futuro, se entiende ayer. */
export function atTime(today: string, hhmm: string, now: number): number {
  const t = Date.parse(`${today}T${hhmm}`)
  return t > now + 60_000 ? Date.parse(`${addDays(today, -1)}T${hhmm}`) : t
}

const p2 = (n: number) => String(n).padStart(2, '0')

/** Instante → valor de un <input type="datetime-local"> en hora local («2026-11-18T08:30»). */
export function toLocalInput(t: number): string {
  const d = new Date(t)
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`
}

/** Valor de datetime-local → instante. null si está vacío, no es una fecha o queda en el futuro. */
export function fromLocalInput(value: string, now: number): number | null {
  const t = Date.parse(value)
  return Number.isNaN(t) || t > now + 60_000 ? null : t
}

// ── Lo de siempre ────────────────────────────────────────────────────────────

export interface QuickPick extends Unit {
  substance: Substance
  /** Suplemento ya tomado hoy (el resto se puede repetir sin aviso). */
  doneToday: boolean
}

/**
 * Atajos de un toque: lo que más apuntas (últimos 30 días, de cualquier sustancia), con los
 * suplementos que aún faltan hoy delante porque tocan a diario. Los ya tomados hoy van al final.
 */
export function quickPicks(logs: readonly IntakeLog[], today: string, n = 6): QuickPick[] {
  const from = addDays(today, -29)
  const stats = new Map<string, { substance: Substance; kind: string; count: number; last: string; today: boolean }>()
  for (const l of logs) {
    const d = localDateOf(l.taken_at)
    if (!d || d < from || d > today) continue
    const key = `${l.substance}:${l.kind}`
    const s = stats.get(key) ?? { substance: l.substance, kind: l.kind, count: 0, last: '', today: false }
    s.count++
    if (l.taken_at > s.last) s.last = l.taken_at
    if (d === today) s.today = true
    stats.set(key, s)
  }
  const rank = (s: { substance: Substance; today: boolean }) => (s.substance !== 'supplement' ? 1 : s.today ? 2 : 0)
  return [...stats.values()]
    .flatMap((s) => {
      const u = unitOf(s.substance, s.kind)
      return u ? [{ ...s, u }] : []
    })
    .sort((a, b) => rank(a) - rank(b) || b.count - a.count || b.last.localeCompare(a.last))
    .slice(0, n)
    .map((s) => ({ ...s.u, substance: s.substance, doneToday: s.substance === 'supplement' && s.today }))
}

/** Tomas de suplemento por día local y tipo (para los hábitos que se marcan solos). */
export function supplementDays(logs: readonly IntakeLog[]): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>()
  for (const l of of(logs, 'supplement')) {
    const d = localDateOf(l.taken_at)
    if (!d) continue
    let m = out.get(d)
    if (!m) out.set(d, (m = new Map()))
    m.set(l.kind, (m.get(l.kind) ?? 0) + 1)
  }
  return out
}
