-- Spotify: cuenta conectada (token cifrado, solo servidor), reproducciones y sync horaria.

-- Cuenta: la lee y escribe solo el servidor (service role). Sin políticas para clientes.
create table if not exists public.spotify_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  spotify_id text,
  display_name text,
  refresh_token_enc text not null,
  -- played_at (ms) de la última reproducción guardada: cursor `after` de recently-played.
  cursor_ms bigint,
  last_sync_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.spotify_accounts enable row level security;

-- Reproducciones: de la API (últimas 50, cada hora) o importadas del export de privacidad.
create table if not exists public.spotify_plays (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Fin de la reproducción (como lo da Spotify).
  played_at timestamptz not null,
  track_id text,
  track text not null,
  artist text not null,
  album text,
  duration_ms integer,
  ms_played integer,
  context text,
  source text not null default 'api' check (source in ('api', 'import')),
  unique (user_id, played_at)
);
create index if not exists spotify_plays_user_time on public.spotify_plays (user_id, played_at desc);
alter table public.spotify_plays enable row level security;
create policy "own spotify plays select" on public.spotify_plays for select using (user_id = auth.uid());
create policy "own spotify plays insert" on public.spotify_plays for insert with check (user_id = auth.uid());
create policy "own spotify plays delete" on public.spotify_plays for delete using (user_id = auth.uid());

-- Secreto del cron generado dentro de la BD (nunca en el repo).
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'spotify_cron_secret')
where not exists (select 1 from vault.secrets where name = 'spotify_cron_secret');

-- El servidor (service role) comprueba el secreto que manda el cron sin poder leerlo.
create or replace function public.spotify_cron_ok(p text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'spotify_cron_secret' and decrypted_secret = p)
$$;
revoke all on function public.spotify_cron_ok(text) from public, anon, authenticated;
grant execute on function public.spotify_cron_ok(text) to service_role;

-- Cada hora: recently-played solo guarda las últimas 50 canciones.
select cron.unschedule(jobid) from cron.job where jobname = 'spotify-sync';
select cron.schedule(
  'spotify-sync',
  '7 * * * *',
  $$
  select net.http_post(
    url := 'https://tu-app.vercel.app/api/spotify?op=cron',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'spotify_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  ) as request_id;
  $$
);
