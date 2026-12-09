-- Contexto para Claude: hechos sobre ti que los datos no dicen (teletrabajas, dónde vives, objetivos, gustos…).
-- Tú los ves, añades, editas y borras en Ajustes. Claude los lee con /api/insights y solo puede AÑADIR notas
-- (source = 'claude') con el token de ámbito 'insights'; nunca editar ni borrar.

create table if not exists public.user_context_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  text text not null check (char_length(btrim(text)) between 1 and 500),
  source text not null default 'user' check (source in ('user', 'claude')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists user_context_notes_user_created on public.user_context_notes (user_id, created_at);

alter table public.user_context_notes enable row level security;
create policy "own context notes" on public.user_context_notes
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.user_context_notes from anon;

-- Como mucho 200 notas por usuario (lo comprueba la BD, venga de la app o del endpoint).
create or replace function public.user_context_notes_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.user_context_notes where user_id = new.user_id) >= 200 then
    raise exception 'too many context notes' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke execute on function public.user_context_notes_limit() from public, anon, authenticated;

drop trigger if exists user_context_notes_limit on public.user_context_notes;
create trigger user_context_notes_limit before insert on public.user_context_notes
  for each row execute function public.user_context_notes_limit();
