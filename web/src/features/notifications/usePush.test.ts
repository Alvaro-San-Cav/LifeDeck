import {
  derivePushStatus,
  PushError,
  pushErrorMessage,
  readBrowserEnv,
  urlBase64ToUint8Array,
  withTimeout,
  type BrowserEnv,
} from './usePush'

describe('urlBase64ToUint8Array', () => {
  it('decodifica base64url sin padding', () => {
    // "hello?>" en base64 = aGVsbG8/Pg== ; en base64url = aGVsbG8_Pg
    expect(Array.from(urlBase64ToUint8Array('aGVsbG8_Pg'))).toEqual([104, 101, 108, 108, 111, 63, 62])
  })

  it('maneja "-" y padding implícito', () => {
    // bytes [0xfb, 0xff] -> base64 "+/8=" -> base64url "-_8"
    expect(Array.from(urlBase64ToUint8Array('-_8'))).toEqual([0xfb, 0xff])
  })

  it('una clave VAPID pública da 65 bytes empezando por 0x04', () => {
    const raw = new Uint8Array(65)
    raw[0] = 4
    raw.fill(7, 1)
    const b64url = btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    const out = urlBase64ToUint8Array(b64url)
    expect(out.length).toBe(65)
    expect(out[0]).toBe(4)
    expect(out[64]).toBe(7)
  })
})

describe('derivePushStatus', () => {
  const base: BrowserEnv = { isIOS: false, standalone: false, supported: true, permission: 'default' }
  const opts = { vapidKey: 'KEY', subscribed: false }

  it('iOS sin instalar -> needs-install (aunque no haya Push API)', () => {
    expect(derivePushStatus({ ...base, isIOS: true, supported: false }, opts)).toBe('needs-install')
  })
  it('iOS instalada -> off', () => {
    expect(derivePushStatus({ ...base, isIOS: true, standalone: true }, opts)).toBe('off')
  })
  it('sin soporte -> unsupported', () => {
    expect(derivePushStatus({ ...base, supported: false }, opts)).toBe('unsupported')
  })
  it('denegado -> denied', () => {
    expect(derivePushStatus({ ...base, permission: 'denied' }, opts)).toBe('denied')
  })
  it('estado de suscripción desconocido -> loading', () => {
    expect(derivePushStatus(base, { ...opts, subscribed: null })).toBe('loading')
  })
  it('sin clave VAPID -> missing-config', () => {
    expect(derivePushStatus(base, { vapidKey: undefined, subscribed: false })).toBe('missing-config')
  })
  it('concedido y suscrito -> on', () => {
    expect(derivePushStatus({ ...base, permission: 'granted' }, { ...opts, subscribed: true })).toBe('on')
  })
  it('concedido pero sin suscripción -> off', () => {
    expect(derivePushStatus({ ...base, permission: 'granted' }, opts)).toBe('off')
  })
})

describe('readBrowserEnv', () => {
  function fakeWindow({
    ua = 'Mozilla/5.0 (Windows NT 10.0)',
    platform = 'Win32',
    touch = 0,
    standaloneMedia = false,
    navStandalone,
    push = true,
    permission = 'default' as NotificationPermission,
  }: {
    ua?: string
    platform?: string
    touch?: number
    standaloneMedia?: boolean
    navStandalone?: boolean
    push?: boolean
    permission?: NotificationPermission
  }) {
    const navigator: Record<string, unknown> = { userAgent: ua, platform, maxTouchPoints: touch }
    if (navStandalone !== undefined) navigator.standalone = navStandalone
    if (push) navigator.serviceWorker = {}
    const win: Record<string, unknown> = {
      navigator,
      matchMedia: (q: string) => ({ matches: q === '(display-mode: standalone)' && standaloneMedia }),
    }
    if (push) {
      win.PushManager = function PushManager() {}
      win.Notification = { permission }
    }
    return win as unknown as Window & typeof globalThis
  }

  it('iPhone en Safari', () => {
    const env = readBrowserEnv(
      fakeWindow({ ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', push: false, navStandalone: false }),
    )
    expect(env).toEqual({ isIOS: true, standalone: false, supported: false, permission: 'unsupported' })
  })

  it('iPhone instalada (navigator.standalone)', () => {
    const env = readBrowserEnv(
      fakeWindow({ ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', navStandalone: true }),
    )
    expect(env.isIOS).toBe(true)
    expect(env.standalone).toBe(true)
    expect(env.supported).toBe(true)
  })

  it('iPad con UA de Mac se detecta como iOS', () => {
    const env = readBrowserEnv(fakeWindow({ ua: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', touch: 5 }))
    expect(env.isIOS).toBe(true)
  })

  it('escritorio con display-mode standalone y permiso concedido', () => {
    const env = readBrowserEnv(fakeWindow({ standaloneMedia: true, permission: 'granted' }))
    expect(env).toEqual({ isIOS: false, standalone: true, supported: true, permission: 'granted' })
  })
})

describe('pushErrorMessage', () => {
  it('respeta el mensaje de un PushError', () => {
    expect(pushErrorMessage(new PushError('Activa primero los avisos.'), 'genérico')).toBe('Activa primero los avisos.')
  })
  it('sustituye errores del navegador o de Supabase (en inglés) por el genérico', () => {
    expect(pushErrorMessage(new DOMException('Registration failed - permission denied', 'NotAllowedError'), 'genérico')).toBe(
      'genérico',
    )
    expect(pushErrorMessage({ message: 'duplicate key value violates unique constraint' }, 'genérico')).toBe('genérico')
    expect(pushErrorMessage(undefined, 'genérico')).toBe('genérico')
  })
  it('sin red lo dice', () => {
    expect(pushErrorMessage(new TypeError('Failed to fetch'), 'genérico')).toMatch(/No hay conexión/)
  })
})

describe('withTimeout', () => {
  it('rechaza con PushError (mensaje visible) al vencer el plazo', async () => {
    vi.useFakeTimers()
    try {
      const p = withTimeout(new Promise(() => {}), 100, 'Tarda demasiado.')
      vi.advanceTimersByTime(100)
      await expect(p).rejects.toBeInstanceOf(PushError)
      await expect(p).rejects.toThrow('Tarda demasiado.')
    } finally {
      vi.useRealTimers()
    }
  })
  it('deja pasar el valor si llega a tiempo', async () => {
    await expect(withTimeout(Promise.resolve(7), 100, 'x')).resolves.toBe(7)
  })
})
