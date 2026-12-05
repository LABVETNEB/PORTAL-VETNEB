# Plan de aplicación de la migración 0032 en producción

Documento de plan. No ejecuta nada. Aplicarlo es R3 y exige una delegación específica y actual de Nico
(AGENTS.md §3 y §14–17): entorno nombrado, target nombrado, SQL fijado por SHA-256, precondiciones verificadas.
Sigue el patrón del acta de 0031 (`global-search-states-0031-production-repair-acta.md`).

## 1. Estado observado (lecturas, 2026-12-05)

- `main` en `2fbfc88e` incluye PR-SEC-11a (#2047, columnas en `drizzle/schema.ts` y migración 0032) y PR-SEC-11b (#2048).
- Render, lectura de servicios y deploys:
  - `PORTAL-VETNEB` (`srv-d7p5d457vvec73buii70`, autoDeploy por commit): deploy `live` de `2fbfc88e` desde 2026-12-05 02:58Z. Desde 2026-12-04 13:32Z corría el código de 11a.
  - `portal-vetneb-backend-staging` (`srv-d86p7jfavr4c73ebb6ug`, autoDeploy `checksPass`): `live` en `57d2c428` (incluye 11a) desde 2026-12-04 14:43Z. Es probable que despliegue `2fbfc88e` a continuación.
  - Según el acta de 0031, los dos servicios backend comparten la base de producción.
- **No verificado:** si la base de producción ya tiene `particular_tokens.expires_at` y `revoked_at`. No se consultó la base. `db:migrate` no aplica nada en esa base (historial Drizzle desalineado), así que no hay motivo para suponer que 0032 se aplicó.

## 2. Riesgo si las columnas no existen

Drizzle enumera todas las columnas del schema en cada `select()` sobre `particular_tokens`. Sin las dos columnas, esas consultas fallan con SQLSTATE `42703`. Rutas afectadas a verificar: login y sesión de particular, listado y creación de tokens de particular (admin y clínica) y las lecturas por id y por hash del repositorio. El comportamiento exacto en producción no está observado: hay que confirmarlo en el prechequeo.

Como el código ya está desplegado, el orden "migrar antes de desplegar" ya no es posible: el objetivo pasa a ser aplicar 0032 cuanto antes.

## 3. Migración

`drizzle/migrations/0032_particular_tokens_expiry_revocation.sql`:

```sql
ALTER TABLE "particular_tokens"
  ADD COLUMN IF NOT EXISTS "expires_at" timestamp,
  ADD COLUMN IF NOT EXISTS "revoked_at" timestamp;
```

Columnas nullable sin default: no reescribe la tabla ni toca filas existentes. Toma `ACCESS EXCLUSIVE` un instante.

## 4. Precondiciones de la delegación R3

1. Nico nombra por escrito: entorno (proyecto Supabase de producción), tabla `public.particular_tokens`, el archivo SQL y su SHA-256.
2. Credenciales del runner ingresadas por Nico en su terminal; nada de secretos en el repositorio ni en el chat.
3. Respaldo previo fuera del repositorio: `pg_dump` custom de `public` y `drizzle`, verificado con `pg_restore -l` y restauración de prueba en base local descartable, como en 0031.
4. Ensayo previo en PostgreSQL local con réplica del esquema (incluido el event trigger `ensure_rls`), **incluido el ensayo de rollback**:
   aplicar 0032, escribir valores en `expires_at` y `revoked_at` de filas de prueba, ejecutar el rollback de la sección 7 y verificar que
   las columnas desaparecen, que el conteo de filas y el resto de las columnas no cambian y que la exportación previa de valores (punto 1 de esa sección) se generó con la cantidad esperada de filas.
   Es una compuerta: sin ensayo de rollback en PASSED no se aplica 0032 en producción (AGENTS.md §14).

## 5. Ejecución (una sola vez, una transacción)

1. Prechequeo de sólo lectura: `information_schema.columns` de `particular_tokens` sin `expires_at` ni `revoked_at` (o con ambas: entonces no hay nada que aplicar); sin transacciones largas ni bloqueos sobre la tabla; `ensure_rls` activo; conteo de filas anotado.
2. `SET LOCAL lock_timeout` corto (por ejemplo 5 s) y `statement_timeout`; precondiciones; el SQL de la sección 3 literal; postcondiciones: las dos columnas existen, tipo `timestamp without time zone`, nullable, sin default; conteo de filas igual; ACL de la tabla sin cambios; `COMMIT`.
3. Si `lock_timeout` vence: abortar, no reintentar en bucle, reportar.
4. No tocar `drizzle.__drizzle_migrations`: la reconciliación del historial es una tarea propia (ver acta de 0031, "Riesgos excluidos").

## 6. Postchequeo

- Readback independiente de sólo lectura (conector Supabase o consulta separada) de columnas y ACL.
- Logs de PostgreSQL y de los dos backends posteriores sin nuevos `42703`.
- `/health` de ambos servicios.
- Superficie privada de particular sin cookie válida: 401 (sin datos reales ni credenciales en la evidencia).
- Smoke de login de particular con un token de prueba sintético, sólo si Nico lo autoriza y existe tenant de prueba.

## 7. Rollback

Las columnas están en `schema.ts`: borrarlas con el código actual desplegado rompe la aplicación. El rollback correcto es en orden:

1. Revertir el backend a un commit anterior a 11a (`a7ecbc3e`) desde Render, con autorización de Nico.
2. Recién entonces, y sólo si hace falta:

```sql
ALTER TABLE "particular_tokens"
  DROP COLUMN IF EXISTS "expires_at",
  DROP COLUMN IF EXISTS "revoked_at";
```

Borrar las columnas descarta los valores escritos por 11b (`expires_at` de los tokens nuevos y `revoked_at` de las revocaciones). El respaldo del punto 4.3 se toma antes de aplicar 0032 y **no contiene esos valores**; restaurarlo tampoco es una opción, porque revertiría cambios no relacionados hechos en `public` desde el snapshot. Antes de borrar:

1. Exportar `id`, `expires_at` y `revoked_at` de las filas con algún valor a un archivo fuera del repositorio (sólo ids y fechas, sin hashes ni datos del paciente).
2. Registrar en el acta la cantidad de filas exportadas, o la decisión explícita de Nico de aceptar la pérdida.
3. Ensayar este paso en el ensayo local del punto 4.4.

## 8. Acta

Al ejecutar, registrar: entorno, commit y deploys en ejecución, timestamp UTC, operador, alcance, SHA-256 del SQL, pasos, duración medida, resultados de pre y postchequeo, y riesgos residuales, con evidencia sanitizada (AGENTS.md §9 y §17). Sin connection strings, sin datos clínicos ni de tokens.

## 9. Estado

| Ítem | Estado |
|---|---|
| Plan documentado | hecho |
| Verificación de columnas en producción | NOT_RUN (sin delegación de lectura sobre producción) |
| Respaldo y restauración de prueba | NOT_RUN |
| Ensayo local, con rollback | NOT_RUN |
| Aplicación en producción | PENDING: requiere delegación R3 de Nico |
