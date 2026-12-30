# Dependencias — minimatch GHSA-p9q2-3w37-w9wr (diciembre 2026)

## Estado base

`main` en `25c0b32`. `pnpm audit` y el gate `scripts/supply-chain/dependency-audit-gate.mjs` fallan con el advisory
`GHSA-p9q2-3w37-w9wr` (severidad moderada, DoS por CPU): minimatch `>=11.0.0 <11.0.25`, corregido en `>=11.0.25`. El
lockfile resolvía `11.0.10` por la cadena de eslint (dependencias de desarrollo). `pnpm audit --prod` no lo reporta.

## Scope

Incluido (dependencies-only, R2): el override de `pnpm-workspace.yaml` pasa de `"minimatch@<11.0.10": "11.0.10"` a
`"minimatch@<11.0.25": "11.0.25"`, el lockfile regenerado con `pnpm install --lockfile-only` y el pin del contrato de
toolchain. Arrastra dos dependencias propias de minimatch: `@isaacs/nonrecursive-glob-match` 1.1.0 → 1.1.14 y
`brace-expansion` 5.1.4 → 5.1.6.

Excluido: cambios en `package.json`, otras dependencias y código de aplicación.

## Validaciones

Resultados en el PR.

## Rollback

Revertir el commit. El advisory volvería a fallar el gate de auditoría.

## Riesgo residual

El override fuerza `11.0.25` para toda resolución anterior de minimatch; versiones futuras con otro advisory requerirán un
nuevo ajuste.
