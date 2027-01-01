# PR-SEC-18 — aviso de arranque si el bucket de Storage no es privado

## Estado base

`main` en `3a75aaff`. Cambio backend (R2) autorizado por Nico el 2026-12-14 con la opción
«solo aviso».

## Auditoría previa

`ensureStorageBucketExists` (`server/lib/supabase.ts`) creaba el bucket como privado si no
existía, pero aceptaba uno existente sin mirar su indicador `public`. Origen: hallazgos V-15/V-16
de la auditoría de Drive y SEC-18 de la hoja de ruta de caja blanca. El
[acta EV-02](ACTA-EV-02-storage-bucket-privacy-2026-12-14.md) observó el bucket privado en esa
fecha.

## Scope

Incluido: advertencia estructurada en el arranque y su test.

Excluido: abortar el arranque, cambiar la configuración del bucket, alertas, RLS, deploy y
cualquier acceso a staging o producción.

## Cambios

- Si el bucket existente no tiene `public: false`, se registra `STORAGE_BUCKET_NOT_PRIVATE` con
  nivel `warn`, sin nombre de bucket, claves ni URLs. El arranque continúa.
- Test del caso público (un aviso, sin abortar) y aserción de cero avisos en el caso privado.

## Archivos

- `server/lib/supabase.ts`
- `test/unit/infrastructure/supabase-bucket-health.test.ts`
- `docs/implementation/security-open-items-status-2026-12-14.md`
- `test/architecture/backend-modularization-m48-final-certification.test.ts` y
  `docs/implementation/m48-backend-modularization-final-certification.md`: censo de LOC realineado
  (`server/lib` 6.351 → 6.357)
- este documento

## Validaciones

| Gate | Estado |
|---|---|
| Tests dirigidos de Storage (21/21) | PASSED |
| `pnpm typecheck` y `pnpm typecheck:test` | PASSED |
| `pnpm build` | PASSED |
| `pnpm test` | FAILED: 6.166 pasan, 1 omitido, 13 specs PostgreSQL no arrancan sin `DATABASE_URL` |
| Specs PostgreSQL (13) | BLOCKED: falta la base aislada `portal_vetneb_ci` |
| `pnpm validate:local` (cadena completa) | FAILED en `pnpm test`; sus otros pasos se corrieron por separado |
| `security:public-surface` | NOT_RUN (no cambia superficie pública) |
| Gates de frontend y E2E | NOT_RUN (sin cambios de frontend) |

## Riesgo residual

- El aviso no bloquea: un bucket público sigue sirviéndose hasta que alguien lea el log y lo
  corrija.
- Solo se comprueba al arrancar; un cambio posterior no se detecta hasta el siguiente arranque.

## Rollback

Revert del cambio. Sin migraciones, datos ni configuración.

## Estado final

Implementado y validado localmente según la tabla; sin push ni deploy.

## Actualización (2026-12-31)

El aviso ya no queda sólo en los registros: en producción también sale un correo a `ALERT_EMAIL_TO`
([detalle](report-seals-push-alerts.md)). Sigue sin abortar el arranque ni modificar el bucket.
