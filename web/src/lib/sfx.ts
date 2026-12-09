/**
 * Efectos de sonido de la interfaz, estilo menú de terminal futurista. Todo sintetizado con Web Audio
 * (sin archivos). Comparte contexto con el sonido ambiente (lib/ambient.ts). Los efectos desbloquean el
 * audio en modo 'sfx' (sesión iOS "ambient"): se mezclan con la música del usuario, no la cortan.
 *
 * Enganche global (installSfx): sin tocar cada botón.
 *  - Pulsar cualquier control → «tick».
 *  - Arrastrar el dedo (o el ratón) por encima de controles → «hover» al pasar de uno a otro.
 *  - Botones primarios / submit / data-sfx="confirm" → «confirm» al soltar (Button lo marca por variante).
 *  - Botones de peligro / data-sfx="deny" → «deny».
 *  - Interruptores (role=switch / checkbox) → «on» / «off».
 *  - Barra de pestañas → «nav».
 *  - Hojas (Sheet) → «open» / «close» (desde el componente).
 *  - Completar algo → «success» (desde quien lo completa, p. ej. un hábito).
 */
import { currentAudio, scheduleIdleSuspend, sfxEnabled, unlockAudio } from './ambient'

export type Sfx = 'tick' | 'hover' | 'confirm' | 'deny' | 'on' | 'off' | 'nav' | 'open' | 'close' | 'success'

const VOLUME = 0.32

type Tone = { f: number; to?: number; at: number; dur: number; type?: OscillatorType; gain?: number }

const SOUNDS: Record<Exclude<Sfx, 'nav'>, Tone[]> = {
  tick: [{ f: 2100, at: 0, dur: 0.028, type: 'square', gain: 0.35 }],
  hover: [{ f: 1500, at: 0, dur: 0.018, type: 'sine', gain: 0.22 }],
  confirm: [
    { f: 880, at: 0, dur: 0.06, type: 'triangle', gain: 0.7 },
    { f: 1318.5, at: 0.065, dur: 0.11, type: 'triangle', gain: 0.7 },
  ],
  deny: [
    { f: 520, at: 0, dur: 0.07, type: 'square', gain: 0.35 },
    { f: 330, at: 0.075, dur: 0.12, type: 'square', gain: 0.35 },
  ],
  on: [{ f: 900, to: 1800, at: 0, dur: 0.07, type: 'sine', gain: 0.6 }],
  off: [{ f: 1500, to: 700, at: 0, dur: 0.07, type: 'sine', gain: 0.5 }],
  open: [{ f: 300, to: 1400, at: 0, dur: 0.16, type: 'sawtooth', gain: 0.18 }],
  close: [{ f: 1200, to: 260, at: 0, dur: 0.14, type: 'sawtooth', gain: 0.16 }],
  success: [
    { f: 1046.5, at: 0, dur: 0.07, type: 'triangle', gain: 0.6 },
    { f: 1318.5, at: 0.07, dur: 0.07, type: 'triangle', gain: 0.6 },
    { f: 1568, at: 0.14, dur: 0.16, type: 'triangle', gain: 0.7 },
  ],
}

let lastAt = 0

export function playSfx(kind: Sfx): void {
  if (!sfxEnabled()) return
  const ctx = currentAudio() ?? unlockAudio()
  if (!ctx) return
  if (ctx.state !== 'running') {
    // El contexto se suspende tras unos segundos sin sonidos (así iOS no lo muestra como reproductor):
    // se reanuda y suena en cuanto vuelve. Los «hover» no merecen la espera.
    if (kind !== 'hover') void ctx.resume().then(() => ctx.state === 'running' && render(ctx, kind), () => undefined)
    return
  }
  render(ctx, kind)
}

function render(ctx: AudioContext, kind: Sfx): void {
  scheduleIdleSuspend()
  const now = ctx.currentTime
  // Evita amontonar el mismo instante (p. ej. tick + confirm del mismo toque).
  if (kind === 'hover' && now - lastAt < 0.035) return
  lastAt = now

  const out = ctx.createGain()
  out.gain.value = VOLUME
  const hp = ctx.createBiquadFilter()
  hp.type = 'highpass'
  hp.frequency.value = 180
  hp.connect(out).connect(ctx.destination)

  if (kind === 'nav') {
    // Barrido de ruido + bip: cambio de pantalla.
    const len = Math.floor(ctx.sampleRate * 0.14)
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const d = buf.getChannelData(0)
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len)
    const src = ctx.createBufferSource()
    src.buffer = buf
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.Q.value = 2
    bp.frequency.setValueAtTime(800, now)
    bp.frequency.exponentialRampToValueAtTime(4000, now + 0.13)
    const g = ctx.createGain()
    g.gain.value = 0.35
    src.connect(bp).connect(g).connect(hp)
    src.start(now)
    tone(ctx, hp, { f: 1760, at: 0.05, dur: 0.05, type: 'square', gain: 0.25 }, now)
    return
  }
  for (const t of SOUNDS[kind]) tone(ctx, hp, t, now)
}

function tone(ctx: AudioContext, dest: AudioNode, t: Tone, now: number) {
  const start = now + t.at
  const o = ctx.createOscillator()
  o.type = t.type ?? 'sine'
  o.frequency.setValueAtTime(t.f, start)
  if (t.to) o.frequency.exponentialRampToValueAtTime(t.to, start + t.dur)
  const g = ctx.createGain()
  const peak = t.gain ?? 0.5
  g.gain.setValueAtTime(0.0001, start)
  g.gain.exponentialRampToValueAtTime(peak, start + 0.006)
  g.gain.exponentialRampToValueAtTime(0.0001, start + t.dur)
  o.connect(g).connect(dest)
  o.start(start)
  o.stop(start + t.dur + 0.02)
}

const INTERACTIVE =
  'button, a[href], [role="button"], [role="radio"], [role="switch"], [role="tab"], [role="checkbox"], input[type="checkbox"], input[type="radio"], select, summary'

export function controlAt(target: EventTarget | null): HTMLElement | null {
  const el = target instanceof Element ? (target.closest(INTERACTIVE) as HTMLElement | null) : null
  if (!el) return null
  if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') return null
  return el
}

/** Sonido de soltar/confirmar según el tipo de control (null = solo el tick del toque). */
export function releaseSound(el: HTMLElement): Sfx | null {
  const explicit = el.dataset.sfx as Sfx | 'none' | undefined
  if (explicit === 'none') return null
  if (explicit) return explicit
  const role = el.getAttribute('role')
  if (role === 'switch' || role === 'checkbox' || (el instanceof HTMLInputElement && el.type === 'checkbox')) {
    // Se lee después del click: ya refleja el estado nuevo.
    const on = el instanceof HTMLInputElement ? el.checked : el.getAttribute('aria-checked') === 'true'
    return on ? 'on' : 'off'
  }
  if (el.closest('nav') && el.tagName === 'A') return 'nav'
  if ((el as HTMLButtonElement).type === 'submit') return 'confirm'
  if (el.classList.contains('bg-accent')) return 'confirm' // Button variant primary
  if (el.classList.contains('text-danger')) return 'deny'
  return null
}

/** Engancha los sonidos a toda la app (una vez, al arrancar). */
export function installSfx(): () => void {
  if (typeof window === 'undefined') return () => {}
  let hovered: HTMLElement | null = null

  const onDown = (e: PointerEvent) => {
    const el = controlAt(e.target)
    hovered = el
    if (el && releaseSound(el) === null) playSfx('tick')
  }
  const onClick = (e: MouseEvent) => {
    const el = controlAt(e.target)
    if (!el) return
    // El click ya cambió el estado (aria-checked); se espera un frame a que React lo pinte.
    requestAnimationFrame(() => {
      const s = releaseSound(el)
      if (s) playSfx(s)
    })
  }
  const onTouchMove = (e: TouchEvent) => {
    const t = e.touches[0]
    if (!t) return
    const el = controlAt(document.elementFromPoint(t.clientX, t.clientY))
    if (el && el !== hovered) playSfx('hover')
    hovered = el
  }
  const onMouseOver = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    const el = controlAt(e.target)
    if (el && el !== hovered) playSfx('hover')
    hovered = el
  }

  document.addEventListener('pointerdown', onDown, { capture: true, passive: true })
  document.addEventListener('click', onClick, { capture: true })
  document.addEventListener('touchmove', onTouchMove, { capture: true, passive: true })
  document.addEventListener('pointerover', onMouseOver, { capture: true, passive: true })
  return () => {
    document.removeEventListener('pointerdown', onDown, { capture: true })
    document.removeEventListener('click', onClick, { capture: true })
    document.removeEventListener('touchmove', onTouchMove, { capture: true })
    document.removeEventListener('pointerover', onMouseOver, { capture: true })
  }
}
