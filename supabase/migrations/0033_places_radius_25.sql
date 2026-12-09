-- Lugares: permitir radio de 25 m (antes mínimo 30).
alter table public.places drop constraint if exists places_radius_m_check;
alter table public.places add constraint places_radius_m_check check (radius_m between 25 and 1000);
