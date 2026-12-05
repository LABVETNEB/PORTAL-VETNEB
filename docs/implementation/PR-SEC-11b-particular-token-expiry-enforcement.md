# PR-SEC-11b — vencimiento y revocación explícitos del token de particular

## Estado base

`main` en `57d2c428`. PR-SEC-11a (#2047) agregó `expires_at` y `revoked_at` nullable a `particular_tokens`.
Los cinco puntos de uso del token ya rechazaban `isActive=false` y `createdAt + PARTICULAR_TOKEN_TTL_DAYS`.

## Scope

Incluido (backend-only, R2): `isParticularTokenExpired` acepta `{ expiresAt, revokedAt }`; los cinco puntos
de login y sesión viva lo pasan (`particular-auth` login y sesión, `auth` login unificado, `particular-audit`,
`particular-study-tracking`); `createParticularToken` fija `expiresAt = createdAt + TTL`;
`revokeParticularToken` fija `revokedAt`.

Excluido: schema (hecho en 11a), backfill, cambio del TTL, ejecución contra DB real.

## Política

- `expiresAt` no nulo y vencido (`now >= expiresAt`, o fecha inválida) → 401, igual que el TTL por `createdAt`.
- `revokedAt` no nulo → 401, sin importar su valor (fail-closed).
- Tokens existentes con ambas columnas `NULL`: comportamiento sin cambios (siguen sujetos a `createdAt + TTL`).
- Efecto combinado: vence lo primero entre `createdAt + TTL` y `expiresAt`.
- Los 401 conservan el cuerpo indistinguible ya existente.

## Rollback

Revertir el commit. No hay cambio de schema ni de datos; las columnas quedan sin uso. Los valores ya
escritos en `expires_at` y `revoked_at` no se pierden.

## Guards realineados (no debilitados)

M48 (LOC y doc), digest del repositorio M33 (normaliza también el path de `env.ts`), digest de `particular-auth`
M41 y digest de la ruta particular en tres guards de study-tracking.

## Riesgo residual

- Tokens legacy con `expires_at` nulo siguen válidos hasta `createdAt + TTL`.
- Producción: aplicar 0032 (R3) antes de desplegar 11b; sin las columnas, las consultas fallan.
- Pruebas contra DB real: BLOCKED (sin delegación de ejecución).
