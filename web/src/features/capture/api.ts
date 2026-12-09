// Captura rápida: manda el texto a /api/insights?section=capture (Claude lo interpreta) y devuelve las acciones.
import { useMutation, useQuery } from '@tanstack/react-query'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import type { CaptureResult } from './apply'

export class CaptureError extends Error {
  status: number
  constructor(status: number, code: string) {
    super(code)
    this.status = status
  }
}

/** Igual que MAX_TEXT en api/_lib/capture.ts. */
export const MAX_CAPTURE = 2000

const WEEKDAY = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const p2 = (n: number) => String(n).padStart(2, '0')

/** Fecha y hora locales «2026-12-01T18:30» (el servidor no sabe tu zona). */
export function localStamp(d: Date): string {
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`
}

export async function interpret(text: string, now = new Date()): Promise<CaptureResult> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new CaptureError(401, 'unauthorized')
  const res = await fetch('/api/insights?section=capture', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ text, local: localStamp(now), weekday: WEEKDAY[now.getDay()] }),
  })
  const body = (await res.json().catch(() => null)) as (CaptureResult & { error?: string }) | null
  if (!res.ok) throw new CaptureError(res.status, body?.error ?? 'error')
  if (!body || !Array.isArray(body.actions)) throw new CaptureError(502, 'bad_response')
  return body
}

export interface CaptureConfig {
  /** Clave de Claude: sin ella no hay barra. */
  configured: boolean
  /** Clave del servicio de voz: el micro graba audio y lo transcribe el servidor. */
  transcribe: boolean
}

/** ¿Qué claves tiene el servidor? Cualquier fallo cuenta como ninguna (la barra no aparece). */
export async function captureConfigured(): Promise<CaptureConfig> {
  const none = { configured: false, transcribe: false }
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return none
  const res = await fetch('/api/insights?section=capture', { headers: { authorization: 'Bearer ' + token } }).catch(() => null)
  const body = (await res?.json().catch(() => null)) as { configured?: unknown; transcribe?: unknown } | null
  if (res?.ok !== true) return none
  return { configured: body?.configured === true, transcribe: body?.transcribe === true }
}

/** Audio de una nota de voz → texto (el servidor lo pasa al servicio de voz; no se guarda). */
export async function transcribe(audio: Blob): Promise<string> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new CaptureError(401, 'unauthorized')
  const res = await fetch('/api/insights?section=transcribe', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': audio.type || 'audio/mp4' },
    body: audio,
  })
  const body = (await res.json().catch(() => null)) as { text?: unknown; error?: string } | null
  if (!res.ok) throw new CaptureError(res.status, body?.error ?? 'error')
  return typeof body?.text === 'string' ? body.text : ''
}

export function useCaptureConfigured() {
  return useQuery({
    queryKey: ['capture', 'configured'],
    enabled: isSupabaseConfigured,
    queryFn: captureConfigured,
    staleTime: 60 * 60_000,
    retry: false,
  })
}

export const useInterpret = () => useMutation({ mutationFn: (text: string) => interpret(text) })

/** Mensaje para el usuario según el error. */
export function captureErrorText(e: unknown): string {
  const code = e instanceof CaptureError ? e.message : ''
  if (code === 'capture_not_configured') return 'Falta configurar la clave de Claude en el servidor.'
  if (code === 'transcribe_not_configured') return 'Falta configurar la clave del servicio de voz en el servidor.'
  if (code === 'transcribe_failed') return 'No se pudo pasar el audio a texto. Prueba otra vez.'
  if (code === 'audio_too_long') return 'La nota de voz es demasiado larga.'
  if (code === 'bad_audio_type') return 'Este navegador graba en un formato que no se admite.'
  if (code === 'rate_limited') return 'Demasiadas capturas seguidas: espera un minuto.'
  if (code === 'too_long') return `Demasiado largo: máximo ${MAX_CAPTURE} caracteres.`
  return 'No se pudo interpretar. Prueba otra vez.'
}
