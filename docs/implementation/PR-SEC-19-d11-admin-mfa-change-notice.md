# PR-SEC-19 D11 — aviso por email de cambios de factores MFA (SEC-13)

## Estado base

`main@81e22805`. El [ADR PR-SEC-19](../architecture/PR-SEC-19-mfa-account-lifecycle-adr.md) registra D11
confirmada el 2026-12-21 y sin implementar.

## Cambio

`server/routes/admin-mfa.fastify.ts` envía un aviso informativo al email del propio administrador, por
el transporte ya configurado (SMTP o Gmail API), cuando:

- se registra un autenticador;
- se revoca un autenticador;
- se completa una recuperación con código;
- se regeneran los códigos de recuperación.

El correo lleva sólo el tipo de cambio y la fecha: sin enlaces, códigos, IP ni identificadores de
credencial. El envío no se espera y un fallo se registra como `ADMIN_MFA_CHANGE_NOTICE_FAILED` (sólo el
nombre del error); no altera la respuesta HTTP.

Sin migración, variables nuevas ni cambios de dependencias.

## Fuera de alcance

- El break-glass por script (`scripts/security/admin-mfa-break-glass.ts`) no envía aviso.
- No hay reintentos ni evento de auditoría del envío.
- El ADR y la auditoría se actualizan en un cambio documental aparte.

## Riesgo residual

Un admin sin email, o un despliegue sin transporte configurado, no recibe aviso (queda un log estructurado
`ADMIN_MFA_CHANGE_NOTICE` con el `requestId` y el resultado). El envío es best-effort: puede perderse si el proceso termina antes. No hay
evidencia runtime de entrega en staging ni producción.

## Rollback

Revertir el commit y redesplegar. No hay datos que migrar.
