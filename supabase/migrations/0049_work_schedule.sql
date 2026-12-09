-- Horario de trabajo: bloques por día de la semana, festivos y días libres.
-- Lo leen la app (agenda, hueco para salir, parte del día) y la función nudges (aviso de levantarse).
create table if not exists public.work_schedule (
  user_id uuid primary key references auth.users (id) on delete cascade default auth.uid(),
  -- {"0": [["09:00","14:00"],["15:00","18:00"]], ...} con 0 = lunes.
  blocks jsonb not null default '{}'::jsonb,
  use_holidays boolean not null default true,
  local text check (local in ('madrid')),
  -- [{"from":"2026-12-22","to":"2026-12-31","label":"Vacaciones"}]
  days_off jsonb not null default '[]'::jsonb,
  -- Comunidad ISO 3166-2 (ES-MD) para los festivos regionales en el servidor.
  region text,
  updated_at timestamptz not null default now()
);

alter table public.work_schedule enable row level security;
create policy "own work_schedule select" on public.work_schedule for select using (user_id = auth.uid());
create policy "own work_schedule insert" on public.work_schedule for insert with check (user_id = auth.uid());
create policy "own work_schedule update" on public.work_schedule for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own work_schedule delete" on public.work_schedule for delete using (user_id = auth.uid());
