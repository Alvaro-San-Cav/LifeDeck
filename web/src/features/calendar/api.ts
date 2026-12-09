// Cliente de /api/gcal (Google Calendar a través de nuestro servidor; el token de Google no llega aquí).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import type { CalEvent, CalEventInput } from './logic'

export const gcalKeys = {
  all: ['gcal'] as const,
  status: ['gcal', 'status'] as const,
  events: (from: string, to: string) => ['gcal', 'events', from, to] as const,
}

export class GcalError extends Error {
  status: number
  constructor(status: number, code: string) {
    super(code)
    this.status = status
  }
}

async function call<T>(query: string, init: RequestInit = {}): Promise<T> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new GcalError(401, 'unauthorized')
  const res = await fetch('/api/gcal?' + query, {
    ...init,
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', ...(init.headers ?? {}) },
  })
  const body = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) throw new GcalError(res.status, body.error ?? 'error')
  return body
}

export interface GcalStatus {
  configured: boolean
  connected: boolean
  email: string | null
}

export function useGcalStatus() {
  return useQuery({
    queryKey: gcalKeys.status,
    enabled: isSupabaseConfigured,
    queryFn: () => call<GcalStatus>('op=status'),
    // Sin caché: al volver de Google (otra ventana en iOS) debe verse conectado en cuanto la app recupera el foco.
    staleTime: 0,
  })
}

export function useGcalEvents(from: string, to: string, enabled: boolean) {
  return useQuery({
    queryKey: gcalKeys.events(from, to),
    enabled: enabled && isSupabaseConfigured,
    queryFn: async () => {
      const { events } = await call<{ events: CalEvent[] }>(
        `op=events&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      )
      return events
    },
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  })
}

/** Pide la URL de consentimiento de Google y navega a ella. */
export function useConnectGcal() {
  return useMutation({
    mutationFn: () => call<{ url: string }>('op=connect', { method: 'POST' }),
    onSuccess: ({ url }) => {
      window.location.href = url
    },
  })
}

export function useDisconnectGcal() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => call<{ ok: true }>('op=disconnect', { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: gcalKeys.all }),
  })
}

export function useSaveEvent() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: CalEventInput }) =>
      id
        ? call<{ event: CalEvent }>(`op=events&id=${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) })
        : call<{ event: CalEvent }>('op=events', { method: 'POST', body: JSON.stringify(input) }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['gcal', 'events'] }),
  })
}

export function useDeleteEvent() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => call<{ ok: true }>(`op=events&id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['gcal', 'events'] }),
  })
}

/** Texto para el usuario a partir de un error de la API. */
export function gcalErrorText(e: unknown): string {
  const code = e instanceof GcalError ? e.message : ''
  if (code === 'gcal_revoked' || code === 'not_connected') return 'Google se ha desconectado. Vuelve a conectarlo.'
  if (code === 'not_configured') return 'Google Calendar no está configurado en el servidor.'
  if (code === 'api_disabled')
    return 'La Google Calendar API no está activada en tu proyecto de Google Cloud (APIs y servicios › Biblioteca › Habilitar).'
  if (code === 'insufficient_scope')
    return 'Falta el permiso del calendario. Desconecta y vuelve a conectar marcando la casilla de eventos.'
  if (code === 'unauthorized') return 'Tu sesión ha caducado. Cierra sesión y vuelve a entrar.'
  if (e instanceof TypeError) return 'Sin conexión. Inténtalo cuando tengas red.'
  return `Google ha rechazado la petición (${code || 'error'}). Inténtalo de nuevo.`
}
