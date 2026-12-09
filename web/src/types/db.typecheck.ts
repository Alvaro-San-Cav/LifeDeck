// Comprobación de tipos: falla tsc si supabase-js no infiere filas.
import { supabase } from '../lib/supabase'
import type { Habit } from './db'

export async function _typecheck(): Promise<Habit[]> {
  const { data } = await supabase.from('habits').select('*')
  await supabase.from('habit_logs').upsert({ habit_id: 'x', date: '2026-01-01', value: 1 }, { onConflict: 'habit_id,date' })
  return data ?? []
}
