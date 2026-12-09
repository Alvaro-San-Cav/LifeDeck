# Mi día

¿A dónde van tus 24 horas? Una línea por día que junta todas las fuentes con hora. Página **Mi día** (`/dia`,
`web/src/features/day`).

## Categorías

Cada minuto va a una sola. Si varias fuentes hablan del mismo minuto gana la más concreta, en este orden:

| Categoría | De dónde sale |
| --- | --- |
| Dormir | Hora de acostarte y levantarte (Sueño) |
| Entreno | Entrenos con hora y duración |
| Trayectos | Tramos en movimiento de la ubicación (Mapa) |
| Pantallas de ocio | Netflix (con hora), YouTube (estimado), Steam y vídeo o audio en el ordenador |
| Trabajo | Ordenador en uso dentro de tu horario, o estar en un sitio de tipo «trabajo» dentro del horario |
| Ordenador (no trabajo) | Ordenador en uso fuera del horario |
| Fuera de casa | Paradas en cualquier sitio que no sea «Casa» |
| En casa, sin más datos | En «Casa» sin nada más detectado |
| Sin clasificar | Ninguna fuente dice nada: es un hueco de datos, no tiempo libre |

Sin horario de trabajo configurado, la categoría del ordenador se llama «Ordenador» (sin «no trabajo») y estar en el
sitio de trabajo cuenta como «Trabajo». Con horario, un día sin tramos (fin de semana, festivo, día libre) no cuenta
como trabajo: estar en el sitio de trabajo es «Fuera de casa». Un silencio de más de 30 min entre dos puntos de
ubicación no es trayecto: el hueco lo explican las demás fuentes o queda sin clasificar. La música (Spotify) no es
categoría: suena de fondo.

## Límites

- El uso del móvil no se mide: lo que haces con él cae en «En casa», «Fuera» o «Sin clasificar».
- Netflix exportado con el CSV simple no trae hora: no se puede colocar en la línea.
- YouTube es una estimación (duración del vídeo recortada por el siguiente).
- Hoy solo cuenta hasta ahora y no entra en la media de la semana.
- La media de la semana no cuenta como 0 los días sin dato: «Dormir» necesita registradas las dos noches que tocan el
  día, y «Trayectos», «Fuera de casa» y «En casa», algún punto de ubicación ese día.

## Piezas

- `timeline.ts`: reparto minuto a minuto, totales, bloques y media (lógica pura).
- `build.ts`: de los datos de cada fuente a tramos.
- `api.ts`: `useWeekLines` reúne las consultas que ya usan las demás pantallas para los 7 días.
