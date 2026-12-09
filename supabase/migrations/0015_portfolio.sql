-- Resumen de patrimonio que sube Global-Position (escritorio) con el token de finanzas.
-- Un documento por usuario; lo escribe solo la service role (/api/finance), la app lo lee.
create table if not exists public.portfolio_snapshots (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.portfolio_snapshots enable row level security;
create policy "own portfolio" on public.portfolio_snapshots for select using (user_id = auth.uid());
