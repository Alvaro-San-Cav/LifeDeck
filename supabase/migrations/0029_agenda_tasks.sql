-- Agenda propia: tareas y recordatorios que viven en LifeDeck (funcionan sin Google Calendar).
-- date null = bandeja «sin fecha»; time null = cualquier hora del día; done_at marca la tarea hecha.
create table if not exists public.agenda_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  notes text check (notes is null or char_length(notes) <= 2000),
  date date,
  time time,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  check (time is null or date is not null)
);

create index if not exists agenda_tasks_user_date on public.agenda_tasks (user_id, date);

alter table public.agenda_tasks enable row level security;
create policy "own agenda tasks" on public.agenda_tasks
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
