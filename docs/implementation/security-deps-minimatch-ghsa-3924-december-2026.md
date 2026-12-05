# Dependencias — minimatch GHSA-3924-r96c-gp9w (diciembre 2026)

## Estado base

`main` en `57d2c428`. `pnpm audit` y el gate `scripts/supply-chain/dependency-audit-gate.mjs` fallaban con el advisory
`GHSA-3924-r96c-gp9w` (severidad baja): minimatch `>=11.0.6 <=11.0.9`, corregido en `>=11.0.10`. El lockfile resolvía
`11.0.8` y `11.0.9` por la cadena de eslint (dependencias de desarrollo).

## Scope

Incluido (dependencies-only, R2): el override de `pnpm-workspace.yaml` pasa de `"minimatch@<11.0.1": "11.0.9"` a
`"minimatch@<11.0.10": "11.0.10"`, el lockfile regenerado con `pnpm install --lockfile-only` y el pin del contrato de
toolchain.

Excluido: cambios en `package.json`, otras dependencias y código de aplicación.

## Validaciones

| Gate | Estado |
|---|---|
| `pnpm audit --prod` | PASSED |
| `pnpm audit` | PASSED |
| `dependency-audit-gate.mjs` | PASSED |
| Gates funcionales | ver PR |

## Rollback

Revertir el commit. El advisory volvería a fallar el gate de auditoría.

## Riesgo residual

El override fuerza `11.0.10` para toda resolución anterior de minimatch; versiones futuras con otro advisory requerirán un
nuevo ajuste.
