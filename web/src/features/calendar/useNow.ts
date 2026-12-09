// Reloj vivo para la Agenda (cuenta atrás de "próximo", línea de "ahora" en la vista Día).
import { useEffect, useState } from 'react'

/** Date que se actualiza cada `ms` (por defecto 1 s). */
export function useNow(ms = 1000): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}
