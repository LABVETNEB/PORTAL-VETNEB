# PR-SEC-19f-2 — reconfirmación con el autenticador en el dashboard admin (SEC-13)

## Estado base

Apilado sobre PR-SEC-19f-1 (#2089) y los anteriores, todos abiertos. ADR PR-SEC-19 §4.8 y §4.11.

## Scope

Incluido: interceptor en el cliente HTTP, diálogo superpuesto de reconfirmación montado en la página admin,
cliente de `/step-up/*`, y un ajuste mínimo de backend para que los rechazos de `credentials/*`,
`credentials/:id/revoke` y `recovery-codes` por falta de autenticador reciente usen el mismo código
`mfa_step_up_required` que el gate. Tests y realineación del censo M48 (`server/routes` +10 líneas).

Excluido: gate y endpoints (19f-1), obligatoriedad (19g), rutas inexistentes (revocar todas, deshabilitar
cuentas), dependencias, schema.

## Comportamiento

- Una respuesta 403 `mfa_step_up_required` de una ruta `/api/admin/*` se atiende **antes** de publicar el
  estado de acceso denegado (que vaciaría el módulo). `apiFetch` pide reconfirmar al diálogo; si se confirma,
  repite la petición una sola vez; si se cancela o vuelve a fallar, lanza un error legible sin acceso denegado.
- `AdminStepUpPrompt` es un `ModuleDialog` sin lugar en el layout: «Confirmar con mi autenticador» ejecuta
  `step-up/options` → ceremonia WebAuthn → `step-up/verify`. Los pedidos simultáneos comparten una sola
  reconfirmación (puente `frontend/src/lib/admin-step-up.ts`).
- Sin diálogo montado (p. ej. en el login) no hay reconfirmación y el error se propaga como antes.
- El diálogo «Seguridad de mi cuenta» (19e-2) ahora también se beneficia: revocar o regenerar con una
  verificación vieja dispara la reconfirmación y reintenta.

## Límites

- Probado por unidad y por contrato de fuente; no hay E2E ni prueba con autenticador real.
- Un PATCH/DELETE con cuerpo `FormData` o stream se reenvía igual; hoy ninguna ruta protegida los usa.
- Los tests de alcance heredados (`PR-1`…`PR-9` de dashboard) comparan el diff de trabajo y fallan mientras
  haya cambios sin commit que toquen `server/`; pasan al commitear. Por eso el PR declara mixed-scope.

## Validaciones

| Gate | Estado |
|---|---|
| `frontend-admin-step-up-bridge.test.ts` (4), contrato del cliente (2 nuevos), test HTTP de rutas (1 nuevo) | PASSED |
| Frontend `lint`, `typecheck`, `build`; backend `typecheck`, `typecheck:test`, `build`; `security:public-surface` | PASSED |
| Guards de arquitectura y censo (M48 257/54.762) | PASSED con los archivos nuevos visibles; 8 guards de alcance fallan sólo por el diff sin commitear |
| `pnpm test` | FAILED por entorno (PostgreSQL y un test de integración) |
| E2E de dashboard admin (zero-scroll) y prueba con autenticador real | BLOCKED / NOT_RUN: Chromium de Playwright no está instalado |

## Rollback

Revertir el commit; el gate de 19f-1 seguiría activo, por lo que conviene revertir también 19f-1 o no
configurar `WEBAUTHN_*`.
