# Recordatorios push

Flujo: `pg_cron` (cada 15 min) → `pg_net` POST → Edge Function `send-reminders` → `web-push` → service worker (`web/src/sw.ts`) → notificación.

Un hábito recibe aviso si: tiene `reminder_time`, no está archivado, su hora local (zona de `profiles.timezone`) cae en la ventana `(ahora-30min, ahora]`, está programado ese día, no está completado (`habit_logs.value >= target_qty`) y no hay fila en `reminder_sends (habit_id, date)`. La fila se inserta **antes** de enviar para evitar duplicados entre ejecuciones concurrentes. Suscripciones que devuelven 404/410 se borran.

La ventana (30 min, `WINDOW_MINUTES` en `supabase/functions/send-reminders/logic.ts`) es el doble del intervalo del cron: si una ejecución llega tarde o falla, la siguiente aún recoge el aviso. Las ventanas se solapan, pero `reminder_sends` garantiza un solo aviso por hábito y día.

## 1. Claves VAPID

```bash
cd web
node scripts/gen-vapid.mjs
```

Imprime `VITE_VAPID_PUBLIC_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Genéralas **una vez**: si cambias la clave pública, todas las suscripciones existentes dejan de valer.

## 2. Variables

| Variable | Dónde | Notas |
| --- | --- | --- |
| `VITE_VAPID_PUBLIC_KEY` | `web/.env.local` + Vercel | Pública, va al bundle |
| `VAPID_PUBLIC_KEY` | Supabase secrets | Mismo valor que la anterior |
| `VAPID_PRIVATE_KEY` | Supabase secrets | Secreta |
| `VAPID_SUBJECT` | Supabase secrets | `mailto:tu-email@ejemplo.com` |
| `CRON_SECRET` | Supabase secrets + Vault (`cron_secret`) | Aleatorio, p.ej. `openssl rand -hex 32` |

`SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` ya están disponibles en las Edge Functions; no hay que definirlas.

```bash
supabase link --project-ref <project-ref>
supabase secrets set \
  VAPID_PUBLIC_KEY=... \
  VAPID_PRIVATE_KEY=... \
  VAPID_SUBJECT=mailto:tu-email@ejemplo.com \
  CRON_SECRET=...
```

## 3. Desplegar la función

```bash
supabase functions deploy send-reminders --no-verify-jwt
```

`--no-verify-jwt` porque la autenticación es el header `Authorization: Bearer <CRON_SECRET>` (la función rechaza cualquier otra petición con 401).

Prueba manual:

```bash
curl -X POST https://<project-ref>.supabase.co/functions/v1/send-reminders \
  -H "Authorization: Bearer <CRON_SECRET>"
# -> {"ok":true,"candidates":0,"sent":0}
```

## 4. Vault + cron

En el SQL editor, **antes** de aplicar `0002_cron.sql`:

```sql
select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
select vault.create_secret('<CRON_SECRET>', 'cron_secret');
```

Luego aplica la migración (`supabase db push` o pega `supabase/migrations/0002_cron.sql`). Comprobar:

```sql
select * from cron.job;                                    -- job 'send-reminders'
select * from cron.job_run_details order by start_time desc limit 5;
select * from net._http_response order by created desc limit 5;  -- respuestas de la función
```

El historial de `cron.job_run_details` solo guarda 7 días: lo borra cada día a las 03:50 UTC el job `purge-cron-history` (`0062_audit_hardening.sql`).

## 5. Probar en iPhone (iOS 16.4+)

1. Abre la URL de Vercel en **Safari** → Compartir → **Añadir a pantalla de inicio**.
2. Abre LifeDeck **desde el icono** (en Safari no hay Push API) e inicia sesión.
3. Ajustes → Recordatorios → activa el interruptor **Avisos de hábitos** → Permitir. Con **Notificación de prueba** compruebas que llega.
4. Crea un hábito con recordatorio en los próximos 15 min (o invoca la función con `curl` justo después de la hora).
5. Bloquea el teléfono: llega la notificación; al tocarla abre Hoy.

Si se deniega el permiso: Ajustes de iOS → Notificaciones → LifeDeck. Para repetir la prueba el mismo día, borra la fila: `delete from reminder_sends where habit_id = '...'`.

## Aviso al pasar cerca de un lugar

«Estás cerca de casa de Óscar · Óscar Navarro · 3º B». Para los lugares del mapa con **Avisarme al pasar cerca** (`places.notify`). En la ficha del lugar también eliges **De quién es** (`places.contact_id`): el aviso pone su nombre y dirección y la ficha del contacto enseña el lugar.

Flujo: Overland → `POST /api/location` → `nearPlaces()` (`web/api/_lib/overland.ts`) → fila en `place_alerts` → trigger `place_alerts_dispatch` → `pg_net` → Edge Function `place-alerts` → `web-push` (`supabase/migrations/0068_place_contact_alerts.sql`).

- Avisa si el punto más reciente del lote (precisión ≤ 150 m, de hace ≤ 15 min) está a menos de 250 m o del radio del lugar, si es mayor.
- Como mucho un aviso por lugar cada 12 h. Si todos los envíos fallan por algo pasajero, el aviso se borra y lo reintenta el siguiente lote.
- Llega cuando Overland manda el lote: con lotes grandes o «solo con wifi» puede llegar tarde o no llegar. Conviene enviar cada 1-5 minutos.
- Usa los mismos secretos (`CRON_SECRET`, `VAPID_*`) y los de Vault (`project_url`, `cron_secret`).

```bash
npx supabase functions deploy place-alerts --no-verify-jwt
```
