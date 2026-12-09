import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CaptureBar } from './CaptureBar'

let configured: boolean | undefined
vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: {} }))
vi.mock('./api', () => ({
  useCaptureConfigured: () => ({ data: configured === undefined ? undefined : { configured, transcribe: false } }),
  transcribe: vi.fn(),
  useInterpret: () => ({ isPending: false, isError: false, mutate: vi.fn(), reset: vi.fn() }),
  captureErrorText: () => '',
  MAX_CAPTURE: 2000,
}))

describe('CaptureBar', () => {
  it('no aparece sin clave en el servidor (ni mientras se comprueba)', () => {
    for (const c of [undefined, false]) {
      configured = c
      const { container, unmount } = render(<CaptureBar today="2026-12-01" />)
      expect(container).toBeEmptyDOMElement()
      unmount()
    }
  })

  it('aparece con la clave configurada', () => {
    configured = true
    render(<CaptureBar today="2026-12-01" />)
    expect(screen.getByRole('textbox', { name: 'Captura rápida' })).toBeInTheDocument()
  })
})

describe('dictado', () => {
  it('explica el error del micro (y calla al cancelar)', async () => {
    const { dictationErrorText } = await import('./voice')
    expect(dictationErrorText('not-allowed')).toMatch(/permiso/)
    expect(dictationErrorText('service-not-allowed')).toMatch(/teclado/)
    expect(dictationErrorText('aborted')).toBeNull()
  })

  it('enseña el error si el micro falla al empezar', async () => {
    const { fireEvent } = await import('@testing-library/react')
    let rec: { onerror: ((e: { error: string }) => void) | null } | null = null
    ;(globalThis as Record<string, unknown>).webkitSpeechRecognition = class {
      onerror = null
      onresult = null
      onend = null
      constructor() {
        rec = this as never
      }
      start() {}
      stop() {}
    }
    configured = true
    render(<CaptureBar today="2026-12-01" />)
    fireEvent.click(screen.getByRole('button', { name: 'Dictar' }))
    const { act } = await import('@testing-library/react')
    act(() => rec!.onerror!({ error: 'not-allowed' }))
    expect(screen.getByRole('alert')).toHaveTextContent('permiso')
    delete (globalThis as Record<string, unknown>).webkitSpeechRecognition
  })
})

describe('nota de voz', () => {
  it('elige el formato que sabe grabar el navegador', async () => {
    const { recordMime } = await import('./voice')
    expect(recordMime((m) => m === 'audio/mp4')).toBe('audio/mp4')
    expect(recordMime((m) => m.startsWith('audio/webm'))).toBe('audio/webm;codecs=opus')
    expect(recordMime(() => false)).toBeNull()
  })
})

describe('dictado roto en la app instalada del iPhone', () => {
  it('solo en iOS y desde la pantalla de inicio', async () => {
    const { brokenWebDictation } = await import('./voice')
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15'
    expect(brokenWebDictation({ userAgent: iphone, standalone: true }, false)).toBe(true)
    expect(brokenWebDictation({ userAgent: iphone }, true)).toBe(true)
    expect(brokenWebDictation({ userAgent: iphone }, false)).toBe(false)
    expect(brokenWebDictation({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 }, true)).toBe(true)
    expect(brokenWebDictation({ userAgent: 'Mozilla/5.0 (Linux; Android 15) Chrome/140' }, true)).toBe(false)
  })
})
