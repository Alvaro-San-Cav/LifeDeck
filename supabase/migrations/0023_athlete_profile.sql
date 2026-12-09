-- Perfil de deportista para el análisis (normas de VO2max por edad y sexo, peso, FC máx…).
-- Lo rellena la sync de Garmin (service role) y el usuario puede corregirlo a mano.
create table if not exists public.athlete_profile (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  sex text check (sex is null or sex in ('male', 'female')),
  birth_date date,
  height_cm numeric(4, 1) check (height_cm is null or height_cm between 100 and 250),
  weight_kg numeric(4, 1) check (weight_kg is null or weight_kg between 20 and 300),
  -- FC máxima medida (si no, se estima por edad).
  max_hr smallint check (max_hr is null or max_hr between 120 and 230),
  vo2max_running numeric(4, 1) check (vo2max_running is null or vo2max_running between 10 and 100),
  vo2max_cycling numeric(4, 1) check (vo2max_cycling is null or vo2max_cycling between 10 and 100),
  lthr smallint check (lthr is null or lthr between 80 and 230),
  garmin_synced_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.athlete_profile enable row level security;
create policy "own athlete profile" on public.athlete_profile
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
