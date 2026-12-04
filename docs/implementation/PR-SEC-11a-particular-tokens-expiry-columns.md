# PR-SEC-11a — columnas `expires_at` y `revoked_at` en `particular_tokens`

## Estado base

`main` en `a7ecbc3e`. SEC-03 del roadmap
(`docs/audit/AUDITORIA_SEGURIDAD_CAJA_BLANCA_ROADMAP_2026-11-11.md`): los tokens de particular sólo tienen
`is_active`; no hay columnas de vencimiento ni de revocación.

## Scope

Incluido (schema-only, R2): migración `0032_particular_tokens_expiry_revocation.sql`, columnas nullable
`expires_at` y `revoked_at` (`timestamp`, sin default) en `drizzle/schema.ts`, entrada en
`drizzle/migrations/meta/_journal.json` y este documento.

Excluido: lectura o escritura de las columnas desde el backend (PR-SEC-11b), política de vencimiento por
defecto (decisión de Nico), backfill, índices, constraints, ejecución contra cualquier DB real.

## Cambios

- Columnas nullable sin default: ningún dato existente cambia y ningún código actual las lee ni las escribe.
  `NULL` conserva la semántica actual (token sin vencimiento y no revocado).
- `ADD COLUMN IF NOT EXISTS`: re-ejecutable, consistente con 0030.
- Sin backfill: asignar vencimientos a tokens existentes es una decisión de política para 11b.

## Rollback

Seguro mientras PR-SEC-11b no esté desplegado (ningún código usa las columnas):

```sql
ALTER TABLE "particular_tokens"
  DROP COLUMN IF EXISTS "expires_at",
  DROP COLUMN IF EXISTS "revoked_at";
```

Además se revierte el commit (schema.ts y journal). Si 11b ya se desplegó, revertir 11b antes. El rollback
descarta los valores que las columnas hubieran guardado.

## Validaciones

| Gate | Estado |
|---|---|
| `pnpm typecheck` | ver PR |
| `pnpm typecheck:test` | ver PR |
| Guards de migración y arquitectura | ver PR |
| `pnpm validate:local:schema` (`schema:verify`) | BLOCKED: requiere DB |
| Aplicar migración y probar rollback localmente | BLOCKED: requiere delegación de ejecución contra DB |

## Riesgo residual

La migración no se ejecutó contra ninguna DB. La DB productiva tiene historial Drizzle divergente (ver
`global-search-states-0031-production-repair-acta.md`): aplicar 0032 en producción requiere su propia
delegación R3 y verificar antes qué migraciones registra `drizzle.__drizzle_migrations`.
