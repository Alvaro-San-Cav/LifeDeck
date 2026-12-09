/**
 * Sonido ambiente de la interfaz (estilo menú cyberpunk), generado en el momento con Web Audio:
 * sin archivos ni música de terceros.
 *
 *  - Drone: dos sierras graves desafinadas + un seno sub, por un paso bajo que "respira" con un LFO lento.
 *  - Zumbido: ruido filtrado muy bajo (como un monitor / ventilador).
 *  - Pulso: un latido grave cada ~4 s.
 *  - Bips: tonos cortos de terminal al azar cada 6-14 s.
 *
 * iOS/Safari solo deja sonar audio tras un toque del usuario: `start()` debe llamarse desde un gesto
 * (el componente AmbientSound lo engancha al primer toque). Se pausa al pasar la app a segundo plano.
 */

const KEY = 'lifedeck.ambient'
const SFX_KEY = 'lifedeck.sfx'

/** Efectos de interfaz (por defecto activados). */
export function sfxEnabled(): boolean {
  try {
    return localStorage.getItem(SFX_KEY) !== '0'
  } catch {
    return true
  }
}

export function setSfxEnabled(on: boolean): void {
  try {
    localStorage.setItem(SFX_KEY, on ? '1' : '0')
  } catch {
    /* modo privado */
  }
  if (on) unlockAudio()
  else releaseAudio(readAmbient())
}
const VOL_KEY = 'lifedeck.ambientVolume'

export function readAmbient(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export function readAmbientVolume(): number {
  try {
    const v = Number(localStorage.getItem(VOL_KEY))
    return Number.isFinite(v) && v > 0 && v <= 1 ? v : 0.5
  } catch {
    return 0.5
  }
}

export function saveAmbient(on: boolean, volume: number): void {
  try {
    localStorage.setItem(KEY, on ? '1' : '0')
    localStorage.setItem(VOL_KEY, String(volume))
  } catch {
    /* modo privado */
  }
}

type Ctx = AudioContext

function audioContextCtor(): (new () => Ctx) | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { AudioContext?: new () => Ctx; webkitAudioContext?: new () => Ctx }
  return w.AudioContext ?? w.webkitAudioContext ?? null
}

export function ambientSupported(): boolean {
  return audioContextCtor() !== null
}

/** Volumen máximo real (la escala 0-1 del ajuste se multiplica por esto): ambiente, no música. */
const MAX_GAIN = 0.5

/** WAV de silencio (0,1 s) en data URI: reproducirlo en bucle pasa iOS a sesión de "reproducción". */
function silentWavUrl(): string {
  const rate = 8000
  const samples = 800
  const buf = new ArrayBuffer(44 + samples * 2)
  const v = new DataView(buf)
  const str = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF')
  v.setUint32(4, 36 + samples * 2, true)
  str(8, 'WAVE')
  str(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  str(36, 'data')
  v.setUint32(40, samples * 2, true)
  let bin = ''
  new Uint8Array(buf).forEach((b) => (bin += String.fromCharCode(b)))
  return 'data:audio/wav;base64,' + btoa(bin)
}

let sharedCtx: Ctx | null = null
let keepAlive: HTMLAudioElement | null = null
let suspendTimer: number | null = null
/** La sesión está en "playback" (solo mientras suena el ambiente). */
let playbackActive = false

/** Para qué se desbloquea: efectos sueltos (se mezclan con tu música) o el ambiente (suena como música). */
export type AudioMode = 'sfx' | 'ambient'

type SessionType = 'auto' | 'ambient' | 'playback'

function setSession(type: SessionType): void {
  const nav = navigator as Navigator & { audioSession?: { type: string } }
  try {
    if (nav.audioSession) nav.audioSession.type = type
  } catch {
    /* no soportado */
  }
}

function clearSuspend(): void {
  if (suspendTimer !== null) window.clearTimeout(suspendTimer)
  suspendTimer = null
}

/**
 * iOS (iOS 17+: navigator.audioSession):
 *  - 'sfx': sesión "ambient". Se mezcla con la música/podcast del usuario y respeta el interruptor de
 *    silencio. Sin <audio> de fondo: no aparece como reproductor ni corta lo que esté sonando.
 *  - 'ambient': sesión "playback" + <audio> silencioso en bucle (iOS < 17): suena como música aunque
 *    el interruptor de silencio esté activado. Solo mientras el sonido ambiente está encendido.
 * Llamar dentro de un gesto (touchend/click).
 */
export function unlockAudio(mode: AudioMode = 'sfx'): Ctx | null {
  const Ctor = audioContextCtor()
  if (!Ctor) return null
  clearSuspend()
  if (mode === 'ambient') {
    setSession('playback')
    playbackActive = true
    if (!keepAlive && typeof Audio !== 'undefined') {
      keepAlive = new Audio(silentWavUrl())
      keepAlive.loop = true
      keepAlive.setAttribute('playsinline', '')
      keepAlive.volume = 0.01
    }
    void Promise.resolve(keepAlive?.play()).catch(() => undefined)
  } else if (!playbackActive) {
    setSession('ambient')
  }
  if (!sharedCtx) sharedCtx = new Ctor()
  if (sharedCtx.state !== 'running') void sharedCtx.resume().catch(() => undefined)
  return sharedCtx
}

/** Contexto ya creado (sin crear ni desbloquear), o null. */
export function currentAudio(): Ctx | null {
  return sharedCtx && sharedCtx.state === 'running' ? sharedCtx : null
}

/** Borra cualquier «Reproduciendo» de la pantalla de bloqueo / Centro de control. */
function clearNowPlaying(): void {
  const ms = (navigator as Navigator & { mediaSession?: MediaSession }).mediaSession
  if (!ms) return
  try {
    ms.metadata = null
    ms.playbackState = 'none'
  } catch {
    /* no soportado */
  }
}

/**
 * Deja la sesión de "playback" (el ambiente se apagó): para el <audio> de fondo y le quita la fuente.
 * Un <audio> solo pausado sigue apareciendo en iOS como reproductor («lista de reproducción»).
 */
function releasePlayback(): void {
  if (keepAlive) {
    keepAlive.pause()
    keepAlive.removeAttribute('src')
    try {
      keepAlive.load()
    } catch {
      /* jsdom */
    }
    keepAlive = null
  }
  playbackActive = false
  clearNowPlaying()
}

/**
 * Pausa la sesión de audio si nada la necesita (ni ambiente ni efectos). `now`: suspender ya (al pasar a
 * segundo plano iOS congela los temporizadores y el contexto se quedaría «sonando»).
 */
export function releaseAudio(stillNeeded: boolean, now = false): void {
  if (stillNeeded) return
  releasePlayback()
  // "ambient" (no "auto"): una sesión que se mezcla nunca se presenta como reproductor.
  setSession('ambient')
  const ctx = sharedCtx
  clearSuspend()
  if (!ctx) return
  if (now) {
    void ctx.suspend().catch(() => undefined)
    return
  }
  suspendTimer = window.setTimeout(() => {
    suspendTimer = null
    void ctx.suspend().catch(() => undefined)
  }, 1200)
}

/** Tras un efecto suelto: si no suena el ambiente, suspende el contexto a los pocos segundos sin sonidos. */
export function scheduleIdleSuspend(ms = 4000): void {
  if (playbackActive || !sharedCtx) return
  const ctx = sharedCtx
  clearSuspend()
  suspendTimer = window.setTimeout(() => {
    suspendTimer = null
    if (!playbackActive) void ctx.suspend().catch(() => undefined)
  }, ms)
}

/** Solo para tests: olvida el estado global de audio. */
export function __resetAudioForTests(): void {
  clearSuspend()
  sharedCtx = null
  keepAlive = null
  playbackActive = false
}

class Ambient {
  private ctx: Ctx | null = null
  private master: GainNode | null = null
  /** Fuentes continuas del drone (se paran al apagar: si no, WebKit las sigue procesando a ganancia 0). */
  private sources: AudioScheduledSourceNode[] = []
  private timers: number[] = []
  private teardownTimer: number | null = null
  private volume = readAmbientVolume()
  running = false

  setVolume(v: number) {
    this.volume = Math.min(1, Math.max(0, v))
    if (this.ctx && this.master && this.running) {
      this.master.gain.setTargetAtTime(this.volume * MAX_GAIN, this.ctx.currentTime, 0.2)
    }
  }

  /** Llamar desde un gesto del usuario la primera vez. */
  async start() {
    const shared = unlockAudio('ambient')
    if (!shared) return
    if (this.teardownTimer !== null) {
      window.clearTimeout(this.teardownTimer)
      this.teardownTimer = null
    }
    if (!this.ctx) this.build(shared)
    const ctx = this.ctx!
    if (ctx.state !== 'running') await ctx.resume().catch(() => undefined)
    if (!this.master) return
    this.master.gain.cancelScheduledValues(ctx.currentTime)
    this.master.gain.setTargetAtTime(this.volume * MAX_GAIN, ctx.currentTime, this.running ? 0.2 : 1.2) // entrada suave
    if (!this.running) this.schedule()
    this.running = true
  }

  async stop() {
    const wasRunning = this.running
    this.running = false
    this.timers.forEach((t) => window.clearTimeout(t))
    this.timers = []
    const ctx = this.ctx
    if (ctx && this.master) {
      this.master.gain.cancelScheduledValues(ctx.currentTime)
      this.master.gain.setTargetAtTime(0, ctx.currentTime, 0.3)
      // Tras el fundido, desmonta el grafo entero (start() lo vuelve a construir).
      if (this.teardownTimer !== null) window.clearTimeout(this.teardownTimer)
      this.teardownTimer = window.setTimeout(() => this.teardown(), 1300)
    }
    if (!wasRunning && !ctx) return
    // El ambiente ya no necesita "playback": vuelve a la sesión que se mezcla (si hay efectos) o suelta todo.
    releasePlayback()
    if (sfxEnabled()) setSession('ambient')
    else releaseAudio(false)
  }

  private teardown() {
    this.teardownTimer = null
    if (this.running) return
    for (const s of this.sources) {
      try {
        s.stop()
      } catch {
        /* ya parada */
      }
      s.disconnect()
    }
    this.sources = []
    this.master?.disconnect()
    this.master = null
    this.ctx = null
  }

  private build(ctx: Ctx) {
    this.ctx = ctx
    const master = ctx.createGain()
    master.gain.value = 0
    master.connect(ctx.destination)
    this.master = master
    const sources: AudioScheduledSourceNode[] = (this.sources = [])

    // ---- Drone (110 Hz y quinta: audible en el altavoz del móvil) ----
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 1100
    filter.Q.value = 5
    const droneGain = ctx.createGain()
    droneGain.gain.value = 0.32
    filter.connect(droneGain).connect(master)
    for (const [freq, detune, gain] of [
      [110, -8, 0.5],
      [110.3, 9, 0.5],
      [164.8, 5, 0.3],
      [220, -4, 0.18],
    ] as const) {
      const o = ctx.createOscillator()
      o.type = 'sawtooth'
      o.frequency.value = freq
      o.detune.value = detune
      const g = ctx.createGain()
      g.gain.value = gain
      o.connect(g).connect(filter)
      o.start()
      sources.push(o)
    }
    // Pad agudo suave (triángulos) que da el aire "neón".
    const pad = ctx.createGain()
    pad.gain.value = 0.06
    pad.connect(master)
    for (const f of [329.6, 440, 493.9]) {
      const o = ctx.createOscillator()
      o.type = 'triangle'
      o.frequency.value = f
      o.detune.value = (Math.random() - 0.5) * 12
      o.connect(pad)
      o.start()
      sources.push(o)
    }
    // Sub (solo se nota con auriculares/altavoz bueno).
    const sub = ctx.createOscillator()
    sub.type = 'sine'
    sub.frequency.value = 55
    const subG = ctx.createGain()
    subG.gain.value = 0.25
    sub.connect(subG).connect(master)
    sub.start()
    sources.push(sub)

    // El filtro "respira": LFO lento sobre la frecuencia de corte.
    const lfo = ctx.createOscillator()
    lfo.frequency.value = 0.06
    const lfoAmt = ctx.createGain()
    lfoAmt.gain.value = 650
    lfo.connect(lfoAmt).connect(filter.frequency)
    lfo.start()
    sources.push(lfo)

    // ---- Zumbido: ruido suave por un paso banda ----
    const len = ctx.sampleRate * 2
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const data = buf.getChannelData(0)
    let last = 0
    for (let i = 0; i < len; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02
      data[i] = last * 3.5
    }
    const noise = ctx.createBufferSource()
    noise.buffer = buf
    noise.loop = true
    const band = ctx.createBiquadFilter()
    band.type = 'bandpass'
    band.frequency.value = 1600
    band.Q.value = 0.8
    const noiseG = ctx.createGain()
    noiseG.gain.value = 0.22
    noise.connect(band).connect(noiseG).connect(master)
    noise.start()
    sources.push(noise)

    // Zumbido eléctrico (armónicos de red) bajito.
    const hum = ctx.createOscillator()
    hum.type = 'triangle'
    hum.frequency.value = 200
    const humG = ctx.createGain()
    humG.gain.value = 0.03
    hum.connect(humG).connect(master)
    hum.start()
    sources.push(hum)
  }

  private schedule() {
    const pulse = () => {
      this.pulse()
      this.timers.push(window.setTimeout(pulse, 4200))
    }
    const blip = () => {
      this.blips()
      this.timers.push(window.setTimeout(blip, 6000 + Math.random() * 8000))
    }
    this.timers.push(window.setTimeout(pulse, 1500), window.setTimeout(blip, 4000))
  }

  /** Latido grave. */
  private pulse() {
    const ctx = this.ctx
    if (!ctx || !this.master || !this.running) return
    const t = ctx.currentTime
    const o = ctx.createOscillator()
    o.type = 'sine'
    o.frequency.setValueAtTime(160, t)
    o.frequency.exponentialRampToValueAtTime(70, t + 0.45)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.4, t + 0.03)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9)
    o.connect(g).connect(this.master)
    o.start(t)
    o.stop(t + 1)
  }

  /** 1-3 bips de terminal (escala menor pentatónica, aguda y muy bajita). */
  private blips() {
    const ctx = this.ctx
    if (!ctx || !this.master || !this.running) return
    const notes = [880, 1046.5, 1174.7, 1318.5, 1568]
    const n = 1 + Math.floor(Math.random() * 3)
    for (let i = 0; i < n; i++) {
      const t = ctx.currentTime + i * 0.11
      const o = ctx.createOscillator()
      o.type = 'square'
      o.frequency.value = notes[Math.floor(Math.random() * notes.length)]
      const f = ctx.createBiquadFilter()
      f.type = 'lowpass'
      f.frequency.value = 2400
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.08, t + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09)
      o.connect(f).connect(g).connect(this.master)
      o.start(t)
      o.stop(t + 0.12)
    }
  }
}

export const ambient = new Ambient()

const EVENT = 'lifedeck-ambient'

/** Cambia el ajuste (llamar desde el gesto: arranca/para ya) y avisa a AmbientSound. */
export function setAmbient(on: boolean, volume = readAmbientVolume()): void {
  saveAmbient(on, volume)
  ambient.setVolume(volume)
  if (on) void ambient.start()
  else void ambient.stop()
  window.dispatchEvent(new Event(EVENT))
}

/**
 * Mantiene el sonido según el ajuste: arranca al primer toque (exigencia de iOS), se pausa con la
 * app en segundo plano y vuelve al regresar (si iOS no deja, al siguiente toque).
 */
export function installAmbient(): () => void {
  if (typeof window === 'undefined' || !ambientSupported()) return () => {}
  const onGesture = () => {
    if (document.visibilityState !== 'visible') return
    if (readAmbient()) void ambient.start()
    else if (sfxEnabled()) unlockAudio()
  }
  const onVisibility = () => {
    if (document.visibilityState !== 'visible') {
      void ambient.stop()
      releaseAudio(false, true)
    } else if (readAmbient()) void ambient.start()
  }
  const onChange = () => {
    if (!readAmbient()) void ambient.stop()
  }
  // iOS solo concede audio en touchend/click (no en pointerdown/touchstart).
  window.addEventListener('touchend', onGesture, { passive: true })
  window.addEventListener('click', onGesture)
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener(EVENT, onChange)
  return () => {
    window.removeEventListener('touchend', onGesture)
    window.removeEventListener('click', onGesture)
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener(EVENT, onChange)
  }
}
