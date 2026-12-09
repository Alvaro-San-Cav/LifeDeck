import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { __resetAudioForTests, ambient, releaseAudio, scheduleIdleSuspend, setSfxEnabled, unlockAudio } from './ambient'

/** AudioContext mínimo: cuenta nodos creados, conectados y parados. */
class FakeParam {
  value = 0
  setTargetAtTime = vi.fn()
  cancelScheduledValues = vi.fn()
  setValueAtTime = vi.fn()
  exponentialRampToValueAtTime = vi.fn()
}
class FakeNode {
  gain = new FakeParam()
  frequency = new FakeParam()
  detune = new FakeParam()
  Q = new FakeParam()
  type = ''
  buffer: unknown = null
  loop = false
  connect = vi.fn((n: unknown) => n)
  disconnect = vi.fn()
  start = vi.fn()
  stop = vi.fn()
}
const created: FakeNode[] = []
class FakeCtx {
  state = 'running'
  currentTime = 0
  sampleRate = 100
  destination = {}
  resume = vi.fn(async () => undefined)
  suspend = vi.fn(async () => undefined)
  private node() {
    const n = new FakeNode()
    created.push(n)
    return n
  }
  createGain() {
    return this.node()
  }
  createOscillator() {
    return this.node()
  }
  createBiquadFilter() {
    return this.node()
  }
  createBufferSource() {
    return this.node()
  }
  createBuffer(_c: number, len: number) {
    const data = new Float32Array(len)
    return { getChannelData: () => data }
  }
}

class FakeAudio {
  static instances: FakeAudio[] = []
  loop = false
  volume = 1
  play = vi.fn(async () => undefined)
  pause = vi.fn()
  setAttribute = vi.fn()
  removeAttribute = vi.fn()
  load = vi.fn()
  constructor() {
    FakeAudio.instances.push(this)
  }
}

const session = { type: 'auto' }

beforeEach(async () => {
  vi.useFakeTimers()
  await ambient.stop()
  vi.runAllTimers()
  __resetAudioForTests()
  created.length = 0
  FakeAudio.instances = []
  session.type = 'auto'
  vi.stubGlobal('AudioContext', FakeCtx)
  vi.stubGlobal('Audio', FakeAudio)
  Object.defineProperty(navigator, 'audioSession', { value: session, configurable: true })
  localStorage.clear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('sesión de audio en iOS', () => {
  it('los efectos usan la sesión "ambient" (se mezclan con tu música) y no tocan el <audio> de fondo', () => {
    unlockAudio('sfx')
    expect(session.type).toBe('ambient')
    expect(FakeAudio.instances).toHaveLength(0)
  })

  it('solo el sonido ambiente pasa a "playback" con el <audio> en bucle', async () => {
    await ambient.start()
    expect(session.type).toBe('playback')
    expect(FakeAudio.instances).toHaveLength(1)
    expect(FakeAudio.instances[0].play).toHaveBeenCalled()
    // Un efecto mientras suena el ambiente no rebaja la sesión.
    unlockAudio('sfx')
    expect(session.type).toBe('playback')
  })

  it('apagar el ambiente con efectos activos vuelve a "ambient" y para el <audio>', async () => {
    await ambient.start()
    await ambient.stop()
    expect(session.type).toBe('ambient')
    expect(FakeAudio.instances[0].pause).toHaveBeenCalled()
  })

  it('apagar el ambiente sin efectos suelta la sesión y suspende el contexto', async () => {
    localStorage.setItem('lifedeck.sfx', '0')
    const ctx = unlockAudio('sfx') as unknown as FakeCtx
    await ambient.start()
    await ambient.stop()
    expect(session.type).toBe('ambient')
    vi.advanceTimersByTime(1300)
    expect(ctx.suspend).toHaveBeenCalled()
  })

  it('desmonta el grafo del ambiente tras el fundido', async () => {
    await ambient.start()
    const sources = created.filter((n) => n.start.mock.calls.length > 0)
    expect(sources.length).toBeGreaterThan(0)
    await ambient.stop()
    vi.advanceTimersByTime(1400)
    for (const s of sources) {
      expect(s.stop).toHaveBeenCalled()
      expect(s.disconnect).toHaveBeenCalled()
    }
  })

  it('volver a desbloquear cancela una suspensión pendiente', () => {
    const ctx = unlockAudio('sfx') as unknown as FakeCtx
    releaseAudio(false)
    unlockAudio('sfx')
    vi.advanceTimersByTime(2000)
    expect(ctx.suspend).not.toHaveBeenCalled()
  })

  it('desactivar los efectos sin ambiente suelta la sesión', () => {
    unlockAudio('sfx')
    setSfxEnabled(false)
    expect(session.type).toBe('ambient')
  })

  it('al soltar el ambiente quita la fuente del <audio> (si no, iOS lo muestra como reproductor)', async () => {
    await ambient.start()
    await ambient.stop()
    expect(FakeAudio.instances[0].removeAttribute).toHaveBeenCalledWith('src')
    expect(FakeAudio.instances[0].load).toHaveBeenCalled()
  })

  it('en segundo plano suspende el contexto al momento', () => {
    const ctx = unlockAudio('sfx') as unknown as FakeCtx
    releaseAudio(false, true)
    expect(ctx.suspend).toHaveBeenCalled()
  })

  it('sin sonidos unos segundos, los efectos suspenden el contexto', () => {
    const ctx = unlockAudio('sfx') as unknown as FakeCtx
    scheduleIdleSuspend(4000)
    vi.advanceTimersByTime(3900)
    expect(ctx.suspend).not.toHaveBeenCalled()
    vi.advanceTimersByTime(200)
    expect(ctx.suspend).toHaveBeenCalled()
  })
})
