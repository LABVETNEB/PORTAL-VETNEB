# PR-SEC-19e-1 — segundo factor en el login (SEC-13)

## Estado base

Apilado sobre PR-SEC-19d-2 (#2086) y 19d-1 (#2085), ambos abiertos. ADR PR-SEC-19 fase 19e, primera parte.

## Scope

Incluido (frontend): paso de segundo factor en el login, recuperación con código y registro de un
autenticador nuevo, cliente de las rutas `/api/admin/auth/mfa`, helper de ceremonias WebAuthn con la API
nativa del navegador (sin dependencias) y tests.

Excluido: enrolamiento y gestión de credenciales desde el dashboard admin, aviso persistente de un solo
autenticador, regeneración de códigos (19e-2); step-up (19f); obligatoriedad (19g); backend; dependencias.

## Comportamiento

- Si `POST /api/auth/login` responde `mfaRequired`, el login descarta la contraseña del estado y muestra
  `AdminMfaChallenge`; no navega ni crea sesión en el cliente.
- «Verificar con mi autenticador»: opciones → `navigator.credentials.get` → verify → redirige al dashboard
  admin (respetando un `next` admin seguro).
- «Perdí mi autenticador»: código → opciones de registro → `navigator.credentials.create` → verify. Se
  muestran los 10 códigos nuevos una sola vez; hay que confirmar que se guardaron y volver a iniciar sesión
  (la recuperación revoca todas las sesiones y no entrega una).
- Los códigos sólo viven en el estado del componente: sin storage, sin logs.
- Sin `PublicKeyCredential.parse*OptionsFromJSON` (navegadores anteriores a 2024-2025) el paso falla
  cerrado con un mensaje; no hay degradación a contraseña sola.

## Decisiones y límites

- API nativa en lugar de `@simplewebauthn/browser`: evita una dependencia (R2) a cambio de exigir un
  navegador reciente. Es reversible si se necesita compatibilidad.
- El login con MFA no se probó en un navegador con un autenticador real; ver validaciones.
- Un 401/403 de las rutas MFA pasa por `apiFetch` y publica el estado de acceso admin; en la página de
  login no hay suscriptores.

## Validaciones

| Gate | Estado |
|---|---|
| `frontend-admin-mfa-login.test.ts` (3) y tests de login existentes (contrato realineado a la unión de respuesta) | PASSED |
| Guards de arquitectura y censo 01B (huella del test ajustada a las bandas) | PASSED con los archivos nuevos visibles |
| `pnpm --dir frontend lint`, `typecheck`, `build`, `pnpm security:public-surface` | PASSED |
| `pnpm test` | FAILED por entorno: 13 de PostgreSQL y un test de integración; los guards que leen sólo archivos rastreados fallan hasta el commit |
| E2E (`public-clinic`) y prueba manual con autenticador físico | NOT_RUN |

## Rollback

Revertir el commit; el backend sigue siendo compatible.
