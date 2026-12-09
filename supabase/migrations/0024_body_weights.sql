-- Pesajes diarios (báscula o manuales en Garmin Connect, o a mano en LifeDeck). Un valor por día.
create table if not exists public.body_weights (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  weight_kg numeric(4, 1) not null check (weight_kg between 20 and 300),
  body_fat numeric(3, 1) check (body_fat is null or body_fat between 2 and 70),
  source text not null default 'manual' check (source in ('garmin', 'manual')),
  primary key (user_id, date)
);

alter table public.body_weights enable row level security;
create policy "own body weights" on public.body_weights
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
