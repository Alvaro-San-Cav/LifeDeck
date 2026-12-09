-- Contactos: dónde vive (texto libre: «C/ Mayor 3, 3º B», «Malasaña»). Lo rellena también la captura rápida
-- («Óscar vive en el 3º B»).
alter table public.contacts
  add column if not exists address text check (address is null or char_length(address) <= 160);
