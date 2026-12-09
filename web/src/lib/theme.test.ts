import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyAccent, applyMotion, applyTheme, motionReduced, readAccent, readMotion } from './theme'

function mockMatchMedia(matches: Record<string, boolean>) {
  vi.stubGlobal(
    'matchMedia',
    (q: string) => ({ matches: !!matches[q], media: q, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList,
  )
}

beforeEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.motion
  delete document.documentElement.dataset.theme
  delete document.documentElement.dataset.accent
})

afterEach(() => vi.unstubAllGlobals())

describe('motion', () => {
  it('por defecto anima siempre (y valores inválidos caen a full)', () => {
    expect(readMotion()).toBe('full')
    localStorage.setItem('lifedeck.motion', 'loquesea')
    expect(readMotion()).toBe('full')
  })

  it("'system' sigue Reducir movimiento del dispositivo", () => {
    mockMatchMedia({ '(prefers-reduced-motion: reduce)': true })
    applyMotion('system')
    expect(document.documentElement.dataset.motion).toBe('reduced')
    expect(motionReduced()).toBe(true)
    mockMatchMedia({})
    applyMotion('system')
    expect(document.documentElement.dataset.motion).toBe('full')
  })

  it("'reduced' y 'full' ignoran el sistema", () => {
    mockMatchMedia({ '(prefers-reduced-motion: reduce)': true })
    applyMotion('full')
    expect(motionReduced()).toBe(false)
    mockMatchMedia({})
    applyMotion('reduced')
    expect(motionReduced()).toBe(true)
  })
})

describe('accent', () => {
  it('cae a terminal con un valor guardado inválido', () => {
    localStorage.setItem('lifedeck.accent', 'rosa')
    expect(readAccent()).toBe('terminal')
    localStorage.setItem('lifedeck.accent', 'amber')
    expect(readAccent()).toBe('amber')
    applyAccent()
    expect(document.documentElement.dataset.accent).toBe('amber')
  })
})

describe('theme', () => {
  it('por defecto oscuro; system sigue el dispositivo y fija theme-color', () => {
    const meta = document.createElement('meta')
    meta.name = 'theme-color'
    meta.setAttribute('media', '(prefers-color-scheme: dark)')
    document.head.appendChild(meta)
    applyTheme()
    expect(document.documentElement.dataset.theme).toBe('dark')
    mockMatchMedia({ '(prefers-color-scheme: dark)': false })
    applyTheme('system')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(meta.getAttribute('content')).toBe('#eef1f5')
    expect(meta.hasAttribute('media')).toBe(false)
    meta.remove()
  })
})
