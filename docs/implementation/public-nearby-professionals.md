# Clínicas cerca de mí

## Estado base

Rama `feat/public-nearby-professionals`, sobre `fe7aa01f` (PR #2139, caché y techo del directorio) más los enlaces
reales de [public-crawlable-links.md](public-crawlable-links.md). El directorio sólo buscaba por texto.

## Scope

- Incluido: búsqueda por distancia, botón «Cerca de mí» en `/profesionales`, mapa «Marcar en el mapa» en el perfil de
  la clínica, permiso de ubicación del navegador y tests.
- Excluido: schema y migraciones, mapa en la web pública, páginas por localidad, app móvil.
- Backend y frontend van juntos: el botón no hace nada sin la ruta, y la ruta no tiene otro consumidor. El rollback es
  uno solo.

## Diseño

1. **Coordenadas sin migración.** El punto sale del enlace de mapa que cada ficha ya guarda: el lugar marcado de Google
   (`!3d…!4d…`), `q`/`query`/`destination=lat,lng` u OpenStreetMap (`mlat`/`mlon`). No se usa `@lat,lng`, que es el
   centro de la pantalla. Los enlaces cortos (`maps.app.goo.gl`) no traen coordenadas: el panel lo avisa al guardar.
2. **Carga del punto.** «Marcar en el mapa» abre un mapa con el marcador fijo en el centro. Se llega al lugar buscando
   calle y localidad, con «Mi ubicación» o moviendo el mapa (arrastre, toque, rueda, pellizco o teclado). «Usar este
   punto» se habilita recién a nivel de calle y completa el enlace; se publica al guardar el perfil. Una posición con
   más de 100 m de error, típica de una computadora, sólo acerca el mapa a la zona.
   - Mapa vectorial con `maplibre-gl`, que se descarga recién al abrir la ventana. El estilo claro u oscuro, según el
     tema, está en `frontend/public/map/`: es una adaptación de `ayenz/osm-googlemaps-gl-style` (MIT) con nombres en
     castellano, numeración y veterinarias. Los textos usan Inter, sin fuentes externas. Los datos son de
     `tiles.openfreemap.org`, gratuito, sin clave y con uso comercial permitido.
   - `ClinicLocationVectorMap` sólo dibuja: los gestos, el punto y el zoom siguen en `ClinicLocationDialog`.
   - Respaldo: si no hay WebGL o falla cualquier descarga del mapa vectorial, la ventana usa las imágenes de
     OpenStreetMap, que `map-location.ts` ubica sin dependencias.
   - Imágenes de respaldo: `tile.openstreetmap.org`. Exige atribución visible y cabecera `Referer`: con
     `Referrer-Policy: no-referrer` devuelve una imagen de bloqueo.
   - Direcciones: Georef, el servicio oficial del Estado argentino. Recibe la calle y la localidad que escribe la
     clínica, sólo al tocar buscar. La localidad va en su propio campo: dentro de la dirección la ignora. Si no
     encuentra la calle, ofrece las localidades con ese nombre.
   - CSP: `tile.openstreetmap.org` está en la lista de `img-src` ([detalle](PR-SEC-15f-csp-img-src.md)).
     `tiles.openfreemap.org` y `apis.datos.gob.ar` están en la de `connect-src`
     ([detalle](PR-SEC-15d-csp-connect-src.md)). Cambiar de proveedor exige actualizarlas.
3. **Búsqueda.** `GET /api/public/professionals/search?lat&lng` devuelve las clínicas a menos de 100 km, de la más
   cercana a la más lejana. Se combina con `q`. Una ubicación inválida o incompleta responde 400. Mantiene la
   habilitación, el límite por IP, el techo global y la caché de 60 s.
4. **Privacidad.** El permiso se pide sólo al tocar el botón. El navegador envía la zona con dos decimales (~1 km) y el
   servidor vuelve a redondear; la posición exacta queda en el dispositivo, que con ella calcula los kilómetros y
   reordena. No se guarda en la base, en la dirección de la página ni en los logs de la aplicación.
5. **Permissions-Policy** pasa de `geolocation=()` a `geolocation=(self)`: sólo este sitio, nunca un iframe ajeno.

## Capacidad

PostgreSQL 16 local, con todas las clínicas verificadas y habilitadas. Cada búsqueda hace dos consultas (página y total):

| Clínicas | Zona | Tiempo por búsqueda sin caché |
|---|---|---|
| 12.000 | Buenos Aires, 6.040 dentro del radio | 250 a 330 ms |
| 12.000 | Villa María, 54 dentro del radio | 190 a 235 ms |

El costo crece en proporción a las clínicas con enlace de mapa, porque se lee el punto de cada una. Si el directorio
supera ese orden, el paso siguiente es guardar latitud y longitud en columnas con índice (migración R2).

## Verificación

- `public-professionals-nearby-postgres.fastify.test.ts`: orden, radio, paginado, combinación con texto y exclusión de
  clínicas no habilitadas o sin punto exacto, sobre PostgreSQL real.
- `public-professionals-cache.test.ts`: redondeo, clave de caché y ubicaciones inválidas.
- `public-professionals-nearby.spec.ts`: flujo en el navegador, permiso negado y sin resultados a 320 px.
- `dashboard-clinic-perfil-mobile-operability.spec.ts`: búsqueda, arrastre, posición imprecisa y precisa en el
  mapa, con los servicios externos simulados, y el respaldo con imágenes sin mapa vectorial. Las imágenes reales se comprobaron aparte, a mano.

## Riesgo residual

- Una clínica sin punto exacto no aparece en «Cerca de mí», pero sí en la búsqueda por texto.
- La distancia es en línea recta.
- OpenFreeMap, OpenStreetMap y Georef son servicios gratuitos sin garantía. El mapa sólo se abre en el panel de la clínica, así que
  el uso es bajo; si no responden, se puede pegar un enlace de Google Maps con el punto marcado.
- Los registros de acceso de la plataforma de hosting pueden incluir la zona aproximada de la consulta.

## Rollback

Revertir el commit. No hay datos, schema ni variables involucradas; el mapa vectorial suma la dependencia
`maplibre-gl`, que se retira con su propio commit.
