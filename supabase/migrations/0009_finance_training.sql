-- Finanzas (bandeja hacia PersAcc) y entrenamientos (manual + Strava).

-- ---------- Finanzas ----------
-- Apuntes rápidos hechos en LifeDeck. PersAcc (escritorio) los lee por /api/finance con un token
-- propio, los importa a su SQLite y los marca como importados o descartados.
create table if not exists public.finance_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  kind text not null check (kind in ('GASTO', 'INGRESO', 'INVERSION_AHORRO', 'TRASPASO_ENTRADA', 'TRASPASO_SALIDA')),
  amount numeric(12, 2) not null check (amount > 0 and amount < 10000000),
  concept text not null check (char_length(concept) between 1 and 300),
  category text check (category is null or char_length(category) <= 100),
  relevance text check (relevance is null or relevance in ('NE', 'LI', 'SUP', 'TON')),
  status text not null default 'pending' check (status in ('pending', 'imported', 'discarded')),
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists finance_entries_user_status on public.finance_entries (user_id, status, date desc);

-- Categorías que sube PersAcc (su catálogo), para elegir al apuntar.
create table if not exists public.finance_categories (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null,
  name text not null check (char_length(name) between 1 and 100),
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, name)
);

-- Resumen mensual que sube PersAcc (ingresos, gastos, ahorro, top categorías...). data = JSON libre.
create table if not exists public.finance_snapshots (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, month)
);

-- Tokens de API por ámbito (p. ej. 'finance' para PersAcc). Solo se guarda el sha256.
create table if not exists public.api_tokens (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  scope text not null check (scope in ('finance')),
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  primary key (user_id, scope)
);

alter table public.finance_entries enable row level security;
alter table public.finance_categories enable row level security;
alter table public.finance_snapshots enable row level security;
alter table public.api_tokens enable row level security;

create policy "own finance entries" on public.finance_entries
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own finance categories" on public.finance_categories
  for select using (user_id = auth.uid());
create policy "own finance snapshots" on public.finance_snapshots
  for select using (user_id = auth.uid());
create policy "own api tokens" on public.api_tokens
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- Entrenamientos ----------
-- kind: run | strength | boxing | other. source: manual | strava.
-- data (jsonb) según tipo:
--   strength: { "exercises": [ { "name": "Press banca", "sets": [ { "reps": 8, "kg": 60 } ] } ] }
--   boxing:   { "rounds": 6, "round_min": 3, "rest_min": 1, "focus": "sacos|sparring|tecnica|comba|pads" }
--   run:      { "pace_s_km": 330, "elev_m": 45, "sport": "Run", "polyline": "..." }
create table if not exists public.workouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('run', 'strength', 'boxing', 'other')),
  source text not null default 'manual' check (source in ('manual', 'strava')),
  external_id text,
  title text check (title is null or char_length(title) <= 200),
  started_at timestamptz not null,
  duration_min numeric(6, 1) check (duration_min is null or (duration_min >= 0 and duration_min < 10000)),
  distance_km numeric(7, 2) check (distance_km is null or distance_km >= 0),
  avg_hr smallint check (avg_hr is null or avg_hr between 20 and 250),
  max_hr smallint check (max_hr is null or max_hr between 20 and 250),
  calories integer check (calories is null or calories >= 0),
  rpe smallint check (rpe is null or rpe between 1 and 10),
  note text check (note is null or char_length(note) <= 2000),
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, source, external_id)
);
create index if not exists workouts_user_started on public.workouts (user_id, started_at desc);

alter table public.workouts enable row level security;
create policy "own workouts" on public.workouts
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Cuenta de Strava (una por usuario). Tokens cifrados por el servidor; sin políticas: solo service role.
create table if not exists public.strava_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  athlete_id bigint,
  athlete_name text,
  refresh_token_enc text not null,
  last_sync_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.strava_accounts enable row level security;
