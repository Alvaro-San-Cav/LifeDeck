-- Pulso continuo de Garmin (lo que el reloj mide todo el día, cada ~2 min): una fila por día.
-- t = instantes en segundos epoch (UTC), bpm = pulsaciones; mismas posiciones. ~700 valores/día.
create table if not exists public.garmin_hr (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  t integer[] not null,
  bpm smallint[] not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, date),
  check (cardinality(t) = cardinality(bpm))
);

alter table public.garmin_hr enable row level security;
create policy "own garmin hr select" on public.garmin_hr for select using (user_id = auth.uid());
create policy "own garmin hr delete" on public.garmin_hr for delete using (user_id = auth.uid());
-- Las escrituras las hace /api/garmin con la service role (como garmin_daily).
