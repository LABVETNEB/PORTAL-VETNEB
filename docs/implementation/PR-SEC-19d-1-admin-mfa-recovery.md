# PR-SEC-19d-1 — revocación y recuperación de MFA administrativo (SEC-13)

## Estado base

`main` en `db24d846` (PR #2084). ADR [PR-SEC-19](../architecture/PR-SEC-19-mfa-account-lifecycle-adr.md)
(*Proposed*), §4.4 y §4.5. Primera mitad de 19d; el script break-glass y su runbook (§4.4, vía 3) van en
19d-2.

## Scope

Incluido (R2, backend): revocación de credenciales, códigos de recuperación, login de recuperación con
registro de un autenticador nuevo, tres eventos de auditoría, tests y realineación del censo M48.

Excluido: break-glass y runbook (19d-2), UI (19e), step-up en acciones sensibles (19f), obligatoriedad (19g),
schema, dependencias, variables de entorno y ejecución contra cualquier DB real.

## Comportamiento

| Ruta (`/api/admin/auth/mfa`) | Requiere | Efecto |
|---|---|---|
| `POST /credentials/:id/revoke` | sesión con segundo factor de los últimos 10 min | Revoca una credencial y las sesiones creadas con ella; invalida desafíos pendientes. 409 si es la última |
| `POST /recovery-codes` | igual | Reemplaza el lote: los códigos sin usar del anterior quedan inválidos. Devuelve 10 códigos una sola vez |
| `POST /recovery` | cookie del desafío de login (contraseña ya probada) | Consume el código y entrega opciones para registrar un autenticador. **No da sesión** |
| `POST /recovery/verify` | cookie de recuperación | Revoca todas las credenciales y sesiones, registra la nueva y emite un lote nuevo, en una transacción. No da sesión: hay que iniciar de nuevo |

- Al registrar el segundo autenticador, `POST /credentials/verify` devuelve el primer lote de códigos.
- Código: 128 bits, 8 grupos de 4 hex; en la base sólo el digest SHA-256. El consumo es atómico.
- Recuperación: 5 intentos por hora por cuenta (store persistente, fail-closed), independiente de IP.
- Eventos: `auth.admin.mfa.revoked`, `.recovery_used` y `.recovery_regenerated`; un código inválido emite
  `auth.admin.mfa.failed`. Ninguno lleva códigos, digests ni claves.
- Revocar y recuperar serializan con un bloqueo de la fila del admin, igual que la cuota de desafíos.

## Decisiones y límites

- No se permite revocar la última credencial por HTTP: con MFA opcional dejaría la cuenta a un solo factor
  sin que nadie lo decida. Esa salida es el break-glass (19d-2).
- Un código gastado en `/recovery` no se devuelve si el registro posterior falla: hay que usar otro. Por eso
  el lote es de 10 y se regenera con cada recuperación.
- La notificación de cambios de factores (D11) queda en la auditoría: no hay canal de aviso todavía.
- La auditoría de estas acciones no es transaccional con el cambio (D10 sigue sin decidir).
- No se limpian desafíos ni códigos vencidos.

## Validaciones

| Gate | Estado |
|---|---|
| `admin-mfa-webauthn.test.ts` (10 casos, autenticador por software) | PASSED |
| `pnpm typecheck`, `typecheck:test`, `build` | PASSED |
| ESLint sobre la feature y la ruta | PASSED |
| `pnpm test` (6212 pruebas) | FAILED por entorno (6190 pasan, 21 fallan): 13 de PostgreSQL sin `DATABASE_URL` y 8 de `pr-governance` por firma de commits |
| Transacciones del repositorio contra PostgreSQL real | BLOCKED: sin DB local |
| `pnpm audit` | NOT_RUN: sin cambios de dependencias |

## Rollback

Revertir el commit. No toca schema. Si ya hay credenciales y códigos emitidos, quedan inertes en las tablas.
