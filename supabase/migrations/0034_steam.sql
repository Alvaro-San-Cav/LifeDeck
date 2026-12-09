-- Steam: cuenta (SteamID público), juegos con su total y minutos jugados entre syncs. Escribe solo el servidor.

create table if not exists public.steam_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  steam_id text not null check (steam_id ~ '^7656119[0-9]{10}$'),
  persona text,
  avatar_url text,
  last_sync_at timestamptz,
  now_playing_appid integer,
  now_playing text,
  created_at timestamptz not null default now()
);
alter table public.steam_accounts enable row level security;
create policy "own steam account select" on public.steam_accounts for select using (user_id = auth.uid());

create table if not exists public.steam_games (
  user_id uuid not null references auth.users (id) on delete cascade,
  appid integer not null,
  name text not null,
  playtime_forever integer not null default 0,
  playtime_2weeks integer not null default 0,
  img_icon_url text,
  last_played timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, appid)
);
alter table public.steam_games enable row level security;
create policy "own steam games select" on public.steam_games for select using (user_id = auth.uid());

-- Minutos jugados a un juego entre la sync anterior y `at`.
create table if not exists public.steam_playtime (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  appid integer not null,
  at timestamptz not null,
  minutes integer not null check (minutes > 0)
);
create index if not exists steam_playtime_user_time on public.steam_playtime (user_id, at desc);
alter table public.steam_playtime enable row level security;
create policy "own steam playtime select" on public.steam_playtime for select using (user_id = auth.uid());

-- Secreto del cron generado dentro de la BD (nunca en el repo).
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'steam_cron_secret')
where not exists (select 1 from vault.secrets where name = 'steam_cron_secret');

create or replace function public.steam_cron_ok(p text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'steam_cron_secret' and decrypted_secret = p)
$$;
revoke all on function public.steam_cron_ok(text) from public, anon, authenticated;
grant execute on function public.steam_cron_ok(text) to service_role;

-- Cada hora: la diferencia de minutos por juego entre syncs da cuándo jugaste.
select cron.unschedule(jobid) from cron.job where jobname = 'steam-sync';
select cron.schedule(
  'steam-sync',
  '23 * * * *',
  $$
  select net.http_post(
    url := 'https://tu-app.vercel.app/api/steam?op=cron',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'steam_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  ) as request_id;
  $$
);
