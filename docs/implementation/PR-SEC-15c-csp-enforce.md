# PR-SEC-15c — CSP obligatoria

SEC-11. Autorizada por Nico el 2026-12-26 como PR en borrador. `main@b389f3f7`.

## Cambio

El header pasa de `Content-Security-Policy-Report-Only` a `Content-Security-Policy`, en
`frontend/next.config.ts` (política estática) y en `frontend/src/proxy.ts` (documentos con nonce). Las
directivas no cambian y el envío de reportes se mantiene. El constructor se renombra a `buildCsp`.

`'unsafe-inline'` se retiene: en `style-src` por los atributos de estilo, y en `script-src` para los
documentos que reciben la política estática sin nonce. Con nonce, los navegadores actuales lo ignoran.

Con la política obligatoria, el navegador aplica `upgrade-insecure-requests`.

## Precondiciones antes de fusionar

| Precondición del [runbook](../security/csp-reporting-rollout.md) §9 y del roadmap | Estado |
|---|---|
| Superficie pública de producción sin violaciones | PASSED ([acta](ACTA-SEC-11-csp-production-verification-2026-12-26.md)) |
| EV-03, cabeceras productivas | PASSED (misma acta) |
| Paneles de producción con cuentas de prueba | BLOCKED (no hay cuentas ni tenant de prueba) |
| Panel de particular, Firefox, Safari y móviles | NOT_RUN |
| Observación de la política con nonce durante 2 semanas | NOT_RUN (publicada el 2026-12-24) |

Fusionar publica en producción. Hacerlo con precondiciones abiertas es decisión de Nico.

## Rollback

Revertir el commit y redesplegar. No hay datos que migrar.

## Validación local

Build productivo (`next start`), Chromium 1248, datos fabricados, sobre `b389f3f7` más este cambio.

| Control | Estado |
|---|---|
| Control positivo: script en línea y externo bloqueados, y registrados en el colector | PASSED |
| `e2e:ci` (1829), `e2e:extended` (306) y `e2e:admin-mobile` (166), sin eventos `csp-violation` | PASSED |
| `typecheck:test`, `lint` y `typecheck` de frontend, build, `security:public-surface` | PASSED |
| `pnpm test` | FAILED en local por entorno: sin PostgreSQL, passphrase de firma en repos temporales y un spec E2E sin seguimiento. Ningún fallo de CSP |
| `e2e:full` | NOT_RUN en local (incluye capturas sólo Linux) |

Siete specs de `frontend/e2e/regression/` inyectan su arnés como script en línea y la política lo
bloquea. Usan `test.use({ bypassCSP: true })`; por eso no aportan evidencia sobre la CSP.
