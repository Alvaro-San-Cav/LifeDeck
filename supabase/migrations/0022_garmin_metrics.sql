-- VO2max diario de Garmin (metrics-service/maxmet). Lo escribe la sync (service role); el usuario solo lee.
create table if not exists public.garmin_metrics (
  user_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  vo2max numeric(4, 1) check (vo2max is null or vo2max between 10 and 100),
  vo2max_cycling numeric(4, 1) check (vo2max_cycling is null or vo2max_cycling between 10 and 100),
  fitness_age smallint check (fitness_age is null or fitness_age between 5 and 120),
  updated_at timestamptz not null default now(),
  primary key (user_id, date)
);

alter table public.garmin_metrics enable row level security;
create policy "read own garmin metrics" on public.garmin_metrics
  for select using (user_id = auth.uid());
