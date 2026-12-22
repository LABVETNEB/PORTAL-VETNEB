# PR-SEC-19h — schema de deshabilitación de cuentas (migración 0034)

## Estado base

Apilado sobre PR-SEC-19g (#2091) y los anteriores, todos abiertos. ADR
[PR-SEC-19](../architecture/PR-SEC-19-mfa-account-lifecycle-adr.md) §4.6 y §5 (*Proposed*). Las decisiones D8 y D9
del ADR afectan al backend (19i), no a estas columnas; siguen abiertas.

## Scope

Incluido (schema-only, R2): migración `0034_account_disable_schema.sql`, columnas en `drizzle/schema.ts`,
entrada en el journal, test de la migración, realineo del ancla del journal y este documento.

Excluido: lectura o escritura de las columnas desde el backend, filtros en login y sesiones, revocación,
auditoría, rutas, UI (19i y 19j), backfill, ejecución contra cualquier DB real.

## Cambios

`admin_users`, `clinic_users` y `clinics` reciben, todas nullable y sin default:

| Columna | Tipo | Nota |
|---|---|---|
| `disabled_at` | `timestamp` | `NULL` = activa; el estado se deriva de esta columna |
| `disabled_by_admin_user_id` | `integer` FK `admin_users(id)` `ON DELETE SET NULL` | actor; el historial completo vive en `audit_log` |
| `disabled_reason_code` | `varchar(32)` | `CHECK` con `security_incident`, `offboarding`, `billing`, `requested`, `other` (`NOT VALID`: no revisa filas viejas) |

Decisiones de diseño:

- Sin backfill ni `NOT NULL`: toda fila existente queda activa y el comportamiento actual no cambia.
- Motivo de código cerrado, sin texto libre (ADR §5.1), para no guardar datos personales.
- La deshabilitación de una clínica se **deriva** (no se escribe en cada usuario), así reactivar no revive bajas
  individuales; eso se resuelve en 19i, no acá.
- Re-ejecutable (`IF NOT EXISTS` y chequeo de `pg_constraint`), igual que 0030–0033.

## Riesgo de despliegue: migrar antes que el código

`drizzle/schema.ts` ya declara las columnas. Drizzle selecciona **todas** las columnas del schema en
`db.select().from(adminUsers|clinicUsers|clinics)`, así que **si este código se despliega antes de aplicar 0034, esas
consultas fallan con `42703`** (login de admin y de clínica incluidos). Es el mismo riesgo que ya se materializó con
0033 (ver el gate de schema de Render, PR #2081). Orden obligatorio: aplicar 0034 (R3, con delegación específica y
entorno nombrado) y recién después desplegar. Este PR no debe fusionarse a `main` con auto-deploy sin ese gate.

## Rollback

Seguro mientras 19i no esté desplegado (ningún código usa las columnas), **siempre que se revierta el código antes que
la base** por el mismo motivo de `42703`:

```sql
ALTER TABLE "clinics"
  DROP COLUMN IF EXISTS "disabled_reason_code",
  DROP COLUMN IF EXISTS "disabled_by_admin_user_id",
  DROP COLUMN IF EXISTS "disabled_at";
ALTER TABLE "clinic_users"
  DROP COLUMN IF EXISTS "disabled_reason_code",
  DROP COLUMN IF EXISTS "disabled_by_admin_user_id",
  DROP COLUMN IF EXISTS "disabled_at";
ALTER TABLE "admin_users"
  DROP COLUMN IF EXISTS "disabled_reason_code",
  DROP COLUMN IF EXISTS "disabled_by_admin_user_id",
  DROP COLUMN IF EXISTS "disabled_at";
```

Con el enforcement de 19i desplegado, revertir reactiva de hecho las cuentas deshabilitadas (ADR §9): antes hay que
listar las cuentas con `disabled_at` y dejarles la contraseña inutilizable, o no revertir. Las columnas no se eliminan
durante un incidente. Estado del rollback: **no probado contra una base**.

## Validaciones

| Gate | Estado |
|---|---|
| `account-disable-schema-migration.test.ts` (8) y `admin-clinics-db-contract.test.ts` | PASSED (con índice temporal: el archivo nuevo aún no está versionado) |
| `pnpm typecheck`, `pnpm typecheck:test`, `pnpm build` | PASSED |
| `pnpm test` | ver cuerpo del PR |
| `pnpm validate:local:schema` (`schema:verify`) | BLOCKED: requiere DB |
| Aplicar 0034 y probar el rollback sobre una base | BLOCKED: requiere delegación de ejecución contra DB |
| `pnpm audit` | NOT_RUN: sin cambios de dependencias |

## Riesgo residual

- La migración no se ejecutó contra ninguna DB; la DB productiva tiene historial Drizzle divergente, por lo que
  aplicarla ahí es R3 y exige verificar antes `drizzle.__drizzle_migrations`.
- El `CHECK` queda `NOT VALID`; una futura `VALIDATE CONSTRAINT` es opcional.
- Las columnas quedan inertes hasta 19i.
