-- Las actividades de Garmin importadas como "other" son entrenos de fuerza del usuario.
update public.workouts set kind = 'strength' where source = 'garmin' and kind = 'other';
