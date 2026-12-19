# PR-SEC-19c-2 — backend de MFA administrativo (SEC-13)

## Estado base

`main` en `657b9f8c` (PR #2083, dependencia WebAuthn). ADR
[PR-SEC-19](../architecture/PR-SEC-19-mfa-account-lifecycle-adr.md) (*Proposed*). Nico autorizó en
conversación implementar 19c (D3: por PR).

## Scope

Incluido (R2, backend): feature `server/features/admin-mfa/`, rutas `/api/admin/auth/mfa/*`, segundo
factor en `/api/admin/auth/login` y `/api/auth/login`, sesión marcada con `mfa_verified_at`, eventos de
auditoría, H-05, variables opcionales `WEBAUTHN_RP_ID` y `WEBAUTHN_ORIGINS`, tests y realineación de censos.

Excluido: recuperación, revocación y break-glass (19d), UI (19e), step-up en acciones sensibles (19f),
obligatoriedad (19g), schema, migraciones y ejecución contra cualquier DB real.

## Comportamiento

| Situación | Resultado del login con contraseña correcta |
|---|---|
| Cuenta sin credencial | Igual que antes |
| Con credencial y WebAuthn configurado | `{ success: true, mfaRequired: true }` y cookie pre-auth; sin sesión |
| Con credencial y sin configuración | 503: nunca cae a un solo factor |
| 10 desafíos en 15 min | 429 |

- Cookie `admin_mfa_challenge`: `HttpOnly`, `SameSite=Strict`, `Path=/api/admin/auth/mfa`, 5 min. En la
  base sólo se guarda su digest.
- Desafío de un solo uso, 5 intentos; además 10 fallos por cuenta cada 15 min en el store persistente,
  independiente de IP y fail-closed.
- Las rutas MFA rechazan métodos mutantes sin `Origin`/`Referer` permitido y responden `no-store`.
- Registrar exige sesión admin y contraseña. Si ya hay credencial, exige además haber pasado el segundo
  factor en los últimos 10 minutos.
- H-05: un fallo contra una cuenta admin por el login unificado se registra con superficie `admin`. Las
  respuestas 429 previas a buscar la cuenta siguen como `clinic`, para no sumar lecturas a un login limitado.

## Activación y riesgos

- **No configurar `WEBAUTHN_*` en producción antes de 19d.** Sin recuperación, perder el autenticador deja
  la cuenta afuera. Sin esas variables no se puede registrar ninguna credencial.
- Todo login admin consulta ahora `admin_mfa_credentials`: la migración 0033 tiene que existir en cada DB
  antes de desplegar. Producción figura aplicada; **la DB de staging no está verificada**.
- Sin UI: una cuenta con credencial no puede entrar desde el frontend actual hasta 19e.
- Al registrar la primera credencial, las sesiones ya abiertas sin segundo factor siguen vigentes hasta
  expirar (19g las revoca).
- Cada verificación MFA crea un desafío persistido; no hay limpieza de filas vencidas.

## Realineaciones

Censos M45, M46 y M48 (feature y ruta nuevas), tabla de censo de la certificación M48, lista de
`AUDIT_EVENTS`, y la prueba de 0033 que exigía que el backend no usara todavía el schema (ahora exige que las
tablas MFA sólo se accedan desde el repositorio de la feature).

## Validaciones

| Gate | Estado |
|---|---|
| `admin-mfa-webauthn.test.ts` (autenticador por software, verificación real) | PASSED (5/5) |
| `pnpm typecheck`, `typecheck:test`, `build` | PASSED |
| ESLint sobre los archivos de backend tocados | PASSED |
| `pnpm security:public-surface` | PASSED |
| `pnpm test` (6207 pruebas) | FAILED por entorno (6185 pasan, 21 fallan): 13 de PostgreSQL sin `DATABASE_URL` y 8 de `pr-governance` por firma de commits |
| Integración PostgreSQL (incluye el repositorio MFA real) | BLOCKED: sin DB local |
| Navegador o autenticador físico | NOT_RUN: no hay UI |
| `pnpm audit` | NOT_RUN: sin cambios de dependencias |

## Rollback

Revertir el commit. No toca schema. Si ya hay credenciales registradas, revertir devuelve esas cuentas a un
solo factor: hacerlo como decisión explícita y rotar la contraseña admin.
