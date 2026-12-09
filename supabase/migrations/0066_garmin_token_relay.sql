-- Garmin bloquea a veces las IPs de Vercel al pedir el token (HTTP 500). Tras un fallo, Vercel deja de
-- pedirlo un rato (token_mint_paused_until) y el agente del PC, desde casa, sube uno (/api/garmin?op=relay).
alter table public.garmin_accounts add column if not exists token_mint_paused_until timestamptz;
