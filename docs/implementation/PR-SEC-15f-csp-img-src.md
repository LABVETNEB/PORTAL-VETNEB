# PR-SEC-15f — `img-src` con lista cerrada

SEC-11. Pedida por Nico el 2027-01-02. Base: `main@c4c7bd2a`. Continúa
[PR-SEC-15d](PR-SEC-15d-csp-connect-src.md), que hizo lo mismo con `connect-src`.

## Cambio

`img-src` pasa de `'self' data: blob: https:` a una lista cerrada en `frontend/src/lib/security/csp-policy.ts`. Con el
esquema `https:`, un script inyectado podía enviar datos a cualquier servidor dentro de la dirección de una imagen. El
resto de la política no cambia.

| Origen | Quién lo usa |
|---|---|
| `'self'` | Fotos e íconos del portal |
| `data:` y `blob:` | Imágenes que arma el navegador, como la vista previa del logo antes de subirlo |
| `https://*.supabase.co` | Foto o logo de la clínica e informes en imagen, con URL firmada |
| `https://tile.openstreetmap.org` | Mapa de la clínica: respaldo cuando no se puede dibujar el mapa vectorial |

La base guarda la ruta del archivo en Supabase, no una dirección web: no hay fotos ya cargadas que apunten a otro sitio.

## Alcance

Sólo frontend. Quedan fuera `'unsafe-inline'`, el backend y el resto de las cabeceras.

## Validación

| Control | Estado |
|---|---|
| Contratos de CSP; un test del mapa comprueba que las imágenes de respaldo estén en la lista | PASSED |
| Suite completa de tests con PostgreSQL 16 local | PASSED: 6.404 de 6.405, 1 omitido |
| `lint`, `typecheck`, `build` del frontend, `typecheck:test` y auditoría de superficie pública | PASSED |
| Chromium sobre el build de producción (279 casos): páginas públicas, perfil de clínica con el mapa de respaldo, informes en imagen y PDF; servicios externos simulados | PASSED |
| El test nuevo de la foto falla con la política anterior, que carga la imagen de un host ajeno | PASSED |
| Resto de los E2E, Firefox, Safari, staging y producción | NOT_RUN |

## Riesgo residual

- `*.supabase.co` admite otros proyectos de Supabase: reduce la salida de datos, no la elimina.
- Si `SUPABASE_URL` de producción usara un dominio propio, no se verían las fotos de las clínicas ni los informes en
  imagen. Comprobarlo antes de desplegar, igual que para `connect-src`.
- Un sitio nuevo de imágenes hay que agregarlo a la lista. Si falta, aparece en los registros como `csp-violation` con
  `directive: img-src`.
- Las extensiones del navegador que agregan imágenes a la página pueden generar esos mismos registros.

## Rollback

Revertir el commit y redesplegar. No hay datos que migrar.
