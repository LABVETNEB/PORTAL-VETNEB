# PR-SEC-19 D7 — sesión administrativa de 8 h como máximo (SEC-13)

## Estado base

`main@64ddfb32`. El [ADR PR-SEC-19](../architecture/PR-SEC-19-mfa-account-lifecycle-adr.md) registra D7
confirmada el 2026-12-21 y sin implementar: las tres superficies compartían `SESSION_TTL_HOURS`
(24 h como máximo).

## Cambio

`ENV.adminSessionTtlHours = min(SESSION_TTL_HOURS, 8)`. Fija `expiresAt` y `Max-Age` de la cookie
`admin_session_id` en los tres caminos que crean sesión admin:

- `POST /api/admin/auth/login`;
- el segundo factor (`server/routes/admin-mfa.fastify.ts`);
- el login unificado `POST /api/auth/login`.

Sin migración, variables nuevas ni cambios de dependencias.

## Fuera de alcance

- Clínica y particular siguen con `SESSION_TTL_HOURS`.
- La inactividad admin (`ADMIN_SESSION_IDLE_TIMEOUT_MINUTES`) no cambia.
- D11 (notificación de cambios de factores).
- El ADR y la auditoría se actualizan en un cambio documental aparte.

## Riesgo residual

Las sesiones emitidas antes del despliegue conservan su `expiresAt` (hasta 24 h). No se revocan. No hay
evidencia runtime en staging ni producción.

## Rollback

Revertir el commit y redesplegar. No hay datos que migrar.
