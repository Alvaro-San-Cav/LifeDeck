-- Pistas de clasificación que sube PersAcc: concepto normalizado → tipo, categoría, relevancia y nº de usos.
-- LifeDeck las usa para adivinar la categoría al apuntar (así PersAcc no tiene que preguntar a la IA).
-- Un documento JSON por usuario: { "hints": [ { "c": "cafe", "k": "GASTO", "cat": "Cafetería", "r": "LI", "n": 12 } ] }
create table if not exists public.finance_hints (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{"hints": []}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.finance_hints enable row level security;
create policy "own finance hints" on public.finance_hints
  for select using (user_id = auth.uid());
