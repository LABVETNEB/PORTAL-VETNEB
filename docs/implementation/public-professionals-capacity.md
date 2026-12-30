# Capacidad del directorio público de profesionales

## Estado base

`main` en `25c0b32`. Sin schema, migraciones, dependencias, variables ni frontend.

## Problema

- El techo global era 20 × el límite por IP: 200 búsquedas y 400 perfiles cada 15 minutos para todo el sitio
  (19.200 búsquedas por día). Superado, el buscador rechazaba a todos los visitantes.
- Con 5.000 clínicas y 100.000 informes sintéticos, cada búsqueda tardaba entre 0,8 y 1,8 segundos. Subir los
  límites sin corregir la consulta trasladaba el bloqueo a la base.

## Cambios

| Pieza | Antes | Ahora |
| --- | --- | --- |
| Elegibilidad de 90 días | `MAX` sobre todo el historial de cada clínica | `EXISTS` con la fecha como filtro |
| Coincidencia de texto | Recalcula el vector de cada ficha | Usa `clinic_public_search_weighted_vector_idx` |
| Caché | No había | Por proceso, 60 segundos, acotada, con cargas simultáneas compartidas |
| Firma de avatares | Una por clínica y por respuesta | Una por avatar cada 60 segundos |
| Límite por IP (15 min) | 10 búsquedas, 20 perfiles | 60 y 60; cuenta también lo servido desde caché |
| Techo global (15 min) | 200 y 400 solicitudes | 9.000 y 9.000 consultas a la base |

El techo sigue siendo persistente, compartido entre instancias, independiente de la IP y fail-closed (503). Cambia qué
cuenta: sólo lo que no resuelve la caché. Sobre el techo, lo que ya está en caché se sigue sirviendo.

## Mediciones locales (PostgreSQL 16, 2 núcleos, datos sintéticos)

| Consulta, mediana | Antes | Ahora |
| --- | ---: | ---: |
| Listado, primera página | 772 ms | 41 ms |
| Listado, página 250 | 792 ms | 46 ms |
| Texto con 1.000 coincidencias | 1.142 ms | 224 ms |
| Texto con 1 coincidencia | 960 ms | 142 ms |
| Una letra, 5.000 coincidencias | 1.768 ms | 676 ms |

- Equivalencia: 78 combinaciones de texto, localidad y página devuelven el mismo total, orden y puntaje que la
  consulta anterior, con clínicas vencidas, deshabilitadas, sin informes y con entrega sólo en el historial.
- El tráfico real, el equipo y la latencia de producción son distintos: estas cifras no son una garantía.

## Costos aceptados

- Deshabilitar, reactivar o editar una clínica puede tardar hasta 60 segundos en verse (antes, inmediato; ver
  `PR-SEC-19k-account-disable-public-effects.md`).
- Un origen puede leer seis veces más fichas por ventana que antes. Los datos ya son públicos.
- Visitantes que comparten IP (redes móviles, instituciones) comparten el cupo de 60.
- La caché es por instancia: cada una consulta la base por separado y todas comparten el techo.
- El límite por IP escribe una fila por solicitud en PostgreSQL, también cuando responde la caché.

## No alcance

Paginación y listado inicial, CDN, cercanía geográfica, respuesta de listado sin datos de contacto, evidencia en staging
y cantidad de instancias.

## Verificación

- `test/unit/contracts/public-professionals/public-professionals-cache.test.ts`
- `test/integration/app/public-professionals-rate-limit-postgres.fastify.test.ts`: dos instancias comparten el techo
  sobre PostgreSQL real.

## Rollback

Revertir el commit. No hay datos ni schema involucrados.
