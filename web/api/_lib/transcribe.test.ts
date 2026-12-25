import { describe, expect, it, vi } from 'vitest'
import { audioExt, cleanTranscript, handleTranscribe, transcribePrompt } from './transcribe.ts'

const req = (body: Uint8Array<ArrayBuffer> | null, type = 'audio/mp4', method = 'POST') =>
  new Request('http://x/api/insights?section=transcribe', { method, body, headers: type ? { 'content-type': type } : {} })

describe('handleTranscribe', () => {
  it('manda el audio con su extensión y la pista de nombres, y limpia el texto', async () => {
    const transcribe = vi.fn(async () => '  He comido   con Marta ')
    const res = await handleTranscribe(req(new Uint8Array(5000), 'audio/webm;codecs=opus'), { transcribe, names: async () => ['Marta López', 'Marta López', 'Pedro'] })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ text: 'He comido con Marta' })
    const [blob, name, prompt] = transcribe.mock.calls[0] as unknown as [Blob, string, string]
    expect(name).toBe('nota.webm')
    expect(blob.type).toBe('audio/webm')
    expect(prompt).toContain('Marta López, Pedro')
  })

  it('rechaza lo que no es audio, lo enorme y otros métodos; lo diminuto da texto vacío sin llamar al servicio', async () => {
    const transcribe = vi.fn(async () => 'x')
    expect((await handleTranscribe(req(new Uint8Array(5000), 'text/plain'), { transcribe })).status).toBe(415)
    expect((await handleTranscribe(req(new Uint8Array(4_000_001)), { transcribe })).status).toBe(413)
    expect((await handleTranscribe(req(null, 'audio/mp4', 'GET'), { transcribe })).status).toBe(405)
    expect(await (await handleTranscribe(req(new Uint8Array(10)), { transcribe })).json()).toEqual({ text: '' })
    expect(transcribe).not.toHaveBeenCalled()
  })

  it('si el servicio falla, 502 transcribe_failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await handleTranscribe(req(new Uint8Array(5000)), { transcribe: async () => Promise.reject(new Error('boom')) })
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'transcribe_failed' })
  })
})

describe('ayudas', () => {
  it('extensión por tipo', () => {
    expect(audioExt('audio/mp4')).toBe('mp4')
    expect(audioExt('audio/webm; codecs=opus')).toBe('webm')
    expect(audioExt('video/mp4')).toBeNull()
    expect(audioExt(null)).toBeNull()
  })
  it('quita lo que Whisper se inventa en el silencio', () => {
    expect(cleanTranscript('Subtítulos realizados por la comunidad de Amara.org')).toBe('')
    expect(cleanTranscript('Café a las ocho')).toBe('Café a las ocho')
  })
  it('una frase inventada al final no se lleva la nota entera', () => {
    expect(cleanTranscript('He comido con Marta. ¡Suscríbete al canal!')).toBe('He comido con Marta.')
    expect(cleanTranscript('He comido con Marta Subtítulos realizados por la comunidad de Amara.org')).toBe('He comido con Marta')
    expect(cleanTranscript('Ver la peli con subtítulos por la noche')).toBe('Ver la peli con subtítulos por la noche')
    expect(cleanTranscript('Gracias por ver el vídeo.')).toBe('')
  })
  it('sin nombres no hay pista', () => {
    expect(transcribePrompt([])).toBe('')
  })
})

describe('transcribeProvider', () => {
  it('Groq primero, luego OpenAI; el modelo se puede cambiar', async () => {
    const { transcribeProvider } = await import('./transcribe.ts')
    expect(transcribeProvider({})).toBeNull()
    expect(transcribeProvider({ GROQ_API_KEY: ' ' })).toBeNull()
    expect(transcribeProvider({ GROQ_API_KEY: 'g', OPENAI_API_KEY: 'o' })).toEqual({ url: 'https://api.groq.com/openai/v1/audio/transcriptions', model: 'whisper-large-v3-turbo', apiKey: 'g' })
    expect(transcribeProvider({ OPENAI_API_KEY: 'o' })?.model).toBe('whisper-1')
    expect(transcribeProvider({ GROQ_API_KEY: 'g', TRANSCRIBE_MODEL: 'whisper-large-v3' })?.model).toBe('whisper-large-v3')
  })
})
