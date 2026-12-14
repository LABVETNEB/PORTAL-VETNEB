# Acta — RLS y permisos de `public` en Supabase (2026-12-14)

Estado: **PASSED** para acceso de `anon` y `authenticated` a filas en el proyecto leído. No se
confirmó que la base del backend `live` sea la de ese proyecto, ni certifica aislamiento por clínica. Acta documental: no modifica datos, schema, roles ni permisos.

## 1. Alcance de la evidencia

| Campo | Valor |
|---|---|
| Entorno | Único proyecto Supabase de la cuenta; identificador omitido por ser repositorio público |
| Actor y autorización | Agente, con delegación de Nico «Sí, revisalas» a la pregunta de revisar por lectura el RLS y los permisos de las tablas públicas |
| Fecha de la lectura | 2026-12-14 12:52:13 UTC |
| Backend `live` | commit `9f4983c1` (#2070), deploy `dep-dcemvoc9v7es73bna94g` |
| Método | `SELECT` sobre catálogos del sistema; no se leyó ninguna fila de negocio |

## 2. Resultado

| Observación | Valor |
|---|---|
| Tablas de `public` | 36 |
| Con RLS activado | 36 (ninguna forzada) |
| Policies | 0 |
| Propietario | `postgres` en las 36 |
| Privilegios de `anon` y `authenticated` | Siguen otorgados en la mayoría de las tablas; RLS es lo que bloquea |
| `anon`, `authenticated` | Sin superusuario ni `BYPASSRLS` |
| Función `SECURITY DEFINER` en `public` | `rls_auto_enable`, de tipo `event_trigger` |
| Event trigger `ensure_rls` | Activo: activa RLS en cada tabla nueva de `public` |

No se observaron vistas, vistas materializadas ni tablas foráneas en `public`.

## 3. Lectura

- Con RLS y sin policies, `anon` y `authenticated` no leen ni modifican filas.
- `rls_auto_enable` aparece ejecutable por esos roles, pero una función de event trigger no puede
  invocarse directamente.
- El RLS activado y el trigger **no están en el repositorio** (`drizzle/`, `server/`, `scripts/`).
- Esto no es el RLS tenant del [ADR](../architecture/rls-tenant-isolation-adr.md), que sigue sin
  implementar: el aislamiento entre clínicas es solo el de la aplicación.

## 4. Riesgo residual

- El bloqueo depende solo de RLS. Revocar privilegios sobrantes es endurecimiento opcional:
  cambio de schema (R2) y ejecución sobre la base real (R3), sin autorizar.

## 5. No verificado

- Que la conexión de base de datos del backend `live` use el proyecto leído. La correspondencia de
  Storage se confirmó después ([acta EV-02](ACTA-EV-02-storage-bucket-privacy-2026-12-14.md)); no
  alcanza a la base.
- Rol efectivo de la conexión del backend y pooler: **NOT_RUN**.
- Schemas distintos de `public` y `storage`: **NOT_RUN**.
- Prueba por HTTP con la clave anónima: **NOT_RUN**.

## 6. Rollback de esta acta

Revert del commit documental.
