# PR-SEC-19f-1 — step-up en acciones sensibles del backend (SEC-13)

## Estado base

Apilado sobre PR-SEC-19e-2 (#2088) y los anteriores, todos abiertos. ADR PR-SEC-19 §4.8 y §4.11, hallazgo
H-07. Primera mitad de 19f; el manejo en el frontend queda para 19f-2.

## Scope

Incluido (R2, backend): `POST /api/admin/auth/mfa/step-up/options` y `/step-up/verify`, gate de step-up
sobre acciones destructivas, métodos de servicio, `markAdminSessionMfaVerified` en `server/db.ts`, tests y
realineación del censo M48.

Excluido: interfaz (19f-2), `sessions/revoke-all` y deshabilitar cuentas (no existen todavía; 19h),
obligatoriedad (19g), schema (el propósito `step_up` ya lo permite el CHECK de la migración 0033),
dependencias.

## Comportamiento

- Gate (`onRequest`, sólo en el arranque de producción: `createFastifyApp({ adminStepUpGate: "production" })`)
  sobre: `DELETE /api/admin/clinics/:id`, `PATCH /api/admin/users-roles/clinic/:id/role` y `/credentials`,
  `POST /api/admin/sessions/:tipo/:id/revoke`.
- Con credencial MFA registrada, la acción exige `mfa_verified_at` de la sesión con menos de 10 min; si no,
  responde 403 `{ code: "mfa_step_up_required" }`. Sin credencial no se exige nada (MFA sigue siendo opcional).
  Con credencial y sin RP configurado falla cerrado; si el gate no puede decidir, 503 sin detalle.
- Reconfirmar: `step-up/options` abre un desafío `step_up` atado a la sesión (mismo tope de 10 desafíos por
  15 min) y `step-up/verify` verifica la aserción, marca `mfa_verified_at` de **esa sesión** y audita
  `auth.admin.mfa.verified` con `method: step_up`. Un desafío de otra sesión, de login o ya usado no sirve.
- Sin sesión válida el gate no decide: responde la propia ruta (401).
- Desde el 2026-12-30 (RR-01) el gate compara la plantilla de ruta que resolvió el router
  (`request.routeOptions.url`) y no el texto de la dirección recibida. Una dirección sin ruta no se evalúa:
  termina en el 404. La lista de acciones, los códigos y los mensajes no cambian.

## Decisiones y límites

- Un gate central por método y ruta evita tocar tres rutas con sus pruebas de dependencias inyectadas; la
  contrapartida es que una ruta sensible nueva hay que agregarla a la lista (`PROTECTED`), con su test.
- Hoy no hay ruta de revocar-todas ni de deshabilitar cuentas: el ADR las prevé con step-up y se cubrirán al
  crearlas.
- **Antes de activar WEBAUTHN_* en producción** hay que tener 19f-2: sin él, un admin con credencial recibe
  403 en esas acciones y la interfaz no sabe pedir la reconfirmación.
- Un admin sin credencial que roba/pierde su sesión no tiene step-up (como hoy); el beneficio llega con 19g.

## Corrección incluida de PR-SEC-19e-1

El test `frontend-admin-mfa-login.test.ts` (#2087) no pasaba `pnpm typecheck:test` (tipos del mock de
`PublicKeyCredential`) y rompe `validate-backend` en ese PR. Se corrige con un `as never` en este PR porque
la pila lo arrastra; el mismo cambio hay que llevarlo a la rama de #2087.

## Validaciones

| Gate | Estado |
|---|---|
| `admin-step-up-gate.test.ts` (4) y `admin-mfa-webauthn.test.ts` (12, 2 nuevos) | PASSED |
| `pnpm typecheck`, `typecheck:test`, `build`, ESLint de lo tocado | PASSED |
| Guards de arquitectura y censo M48 (257/54.752) | PASSED con los archivos nuevos visibles |
| `pnpm test` | FAILED por entorno (PostgreSQL y un test de integración); los guards que leen sólo archivos rastreados pasan al ver los archivos nuevos |
| SQL de `markAdminSessionMfaVerified` y flujo contra PostgreSQL real | BLOCKED: sin DB local |
| Prueba con autenticador real y E2E | NOT_RUN |

## Rollback

Revertir el commit y quitar `adminStepUpGate` del arranque; no hay cambios de schema.
