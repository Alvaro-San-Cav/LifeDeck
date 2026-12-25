// Lógica pura de Finanzas: parser del apunte rápido, importes es-ES, resumen mensual de PersAcc.
import { daysBetween, todayLocal } from '../../lib/dates.ts'
import type { FinanceEntry, FinanceKind, FinanceRelevance, ISODate } from '../../types/db'

export const MAX_AMOUNT = 9_999_999.99
export const MAX_CONCEPT = 300

/** Tipo del selector del formulario (los traspasos se eligen aparte: entrada / salida). */
export type FormKind = 'GASTO' | 'INGRESO' | 'INVERSION_AHORRO' | 'TRASPASO'
export type TransferDir = 'TRASPASO_SALIDA' | 'TRASPASO_ENTRADA'

export const KIND_OPTIONS: readonly { value: FormKind; label: string }[] = [
  { value: 'GASTO', label: 'Gasto' },
  { value: 'INGRESO', label: 'Ingreso' },
  { value: 'INVERSION_AHORRO', label: 'Inversión' },
  { value: 'TRASPASO', label: 'Traspaso' },
]

export const KIND_LABEL: Record<FinanceKind, string> = {
  GASTO: 'Gasto',
  INGRESO: 'Ingreso',
  INVERSION_AHORRO: 'Inversión',
  TRASPASO_ENTRADA: 'Traspaso entrada',
  TRASPASO_SALIDA: 'Traspaso salida',
}

export const RELEVANCE_OPTIONS: readonly { value: FinanceRelevance; label: string }[] = [
  { value: 'NE', label: 'Necesario' },
  { value: 'LI', label: 'Me gusta' },
  { value: 'SUP', label: 'Superfluo' },
  { value: 'TON', label: 'Tontería' },
]

export const RELEVANCE_LABEL: Record<FinanceRelevance, string> = {
  NE: 'Necesario',
  LI: 'Me gusta',
  SUP: 'Superfluo',
  TON: 'Tontería',
}

/** Color (token CSS) de cada relevancia en barras y chips. */
export const RELEVANCE_COLOR: Record<FinanceRelevance, string> = {
  NE: 'var(--color-success)',
  LI: 'var(--color-accent)',
  SUP: 'var(--color-warning)',
  TON: 'var(--color-danger)',
}

export function toFormKind(kind: FinanceKind): { kind: FormKind; dir: TransferDir } {
  if (kind === 'TRASPASO_ENTRADA' || kind === 'TRASPASO_SALIDA') return { kind: 'TRASPASO', dir: kind }
  return { kind, dir: 'TRASPASO_SALIDA' }
}

export function fromFormKind(kind: FormKind, dir: TransferDir): FinanceKind {
  return kind === 'TRASPASO' ? dir : kind
}

/** ¿Suma (ingreso / traspaso de entrada) o resta? Para pintar el signo. */
export function isInflow(kind: FinanceKind): boolean {
  return kind === 'INGRESO' || kind === 'TRASPASO_ENTRADA'
}

/**
 * Importe escrito a la española ("12,50", "1.200,5", "1200", "12€") o con punto decimal ("12.50").
 * Devuelve el número redondeado a céntimos, o null si no es un importe válido (> 0 y < 10 M).
 */
export function parseAmount(raw: string): number | null {
  let s = raw.trim().replace(/€/g, '').replace(/\s+/g, '')
  if (!s || !/^\d[\d.,]*$/.test(s) || /[.,]{2}/.test(s) || /[.,]$/.test(s)) return null
  const lastComma = s.lastIndexOf(',')
  const lastDot = s.lastIndexOf('.')
  if (lastComma >= 0 && lastDot >= 0) {
    // El último separador es el decimal; el otro, de miles.
    const dec = lastComma > lastDot ? ',' : '.'
    const thou = dec === ',' ? '.' : ','
    if (s.split(dec).length > 2) return null
    s = s.split(thou).join('').replace(dec, '.')
  } else if (lastComma >= 0) {
    if (s.split(',').length > 2) {
      if (!/^\d{1,3}(,\d{3})+$/.test(s)) return null
      s = s.split(',').join('')
    } else s = s.replace(',', '.')
  } else if (lastDot >= 0) {
    // "1.200" o "1.200.000" = miles (formato español); "12.5" = decimal.
    if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.split('.').join('')
    else if (s.split('.').length > 2) return null
  }
  const n = Number(s)
  if (!Number.isFinite(n)) return null
  const r = Math.round(n * 100) / 100
  return r > 0 && r <= MAX_AMOUNT ? r : null
}

export interface QuickEntry {
  kind: FinanceKind
  amount: number
  concept: string
}

/**
 * Apunte rápido en una línea: importe + concepto, en cualquier orden.
 *   "12,50 café"      → gasto 12,50 € «café»
 *   "+1200 nómina"    → ingreso (el + delante del importe)
 *   "cena 30€"        → gasto 30 € «cena»
 * Devuelve null si falta el importe o el concepto.
 */
export function parseQuick(text: string): QuickEntry | null {
  const parts = text.trim().split(/\s+/).filter(Boolean)
  if (parts.length < 2) return null
  const tryAt = (i: number): QuickEntry | null => {
    let tok = parts[i]
    let kind: FinanceKind = 'GASTO'
    if (tok.startsWith('+')) {
      kind = 'INGRESO'
      tok = tok.slice(1)
    } else if (tok.startsWith('-')) tok = tok.slice(1)
    const amount = parseAmount(tok)
    if (amount === null) return null
    const concept = parts.filter((_, j) => j !== i).join(' ').slice(0, MAX_CONCEPT)
    return concept ? { kind, amount, concept } : null
  }
  const first = tryAt(0)
  const last = tryAt(parts.length - 1)
  if (first && last) {
    // "3 cervezas 9" / "2 cafés 3,40": un número pequeño delante suele ser una cantidad, no el importe.
    const money = (t: string) => /[.,€]/.test(t) || t.startsWith('+')
    const head = parts[0]
    const tail = parts[parts.length - 1]
    if (!money(head) && (money(tail) || first.amount < 10)) return last
    return first
  }
  return first ?? last
}

const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const eur0 = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })

/**
 * es-ES no agrupa los importes de 4 cifras («1200 €», minimumGroupingDigits = 2): aquí se agrupan
 * también («1.200 €») para que Cuentas y Patrimonio escriban igual las mismas cantidades.
 */
export function groupEs(formatted: string): string {
  return formatted.replace(/(^|[^\d.])(\d)(\d{3})(?=\D|$)/, '$1$2.$3')
}

export function formatEur(n: number, decimals = true): string {
  return groupEs((decimals ? eur : eur0).format(n))
}

/** Importe con signo tipográfico «−» (U+2212) en los negativos: "−1.234,00 €". */
export function formatSignedEur(n: number, decimals = true): string {
  return `${n < 0 ? '−' : ''}${formatEur(Math.abs(n), decimals)}`
}

/** Tasa de ahorro 0..1 → «25 %»; negativa con «−» tipográfico; «—» sin ingresos. */
export function rateLabel(tasa: number | null): string {
  if (tasa === null) return '—'
  const pct = Math.round(tasa * 100)
  return `${pct < 0 ? '−' : ''}${Math.abs(pct)} %`
}

/** Importe para un input de texto en formato español ("12,5" → "12,50"). */
export function amountToInput(n: number): string {
  return n.toFixed(2).replace('.', ',')
}

export function monthOf(date: ISODate): string {
  return date.slice(0, 7)
}

const MONTHS = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
]

/** 'YYYY-MM' → "noviembre 2026". */
export function monthLabel(month: string): string {
  const m = Number(month.slice(5, 7))
  return `${MONTHS[m - 1] ?? month} ${month.slice(0, 4)}`
}

/**
 * "hace un momento", "hace 5 min", "hace 3 h", "ayer", "hace 4 días".
 * A partir de 24 h cuenta días naturales en la zona `tz` (por defecto la del dispositivo):
 * algo de anteayer por la tarde es «hace 2 días», no «ayer», aunque no hayan pasado 48 h.
 */
export function relativeTime(iso: string, now: Date = new Date(), tz?: string): string {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return '—'
  const min = Math.floor((now.getTime() - t) / 60000)
  if (min < 1) return 'hace un momento'
  if (min < 60) return `hace ${min} min`
  const h = Math.floor(min / 60)
  if (h < 24) return `hace ${h} h`
  // Mínimo un día: el domingo del cambio de hora de otoño dura 25 h, y con 24 h ya transcurridas
  // las dos marcas pueden caer en el mismo día natural (00:30 y 23:45), que daría «hace 0 días».
  const d = Math.max(1, daysBetween(todayLocal(tz, new Date(t)), todayLocal(tz, now)))
  if (d === 1) return 'ayer'
  if (d < 30) return `hace ${d} días`
  const mo = Math.floor(d / 30)
  return mo === 1 ? 'hace 1 mes' : `hace ${mo} meses`
}

// ---------- Resumen mensual (finance_snapshots.data, lo sube PersAcc) ----------

export interface MonthSummary {
  ingresos: number
  gastos: number
  inversion: number
  ahorro: number
  /** 0..1, o null si no hay ingresos */
  tasa: number | null
  categorias: { nombre: string; importe: number }[]
  relevancia: Record<FinanceRelevance, number>
  estado: 'ABIERTO' | 'CERRADO' | null
  /** Mes fiscal activo en PersAcc ('YYYY-MM') cuando se generó el resumen; null en PersAcc antiguos. */
  mesActivo: string | null
  /** Efectivo estimado en cuenta (saldo inicial + flujo del mes − inversión); null si PersAcc no lo manda. */
  saldoCuenta: number | null
  /** Día real del cobro de la nómina que abrió este mes (cierre del anterior). */
  inicioNomina: ISODate | null
  /** Próximo cobro estimado por PersAcc. */
  proximaNomina: ISODate | null
  generadoEn: string | null
  /** Movimientos ya confirmados en PersAcc este mes, del más reciente al más antiguo. */
  movimientos: ConfirmedMove[]
}

export interface ConfirmedMove {
  fecha: string
  tipo: FinanceKind
  concepto: string
  importe: number
  categoria: string
}

const KINDS: readonly string[] = ['GASTO', 'INGRESO', 'INVERSION_AHORRO', 'TRASPASO_ENTRADA', 'TRASPASO_SALIDA']

function readMoves(v: unknown): ConfirmedMove[] {
  if (!Array.isArray(v)) return []
  const out: ConfirmedMove[] = []
  for (const m of v) {
    const o = (m ?? {}) as Record<string, unknown>
    const fecha = typeof o.f === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.f) ? o.f : null
    const tipo = typeof o.t === 'string' && KINDS.includes(o.t) ? (o.t as FinanceKind) : null
    const importe = num(o.i)
    if (!fecha || !tipo || importe <= 0) continue
    out.push({ fecha, tipo, importe, concepto: typeof o.c === 'string' ? o.c : '', categoria: typeof o.cat === 'string' ? o.cat : '' })
  }
  return out.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0))
}

function num(v: unknown): number {
  const n = typeof v === 'string' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : 0
}

/** Lee el JSON libre del snapshot de forma defensiva (campos ausentes o raros → 0 / vacío). */
export function readSummary(data: Record<string, unknown> | null | undefined): MonthSummary {
  const d = data ?? {}
  const ingresos = num(d.ingresos)
  const gastos = num(d.gastos)
  const inversion = num(d.inversion)
  const ahorro = 'ahorro' in d ? num(d.ahorro) : ingresos - gastos
  const rawTasa = d.tasa_ahorro
  // Sin ingresos no hay tasa, aunque PersAcc envíe un 0 para no dividir entre cero: es un hueco, no un 0 %.
  const tasa = ingresos > 0 ? (typeof rawTasa === 'number' && Number.isFinite(rawTasa) ? rawTasa : ahorro / ingresos) : null
  const cats = Array.isArray(d.por_categoria) ? d.por_categoria : []
  const categorias = cats
    .map((c) => {
      const o = (c ?? {}) as Record<string, unknown>
      return { nombre: typeof o.nombre === 'string' ? o.nombre : '', importe: num(o.importe) }
    })
    .filter((c) => c.nombre && c.importe > 0)
    .sort((a, b) => b.importe - a.importe)
  const rel = (d.por_relevancia ?? {}) as Record<string, unknown>
  const relevancia = { NE: num(rel.NE), LI: num(rel.LI), SUP: num(rel.SUP), TON: num(rel.TON) }
  const estado = d.estado === 'ABIERTO' || d.estado === 'CERRADO' ? d.estado : null
  const generadoEn = typeof d.generado_en === 'string' ? d.generado_en : null
  const mesActivo = typeof d.mes_activo === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(d.mes_activo) ? d.mes_activo : null
  const isoDate = (v: unknown): ISODate | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)
  const saldo = d.saldo_cuenta
  return {
    ingresos,
    gastos,
    inversion,
    ahorro,
    tasa,
    categorias,
    relevancia,
    estado,
    mesActivo,
    saldoCuenta: typeof saldo === 'number' && Number.isFinite(saldo) ? saldo : null,
    inicioNomina: isoDate(d.inicio_nomina),
    proximaNomina: isoDate(d.proxima_nomina),
    generadoEn,
    movimientos: readMoves(d.movimientos),
  }
}

/** Fracciones (0..1) de cada relevancia sobre el total; todo 0 si no hay datos. */
export function relevanceShares(r: Record<FinanceRelevance, number>): Record<FinanceRelevance, number> {
  const total = r.NE + r.LI + r.SUP + r.TON
  if (total <= 0) return { NE: 0, LI: 0, SUP: 0, TON: 0 }
  return { NE: r.NE / total, LI: r.LI / total, SUP: r.SUP / total, TON: r.TON / total }
}

/**
 * Elige el resumen a mostrar: el más reciente del mes natural en adelante. PersAcc cierra el mes al
 * cobrar la nómina (antes de fin de mes) y pasa al siguiente, así que a final de noviembre el mes que
 * importa ya es diciembre aunque exista el de noviembre (cerrado). Uno anterior al mes natural no se
 * muestra (estaría caducado).
 */
export function pickSnapshot<T extends { month: string }>(snapshots: T[], current: string): T | null {
  let best: T | null = null
  for (const s of snapshots) if (s.month >= current && (!best || s.month > best.month)) best = s
  return best
}

/** 'YYYY-MM' siguiente: '2026-12' → '2027-01'. */
export function nextMonth(month: string): string {
  const y = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

/**
 * Mes fiscal activo de PersAcc: el que dice el último resumen (`mes_activo`) o, en PersAcc antiguos,
 * el siguiente a un mes CERRADO. Nunca va por detrás del mes natural (si aún no has cerrado el mes
 * anterior, lo de hoy sigue siendo de este mes).
 */
export function fiscalMonth(snapshots: readonly { month: string; data: Record<string, unknown> }[], calendar: string): string {
  const snap = pickSnapshot([...snapshots], calendar)
  if (!snap) return calendar
  const s = readSummary(snap.data)
  const m = s.mesActivo ?? (s.estado === 'CERRADO' ? nextMonth(snap.month) : snap.month)
  return m > calendar ? m : calendar
}

/**
 * Fecha por defecto de un apunte nuevo: hoy, salvo que PersAcc ya vaya por el mes siguiente (cerrado
 * al cobrar la nómina): entonces el día 1 de ese mes, como hace el alta manual de PersAcc.
 */
export function defaultEntryDate(fiscal: string, today: ISODate): ISODate {
  return fiscal > monthOf(today) ? `${fiscal}-01` : today
}

/** ¿Este apunte irá al día 1 del mes fiscal al importarse (su fecha es de un mes ya cerrado)? */
export function movesToFiscal(date: ISODate, fiscal: string): boolean {
  return monthOf(date) < fiscal
}

/**
 * Totales de los apuntes pendientes que caerán en `month` (lo que PersAcc aún no ha importado).
 * Si `month` es el mes fiscal activo, también los de meses anteriores ya cerrados: PersAcc los
 * apunta el día 1 del mes activo.
 */
export function pendingTotals(
  entries: Pick<FinanceEntry, 'date' | 'kind' | 'amount' | 'status'>[],
  month: string,
  fiscal: string | null = null,
) {
  let gastos = 0
  let ingresos = 0
  let count = 0
  for (const e of entries) {
    if (e.status !== 'pending') continue
    const m = monthOf(e.date)
    if (m !== month && !(month === fiscal && m < fiscal)) continue
    count++
    if (e.kind === 'GASTO') gastos += Number(e.amount)
    else if (e.kind === 'INGRESO') ingresos += Number(e.amount)
  }
  return { count, gastos: Math.round(gastos * 100) / 100, ingresos: Math.round(ingresos * 100) / 100 }
}

// ---------- Histórico ----------

/** Fila ligera del histórico (solo los totales del JSON del resumen). */
export interface HistoryRow {
  month: string
  ingresos: unknown
  gastos: unknown
  inversion: unknown
  ahorro: unknown
  estado: unknown
}

export interface HistoryPoint {
  month: string
  ingresos: number
  gastos: number
  inversion: number
  ahorro: number
  /** 0..1, o null sin ingresos */
  tasa: number | null
  cerrado: boolean
}

/** Histórico de meses, del más antiguo al más reciente, hasta `max` meses (sin meses futuros raros). */
export function historyPoints(rows: readonly HistoryRow[], max = 12): HistoryPoint[] {
  return [...rows]
    .filter((r) => /^\d{4}-(0[1-9]|1[0-2])$/.test(r.month))
    .sort((a, b) => (a.month < b.month ? -1 : 1))
    .slice(-max)
    .map((r) => {
      const ingresos = num(r.ingresos)
      const gastos = num(r.gastos)
      const ahorro = r.ahorro == null ? ingresos - gastos : num(r.ahorro)
      return {
        month: r.month,
        ingresos,
        gastos,
        inversion: num(r.inversion),
        ahorro,
        tasa: ingresos > 0 ? ahorro / ingresos : null,
        cerrado: r.estado === 'CERRADO',
      }
    })
}

/** Media de gasto de los meses cerrados (null si no hay ninguno). */
export function avgClosedSpend(points: readonly HistoryPoint[]): number | null {
  const closed = points.filter((p) => p.cerrado)
  if (!closed.length) return null
  return Math.round((closed.reduce((a, p) => a + p.gastos, 0) / closed.length) * 100) / 100
}

/** 'YYYY-MM' → "nov" (o "nov 25" si es de otro año que `ref`). */
export function monthShort(month: string, ref?: string): string {
  const name = (MONTHS[Number(month.slice(5, 7)) - 1] ?? '').slice(0, 3)
  return ref && ref.slice(0, 4) !== month.slice(0, 4) ? `${name} ${month.slice(2, 4)}` : name
}

// ---------- Ritmo hasta la nómina ----------

export interface Pace {
  /** Día en que empezó el mes fiscal (cobro de la nómina). */
  start: ISODate
  /** Próximo cobro (estimado). */
  end: ISODate
  /** ¿Sale de PersAcc (true) o es una suposición (inicio del mes, +1 mes)? */
  estimated: boolean
  daysElapsed: number
  daysTotal: number
  daysLeft: number
  /** Ya debería haber llegado la nómina y el mes sigue abierto. */
  overdue: boolean
  /** Gasto del mes contando los apuntes pendientes de importar. */
  spent: number
  perDay: number
  /** Gasto previsto a final de mes (ver `forecastSpend`); null los primeros días o sin meses con los que comparar. */
  projected: number | null
  /** Entre qué cifras acabaría el mes según lo que falla la misma cuenta en tus meses cerrados. */
  range: { lo: number; hi: number } | null
  /** Efectivo estimado (descontando lo pendiente), o null si PersAcc no manda saldo. */
  available: number | null
  /** Lo que se puede gastar al día hasta la nómina sin quedarse en negativo. */
  availablePerDay: number | null
}

function plusOneMonth(date: ISODate): ISODate {
  const y = Number(date.slice(0, 4))
  const m = Number(date.slice(5, 7))
  const d = Number(date.slice(8, 10))
  const ny = m === 12 ? y + 1 : y
  const nm = m === 12 ? 1 : m + 1
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate()
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

/** Un mes cerrado resumido: cuántos días duró y qué se gastó cada día (1 = día del cobro). */
export interface PastMonth {
  days: number
  spend: { day: number; amount: number }[]
}

/** Meses cerrados anteriores que se usan para la previsión y mínimo para dar una. */
export const FORECAST_MONTHS = 8
export const FORECAST_MIN = 3
/** Antes de esta fracción del mes (una semana) no se da cifra: falla más de un 50 %. */
const FORECAST_FROM = 0.25

/** Meses cerrados de antiguo a reciente, con sus movimientos y el cobro que los cierra (el del mes siguiente). */
export function pastMonths(rows: readonly { month: string; data: Record<string, unknown> }[]): PastMonth[] {
  const sorted = [...rows].sort((a, b) => (a.month < b.month ? -1 : 1)).map((r) => readSummary(r.data))
  const out: PastMonth[] = []
  sorted.forEach((s, i) => {
    if (s.estado !== 'CERRADO' || !s.inicioNomina) return
    const start = s.inicioNomina
    const end = [sorted[i + 1]?.inicioNomina, s.proximaNomina, plusOneMonth(start)].find((d): d is ISODate => !!d && d > start)!
    const days = daysBetween(start, end)
    const spend = s.movimientos
      .filter((m) => m.tipo === 'GASTO')
      .map((m) => ({ day: Math.min(days, Math.max(1, daysBetween(start, m.fecha) + 1)), amount: m.importe }))
    if (spend.length) out.push({ days, spend })
  })
  return out.slice(-FORECAST_MONTHS)
}

const spentBy = (m: PastMonth, day: number) => m.spend.reduce((a, x) => (x.day <= day ? a + x.amount : a), 0)
const middle = (xs: readonly number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}

/**
 * Gasto a final de mes. El ritmo a secas falla mucho (un alquiler o un viaje el día 4 lo dispara), así que se mezcla
 * con lo que sueles gastar desde este punto del mes hasta el final: al principio manda tu costumbre y al final, el ritmo.
 * El margen es lo que habría fallado la misma cuenta en cada uno de tus meses cerrados.
 */
export function forecastSpend(spent: number, day: number, days: number, past: readonly PastMonth[]): { value: number; lo: number; hi: number } | null {
  const at = Math.min(1, day / days)
  if (past.length < FORECAST_MIN || at < FORECAST_FROM) return null
  const rest = (m: PastMonth) => spentBy(m, m.days) - spentBy(m, Math.round(at * m.days))
  const guess = (now: number, others: readonly PastMonth[]) => (1 - at) * (now + middle(others.map(rest))) + at * (now / at)
  const value = guess(spent, past)
  const misses = past.map((m, i) => {
    const g = guess(spentBy(m, Math.round(at * m.days)), past.filter((_, j) => j !== i))
    return g > 0 ? spentBy(m, m.days) / g : 1
  })
  return { value, lo: Math.max(spent, value * Math.min(1, ...misses)), hi: value * Math.max(1, ...misses) }
}

/**
 * Ritmo del mes fiscal: cuánto llevas gastado desde que cobraste, a qué ritmo, cómo acabarías y
 * cuánto puedes gastar al día hasta la próxima nómina. `pendingSpend` = gastos aún en la bandeja;
 * `past` = tus meses cerrados, para la previsión.
 */
export function monthPace(s: MonthSummary, fiscal: string, today: ISODate, pendingSpend = 0, past: readonly PastMonth[] = []): Pace {
  const monthStart = `${fiscal}-01`
  const start = s.inicioNomina && s.inicioNomina <= today ? s.inicioNomina : monthStart <= today ? monthStart : today
  const end = s.proximaNomina && s.proximaNomina > start ? s.proximaNomina : plusOneMonth(start)
  const estimated = !(s.inicioNomina && s.proximaNomina)
  const daysElapsed = Math.max(1, daysBetween(start, today) + 1)
  const daysTotal = Math.max(1, daysBetween(start, end))
  const daysLeft = Math.max(0, daysBetween(today, end))
  const spent = Math.round((s.gastos + pendingSpend) * 100) / 100
  const perDay = spent / daysElapsed
  const forecast = daysLeft > 0 ? forecastSpend(spent, daysElapsed, daysTotal, past) : { value: spent, lo: spent, hi: spent }
  const available = s.saldoCuenta === null ? null : Math.round((s.saldoCuenta - pendingSpend) * 100) / 100
  return {
    start,
    end,
    estimated,
    daysElapsed: Math.min(daysElapsed, daysTotal),
    daysTotal,
    daysLeft,
    overdue: today >= end,
    spent,
    perDay: Math.round(perDay * 100) / 100,
    projected: forecast && Math.round(forecast.value * 100) / 100,
    range: forecast && { lo: Math.round(forecast.lo), hi: Math.round(forecast.hi) },
    available,
    availablePerDay: available === null ? null : Math.round((available / Math.max(1, daysLeft)) * 100) / 100,
  }
}

/** "25 nov" a partir de 'YYYY-MM-DD'. */
export function dayShort(date: ISODate): string {
  return `${Number(date.slice(8, 10))} ${(MONTHS[Number(date.slice(5, 7)) - 1] ?? '').slice(0, 3)}`
}

// ---------- Formulario ----------

export interface EntryForm {
  kind: FormKind
  dir: TransferDir
  amount: string
  concept: string
  date: ISODate
  category: string
  relevance: FinanceRelevance | null
}

export interface EntryInput {
  date: ISODate
  kind: FinanceKind
  amount: number
  concept: string
  category: string | null
  relevance: FinanceRelevance | null
}

/** Valida el formulario. Devuelve el apunte listo para guardar o un mensaje de error. */
export function formToInput(f: EntryForm): EntryInput | string {
  const amount = parseAmount(f.amount)
  if (amount === null) return 'Escribe un importe válido (p. ej. 12,50).'
  const concept = f.concept.trim()
  if (!concept) return 'Escribe un concepto.'
  if (concept.length > MAX_CONCEPT) return `El concepto admite como máximo ${MAX_CONCEPT} caracteres.`
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return 'Elige una fecha.'
  const category = f.category.trim().slice(0, 100) || null
  const kind = fromFormKind(f.kind, f.dir)
  return { date: f.date, kind, amount, concept, category, relevance: kind === 'GASTO' ? f.relevance : null }
}

// ---------- Adivinar categoría (pistas de PersAcc + apuntes propios) ----------

/** Pista: concepto normalizado → tipo, categoría, relevancia y nº de usos (finance_hints, la sube PersAcc). */
export interface CategoryHint {
  c: string
  k: FinanceKind
  cat: string
  r: FinanceRelevance | null
  n: number
}

export interface CategoryGuess {
  category: string
  relevance: FinanceRelevance | null
  /** 'persacc' = aprendido del libro de PersAcc; 'lifedeck' = de tus apuntes anteriores aquí. */
  source: 'persacc' | 'lifedeck'
  match: 'exacto' | 'parecido'
}

const STOP = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'en', 'con', 'para', 'por', 'y', 'a', 'al', 'un', 'una'])

/** Minúsculas, sin acentos, sin números ni signos: "Café Starbucks 2x" → "cafe starbucks". */
export function normConcept(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zñ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const words = (s: string) => s.split(' ').filter((w) => w.length > 2 && !STOP.has(w))

/** Parecido 0..1 entre dos conceptos normalizados. */
export function conceptSimilarity(a: string, b: string): number {
  if (!a || !b) return 0
  if (a === b) return 1
  const wa = new Set(words(a))
  const wb = new Set(words(b))
  if (!wa.size || !wb.size) return 0
  let inter = 0
  for (const w of wa) if (wb.has(w) || [...wb].some((x) => (x.length >= 4 && w.startsWith(x)) || (w.length >= 4 && x.startsWith(w)))) inter++
  const jaccard = inter / (wa.size + wb.size - inter)
  // Uno contiene al otro entero ("mercadona" ⊂ "compra mercadona"): muy probable.
  const contains = inter === Math.min(wa.size, wb.size) ? 0.75 : 0
  return Math.max(jaccard, contains)
}

/**
 * Categoría (y relevancia) más probable para un concepto, según las pistas de PersAcc y tus
 * apuntes anteriores con categoría. Solo devuelve categorías que existan para ese tipo si hay catálogo.
 */
export function guessCategory(
  concept: string,
  kind: FinanceKind,
  hints: readonly CategoryHint[],
  entries: readonly Pick<FinanceEntry, 'concept' | 'kind' | 'category' | 'relevance'>[],
  catalog: readonly { kind: string; name: string }[] = [],
): CategoryGuess | null {
  const c = normConcept(concept)
  if (!c) return null
  const allowed = new Set(catalog.filter((x) => x.kind === kind).map((x) => x.name))
  const ok = (cat: string) => !allowed.size || allowed.has(cat)
  type Cand = { c: string; cat: string; r: FinanceRelevance | null; n: number; source: CategoryGuess['source'] }
  // Las pistas llegan tal cual las sube PersAcc ("café", "Nómina"): se normalizan igual que el concepto.
  const cands: Cand[] = hints
    .filter((h) => h.k === kind && ok(h.cat))
    .map((h) => ({ ...h, c: normConcept(h.c), source: 'persacc' as const }))
  for (const e of entries) {
    if (e.kind !== kind || !e.category || !ok(e.category)) continue
    cands.push({ c: normConcept(e.concept), cat: e.category, r: e.relevance, n: 1, source: 'lifedeck' })
  }
  let best: { cand: Cand; score: number } | null = null
  for (const cand of cands) {
    const s = conceptSimilarity(c, cand.c)
    if (s < 0.5) continue
    // A igual parecido gana la más usada.
    const score = s + Math.min(0.09, Math.log10(cand.n + 1) / 50)
    if (!best || score > best.score) best = { cand, score }
  }
  if (!best) return null
  return {
    category: best.cand.cat,
    relevance: kind === 'GASTO' ? best.cand.r : null,
    source: best.cand.source,
    match: best.score >= 1 ? 'exacto' : 'parecido',
  }
}
