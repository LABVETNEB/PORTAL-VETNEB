# Acta de cierre — migración 0032 (`particular_tokens.expires_at` y `revoked_at`) en producción

| Campo | Valor |
| --- | --- |
| Estado estructural | **CLOSED / PASSED** (columnas aplicadas y leídas en la base) |
| Estado funcional | **NO OBSERVADO**: ninguna consulta real sobre `particular_tokens` se ejecutó después del cambio (ver "Verificación posterior") |
| Fecha de ejecución | 2026-12-07, ≈15:41 UTC (reloj del runner 15:41:36Z; lectura posterior de la base 15:41:24Z: hay ≈12 s de diferencia entre relojes) |
| Entorno | Producción: proyecto Supabase (ref `sbaf…bmr`), base `postgres`, esquema `public`, vía session pooler (puerto 5432). Base compartida por los dos servicios backend de Render |
| Commit en ejecución | `f663f50d2c0d4c90570fd5686846cd96132d2506` (`main`, PR #2050, sólo documentación; el código de aplicación es el de PR-SEC-11b, `2fbfc88e`) |
| Deploys en ejecución | backend producción `PORTAL-VETNEB` `dep-dca47q3tqb8s73flcckg`; backend staging `portal-vetneb-backend-staging` `dep-dca4beks728c738ik5lg`; ambos `live` |
| Operador | Nico: ingresó las credenciales en el runner, escribió la aprobación (`repair.approved.sha256`) y copió el trabajo a la cola. El agente de IA (Claude Code) preparó el script y ejecutó sólo lecturas de solo lectura por la cola del runner |
| Validador | **No designado** |
| Alcance | Agregar `expires_at` y `revoked_at` (`timestamp`, nullable, sin default) a `public.particular_tokens` según `drizzle/migrations/0032_particular_tokens_expiry_revocation.sql`. Sin cambios en otras tablas, roles, RLS, historial Drizzle, código ni despliegues |
| Plan de origen | [`PR-SEC-11a-0032-production-apply-plan.md`](PR-SEC-11a-0032-production-apply-plan.md). PR de origen: #2047 (migración y columnas), #2048 (enforcement), #2050 (plan) |

## Síntoma y causa

El backend desplegado enumera todas las columnas de `particularTokens` (`drizzle/schema.ts`) en cada `select()` sobre esa tabla. Producción no tenía las dos columnas: la lectura de solo lectura previa a esta acta mostró 22 columnas y ninguna de las dos. Desde que corría el código de PR-SEC-11a en producción (2026-12-04 ≈13:32Z, según el plan de 0032) las consultas que enumeran la tabla debían fallar con SQLSTATE `42703`. La reproducción se hizo en el ensayo local (paso C3); **no se observó** el fallo en producción: los logs de Render no permiten confirmarlo ni descartarlo (ver "Verificación posterior").

`db:migrate` no aplica nada en esa base por el historial Drizzle desalineado (ver acta de 0031), por eso la aplicación fue manual y acotada.

## Resolución

| Paso | Resultado |
| --- | --- |
| Primera lectura de metadatos (columnas, bloqueos, `ensure_rls`) | PASSED: columnas ausentes, 22 columnas, 0 bloqueos, 0 transacciones largas, `ensure_rls` activo |
| Ensayo local con rollback, servidor PostgreSQL 17.10 descartable (esquema del respaldo `20261125T052855Z`, sin datos reales, 3 filas sintéticas, réplica de `ensure_rls`, rol propietario sin superusuario) | PASSED en 11/11: SHA-256 del SQL, columnas ausentes, reproducción de `42703`, aplicación con `lock_timeout`, conteo/datos/ACL sin cambios, reaplicación sin efecto, `SELECT` con ambas columnas, exportación previa (2 filas esperadas, 2 exportadas), rollback, estado idéntico tras rollback. Cuatro errores ignorados al restaurar el esquema por la extensión `unaccent`, ajenos a esta tabla |
| Respaldo `20261207T151301Z` (fuera del repositorio; `pg_dump` custom de `public` y `drizzle`, 275 548 bytes) | `exit=0`; `pg_restore -l`: 605 entradas |
| Restauración de prueba del respaldo en base local descartable | PASSED: 36 tablas en `public`, `particular_tokens` con 11 filas y 22 columnas, iguales a producción; base y servidor temporales eliminados. Errores ignorados: `unaccent` y esquema `public` preexistente |
| Prechequeo productivo de solo lectura (por el runner, ≈15:18Z) | PASSED: `cols_present=0`, `cols_total=22`, 11 filas, RLS habilitado sin `FORCE`, `ensure_rls` activo, 0 bloqueos, 0 transacciones de más de 1 min, 36 tablas |
| Primer intento de aplicación | **No ejecutó nada**: el trabajo se copió a la cola antes de existir `repair.approved.sha256`; el runner lo rechazó (`exit=-1`, sin conexión de escritura) y verificó con una lectura que la base no cambió |
| Ejecución por el runner R3, única vez | `exit=0`; salida `BEGIN`, `SET` ×2, `DO`, `ALTER TABLE`, `DO`, `applied\|2`, `COMMIT` |
| Postchequeo de solo lectura (por el runner) | PASSED (ver tabla siguiente) |
| Cierre del runner (trabajo `stop`) | Recibido; el archivo `stop` fue consumido. El primer intento con nombre `999-stop` no era un tipo de trabajo válido y se descartó. La aprobación `repair.approved.sha256` se eliminó de la cola |

**SQL ejecutado** — SHA-256 `A75BB984A7E1843164D321F4D2E92E2FC68527D54314A724F4B44ADC289BFCEE`: una transacción con `lock_timeout` de 5 s y `statement_timeout` de 60 s, precondiciones (tabla existe y las dos columnas ausentes), el contenido literal de 0032 (SHA-256 del archivo de migración `5172b3199fbd452d62d96158256e3767a02c28ff502607c62e2013051bfc8d34`), y postcondiciones (tipo, nulabilidad y ausencia de default de ambas columnas, mismo conteo de filas y misma ACL). El script se conserva fuera del repositorio; no se ejecutó rollback en producción.

## Postcondiciones observadas

| Control | Resultado |
| --- | --- |
| `expires_at`: `timestamp without time zone`, nullable, sin default | PASSED |
| `revoked_at`: `timestamp without time zone`, nullable, sin default | PASSED |
| Columnas de `particular_tokens`: 22 → 24 | PASSED |
| Filas: 11 → 11; valores escritos en las nuevas columnas: 0 | PASSED |
| RLS habilitado sin `FORCE`; ACL sin cambios (`postgres`, `anon`, `authenticated`, `service_role`) | PASSED |
| `ensure_rls` activo; 0 bloqueos sobre la tabla | PASSED |
| Historial Drizzle sin tocar | PASSED (no se operó sobre `drizzle.__drizzle_migrations`) |

## Verificación posterior

| Control | Resultado |
| --- | --- |
| `/health` y `/api/health` de producción | PASSED (`200`) |
| `/health` de staging | PASSED (`200`) |
| `GET /api/particular/auth/me` sin cookie en producción | PASSED: `401` con `Cache-Control: no-store`; registrado por el backend (`HTTP_REQUEST_COMPLETED`, `statusCode 401`). Esta ruta responde antes de leer `particular_tokens` |
| La misma ruta en staging | NOT_AVAILABLE: respondió `426` (probable *version gate*), no se confirmó el `401` |
| Logs de Render sin `42703` ni `5xx` desde 2026-12-04 | **NOT_AVAILABLE**: las búsquedas dieron vacío, pero el servicio de producción es del plan `free` y estaba dormido (sin logs hasta que una sonda lo despertó a las 15:44Z). Un resultado vacío no prueba ausencia de errores |
| Consulta real de `particular_tokens` (login o listado de particular con un token de prueba sintético) | **NOT_RUN**: requiere autorización y un tenant de prueba |

## Riesgos excluidos de este cierre (siguen abiertos)

- Ventana de exposición: desde que producción corría el código de PR-SEC-11a (≈2026-12-04 13:32Z, según el plan) hasta esta ejecución. El alcance real no se observó.
- Rollback ordenado (primero revertir el backend a `a7ecbc3e`, luego borrar columnas) **no ensayado** en el orden real; sólo se ensayó la parte de base de datos.
- El respaldo `20261207T151301Z` contiene datos reales de producción y **no está cifrado** (ver `docs/ops/BACKUP_ENCRYPTION_RUNBOOK.md`). Cifrarlo o eliminarlo según el criterio de Nico.
- Historial Drizzle desalineado: `db:migrate` sigue sin aplicar nada en esa base. Requiere reconciliación propia.
- Validador no designado y restore drill formal de `BACKUP_RESTORE_ROLLBACK.md` (entorno no productivo, formal) no ejecutado más allá de las restauraciones de prueba descritas.
- Los privilegios amplios de `anon` y `authenticated` sobre la tabla, observados en la lectura, quedan fuera de alcance.

Este cierre no constituye una certificación de seguridad ni de compatibilidad funcional de la plataforma.
