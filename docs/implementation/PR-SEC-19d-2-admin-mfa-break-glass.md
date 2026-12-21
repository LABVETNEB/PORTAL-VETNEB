# PR-SEC-19d-2 — break-glass del MFA administrativo (SEC-13)

## Estado base

Apilado sobre PR-SEC-19d-1 (#2085, abierto). ADR PR-SEC-19 §4.4 vía 3. Cierra la fase 19d.

## Scope

Incluido (R2): script offline `scripts/security/admin-mfa-break-glass.ts`, evento de auditoría
`auth.admin.mfa.break_glass`, runbook `docs/ops/ADMIN_MFA_BREAK_GLASS_RUNBOOK.md`, tests y realineación del
censo M48 (`server/lib` 38/6.404 → 38/6.405).

Excluido: ejecución contra cualquier DB (R3, [MANUAL-NICO]), endpoints, UI, schema, dependencias,
códigos de enrolamiento (dependen de MFA obligatorio, 19g).

## Comportamiento

Dry-run por defecto; `--execute --confirm usuario@entorno` aplica en una transacción: revoca credenciales,
borra sesiones, invalida desafíos y códigos y audita. Sólo lee `BREAK_GLASS_DATABASE_URL`. Detalle y
procedimiento en el runbook.

## Decisiones

- El ADR menciona un «código de enrolamiento». Con MFA opcional, sin credenciales el login no pide segundo
  factor y un código sería inutilizable; se difiere a 19g y queda escrito en el runbook.
- El evento usa `actor_type = system`: el script no tiene una identidad admin. El operador queda en la
  metadata como etiqueta, sin datos personales.

## Validaciones

| Gate | Estado |
|---|---|
| `admin-mfa-break-glass.test.ts` (5 casos) y `audit.test.ts` | PASSED |
| `pnpm typecheck`, `typecheck:test`, `build` | ver cierre |
| SQL del script contra PostgreSQL real | BLOCKED: sin DB; el ensayo no productivo es previo a usarlo |
| Ejecución del script en cualquier entorno | NOT_RUN |

## Rollback

Revertir el commit. Una ejecución real del script no se deshace: las credenciales revocadas y las
sesiones borradas requieren re-enrolar.
