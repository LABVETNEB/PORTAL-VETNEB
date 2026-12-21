# PR-SEC-19j-1 — estado de deshabilitación en los listados (SEC-13)

## Estado base

Apilado sobre PR-SEC-19i-2 (#2094) y los anteriores, todos abiertos. ADR
[PR-SEC-19](../architecture/PR-SEC-19-mfa-account-lifecycle-adr.md) §4.8.

## Por qué 19j se parte

19j es la interfaz de deshabilitación. Para mostrar «Deshabilitar» o «Reactivar» la UI necesita saber el estado, y los
listados admin no lo informaban. Este PR es sólo ese dato (backend, aditivo); la UI es 19j-2.

## Scope

Incluido: `disabledAt` y `disabledReasonCode` en los listados de usuarios y roles (admins y usuarios de clínica) y de
clínicas (la clínica y sus usuarios), con tests y realineo del censo M48 y del SQL exacto del listado de clínicas.
Excluido: UI, filtros por estado, cambios de schema, el resto de las respuestas.

## Comportamiento

- Los campos se agregan **sólo en los listados**: `disabledAt` (ISO o `null` si la cuenta está activa) y
  `disabledReasonCode` (uno del catálogo cerrado o `null`).
- Las demás respuestas (alta, edición, cambio de rol, credenciales) **omiten** los campos: «no consultado» no se confunde
  con «activa». Es un cambio aditivo; un cliente que los ignora no cambia.
- No hay filtro por estado: los listados siguen mostrando las cuentas deshabilitadas, que es lo que el admin necesita para
  reactivarlas.
- Se expone el código de motivo, nunca texto libre (no existe). El actor (`disabled_by_admin_user_id`) no se expone: el
  historial completo vive en `audit_log`.

## Realineos (sin debilitar)

- `admin-clinics.fastify.test.ts` ancla el SQL exacto del listado; la lista de columnas del `select` ahora incluye
  `"disabled_at", "disabled_reason_code"` y el `ORDER BY`, `LIMIT` y `OFFSET` quedan idénticos.
- M48: `server/features` 169/21.449 → 169/21.507 (Clinics 2.791, Users/Roles 705); total 261/55.550.

## Rollback

Revertir el commit. Es aditivo: no hay datos que migrar ni clientes que dependan de los campos (la UI llega en 19j-2).

## Límites

- Probado sin DB: el SQL real del listado no se ejecutó (los tests anclan el texto de la consulta y la forma de la
  respuesta).
- Requiere la migración 0034 aplicada antes de desplegar (el schema ya la declara desde 19h).

## Validaciones

| Gate | Estado |
|---|---|
| `account-disable-enforcement.test.ts` (6), `admin-clinics.fastify.test.ts`, M48, 01B | PASSED |
| `pnpm typecheck`, `pnpm typecheck:test` | PASSED |
| Resto: ver cuerpo del PR | — |
