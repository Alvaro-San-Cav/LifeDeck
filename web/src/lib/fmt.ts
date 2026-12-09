// Formatos cortos compartidos por las páginas de datos (YouTube, Spotify, Netflix…).

/** 'YYYY-MM-DD' (o un timestamp ISO: se usa solo la fecha) → 'DD/MM/YYYY'. */
export const fmtD = (d: string) => d.slice(0, 10).split('-').reverse().join('/')

/** Minutos del día (pueden pasar de 1440 o ser negativos) → 'HH:MM'. Sin dato válido: '--:--'. */
export const hhmm = (min: number) => {
  if (!Number.isFinite(min)) return '--:--'
  const m = ((Math.round(min) % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}
