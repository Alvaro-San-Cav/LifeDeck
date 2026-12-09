-- Steam: juegos añadidos a mano (prestados por Family Sharing, que la API no lista). La sync los sustituye
-- por los datos reales en cuanto Steam los devuelve.
alter table public.steam_games add column if not exists manual boolean not null default false;
