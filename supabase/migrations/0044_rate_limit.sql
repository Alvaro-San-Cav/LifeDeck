-- Rate limit de /api/* (auditoría 2026-11-17): contador por clave (hash de la IP) y ventana fija.
-- Solo lo usa el servidor con service role; ni anon ni authenticated pueden leerlo ni llamarlo.
create table if not exists public.rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  hits integer not null default 0
);
alter table public.rate_limits enable row level security;
revoke all on table public.rate_limits from anon, authenticated;

create or replace function public.rate_hit(p_key text, p_limit integer, p_window_s integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  h integer;
begin
  insert into public.rate_limits as r (key, window_start, hits)
  values (p_key, now(), 1)
  on conflict (key) do update
    set hits = case when r.window_start < now() - make_interval(secs => p_window_s) then 1 else r.hits + 1 end,
        window_start = case when r.window_start < now() - make_interval(secs => p_window_s) then now() else r.window_start end
  returning hits into h;
  -- Limpieza ocasional de claves viejas.
  if random() < 0.01 then
    delete from public.rate_limits where window_start < now() - interval '1 day';
  end if;
  return h <= p_limit;
end $$;

revoke execute on function public.rate_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_hit(text, integer, integer) to service_role;
