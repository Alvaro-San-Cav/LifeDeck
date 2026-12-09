-- Contactos: clasificar (círculo de cercanía, etiquetas, quién conoce a quién) y más datos
-- (trabajo, estudios, familia y temas para la próxima vez).
alter table public.contacts
  add column if not exists circle text check (circle is null or circle in ('intimo', 'cercano', 'amigo', 'conocido')),
  add column if not exists tags text[] not null default '{}',
  -- A quién está vinculado (p. ej. «primo de» Nora) y cómo.
  add column if not exists via_id uuid references public.contacts (id) on delete set null,
  add column if not exists via_label text check (via_label is null or char_length(via_label) <= 60),
  add column if not exists work text check (work is null or char_length(work) <= 120),
  add column if not exists study text check (study is null or char_length(study) <= 120),
  add column if not exists partner text check (partner is null or char_length(partner) <= 80),
  add column if not exists kids text[] not null default '{}',
  add column if not exists pets text[] not null default '{}',
  add column if not exists topics text[] not null default '{}';

create index if not exists contacts_via on public.contacts (via_id) where via_id is not null;
create index if not exists contacts_tags on public.contacts using gin (tags);
