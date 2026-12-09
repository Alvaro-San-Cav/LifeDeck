import { useNavigate } from 'react-router-dom'
import { SleepCard } from './SleepCard'

/** Tarjeta de sueño para Hoy: la cabecera lleva a la página Sueño. */
export function SleepCardLink(props: { className?: string; compact?: boolean }) {
  const navigate = useNavigate()
  return <SleepCard {...props} onOpenHistory={() => navigate('/sleep')} />
}
