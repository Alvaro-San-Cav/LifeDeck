-- Consumo: cada toma de alcohol, cafeína o nicotina con su hora.
-- amount es la dosis de la toma: gramos de alcohol puro, mg de cafeína o mg de nicotina.
-- kind es el tipo de unidad del catálogo de la app (caña, espresso, cigarrillo…); texto libre para poder ampliarlo.
create table if not exists public.intake_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  substance text not null check (substance in ('alcohol', 'caffeine', 'nicotine')),
  kind text not null check (char_length(kind) between 1 and 40),
  amount numeric(7, 2) not null check (amount >= 0 and amount <= 2000),
  taken_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists intake_logs_user_taken on public.intake_logs (user_id, taken_at desc);

alter table public.intake_logs enable row level security;
create policy "own intake_logs select" on public.intake_logs for select using (user_id = auth.uid());
create policy "own intake_logs insert" on public.intake_logs for insert with check (user_id = auth.uid());
create policy "own intake_logs update" on public.intake_logs for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own intake_logs delete" on public.intake_logs for delete using (user_id = auth.uid());

revoke all on public.intake_logs from anon;
