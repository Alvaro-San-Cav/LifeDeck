# Overlay de escritorio (Rainmeter)

Skin nativa de Rainmeter con lo de Hoy, en forma de panel HUD de dos columnas con tarjetas (fondo oscuro, acento de la app, cifras grandes y barras):
- parte del día: recuperación, jornada y a quién escribir (lo que no tiene sección propia aquí);
- hábitos del día con su semana y racha;
- suplementos de hoy, con lo que te falta tomar primero;
- sueño de anoche frente a tu objetivo;
- agenda de hoy (Google Calendar);
- tiempo de hoy: máxima, mínima, ahora y próxima lluvia; a la derecha, la temperatura de tu habitación (monitor de aire; clic: página Aire);
- entreno de la semana;
- metas;
- finanzas.

Disposición: parte del día a todo el ancho; columna izquierda con hábitos, sueño y entreno; derecha con suplementos, tiempo y agenda; abajo metas y finanzas.

Animaciones: al cargar, las tarjetas aparecen escalonadas; las barras se rellenan y las cifras cuentan hasta su valor (en cada actualización, desde el valor anterior); una luz recorre la línea de la cabecera cuando llegan datos; las tarjetas se iluminan al pasar el ratón.

Lee el mismo `GET /api/widget` que el widget del iPhone (ver `docs/widget.md`). Se actualiza cada 5 min. Las secciones sin datos no salen.

## Instalación

1. Copia `rainmeter/LifeDeck` a `Documentos\Rainmeter\Skins\LifeDeck`.
2. En LifeDeck › Ajustes › Widget pulsa «Generar URL». Puedes reutilizar la del iPhone.
3. Pega la URL en `Skins\LifeDeck\@Resources\Settings.inc` (`WidgetURL=`). También se abre con clic derecho en la skin › «Configurar URL».
4. Carga la skin desde Rainmeter (Gestionar › LifeDeck › LifeDeck.ini) o refréscala con clic central.

La URL lleva el token: da acceso de lectura a tus datos. Ponla solo en la copia instalada, nunca en el `Settings.inc` del repo. La skin separa el token de la URL y lo manda en `Authorization: Bearer` (el servidor no acepta `?token=`).

## Uso

- **Clic en una tarjeta:** abre su página de la app (sueño, entreno, finanzas…) en Chrome; en el resto de la skin, la portada. Otro navegador con `Browser=` en `Settings.inc` (p. ej. `msedge`).
- **Clic derecho:** configurar la URL, actualizar ahora o abrir LifeDeck.
- **Clic central:** refresca la skin.
- **Colores:** el acento es el de Ajustes › Apariencia.
  - ■/□: hábito hecho o pendiente hoy.
  - ●/○: hecho o fallado en cada uno de los últimos 7 días; · no tocaba; ◌ hoy.
  - Suplementos: ○ en rojo lo que falta; ✓ apagado lo ya tomado.
- **En `Settings.inc`:** también puedes cambiar el máximo de hábitos, los minutos entre actualizaciones y las fuentes (`FontText`, `FontNum`, `FontMono`; por defecto Segoe UI, Bahnschrift y Consolas). Con Chakra Petch y JetBrains Mono instaladas queda como la app.

## Archivos

- `LifeDeck.ini`: medida WebParser, reloj de animación `mAnim` (ActionTimer) y un bloque de meters por sección (grupos `Brf`, `Hab`, `Sup`, `Slp`, `Agd`, `Wx`, `Trn`, `Gol`, `Fin`), cada uno con su tarjeta `CardXxx`.
  - Cada tarjeta es un `Shape` que mide su sección (del primer al último meter) y va antes en el archivo, para quedar debajo. La columna derecha arranca a la altura de la izquierda y la fila de abajo donde acabe la más larga (`LEnd`/`REnd`).
  - Cada sección tiene `A_Xxx` (opacidad), `S_Xxx` (desplazamiento) y `K_Xxx` (borde) en sus colores y posiciones; los anima Lua.
  - Cada bloque tiene etiqueta, dato a la derecha, cifra grande, barras `Shape` y detalle. La cifra grande es `InlineSetting` sobre lo que va antes de los espacios U+2002.
  - Todos los meters van con `Y=0R` y el espacio en `Padding`: un meter oculto mide 0, así que una sección sin datos no deja hueco.
  - Es ASCII puro: los glifos van como `\x{…}` en los patrones y las letras con tilde como `[\x00C1]`.
- `@Resources/LifeDeck.lua`: decodifica el JSON, rellena las variables de cada sección (textos y fracciones de barra), muestra u oculta sus grupos y avisa de URL caducada o sin conexión.
  - Animaciones: cada actualización prepara pistas (funciones de progreso con easing) y `mAnim` llama a `Tick()` cada ~33 ms hasta acabarlas; fuera de eso la skin sigue a `Update=1000`.
  - Está guardado en **UTF-16 LE** para que Rainmeter lo trate como Unicode; si lo editas, mantén esa codificación.
  - Rainmeter usa Lua 5.1: nada de `\u{…}`; los caracteres especiales van tal cual.
