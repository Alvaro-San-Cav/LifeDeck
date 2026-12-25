// Recomendación tras la última noche, comparándola con TU base (últimas ~30 noches) y con rangos de
// evidencia. Una sola recomendación (la más importante) + su porqué y fuente. Lógica pura.
//
// Evidencia usada:
//  - ≥7 h dormido en adultos: Watson et al. 2015, AASM/SRS consensus (Sleep).
//  - Regularidad (sobre todo hora de levantarse) y salud: Phillips 2017 (Sci Rep); Windred 2024 (Sleep);
//    Huang & Redline 2020 (JACC). Recuperar durmiendo hasta tarde desplaza el ritmo: Wittmann 2006 (jet lag social).
//  - Recuperar el fin de semana no revierte los efectos de dormir poco: Depner 2019 (Curr Biol).
//  - Cafeína hasta 6 h antes de acostarse reduce el sueño ~1 h: Drake 2013 (J Clin Sleep Med).
//  - Alcohol reduce el REM, sobre todo en la 1.ª mitad: Ebrahim 2013 (Alcohol Clin Exp Res).
//  - Siesta breve (10–20 min, temprano) mejora alerta sin dañar la noche: Brooks & Lack 2006 (Sleep).
//  - Luz natural por la mañana adelanta y estabiliza el ritmo: Khalsa 2003 (J Physiol, curva de respuesta a la luz).
//  - Fases normales en adultos: REM ~20–25 %, sueño profundo ~15–20 % (Ohayon 2004, Sleep); Garmin estima fases
//    con precisión limitada, por eso se compara contigo mismo y no contra cifras absolutas.
import { addDays } from '../../lib/dates.ts'
import { circularDiff, circularMeanMinutes, formatDuration, formatHHMM, minutesOfDay, parseHHMM } from './compute.ts'
import { asleepMin, efficiencyOf } from './regularity.ts'
import type { SleepLog } from './types'

export type SleepTip = { text: string; why: string; tone: 'success' | 'warning' | 'danger' }

type Targets = { target_bed: string; target_wake: string; target_hours: number }

export interface Baseline {
  nights: number
  /** Mediana de minutos dormido. */
  asleep: number | null
  /** Hora habitual (media circular) de acostarse / levantarse. */
  bed: number | null
  wake: number | null
  /** Media de % REM y % profundo (Garmin) sobre lo dormido. */
  remPct: number | null
  deepPct: number | null
}

const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2)
}
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

function stagePct(l: SleepLog, key: 'rem_s' | 'deep_s'): number | null {
  const g = l.garmin
  const total = g?.total_s ?? 0
  const v = g?.[key] ?? null
  return total > 0 && v !== null ? (v / total) * 100 : null
}

/** Tu base personal con las noches anteriores (excluye la que se evalúa). */
export function baseline(history: readonly SleepLog[]): Baseline {
  const eff = efficiencyOf(history)
  const asleep = history.map((l) => asleepMin(l, eff)).filter((x): x is number => x !== null)
  const beds = history.filter((l) => l.bed_at).map((l) => minutesOfDay(l.bed_at!))
  const wakes = history.filter((l) => l.wake_at).map((l) => minutesOfDay(l.wake_at!))
  const rem = history.map((l) => stagePct(l, 'rem_s')).filter((x): x is number => x !== null)
  const deep = history.map((l) => stagePct(l, 'deep_s')).filter((x): x is number => x !== null)
  return {
    nights: asleep.length,
    asleep: median(asleep),
    bed: beds.length >= 3 ? circularMeanMinutes(beds) : null,
    wake: wakes.length >= 3 ? circularMeanMinutes(wakes) : null,
    remPct: rem.length >= 5 ? mean(rem) : null,
    deepPct: deep.length >= 5 ? mean(deep) : null,
  }
}

/** Deuda de los últimos 7 días frente a 7 h dormido (mínimo saludable), sin que dormir de más la borre. */
function weekDeficit(week: readonly SleepLog[], eff: number): number {
  return week.reduce((s, l) => {
    const a = asleepMin(l, eff)
    return a === null ? s : s + Math.max(0, 420 - a)
  }, 0)
}

const hhmm = (m: number) => formatHHMM(m)
const dur = (m: number) => formatDuration(Math.round(m))

/**
 * @param last     última noche con datos
 * @param history  noches recientes (~30) incluida o no `last`; se usa para tu base y la deuda semanal
 */
export function sleepTip(last: SleepLog | null | undefined, history: readonly SleepLog[], t: Targets): SleepTip | null {
  if (!last)
    return {
      text: 'Sin datos de anoche: registra al levantarte o sincroniza Garmin.',
      why: 'Con pocas noches no se pueden comparar tus horarios.',
      tone: 'warning',
    }
  const prev = history.filter((l) => l.date < last.date)
  const base = baseline(prev)
  const week = history.filter((l) => l.date > addDays(last.date, -7) && l.date <= last.date)
  const eff = efficiencyOf(history)
  const asleep = asleepMin(last, eff)
  const targetBed = parseHHMM(t.target_bed)
  const targetWake = parseHHMM(t.target_wake)
  const usualWake = base.wake ?? targetWake
  const usualBed = base.bed ?? targetBed
  const wakeVsUsual = last.wake_at ? circularDiff(minutesOfDay(last.wake_at), usualWake) : null
  const bedVsUsual = last.bed_at ? circularDiff(minutesOfDay(last.bed_at), usualBed) : null
  const vsMedian = asleep !== null && base.asleep !== null ? asleep - base.asleep : null
  const deficit = weekDeficit(week, eff)
  const caffeineCut = hhmm(targetBed - 6 * 60)
  const est = last.garmin?.total_s ? '' : ' (estimado: tiempo en cama × 0,9)'

  // 1. Muy poco sueño: recuperar sin romper la hora de levantarse.
  if (asleep !== null && asleep < 360) {
    return {
      text: `Dormiste ${dur(asleep)}${est}${vsMedian !== null && vsMedian < -30 ? `, ${dur(-vsMedian)} menos que tu media` : ''}. Hoy: siesta de 10–20 min antes de las 15:00 si la necesitas y a la cama a las ${hhmm(targetBed - 30)}; levántate a tu hora.`,
      why: 'Menos de 6 h afecta atención y salud (AASM 2015). Una siesta corta repone alerta sin quitar sueño nocturno (Brooks y Lack 2006); dormir hasta tarde desplaza el ritmo (Wittmann 2006).',
      tone: 'danger',
    }
  }
  // 2. Te levantaste mucho más tarde de lo habitual (ancla del ritmo circadiano).
  if (wakeVsUsual !== null && wakeVsUsual > 60) {
    return {
      text: `Te levantaste a las ${hhmm(minutesOfDay(last.wake_at!))}, ${dur(wakeVsUsual)} más tarde de lo habitual (${hhmm(usualWake)}). Mañana vuelve a ${hhmm(targetWake)} y busca luz natural nada más levantarte.`,
      why: 'La hora de levantarse es el ancla más fuerte del ritmo; la regularidad se asocia a menor riesgo (Phillips 2017, Windred 2024). La luz matinal adelanta el reloj (Khalsa 2003).',
      tone: 'warning',
    }
  }
  // 3. Te acostaste mucho más tarde de lo habitual.
  if (bedVsUsual !== null && bedVsUsual > 60) {
    return {
      text: `Te acostaste a las ${hhmm(minutesOfDay(last.bed_at!))}, ${dur(bedVsUsual)} más tarde de lo habitual (${hhmm(usualBed)}). Esta noche vuelve a ${hhmm(targetBed)}: sin cafeína desde las ${caffeineCut} y luz tenue la última hora.`,
      why: 'Una variación de la hora de acostarse de más de 1 h se asocia a peor salud cardiometabólica (Huang y Redline 2020). La cafeína hasta 6 h antes reduce el sueño (Drake 2013).',
      tone: 'warning',
    }
  }
  // 4. Deuda acumulada esta semana.
  if (deficit >= 180) {
    return {
      text: `Esta semana te faltan ${dur(deficit)} para llegar a 7 h cada noche. Adelanta la hora de acostarte 30 min (${hhmm(targetBed - 30)}) unos días en lugar de dormir más el fin de semana.`,
      why: 'Recuperar el fin de semana no revierte los efectos metabólicos de dormir poco entre semana (Depner 2019).',
      tone: 'warning',
    }
  }
  // 5. Algo corto frente al mínimo y frente a ti.
  if (asleep !== null && asleep < 420) {
    return {
      text: `Dormiste ${dur(asleep)}${est}, por debajo de 7 h${base.asleep !== null ? ` (tu media: ${dur(base.asleep)})` : ''}. A la cama a las ${hhmm(targetBed - 30)} esta noche.`,
      why: 'Los adultos necesitan 7 h o más de forma regular (AASM 2015).',
      tone: 'warning',
    }
  }
  // 6. Fases (Garmin) claramente por debajo de TU media.
  const rem = stagePct(last, 'rem_s')
  if (rem !== null && base.remPct !== null && rem < base.remPct * 0.7) {
    return {
      text: `REM bajo para ti: ${Math.round(rem)} % frente a tu ${Math.round(base.remPct)} % habitual (Garmin). Si bebiste alcohol o cenaste tarde, prueba a evitarlo hoy.`,
      why: 'El alcohol reduce el REM, sobre todo en la primera mitad de la noche (Ebrahim 2013). Las fases de Garmin son estimaciones: se compara contigo, no con cifras absolutas.',
      tone: 'warning',
    }
  }
  const deep = stagePct(last, 'deep_s')
  if (deep !== null && base.deepPct !== null && deep < base.deepPct * 0.7) {
    return {
      text: `Sueño profundo bajo para ti: ${Math.round(deep)} % frente a tu ${Math.round(base.deepPct)} % habitual (Garmin). Sin cafeína desde las ${caffeineCut} y evita ejercicio intenso justo antes de dormir.`,
      why: 'La cafeína reduce el sueño profundo incluso tomada 6 h antes (Drake 2013). Fases de Garmin: estimación orientativa.',
      tone: 'warning',
    }
  }
  // 7. Mucho más largo de lo normal.
  if (asleep !== null && asleep > 600) {
    return {
      text: `Dormiste ${dur(asleep)}, más de 10 h. Puntual tras deuda es normal; si se repite y sigues cansado, coméntalo con un médico.`,
      why: 'Dormir más de 10 h de forma habitual se asocia a peor salud (AASM 2015; Cappuccio 2010).',
      tone: 'warning',
    }
  }
  // 8. Sin duración (solo una hora y sin Garmin) no hay dato que respalde una «buena noche».
  if (asleep === null) {
    return {
      text: 'Falta la hora de acostarte o de levantarte de anoche: complétala o sincroniza Garmin para valorar la noche.',
      why: 'Sin la duración no se puede comparar la noche con tu base.',
      tone: 'warning',
    }
  }
  return {
    text: `Buena noche: ${dur(asleep)}${est}${vsMedian !== null && Math.abs(vsMedian) >= 15 ? ` (${vsMedian > 0 ? '+' : '−'}${dur(Math.abs(vsMedian))} sobre tu media)` : ''}. Mantén ${hhmm(targetBed)} → ${hhmm(targetWake)} también el fin de semana.`,
    why: 'Más allá de las horas, la regularidad diaria es lo que más se asocia a buena salud (Windred 2024).',
    tone: 'success',
  }
}
