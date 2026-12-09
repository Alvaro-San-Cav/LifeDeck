// Fixtures inventadas de Finanzas, Patrimonio, Contactos, Consumo y Ordenador (demo de capturas).
// Todo es ficticio: nombres inventados, teléfonos 600 000 0xx, correos @example.com, sin direcciones reales.
import type { ApiHandler, Row, TableSource } from './index'
import { UID, at, day, month, range, rng, uuid } from './time'

const r2 = (n: number) => Math.round(n * 100) / 100
const NOW = Date.now()
/** Nada en el futuro: un instante de hoy posterior a "ahora" se descarta. */
const past = (iso: string) => Date.parse(iso) < NOW - 5 * 60_000

// ---------------------------------------------------------------- Finanzas

const GASTO_CATS = ['Supermercado', 'Restaurantes', 'Transporte', 'Vivienda', 'Suministros', 'Ocio', 'Suscripciones', 'Salud', 'Ropa', 'Regalos']
const finance_categories: Row[] = [
  ...GASTO_CATS.map((name) => ({ user_id: UID, kind: 'GASTO', name, updated_at: at(-1, '09:00') })),
  ...['Nómina', 'Freelance', 'Otros ingresos'].map((name) => ({ user_id: UID, kind: 'INGRESO', name, updated_at: at(-1, '09:00') })),
  ...['Fondo indexado', 'Colchón'].map((name) => ({ user_id: UID, kind: 'INVERSION_AHORRO', name, updated_at: at(-1, '09:00') })),
]

// Plantilla de gastos variables: [concepto, categoría, relevancia, min, max, prob. diaria]
const VARIABLE: [string, string, 'NE' | 'LI' | 'SUP' | 'TON', number, number, number][] = [
  ['Mercadona', 'Supermercado', 'NE', 18, 62, 0.28],
  ['Frutería', 'Supermercado', 'NE', 6, 15, 0.12],
  ['Café con leche', 'Restaurantes', 'LI', 1.6, 2.4, 0.3],
  ['Cena con amigos', 'Restaurantes', 'LI', 22, 45, 0.08],
  ['Menú del día', 'Restaurantes', 'NE', 11, 14, 0.12],
  ['Metro', 'Transporte', 'NE', 1.5, 1.5, 0.18],
  ['Gasolina', 'Transporte', 'NE', 45, 60, 0.04],
  ['Cine', 'Ocio', 'LI', 8, 10, 0.04],
  ['Libro', 'Ocio', 'LI', 12, 22, 0.03],
  ['Farmacia', 'Salud', 'NE', 5, 18, 0.04],
  ['Camiseta', 'Ropa', 'SUP', 15, 30, 0.025],
  ['Snack máquina', 'Restaurantes', 'TON', 1.5, 2.5, 0.06],
]

const FIXED: [number, string, string, 'NE' | 'LI' | 'SUP' | 'TON', number][] = [
  // [día del mes, concepto, categoría, relevancia, importe]
  [25, 'Alquiler', 'Vivienda', 'NE', 720],
  [3, 'Luz', 'Suministros', 'NE', 48.3],
  [5, 'Internet y móvil', 'Suministros', 'NE', 39.9],
  [8, 'Gimnasio', 'Salud', 'LI', 34.9],
  [12, 'Plataforma de streaming', 'Suscripciones', 'LI', 12.99],
  [15, 'Música', 'Suscripciones', 'LI', 10.99],
  [20, 'Agua', 'Suministros', 'NE', 21.4],
]

type Move = { date: string; kind: string; concept: string; amount: number; category: string; relevance: string | null }

/** Movimientos inventados de los últimos `days` días (deterministas). */
function buildMoves(days: number): Move[] {
  const rand = rng(4242)
  const out: Move[] = []
  for (let o = -days; o <= 0; o++) {
    const date = day(o)
    const dom = Number(date.slice(8, 10))
    for (const [d, concept, category, relevance, amount] of FIXED) if (dom === d) out.push({ date, kind: 'GASTO', concept, amount, category, relevance })
    for (const [concept, category, relevance, min, max, p] of VARIABLE) {
      if (rand() < p) out.push({ date, kind: 'GASTO', concept, amount: r2(min + rand() * (max - min)), category, relevance })
    }
    if (dom === 27) {
      out.push({ date, kind: 'INGRESO', concept: 'Nómina', amount: 2150, category: 'Nómina', relevance: null })
      out.push({ date, kind: 'INVERSION_AHORRO', concept: 'Aportación fondo indexado', amount: 400, category: 'Fondo indexado', relevance: null })
    }
    if (dom === 14 && rand() < 0.6) out.push({ date, kind: 'INGRESO', concept: 'Proyecto freelance', amount: r2(180 + rand() * 260), category: 'Freelance', relevance: null })
  }
  return out
}

const MOVES = buildMoves(75)

// Bandeja: casi todo ya importado por PersAcc; los apuntes de hoy y ayer siguen pendientes.
const finance_entries: Row[] = MOVES.map((m, i) => {
  const offset = Math.round((Date.parse(m.date + 'T12:00:00') - Date.parse(day(0) + 'T12:00:00')) / 86_400_000)
  const pending = offset >= -1 && m.kind === 'GASTO'
  const created = at(offset, `${String(9 + (i % 12)).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}`)
  return {
    id: uuid('f'),
    user_id: UID,
    date: m.date,
    kind: m.kind,
    amount: m.amount,
    concept: m.concept,
    category: m.category,
    relevance: m.relevance,
    status: pending ? 'pending' : i % 37 === 5 ? 'discarded' : 'imported',
    created_at: past(created) ? created : at(offset, '08:00'),
    processed_at: pending ? null : at(offset + 1, '07:30'),
  }
})
// Un par de apuntes rápidos de hoy sin categoría (la bandeja los muestra como pendientes).
finance_entries.push(
  { id: uuid('f'), user_id: UID, date: day(0), kind: 'GASTO', amount: 3.4, concept: '2 cafés', category: null, relevance: null, status: 'pending', created_at: at(0, '08:10'), processed_at: null },
  { id: uuid('f'), user_id: UID, date: day(0), kind: 'GASTO', amount: 27.85, concept: 'Compra semanal', category: 'Supermercado', relevance: 'NE', status: 'pending', created_at: at(0, '08:40'), processed_at: null },
)

/** Fechas del mes fiscal: nómina el 27 del mes anterior → próxima el 27 de este. */
function payDay(mOffset: number): string {
  return `${month(mOffset)}-27`
}

function summaryFor(mOffset: number, open: boolean): Record<string, unknown> {
  const rand = rng(100 + mOffset * 13 + 500)
  const from = payDay(mOffset - 1)
  const to = payDay(mOffset)
  const inMonth = MOVES.filter((m) => m.date >= from && m.date < to)
  let ingresos: number
  let gastos: number
  let inversion: number
  const cats = new Map<string, number>()
  const rel = { NE: 0, LI: 0, SUP: 0, TON: 0 }
  if (inMonth.length && (open || mOffset >= -1)) {
    ingresos = r2(inMonth.filter((m) => m.kind === 'INGRESO').reduce((s, m) => s + m.amount, 0))
    inversion = r2(inMonth.filter((m) => m.kind === 'INVERSION_AHORRO').reduce((s, m) => s + m.amount, 0))
    const g = inMonth.filter((m) => m.kind === 'GASTO')
    gastos = r2(g.reduce((s, m) => s + m.amount, 0))
    for (const m of g) {
      cats.set(m.category, r2((cats.get(m.category) ?? 0) + m.amount))
      rel[m.relevance as keyof typeof rel] = r2(rel[m.relevance as keyof typeof rel] + m.amount)
    }
    if (!ingresos) ingresos = 2150
  } else {
    // Meses antiguos: totales verosímiles con algo de variación.
    ingresos = r2(2150 + (rand() < 0.5 ? 180 + rand() * 300 : 0) + (mOffset === -6 ? 1075 : 0)) // paga extra en verano
    gastos = r2(1350 + rand() * 520 + (mOffset === -12 ? 300 : 0))
    inversion = 400
    const weights: [string, number][] = [
      ['Vivienda', 720], ['Supermercado', 260 + rand() * 80], ['Restaurantes', 120 + rand() * 90], ['Suministros', 105 + rand() * 20],
      ['Transporte', 50 + rand() * 60], ['Ocio', 30 + rand() * 70], ['Suscripciones', 24], ['Salud', 40 + rand() * 25], ['Ropa', rand() * 80], ['Regalos', rand() * 60],
    ]
    const tot = weights.reduce((s, [, w]) => s + w, 0)
    for (const [n, w] of weights) cats.set(n, r2((w / tot) * gastos))
    rel.NE = r2(gastos * 0.68)
    rel.LI = r2(gastos * 0.22)
    rel.SUP = r2(gastos * 0.07)
    rel.TON = r2(gastos - rel.NE - rel.LI - rel.SUP)
  }
  const ahorro = r2(ingresos - gastos)
  const movimientos = open
    ? inMonth
        .filter((m) => m.date < day(-1))
        .sort((a, b) => (a.date < b.date ? 1 : -1))
        .map((m) => ({ f: m.date, t: m.kind, c: m.concept, i: m.amount, cat: m.category }))
    : []
  const por_categoria = [...cats.entries()].map(([nombre, importe]) => ({ nombre, importe })).sort((a, b) => b.importe - a.importe)
  return {
    ingresos,
    gastos,
    inversion,
    ahorro,
    tasa_ahorro: ingresos > 0 ? r2(ahorro / ingresos) : 0,
    por_categoria,
    por_relevancia: rel,
    estado: open ? 'ABIERTO' : 'CERRADO',
    mes_activo: month(0),
    saldo_cuenta: open ? r2(3480 - gastos * 0.4) : null,
    inicio_nomina: from,
    proxima_nomina: to,
    generado_en: at(open ? -1 : mOffset * 30, '22:15'),
    movimientos,
  }
}

const finance_snapshots: Row[] = range(13).map((k) => {
  const mOffset = -k
  const data = summaryFor(mOffset, mOffset === 0)
  // El mock no proyecta columnas (`ingresos:data->ingresos`): se copian arriba para el histórico.
  return {
    user_id: UID,
    month: month(mOffset),
    data,
    updated_at: at(mOffset === 0 ? -1 : mOffset * 30, '22:15'),
    ingresos: data.ingresos,
    gastos: data.gastos,
    inversion: data.inversion,
    ahorro: data.ahorro,
    estado: data.estado,
  }
})

const finance_hints: Row[] = [
  {
    user_id: UID,
    updated_at: at(-1, '22:15'),
    data: {
      hints: [
        ...VARIABLE.map(([c, cat, r]) => ({ c: c.toLowerCase(), k: 'GASTO', cat, r, n: 12 })),
        ...FIXED.map(([, c, cat, r]) => ({ c: c.toLowerCase(), k: 'GASTO', cat, r, n: 12 })),
        { c: 'café', k: 'GASTO', cat: 'Restaurantes', r: 'LI', n: 40 },
        { c: 'cafés', k: 'GASTO', cat: 'Restaurantes', r: 'LI', n: 9 },
        { c: 'nómina', k: 'INGRESO', cat: 'Nómina', r: null, n: 24 },
      ],
    },
  },
]

// ---------------------------------------------------------------- Patrimonio

function buildPortfolio(): Row {
  const rand = rng(777)
  const series: { d: string; v: number; i: number }[] = []
  let invested = 14_200
  let value = 14_650
  for (let w = 52; w >= 0; w--) {
    if (w % 4 === 0 && w !== 52) {
      invested += 400
      value += 400
    }
    value = value * (1 + (rand() - 0.42) * 0.022)
    series.push({ d: day(-w * 7), v: r2(value), i: invested })
  }
  const pv = series[series.length - 1].v
  const pos: [string, number][] = [
    ['Fondo indexado MSCI World', 0.46],
    ['Fondo indexado S&P 500', 0.18],
    ['Fondo indexado mercados emergentes', 0.09],
    ['Bono gobierno 10 años', 0.12],
    ['Fondo monetario euro', 0.08],
    ['Fondo indexado Europa', 0.045],
    ['ETF oro', 0.015],
    ['Fondo small caps global', 0.01],
  ]
  const positions = pos.map(([name, w]) => ({ name, value: r2(pv * w), pct: r2(w * 100) }))
  const crypto = 820
  const cash = 6_350
  const gain = r2(pv - invested)
  return {
    user_id: UID,
    updated_at: at(0, '07:05'),
    data: {
      as_of: day(-1),
      net_worth: r2(pv + cash + crypto),
      portfolio_value: pv,
      cash,
      crypto_value: crypto,
      invested,
      gain,
      return_pct: r2((gain / invested) * 100),
      twr_annual_pct: 8.4,
      top: positions.slice(0, 5),
      classes: [
        { name: 'Renta variable', value: r2(pv * 0.79), pct: 79 },
        { name: 'Renta fija', value: r2(pv * 0.12), pct: 12 },
        { name: 'Monetario', value: r2(pv * 0.08), pct: 8 },
        { name: 'Materias primas', value: r2(pv * 0.015), pct: 1.5 },
      ],
      positions,
      series,
    },
  }
}

// ---------------------------------------------------------------- Contactos

const md = (offset: number) => {
  const d = day(offset)
  return { m: Number(d.slice(5, 7)), d: Number(d.slice(8, 10)) }
}

type C = Partial<Row> & { name: string }
const base = (c: C): Row => ({
  id: uuid('c'),
  relation: 'amigos',
  birth_month: null,
  birth_day: null,
  birth_year: null,
  phone: null,
  email: null,
  likes: [],
  dislikes: [],
  gifts: [],
  dates: [],
  notes: null,
  every_days: null,
  last_contact: null,
  circle: null,
  tags: [],
  via_id: null,
  via_label: null,
  work: null,
  study: null,
  address: null,
  partner: null,
  kids: [],
  pets: [],
  topics: [],
  created_at: at(-200, '10:00'),
  user_id: UID,
  ...c,
})

const bSoon = md(4)
const bSoon2 = md(17)
const bSoon3 = md(26)
const contacts: Row[] = [
  base({ name: 'Lucía Martín', relation: 'pareja', circle: 'intimo', every_days: 1, last_contact: day(0), birth_month: 3, birth_day: 14, birth_year: 1995, phone: '600 000 001', email: 'lucia.martin@example.com', likes: ['Sushi', 'Senderismo', 'Novela negra'], gifts: ['Entradas de teatro'], dates: [{ label: 'Aniversario', month: bSoon3.m, day: bSoon3.d, year: 2021 }], tags: ['casa'], pets: ['Nala (gata)'] }),
  base({ name: 'Carlos Rueda', relation: 'amigos', circle: 'cercano', every_days: 14, last_contact: day(-21), birth_month: bSoon.m, birth_day: bSoon.d, birth_year: 1994, phone: '600 000 002', email: 'carlos.rueda@example.com', likes: ['Pádel', 'Cerveza artesana'], gifts: ['Pala de pádel nueva'], tags: ['uni', 'pádel'], work: 'Ingeniero de datos', topics: ['¿Qué tal el nuevo trabajo?'] }),
  base({ name: 'Marta Iglesias', relation: 'amigos', circle: 'cercano', every_days: 30, last_contact: day(-9), birth_month: bSoon2.m, birth_day: bSoon2.d, birth_year: 1996, phone: '600 000 003', email: 'marta.iglesias@example.com', likes: ['Sushi', 'Fotografía'], dislikes: ['Cilantro'], tags: ['erasmus'], partner: 'Javier', topics: ['Viaje a Japón'] }),
  base({ name: 'Ana Ortega', relation: 'familia', circle: 'intimo', every_days: 7, last_contact: day(-3), birth_month: 6, birth_day: 2, birth_year: 1966, phone: '600 000 004', likes: ['Jardinería', 'Crucigramas'], notes: 'Llamar los domingos.', tags: ['familia'] }),
  base({ name: 'Pablo Ortega', relation: 'familia', circle: 'intimo', every_days: 7, last_contact: day(-10), birth_month: 9, birth_day: 21, birth_year: 1964, phone: '600 000 005', likes: ['Fútbol', 'Cocina'], tags: ['familia'] }),
  base({ name: 'Elena Ortega', relation: 'familia', circle: 'cercano', every_days: 14, last_contact: day(-5), birth_month: 11, birth_day: 30, birth_year: 1999, phone: '600 000 006', study: 'Máster en biología', tags: ['familia'], pets: ['Rex (perro)'] }),
  base({ name: 'Javier Soler', relation: 'amigos', circle: 'amigo', every_days: 60, last_contact: day(-40), birth_month: 4, birth_day: 8, birth_year: 1993, email: 'javier.soler@example.com', tags: ['erasmus'], partner: 'Marta Iglesias' }),
  base({ name: 'Irene Navarro', relation: 'trabajo', circle: 'amigo', every_days: 30, last_contact: day(-2), birth_month: 2, birth_day: 19, phone: '600 000 008', email: 'irene.navarro@example.com', work: 'Diseñadora de producto', tags: ['oficina'], likes: ['Café de especialidad'] }),
  base({ name: 'Diego Campos', relation: 'trabajo', circle: 'conocido', last_contact: day(-15), email: 'diego.campos@example.com', work: 'Jefe de proyecto', tags: ['oficina'] }),
  base({ name: 'Sara Molina', relation: 'amigos', circle: 'amigo', every_days: 45, last_contact: day(-60), birth_month: 7, birth_day: 11, birth_year: 1995, phone: '600 000 010', likes: ['Yoga', 'Conciertos'], tags: ['gym'], kids: ['Leo'] }),
  base({ name: 'Raúl Herrera', relation: 'amigos', circle: 'amigo', every_days: 30, last_contact: day(-12), birth_month: 1, birth_day: 25, birth_year: 1992, phone: '600 000 011', likes: ['Videojuegos', 'Escalada'], tags: ['uni'] }),
  base({ name: 'Nuria Vidal', relation: 'otros', circle: 'conocido', email: 'nuria.vidal@example.com', notes: 'Profesora de inglés.', tags: ['clases'] }),
  base({ name: 'Tomás Gil', relation: 'amigos', circle: 'cercano', every_days: 21, last_contact: day(-25), birth_month: 10, birth_day: 3, birth_year: 1994, phone: '600 000 013', likes: ['Ciclismo'], tags: ['pádel'], topics: ['Ruta en bici en primavera'] }),
]
// Vínculo: Javier es pareja de Marta.
contacts[6].via_id = contacts[2].id
contacts[6].via_label = 'pareja'

const LOG_NOTES = ['Café y charla', 'Llamada', 'Cena en casa', 'Mensajes', 'Partido de pádel', 'Paseo', null]
const contact_logs: Row[] = contacts.flatMap((c, ci) => {
  const rand = rng(900 + ci)
  const last = c.last_contact as string | null
  if (!last) return []
  const lastOff = Math.round((Date.parse(last + 'T12:00:00') - Date.parse(day(0) + 'T12:00:00')) / 86_400_000)
  const every = (c.every_days as number | null) ?? 30
  return range(6).map((k) => ({
    id: uuid('l'),
    user_id: UID,
    contact_id: c.id,
    date: day(lastOff - k * Math.max(2, Math.round(every * (0.8 + rand() * 0.6)))),
    note: LOG_NOTES[Math.floor(rand() * LOG_NOTES.length)],
    created_at: at(lastOff, '20:00'),
  }))
})

// ---------------------------------------------------------------- Consumo

const intake_logs: Row[] = (() => {
  const rand = rng(31337)
  const out: Row[] = []
  const add = (o: number, hhmm: string, substance: string, kind: string, amount: number) => {
    const t = at(o, hhmm)
    if (past(t)) out.push({ id: uuid('i'), user_id: UID, substance, kind, amount, taken_at: t })
  }
  const mm = () => String(Math.floor(rand() * 50) + 5).padStart(2, '0')
  for (let o = -95; o <= 0; o++) {
    const wd = (new Date(day(o) + 'T12:00:00').getDay() + 6) % 7 // 0 = lunes
    const weekend = wd >= 5
    // Cafeína: café al levantarse, a veces otro a media mañana y uno después de comer.
    add(o, `0${weekend ? 9 : 7}:${mm()}`, 'caffeine', 'coffee', 95)
    if (!weekend && rand() < 0.6) add(o, `11:${mm()}`, 'caffeine', 'espresso', 65)
    if (rand() < 0.45) add(o, `15:${mm()}`, 'caffeine', rand() < 0.3 ? 'tea' : 'coffee', rand() < 0.3 ? 40 : 95)
    if (rand() < 0.08) add(o, `17:${mm()}`, 'caffeine', 'cola', 35)
    // Suplementos: creatina y vitamina D casi todos los días; omega-3 a veces.
    if (rand() < 0.9) add(o, `08:${mm()}`, 'supplement', 'creatine', 1)
    if (rand() < 0.8) add(o, `08:${mm()}`, 'supplement', 'vitamin_d', 1)
    if (rand() < 0.5) add(o, `21:${mm()}`, 'supplement', 'magnesium', 1)
    // Alcohol: algún viernes o sábado, y poco entre semana. Los últimos 9 días, sin beber.
    if (o < -9) {
      if (wd === 4 && rand() < 0.55) {
        add(o, `21:${mm()}`, 'alcohol', 'beer_s', 7.9)
        if (rand() < 0.6) add(o, `22:${mm()}`, 'alcohol', 'beer_s', 7.9)
      }
      if (wd === 5 && rand() < 0.5) {
        add(o, `14:${mm()}`, 'alcohol', 'vermouth', 11.8)
        if (rand() < 0.5) add(o, `22:${mm()}`, 'alcohol', 'wine', 12.8)
      }
      if (wd < 4 && rand() < 0.06) add(o, `21:${mm()}`, 'alcohol', 'beer_m', 13)
    }
  }
  return out.sort((a, b) => String(b.taken_at).localeCompare(String(a.taken_at)))
})()

// ---------------------------------------------------------------- Ordenador

const pc_sessions: Row[] = (() => {
  const rand = rng(2024)
  const out: Row[] = []
  let id = 1
  const push = (kind: string, o: number, from: number, to: number) => {
    // from/to en minutos desde la medianoche local del día o (pueden pasar de 1440).
    const d = new Date(day(o) + 'T00:00:00')
    const a = d.getTime() + from * 60_000
    let b = d.getTime() + to * 60_000
    const cap = NOW - 3 * 60_000
    if (a >= cap) return
    if (b > cap) b = cap
    if (b - a < 60_000) return
    out.push({ id: id++, user_id: UID, device: 'SOBREMESA', kind, started_at: new Date(a).toISOString(), ended_at: new Date(b).toISOString() })
  }
  for (let o = -50; o <= 0; o++) {
    const wd = (new Date(day(o) + 'T12:00:00').getDay() + 6) % 7
    const weekend = wd >= 5
    if (rand() < 0.06 && o < -2) continue // algún día sin encender (no los últimos)
    const blocks: [number, number][] = weekend
      ? [[10 * 60 + Math.floor(rand() * 60), 13 * 60 + Math.floor(rand() * 60)], [17 * 60 + Math.floor(rand() * 60), 23 * 60 + 15 + Math.floor(rand() * 35)]]
      : [[8 * 60 + 30 + Math.floor(rand() * 30), 14 * 60 + Math.floor(rand() * 30)], [15 * 60 + Math.floor(rand() * 30), 19 * 60 + Math.floor(rand() * 40)], [21 * 60 + Math.floor(rand() * 30), 22 * 60 + 50 + Math.floor(rand() * 55)]]
    for (const [s, e] of blocks) {
      push('on', o, s, e)
      // Dentro del encendido: tramos de uso con pausas, y algo de vídeo/música por la noche.
      let t = s + 3
      while (t < e - 10) {
        const len = 20 + Math.floor(rand() * 70)
        const end = Math.min(e - 2, t + len)
        const evening = t >= 21 * 60 || (weekend && t >= 17 * 60)
        const afterLunch = t >= 15 * 60 && t < 15 * 60 + 40 // vídeo de sobremesa
        if ((evening && rand() < 0.45) || (afterLunch && rand() < 0.7)) push('media', o, t, Math.min(end, t + (afterLunch ? 25 : len)))
        else push('active', o, t, end)
        t = end + 3 + Math.floor(rand() * 15)
      }
    }
  }
  return out
})()

// ---------------------------------------------------------------- Registro

export const tables: Record<string, TableSource> = {
  finance_entries,
  finance_categories,
  finance_snapshots,
  finance_hints,
  portfolio_snapshots: [buildPortfolio()],
  contacts,
  contact_logs,
  intake_logs,
  pc_sessions,
  pc_tokens: [{ user_id: UID, token_hash: 'd'.repeat(64), created_at: at(-60, '19:00'), revoked_at: null }],
}
export const rpcs: Record<string, (args: Record<string, unknown>) => unknown> = {}
// /api/insights lo sirve habits.ts (tabla diaria de hechos).
export const api: Record<string, ApiHandler> = {}
