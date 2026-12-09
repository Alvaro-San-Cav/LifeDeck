import { showTestNotification, TEST_NOTIFICATION } from './testNotification'

describe('showTestNotification', () => {
  const originalNotification = (window as { Notification?: unknown }).Notification
  const originalSW = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker')

  afterEach(() => {
    ;(window as { Notification?: unknown }).Notification = originalNotification
    if (originalSW) Object.defineProperty(navigator, 'serviceWorker', originalSW)
    else delete (navigator as { serviceWorker?: unknown }).serviceWorker
  })

  function setup(permission: NotificationPermission) {
    const showNotification = vi.fn().mockResolvedValue(undefined)
    ;(window as { Notification?: unknown }).Notification = { permission }
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { ready: Promise.resolve({ showNotification }) },
    })
    return showNotification
  }

  it('muestra la notificación vía el service worker', async () => {
    const show = setup('granted')
    await showTestNotification()
    expect(show).toHaveBeenCalledWith(TEST_NOTIFICATION.title, TEST_NOTIFICATION.options)
  })

  it('falla sin permiso', async () => {
    const show = setup('default')
    await expect(showTestNotification()).rejects.toThrow(/Activa/)
    expect(show).not.toHaveBeenCalled()
  })
})
