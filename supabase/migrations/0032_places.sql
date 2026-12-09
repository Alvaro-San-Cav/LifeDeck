-- Mapa · fase 2: lugares con nombre (casa, trabajo, gimnasio…) y lectura resumida de puntos para
-- periodos largos (mapa de calor, tiempo en cada lugar).

create table if not exists public.places (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  kind text not null default 'otro' check (kind in ('casa', 'trabajo', 'gimnasio', 'ocio', 'comida', 'familia', 'otro')),
  lat double precision not null check (lat between -90 and 90),
  lon double precision not null check (lon between -180 and 180),
  radius_m smallint not null default 100 check (radius_m between 30 and 1000),
  -- Zona privada: /api/location descarta cualquier punto que caiga dentro.
  private boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists places_user on public.places (user_id);

alter table public.places enable row level security;
create policy "own places" on public.places
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Un punto por intervalo de `step_s` segundos entre dos instantes (el primero de cada intervalo).
-- security invoker: se aplica la RLS de location_points (cada uno solo ve lo suyo).
create or replace function public.location_points_thin(p_from timestamptz, p_to timestamptz, p_step_s integer)
returns table (t timestamptz, lat double precision, lon double precision, acc real, motion text)
language sql
stable
security invoker
set search_path = public
as $$
  select distinct on (floor(extract(epoch from lp.t) / greatest(p_step_s, 1)))
    lp.t, lp.lat, lp.lon, lp.acc, lp.motion
  from public.location_points lp
  where lp.user_id = auth.uid() and lp.t >= p_from and lp.t < p_to
  order by floor(extract(epoch from lp.t) / greatest(p_step_s, 1)), lp.t
$$;

grant execute on function public.location_points_thin(timestamptz, timestamptz, integer) to authenticated;
