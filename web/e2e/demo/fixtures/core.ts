import type { TableSource } from './index'
import { DEMO_USER, UID } from './time'

export const tables: Record<string, TableSource> = {
  profiles: [{ id: UID, timezone: 'Europe/Madrid', accent: null, display_name: DEMO_USER.name, location_keep_days: null, created_at: '2025-01-01T00:00:00Z' }],
}
