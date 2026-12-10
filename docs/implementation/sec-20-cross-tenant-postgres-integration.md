# PR-SEC-20 — Integración cross-tenant A/B sobre PostgreSQL local

Fecha: 2026-12-10 · Scope: `test-only` · Riesgo: R1 local (staging R3, fuera de este PR)

## Estado base

`origin/main` en `2fe6100f` (SEC-12, #2054).

## Auditoría previa

| Cobertura existente | Alcance | Límite |
|---|---|---|
| `security-cross-tenant-idor-contract.test.ts` | Ledger CTIDOR-001..018 anclado a tests reales | Estático; sus claims usan repositorios simulados |
| `report-by-id-postgres-isolation` | Lectura por id e historial en PostgreSQL | Sesiones simuladas, sin mutaciones |
| `global-search-*-postgres` | Búsqueda global y estados | Sólo búsqueda |
| `password-change-session-revocation-postgres` | Revocación acotada a la identidad | Sólo contraseñas |
| `report-upload-persistence-postgres` | Token ajeno en subida | Sólo subida |

No existía una prueba que recorriera Clinic A / Clinic B con login real y consultas reales para
listados, URLs firmadas, tokens, particular, seguimientos, auditoría, perfil y mutaciones.

## Cambios

- `test/integration/app/cross-tenant-postgres-isolation.fastify.test.ts` (nuevo).
- Este documento.

Reales: aplicación Fastify, autenticación, autorización, repositorios y PostgreSQL. Reemplazados:
firma de Storage (registra qué path se pidió firmar) y envío de email. Datos sintéticos creados y
borrados por la propia prueba. Sin cambios en `server/`, `drizzle/`, frontend ni CI. La prueba
sólo arranca contra `localhost`/`127.0.0.1` y la base `portal_vetneb_ci`.

## Matriz CT (parte local)

| Check | Cubierto localmente |
|---|---|
| CT-01, CT-02 | Login y `/api/auth/me` de A y B |
| CT-03, CT-04 | Lista, búsqueda, detalle, historial; `?clinicId=` ajeno ⇒ 403; id ajeno ⇒ 404 igual al inexistente |
| CT-05, CT-06 | `preview-url`/`download-url` propios ⇒ 200; ajenos ⇒ 404 sin firmar nada |
| CT-07, CT-08 | Particular: sólo su informe; selectores ignorados; vínculo inconsistente ⇒ 404 |
| CT-09, CT-10 | Token público válido ⇒ 200; inválido, revocado o cruzado ⇒ 404 idéntico |
| CT-11 | Clínica (lista y CSV) acotada. **Particular: defecto abierto SEC-20-F1** |
| CT-12 | Auditoría admin (lista y CSV) sin secretos; 401 para clínica y particular |
| CT-13, CT-14 | Estado propio ⇒ 200 y auditado; ajeno ⇒ 404 sin mutación; origen no confiable ⇒ 403 |
| CT-15 | Parcial: `HttpOnly` y `SameSite=Lax`. `Secure` y navegador real quedan para staging |
| CT-16 | Parcial: salida `console.*` del proceso sin secretos. Logs del proveedor quedan para staging |

Además: report access tokens y particular tokens (listar, leer, revocar, vincular, crear sobre
informe ajeno), seguimientos y notificaciones (clínica y particular, `read-all`), perfil de
clínica y logout.

## Validaciones

| Gate | Estado |
|---|---|
| Test dirigido (DB local) | PASSED: 15 pass, 1 `todo` que reproduce SEC-20-F1 |
| Mutante: quitar `clinicId` de `findClinicScopedReportById` | Detectado (CT-03/04, 05/06, 11, 12, 13/14); archivo restaurado |
| `pnpm validate:local` literal, árbol sin commit | FAILED (27 de 6193): 19 guards no leen archivos sin trackear y 8 tests de PR governance no pueden firmar commits temporales |
| `pnpm test` con los dos archivos simulados como trackeados y firma desactivada sólo en el proceso de test | PASSED (6192 pass, 0 fail, 1 skip por symlinks en Windows) |
| `pnpm typecheck`, `pnpm typecheck:test`, `pnpm build` | PASSED |
| `git diff --check` | PASSED |
| Backend CI | NOT_RUN (sin push) |

El simulado usa un hook de loader fuera del repositorio sobre `tracked-source-files.ts`; no toca
git ni el repo. Falta repetir `pnpm validate:local` literal con los archivos ya trackeados.

Censos de `test/architecture/`: no se modificó ninguno. El censo 01B de `.length, n` está en su
techo (623); la prueba compara ids exactos en lugar de contar.

### Preparación de la DB local

`portal_vetneb_ci` estaba en la migración 0030; se aplicaron 0031 y 0032 con `pnpm db:migrate` y
URL explícita (el worktree no tiene `.env`). Tras la corrida no quedan clínicas ni admins
sintéticos; pueden quedar filas de rate limit y auditoría sin clínica en esa base descartable.

## Hallazgos

### SEC-20-F1 — auditoría de particular cruza clínicas (abierto, P0 según el runbook §12)

`listParticularAuditLog` (`server/db-audit.ts`) filtra `actor_report_access_token_id` o
`target_report_access_token_id` por el **id del token particular**. Esas columnas guardan ids de
`report_access_tokens`, que tiene su propia secuencia.

- Exposición: un particular autenticado con id N lee los eventos del report access token N, sea de
  la clínica que sea (clínica, informe, IP, user agent, `tokenLast4`). Afecta
  `GET /api/particular/audit-log` y, por usar la misma función, `export.csv`.
- Segundo efecto: los eventos propios del particular no aparecen, porque se escriben con el id en
  `metadata.particularTokenId` y esas columnas en null.
- Reproducción: caso `todo` de la prueba (ids negativos compartidos, acceso público real de B,
  login real de A). El export CSV no se ejercitó con la colisión.
- No corregido: este PR es test-only. El fix va en un PR de backend propio, que además debe quitar
  el `todo` y la nota «vacuous» de CT-11.
- Producción: no verificado. Las dos secuencias empiezan en 1, así que la coincidencia de ids es
  esperable.

No apareció otro defecto de aislamiento en las superficies cubiertas.

## Exclusiones y riesgo residual

- Staging y producción (R3): BLOCKED sin delegación. Esto no es evidencia de staging
  (AGENTS.md §17); los `productionReadinessStatus` del ledger no cambian.
- Logística, búsqueda global (ya tiene prueba PG), subida de informes (ídem), avatar
  (carga/borrado) y superficies de escritura admin no se ejercitan aquí.
- La base local tiene historia previa (no está migrada desde cero); CI migra desde cero.
- No hay RLS: el aislamiento probado es el aplicativo.
