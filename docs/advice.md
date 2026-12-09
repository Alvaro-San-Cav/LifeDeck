# Avisos según tus datos

La app convierte lo que miden las fuentes en consejos concretos. Un solo motor
(`supabase/functions/_shared/advice.ts`) para la tarjeta **Qué hacer ahora** (Inicio, Tiempo y Aire) y para los push.
Son orientaciones generales, no consejo médico.

## Qué dice

| Aviso | Cuándo | Push |
| --- | --- | --- |
| Aire malo / muy malo fuera | Índice europeo por encima de 60 / 80. Dice el peor contaminante, qué hacer y cuándo se espera que mejore | sí |
| El aire ya está bien | 40 o menos, después de un aviso de aire malo ese día | sí |
| Polen alto | Gramíneas, abedul o aliso ≥ 50; olivo ≥ 100; artemisa ≥ 30; ambrosía ≥ 20 granos/m³ | sí |
| Lluvia | En las próximas 3 h (≥ 60 % o ≥ 0,5 mm) sin estar lloviendo ya | sí |
| Calor / heladas | 34 °C o más, o 0 °C o menos, en las próximas 18 h | resumen |
| Sol fuerte | UV 7 o más hoy | no |
| Habitación | CO2 ≥ 1.200, humedad < 35 % o > 70 %, más de 22 °C de noche | aparte (ver air.md) |
| Poco sueño | 1 h 15 o más por debajo de tu objetivo | resumen |
| Cuerpo forzado | Pulso en reposo +5 y VFC −15 % frente a tus 4 semanas | resumen |

## Push

La Edge Function `nudges` (cada 15 min) usa las coordenadas de «Casa»; de viaje (a más de 30 km) no avisa del aire
de casa. Reglas (`nudges/advicePlan.ts`):

- **Resumen de la mañana**: una vez, en las 2 h siguientes a tu hora de levantarte. Tiempo, lluvia, aire, sueño y lo
  que conviene vigilar.
- **Avisos**: solo despierto (desde que te levantas hasta 1 h antes de acostarte), uno por ejecución, sin repetir
  tipo en el día y como mucho tres (el aire muy malo no cuenta para el tope).
- Se apagan en **Ajustes → Avisos según tus datos** (`sleep_settings.advice_alert` y `morning_brief`,
  `0063_advice_alerts.sql`).

En la app la tarjeta usa el aire y la previsión de donde estés; los push, los de «Casa».

Desplegar tras cambios: `npx supabase functions deploy nudges --no-verify-jwt`.
