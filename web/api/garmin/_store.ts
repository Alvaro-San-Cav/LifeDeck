// Almacén de Garmin en Supabase (service role). Archivo con _ : Vercel no lo expone como ruta.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { GarminStore } from '../_lib/handleGarmin.ts'
import { planSleepUpsert, type ExistingSleepRow } from '../_lib/garminSleep.ts'

type AccountRow = {
  api_key_enc: string
  display_name: string | null
  key_expires_at: string | null
  last_sync_at: string | null
  backfill_done: boolean
  sleep_backfill_done: boolean | null
  /** Columna opcional (migración sleep_backfill_version): puede no existir todavía. */
  sleep_backfill_version?: number | null
  /** Columna opcional (migración 0021). */
  activity_parser_version?: number | null
  /** Columna opcional (migración 0025). */
  weight_sync_version?: number | null
  /** Columna opcional (migración 0071). */
  daily_synced_to?: string | null
  /** Columnas opcionales (migración 0065). */
  token_enc?: string | null
  token_expires_at?: string | null
  /** Columna opcional (migración 0066). */
  token_mint_paused_until?: string | null
}

const VERSION_COL = 'sleep_backfill_version'

/** Columnas que pueden no existir todavía (migración sin aplicar): sin ellas se guarda lo demás. */
const OPTIONAL_COLS = [VERSION_COL, 'daily_synced_to']

type DbError = { message?: string; code?: string } | null

/** Escribe la fila; si falla porque falta una columna opcional, reintenta sin ella. */
async function writeAccount(row: Record<string, unknown>, write: (row: Record<string, unknown>) => PromiseLike<{ error: DbError }>): Promise<void> {
  for (;;) {
    const { error } = await write(row)
    if (!error) return
    const missing = OPTIONAL_COLS.find((c) => c in row && (error.message ?? '').includes(c))
    if (!missing) throw error
    delete row[missing]
  }
}

export function supabaseGarminStore(db: SupabaseClient): GarminStore {
  return {
    async userFromJwt(jwt) {
      const { data, error } = await db.auth.getUser(jwt)
      if (error) return null
      return data.user?.id ?? null
    },
    async getAccount(userId) {
      // select('*'): tolera que la columna sleep_backfill_version aún no exista.
      const { data, error } = await db.from('garmin_accounts').select('*').eq('user_id', userId).maybeSingle()
      if (error) throw error
      const row = data as AccountRow | null
      return row
        ? {
            apiKeyEnc: row.api_key_enc,
            displayName: row.display_name,
            keyExpiresAt: row.key_expires_at,
            lastSyncAt: row.last_sync_at,
            backfillDone: Boolean(row.backfill_done),
            sleepBackfillDone: Boolean(row.sleep_backfill_done),
            // Sin la columna: un backfill hecho cuenta como v1 (anterior a SLEEP_PARSER_VERSION).
            sleepBackfillVersion: typeof row.sleep_backfill_version === 'number' ? row.sleep_backfill_version : row.sleep_backfill_done ? 1 : 0,
            activityParserVersion: typeof row.activity_parser_version === 'number' ? row.activity_parser_version : 1,
            weightSyncVersion: typeof row.weight_sync_version === 'number' ? row.weight_sync_version : 0,
            dailySyncedTo: typeof row.daily_synced_to === 'string' ? row.daily_synced_to : null,
            tokenEnc: typeof row.token_enc === 'string' ? row.token_enc : null,
            tokenExpiresAt: typeof row.token_expires_at === 'string' ? row.token_expires_at : null,
            tokenMintPausedUntil: typeof row.token_mint_paused_until === 'string' ? row.token_mint_paused_until : null,
          }
        : null
    },
    async saveAccount(userId, acc) {
      const row: Record<string, unknown> = {
        user_id: userId,
        api_key_enc: acc.apiKeyEnc,
        display_name: acc.displayName,
        key_expires_at: acc.keyExpiresAt,
        last_sync_at: null,
        backfill_done: false,
        sleep_backfill_done: false,
        daily_synced_to: null,
        [VERSION_COL]: 0,
        ...(acc.keepToken ? {} : { token_enc: null, token_expires_at: null }),
        updated_at: new Date().toISOString(),
      }
      await writeAccount(row, (r) => db.from('garmin_accounts').upsert(r, { onConflict: 'user_id' }))
    },
    async updateAccount(userId, patch) {
      const row: Record<string, unknown> = { updated_at: new Date().toISOString() }
      if (patch.lastSyncAt !== undefined) row.last_sync_at = patch.lastSyncAt
      if (patch.backfillDone !== undefined) row.backfill_done = patch.backfillDone
      if (patch.sleepBackfillDone !== undefined) row.sleep_backfill_done = patch.sleepBackfillDone
      if (patch.keyExpiresAt !== undefined) row.key_expires_at = patch.keyExpiresAt
      if (patch.sleepBackfillVersion !== undefined) row[VERSION_COL] = patch.sleepBackfillVersion
      if (patch.activityParserVersion !== undefined) row.activity_parser_version = patch.activityParserVersion
      if (patch.weightSyncVersion !== undefined) row.weight_sync_version = patch.weightSyncVersion
      if (patch.dailySyncedTo !== undefined) row.daily_synced_to = patch.dailySyncedTo
      await writeAccount(row, (r) => db.from('garmin_accounts').update(r).eq('user_id', userId))
    },
    async pauseMint(userId, untilIso) {
      const { error } = await db.from('garmin_accounts').update({ token_mint_paused_until: untilIso }).eq('user_id', userId)
      if (error) throw error
    },
    async userFromRelayTokenHash(hash) {
      for (const table of ['pc_tokens', 'widget_tokens'] as const) {
        const { data, error } = await db.from(table).select('user_id').eq('token_hash', hash).is('revoked_at', null).maybeSingle()
        if (error) throw error
        const id = (data as { user_id: string } | null)?.user_id
        if (id) return id
      }
      return null
    },
    async getTokenCache(userId) {
      const { data, error } = await db
        .from('garmin_accounts')
        .select('token_enc, token_expires_at, token_mint_paused_until')
        .eq('user_id', userId)
        .maybeSingle()
      if (error) throw error
      const r = data as { token_enc: string | null; token_expires_at: string | null; token_mint_paused_until: string | null } | null
      return r ? { tokenEnc: r.token_enc, tokenExpiresAt: r.token_expires_at, mintPausedUntil: r.token_mint_paused_until } : null
    },
    async saveToken(userId, tokenEnc, expiresAt) {
      const { error } = await db
        .from('garmin_accounts')
        .update({ token_enc: tokenEnc, token_expires_at: expiresAt })
        .eq('user_id', userId)
      if (error) throw error
    },
    async deleteAccount(userId) {
      const { error } = await db.from('garmin_accounts').delete().eq('user_id', userId)
      if (error) throw error
    },
    async existingExternalIds(userId, ids) {
      if (!ids.length) return new Set()
      const { data, error } = await db
        .from('workouts')
        .select('external_id')
        .eq('user_id', userId)
        .eq('source', 'garmin')
        .in('external_id', ids)
      if (error) throw error
      return new Set((data as { external_id: string }[]).map((r) => r.external_id))
    },
    async upsertWorkouts(userId, rows) {
      // Solo columnas de Garmin: en conflicto PostgREST actualiza las columnas enviadas, así que
      // rpe y note (del usuario) no se tocan.
      const { error } = await db
        .from('workouts')
        .upsert(
          rows.map((r) => ({ ...r, user_id: userId })),
          { onConflict: 'user_id,source,external_id' },
        )
      if (error) throw error
    },
    async latestMetricDate(userId) {
      const { data, error } = await db
        .from('garmin_metrics')
        .select('date')
        .eq('user_id', userId)
        .order('date', { ascending: false })
        .limit(1)
      if (error) throw error
      return (data as { date: string }[] | null)?.[0]?.date ?? null
    },
    async upsertMetrics(userId, rows) {
      const now = new Date().toISOString()
      const { error } = await db
        .from('garmin_metrics')
        .upsert(
          rows.map((r) => ({ ...r, user_id: userId, updated_at: now })),
          { onConflict: 'user_id,date' },
        )
      if (error) throw error
    },
    async latestDailyDate(userId) {
      // Solo cuentan días con pasos: así las filas vacías del mapeo antiguo se vuelven a pedir (backfill de 90 días).
      const { data, error } = await db.from('garmin_daily').select('date').eq('user_id', userId).not('steps', 'is', null).order('date', { ascending: false }).limit(1)
      if (error) throw error
      return (data as { date: string }[] | null)?.[0]?.date ?? null
    },
    async hrSaved(userId, since) {
      const { data, error } = await db.from('garmin_hr').select('date, updated_at').eq('user_id', userId).gte('date', since)
      if (error) throw error
      return (data ?? []) as { date: string; updated_at: string }[]
    },
    async cronOk(secret) {
      const { data, error } = await db.rpc('garmin_cron_ok', { p: secret })
      if (error) {
        console.error('garmin cron check', error.message)
        return false
      }
      return data === true
    },
    async liveUsers() {
      const { data: set, error: setErr } = await db
        .from('sleep_settings')
        .select('user_id')
        .eq('stand_up_alert', true)
        .eq('stand_up_mode', 'auto')
      if (setErr) throw setErr
      const ids = ((set ?? []) as { user_id: string }[]).map((r) => r.user_id)
      if (!ids.length) return []
      const [accRes, profRes] = await Promise.all([
        db.from('garmin_accounts').select('user_id, api_key_enc, key_expires_at, token_enc, token_expires_at, token_mint_paused_until').in('user_id', ids),
        db.from('profiles').select('id, timezone').in('id', ids),
      ])
      if (accRes.error) throw accRes.error
      if (profRes.error) throw profRes.error
      const tz = new Map(((profRes.data ?? []) as { id: string; timezone: string | null }[]).map((p) => [p.id, p.timezone ?? '']))
      const now = Date.now()
      type Row = {
        user_id: string
        api_key_enc: string
        key_expires_at: string | null
        token_enc: string | null
        token_expires_at: string | null
        token_mint_paused_until: string | null
      }
      return ((accRes.data ?? []) as Row[])
        .filter((a) => !a.key_expires_at || Date.parse(a.key_expires_at) > now)
        .map((a) => ({
          userId: a.user_id,
          apiKeyEnc: a.api_key_enc,
          tz: tz.get(a.user_id) ?? '',
          tokenEnc: a.token_enc,
          tokenExpiresAt: a.token_expires_at,
          tokenMintPausedUntil: a.token_mint_paused_until,
        }))
    },
    async insertStepSnapshot(userId, snap) {
      const { error } = await db.from('garmin_steps_live').insert({ user_id: userId, ...snap })
      if (error) throw error
    },
    async pruneStepSnapshots(beforeIso) {
      const { error } = await db.from('garmin_steps_live').delete().lt('t', beforeIso)
      if (error) console.error('garmin live prune', error.message)
    },
    async upsertHr(userId, rows) {
      const now = new Date().toISOString()
      const { error } = await db.from('garmin_hr').upsert(
        rows.map((r) => ({ ...r, user_id: userId, updated_at: now })),
        { onConflict: 'user_id,date' },
      )
      if (error) throw error
    },
    async upsertDaily(userId, rows) {
      const now = new Date().toISOString()
      // Un lote por juego de columnas: PostgREST manda la unión de columnas del lote y pondría a null las que
      // una fila no trae porque esa parte de Garmin falló.
      const groups = new Map<string, typeof rows>()
      for (const r of rows) {
        const k = Object.keys(r).sort().join()
        groups.set(k, [...(groups.get(k) ?? []), r])
      }
      for (const group of groups.values()) {
        for (let i = 0; i < group.length; i += 500) {
          const { error } = await db
            .from('garmin_daily')
            .upsert(
              group.slice(i, i + 500).map((r) => ({ ...r, user_id: userId, updated_at: now })),
              { onConflict: 'user_id,date' },
            )
          if (error) throw error
        }
      }
    },
    async latestWeightDate(userId) {
      const { data, error } = await db
        .from('body_weights')
        .select('date')
        .eq('user_id', userId)
        .order('date', { ascending: false })
        .limit(1)
      if (error) throw error
      return (data as { date: string }[] | null)?.[0]?.date ?? null
    },
    async upsertWeights(userId, rows) {
      // Un peso apuntado a mano manda: cada sync vuelve a pedir los últimos días y lo pisaría.
      const { data, error: manualErr } = await db
        .from('body_weights')
        .select('date')
        .eq('user_id', userId)
        .eq('source', 'manual')
        .in('date', rows.map((r) => r.date))
      if (manualErr) throw manualErr
      const manual = new Set(((data ?? []) as { date: string }[]).map((r) => r.date))
      const fresh = rows.filter((r) => !manual.has(r.date))
      if (!fresh.length) return
      const { error } = await db
        .from('body_weights')
        .upsert(
          fresh.map((r) => ({ ...r, user_id: userId, source: 'garmin' })),
          { onConflict: 'user_id,date' },
        )
      if (error) throw error
    },
    async upsertProfile(userId, profile) {
      // Solo lo que Garmin trae (no borra lo que el usuario haya puesto a mano si Garmin no lo tiene).
      const row: Record<string, unknown> = { user_id: userId, garmin_synced_at: new Date().toISOString() }
      for (const [k, v] of Object.entries(profile)) if (v !== null) row[k] = v
      const { error } = await db.from('athlete_profile').upsert(row, { onConflict: 'user_id' })
      if (error) throw error
    },
    async upsertSleep(userId, rows) {
      const dates = rows.map((r) => r.date)
      const { data, error } = await db
        .from('sleep_logs')
        .select('date, source, bed_at, wake_at')
        .eq('user_id', userId)
        .in('date', dates)
      if (error) throw error
      const plan = planSleepUpsert((data ?? []) as ExistingSleepRow[], rows)
      const now = new Date().toISOString()
      const withUser = <T extends object>(batch: T[]) => batch.map((r) => ({ ...r, user_id: userId, updated_at: now }))
      // Upsert de PostgREST: en conflicto solo actualiza las columnas enviadas (quality, note y las horas
      // del usuario se conservan). Cada lote tiene las mismas columnas en todas sus filas.
      for (const batch of [withUser(plan.full), withUser(plan.statsOnly), withUser(plan.fillBed), withUser(plan.fillWake)]) {
        if (!batch.length) continue
        const { error: e } = await db.from('sleep_logs').upsert(batch, { onConflict: 'user_id,date' })
        if (e) throw e
      }
      return rows.length
    },
  }
}
