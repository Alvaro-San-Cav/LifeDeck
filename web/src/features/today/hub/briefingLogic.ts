// «Parte del día»: una línea por cosa que importa hoy (sueño, recuperación, suplementos pendientes, agenda,
// tiempo y a quién escribir), cruzando las secciones. Solo salen las que tienen datos. Lógica pura.

export type BriefKey = 'sleep' | 'ready' | 'pending' | 'work' | 'agenda' | 'weather' | 'contact'
export type Tone = 'ok' | 'warn' | 'bad' | 'neutral'

export interface BriefLine {
  key: BriefKey
  text: string
  tone: Tone
  to: string
}

export interface BriefInput {
  now: number
  /** Zona de las horas del texto (por defecto la del dispositivo; el widget del servidor pasa la del perfil). */
  tz?: string
  sleep: { minutes: number | null; score: number | null; targetHours: number } | null
  ready: { score: number; title: string; level: 'push' | 'normal' | 'easy' | 'rest' } | null
  /** Suplementos habituales o con objetivo diario aún sin tomar hoy (nombres); vacío o null = nada pendiente. */
  pending?: readonly string[] | null
  /** Trabajo de hoy (null = sin horario): bloques en ms o el motivo de no trabajar. */
  work: { busy: readonly { start: number; end: number }[]; off: string | null } | null
  /** Eventos con hora de hoy; null = agenda sin conectar. */
  events: readonly { title: string; start: number; end: number }[] | null
  weather: { max: number | null; min: number | null; rainAt: number | null } | null
  contact: { name: string; sinceDays: number | null; more: number } | null
}

const timeFmt = (tz: string | undefined) => ({ hour: '2-digit', minute: '2-digit', ...(tz ? { timeZone: tz } : {}) }) as const
const hm = (min: number) => {
  const m = Math.round(Math.abs(min))
  const h = Math.floor(m / 60)
  return h ? `${h} h ${String(m % 60).padStart(2, '0')}` : `${m} min`
}
/** «a», «a y b», «a, b y c». */
const list = (xs: readonly string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`)
/** «Vitamina D» → «vitamina D»; siglas («ZMA») intactas. */
const lowerFirst = (x: string) => (/^\p{Lu}\p{Lu}/u.test(x) ? x : x.charAt(0).toLowerCase() + x.slice(1))
const deg = (v: number | null) => (v === null ? '—' : `${Math.round(v)}°`)

export function briefing(inp: BriefInput): BriefLine[] {
  const hhmm = (t: number) => new Date(t).toLocaleTimeString('es-ES', timeFmt(inp.tz))
  const hourOf = (t: number) => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', hourCycle: 'h23', ...(inp.tz ? { timeZone: inp.tz } : {}) })
  const out: BriefLine[] = []
  const s = inp.sleep
  if (s && s.minutes !== null) {
    const diff = s.minutes - s.targetHours * 60
    const tone: Tone = diff >= -20 ? 'ok' : diff >= -60 ? 'warn' : 'bad'
    const vs = Math.abs(diff) < 10 ? 'justo tu objetivo' : `${diff > 0 ? '+' : '−'}${hm(diff)} de tu objetivo`
    out.push({ key: 'sleep', text: `Dormiste ${hm(s.minutes)} (${vs})${s.score !== null ? ` · nota ${s.score}` : ''}`, tone, to: '/sleep' })
  }
  if (inp.ready) {
    const tone: Tone = inp.ready.level === 'push' ? 'ok' : inp.ready.level === 'normal' ? 'neutral' : inp.ready.level === 'easy' ? 'warn' : 'bad'
    out.push({ key: 'ready', text: `Recuperación ${inp.ready.score} · ${inp.ready.title}`, tone, to: '/training' })
  }
  if (inp.pending?.length) {
    out.push({ key: 'pending', text: `Te falta tomar ${list(inp.pending.map(lowerFirst))}`, tone: 'warn', to: '/consumo' })
  }
  if (inp.work) {
    const { busy, off } = inp.work
    const end = busy.length ? busy[busy.length - 1].end : null
    const inside = busy.some((b) => inp.now >= b.start && inp.now < b.end)
    const next = busy.find((b) => b.start > inp.now)
    const text = off
      ? `${off}: hoy no trabajas`
      : !busy.length
        ? 'Hoy no trabajas'
        : end !== null && inp.now >= end
          ? `Jornada terminada a las ${hhmm(end)}`
          : inside
            ? `Trabajando · acabas a las ${hhmm(end!)} (quedan ${hm((end! - inp.now) / 60_000)})`
            : `Trabajo${next ? ` a las ${hhmm(next.start)}` : ''} · hasta las ${hhmm(end!)}`
    out.push({ key: 'work', text, tone: off ? 'ok' : 'neutral', to: '/calendar' })
  }
  if (inp.events) {
    const left = inp.events.filter((e) => e.end > inp.now).sort((a, b) => a.start - b.start)
    const next = left[0]
    out.push({
      key: 'agenda',
      text: !left.length
        ? 'Agenda libre el resto del día'
        : `${left.length} ${left.length === 1 ? 'evento' : 'eventos'} · ${next.start <= inp.now ? 'ahora' : `a las ${hhmm(next.start)}`} «${next.title}»`,
      tone: 'neutral',
      to: '/calendar',
    })
  }
  if (inp.weather && inp.weather.max !== null) {
    const w = inp.weather
    out.push({
      key: 'weather',
      text: `${deg(w.max)} / ${deg(w.min)} · ${w.rainAt !== null ? `lluvia a las ${hourOf(w.rainAt)} h` : 'sin lluvia'}`,
      tone: w.rainAt !== null ? 'warn' : 'neutral',
      to: '/weather',
    })
  }
  if (inp.contact) {
    const c = inp.contact
    const since =
      c.sinceDays === null ? 'sin apuntar' : c.sinceDays <= 0 ? 'hoy' : c.sinceDays === 1 ? 'hace 1 día' : `hace ${c.sinceDays} días`
    out.push({ key: 'contact', text: `Escribe a ${c.name} (${since})${c.more ? ` y ${c.more} más` : ''}`, tone: 'neutral', to: '/contacts' })
  }
  return out
}
