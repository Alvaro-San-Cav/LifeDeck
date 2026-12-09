// «Qué hacer ahora»: los consejos que aplican según tus datos. Si no hay ninguno, no ocupa sitio.
// `compact` (Inicio): solo los titulares, tres como mucho; al tocar uno se despliega el detalle.
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import type { Advice, AdviceKey, Severity } from '../../../../supabase/functions/_shared/advice.ts'
import { cx } from '../../components/ui'
import { useAdvice } from './api'

const TONE: Record<Severity, { bar: string; text: string; label: string }> = {
  bad: { bar: 'bg-danger', text: 'text-danger', label: 'Importante' },
  warn: { bar: 'bg-warning', text: 'text-warning', label: 'Ojo' },
  good: { bar: 'bg-success', text: 'text-success', label: 'Buena noticia' },
  info: { bar: 'bg-accent', text: 'text-text', label: 'Para saber' },
}
const COMPACT_MAX = 3

export function AdvicePanel({ only, compact, className }: { only?: readonly AdviceKey[]; compact?: boolean; className?: string }) {
  const all = useAdvice()
  const { pathname } = useLocation()
  const [showAll, setShowAll] = useState(false)
  const list = only ? all.filter((a) => only.includes(a.key)) : all
  if (!list.length) return null
  const shown = compact && !showAll ? list.slice(0, COMPACT_MAX) : list
  const hidden = list.length - shown.length
  return (
    <section className={cx('panel cut flex flex-col p-3', compact ? 'gap-1' : 'gap-3', className)} aria-label="Qué hacer ahora">
      <h2 className="readout-k">Qué hacer ahora</h2>
      <ul className={cx('flex flex-col', compact ? '' : 'gap-3')}>
        {shown.map((a) => (compact ? <CompactItem key={a.key} a={a} here={a.url === pathname} /> : <FullItem key={a.key} a={a} here={a.url === pathname} />))}
      </ul>
      {hidden > 0 && (
        <button type="button" className="press hud min-h-11 self-start text-[11px] text-accent" onClick={() => setShowAll(true)}>
          {hidden} MÁS
        </button>
      )}
    </section>
  )
}

function Title({ a, className }: { a: Advice; className?: string }) {
  const t = TONE[a.severity]
  return (
    <span className={cx('text-[14px]', t.text, className)}>
      <span className="sr-only">{t.label}: </span>
      {a.title}
    </span>
  )
}

const Bar = ({ a }: { a: Advice }) => <span aria-hidden className={cx('w-1 shrink-0 self-stretch', TONE[a.severity].bar)} />

function CompactItem({ a, here }: { a: Advice; here: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <li className="flex flex-col">
      <button type="button" className="press flex min-h-11 items-center gap-2.5 py-1 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Bar a={a} />
        <Title a={a} className="min-w-0 flex-1" />
        <ChevronDown size={16} aria-hidden className={cx('shrink-0 text-subtle transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="flex flex-col gap-1 pb-2 pl-3.5">
          <p className="text-[12px] text-muted">{a.body}</p>
          {!here && (
            <Link to={a.url} className="press hud flex min-h-11 items-center self-start text-[11px] text-accent">
              ABRIR
            </Link>
          )}
        </div>
      )}
    </li>
  )
}

function FullItem({ a, here }: { a: Advice; here: boolean }) {
  const content = (
    <>
      <Bar a={a} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Title a={a} />
        <span className="text-[12px] text-muted">{a.body}</span>
      </span>
    </>
  )
  return (
    <li>
      {here ? (
        <div className="flex gap-2.5">{content}</div>
      ) : (
        <Link to={a.url} className="press flex gap-2.5">
          {content}
        </Link>
      )}
    </li>
  )
}
