// Tipos de Spotify compartidos por el import, el análisis y la UI.

/** 'api' = sync con /me/player/recently-played; 'import' = exportación de datos de Spotify. */
export type PlaySource = 'api' | 'import'

export type Play = {
  /** ISO UTC del FINAL de la reproducción (como Spotify: played_at / ts / endTime). */
  played_at: string
  track_id: string | null
  track: string
  artist: string
  album: string | null
  duration_ms: number | null
  /** Lo escuchado de verdad (exportación); null en la sync (solo da la duración). */
  ms_played: number | null
  context: string | null
  source: PlaySource
}
