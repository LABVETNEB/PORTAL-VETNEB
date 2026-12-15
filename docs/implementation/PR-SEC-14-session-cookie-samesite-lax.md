# PR-SEC-14 — `SameSite=Lax` en las tres cookies de sesión (SEC-12)

## Estado base

`main` en `89cec74a`. `ENV.cookieSameSite` valía `none` en producción y `lax` fuera de ella.

## Scope

Incluido: `server/lib/env.ts`, contratos que fijaban `none`, los scripts `smoke-staging.ps1` y `smoke-upload.mjs`
(autorizados por Nico, fuera del "backend-only" del roadmap), runbook de staging y checklist de release.

Excluido: `Secure`, `HttpOnly`, `Path`, duración, nombres, CORS, filtro de origen, frontend, schema, CI y
configuración remota. `scripts/dev/open-admin-dashboard.ps1` no cambia: inyecta su propia cookie por CDP.

## Acta EV-01

| Campo | Valor |
| --- | --- |
| Entorno | Producción, panel de Render, solo lectura |
| Timestamp | 2026-12-09, ≈23:43 UTC |
| Actor | Agente (Claude Code) en el Chrome de Nico, con autorización en el chat |
| Commit vivo | `11c69fc8` (`PORTAL-VETNEB` desplegaba `89cec74a`, solo `frontend/next.config.ts`) |
| `portal-vetneb-backend-staging` (`api.vetneb.com.ar`) `CORS_ORIGIN` | `https://vetneb.com.ar`, `https://www.vetneb.com.ar`, `https://portal-vetneb-frontend-staging.onrender.com` |
| `PORTAL-VETNEB` `CORS_ORIGIN` | `https://portal-vetneb-frontend-staging.onrender.com` |
| Resultado | **PASSED** |

Fundamento: `vetneb.com.ar` y `www` son same-site con `api.vetneb.com.ar`; el origen `onrender.com` es cross-site,
pero el navegador llama same-origin por el rewrite `/api/*` (`frontend/src/lib/api.ts`); en producción no se agregan
orígenes locales y no hay orígenes de terceros en las listas. No se editó ninguna variable.

## Cambio

`cookieSameSite: "lax"` para todos los entornos. El header emite `SameSite=lax`; el valor no distingue mayúsculas.
Censo M48: `server/lib` 6.128 → 6.126.

## Rollback

Revertir el commit. No hay cambio de datos ni de schema; las cookies vigentes siguen siendo válidas.

## Riesgo residual

- No se verificó qué servicio sirve `vetneb.com.ar` ni su `NEXT_PUBLIC_API_URL`.
- Las cookies ya emitidas conservan `SameSite=None` hasta su próxima emisión o vencimiento.
- Sin verificación runtime posterior al despliegue: `smoke:staging` y revisión de `Set-Cookie` quedan NOT_RUN.
