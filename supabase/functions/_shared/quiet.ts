// Silencio mientras duermes: de un rato antes de tu hora de acostarte a un rato después de la de levantarte no
// sale ningún aviso, salvo los de la propia rutina de sueño (ver SLEEP_ROUTINE en nudges). TS plano sin imports:
// lo usan las Edge Functions de avisos (nudges) y recordatorios (send-reminders).

/** Margen antes de acostarte y después de levantarte (min). */
export const QUIET_MARGIN_MIN = 30

const parseHHMM = (s: string) => {
  const [h, m] = s.split(':').map(Number)
  return (((h || 0) * 60 + (m || 0)) % 1440 + 1440) % 1440
}

/**
 * ¿Cae `localMin` (minutos del día, hora local) dentro del silencio de sueño? La franja va de `bed − margen`
 * a `wake + margen` y puede cruzar la medianoche (lo normal).
 */
export function inSleepQuiet(localMin: number, targetBed: string, targetWake: string, marginMin = QUIET_MARGIN_MIN): boolean {
  const start = (parseHHMM(targetBed) - marginMin + 1440) % 1440
  const end = (parseHHMM(targetWake) + marginMin) % 1440
  if (start === end) return false
  const m = ((localMin % 1440) + 1440) % 1440
  return start < end ? m >= start && m < end : m >= start || m < end
}

/**
 * Ventana hacia atrás (min) para los avisos con hora fija. Normalmente `windowMin`; en las primeras ejecuciones
 * tras acabar el silencio se alarga hasta su inicio, para rescatar lo que tocaba mientras dormías (los envíos ya
 * hechos no se repiten: quedan apuntados). Sin esto, un aviso puesto a la hora de levantarte no salía nunca.
 */
export function catchUpWindowMin(localMin: number, targetBed: string, targetWake: string, windowMin: number, marginMin = QUIET_MARGIN_MIN): number {
  const start = (parseHHMM(targetBed) - marginMin + 1440) % 1440
  const end = (parseHHMM(targetWake) + marginMin) % 1440
  if (start === end) return windowMin
  const since = (((localMin - end) % 1440) + 1440) % 1440
  if (since >= windowMin) return windowMin
  return Math.min(1440, ((end - start + 1440) % 1440) + since + 1)
}
