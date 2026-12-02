# Seguridad de dependencias: cross-spawn y minimatch (diciembre 2026)

## Estado base

- `main` en `9c25c8e2`. Run `46811426790` (Backend CI): `backend-heavy-validation` fallido en `Dependency security audit` (`pnpm audit --prod`); `validate-backend` fallido solo por agregación (`HEAVY_RESULT=failure`).
- Los pasos posteriores al audit del job pesado no se ejecutaron en ese run.

## Scope

Incluido: `pnpm-lock.yaml`, `pnpm-workspace.yaml`, ancla del override en `test/architecture/toolchain-contract.test.ts` y este documento.
Excluido: `package.json`, `frontend/package.json`, workflows, código de aplicación, `argon2` y cualquier otro trabajo.

## Hallazgos

| Advisory | Paquete | Severidad | Instalada | Corregida | Entorno |
|---|---|---|---|---|---|
| GHSA-ghv9-86vm-4v8m | cross-spawn | Crítica | 7.0.6 | >=7.1.0 | Árbol prod (`argon2>cross-env`) y dev (`eslint`) |
| GHSA-cf2h-pxjq-68xw | minimatch | Alta | 11.0.3 | >=11.0.7 | Solo dev (`eslint-config-next`) |
| GHSA-c859-jr93-m5j4 | minimatch | Moderada | 11.0.3 | >=11.0.8 | Solo dev |
| GHSA-hqmv-qgp3-jx75 | minimatch | Moderada | 11.0.3 | >=11.0.8 | Solo dev |

Explotabilidad: no demostrada. `cross-env` solo lo invoca el script `install` de argon2 con argumentos constantes, y `allowBuilds: argon2: false` impide que corra aquí. `server/` y `scripts/` no usan `cross-spawn` ni `cross-env`. La falla de cross-spawn es específica de Windows.

## Causa raíz

- cross-spawn: lockfile fijado en 7.0.6 antes de publicarse 7.1.0 (2026-11-28).
- minimatch: el override `"minimatch@<11.0.1": "11.0.3"` fijaba una versión que quedó por debajo de la corregida.

## Cambios

- `pnpm-workspace.yaml`: override de minimatch a `11.0.9` (ya presente en el lockfile; misma versión mayor).
- `pnpm-lock.yaml`: `cross-spawn` 7.0.6 → 7.1.2 (solo lockfile; los rangos `^7.0.6` ya lo admiten, sin override nuevo) y `minimatch` 11.0.3 → 11.0.9.
- `test/architecture/toolchain-contract.test.ts`: ancla del override realineada, sin debilitar el guard.

## Validación (local, Windows)

| Gate | Estado |
|---|---|
| `pnpm install --frozen-lockfile` | PASSED |
| `pnpm audit --prod` / `pnpm audit` | PASSED (sin vulnerabilidades) |
| `dependency-audit-gate.mjs` | PASSED |
| `toolchain-contract.test.ts` | PASSED (8/8) |
| `pnpm typecheck` / `typecheck:test` / `--dir frontend typecheck` | PASSED |
| `pnpm --dir frontend lint` | PASSED |
| `pnpm lint:backend` | PASSED (0 errores, 42 warnings preexistentes) |
| `pnpm build` / `pnpm --dir frontend build` | PASSED |
| `pnpm security:public-surface` | PASSED (exit 0) |
| `pnpm test` completo | FAILED ambiental: 6102/6124 pass, ver abajo |
| `pnpm db:migrate`, `e2e:ci` | NOT_RUN |

`pnpm test`: 21 fallos, ninguno relacionado con el cambio. 10 archivos Postgres sin `DATABASE_URL` local; 8 tests de PR governance cuyos repos temporales piden la passphrase de la clave SSH de firma; 3 tests dependientes del build del frontend (ejecutados antes de él) que pasan al repetirlos con el build presente.

## Riesgo residual

- `argon2` seguirá declarando `cross-env` mientras no haya corrección upstream; el audit queda limpio.
- Los plugins que piden minimatch `^3`/`^10` ya corrían forzados a la v11; el lint de frontend pasa con 11.0.9.
- Esto cubre dependencias; no es una auditoría de seguridad de la aplicación.

## Rollback

Revertir el commit del PR (squash único).
