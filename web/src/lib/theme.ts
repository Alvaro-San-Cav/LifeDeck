import { useEffect, useState } from 'react'

export type ThemePref = 'system' | 'light' | 'dark'
/** Color de acento de la interfaz. Verde terminal por defecto. */
export type AccentPref = 'terminal' | 'amber' | 'cyan' | 'magenta'

/**
 * Animaciones: 'full' = siempre (por defecto: la app es muy visual), 'system' = sigue «Reducir
 * movimiento» del dispositivo, 'reduced' = mínimas. Se aplica en <html data-motion="full|reduced">
 * y el CSS/JS miran ese atributo (no la media query directamente).
 */
export type MotionPref = 'full' | 'system' | 'reduced'

const KEY = 'lifedeck.theme'
const MOTION_KEY = 'lifedeck.motion'
const ACCENT_KEY = 'lifedeck.accent'
const BG = { light: '#eef1f5', dark: '#07080c' } as const

export const ACCENTS: readonly { value: AccentPref; label: string; hex: string }[] = [
  { value: 'terminal', label: 'Terminal', hex: '#33ff66' },
  { value: 'amber', label: 'Amarillo', hex: '#fcee0a' },
  { value: 'cyan', label: 'Cian', hex: '#00f0ff' },
  { value: 'magenta', label: 'Magenta', hex: '#ff2a6d' },
]

function store(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function save(key: string, v: string): void {
  try {
    localStorage.setItem(key, v)
  } catch {
    /* modo privado: sólo esta sesión */
  }
}

function read(): ThemePref {
  const v = store(KEY)
  // Por defecto oscuro: la estética cyberpunk está pensada para fondo negro.
  return v === 'light' || v === 'system' ? v : 'dark'
}

export function readAccent(): AccentPref {
  const v = store(ACCENT_KEY)
  return ACCENTS.some((a) => a.value === v) ? (v as AccentPref) : 'terminal'
}

function systemDark(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches
}

/** Aplica el tema efectivo a <html data-theme> y al color de la barra de estado. */
export function applyTheme(pref: ThemePref = read()): void {
  const effective = pref === 'system' ? (systemDark() ? 'dark' : 'light') : pref
  document.documentElement.dataset.theme = effective
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    m.setAttribute('content', BG[effective])
    m.removeAttribute('media')
  })
}

export function applyAccent(accent: AccentPref = readAccent()): void {
  document.documentElement.dataset.accent = accent
}

export function readMotion(): MotionPref {
  const v = store(MOTION_KEY)
  return v === 'system' || v === 'reduced' ? v : 'full'
}

/** ¿El dispositivo pide reducir movimiento? (iOS: Accesibilidad › Movimiento › Reducir movimiento). */
export function systemReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function applyMotion(pref: MotionPref = readMotion()): void {
  const reduced = pref === 'reduced' || (pref === 'system' && systemReducedMotion())
  document.documentElement.dataset.motion = reduced ? 'reduced' : 'full'
}

/** Animaciones reducidas ahora mismo (según el ajuste de la app). */
export function motionReduced(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.motion === 'reduced'
}

let systemListeners = false

/** Llamar una vez al arrancar: aplica el tema y sigue los cambios del sistema. */
export function initTheme(): void {
  applyTheme()
  applyAccent()
  applyMotion()
  // Idempotente: una segunda llamada (HMR, StrictMode) no duplica los oyentes.
  if (!systemListeners && typeof matchMedia === 'function') {
    systemListeners = true
    matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyTheme())
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', () => applyMotion())
  }
}

export function useMotionPref(): [MotionPref, (p: MotionPref) => void] {
  const [pref, setPref] = useState<MotionPref>(readMotion)
  useEffect(() => {
    save(MOTION_KEY, pref)
    applyMotion(pref)
  }, [pref])
  return [pref, setPref]
}

export function useThemePref(): [ThemePref, (p: ThemePref) => void] {
  const [pref, setPref] = useState<ThemePref>(read)
  useEffect(() => {
    save(KEY, pref)
    applyTheme(pref)
  }, [pref])
  return [pref, setPref]
}

export function useAccentPref(): [AccentPref, (a: AccentPref) => void] {
  const [accent, setAccent] = useState<AccentPref>(readAccent)
  useEffect(() => {
    save(ACCENT_KEY, accent)
    applyAccent(accent)
  }, [accent])
  return [accent, setAccent]
}
