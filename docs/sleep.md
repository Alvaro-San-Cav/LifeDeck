# Sueño y avisos insistentes (nudges)

## Tablas (`supabase/migrations/0005_sleep.sql`)

| Tabla | Qué guarda | RLS |
| --- | --- | --- |
| `sleep_logs` | Una fila por noche: `date` = día en que te levantas, `bed_at` (la noche anterior), `wake_at`, `quality` 1-5, `note` ≤500. Único `(user_id, date)`. | Filas propias |
| `sleep_settings` | Una fila por usuario: `target_wake`, `target_bed`, `target_hours`, `late_wake_alert`, `late_wake_grace_min`, `bedtime_alert`, `evening_summary`, `evening_summary_time`. Migraciones posteriores añaden `stand_up_alert`, `stand_up_every_min`, `stand_up_start`, `stand_up_end`, `stand_up_days` (0043), `stand_up_mode` (0045), `air_alert` (0059) y `weekly_report` (0061). Si no hay fila se usan los valores por defecto (también en el servidor). | Fila propia |
| `nudge_sends` | Deduplicación: `(user_id, kind, date)`. El aviso de levantarse guarda `stand_up_HHMM` como `kind` (varios al día). | Sin políticas: solo service role |

Regla de la fila de "Me voy a dormir": si se registra a partir de las 12:00 va a la fila de **mañana**; de madrugada (antes de las 12:00) a la de **hoy**.

## Avisos (Edge Function `nudges`)

pg_cron (job `nudges`, cada 15 min) llama a `/functions/v1/nudges` con el mismo mecanismo que `send-reminders`:
secretos de Vault `project_url` y `cron_secret` (ver `0002_cron.sql` y `docs/push.md`). Ventana de 30 min hacia atrás + `nudge_sends` evita duplicados.
Solo se procesan usuarios con suscripción push, en su zona horaria (`profiles.timezone`).

| Tipo | Cuándo | Se omite si |
| --- | --- | --- |
| `late_wake` | objetivo de levantarse + margen | ya hay `wake_at` hoy |
| `late_wake_2` | objetivo + max(90, margen + 30) min | ya hay `wake_at` hoy |
| `bedtime_soon` | 30 min antes de la hora de dormir (el texto dice los minutos reales que faltan, por si el cron llega tarde) | ya hay `bed_at` esa noche |
| `bedtime_late` | 45 min después de la hora de dormir | ya hay `bed_at` esa noche |
| `evening_summary` | `evening_summary_time` | no quedan hábitos programados sin completar (ignora días saltados y hábitos `avoid`) |
| `stand_up` | solo con `stand_up_alert` (apagado por defecto). Modo `timer`: cada `stand_up_every_min` (mínimo 30) entre `stand_up_start` y `stand_up_end`, los días `stand_up_days`. Modo `auto`: dentro de ese horario, al llevar ese rato sentado. La racha empieza en el descanso más reciente que vea cualquier fuente y llega hasta el dato más fresco (se lee desde el inicio del horario de hoy). Fuentes: el ordenador (agente de Windows: 5 min o más sin teclado, ratón ni vídeo cuentan como levantarte, salvo que el reloj tenga datos de todo ese rato y menos de 40 pasos) y Garmin (un tramo de 15 min con 100 pasos o más, o un paseo partido entre dos tramos; por la diferencia de pasos entre fotos). La cortan además el movimiento del GPS (andar, correr, bici; conducir no), el fin de un entreno y la hora de despertar (sin registro de hoy, el inicio del horario). Al volante no se avisa (sale al parar). El GPS (Overland) nunca alarga una racha: sin ordenador ni reloj no se afirma que sigas sentado y se cae al horario fijo, como mucho uno por intervalo; el horario fijo tampoco repite antes de un intervalo desde el último aviso | hay un entreno en curso o terminado hace menos de 60 min, o hay horario de trabajo y estás fuera de sus tramos, en festivo o en día libre |

**Hora de dormir de esta noche** (`supabase/functions/_shared/bedtime.ts`, la misma lógica en la app: `sleep/tonight.ts`).
Los avisos `bedtime_*` no usan `target_bed` tal cual: lo adelantan, nunca lo retrasan, hasta 1 h en total.
- Deuda de las últimas 7 noches (≥ 3 medidas, misma cuenta que «Deuda 7 noches»: una noche larga compensa como mucho 1 h) de 1 h o más: se adelanta un cuarto de la deuda en tramos de 15 min, hasta 45 min.
- Entreno duro hoy (20 min o más en zonas 4-5, o esfuerzo percibido 8 o más): 15 min más.
El texto de `bedtime_soon` dice el motivo. La tarjeta de sueño muestra la hora y el motivo, y la casilla de sueño de Hoy, por la tarde, la hora.

Los avisos de esta tabla usan `tag` (`nudge-wake`, `nudge-bed`, `nudge-summary`, `nudge-stand`) para que el nuevo reemplace al anterior y se envían con `urgency: high`. Los de despertar y dormir abren `/sleep`; el resumen y levantarse, `/`.
La misma función manda también, con `urgency: normal`, los avisos del aire (abren `/aire`, ver `docs/air.md`), el informe semanal (abre `/cambios`, ver `docs/relations.md`) y el de caducidad de la clave de Garmin (abre `/training`).
**Silencio mientras duermes** (`supabase/functions/_shared/quiet.ts`): desde 30 min antes de la hora de dormir de esta noche hasta 30 min después de la de levantarte no sale ningún aviso (aire, consejos, informe semanal, Garmin, resumen, levantarse ni los recordatorios de hábitos de `send-reminders`), salvo los de la propia rutina de sueño (`bedtime_*`, `late_wake*`). Lo que no sale no se reclama: si aún toca, sale al acabar el silencio; los recordatorios de hábitos que caían dentro se rescatan entonces (los de la noche anterior, como de ayer). El resumen del día solo se calla si su hora cae entre `target_bed` y `target_wake`, las que has puesto tú, no la hora adelantada de esta noche.

**Al pulsar un aviso** el service worker (`web/src/sw.ts`) abre su `url` con el título y el texto en la query (`features/notifications/pushLink.ts`); la app va a esa sección y `PushNotice` enseña arriba qué aviso era y limpia la URL. Con la app ya abierta navega sin recargar (mensaje `push-open`), porque en iOS `client.navigate()` desde una notificación no siempre funciona.

Las suscripciones que responden 404/410 se borran. Un envío que falla en todos los dispositivos por un error transitorio (5xx, 429 o red) se suelta (se borra su fila de `nudge_sends`) y se reintenta en la siguiente ejecución.

## Despliegue

```sh
# 1. Migración (SQL editor o CLI)
npx supabase db push --project-ref <ref>

# 2. Función (sin verificación JWT: autentica con CRON_SECRET, igual que send-reminders)
npx supabase functions deploy nudges --no-verify-jwt --project-ref <ref>
```

Secretos necesarios (los mismos que `send-reminders`, ya configurados si los recordatorios funcionan):
`CRON_SECRET`, `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (`SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` los inyecta Supabase).

Prueba manual:

```sh
curl -X POST https://<ref>.supabase.co/functions/v1/nudges -H "Authorization: Bearer <CRON_SECRET>"
```

## Tests

La lógica pura (`supabase/functions/nudges/logic.ts`) se testea desde `web/src/features/sleep/nudgesLogic.test.ts` con vitest, igual que `send-reminders`.
