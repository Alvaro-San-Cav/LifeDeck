-- LifeDeck v2: notas y "saltar día" en hábitos, historial de metas, diario/ánimo.
-- Solo cambios aditivos (columnas con default y tablas nuevas): compatible con la versión anterior de la app.

-- ---------- Hábitos: nota del día y día saltado ----------
-- skipped = el usuario marca el día como "no aplica" (enfermo, viaje...): no cuenta como fallo ni rompe la racha.
alter table public.habit_logs
  add column if not exists note text check (note is null or char_length(note) <= 500),
  add column if not exists skipped boolean not null default false;

-- ---------- Metas: orden, archivo y notas ----------
alter table public.goals
  add column if not exists sort_order integer not null default 0,
  add column if not exists archived boolean not null default false,
  add column if not exists note text check (note is null or char_length(note) <= 1000);

-- ---------- Historial de progreso de metas ----------
-- Una fila por actualización: value = valor tras el cambio, delta = cambio aplicado.
create table if not exists public.goal_entries (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references public.goals (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null default current_date,
  value numeric not null,
  delta numeric not null default 0,
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists goal_entries_goal_idx on public.goal_entries (goal_id, created_at);

alter table public.goal_entries enable row level security;
create policy "own goal entries" on public.goal_entries
  for all using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.goals g where g.id = goal_id and g.user_id = auth.uid())
  );

-- ---------- Diario: ánimo + nota por día ----------
create table if not exists public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  mood smallint check (mood between 1 and 5),
  note text check (note is null or char_length(note) <= 4000),
  updated_at timestamptz not null default now(),
  unique (user_id, date)
);

alter table public.journal_entries enable row level security;
create policy "own journal" on public.journal_entries
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
