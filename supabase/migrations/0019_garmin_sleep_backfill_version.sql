-- Versión del backfill de sueño Garmin: < 2 fuerza una re-descarga de 60 días (rellena puntuaciones nulas).
alter table public.garmin_accounts add column if not exists sleep_backfill_version integer not null default 0;
