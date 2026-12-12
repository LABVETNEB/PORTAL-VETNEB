# Acta — cabeceras HTTP de producción (2026-12-12)

Estado: **PARCIAL y PROVISORIA.** Acta documental (docs-only): no modifica código, tests, variables, servicios ni despliegues. Las peticiones fueron `curl` sin autenticación y sin POST; sin cookies, tokens, valores de variables ni cuerpos de respuesta.

## 1. Alcance de la evidencia

| Campo | Valor |
|---|---|
| Entorno | Producción pública (frontend `www.vetneb.com.ar`, API `api.vetneb.com.ar`) |
| Fecha de la lectura | 2026-12-12 00:03 UTC |
| Clasificación | **R3** (AGENTS.md §3.1: recolección de evidencia en producción). Las peticiones eran de lectura (GET, HEAD, OPTIONS), pero el objetivo es producción. |
| Actor y autorización | Ejecutado por el agente tras el pedido genérico de Nico «Sí, verificá». **No hubo delegación R3 específica** con entorno y target nombrados (§3.2). Es un desvío de proceso, declarado aquí; la evidencia queda **provisoria hasta que Nico la ratifique** |
| Deploy bajo prueba (frontend) | Servicio `portal-vetneb-frontend-staging` (`srv-d86pc2mgvqtc73dugca0`), deploy `dep-dce8ronb9u1s73cbqnng`, commit `150aea39` (#2065, docs-only), `live` desde 2026-12-11 ~23:59Z, es decir antes de la lectura |
| Deploy bajo prueba (API) | Servicio `portal-vetneb-backend-staging` (`srv-d86p7jfavr4c73ebb6ug`), deploy `dep-dce4ofrbc2fs73b36r5g`, commit `d508626c` (#2063), `live` en el momento de la lectura |
| Limitación de la atribución | La correspondencia servicio↔dominio **no está confirmada** (la API de Render no devuelve dominios personalizados; ver sección 4 del acta EV-01). La atribución anterior es la hipótesis de nombres invertidos y solo el dashboard (Custom Domains) puede confirmarla. Mientras no se confirme, las observaciones **no cierran ningún control** |
| Método | `curl -I` / `curl -i` sin autenticación; sin POST |
| Resultado | **PARCIAL**: ver sección 5 |

## 2. Frontend

`vetneb.com.ar` responde 301 hacia `https://www.vetneb.com.ar/`. Se evaluaron `/` y `/login` en `www`.

| Cabecera | `/` | `/login` |
|---|---|---|
| `Content-Security-Policy-Report-Only` | presente | presente |
| `Content-Security-Policy` (enforcement) | ausente | ausente |
| `Reporting-Endpoints` | `csp-endpoint="https://www.vetneb.com.ar/api/security/csp-report"` | idem |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains` | idem |
| `X-Content-Type-Options` | `nosniff` | idem |
| `X-Frame-Options` | `DENY` | idem |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | idem |
| `Permissions-Policy` | cámara, micrófono, geolocalización, pagos, usb, bluetooth, serial y hid denegados | idem |
| `Cache-Control` | `public, max-age=0, s-maxage=0, must-revalidate` | `private, no-cache, max-age=0, must-revalidate` |

Política CSP observada (Report-Only): `default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `form-action 'self'`, `script-src 'self' 'unsafe-inline' 'unsafe-eval'`, `connect-src 'self' https:`, `upgrade-insecure-requests`, con `report-uri /api/security/csp-report` y `report-to csp-endpoint`.

Conclusiones: el CSP está en modo observación y **no se aplica**. `unsafe-inline` y `unsafe-eval` siguen en `script-src`; su retiro corresponde a PR-SEC-15b y no a esta acta.

## 3. Endpoint de reportes CSP

`https://www.vetneb.com.ar/api/security/csp-report` (comportamiento de #2063):

| Método | Estado | `Allow` | `Cache-Control` | `Set-Cookie` |
|---|---|---|---|---|
| GET | 200 | `GET, HEAD, OPTIONS, POST` | `no-store` | ausente |
| HEAD | 200 | idem | `no-store` | ausente |
| OPTIONS | 204 | idem | `no-store` | ausente |

No se envió POST para no introducir reportes sintéticos en la ventana de observación.

## 4. API

| Ruta | Estado | `Cache-Control` | Otras |
|---|---|---|---|
| `/health` | 200 | no informado | `x-render-origin-server: Render` |
| una ruta privada sin cookie | 401 | `no-store` | `x-content-type-options: nosniff` |
| una ruta inexistente | 404 | `no-store` | `x-content-type-options: nosniff` |

Observación: las respuestas de la API no incluyen `Strict-Transport-Security` ni `X-Frame-Options`. Puede ser deliberado para una API JSON; queda como decisión abierta, no como defecto confirmado.

## 5. No verificado

- **`Set-Cookie` posterior a SEC-14**: requiere una sesión autenticada. Estado **BLOCKED**. Para cerrarlo basta con que Nico inicie sesión y comparta solo nombres y atributos (`HttpOnly`, `Secure`, `SameSite`, `Path`), nunca valores.
- **Servicio de Render que sirve `api.vetneb.com.ar`**: sin confirmar (ver sección 4 del acta EV-01).
- **Hallazgo posterior a la lectura**: el deploy de `150aea39` en `portal-vetneb-backend-staging` terminó `update_failed` (`dep-dce8vadbedkc73bid870`, 2026-12-12 00:06:40Z), seguido de `d508626c` aún `live`. El commit incluye #2064, que exige una de las tres variables de fuente de IP; el servicio Starter falla igual que `PORTAL-VETNEB`. No se leyeron sus variables ni su log: la causa es inferida y queda NOT_RUN hasta leerla.
- **Cabeceras de otras rutas públicas** (`/clinica`, assets estáticos): NOT_RUN.

## 6. Riesgo residual

- Sin enforcement de CSP, una inyección de script no se bloquea; solo se observa. La ventana de observación comenzó el 2026-12-11 14:48 UTC y su plazo mínimo termina el 2026-12-25 14:48 UTC.
- La ausencia de HSTS en la API depende de que el origen se consuma siempre por HTTPS vía Cloudflare; no está verificada aquí.

## 7. Rollback de esta acta

Revert del commit documental. Sin migraciones, datos ni configuración.
