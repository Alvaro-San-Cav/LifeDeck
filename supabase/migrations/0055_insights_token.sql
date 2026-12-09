-- Acceso de lectura para Claude: token de ámbito 'insights' para /api/insights (datos, resúmenes, periodos).
--
-- Seguridad:
--  · Solo lectura: el endpoint no escribe datos (solo el registro de accesos y last_used_at del token).
--  · Caduca siempre: expires_at obligatorio y como mucho 90 días desde que se crea o rota (lo impone la BD,
--    no la app). created_at lo fija el servidor, el cliente no puede adelantarlo.
--  · Lo sensible es opcional: ubicación, sitios, viajes, contactos y diario solo con allow_sensitive.
--  · Registro de accesos (api_token_access): qué se pidió, cuándo, resultado y hash de la IP. Visible en Ajustes.
--  · El token empieza por 'ldi_' para reconocerlo si aparece donde no debe.

-- 1) api_tokens: nuevo ámbito, caducidad y permiso de datos sensibles.
alter table public.api_tokens drop constraint if exists api_tokens_scope_check;
alter table public.api_tokens add constraint api_tokens_scope_check check (scope in ('finance', 'portfolio', 'insights'));
alter table public.api_tokens add column if not exists expires_at timestamptz;
alter table public.api_tokens add column if not exists allow_sensitive boolean not null default false;

create or replace function public.api_tokens_insights_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.scope <> 'insights' then
    return new;
  end if;
  if tg_op = 'INSERT' or new.token_hash is distinct from old.token_hash then
    new.created_at := now();
  end if;
  if new.expires_at is null or new.expires_at <= now() or new.expires_at > now() + interval '90 days' then
    raise exception 'insights token must expire within 90 days' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke execute on function public.api_tokens_insights_guard() from public, anon, authenticated;

drop trigger if exists api_tokens_insights_guard on public.api_tokens;
create trigger api_tokens_insights_guard before insert or update on public.api_tokens
  for each row execute function public.api_tokens_insights_guard();

-- 2) Registro de accesos con tokens de API. Lo escribe el endpoint (service role); tú lo lees y lo borras.
create table if not exists public.api_token_access (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  scope text not null check (char_length(scope) <= 20),
  at timestamptz not null default now(),
  request text not null check (char_length(request) <= 300),
  status smallint not null check (status between 100 and 599),
  ip_hash text check (ip_hash is null or ip_hash ~ '^[0-9a-f]{64}$')
);
create index if not exists api_token_access_user_at on public.api_token_access (user_id, at desc);

alter table public.api_token_access enable row level security;
create policy "own token access select" on public.api_token_access for select using (user_id = auth.uid());
create policy "own token access delete" on public.api_token_access for delete using (user_id = auth.uid());
revoke all on public.api_token_access from anon;
revoke insert, update on public.api_token_access from authenticated;

-- 3) Ubicación aligerada para el endpoint: como location_points_day pero con el usuario explícito
--    (con service role no hay auth.uid()). Solo service role puede llamarla; tope de 20 000 puntos.
create or replace function public.insights_location_thin(p_user uuid, p_from timestamptz, p_to timestamptz, p_step_s integer)
returns table (t timestamptz, lat double precision, lon double precision, acc real, speed real, motion text)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from (
    select distinct on (floor(extract(epoch from lp.t) / greatest(p_step_s, 1)))
      lp.t, lp.lat, lp.lon, lp.acc, lp.speed, lp.motion
    from public.location_points lp
    where lp.user_id = p_user and lp.t >= p_from and lp.t < p_to
    order by floor(extract(epoch from lp.t) / greatest(p_step_s, 1)), lp.t
  ) s
  order by s.t
  limit 20000
$$;
revoke execute on function public.insights_location_thin(uuid, timestamptz, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.insights_location_thin(uuid, timestamptz, timestamptz, integer) to service_role;
