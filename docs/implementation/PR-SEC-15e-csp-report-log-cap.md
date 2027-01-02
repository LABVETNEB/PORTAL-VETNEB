# PR-SEC-15e — Tope de registros en los reportes de CSP

RR-10 de la [auditoría Drive](../audit/SEGURIDAD_DRIVE_REA_VETNEB_2026-11-10.md), §11.20 y §11.21. Pedida por Nico el
2027-01-02. Base: `main@c4c7bd2a`.

## Cambio

En producción, `frontend/src/app/api/security/csp-report/route.ts` escribía una línea por cada violación recibida, con
tope por pedido pero no en el tiempo. Ahora trabaja por ventanas de 10 minutos:

- Cada violación distinta (directiva, disposición y origen bloqueado) se registra una vez por ventana.
- Hay un máximo de 32 líneas `csp-violation` por ventana.
- Si algo quedó afuera, la ventana cierra con una línea `csp-violations-suppressed`: `repeated` cuenta las repeticiones
  de algo ya mostrado y `dropped`, los reportes que no se mostraron por falta de lugar.

Reemplaza a `csp-report-batch-truncated`, que también se repetía en cada pedido. Las respuestas HTTP, el límite de
16 KB y los campos de `csp-violation` no cambian. En desarrollo se sigue registrando todo.

## Alcance

Sólo el frontend, sus tests y el [runbook de CSP](../security/csp-reporting-rollout.md). Quedan fuera la política CSP,
el backend y un límite por visitante.

## Riesgo residual

- Quien mande muchas violaciones inventadas y distintas puede ocupar las 32 líneas y dejar afuera una real. El volumen
  queda acotado y `dropped` mayor que cero lo delata, pero no dice cuál faltó.
- El conteo de líneas `csp-violation` ya no equivale a la cantidad de violaciones: hay que sumar `repeated`.
- El tope es por proceso. Si el proceso se detiene antes de cerrar la ventana, se pierde ese resumen.

## Rollback

Revertir el commit y redesplegar. No hay datos que migrar.
