# Checklist de despliegue — SEC-13 (MFA administrativo y deshabilitación de cuentas)

Cubre PR-SEC-19b a 19m. Cada paso es una decisión explícita; ninguno se hace por inercia.

## Estado de la evidencia al escribir este documento

| Control | Estado |
|---|---|
| Tests de lógica, de forma de SQL y de arquitectura | PASSED por PR |
| SQL real de 0033 y 0034 y de las rutas | Primera ejecución: spec `account-disable-postgres.test.ts` en CI (19m). Migración 0033/0034 en un entorno remoto: **NOT_RUN** |
| Ceremonia WebAuthn con un autenticador real | **NOT_RUN** |
| E2E de la UI (cohortes visuales) | **NOT_RUN** (sin Chromium) |
| Ensayo de break-glass y de recuperación en un entorno no productivo | **NOT_RUN** |

## Orden obligatorio

Los pasos 3, 5, 6 y 8 son R3: requieren delegación específica de Nico con el entorno nombrado.

1. **Fusionar la pila en orden** (una por una; cada PR vuelve a validar sus checks sobre su head) y comprobar que `main`
   contiene 19b–19m.
2. **Revisar el verde de CI de 19m**: si el spec PostgreSQL falla, es un hallazgo sobre el SQL; corregir antes de seguir.
3. **Aplicar las migraciones 0033 y 0034 en un entorno no productivo** y verificar con
   `pnpm exec tsx scripts/db/verify-deployed-schema.ts` (`docs/ops/SCHEMA_DEPLOY_GATE.md`). Probar los SQL de rollback
   documentados en 19b y 19h.
4. **Activar el gate de schema** del build (primero `report`, después `enforce`), para que un deploy no llegue antes que
   su migración.
5. **Producción: aplicar 0033 y 0034 ANTES de desplegar el código.** Con el código primero, el login admin falla con
   `42703` (ya ocurrió con 0033).
6. **Desplegar con MFA opcional** (`ADMIN_MFA_REQUIRED` sin definir). Sin cambios para cuentas sin credencial.
7. **Configurar `WEBAUTHN_RP_ID` y `WEBAUTHN_ORIGINS`** (el proceso no arranca con `ADMIN_MFA_REQUIRED=true` sin ellas).
8. **Enrolar dos autenticadores por admin y verificar un login con cada uno**; ensayar recuperación y break-glass
   (`docs/ops/ADMIN_MFA_BREAK_GLASS_RUNBOOK.md`) en un entorno no productivo.
9. **Verificar la UI en navegador** (login con segundo factor, step-up, deshabilitar y reactivar) y correr las cohortes
   `visual-contract`, `admin-mobile` y `extended`.
10. **Activar `ADMIN_MFA_REQUIRED=true`** sólo después del paso 8, con dos autenticadores por admin y break-glass ensayado.
    Un admin sin autenticador quedaría fuera.
11. **Acta de evidencia sanitizada** (AGENTS §17): entorno, commit/deploy, hora UTC, operador, resultado.

## Rollback

| Qué | Cómo | Cuidado |
|---|---|---|
| MFA obligatorio | Vaciar `ADMIN_MFA_REQUIRED` y redesplegar | Devuelve el sistema a un solo factor: decisión explícita y rotar contraseñas admin |
| Enforcement de deshabilitación | No revertir sin listar cuentas deshabilitadas | Revertir las reactiva de hecho (ver runbook de deshabilitación) |
| Schema | Las columnas y tablas no se eliminan durante un incidente | Conservar para evidencia |

## No hacer

- No activar `ADMIN_MFA_REQUIRED` ni `WEBAUTHN_*` en producción antes de los pasos 3 a 9.
- No desplegar el código antes de aplicar 0033 y 0034.
- No tratar el verde de CI como evidencia de producción: CI usa una base aislada.
