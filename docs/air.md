# Aire de la habitación

Lee el monitor SONOFF AirGuard (CO2, temperatura y humedad) desde la nube de eWeLink y guarda una lectura por minuto.

## Qué se guarda

Cada minuto, un cron de Supabase (`ewelink-poll`) llama a `/api/ewelink?op=cron`. Una sola petición a
`/v2/device/thing` devuelve todos los aparatos de la cuenta; de cada monitor en línea se guarda una fila en
`air_readings`: CO2 (ppm), temperatura y humedad (con la corrección configurada en el monitor), y PM2.5/PM10 si el
modelo los mide.

- La nube no dice cuándo midió el aparato: cada lectura lleva el minuto del sondeo.
- Si el monitor está sin wifi, eWeLink solo tiene el último valor y no se guarda nada. En la app ese rato es un hueco:
  faltan datos, no es aire bueno ni malo.
- Solo lectura: nunca se cambia nada del aparato.

## Cuota

La API gratuita da 50.000 peticiones al mes. Se reservan 5.000 para conectar, renovar el permiso y «Medir ahora»; las
45.000 restantes se reparten por los minutos que quedan de mes (`pollPlan`). Con un solo monitor sale una lectura por
minuto. Si algo gasta más, el ritmo baja solo.

## En casa = en la habitación

Si hay un lugar «Casa» en el Mapa, estar en casa cuenta como estar en la habitación del monitor. Las medias y
gráficas de «en casa» solo usan ese aire. El último punto de ubicación vale hasta 24 h; entre un punto en casa y otro
fuera, el cambio se sitúa a mitad del hueco.

## Fuera: tiempo y aire de la ciudad

Cada hora (minuto 7) el cron `outdoor-hourly` llama a `/api/ewelink?op=outdoor`, que pide a Open-Meteo el tiempo y la
calidad del aire de las coordenadas de «Casa» (redondeadas a ~1 km) y los guarda en `outdoor_hourly`: temperatura,
humedad, punto de rocío, viento, lluvia, presión, nubes, índice europeo (EAQI), PM2.5, PM10, O₃, NO₂ y polen. La
primera vez trae 92 días hacia atrás; luego repasa al menos los 2 últimos (el modelo de aire corrige). El aire es una
estimación del modelo europeo CAMS (~10 km), no una estación de medida. No necesita eWeLink: funciona aunque no haya
monitor.

Con eso la página Aire enseña:

- La temperatura y la humedad de fuera en discontinua sobre las de dentro, y la de fuera de cada noche.
- **Dentro y fuera**: agua en el aire (g/m³) de cada lado y la humedad que tendría el aire de fuera calentado a la
  habitación. Si queda por debajo del 40 %, la sequedad viene del aire que entra (y la calefacción).
- **¿Ventilo ahora?**: CO2 de dentro, diferencia de temperatura, calidad del aire y polen de fuera.

## Avisos push

La Edge Function `nudges` (cron cada 15 min) manda, a quien tenga monitor, push activado, el aviso encendido
(`sleep_settings.air_alert`, interruptor en **Aire → Monitor**) y esté en casa (último punto de ubicación de menos de
6 h dentro de «Casa»; sin lugar «Casa» o sin punto reciente no se avisa):

- **CO2 alto**: 1200 ppm o más durante 15 min, fuera de tus horas de dormir. Como mucho uno cada tramo de 2 h.
- **Ventila antes de dormir**: entre 45 y 15 min antes de tu hora de acostarte, si la habitación está a 900 ppm o
  más. Uno por noche.

Con una «Casa» privada no se guardan puntos dentro: vale el último punto guardado, tenga la antigüedad que tenga, si
queda a menos de 100 m de su radio. Ninguno de los dos sale si ya has pulsado «Me voy a dormir» y aún no te has
levantado.

Lógica en `supabase/functions/nudges/air.ts`; tras cambiarla:
`npx supabase functions deploy nudges --no-verify-jwt`.

## Cruces

- **Sueño y habitación** (90 días): CO2 ≥ 1.000, más de 20 °C y humedad < 40 % frente al resto, en puntuación,
  profundo, REM, tiempo despierto, VFC y pulso en reposo. Solo noches medidas en más de la mitad y sin alcohol (6 h
  antes), café (8 h antes) ni ordenador en uso los 45 min antes. Mínimo 3 noches por lado.
- **Tu temperatura para dormir**: puntuación media por grado de temperatura de la habitación; la mejor franja con 3
  noches o más (hacen falta 8 noches limpias).
- **La habitación** (estimaciones):
  - Aire fresco de noche (L/s por persona) a partir del CO2 al que se estabiliza al final de la noche:
    Q = 0,0036 L/s / (CO2 − 420 ppm). Recomendable ~7 L/s.
  - Pérdida de calor: °C/h que baja por cada 10 °C de diferencia con fuera (noches sin calefacción).
  - Moho y condensación: humedad en la parte más fría de la pared, con T_pared = T_fuera + 0,7 · (T_dentro − T_fuera);
    riesgo por encima del 80 %, condensación al 100 %.
- **Teletrabajo** (L-V 9-18 h en casa): parte del tiempo con teclado o ratón según la banda de CO2.
- **Cruces** (dispersión): cada noche (90 días) o cada día con 2 h o más en casa (30 días) es un punto; CO2,
  temperatura o humedad medios frente a puntuación, profundo, REM, despierto, VFC, pulso en reposo, y ánimo
  (diario) o estrés medio (Garmin) del día en que te levantas. Recta de mínimos cuadrados y r de Pearson desde 5
  puntos; por defecto solo noches limpias. Arriba, las combinaciones con |r| ≥ 0,4 y 8 noches limpias o más.
- **Mapa del CO2**: 30 días × 24 h, color por banda; con «Casa», solo los ratos en casa (`correlate.ts`).

Las noches salen de una sola consulta de 90 días a tramos de 15 min; los 30 días de «Por horas» y de los días son su
tramo final, no se piden aparte. La ficha «Aire anoche» de Sueño solo enseña la noche de hoy (te levantaste hace
menos de 20 h): una anterior ya no es «anoche».

## Piezas

- Tablas `ewelink_accounts` (solo servidor, tokens cifrados) y `air_readings`, RPC `air_readings_thin` (gráficas) e
  `insights_air_thin` (Claude), cron `ewelink-poll` (`supabase/migrations/0057_air.sql`).
- `web/api/_lib/ewelink.ts`: firma, OAuth, lectura y reparto de la cuota.
- `web/api/_lib/outdoor.ts` y tabla `outdoor_hourly` con su cron (`supabase/migrations/0058_outdoor.sql`).
- `web/api/_lib/handleEwelink.ts` y `web/api/ewelink/index.ts`: estado, conectar, desconectar, medir ahora, cron y
  vuelta de la autorización (`/api/ewelink/callback`, reescrita en `vercel.json` a `?op=callback`: una función menos).
- Página **Aire** (`web/src/features/air`) y ficha «Aire anoche» en Sueño.
- Columna `sleep_settings.air_alert` (`supabase/migrations/0059_air_alert.sql`) y avisos en `supabase/functions/nudges/air.ts`.
- Secciones `air` y `outdoor` y sus bloques en el resumen de `/api/insights`.

## Puesta en marcha

1. Crea una cuenta de desarrollador en [dev.ewelink.cc](https://dev.ewelink.cc) y una app. Como redirect URL pon
   `https://tu-app.vercel.app/api/ewelink/callback`. La revisión tarda unos días.
2. En Vercel, añade `EWELINK_APP_ID` y `EWELINK_APP_SECRET` y vuelve a desplegar. Opcional: `EWELINK_REDIRECT_URL`
   si la dirección pública es otra.
3. Aplica las migraciones `0057_air.sql` (secreto del cron en Vault y sondeo cada minuto), `0058_outdoor.sql` (tabla
   `outdoor_hourly` y cron horario, con el mismo secreto) y `0059_air_alert.sql` (interruptor de avisos), en ese
   orden, o `npx supabase db push`.
4. En la app, **Aire → Conectar eWeLink** con la misma cuenta que usa la app eWeLink del monitor.
5. Para los avisos push, despliega `nudges`: `npx supabase functions deploy nudges --no-verify-jwt`.
