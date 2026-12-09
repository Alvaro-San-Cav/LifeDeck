-- Contactos: agenda personal (cumpleaños, gustos, ideas de regalo, fechas, cada cuánto hablar) y un
-- historial de cuándo hablaste con cada uno.
create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  relation text not null default 'amigos' check (relation in ('pareja', 'familia', 'amigos', 'trabajo', 'otros')),
  birth_month smallint check (birth_month between 1 and 12),
  birth_day smallint check (birth_day between 1 and 31),
  birth_year smallint check (birth_year between 1900 and 2100),
  phone text check (phone is null or char_length(phone) <= 40),
  email text check (email is null or char_length(email) <= 200),
  likes text[] not null default '{}',
  dislikes text[] not null default '{}',
  gifts text[] not null default '{}',
  -- Otras fechas: [{ "label": "Aniversario", "month": 6, "day": 12, "year": 2019 }]
  dates jsonb not null default '[]'::jsonb check (jsonb_typeof(dates) = 'array'),
  notes text check (notes is null or char_length(notes) <= 4000),
  -- Cada cuántos días quieres hablar con esta persona (null = sin objetivo).
  every_days smallint check (every_days between 1 and 730),
  last_contact date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((birth_month is null) = (birth_day is null))
);

create index if not exists contacts_user on public.contacts (user_id);

alter table public.contacts enable row level security;
create policy "own contacts" on public.contacts
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists public.contact_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  contact_id uuid not null references public.contacts (id) on delete cascade,
  date date not null,
  note text check (note is null or char_length(note) <= 1000),
  created_at timestamptz not null default now()
);

create index if not exists contact_logs_contact on public.contact_logs (contact_id, date desc);

alter table public.contact_logs enable row level security;
create policy "own contact logs" on public.contact_logs
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
