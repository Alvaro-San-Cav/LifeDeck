// Notas de voz de la captura rápida: la app graba el audio (MediaRecorder; también en la app instalada del iPhone,
// donde el dictado del navegador no funciona) y lo manda aquí; un servicio de voz con Whisper lo
// pasa a texto (Groq gratis o OpenAI, el que tenga clave), que luego sigue el camino normal de la captura (api/_lib/capture.ts). El audio no se guarda.
// Entrada: POST /api/insights?section=transcribe con la sesión de la app, cuerpo = el audio tal cual (Content-Type audio/*).
import { json } from './finance.ts'

/** Vercel corta los cuerpos de más de 4,5 MB; a 32 kbps son más de 15 minutos de audio. */
export const MAX_AUDIO_BYTES = 4_000_000
/** Por debajo de esto no hay voz que transcribir (una pulsación sin querer). */
const MIN_AUDIO_BYTES = 1_000
/** Servicios de voz con la API de OpenAI (Groq la copia tal cual). Se usa el primero que tenga clave. */
export const TRANSCRIBE_PROVIDERS = [
  { key: 'GROQ_API_KEY', url: 'https://api.groq.com/openai/v1/audio/transcriptions', model: 'whisper-large-v3-turbo' },
  { key: 'OPENAI_API_KEY', url: 'https://api.openai.com/v1/audio/transcriptions', model: 'whisper-1' },
] as const

const EXT: Record<string, string> = {
  'audio/mp4': 'mp4',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'm4a',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
}

/** Extensión para el nombre del archivo (el servicio adivina el formato por ella); null si no es un audio admitido. */
export function audioExt(contentType: string | null): string | null {
  const base = (contentType ?? '').split(';')[0].trim().toLowerCase()
  return EXT[base] ?? null
}

/** Lo que Whisper «oye» en el silencio (sale de los subtítulos con que se entrenó): no es lo que dijo el usuario. */
const AMARA = /[¡(]?\s*subt[ií]tulos (?:(?:realizados|creados|hechos) )?por (?:la comunidad de )?amara\.org[.!)]*/gi
/** Una frase entera que es relleno: solo si empieza así (o cita amara.org), no si lo menciona de paso. */
const PHANTOM = /amara\.org|^[¡(\s]*(?:subt[ií]tulos (?:realizados|creados|por)\b|gracias por ver (?:el|este) v[ií]deo|suscr[ií]bete\b)/i

/** Quita solo las frases inventadas: el resto de la nota es tuyo y se conserva. */
export function cleanTranscript(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(AMARA, ' ')
    .split(/(?<=[.!?…])\s+/)
    .filter((s) => !PHANTOM.test(s))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Pista para el servicio de voz: nombres que debe escribir bien (contactos, hábitos). */
export function transcribePrompt(names: readonly string[]): string {
  const list = [...new Set(names.map((n) => n.trim()).filter(Boolean))].slice(0, 60).join(', ')
  return list ? `Nota de voz en español para una app personal. Nombres que pueden salir: ${list}.`.slice(0, 800) : ''
}

export interface TranscribeDeps {
  transcribe: (audio: Blob, filename: string, prompt: string) => Promise<string>
  names?: () => Promise<string[]>
}

/** POST audio/* → { text }. */
export async function handleTranscribe(req: Request, deps: TranscribeDeps): Promise<Response> {
  if (req.method.toUpperCase() !== 'POST') return json({ error: 'method_not_allowed' }, 405)
  const contentType = req.headers.get('content-type')
  const ext = audioExt(contentType)
  if (!ext) return json({ error: 'bad_audio_type' }, 415)
  const declared = Number(req.headers.get('content-length') ?? 0)
  if (declared > MAX_AUDIO_BYTES) return json({ error: 'audio_too_long' }, 413)
  const buf = await req.arrayBuffer()
  if (buf.byteLength > MAX_AUDIO_BYTES) return json({ error: 'audio_too_long' }, 413)
  if (buf.byteLength < MIN_AUDIO_BYTES) return json({ text: '' })
  const names = (await deps.names?.().catch(() => [])) ?? []
  try {
    const text = await deps.transcribe(new Blob([buf], { type: contentType!.split(';')[0] }), `nota.${ext}`, transcribePrompt(names))
    return json({ text: cleanTranscript(text).slice(0, 4000) })
  } catch (e) {
    console.error('transcribe error', e instanceof Error ? e.message : String(e))
    return json({ error: 'transcribe_failed' }, 502)
  }
}

/** Servicio de voz configurado: Groq (GROQ_API_KEY) o OpenAI (OPENAI_API_KEY); modelo cambiable con TRANSCRIBE_MODEL. */
export function transcribeProvider(env: Record<string, string | undefined> = process.env): { url: string; model: string; apiKey: string } | null {
  for (const p of TRANSCRIBE_PROVIDERS) {
    const apiKey = env[p.key]?.trim()
    if (apiKey) return { url: p.url, model: env.TRANSCRIBE_MODEL?.trim() || p.model, apiKey }
  }
  return null
}

/** Cliente real. null si no hay clave de ningún servicio de voz. */
export function whisperTranscribe(env: Record<string, string | undefined> = process.env): TranscribeDeps['transcribe'] | null {
  const provider = transcribeProvider(env)
  if (!provider) return null
  const { url, model, apiKey } = provider
  return async (audio, filename, prompt) => {
    const form = new FormData()
    form.append('file', audio, filename)
    form.append('model', model)
    form.append('language', 'es')
    form.append('response_format', 'json')
    if (prompt) form.append('prompt', prompt)
    const res = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(45_000),
    })
    if (!res.ok) throw new Error(`transcribe ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`)
    const body = (await res.json()) as { text?: unknown }
    return typeof body.text === 'string' ? body.text : ''
  }
}
