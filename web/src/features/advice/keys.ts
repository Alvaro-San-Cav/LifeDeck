// Qué consejos enseña cada página.
import type { AdviceKey } from '../../../../supabase/functions/_shared/advice.ts'

export const OUTDOOR_KEYS: readonly AdviceKey[] = ['air_very_bad', 'air_bad', 'air_clear', 'pollen', 'rain', 'heat', 'cold', 'uv']
export const ROOM_KEYS: readonly AdviceKey[] = ['room_co2', 'room_hum', 'room_temp', 'air_very_bad', 'air_bad', 'pollen']
