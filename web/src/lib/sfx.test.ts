import { describe, expect, it } from 'vitest'
import { controlAt, releaseSound } from './sfx'

function html(markup: string): HTMLElement {
  const host = document.createElement('div')
  host.innerHTML = markup
  document.body.appendChild(host)
  return host.firstElementChild as HTMLElement
}

describe('controlAt', () => {
  it('sube hasta el control pulsable más cercano', () => {
    const btn = html('<button><span id="in">x</span></button>')
    expect(controlAt(btn.querySelector('#in'))).toBe(btn)
  })

  it('ignora controles deshabilitados y zonas no interactivas', () => {
    expect(controlAt(html('<button disabled>x</button>'))).toBeNull()
    expect(controlAt(html('<div role="button" aria-disabled="true">x</div>'))).toBeNull()
    expect(controlAt(html('<p>texto</p>'))).toBeNull()
    expect(controlAt(null)).toBeNull()
  })
})

describe('releaseSound', () => {
  it('respeta data-sfx explícito (y "none" lo silencia)', () => {
    expect(releaseSound(html('<button data-sfx="success">x</button>'))).toBe('success')
    expect(releaseSound(html('<button data-sfx="none" class="bg-accent">x</button>'))).toBeNull()
  })

  it('interruptores: on/off según el estado ya cambiado', () => {
    expect(releaseSound(html('<button role="switch" aria-checked="true"></button>'))).toBe('on')
    expect(releaseSound(html('<button role="switch" aria-checked="false"></button>'))).toBe('off')
    const cb = html('<input type="checkbox" />') as HTMLInputElement
    cb.checked = true
    expect(releaseSound(cb)).toBe('on')
    expect(releaseSound(html('<div role="checkbox" aria-checked="false"></div>'))).toBe('off')
  })

  it('enlaces de la barra de navegación → nav', () => {
    const nav = html('<nav><a href="/x">x</a></nav>')
    expect(releaseSound(nav.querySelector('a')!)).toBe('nav')
    expect(releaseSound(html('<a href="/x">x</a>'))).toBeNull()
  })

  it('submit y primarios → confirm; peligro → deny; el resto, solo tick', () => {
    expect(releaseSound(html('<button type="submit">x</button>'))).toBe('confirm')
    expect(releaseSound(html('<button type="button" class="bg-accent">x</button>'))).toBe('confirm')
    expect(releaseSound(html('<button type="button" class="text-danger">x</button>'))).toBe('deny')
    expect(releaseSound(html('<button type="button">x</button>'))).toBeNull()
  })
})
