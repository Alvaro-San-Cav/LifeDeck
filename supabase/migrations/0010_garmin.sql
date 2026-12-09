-- Garmin Connect Personal API: sustituye a Strava como fuente automática de entrenos.
-- La clave personal (la crea el usuario en Garmin Connect, caduca en <= 1 año) va cifrada por el
-- servidor; RLS sin políticas: solo la service role (Vercel) la lee.
create table if not exists public.garmin_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  api_key_enc text not null,
  display_name text,
  key_expires_at timestamptz,
  last_sync_at timestamptz,
  backfill_done boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.garmin_accounts enable row level security;

alter table public.workouts drop constraint if exists workouts_source_check;
alter table public.workouts
  add constraint workouts_source_check check (source in ('manual', 'strava', 'garmin'));

drop table if exists public.strava_accounts;
