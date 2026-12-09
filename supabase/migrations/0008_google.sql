-- Cuenta de Google Calendar conectada (una por usuario). El refresh token va cifrado (AES-256-GCM)
-- por el servidor; RLS activado sin políticas: solo la service role (Vercel) puede leer o escribir.
create table if not exists public.google_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text,
  refresh_token_enc text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.google_accounts enable row level security;
