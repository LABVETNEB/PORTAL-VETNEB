# PR-SEC-RR — Correcciones de la revisión de rutas del backend (RR-01 a RR-07)

## Estado base

`main` en `3ccba6b2`. Hallazgos de §11.15 de `docs/audit/SEGURIDAD_DRIVE_REA_VETNEB_2026-11-10.md`.
El repositorio es público: este documento describe el comportamiento nuevo, no cómo se explotaba el anterior.

## Cambios

| Id | Comportamiento nuevo | Código |
|---|---|---|
| RR-01 | La reconfirmación MFA se decide por la ruta que resolvió el router. | `server/lib/admin-step-up-gate.ts` |
| RR-02 | El registro de intentos fallidos no guarda identificadores con forma de token; quedan como `null`. | `loginIdentifierForLog` en `server/lib/login-rate-limit.ts`; login unificado, de clínica y de admin |
| RR-03 | Las celdas de los CSV que empiezan con `=`, `+`, `-`, `@`, tabulación o retorno llevan un apóstrofo delante. | `escapeCsvCell` en `server/lib/audit-log.ts`, ahora también para intentos fallidos |
| RR-04 | El login hace la misma cantidad de verificaciones argon2 exista o no la cuenta. | `verifyPassword` acepta `null` y verifica un señuelo |
| RR-05 | Un plan de ruta nace `draft` o `planned`; después sólo cambia de estado por `release`, `start`, `complete` o `cancel`, que validan y auditan. `status` en el PATCH responde 400. | `server/routes/logistics-route-plans.fastify.ts` |
| RR-06 | Cada caché de planes y métricas guarda hasta 500 entradas y descarta la más antigua. | `logistics-route-plans-cache.ts` |
| RR-07 | Se auditan alta, cambio de informe y baja de tokens de particular, y cada URL firmada que reciben clínica y admin. | rutas de tokens y de informes |

### Eventos nuevos (RR-07)

| Evento | Metadata |
|---|---|
| `particular_token.created` | `particularTokenId`, `tokenLast4`, `emailSent`, `revoked` |
| `particular_token.report_changed` | `particularTokenId`, `tokenLast4`, `previousReportId` |
| `particular_token.deleted` | `particularTokenId` |
| `report.url_issued` | `disposition` = `preview` o `download` |

Nunca se guardan el token, la URL ni `storagePath`. El alta se registra aunque falle el correo, porque el
token llegó a existir. `writeAuditLog` captura sus errores: un fallo de auditoría no rompe la operación.
El filtro de auditoría acepta además los eventos de MFA y de deshabilitación, que se escribían pero no se
podían filtrar.

## Sin migración

`audit_log.event` es `varchar` sin constraint; `drizzle/schema.ts` sólo suma valores a la lista de tipos.

## Exclusiones

- Frontend: los eventos nuevos se muestran con su nombre técnico, sin etiqueta en español.
- Filas ya guardadas en `login_failed_attempts`: no se tocan. Revisarlas o depurarlas es una operación
  sobre datos reales (R3), con autorización aparte.
- CI, dependencias, evidencia en staging o producción.

## Riesgo residual

- Cada pedido de URL firmada agrega una escritura en `audit_log`.
- Un login exitoso de clínica cuesta una verificación argon2 más (unos 33 ms en local).
- Un cliente externo que cambiara `status` por PATCH recibe 400; el frontend del repositorio no lo usa.

## Guards realineados

`m48` (LOC), `m33-closeout` (opciones de las rutas) y `security-write-attribution-boundaries`, que ahora
exige el actor autenticado en las seis escrituras de auditoría de tokens.

## Validaciones (local, 2026-12-30)

| Gate | Estado |
|---|---|
| `pnpm typecheck`, `pnpm typecheck:test`, `pnpm build`, `pnpm schema:verify`, `pnpm security:public-surface` | PASSED |
| Suite sin los 14 archivos que piden PostgreSQL, en tres partes | PASSED (6.305, 1 omitido) |
| 14 archivos de PostgreSQL contra la base local de prueba | PASSED; los que miden latencia, corridos sin otra carga |
| `pnpm audit`, E2E | NOT_RUN: no cambian dependencias ni frontend |
| Staging y producción | NOT_RUN: requiere autorización (R3) |

## Rollback

Revertir el commit. No hay datos ni schema que deshacer.
