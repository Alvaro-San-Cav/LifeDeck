# Uso del ordenador

Mide cuánto usas el ordenador de verdad, no cuánto está encendido.

## Qué se guarda

Un agente en Windows muestrea cada minuto y sube tramos (inicio–fin) de tres tipos:

| Tipo | Qué significa |
| --- | --- |
| `active` | Hubo teclado o ratón hace menos de 5 min. Pausas más cortas se funden en el mismo tramo. |
| `media` | Nadie toca nada, la sesión no está bloqueada y suena algo (una peli, un vídeo, música). |
| `on` | El equipo está encendido y despierto, se use o no. |

Solo horarios. No se mira qué programas hay abiertos ni qué se escribe.

Límites conocidos:

- `media` se detecta por el sonido: música sonando con el ordenador desatendido también cuenta.
- Con la pantalla bloqueada no se cuenta `active` ni `media`.
- Si el agente no está corriendo, el uso real (`active`, `media`) de ese rato se pierde: no queda en ningún registro.
  El encendido (`on`) sí se puede recuperar del registro de Windows con `agent\backfill.ps1`.
- Sin red, los tramos se guardan en una cola local y se suben al volver (hasta unos dos días).

## Piezas

- `agent/lifedeck-pc.ps1`: el agente (PowerShell 5.1, sin dependencias).
- `agent/install.ps1`: lo instala como tarea programada al iniciar sesión. No pide administrador.
- `agent/backfill.ps1`: sube los tramos `on` pasados (arranques y apagados del registro de eventos de Windows).
- `POST /api/pc`: recibe los lotes (`web/api/pc.ts`, validación en `web/api/_lib/pcUsage.ts`).
- Tablas `pc_tokens` y `pc_sessions` (`supabase/migrations/0053_pc_usage.sql`).
- Página **Ordenador** (`web/src/features/pc`).

## Instalar

1. En la app: Ordenador → Conexión → **Generar token**.
2. En el ordenador, desde la carpeta del proyecto:

   ```powershell
   powershell -ExecutionPolicy Bypass -File agent\install.ps1 -Endpoint https://TU-APP/api/pc
   ```

   Pide el token y lo guarda cifrado con DPAPI en `%LOCALAPPDATA%\LifeDeck\pc.json` (solo lo descifra
   tu usuario en ese equipo).
3. Los primeros datos llegan en unos 5 minutos.

Comprobar qué ve el agente sin subir nada:

```powershell
powershell -ExecutionPolicy Bypass -File agent\lifedeck-pc.ps1 -Probe
```

Recuperar el encendido de días pasados (solo tramos `on`; usa el endpoint y el token que guardó `install.ps1`):

```powershell
powershell -ExecutionPolicy Bypass -File agent\backfill.ps1            # solo cuenta, no sube
powershell -ExecutionPolicy Bypass -File agent\backfill.ps1 -Upload    # sube
```

Se puede repetir: el servidor no duplica un tramo con el mismo inicio. Solo entran tramos de los últimos 120 días y
de 7 días como mucho; un arranque sin apagado limpio (cuelgue, corte de luz) se descarta.

Quitarlo:

```powershell
powershell -ExecutionPolicy Bypass -File agent\install.ps1 -Uninstall
```

Registro de errores: `%LOCALAPPDATA%\LifeDeck\pc.log`.

## Formato del lote

```json
{
  "device": "SOBREMESA",
  "sessions": [{ "kind": "active", "start": "2026-11-20T09:00:00Z", "end": "2026-11-20T10:30:00Z" }]
}
```

Cabecera `Authorization: Bearer <token>`. El tramo abierto se reenvía con el mismo `start` y un `end`
cada vez más tarde; el servidor lo actualiza en vez de duplicarlo.

## Histórico en la página

**Ordenador** carga el periodo elegido (7 días, 30, 90 o 1 año) y el anterior para comparar
(`web/src/features/pc/history.ts`):

- Cualquier día pasado con ‹ ›: franja de 24 h, en uso, viendo, encendido, bloque más largo, primer y último uso.
- Media al día, cambio frente al periodo anterior, total y día de más uso. Solo cuentan días completos medidos.
- **Semana tipo**: minutos medios de uso por día de la semana y hora. **Por día de la semana**: uso medio.
- **Por la noche**: hora del último uso de cada noche (18:00-05:00, hasta 90 noches) frente a tu hora de acostarte.
