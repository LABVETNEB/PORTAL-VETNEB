# PR-SEC-15d — `connect-src` con lista cerrada

SEC-11. Autorizada por Nico el 2027-01-01. Base: `main@389c6b33`.

## Cambio

`connect-src` pasa de `'self' https:` a una lista cerrada en `frontend/src/lib/security/csp-policy.ts`. Con el
esquema `https:`, un script inyectado podía enviar datos a cualquier servidor. El resto de la política no cambia.

| Origen | Quién lo usa |
|---|---|
| `'self'` | API (el navegador la llama por el mismo origen), estilos del mapa, reportes de error |
| `https://*.supabase.co` | Visor de informes: descarga el PDF con su URL firmada |
| `https://tiles.openfreemap.org` | Mapa de la clínica: datos del mapa vectorial |
| `https://apis.datos.gob.ar` | Mapa de la clínica: búsqueda de direcciones (Georef) |

El comodín de Supabase se debe a que sólo el backend conoce el host del proyecto. Las imágenes, incluidas las de
respaldo del mapa, entran por `img-src`. El service worker no atiende pedidos a otros orígenes.

## Alcance

Sólo frontend. Quedan fuera `img-src https:`, `'unsafe-inline'`, el backend y el resto de las cabeceras.

## Validación

| Control | Estado |
|---|---|
| Contratos de CSP; los tests del mapa comprueban que Georef y los datos del mapa estén en la lista | PASSED |
| Suite completa de tests con PostgreSQL 16 local | PASSED |
| `lint`, `typecheck`, `build` del frontend | PASSED |
| Chromium sobre el build de producción: PDF en el visor, mapa, búsqueda, respaldo con imágenes y host ajeno bloqueado (servicios externos simulados) | PASSED |
| Firefox, Safari, staging y producción | NOT_RUN |

## Riesgo residual

- `*.supabase.co` admite otros proyectos de Supabase: reduce la salida de datos, no la elimina. `img-src https:`
  sigue abierto y también permite enviar datos.
- Si `SUPABASE_URL` de producción usara un dominio propio, el visor no podría abrir los PDF. Comprobarlo antes de
  desplegar.
- Un servicio nuevo que el navegador consulte hay que agregarlo a la lista. Si falta, el bloqueo aparece en los
  registros como `csp-violation` con `directive: connect-src`.

## Rollback

Revertir el commit y redesplegar. No hay datos que migrar.
