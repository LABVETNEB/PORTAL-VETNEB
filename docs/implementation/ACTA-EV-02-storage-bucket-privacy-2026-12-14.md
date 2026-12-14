# Acta EV-02 — privacidad del bucket de informes (2026-12-14)

Estado: **EV-02 PASSED** para el deploy indicado en §3: el backend que sirve `api.vetneb.com.ar`
consultó el bucket del proyecto leído, y ese bucket es privado. Acta documental: no modifica código,
datos, configuración ni despliegues. Sin claves, URLs firmadas, paths ni datos clínicos.

## 1. Alcance de la evidencia

| Campo | Valor |
|---|---|
| Entorno | Producción. Proyecto Supabase de la cuenta; identificador omitido por ser repositorio público |
| Actor y autorización | Agente, con delegación de Nico: «Sí, leé el bucket» (primera lectura) y «Confirmar bucket» (correspondencia con el servicio) |
| Primera lectura | 2026-12-14 12:51:21 UTC; `SELECT` sobre `storage.buckets`, `pg_policies`, `pg_class` y un conteo de tablas de `public` |
| Segunda lectura | 2026-12-14, después de las 14:53 UTC; `SELECT` sobre `storage.buckets`, logs de Supabase y eventos y logs de Render |

## 2. Bucket

| Observación | Valor | Estado |
|---|---|---|
| Buckets del proyecto | Uno: `reports` | PASSED |
| Indicador `public` de `reports` | `false` en las dos lecturas | PASSED |
| Policies del schema `storage` (primera lectura) | Ninguna | PASSED |
| RLS en `storage.objects` y `storage.buckets` (primera lectura) | Activado, no forzado | PASSED |
| `file_size_limit` y `allowed_mime_types` del bucket | Sin definir | Observación |

Con RLS activado y sin policies, los roles sujetos a RLS no acceden a los objetos. El backend usa la
clave de servicio, que no está sujeta a RLS, y entrega URLs firmadas.

El tamaño y el tipo de archivo se validan solo en la aplicación; el bucket no impone un límite
propio. Es una decisión de defensa en profundidad, no un defecto observado.

## 3. Correspondencia con el backend `live`

Servicio `portal-vetneb-backend-staging` (`srv-d86p7jfavr4c73ebb6ug`), API de producción según el
[acta EV-01](ACTA-EV-01-production-client-ip-source-2026-12-11.md). Deploy
`dep-dcfueqvb9u1s73d8tpg0`, commit `0927a6b1`. El arranque consulta el bucket configurado antes de
abrir el puerto (`server/preflight.ts`).

| Hora UTC (2026-12-14) | Fuente | Evento |
|---|---|---|
| 12:57:53.0 | Render | Arranca el proceso (`node dist/index.js`) |
| 12:57:56.9 | Supabase | `GET /storage/v1/bucket/reports`, `200`, rol `service_role`, agente `node` |
| 12:57:58.1 | Render | El proceso queda escuchando |

Entre las 12:55 y las 13:00 los otros cuatro servicios web de la cuenta no registraron logs de
aplicación.

La correspondencia se establece por coincidencia temporal, no por un identificador común. No se
leyeron variables de entorno.

## 4. No verificado

- Acceso anónimo efectivo por HTTP a un objeto (no se pidió ningún objeto).
- Que la conexión de base de datos del backend use el mismo proyecto.
- RLS y grants de `public`: ver el [acta de RLS y permisos](ACTA-supabase-public-rls-grants-2026-12-14.md).
- Claves activas, su rotación y dónde están configuradas.

## 5. Riesgo residual

- El arranque sigue sin comprobar que un bucket existente sea privado (SEC-18): la garantía
  observada es la de esta fecha.
- La clave de servicio da acceso total a Storage.
- Otro servicio web de la cuenta, `PORTAL-VETNEB`, que no sirve el dominio, hizo la misma consulta
  con rol de servicio al arrancar (12:49 y 14:46 UTC). Conviene decidir si debe seguir activo.

## 6. Rollback de esta acta

Revert del commit documental.
