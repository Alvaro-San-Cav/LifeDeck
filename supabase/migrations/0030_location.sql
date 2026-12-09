-- Mapa: historial de ubicación que envía Overland (app de iPhone) a /api/location.
-- El endpoint usa la service role tras validar el token; el cliente solo lee y borra lo suyo.

create table if not exists public.location_tokens (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  -- sha256 hex del token (el token en claro solo se muestra al crearlo).
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

alter table public.location_tokens enable row level security;
create policy "own location token" on public.location_tokens
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists public.location_points (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  t timestamptz not null,
  lat double precision not null check (lat between -90 and 90),
  lon double precision not null check (lon between -180 and 180),
  -- Precisión horizontal en metros (null si el móvil no la da).
  acc real check (acc is null or acc >= 0),
  alt real,
  -- m/s (null o negativo = desconocida).
  speed real,
  -- Lo que detecta iOS: walking, running, cycling, driving, stationary…
  motion text check (motion is null or char_length(motion) <= 40),
  battery real check (battery is null or battery between 0 and 1),
  unique (user_id, t)
);

create index if not exists location_points_user_t on public.location_points (user_id, t);

alter table public.location_points enable row level security;
create policy "read own location" on public.location_points
  for select using (user_id = auth.uid());
create policy "delete own location" on public.location_points
  for delete using (user_id = auth.uid());
