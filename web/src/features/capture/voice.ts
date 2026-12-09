// Voz para la captura rápida: nota de voz grabada (MediaRecorder → /api/insights?section=transcribe → texto), que
// funciona también en la app instalada del iPhone, y el dictado del navegador (Web Speech) cuando no hay servicio de voz.
import { useEffect, useRef, useState } from 'react'
import { captureErrorText, transcribe } from './api'

// ---------- Dictado (Web Speech API; Chrome y Android) ----------

interface SpeechResultEvent {
  resultIndex: number
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>
}
interface Recognition {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((e: SpeechResultEvent) => void) | null
  onend: (() => void) | null
  onerror: ((e: { error?: string }) => void) | null
  start: () => void
  stop: () => void
}
type RecognitionCtor = new () => Recognition

/**
 * App instalada en la pantalla de inicio de un iPhone/iPad: ahí Safari tiene el dictado del navegador pero no funciona
 * (enciende el micro y lo apaga sin devolver texto). Mejor no enseñar el botón y usar el micro del teclado.
 */
export function brokenWebDictation(nav: { userAgent: string; maxTouchPoints?: number; standalone?: boolean } = navigator, standalone = matchStandalone()): boolean {
  const ios = /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && (nav.maxTouchPoints ?? 0) > 1)
  return ios && (nav.standalone === true || standalone)
}
const matchStandalone = () => typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches

function recognitionCtor(): RecognitionCtor | null {
  const w = globalThis as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

/** Dictado que suma: cada vez que pulsas el micro sigue tras lo que ya había (el navegador corta en las pausas). */
/** Qué decirle al usuario según el error del reconocimiento de voz (null = nada que contar). */
export function dictationErrorText(code: string): string | null {
  if (code === 'aborted' || code === 'no-speech') return code === 'no-speech' ? 'No te he oído. Pulsa el micro y habla.' : null
  if (code === 'not-allowed') return 'El navegador no deja usar el micrófono: dale permiso en los ajustes del sitio.'
  if (code === 'service-not-allowed') return 'Aquí no funciona el dictado del navegador (pasa en la app instalada del iPhone). Usa el micro del teclado.'
  if (code === 'audio-capture') return 'No encuentro el micrófono (¿lo está usando otra app?).'
  if (code === 'network') return 'El dictado necesita conexión. Prueba otra vez.'
  if (code === 'language-not-supported') return 'Este navegador no dicta en español. Usa el micro del teclado.'
  return 'El dictado ha fallado. Prueba otra vez o usa el micro del teclado.'
}

export function useDictation(current: string, onText: (text: string) => void) {
  const [listening, setListening] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const rec = useRef<Recognition | null>(null)
  const Ctor = brokenWebDictation() ? null : recognitionCtor()
  useEffect(() => () => rec.current?.stop(), [])
  const toggle = () => {
    if (!Ctor) return
    if (listening) {
      rec.current?.stop()
      return
    }
    const base = current.trim()
    const r = new Ctor()
    r.lang = 'es-ES'
    r.interimResults = true
    r.continuous = false
    r.onresult = (e) => {
      let text = ''
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript
      onText((base ? base + ' ' : '') + text.trim())
    }
    r.onend = () => setListening(false)
    r.onerror = (e) => {
      setListening(false)
      setError(dictationErrorText(e?.error ?? ''))
    }
    rec.current = r
    setError(null)
    try {
      r.start()
      setListening(true)
    } catch {
      setListening(false)
      setError(dictationErrorText(''))
    }
  }
  return { supported: Boolean(Ctor), listening, error, toggle }
}

// ---------- Nota de voz (MediaRecorder → servidor → texto; funciona en la app instalada del iPhone) ----------

/** Lo que dura como mucho una nota (luego se para sola). */
export const MAX_RECORD_S = 180

/** Formato que sabe grabar este navegador: mp4 en Safari, webm/opus en Chrome y Firefox. */
export function recordMime(isSupported: (m: string) => boolean): string | null {
  return ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find((m) => isSupported(m)) ?? null
}

const canRecord = () => typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)

export function recorderErrorText(e: unknown): string {
  const name = e instanceof Error ? e.name : ''
  if (name === 'NotAllowedError') return 'El navegador no deja usar el micrófono: dale permiso en Ajustes › Safari (o en los ajustes del sitio).'
  if (name === 'NotFoundError' || name === 'NotReadableError') return 'No encuentro el micrófono (¿lo está usando otra app?).'
  return captureErrorText(e)
}

type RecState = 'idle' | 'recording' | 'transcribing'

export function useRecorder(onText: (text: string) => void) {
  const [state, setState] = useState<RecState>('idle')
  const [seconds, setSeconds] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const rec = useRef<{ mr: MediaRecorder; stream: MediaStream; timer: ReturnType<typeof setInterval> } | null>(null)
  const cancelled = useRef(false)
  useEffect(
    () => () => {
      // Al salir de la pantalla: se suelta el micro y no se manda nada.
      cancelled.current = true
      const r = rec.current
      if (r) {
        clearInterval(r.timer)
        if (r.mr.state !== 'inactive') r.mr.stop()
        r.stream.getTracks().forEach((t) => t.stop())
      }
    },
    [],
  )

  const stop = () => rec.current?.mr.state === 'recording' && rec.current.mr.stop()

  const start = async () => {
    setError(null)
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (e) {
      setError(recorderErrorText(e))
      return
    }
    const mime = recordMime((m) => MediaRecorder.isTypeSupported(m))
    let mr: MediaRecorder
    try {
      mr = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 32_000 })
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop())
      setError(recorderErrorText(e))
      return
    }
    const chunks: Blob[] = []
    mr.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data)
    mr.onstop = async () => {
      const r = rec.current
      rec.current = null
      if (r) clearInterval(r.timer)
      stream.getTracks().forEach((t) => t.stop())
      if (cancelled.current) return
      const audio = new Blob(chunks, { type: (mr.mimeType || mime || 'audio/mp4').split(';')[0] })
      setState('transcribing')
      try {
        const text = await transcribe(audio)
        if (text) onText(text)
        else setError('No te he oído. Pulsa el micro y habla.')
      } catch (e) {
        setError(recorderErrorText(e))
      } finally {
        setState('idle')
      }
    }
    const t0 = Date.now()
    setSeconds(0)
    const timer = setInterval(() => {
      const s = Math.floor((Date.now() - t0) / 1000)
      setSeconds(s)
      if (s >= MAX_RECORD_S) stop()
    }, 250)
    rec.current = { mr, stream, timer }
    mr.start(1000)
    setState('recording')
  }

  const toggle = () => {
    if (state === 'recording') stop()
    else if (state === 'idle') void start()
  }
  return { supported: canRecord(), state, seconds, error, toggle }
}

export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
