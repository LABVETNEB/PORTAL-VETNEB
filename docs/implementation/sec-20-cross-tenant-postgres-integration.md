# PR-SEC-20 — Integración cross-tenant A/B sobre PostgreSQL local

Fecha: 2026-12-10 · Scope: pruebas (R1) y corrección de backend SEC-20-F1 (R2, autorizada por
Nico) · Staging (R3) fuera de este PR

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
- `server/db-audit.ts` y `server/routes/particular-audit.fastify.ts`: corrección de SEC-20-F1.
- `test/integration/adapters/controllers/particular-audit.fastify.test.ts`: la clínica de la
  sesión llega a la consulta.
- `security-write-attribution-boundaries`: exige también `particular.clinicId` y suma la mutación
  que lo sustituye.
- Censo M48 (guard y documento): `server/routes` 22.384 → 22.387.
- Este documento.

La prueba de integración usa reales la aplicación Fastify, autenticación, autorización,
repositorios y PostgreSQL. Reemplaza la firma de Storage (registra qué path se pidió firmar) y el
envío de email. Los datos son sintéticos, creados y borrados por la propia prueba. Sólo arranca
contra `localhost`/`127.0.0.1` y la base `portal_vetneb_ci`. Sin cambios en `drizzle/`, frontend
ni CI.

## Matriz CT (parte local)

| Check | Cubierto localmente |
|---|---|
| CT-01, CT-02 | Login y `/api/auth/me` de A y B |
| CT-03, CT-04 | Lista, búsqueda, detalle, historial; `?clinicId=` ajeno ⇒ 403; id ajeno ⇒ 404 igual al inexistente |
| CT-05, CT-06 | `preview-url`/`download-url` propios ⇒ 200; ajenos ⇒ 404 sin firmar nada |
| CT-07, CT-08 | Particular: sólo su informe; selectores ignorados; vínculo inconsistente ⇒ 404 |
| CT-09, CT-10 | Token público válido ⇒ 200; inválido, revocado o cruzado ⇒ 404 idéntico |
| CT-11 | Clínica (lista y CSV) y particular (lista y CSV, con colisión de ids) acotadas |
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
| Test dirigido (integración y controlador de auditoría particular, DB local) | PASSED (22) |
| Caso de colisión antes de la corrección | FAILED: devolvía el evento de la clínica B |
| Mutante: quitar `clinicId` de `findClinicScopedReportById` | Detectado; archivo restaurado |
| `pnpm test` con firma de commits desactivada sólo en el proceso de test | PASSED (6193 pass, 0 fail, 1 skip por symlinks en Windows) |
| `pnpm typecheck`, `pnpm typecheck:test`, `pnpm build` | PASSED |
| `git diff --check` | PASSED |
| `pnpm validate:local` literal sobre la corrección | NOT_RUN: en esta máquina 8 tests de PR governance fallan porque la firma SSH pide passphrase |
| Backend CI | NOT_RUN (sin push) |

Censo 01B de `.length, n`: está en su techo (623); la prueba compara ids exactos en lugar de
contar.

### Preparación de la DB local

`portal_vetneb_ci` estaba en la migración 0030; se aplicaron 0031 y 0032 con `pnpm db:migrate` y
URL explícita (el worktree no tiene `.env`). Tras la corrida no quedan clínicas ni admins
sintéticos; pueden quedar filas de rate limit y auditoría sin clínica en esa base descartable.

## Hallazgos

### SEC-20-F1 — la auditoría de particular cruzaba clínicas (corregido, P0 según el runbook §12)

`listParticularAuditLog` filtraba `actor_report_access_token_id` o
`target_report_access_token_id` por el id del token particular. Esas columnas guardan ids de
`report_access_tokens`, que tiene su propia secuencia.

- Exposición: un particular autenticado con id N leía los eventos del report access token N, de
  cualquier clínica (informe, IP, user agent, `tokenLast4`), por
  `GET /api/particular/audit-log` y `export.csv`. Además no veía sus propios eventos.
- Corrección: se filtra por `actor_type = 'particular_token'`, la clínica de la sesión y
  `metadata.particularTokenId`, que es donde escriben todos los eventos de particular. Sin
  migración ni cambios en la escritura. Los eventos históricos con esa metadata quedan visibles.
- Sin consumidores de esta ruta en `frontend/src`.
- Producción: no verificado si hubo acceso. La corrección rige desde su despliegue.

No apareció otro defecto de aislamiento en las superficies cubiertas.

## Exclusiones y riesgo residual

- Staging y producción (R3): BLOCKED sin delegación. Esto no es evidencia de staging
  (AGENTS.md §17); los `productionReadinessStatus` del ledger no cambian.
- Logística, búsqueda global (ya tiene prueba PG), subida de informes (ídem), avatar
  (carga/borrado) y superficies de escritura admin no se ejercitan aquí.
- El filtro por `metadata->>'particularTokenId'` no tiene índice propio; se apoya en los de
  clínica y tipo de actor.
- La base local tiene historia previa (no está migrada desde cero); CI migra desde cero.
- No hay RLS: el aislamiento probado es el aplicativo.

## Ampliación 2026-12-12 — logística, avatar y escrituras admin

Scope: test-only. Base `8f52eddf`. Archivo nuevo:
`test/integration/app/cross-tenant-logistics-postgres-isolation.fastify.test.ts`, con las mismas
condiciones de la prueba original (app y PostgreSQL reales, sólo Storage y email reemplazados, DB
local `portal_vetneb_ci`, datos sintéticos).

| Superficie | Cubierto localmente |
|---|---|
| Logística | Visitas, ubicación, ventanas, planes, métricas, paradas, ciclo de vida, plan heurístico, eventos y SLA: lecturas acotadas y mutaciones ajenas sin efecto |
| Avatar | Subida y borrado con selectores ajenos afectan sólo al perfil de la sesión |
| Admin | Informe o token de otra clínica rechazado en particular tokens, report access tokens y seguimientos |

| Gate | Estado |
|---|---|
| Test dirigido (DB local) | PASSED (6) |
| Mutante: quitar `clinicId` de `getClinicScopedRoutePlan` | Detectado; archivo restaurado |

No apareció ningún cruce entre clínicas. Observaciones leídas en código, internas a una clínica y
no corregidas aquí:

- `PATCH /api/logistics/route-plans/:routePlanId/stops/:routeStopId` actualiza la parada antes de
  comprobar que pertenezca al plan de la URL: con otro plan propio responde 404 pero ya escribió.
- `POST /api/logistics/route-plans` toma `createdById` del body; la autoría declarada no se valida
  contra la sesión.

Sigue sin cambios: staging y producción (R3) BLOCKED; no hay RLS.

Validaciones de la ampliación (la suite completa se corrió con el archivo nuevo simulado como
trackeado, sin `git add`, y con la firma de commits desactivada sólo en el proceso de test):

| Gate | Estado |
|---|---|
| `pnpm typecheck`, `pnpm typecheck:test`, `pnpm build` | PASSED |
| Suite completa (`test/**/*.test.ts`) | PASSED (6241 pass, 0 fail, 1 skip) |
| Backend CI | NOT_RUN (sin push) |

Una corrida anterior de la suite falló en `global-search-states-postgres` C10 por un deadlock de
PostgreSQL entre archivos que comparten la base; esa prueba pasa sola (9/9) y la corrida siguiente
pasó completa. Queda como posible intermitencia.
