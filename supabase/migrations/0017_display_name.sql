-- Nombre para el saludo ("Buenos días, …"): se edita en Ajustes › Cuenta y lo usan la app y el widget.
alter table public.profiles
  add column if not exists display_name text;

alter table public.profiles drop constraint if exists profiles_display_name_check;
alter table public.profiles
  add constraint profiles_display_name_check
  check (display_name is null or char_length(display_name) between 1 and 40);
