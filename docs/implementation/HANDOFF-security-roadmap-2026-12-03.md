# Handoff — roadmap de seguridad (2026-12-03)

Documento de continuidad para retomar el trabajo en otro equipo. Fuente de verdad del roadmap:
`docs/audit/AUDITORIA_SEGURIDAD_CAJA_BLANCA_ROADMAP_2026-11-11.md`. Reglas operativas: `AGENTS.md`.

## Estado base

- `main` incluye PR-SEC-12b (#2045, `cbc10dd2`) y PR-SEC-15 / SEC-15 (#2044, `a7ecbc3e`).
- PR #2046 (PR-SEC-15a, rama `feat/sec-15a-csp-report-telemetry`, head `a6e431c3`) abierto; sin merge delegado.
- Checks required en verde sobre `a6e431c3` al momento de escribir: `validate-pr-governance`, `qga-workflow-security`, `validate-backend`, `validate-frontend`.

## Estado por PR del roadmap

| PR | Estado | Nota |
|---|---|---|
| PR-SEC-01..09, 13, 16 | COMPLETE | |
| PR-SEC-12 | COMPLETE | #2045 |
| PR-SEC-17 | COMPLETE | #2044 |
| PR-SEC-15a | PR abierto | #2046; telemetría CSP agregada y sanitizada en producción |
| PR-SEC-10 | PARTIAL | diseño distinto (IP firmada + techos independientes de IP); sin fail-fast de `TRUST_PROXY`; activación productiva no verificada |
| PR-SEC-11b | PARTIAL | vencimiento por `createdAt + PARTICULAR_TOKEN_TTL_DAYS`; sin `revokedAt` |
| PR-SEC-11a, 14, 15b, 15c, 20 | NOT_STARTED | ver dependencias |
| PR-SEC-18 | BLOCKED | EV-02 + §14 |
| PR-SEC-19 | BLOCKED | decisión de producto |
| EV-01 | PARTIAL | sólo staging |
| EV-02, EV-03 | BLOCKED | sin acta; R3 manual |

## Dependencias de lo pendiente

- **15b y 15c:** 15a en producción + 2 semanas de reportes (+ EV-03 para 15c).
- **PR-SEC-10 y 14:** EV-01 en producción.
- **11a y 11b:** decisión de Nico sobre política de vencimiento + autorización R2 de schema.
- **18:** EV-02 (R3 manual) y entry criteria de §14.
- **20:** parte local A/B cross-tenant necesita DB; parte staging necesita delegación R3.

## Observaciones fuera de scope

- Test flaky `los errores de pricing se correlacionan con X-Request-ID sin metadata extra` (`test/integration/app/fastify-app.test.ts`): prohíbe "4821" en una línea con requestId UUID aleatorio. `gh run rerun --failed` lo resuelve.
- Carrera rehash-vs-reset en `upsertClinicUser` (`server/db.ts`): PR-SEC-06b cerrado como innecesario.
- Tokens legacy con `expires_at` nulo siguen válidos en lectura; no medido (requiere DB).
- Errores de referencia cruzada en el roadmap: EV-01 dice desbloquear "PR-SEC-04, PR-SEC-12" (debería ser 10 y 14); EV-03 dice "11b/c" (debería ser 15b/c).
- `QGA Governance` tuvo `startup_failure` en `pull_request_target` el 2026-12-03; causa no determinada.

## Entorno del equipo remoto

- `pnpm install` (versión fijada por `packageManager`).
- `DATABASE_URL` hacia una DB local de CI para las 10 suites Postgres; sin ella `pnpm test` falla de forma ambiental y `pnpm validate:local` se corta.
- Commits firmados por SSH: la clave debe estar cargada en el agente; en Windows usar `-c gpg.ssh.program=C:/Windows/System32/OpenSSH/ssh-keygen.exe`.
- Tras E2E, revertir `frontend/next-env.d.ts` si cambió; si se editó CSS global con el dev server caído, borrar `frontend/.next`.

## Reglas que siguen vigentes

Cada PR R2/R3 requiere autorización específica de Nico; commit, push, creación de PR y merge se delegan por separado y por scope. El merge exige `--match-head-commit` y los cuatro checks required en `SUCCESS` sobre el head exacto. Los gates reportan sólo PASSED/FAILED/NOT_RUN/NOT_AVAILABLE/BLOCKED.
