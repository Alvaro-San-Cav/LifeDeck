-- Garmin: resumen de cada día (pasos, pulso, estrés, Body Battery, intensidad, calorías) y HRV nocturna.
-- Lo escribe el servidor (service role) en la sync de Garmin; el usuario solo lo lee.
create table if not exists public.garmin_daily (
  user_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  steps integer,
  step_goal integer,
  distance_m integer,
  rhr smallint,
  rhr_7d smallint,
  hr_min smallint,
  hr_max smallint,
  stress_avg smallint,
  stress_max smallint,
  bb_high smallint,
  bb_low smallint,
  bb_charged smallint,
  bb_drained smallint,
  intensity_moderate smallint,
  intensity_vigorous smallint,
  floors smallint,
  kcal_active integer,
  kcal_total integer,
  spo2_avg smallint,
  hrv_night smallint,
  hrv_week smallint,
  hrv_status text,
  updated_at timestamptz not null default now(),
  primary key (user_id, date)
);
alter table public.garmin_daily enable row level security;
create policy "own garmin daily select" on public.garmin_daily for select using (user_id = auth.uid());
create policy "own garmin daily delete" on public.garmin_daily for delete using (user_id = auth.uid());
