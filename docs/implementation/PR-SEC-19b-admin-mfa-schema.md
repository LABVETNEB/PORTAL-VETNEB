# PR-SEC-19b — schema de MFA administrativo (migración 0033)

## Estado base

`main` en `b1247bae`. ADR [PR-SEC-19](../architecture/PR-SEC-19-mfa-account-lifecycle-adr.md) (*Proposed*).
Decisiones de Nico para esta fase, tomadas en conversación: D1 solo WebAuthn, D2 passkeys sincronizables y
llaves físicas, D3 dependencia, schema y variables autorizados **por PR** (este PR es solo el schema).

## Scope

Incluido (schema-only, R2): migración `0033_admin_mfa_schema.sql`, tablas y columnas en
`drizzle/schema.ts`, entrada en `drizzle/migrations/meta/_journal.json`, test de la migración, realineo del
ancla del journal y este documento.

Excluido: dependencia WebAuthn (PR 19c), lectura o escritura de las tablas desde el backend, variables de
RP ID y orígenes, UI, recuperación y break-glass (19d), deshabilitación de cuentas (`disabled_at`, PR 19h),
backfill, ejecución contra cualquier DB real. Ninguna ruta ni consulta existente cambia.

## Cambios

| Objeto | Contenido |
|---|---|
| `admin_mfa_credentials` | `credential_id` único, `public_key`, `sign_count` (`bigint`, 0..4294967295), `transports`, `backup_eligible`, `backup_state`, `label`, `created_at`, `last_used_at`, `revoked_at`. FK a `admin_users` con `ON DELETE CASCADE` |
| `admin_mfa_recovery_codes` | `code_digest` único (sólo el digest, nunca el código), `batch_id`, `created_at`, `used_at`. FK a `admin_users` con `CASCADE` |
| `admin_auth_challenges` | `token_digest` único, `purpose` con `CHECK` (`login`, `register`, `step_up`, `recovery`, `operator_enrollment`), `challenge`, `session_id` nullable (FK `CASCADE`), `attempts >= 0`, `expires_at`, `consumed_at` |
| `admin_sessions` | `mfa_verified_at`, `mfa_credential_id` (FK a credenciales, `ON DELETE SET NULL`), `step_up_at`; las tres nullable, sin default |

Decisiones de diseño:

- `sign_count` es `bigint`: el contador de WebAuthn es `uint32` y no cabe en `integer` de PostgreSQL.
- Sin backfill ni columnas `NOT NULL` en tablas existentes: las filas actuales de `admin_sessions` quedan con
  `NULL`, que equivale a «sin segundo factor» y conserva el comportamiento actual.
- El estado pre-auth vive en tabla propia (`admin_auth_challenges`) y no como una sesión con marca, según el
  ADR §4.2.
- `revoked_at` en lugar de borrar credenciales: se conserva evidencia; el `SET NULL` de la sesión es sólo
  para el caso de borrado manual.
- La migración es re-ejecutable (`IF NOT EXISTS`), igual que 0030–0032. Los nombres de restricción están
  fijados para poder verificarlos.
- No se tocan `admin_users`, `clinic_users` ni `clinics`: `disabled_at` pertenece al PR 19h.

## Rollback

Seguro mientras el PR 19c no esté desplegado (ningún código usa los objetos). Orden obligatorio: primero los
dependientes.

```sql
DROP TABLE IF EXISTS "admin_auth_challenges";

ALTER TABLE "admin_sessions"
  DROP COLUMN IF EXISTS "mfa_verified_at",
  DROP COLUMN IF EXISTS "mfa_credential_id",
  DROP COLUMN IF EXISTS "step_up_at";

DROP TABLE IF EXISTS "admin_mfa_recovery_codes";
DROP TABLE IF EXISTS "admin_mfa_credentials";
```

Además se revierte el commit (`schema.ts`, journal y test). El rollback descarta credenciales, códigos y
desafíos guardados. **No usar este rollback si MFA ya fue obligatorio** (ADR §9): revertir devuelve el
sistema a un solo factor y exige antes rotar la contraseña admin. Si 19c ya se desplegó, revertir 19c antes.

Estado del rollback: **no probado contra una base**; ver validaciones.

## Validaciones

| Gate | Estado |
|---|---|
| Test dirigido `admin-mfa-schema-migration.test.ts` | PASSED (10/10, con índice temporal porque el archivo aún no está versionado) |
| `admin-clinics-db-contract`, `migration-integrity`, `migration-snapshot-integrity` | PASSED (con el mismo índice temporal) |
| `pnpm typecheck` | PASSED |
| `pnpm typecheck:test` | PASSED |
| `pnpm build` | PASSED |
| `pnpm test` (6191 pruebas) | FAILED por entorno, sin causa en el cambio: 29 por archivos aún sin versionar (PASSED al repetirlas con índice temporal, 144/144), 13 de integración que requieren `DATABASE_URL` (NOT_RUN en la práctica) y 8 de `pr-governance` por `git commit` firmado en repos temporales (PASSED 8/8 con la firma desactivada para el proceso) |
| `pnpm validate:local` | no ejecutado como comando único: sus piezas se corrieron por separado arriba |
| `pnpm validate:local:schema` (`schema:verify`) | BLOCKED: requiere DB |
| Aplicar 0033 y probar el rollback sobre una base | BLOCKED: requiere delegación de ejecución contra DB |
| `pnpm audit` | NOT_RUN: sin cambios de dependencias |

## Riesgo residual

- La migración no se ejecutó contra ninguna DB. La DB productiva tiene historial Drizzle divergente (ver
  `global-search-states-0031-production-repair-acta.md`): aplicar 0033 en producción es R3, exige delegación
  específica y verificar antes qué migraciones registra `drizzle.__drizzle_migrations`.
- Las tablas quedan inertes hasta 19c; un esquema sin uso no reduce el riesgo de SEC-13 por sí solo.
- Faltan D7–D11 del ADR; ninguna bloquea este PR.
