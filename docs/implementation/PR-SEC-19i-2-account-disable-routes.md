# PR-SEC-19i-2 — deshabilitar y reactivar cuentas (SEC-13)

## Estado base

Apilado sobre PR-SEC-19i-1 (#2093) y los anteriores, todos abiertos. ADR
[PR-SEC-19](../architecture/PR-SEC-19-mfa-account-lifecycle-adr.md) §4.8, §4.9, §5.1 y §5.2. Con 19h (columnas) y 19i-1
(enforcement en login y sesiones), este PR agrega la **escritura**: es el primero que puede dejar una cuenta deshabilitada.

## Scope

Incluido: feature `server/features/account-disable` (servicio y repositorio transaccional), ruta
`server/routes/admin-account-disable.fastify.ts`, patrón del gate de step-up, seis eventos de auditoría, registro en
`fastify-app.ts`, tests y realineo de los guards de arquitectura que anclan inventarios (M45, M46, M48).
Excluido: UI (19j), ocultar perfil y buscador público de una clínica deshabilitada, bloquear altas de informes de una
clínica deshabilitada, notificación por email (D11), ejecución contra DB.

## Rutas (todas `POST`, sesión admin + step-up + motivo)

| Entidad | Deshabilitar | Reactivar |
|---|---|---|
| Admin | `/api/admin/users-roles/admin/:id/disable` | `.../enable` |
| Usuario de clínica | `/api/admin/users-roles/clinic/:id/disable` | `.../enable` |
| Clínica | `/api/admin/clinics/:id/disable` | `.../enable` |

Cuerpo de `disable`: `{ "reasonCode": "security_incident" | "offboarding" | "billing" | "requested" | "other" }`; sin
texto libre. Respuestas: 200 `{ success, sessionsRevoked, warning? }`, 400 id o motivo inválido, 401 sin sesión, 403
sin origen permitido o sin step-up (`mfa_step_up_required`, que el cliente de 19f-2 ya resuelve), 404, 409, 500
genérico. Origen estricto y `cache-control: no-store`, como las rutas MFA.

## Comportamiento

- **Una transacción:** bloqueo de filas, marca de estado (`disabled_at`, actor, motivo), revocación y **auditoría**. Si la
  auditoría falla se revierte todo (D10: la auditoría de acciones críticas bloquea la operación).
- **Revocación:** admin → se borran sus `admin_sessions` y se consumen sus desafíos pendientes; usuario de clínica → sus
  `active_sessions`; clínica → las `active_sessions` de todos sus usuarios. El enforcement por request de 19i-1 cubre la
  carrera con un login en curso.
- **Salvaguardas de admin:** no se puede deshabilitar la propia cuenta, ni dejar el sistema sin otro admin activo con
  acceso utilizable. «Utilizable» es estar activo y, con `ADMIN_MFA_REQUIRED=true`, tener un autenticador activo.
  Se bloquean **todas** las filas de `admin_users` en la transacción: dos admins no pueden deshabilitarse a la vez.
- **Último `clinic_owner` (D9):** se permite, sólo por un admin, y la respuesta trae `warning: "last_clinic_owner"` y la
  auditoría `lastOwner: true`.
- **Reactivar:** exige step-up, no restaura sesiones (vuelve a revocarlas, por si un login en carrera creó una; además, crear una sesión bloquea la cuenta con `FOR SHARE` y falla si está deshabilitada), y limpia estado, actor y motivo. Un admin o usuario de clínica
  deshabilitado por `security_incident` **no** se reactiva por la API (409 `credentials_reset_required`): ADR §5.1 exige
  antes reseteo de contraseña y, para admins, re-enrolamiento. Una clínica sí puede reactivarse tras un incidente.
- **Auditoría:** `admin_user.disabled|enabled`, `clinic_user.disabled|enabled`, `clinic.disabled|enabled`, con actor,
  objetivo, clínica, código de motivo y cantidad de sesiones revocadas. Nunca texto libre ni datos de credenciales.
- Un error inesperado responde 500 genérico; el detalle va al log sin mensaje del error.

## Decisiones por defecto (D8/D9 siguen abiertas)

Se siguen las recomendaciones del ADR: D9 implementada como se describe. D8 queda **parcial**: una clínica deshabilitada
bloquea a sus usuarios y revoca sus sesiones (este PR y 19i-1), y sus tokens de particulares y enlaces públicos de informe
**se mantienen** (no se tocan), pero ocultar su perfil/buscador público y bloquear altas de informes de esa clínica no está
implementado: queda para un PR siguiente. Hasta entonces una clínica «deshabilitada» sigue apareciendo en el listado público.

## Rollback

Revertir el commit retira las rutas; las cuentas ya deshabilitadas siguen deshabilitadas por el enforcement de 19i-1. Para
reactivarlas hay que usar SQL manual (R3). Revertir 19i-1 reactiva de hecho las cuentas deshabilitadas (ADR §9): no
hacerlo sin listar `disabled_at` y dejar inutilizables esas contraseñas. Las columnas no se eliminan durante un incidente.

## Límites

- Probado sin DB: el SQL del repositorio **no se ejecutó**. Hay que probarlo contra una base de CI o staging antes de
  usarlo (bloqueos `FOR UPDATE`, `DELETE ... RETURNING`, auditoría transaccional, revocación de clínica con subconsulta).
- Fechas en SQL crudo: `postgres@4` rechaza un `Date` como parámetro (`ERR_INVALID_ARG_TYPE`), así que `setState` y la
  consumición de desafíos pasan ISO con cast a `timestamp`. Lo detectó el spec PostgreSQL de 19m en CI; los tests con
  repositorio simulado no podían verlo.
- Sin UI: sólo se opera por API hasta 19j.
- Sin reseteo de credenciales integrado a la reactivación de incidentes.
- Requiere 0033 y 0034 aplicadas antes de desplegar.

## Validaciones

| Gate | Estado |
|---|---|
| Tests nuevos: servicio (12), rutas y gate (5) | PASSED |
| `pnpm typecheck`, `pnpm typecheck:test`, `pnpm build`, eslint de lo tocado | PASSED |
| Guards M45, M46, M48, 01B, audit | PASSED, realineados sin debilitarlos |
| SQL real contra PostgreSQL | NOT_RUN |
| `pnpm test` | ver cuerpo del PR |
