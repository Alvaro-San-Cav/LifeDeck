// Cifra que cuenta hasta su valor al aparecer y desliza del valor anterior al nuevo cuando cambia.
import { useEffect, useRef, useState } from 'react'
import { motionReduced } from '../lib/theme'

const MS = 620

export interface Figure {
  before: string
  value: number
  decimals: number
  grouped: boolean
  after: string
}

/**
 * El número de un texto ya formateado en español («1.234,5 €»). null si no hay exactamente uno: en «22:00», «7 h 57 min»
 * o «30/30» contar una de las cifras daría valores intermedios sin sentido.
 */
export function parseFigure(text: string): Figure | null {
  const found = [...text.matchAll(/\d+(?:\.\d{3})*(?:,\d+)?/g)]
  if (found.length !== 1) return null
  const raw = found[0][0]
  const at = found[0].index
  const [int, dec = ''] = raw.split(',')
  return { before: text.slice(0, at), value: Number(`${int.replace(/\./g, '')}.${dec || 0}`), decimals: dec.length, grouped: int.includes('.'), after: text.slice(at + raw.length) }
}

export function writeFigure(f: Figure, v: number): string {
  return `${f.before}${v.toLocaleString('es-ES', { minimumFractionDigits: f.decimals, maximumFractionDigits: f.decimals, useGrouping: f.grouped ? 'always' : false })}${f.after}`
}

const animates = () => import.meta.env.MODE !== 'test' && !motionReduced()

export function CountUp({ text }: { text: string }) {
  const [shown, setShown] = useState<string | null>(() => {
    const f = animates() ? parseFigure(text) : null
    return f && f.value ? writeFigure(f, 0) : null
  })
  const last = useRef(0)
  useEffect(() => {
    const f = parseFigure(text)
    const from = last.current
    if (!f) return
    if (!animates() || from === f.value) {
      last.current = f.value
      return
    }
    let raf = 0
    let t0 = 0
    const step = (t: number) => {
      t0 ||= t
      const k = Math.min(1, (t - t0) / MS)
      const v = from + (f.value - from) * (1 - (1 - k) ** 4)
      last.current = v
      if (k < 1) {
        setShown(writeFigure(f, v))
        raf = requestAnimationFrame(step)
      } else {
        last.current = f.value
        setShown(null)
      }
    }
    raf = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(raf)
      setShown(null)
    }
  }, [text])
  if (shown === null) return <>{text}</>
  return (
    <>
      <span aria-hidden>{shown}</span>
      <span className="sr-only">{text}</span>
    </>
  )
}
