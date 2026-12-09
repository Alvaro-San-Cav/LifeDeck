-- Sueño importado de Garmin Connect (Personal API, /sleep-service).
-- source: 'manual' si el usuario ha tocado las horas; 'garmin' si las rellenó la sync. La sync solo
-- sobrescribe horas de filas 'garmin'; en las manuales actualiza únicamente las métricas (garmin).
alter table public.sleep_logs
  add column if not exists source text not null default 'manual',
  add column if not exists garmin jsonb;

alter table public.sleep_logs drop constraint if exists sleep_logs_source_check;
alter table public.sleep_logs
  add constraint sleep_logs_source_check check (source in ('manual', 'garmin'));

-- Primera sync de sueño: trae los últimos 60 días; después, incremental.
alter table public.garmin_accounts
  add column if not exists sleep_backfill_done boolean not null default false;
