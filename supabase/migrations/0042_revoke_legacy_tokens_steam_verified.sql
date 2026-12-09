-- Auditoría 2026-11-17 (segunda parte).
-- 1) Tokens de widget y Overland: los emitidos antes de hoy pudieron ir en la URL (?token=) y quedar en logs.
--    Se revocan (no se borran) y los endpoints solo aceptan tokens con revoked_at nulo. Generar uno nuevo
--    (upsert con otro token_hash) lo reactiva solo, gracias al trigger.
alter table public.widget_tokens add column if not exists revoked_at timestamptz;
alter table public.location_tokens add column if not exists revoked_at timestamptz;
update public.widget_tokens set revoked_at = now() where revoked_at is null;
update public.location_tokens set revoked_at = now() where revoked_at is null;

create or replace function public.token_unrevoke_on_rotate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.token_hash is distinct from old.token_hash then
    new.revoked_at := null;
  end if;
  return new;
end $$;
revoke execute on function public.token_unrevoke_on_rotate() from public, anon, authenticated;

drop trigger if exists widget_tokens_unrevoke on public.widget_tokens;
create trigger widget_tokens_unrevoke before insert or update on public.widget_tokens
  for each row execute function public.token_unrevoke_on_rotate();
drop trigger if exists location_tokens_unrevoke on public.location_tokens;
create trigger location_tokens_unrevoke before insert or update on public.location_tokens
  for each row execute function public.token_unrevoke_on_rotate();

-- 2) Steam: solo cuentas cuya propiedad se ha demostrado con "Iniciar sesión con Steam" (OpenID).
--    Las vinculadas antes (SteamID escrito a mano) quedan sin verificar y no se sincronizan hasta verificarlas.
alter table public.steam_accounts add column if not exists verified_at timestamptz;
