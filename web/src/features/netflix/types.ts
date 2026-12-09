// Tipos de Netflix compartidos por el import, el análisis y la UI.

export type NetflixView = {
  /** ISO UTC del inicio del visionado. Si timed = false, mediodía local del día (CSV simple). */
  started_at: string
  /** false = CSV de netflix.com/viewingactivity: solo día, sin hora ni duración. */
  timed: boolean
  duration_s: number | null
  title: string
  /** Serie (null en películas). */
  show: string | null
  profile: string | null
  device: string | null
  /** Código de país de dos letras. */
  country?: string | null
  /** Segundo del vídeo en el que lo dejaste. */
  bookmark_s?: number | null
}

export type PlaybackData = {
  /** Segundos vistos (Duration de ese visionado). */
  s: number
  pauses: number
  paused_s: number
  fwd: number
  back: number
  /** Saltos de 60–100 s: el opening. */
  intro: number
}

export type NavData = {
  end: string
  clicks: number
  plays: number
  /** Segundos desde abrir hasta darle a reproducir; null si no reprodujo nada. */
  decide_s: number | null
}

/** Datos de la exportación que no son visionados (tabla netflix_events), siempre de un solo perfil. */
export type NetflixEvent =
  | { kind: 'search'; at: string; title: string; data: { q: string; action: 'select' | 'play' | 'add' } }
  | { kind: 'rating'; at: string; title: string; data: { thumbs: number } }
  | { kind: 'list'; at: string; title: string; data: Record<string, never> }
  | { kind: 'taste'; at: string; title: string; data: Record<string, never> }
  /** Avance o tráiler (casi siempre, reproducción automática al pasar por encima). */
  | { kind: 'promo'; at: string; title: string; data: { s: number; auto: boolean } }
  /** Abierto y cerrado antes de 2 min. */
  | { kind: 'short'; at: string; title: string; data: { s: number } }
  | { kind: 'playback'; at: string; title: string; data: PlaybackData }
  | { kind: 'nav'; at: string; title: string; data: NavData }
  | { kind: 'message'; at: string; title: string; data: { channel: string; clicks: number } }

export type EventOf<K extends NetflixEvent['kind']> = Extract<NetflixEvent, { kind: K }>
