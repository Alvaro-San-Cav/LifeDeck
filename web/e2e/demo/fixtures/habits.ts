// Hábitos, metas, diario, notas de contexto, informe semanal y la tabla diaria de hechos (/api/insights).
import type { ApiHandler, Row, TableSource } from './index'
import { UID, at, day, range, rng, weekdayMon0 } from './time'

const r = rng(7)
const ALL = [0, 1, 2, 3, 4, 5, 6]

type H = { id: string; name: string; emoji: string; color: string; type: 'boolean' | 'quantity' | 'avoid'; target_qty: number; unit: string | null; days: number[]; rate: number; reminder?: string }
const HABITS: H[] = [
  { id: 'h1', name: 'Meditar', emoji: '🧘', color: '#33ff66', type: 'boolean', target_qty: 1, unit: null, days: ALL, rate: 0.82, reminder: '08:00' },
  { id: 'h2', name: 'Beber agua', emoji: '💧', color: '#00f0ff', type: 'quantity', target_qty: 8, unit: 'vasos', days: ALL, rate: 0.75 },
  { id: 'h3', name: 'Leer 20 min', emoji: '📖', color: '#fcee0a', type: 'boolean', target_qty: 1, unit: null, days: ALL, rate: 0.7, reminder: '22:30' },
  { id: 'h4', name: 'Estiramientos', emoji: '🤸', color: '#ff2a6d', type: 'boolean', target_qty: 1, unit: null, days: [0, 2, 4], rate: 0.8 },
  { id: 'h5', name: 'Inglés (Duolingo)', emoji: '🇬🇧', color: '#33ff66', type: 'quantity', target_qty: 15, unit: 'min', days: [0, 1, 2, 3, 4], rate: 0.78 },
  { id: 'h6', name: 'Sin redes antes de dormir', emoji: '📵', color: '#00f0ff', type: 'avoid', target_qty: 1, unit: null, days: ALL, rate: 0.85 },
  { id: 'h7', name: 'Diario de gratitud', emoji: '✍️', color: '#fcee0a', type: 'boolean', target_qty: 1, unit: null, days: ALL, rate: 0.6 },
]
const hid = (s: string) => `00000000-0000-4000-8000-0000000000${s.slice(1).padStart(2, '0')}`

const habits: Row[] = HABITS.map((h, i) => ({
  id: hid(h.id),
  user_id: UID,
  name: h.name,
  emoji: h.emoji,
  color: h.color,
  type: h.type,
  target_qty: h.target_qty,
  unit: h.unit,
  days_of_week: h.days,
  reminder_time: h.reminder ?? null,
  sort_order: i,
  archived: false,
  created_at: at(-200, '10:00'),
  auto: null,
  auto_param: null,
}))
habits.push({
  id: hid('h20'), user_id: UID, name: 'Tocar la guitarra', emoji: '🎸', color: '#ff2a6d', type: 'boolean', target_qty: 1, unit: null,
  days_of_week: ALL, reminder_time: null, sort_order: 99, archived: true, created_at: at(-300, '10:00'), auto: null, auto_param: null,
})

const habit_logs: Row[] = []
let logN = 0
for (const off of range(200).map((i) => -i)) {
  const wd = weekdayMon0(off)
  for (const h of HABITS) {
    if (!h.days.includes(wd)) continue
    // Hoy: sólo los de la mañana hechos; rachas largas recientes.
    if (off === 0 && !['h1', 'h2', 'h5'].includes(h.id)) continue
    const p = off > -12 ? Math.min(0.97, h.rate + 0.15) : h.rate
    const done = r() < p
    if (h.type === 'avoid' && done) continue // avoid: sin log = día limpio
    if (h.type !== 'avoid' && !done && r() < 0.6) continue
    const value = h.type === 'quantity' ? (done ? h.target_qty + (r() < 0.3 ? 1 : 0) : Math.floor(h.target_qty * (0.3 + r() * 0.5))) : 1
    if (off === 0 && h.id === 'h2') {
      habit_logs.push({ id: `00000000-0000-4000-9000-${String(++logN).padStart(12, '0')}`, habit_id: hid(h.id), user_id: UID, date: day(off), value: 5, note: null, skipped: false, updated_at: at(off, '13:00'), auto: false })
      continue
    }
    habit_logs.push({
      id: `00000000-0000-4000-9000-${String(++logN).padStart(12, '0')}`,
      habit_id: hid(h.id),
      user_id: UID,
      date: day(off),
      value: h.type === 'avoid' ? 1 : value,
      note: null,
      skipped: false,
      updated_at: at(off, '21:00'),
      auto: false,
    })
  }
}

const MOOD_NOTES = ['Buen día en el trabajo', 'Cansada pero contenta', 'Paseo largo por el parque', 'Día tranquilo', 'Mucho lío, poco descanso', 'Cena con amigos', null, null, null]
const journal_entries: Row[] = range(120).map((i) => {
  const off = -i - 1
  const wd = weekdayMon0(off)
  const base = wd >= 5 ? 4 : 3.4
  const mood = Math.max(1, Math.min(5, Math.round(base + (r() - 0.45) * 2)))
  return { id: `00000000-0000-4000-a000-${String(i + 1).padStart(12, '0')}`, user_id: UID, date: day(off), mood, note: MOOD_NOTES[Math.floor(r() * MOOD_NOTES.length)], updated_at: at(off, '22:00') }
})

type G = { id: string; title: string; emoji: string; start: number; cur: number; target: number; unit: string; startOff: number; deadlineOff: number | null; cat: string; note?: string; done?: boolean }
const GOALS: G[] = [
  { id: 'g1', title: 'Correr 600 km este año', emoji: '🏃', start: 0, cur: 512, target: 600, unit: 'km', startOff: -343, deadlineOff: 22, cat: 'fisico' },
  { id: 'g2', title: 'Fondo de emergencia', emoji: '🛟', start: 2000, cur: 7400, target: 9000, unit: '€', startOff: -250, deadlineOff: 110, cat: 'finanzas' },
  { id: 'g3', title: 'Leer 24 libros', emoji: '📚', start: 0, cur: 23, target: 24, unit: 'libros', startOff: -343, deadlineOff: 22, cat: 'mente' },
  { id: 'g4', title: 'Bajar a 61 kg', emoji: '⚖️', start: 64.2, cur: 61.4, target: 61, unit: 'kg', startOff: -150, deadlineOff: 40, cat: 'salud' },
  { id: 'g5', title: 'Media maratón en < 1h55', emoji: '🏅', start: 130, cur: 117, target: 115, unit: 'min', startOff: -120, deadlineOff: 95, cat: 'fisico' },
  { id: 'g6', title: 'Certificación AWS', emoji: '🎓', start: 0, cur: 65, target: 100, unit: '%', startOff: -90, deadlineOff: 60, cat: 'carrera' },
  { id: 'g7', title: 'Llamar a la abuela cada semana', emoji: '📞', start: 0, cur: 41, target: 52, unit: 'llamadas', startOff: -290, deadlineOff: 75, cat: 'relaciones' },
  { id: 'g8', title: 'Aprender 50 acordes', emoji: '🎸', start: 0, cur: 50, target: 50, unit: 'acordes', startOff: -200, deadlineOff: -20, cat: 'personal', done: true },
]
const gid = (s: string) => `00000000-0000-4000-b000-0000000000${s.slice(1).padStart(2, '0')}`
const goals: Row[] = GOALS.map((g, i) => ({
  id: gid(g.id),
  user_id: UID,
  title: g.title,
  emoji: g.emoji,
  start_value: g.start,
  current_value: g.cur,
  target_value: g.target,
  unit: g.unit,
  start_date: day(g.startOff),
  deadline: g.deadlineOff === null ? null : day(g.deadlineOff),
  completed_at: g.done ? at(-25, '19:00') : null,
  sort_order: i,
  archived: false,
  note: g.note ?? null,
  category: g.cat,
  created_at: at(g.startOff, '10:00'),
  auto: null,
}))

// Historial: pasos repartidos desde el inicio hasta hoy, terminando en current_value.
const goal_entries: Row[] = []
let geN = 0
for (const g of GOALS) {
  const steps = 14
  let prev = g.start
  for (const k of range(steps)) {
    const t = (k + 1) / steps
    const off = Math.round(g.startOff + (-(g.done ? 25 : 1) - g.startOff) * t)
    const ease = t ** 0.9 + (k < steps - 1 ? (r() - 0.5) * 0.04 : 0)
    const value = k === steps - 1 ? g.cur : Math.round((g.start + (g.cur - g.start) * ease) * 10) / 10
    goal_entries.push({ id: `00000000-0000-4000-c000-${String(++geN).padStart(12, '0')}`, goal_id: gid(g.id), user_id: UID, date: day(off), value, delta: Math.round((value - prev) * 10) / 10, note: null, created_at: at(off, '20:00') })
    prev = value
  }
}

const user_context_notes: Row[] = [
  { id: 'n1', text: 'Estoy preparando una media maratón para primavera.', source: 'user', created_at: at(-40, '10:00'), updated_at: at(-40, '10:00') },
  { id: 'n2', text: 'Los jueves tengo boxeo por la tarde.', source: 'user', created_at: at(-30, '10:00'), updated_at: at(-30, '10:00') },
  { id: 'n3', text: 'Intento no tomar café después de las 16:00.', source: 'claude', created_at: at(-12, '10:00'), updated_at: at(-12, '10:00') },
]

const weekly_reports: Row[] = [
  {
    week_start: day(-weekdayMon0(0) - 7),
    title: 'Semana sólida: más sueño profundo y menos gasto',
    body:
      'Dormiste 7 h 32 min de media (+18 min frente a tus 4 semanas anteriores) y la VFC subió a 58 ms.\n\n' +
      'Los días sin café después de las 16:00 tu puntuación de sueño fue 6 puntos más alta.\n\n' +
      'Gasto: 208 € frente a 319 € de media. Entreno: 4 sesiones y 31 km, la semana con más kilómetros del mes.',
    created_at: at(-weekdayMon0(0), '08:00'),
  },
]

// ---------- Tabla diaria de hechos: variables correlacionadas para Relaciones / Qué ha cambiado / Consumo ----------
const VARS = [
  ['sleep_hours', 'Horas de sueño', 'h', 'sueño', 'up'],
  ['sleep_score', 'Puntuación de sueño', '', 'sueño', 'up'],
  ['sleep_deep_h', 'Sueño profundo', 'h', 'sueño', 'up'],
  ['sleep_rem_h', 'Sueño REM', 'h', 'sueño', 'up'],
  ['steps', 'Pasos', '', 'salud', 'up'],
  ['rhr', 'Pulso en reposo', 'ppm', 'salud', 'down'],
  ['hrv', 'VFC nocturna', 'ms', 'salud', 'up'],
  ['stress', 'Estrés (Garmin)', '', 'salud', 'down'],
  ['bb_high', 'Body Battery máxima', '', 'salud', 'up'],
  ['intensity_min', 'Minutos de intensidad', 'min', 'salud', 'up'],
  ['weight', 'Peso', 'kg', 'cuerpo', 'none'],
  ['train_min', 'Entreno', 'min', 'entreno', 'up'],
  ['train_km', 'Kilómetros', 'km', 'entreno', 'up'],
  ['habit_rate', 'Hábitos cumplidos', '%', 'hábitos', 'up'],
  ['caffeine', 'Cafeína', 'mg', 'consumo', 'none'],
  ['alcohol', 'Alcohol', 'g', 'consumo', 'down'],
  ['supplements', 'Suplementos', 'tomas', 'consumo', 'none'],
  ['pc_active_h', 'Ordenador en uso', 'h', 'ordenador', 'none'],
  ['pc_media_h', 'Ordenador viendo u oyendo', 'h', 'ordenador', 'none'],
  ['air_co2', 'CO2 de la habitación', 'ppm', 'aire', 'down'],
  ['air_over_h', 'Horas sobre 1000 ppm', 'h', 'aire', 'down'],
  ['air_temp', 'Temperatura de la habitación', '°C', 'aire', 'none'],
  ['out_temp', 'Temperatura de fuera', '°C', 'clima', 'none'],
  ['out_rain', 'Lluvia', 'mm', 'clima', 'none'],
  ['spend', 'Gasto', '€', 'dinero', 'down'],
  ['youtube_min', 'YouTube', 'min', 'ocio', 'none'],
  ['netflix_min', 'Netflix', 'min', 'ocio', 'none'],
  ['spotify_min', 'Música', 'min', 'ocio', 'none'],
  ['pages', 'Páginas leídas', '', 'lectura', 'up'],
  ['tasks_done', 'Tareas hechas', '', 'agenda', 'up'],
  ['mood', 'Ánimo', '1-5', 'ánimo', 'up'],
] as const

function buildFacts(n: number) {
  const fr = rng(99)
  const g = () => (fr() + fr() + fr() - 1.5) * 1.15 // ~N(0,1)
  const days: { date: string; weekend: boolean; v: Record<string, number | null> }[] = []
  for (let i = n - 1; i >= 0; i--) {
    const off = -i
    const wd = weekdayMon0(off)
    const weekend = wd >= 5
    const train = [true, true, true, true, fr() < 0.5, true, false][wd]
    const train_min = train ? Math.round(45 + fr() * 40) : 0
    const train_km = train && [1, 2, 5].includes(wd) ? Math.round((5 + fr() * 9) * 10) / 10 : 0
    const alcohol = weekend && fr() < 0.55 ? Math.round(12 + fr() * 30) : wd === 4 && fr() < 0.3 ? 14 : 0
    const caffeine = Math.round(140 + fr() * 180 + (weekend ? -60 : 0))
    const co2 = Math.round(820 + g() * 140)
    const stress = Math.round(32 + g() * 8 - (weekend ? 6 : 0))
    // Sueño: peor con alcohol, cafeína alta y CO2 alto; mejor con entreno y pasos del día anterior.
    const sleepScore = Math.round(Math.max(45, Math.min(96, 78 - alcohol * 0.35 - (caffeine - 250) * 0.03 - (co2 - 820) * 0.03 + (train ? 4 : 0) + g() * 5)))
    const sleepH = Math.round((7.1 + (sleepScore - 78) * 0.03 + (weekend ? 0.6 : 0) + g() * 0.35) * 100) / 100
    const hrv = Math.round(54 + (sleepScore - 78) * 0.4 - alcohol * 0.15 + g() * 4)
    const steps = Math.round(9000 + g() * 2500 + train_km * 400 + (weekend ? 1500 : 0))
    const mood = Math.max(1, Math.min(5, Math.round(3.4 + (sleepScore - 78) * 0.04 + (weekend ? 0.4 : 0) + g() * 0.6)))
    const v: Record<string, number | null> = {
      sleep_hours: sleepH,
      sleep_score: sleepScore,
      sleep_deep_h: Math.round((1.3 + (sleepScore - 78) * 0.015 + g() * 0.15) * 100) / 100,
      sleep_rem_h: Math.round((1.6 + g() * 0.2) * 100) / 100,
      steps,
      rhr: Math.round(54 - (hrv - 54) * 0.15 + g()),
      hrv,
      stress,
      bb_high: Math.round(Math.min(100, 70 + (sleepScore - 78) * 0.8 + g() * 5)),
      intensity_min: Math.round(train_min * 0.6 + 10 + fr() * 15),
      weight: Math.round((64.2 - (n - i) * (2.8 / n) + g() * 0.2) * 10) / 10,
      train_min,
      train_km,
      habit_rate: Math.round(Math.min(100, 65 + (sleepScore - 78) * 0.8 + g() * 10)),
      caffeine,
      alcohol,
      supplements: fr() < 0.85 ? 3 : 2,
      pc_active_h: Math.round((weekend ? 1.5 : 6.5) + g() * 0.8) / 1,
      pc_media_h: Math.round((1.2 + g() * 0.5 + (weekend ? 1 : 0)) * 10) / 10,
      air_co2: co2,
      air_over_h: Math.max(0, Math.round(((co2 - 750) / 60 + g()) * 10) / 10),
      air_temp: Math.round((20.5 + g() * 0.6) * 10) / 10,
      out_temp: Math.round((9 + g() * 3 + 6 * Math.cos(((i - 20) / 365) * 2 * Math.PI)) * 10) / 10,
      out_rain: fr() < 0.2 ? Math.round(fr() * 80) / 10 : 0,
      spend: Math.round((weekend ? 45 : 22) + alcohol * 0.8 + g() * 10),
      youtube_min: Math.max(0, Math.round(40 + g() * 20 + (weekend ? 25 : 0))),
      netflix_min: fr() < 0.5 ? Math.round(40 + fr() * 80) : 0,
      spotify_min: Math.max(0, Math.round(60 + g() * 25 + train_min * 0.4)),
      pages: Math.max(0, Math.round(18 + (sleepScore - 78) * 0.3 + g() * 8)),
      tasks_done: Math.max(0, Math.round((weekend ? 1 : 3) + g())),
      mood,
    }
    days.push({ date: day(off), weekend, v })
  }
  const variables = VARS.map(([key, label, unit, group, better]) => ({ key, label, unit, group, better, ...(key === 'mood' ? { sensitive: true } : {}) }))
  const counts = Object.fromEntries(variables.map((x) => [x.key, days.filter((d) => d.v[x.key] != null).length]))
  return { period: { from: days[0].date, to: day(0), days: n, timezone: 'Europe/Madrid' }, variables, days, counts, truncated: [] }
}

export const tables: Record<string, TableSource> = {
  habits,
  habit_logs,
  journal_entries,
  goals,
  goal_entries,
  user_context_notes,
  weekly_reports,
  api_tokens: [{ user_id: UID, scope: 'finance', token_hash: 'e'.repeat(64), created_at: at(-120, '10:00'), last_used_at: at(0, '07:10') }],
  api_token_access: [],
  widget_tokens: [{ user_id: UID, token_hash: 'f'.repeat(64), created_at: at(-90, '10:00'), revoked_at: null }],
  push_subscriptions: [],
}

export const rpcs: Record<string, (args: Record<string, unknown>) => unknown> = {}

export const api: Record<string, ApiHandler> = {
  insights: (url) => {
    const section = url.searchParams.get('section')
    if (section === 'facts') return buildFacts(Number(url.searchParams.get('days') ?? 180))
    return { ok: true }
  },
}
