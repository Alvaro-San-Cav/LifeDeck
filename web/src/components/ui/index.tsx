/**
 * Primitivas UI compartidas. Estética cyberpunk / terminal: paneles azul noche con borde fino,
 * esquinas cortadas, etiquetas mono en mayúsculas, acento cian neón con brillo. El color propio
 * lo aportan los hábitos/metas (components/icons.tsx). Usa los tokens de index.css, no colores de Tailwind.
 */
import { playSfx } from '../../lib/sfx'
import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { ChevronRight, X } from 'lucide-react'

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ')
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'tinted'

export function Button({
  variant = 'primary',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  const styles: Record<Variant, string> = {
    primary: 'cut-sm bg-accent text-on-accent glow-box active:opacity-80',
    secondary: 'cut-sm bg-surface-2 text-text shadow-[inset_0_0_0_1px_var(--color-border)] active:opacity-70',
    tinted:
      'cut-sm bg-surface text-accent shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-accent)_45%,transparent)] active:bg-surface-2',
    ghost: 'text-text active:opacity-50',
    danger: 'text-danger active:opacity-50',
  }
  return (
    <button
      // Sonido al soltar explícito por variante (lib/sfx): no depende de las clases.
      data-sfx={variant === 'primary' ? 'confirm' : variant === 'danger' ? 'deny' : undefined}
      className={cx(
        'inline-flex min-h-11 items-center justify-center gap-2 px-4 font-mono text-[13px] font-semibold uppercase tracking-[0.1em]',
        'press disabled:opacity-40 select-none',
        styles[variant],
        className,
      )}
      {...props}
    />
  )
}

/** Botón redondo sólo-icono (cabeceras, cerrar…). Necesita aria-label. */
export function IconButton({
  className,
  variant = 'secondary',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { 'aria-label': string; variant?: 'secondary' | 'primary' | 'plain' }) {
  return (
    <button
      type="button"
      className={cx(
        'press glitch-tap cut-sm inline-flex h-10 w-10 shrink-0 items-center justify-center select-none disabled:opacity-40',
        variant === 'primary' && 'bg-accent text-on-accent glow-box active:opacity-80',
        variant === 'secondary' && 'bg-surface-2 text-text shadow-[inset_0_0_0_1px_var(--color-border)] active:opacity-70',
        variant === 'plain' && 'text-muted active:opacity-50',
        className,
      )}
      {...props}
    />
  )
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('panel cut', className)}>{children}</div>
}

export function Input({
  label,
  hint,
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: string }) {
  const hintId = useId()
  // La pista se anuncia junto al campo (además de cualquier aria-describedby que pase quien lo usa).
  const describedBy = cx(props['aria-describedby'], label && hint && hintId) || undefined
  const input = (
    <input
      {...props}
      aria-describedby={describedBy}
      className={cx(
        'w-full min-h-12 bg-surface-2 px-3.5 text-text placeholder:text-subtle shadow-[inset_0_0_0_1px_var(--color-border)]',
        'outline-none ring-0 transition focus:bg-surface focus:shadow-[inset_0_0_0_1px_var(--color-accent),var(--glow)]',
        className,
      )}
    />
  )
  if (!label) return input
  return (
    <label className="flex flex-col gap-1.5">
      <span className="hud px-1 text-[11px] text-muted">{label}</span>
      {input}
      {hint && (
        <span id={hintId} className="px-1 text-xs text-subtle">
          {hint}
        </span>
      )}
    </label>
  )
}

/** Etiqueta + contenido arbitrario, con el mismo estilo que Input. */
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="hud px-1 text-[11px] text-muted">{label}</span>
      {children}
      {hint && <span className="px-1 text-xs text-subtle">{hint}</span>}
    </div>
  )
}

/** Control segmentado estilo iOS. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  className,
  cols,
}: {
  value: T
  options: readonly { value: T; label: ReactNode }[]
  onChange: (v: T) => void
  label?: string
  className?: string
  /** Opciones por fila (rejilla). Sin él, todas en una fila: con etiquetas largas en móvil no caben. */
  cols?: number
}) {
  // Teclado como un radiogroup nativo: flechas / Inicio / Fin mueven la selección y solo la opción
  // activa entra en el orden de tabulación.
  const selected = options.findIndex((o) => o.value === value)
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const last = options.length - 1
    let next = -1
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = selected >= last ? 0 : selected + 1
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = selected <= 0 ? last : selected - 1
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = last
    if (next < 0 || !options[next]) return
    e.preventDefault()
    if (next !== selected) onChange(options[next].value)
    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus()
  }
  // La marca de la opción activa es una sola pieza que se desliza de una a otra: se ve de dónde vienes. Se mide el
  // botón (los anchos no son iguales con etiquetas largas, y con `cols` también cambia de fila).
  const boxRef = useRef<HTMLDivElement>(null)
  const [thumb, setThumb] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box) return
    const measure = () => {
      const b = box.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')
      const next = b && b.offsetWidth ? { x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight } : null
      setThumb((t) => (t && next && t.x === next.x && t.y === next.y && t.w === next.w && t.h === next.h ? t : next))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(box)
    return () => ro.disconnect()
  }, [value, options])
  return (
    <div
      ref={boxRef}
      className={cx('relative flex gap-1 bg-surface-2 p-1 shadow-[inset_0_0_0_1px_var(--color-border)]', className)}
      // Estilo en línea: una clase «grid» competiría con «flex» según el orden de la hoja.
      style={cols ? { display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` } : undefined}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      {thumb && (
        <span
          aria-hidden
          className="seg-thumb cut-sm edge-on"
          style={{ width: thumb.w, height: thumb.h, transform: `translate3d(${thumb.x}px, ${thumb.y}px, 0)` }}
        />
      )}
      {options.map((o, i) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on || (selected < 0 && i === 0) ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={cx(
              'relative min-h-9 flex-1 px-2 font-mono text-[12px] font-semibold uppercase tracking-wider transition',
              on ? 'text-accent' : 'text-muted hover:text-text',
              // Hasta medir (primer pintado) la marca la lleva el propio botón.
              on && !thumb && 'cut-sm edge-on bg-[color-mix(in_srgb,var(--color-accent)_16%,transparent)]',
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

/** Interruptor accesible. */
export function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        // before:-inset-y-2 → zona táctil de 44 px de alto sin cambiar el dibujo (28 px).
        "relative h-[28px] w-[50px] shrink-0 transition-colors duration-200 disabled:opacity-40 before:absolute before:inset-x-0 before:-inset-y-2 before:content-['']",
        checked
          ? 'edge-on bg-[color-mix(in_srgb,var(--color-accent)_22%,transparent)]'
          : 'bg-surface-2 shadow-[inset_0_0_0_1px_var(--color-border)]',
      )}
    >
      <span
        className={cx(
          'absolute top-[4px] left-[4px] h-[20px] w-[20px] transition-transform duration-200',
          checked ? 'translate-x-[22px] bg-accent' : 'bg-subtle',
        )}
      />
    </button>
  )
}

/**
 * Grupo de filas tipo lista de Ajustes de iOS. `className` (sección) y `bodyClassName` (caja de filas) son
 * opcionales: sirven, p. ej., para repartir las filas en rejilla cuando el grupo es ancho en escritorio.
 */
export function Group({
  title,
  footer,
  className,
  bodyClassName,
  children,
}: {
  title?: string
  footer?: ReactNode
  className?: string
  bodyClassName?: string
  children: ReactNode
}) {
  return (
    <section className={cx('flex flex-col gap-1.5', className)}>
      {title && (
        <h2 className="hud px-1 text-[11px] text-muted">
          <span className="text-accent">//</span> {title}
        </h2>
      )}
      <div className={cx('panel cut divide-y divide-border overflow-hidden', bodyClassName)}>{children}</div>
      {footer && <div className="px-1 text-[13px] leading-snug text-muted">{footer}</div>}
    </section>
  )
}

/** Fila dentro de un Group. Con onClick se vuelve botón (con chevron si `chevron`). */
export function Row({
  icon,
  label,
  detail,
  trailing,
  onClick,
  chevron,
  destructive,
  disabled,
}: {
  icon?: ReactNode
  label: ReactNode
  detail?: ReactNode
  trailing?: ReactNode
  onClick?: () => void
  chevron?: boolean
  destructive?: boolean
  disabled?: boolean
}) {
  const content = (
    <>
      {icon && <span className="shrink-0">{icon}</span>}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cx('truncate text-[15px]', destructive ? 'text-danger' : 'text-text')}>{label}</span>
        {detail && <span className="truncate text-[13px] text-muted">{detail}</span>}
      </span>
      {trailing}
      {chevron && <ChevronRight size={18} className="shrink-0 text-subtle" aria-hidden />}
    </>
  )
  const base = 'flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left'
  if (!onClick) return <div className={base}>{content}</div>
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={cx(base, 'press hover:bg-surface-2/60 active:bg-surface-2 disabled:opacity-40')}>
      {content}
    </button>
  )
}

/**
 * Controles de `root` a los que se llega con Tab, en orden: fuera los deshabilitados, los de tabIndex −1
 * (radios no elegidos de Segmented) y los ocultos. Sin maquetación (jsdom: ni el propio `root` tiene cajas)
 * no se puede saber qué está oculto y cuentan todos.
 */
function tabbables(root: HTMLElement): HTMLElement[] {
  const laidOut = root.getClientRects().length > 0
  return [...root.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, summary, [tabindex]')].filter(
    (el) => el.tabIndex >= 0 && !el.matches(':disabled') && (!laidOut || el.getClientRects().length > 0),
  )
}

/**
 * Campos de fecha y hora: en escritorio tienen varias paradas de Tab internas (día, mes, año, hora, selector)
 * y en todas `activeElement` es el propio input, así que desde fuera no se sabe si este Tab sale del campo.
 */
const MULTI_STOP = 'input[type="date"], input[type="time"], input[type="datetime-local"], input[type="month"], input[type="week"]'

/** Lleva el foco al primer tabulable de la hoja (o al último); sin ninguno, al propio panel. */
function focusEdge(panel: HTMLElement, last: boolean) {
  const items = tabbables(panel)
  ;(items[last ? items.length - 1 : 0] ?? panel).focus({ preventScroll: items.length === 0 })
}

/**
 * El contenido de la hoja, si desborda y no tiene controles dentro, tiene que ser una parada de Tab: el foco
 * está en el panel o en «Cerrar», fuera de él, y sin esa parada quien solo usa teclado no puede desplazarlo.
 * Firefox y Chrome 130+ ya lo hacen solos; con tabIndex explícito vale en todos y además admite focus().
 */
function syncScrollStop(scroller: HTMLElement | null) {
  if (!scroller) return
  if (scroller.scrollHeight > scroller.clientHeight && !tabbables(scroller).length) scroller.tabIndex = 0
  else scroller.removeAttribute('tabindex')
}

/** Hojas abiertas, de abajo arriba: Escape cierra solo la de encima y el scroll se libera con la última. */
const openSheets: object[] = []
let scrollerPrevOverflow: string | null = null

/**
 * Salida de una hoja. Quien la abre la desmonta de golpe (a veces con sus datos), así que no hay nada que animar en
 * React: se deja un instante una copia inerte del último dibujo, que baja (o se desvanece, en escritorio) y se borra.
 */
function playSheetExit(root: HTMLElement, scrollTop: number, dragged: number) {
  if (!scrambleAnimates() || typeof root.animate !== 'function') return
  const ghost = root.cloneNode(true) as HTMLElement
  for (const a of ['role', 'aria-modal', 'aria-label']) ghost.removeAttribute(a)
  ghost.setAttribute('aria-hidden', 'true')
  ghost.inert = true
  ghost.style.pointerEvents = 'none'
  ghost.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'))
  const [back, panel] = [ghost.querySelector<HTMLElement>('[data-sheet-back]'), ghost.querySelector<HTMLElement>('.sheet-panel')]
  if (!back || !panel) return
  back.classList.remove('animate-fade-in')
  panel.classList.remove('animate-sheet-in')
  document.body.append(ghost)
  const body = ghost.querySelector('[data-sheet-body]')
  if (body) body.scrollTop = scrollTop
  const desktop = window.innerWidth >= 1024
  const opts: KeyframeAnimationOptions = { duration: desktop ? 140 : 210, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }
  back.animate({ opacity: [1, 0] }, opts)
  panel.animate(
    desktop
      ? { opacity: [1, 0], transform: ['none', 'translateY(8px) scale(0.985)'] }
      : { transform: [`translateY(${dragged}px)`, 'translateY(100%)'] },
    opts,
  )
  // Con temporizador y no con `finished`: en una pestaña oculta la animación puede no terminar nunca.
  window.setTimeout(() => ghost.remove(), Number(opts.duration) + 20)
}

/** Lo que hay que bajar la hoja con el dedo para cerrarla; con un gesto rápido basta menos. */
const DRAG_CLOSE_PX = 110

/**
 * Bottom sheet modal. Cierra con fondo, botón o Escape. Se pinta en un portal en <body>: dentro de
 * <main> (z-[1], contexto de apilamiento propio) la barra de pestañas quedaba por encima y se podía pulsar.
 */
export function Sheet({
  open,
  onClose,
  title,
  action,
  children,
}: {
  open: boolean
  onClose: () => void
  title?: string
  /** Acción a la derecha de la cabecera (p. ej. "Guardar"). */
  action?: ReactNode
  children: ReactNode
}) {
  useEffect(() => {
    if (!open) return
    playSfx('open')
    return () => playSfx('close')
  }, [open])

  const rootRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const scrollTop = useRef(0)
  /** Arrastre de la cabecera hacia abajo (móvil): `dy` es lo que ha bajado la hoja. */
  const drag = useRef<{ y: number; t: number; dy: number } | null>(null)
  const dropped = useRef(0)

  // Efecto pasivo: al limpiarse, React ya ha quitado la hoja. Si sigue puesta (StrictMode repite efectos) no se cierra nada.
  useEffect(() => {
    const root = rootRef.current
    if (!open || !root) return
    scrollTop.current = 0
    dropped.current = 0
    return () => {
      if (!root.isConnected) playSheetExit(root, scrollTop.current, dropped.current)
    }
  }, [open])

  const onDragStart = (e: ReactPointerEvent) => {
    if (e.pointerType === 'mouse' || (e.target as Element).closest('button, a, input, select')) return
    drag.current = { y: e.clientY, t: e.timeStamp, dy: 0 }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const onDragMove = (e: ReactPointerEvent) => {
    const d = drag.current
    if (!d || !panelRef.current) return
    d.dy = Math.max(0, e.clientY - d.y)
    panelRef.current.style.transform = d.dy ? `translateY(${d.dy}px)` : ''
  }
  const onDragEnd = (e: ReactPointerEvent) => {
    const d = drag.current
    drag.current = null
    const panel = panelRef.current
    if (!d || !panel || !d.dy) return
    const fast = d.dy > 24 && d.dy / Math.max(1, e.timeStamp - d.t) > 0.6
    if (e.type === 'pointerup' && (d.dy > DRAG_CLOSE_PX || fast)) {
      dropped.current = d.dy
      onClose()
    }
    // Vuelve a su sitio: porque no llegó, o porque quien la abrió no la cierra (p. ej. pide confirmar).
    panel.style.transform = ''
    if (!reducedMotion()) panel.animate?.({ transform: [`translateY(${d.dy}px)`, 'none'] }, { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' })
  }
  // Evento estable: un onClose en línea del padre no vuelve a ejecutar el efecto (ni el bloqueo de scroll).
  const close = useEffectEvent(() => onClose())

  useEffect(() => {
    if (!open) return
    const token = {}
    openSheets.push(token)
    // Con hojas apiladas, Escape cierra solo la de encima (y solo ella retiene el foco).
    const onKey = (e: KeyboardEvent) => {
      if (openSheets[openSheets.length - 1] !== token) return
      if (e.key === 'Escape') return close()
      if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey) return
      // aria-modal: Tab y Mayús+Tab dan la vuelta dentro de la hoja en vez de salir a la página de detrás.
      const panel = panelRef.current
      if (!panel) return
      syncScrollStop(scrollRef.current)
      const items = tabbables(panel)
      const edge = items[e.shiftKey ? 0 : items.length - 1]
      const active = document.activeElement
      // Desde un campo de fecha u hora en el borde se deja pasar: el Tab puede quedarse dentro del campo y,
      // si sale, cae en el centinela de ese lado, que cierra la vuelta.
      const leaving = active === edge && !edge.matches(MULTI_STOP)
      if (!items.length || !panel.contains(active) || (e.shiftKey && active === panel) || leaving) {
        e.preventDefault()
        focusEdge(panel, e.shiftKey)
      }
    }
    window.addEventListener('keydown', onKey)
    // El scroll de la app vive en <main id="app-scroll">, no en body: se bloquea ese (una vez, con la primera hoja).
    const scroller = document.getElementById('app-scroll')
    if (scroller && openSheets.length === 1) {
      scrollerPrevOverflow = scroller.style.overflow
      scroller.style.overflow = 'hidden'
    }
    // Foco dentro del diálogo (salvo que un campo con autoFocus ya lo tenga) y de vuelta al cerrar.
    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const panel = panelRef.current
    if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true })
    return () => {
      window.removeEventListener('keydown', onKey)
      const i = openSheets.indexOf(token)
      if (i >= 0) openSheets.splice(i, 1)
      if (scroller && openSheets.length === 0) {
        scroller.style.overflow = scrollerPrevOverflow ?? ''
        scrollerPrevOverflow = null
      }
      if (prevFocus && prevFocus !== document.body && prevFocus.isConnected) prevFocus.focus({ preventScroll: true })
    }
  }, [open])

  if (!open || typeof document === 'undefined') return null
  return createPortal(
    <div ref={rootRef} className="fixed inset-0 z-50 flex flex-col justify-end lg:items-center lg:justify-center lg:p-8" role="dialog" aria-modal="true" aria-label={title}>
      <div aria-hidden data-sheet-back className="animate-fade-in absolute inset-0 bg-black/60 backdrop-blur-[2px]" onClick={onClose} />
      {/* Centinelas: lo que sale del panel con Tab sin pasar por onKey (campos de fecha y hora) da la vuelta aquí. */}
      <span tabIndex={0} data-sheet-guard className="absolute outline-none" onFocus={() => panelRef.current && focusEdge(panelRef.current, true)} />
      <div
        ref={panelRef}
        tabIndex={-1}
        className="sheet-panel animate-sheet-in cut-tr relative mx-auto flex max-h-[92dvh] w-full max-w-lg flex-col bg-bg pb-safe shadow-[inset_0_1px_0_var(--color-accent)] outline-none lg:max-h-[86dvh] lg:max-w-xl lg:pb-0"
      >
        <div
          className="shrink-0 touch-none lg:touch-auto"
          onPointerDown={onDragStart}
          onPointerMove={onDragMove}
          onPointerUp={onDragEnd}
          onPointerCancel={onDragEnd}
        >
        <div aria-hidden className="grabber mx-auto mt-2 lg:hidden" />
        <header className="flex min-h-12 items-center gap-2 px-4 pt-1 lg:px-6 lg:pt-3">
          <h2 className="hud min-w-0 flex-1 truncate text-[14px] text-text">
            <span aria-hidden className="text-accent">
              &gt;
            </span>{' '}
            {title}
          </h2>
          {action}
          <IconButton aria-label="Cerrar" onClick={onClose} className="h-8 w-8">
            <X size={16} strokeWidth={2.5} />
          </IconButton>
        </header>
        </div>
        <div ref={scrollRef} data-sheet-body onScroll={(e) => (scrollTop.current = e.currentTarget.scrollTop)} className="overflow-y-auto overscroll-contain px-4 pt-2 pb-6 lg:px-6">
          {children}
        </div>
      </div>
      <span tabIndex={0} data-sheet-guard className="absolute outline-none" onFocus={() => panelRef.current && focusEdge(panelRef.current, false)} />
    </div>,
    document.body,
  )
}

export function ProgressBar({ value, className, color }: { value: number; className?: string; color?: string }) {
  const pct = Math.max(0, Math.min(1, value)) * 100
  return (
    <div className={cx('h-1.5 w-full overflow-hidden bg-surface-2', className)}>
      <div
        className="h-full bg-accent transition-[width] duration-500 ease-[var(--ease-out-soft)]"
        style={{
          width: `${pct}%`,
          background: color,
          boxShadow: `0 0 8px ${color ?? 'var(--color-accent)'}`,
          maskImage: 'repeating-linear-gradient(90deg, #000 0 5px, transparent 5px 7px)',
          WebkitMaskImage: 'repeating-linear-gradient(90deg, #000 0 5px, transparent 5px 7px)',
        }}
      />
    </div>
  )
}

/** Anillo de progreso (SVG). */
export function ProgressRing({
  value,
  size = 44,
  stroke = 5,
  color,
  children,
  className,
}: {
  value: number
  size?: number
  stroke?: number
  color?: string
  children?: ReactNode
  className?: string
}) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const pct = Math.max(0, Math.min(1, value))
  return (
    <span className={cx('relative inline-flex shrink-0 items-center justify-center', className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--color-surface-2)"
          strokeWidth={stroke}
          strokeDasharray={`${c / 32 - 1.5} 1.5`}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color ?? 'var(--color-accent)'}
          strokeWidth={stroke}
          strokeLinecap="butt"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          style={{
            transition: 'stroke-dashoffset 500ms var(--ease-out-soft)',
            filter: `drop-shadow(0 0 4px ${color ?? 'var(--color-accent)'})`,
          }}
        />
      </svg>
      {children && <span className="absolute inset-0 flex items-center justify-center">{children}</span>}
    </span>
  )
}

/** Cabecera grande + contenido de cada página. */
const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&@$/<>[]=+*'

function reducedMotion(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.motion === 'reduced'
}

function scrambleAnimates(): boolean {
  return import.meta.env.MODE !== 'test' && !reducedMotion()
}

/** `fixed` primeros caracteres reales; el resto, glifos al azar (los espacios se respetan). */
function scrambled(text: string, fixed: number): string {
  let out = text.slice(0, Math.max(0, fixed))
  for (let i = Math.max(0, fixed); i < text.length; i++) {
    out += text[i] === ' ' ? ' ' : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]
  }
  return out
}

/**
 * Texto que se "descifra" al montarse: los caracteres giran entre glifos aleatorios y se fijan de
 * izquierda a derecha (~500 ms). Pasos con temporizador fijo (no rAF): en Safari iOS rAF puede ir a
 * 30 fps, con marcas de tiempo anteriores al arranque, o pausarse; así el efecto se ve igual en todos.
 * Arranca ya cifrado (sin parpadeo del texto final). Tests / movimiento reducido: texto tal cual.
 */
export function ScrambleText({ text }: { text: string }) {
  const [animates] = useState(scrambleAnimates)
  const [shown, setShown] = useState(() => (animates ? scrambled(text, 0) : text))
  // Texto nuevo: vuelve a arrancar cifrado en este mismo render, sin un frame con el texto anterior.
  const [prevText, setPrevText] = useState(text)
  if (prevText !== text) {
    setPrevText(text)
    setShown(animates ? scrambled(text, 0) : text)
  }
  useEffect(() => {
    if (!animates) return
    const steps = Math.max(8, Math.min(16, text.length + 4))
    let step = 0
    const id = window.setInterval(() => {
      step++
      const fixed = Math.floor((step / steps) * text.length)
      if (step >= steps) {
        window.clearInterval(id)
        setShown(text)
      } else {
        setShown(scrambled(text, fixed))
      }
    }, 34)
    return () => window.clearInterval(id)
  }, [text, animates])
  return <>{animates ? shown : text}</>
}

/** Ancho de página en escritorio: `wide` para tableros a varias columnas, `medium` para listas y formularios. */
type PageWidth = 'wide' | 'medium'
const PAGE_WIDTH: Record<PageWidth, string> = { wide: 'lg:max-w-[1200px]', medium: 'lg:max-w-[880px]' }

export function Page({
  title,
  subtitle,
  action,
  width = 'wide',
  children,
}: {
  title: string
  subtitle?: ReactNode
  action?: ReactNode
  /** Solo escritorio (≥1024 px). En móvil todas las páginas miden lo mismo. */
  width?: PageWidth
  children: ReactNode
}) {
  return (
    <div className={cx('mx-auto w-full max-w-lg px-4 pt-safe lg:px-10', PAGE_WIDTH[width])}>
      <header className="flex items-end justify-between gap-3 pt-8 pb-4 lg:pt-10 lg:pb-5">
        <div className="min-w-0">
          {subtitle && (
            // pr-11: el subtítulo nunca pasa por debajo del chip de Ajustes (absoluto arriba a la derecha).
            <p className="hud pr-11 text-[11px] text-muted lg:pr-0">
              <span className="text-accent">SYS://</span> {subtitle}
            </p>
          )}
          <h1 aria-label={title} className="font-display text-[32px] leading-tight font-bold uppercase tracking-[0.04em] lg:text-[40px]">
            <span aria-hidden className="title-glitch">
              <ScrambleText text={title} />
            </span>
            <span className="cursor" aria-hidden />
          </h1>
        </div>
        {action && <div className="flex shrink-0 items-center gap-2 pb-1">{action}</div>}
      </header>
      <div aria-hidden className="hdr-rule mb-5 lg:mb-7" />
      {children}
    </div>
  )
}

type ColumnsLayout = 'main-side' | 'side-main' | 'halves' | 'thirds'
const COLUMNS: Record<ColumnsLayout, string> = {
  // Proporcional: a 1024 px la columna lateral no se come a la principal; a 1440 px ninguna se estira de más.
  'main-side': 'lg:grid-cols-[minmax(0,1.45fr)_minmax(300px,1fr)]',
  'side-main': 'lg:grid-cols-[minmax(300px,1fr)_minmax(0,1.45fr)]',
  halves: 'lg:grid-cols-2',
  // Tres columnas solo con sitio (≥1280 px); entre medias, dos (la tercera baja bajo la primera).
  thirds: 'lg:grid-cols-2 xl:grid-cols-3',
}

/**
 * Reparto en columnas solo en escritorio (≥1024 px). En móvil es un bloque normal: las `<Column>` se
 * apilan en el orden del código, así que el móvil no cambia. Cada columna es un trozo contiguo de lo
 * que en móvil va seguido (izquierda = lo de arriba, derecha = lo de abajo).
 */
export function Columns({ layout = 'halves', className, children }: { layout?: ColumnsLayout; className?: string; children: ReactNode }) {
  return <div className={cx('lg:grid lg:items-start lg:gap-x-8', COLUMNS[layout], className)}>{children}</div>
}

/** Una columna de `<Columns>`. `sticky`: se queda a la vista al hacer scroll (paneles de resumen). */
export function Column({ sticky, span, className, children }: { sticky?: boolean; span?: 2 | 3; className?: string; children: ReactNode }) {
  return (
    <div className={cx('min-w-0', sticky && 'lg:sticky lg:top-6', span === 2 && 'lg:col-span-2', span === 3 && 'lg:col-span-3', className)}>
      {children}
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  hint,
  action,
}: {
  icon?: ReactNode
  title: string
  hint?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
      {icon && <div className="panel cut-sm mb-2 flex h-14 w-14 items-center justify-center text-accent">{icon}</div>}
      <p className="hud text-[14px]">{title}</p>
      {hint && <p className="max-w-xs text-[15px] text-muted">{hint}</p>}
      {action && <div className="mt-4 w-full">{action}</div>}
    </div>
  )
}
