# PR-SEC-19c-1 — dependencia WebAuthn (SEC-13)

## Estado base

`main` en `01bf2a98`. ADR [PR-SEC-19](../architecture/PR-SEC-19-mfa-account-lifecycle-adr.md) (*Proposed*).
Nico autorizó en conversación implementar 19c con la dependencia en un PR propio (D3: autorización por PR).

## Scope

Incluido (R2): `@simplewebauthn/server@^14.2.1` en las dependencias del backend, `pnpm-lock.yaml` y este
documento.

Excluido: todo código que importe la librería, endpoints, login en dos pasos, variables de RP ID y orígenes,
dependencia de frontend (`@simplewebauthn/browser`, 19e) y cualquier ejecución contra una DB. No cambia el
comportamiento del servicio.

## Auditoría previa de la dependencia

- Licencia MIT, sin aviso de deprecación; `engines.node >= 22` (CI usa Node 24).
- La 14.2.1 se publicó el 2026-12-15, cuatro días antes de agregarla.
- Arrastra paquetes `@peculiar/*`, `@levischuck/tiny-cbor`, `@hexagon/base64` y `reflect-metadata`, entre
  otros: 24 paquetes nuevos en la instalación. El lockfile sólo tiene inserciones.
- La instalación no requirió habilitar scripts de build (`allowBuilds` sin cambios).

## Validaciones

| Gate | Estado |
|---|---|
| `pnpm audit --prod` | PASSED (sin vulnerabilidades conocidas) |
| `pnpm audit` | PASSED (sin vulnerabilidades conocidas) |
| Importación ESM de la librería en Node local | PASSED |
| `pnpm typecheck` | PASSED |
| `pnpm typecheck:test` | PASSED |
| `pnpm build` | PASSED |
| `pnpm test` (6202 pruebas) | FAILED por entorno (6180 pasan, 21 fallan): 13 archivos de integración PostgreSQL que requieren `DATABASE_URL`, y 8 de `pr-governance` por `git commit` firmado en repos temporales |
| `pr-governance-quality-impact-integration.test.ts` sin firma de commits | PASSED (8/8) |
| Integración PostgreSQL | BLOCKED: sin DB local configurada |
| Gates de frontend y E2E | NOT_RUN: sin cambios de frontend |

## Riesgo residual

Superficie de cadena de suministro nueva sin uso todavía. Si 19c-2 no se implementa, conviene revertir.

## Rollback

Revertir el commit. No hay schema, datos ni configuración que deshacer.
