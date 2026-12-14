# Acta EV-02 — privacidad del bucket de informes (2026-12-14)

Estado: **EV-02 BLOCKED** para el servicio activo: el bucket leído es privado, pero no se confirmó
que el backend `live` use ese proyecto y ese bucket. Acta documental: no modifica código,
datos, configuración ni despliegues. Sin claves, URLs firmadas, paths ni datos clínicos.

## 1. Alcance de la evidencia

| Campo | Valor |
|---|---|
| Entorno | Único proyecto Supabase de la cuenta; identificador omitido por ser repositorio público |
| Actor y autorización | Agente, con delegación de Nico «Sí, leé el bucket» a la pregunta de leer en Supabase producción si el bucket de informes es privado |
| Fecha de la lectura | 2026-12-14 12:51:21 UTC |
| Backend `live` en ese momento | `srv-d86p7jfavr4c73ebb6ug`, commit `9f4983c1` (#2070), deploy `dep-dcemvoc9v7es73bna94g` |
| Método | Un `SELECT` sobre `storage.buckets`, `pg_policies`, `pg_class` y un conteo de tablas de `public` |
| Limitación | No se leyó `SUPABASE_URL` ni `SUPABASE_STORAGE_BUCKET` del servicio; la correspondencia con el servicio es una inferencia (un solo proyecto en la cuenta y un solo bucket), no una observación |

## 2. Resultado

Los estados valen para el proyecto leído, no para el servicio activo.

| Observación | Valor | Estado |
|---|---|---|
| Buckets del proyecto | Uno: `reports` | PASSED |
| Indicador `public` de `reports` | `false` | PASSED |
| Policies del schema `storage` | Ninguna | PASSED |
| RLS en `storage.objects` y `storage.buckets` | Activado, no forzado | PASSED |
| `file_size_limit` y `allowed_mime_types` del bucket | Sin definir | Observación |

Lectura: con RLS activado y sin policies, los roles sujetos a RLS no acceden a los objetos. El
backend usa la clave de servicio, que no está sujeta a RLS, y entrega URLs firmadas.

El tamaño y el tipo de archivo se validan solo en la aplicación; el bucket no impone un límite
propio. Es una decisión de defensa en profundidad, no un defecto observado.

## 3. No verificado

- **Que el backend `live` use el proyecto y el bucket leídos.** Precondición para cerrar EV-02:
  confirmarlo sin publicar valores, con una delegación de lectura específica.
- Acceso anónimo efectivo por HTTP a un objeto (no se pidió ningún objeto).
- RLS y grants de `public`: se leyeron después, con otra delegación; ver el
  [acta de RLS y permisos](ACTA-supabase-public-rls-grants-2026-12-14.md).
- Claves activas, su rotación y dónde están configuradas.

## 4. Riesgo residual

- El arranque sigue sin comprobar que un bucket existente sea privado (SEC-18): la garantía
  observada es la de esta fecha.
- La clave de servicio da acceso total a Storage.

## 5. Rollback de esta acta

Revert del commit documental.
