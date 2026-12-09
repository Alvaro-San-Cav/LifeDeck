-- Token de API con alcance 'portfolio' (solo Global-Position: ping + cartera).
alter table public.api_tokens drop constraint if exists api_tokens_scope_check;
alter table public.api_tokens add constraint api_tokens_scope_check check (scope in ('finance', 'portfolio'));
