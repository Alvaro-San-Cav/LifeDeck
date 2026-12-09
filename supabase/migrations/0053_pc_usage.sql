-- Uso del ordenador: tramos que manda el agente de Windows (agent/lifedeck-pc.ps1) a /api/pc.
--  · active: había teclado o ratón (huecos de menos de 5 min se funden en el mismo tramo).
--  · media:  sin tocar nada, desbloqueado y con sonido (una peli, un vídeo, música).
--  · on:     el equipo estaba encendido y despierto, se usara o no.
-- El endpoint escribe con la service role tras validar el token; el cliente solo lee y borra lo suyo.

create table if not exists public.pc_tokens (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  -- sha256 hex del token (el token en claro solo se muestra al crearlo).
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

alter table public.pc_tokens enable row level security;
create policy "own pc token" on public.pc_tokens
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.pc_tokens from anon;

-- Generar un token nuevo (otro token_hash) reactiva la fila, igual que en widget y ubicación.
drop trigger if exists pc_tokens_unrevoke on public.pc_tokens;
create trigger pc_tokens_unrevoke before insert or update on public.pc_tokens
  for each row execute function public.token_unrevoke_on_rotate();

create table if not exists public.pc_sessions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Nombre del equipo, por si algún día hay más de uno.
  device text not null check (char_length(device) between 1 and 60),
  kind text not null check (kind in ('active', 'media', 'on')),
  started_at timestamptz not null,
  ended_at timestamptz not null,
  check (ended_at > started_at),
  -- Un tramo abierto se reenvía con el mismo inicio y un final cada vez más tarde: se actualiza, no se duplica.
  unique (user_id, device, kind, started_at)
);

create index if not exists pc_sessions_user_start on public.pc_sessions (user_id, started_at desc);

alter table public.pc_sessions enable row level security;
create policy "own pc_sessions select" on public.pc_sessions for select using (user_id = auth.uid());
create policy "own pc_sessions delete" on public.pc_sessions for delete using (user_id = auth.uid());
revoke all on public.pc_sessions from anon;
