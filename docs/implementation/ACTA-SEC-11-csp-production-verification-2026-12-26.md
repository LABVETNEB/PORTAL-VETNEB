# Acta — verificación de CSP Report-Only en producción (SEC-11, 2026-12-26)

Estado: **PARCIAL.** Acta documental (docs-only): no modifica código, tests, variables, servicios ni
despliegues. No contiene cookies, tokens, valores de variables, datos clínicos ni cuerpos de respuesta.

**Desvío de `AGENTS.md` §17.** Las sesiones de admin y de clínica usaron cuentas reales, no usuarios ni
tenant de prueba (confirmado por Nico el 2026-12-26). Los paneles pudieron mostrar datos reales en
pantalla. No se capturó, registró ni copió contenido: sólo rutas, etiquetas de navegación, directivas y
orígenes bloqueados. Por ese desvío, las observaciones de admin y clínica son informativas y **no
cuentan como evidencia** para cerrar ningún control.

## 1. Alcance de la evidencia

| Campo | Valor |
|---|---|
| Entorno | Producción pública, `www.vetneb.com.ar` |
| Ventana | 2026-12-26, 02:59 a 03:20 UTC |
| Clasificación | R3 (`AGENTS.md` §3.1: recolección de evidencia en producción) |
| Actor y autorización | Agente Claude Code a pedido de Nico: «Verificar CSP en prod» y «Revisar paneles». Los inicios de sesión de admin y clínica los hizo Nico; el agente no recibió credenciales |
| Commit | `a9a054de` (`/api/build-info` del frontend) |
| Deploy del frontend | `portal-vetneb-frontend-staging`, `dep-dcn5n4m1egvs73a2i89g`, `live` desde 2026-12-25 12:05Z |
| Deploy de la API | `portal-vetneb-backend-staging`, `dep-dcn5r9tckfvc738gtnng`, `live` desde 2026-12-25 12:13Z |
| Atribución | El commit del frontend coincide con el que publica el dominio. La correspondencia servicio↔dominio de la API no se confirmó |

La política con nonce y sin `'unsafe-eval'` (#2121) está publicada desde el 2026-12-24 17:25Z.

## 2. Cabeceras (EV-03)

Lectura sin autenticación.

| Superficie | Estado HTTP | CSP | Observaciones |
|---|---|---|---|
| `/`, `/login`, `/particulares`, `/offline`, `/precios` | 200 | Report-Only con nonce | Sin `Content-Security-Policy` enforced |
| `/dashboard` sin sesión | 307 a `/login` | Report-Only sin nonce | `Cache-Control: no-store, no-cache, must-revalidate` |
| `/api/security/csp-report` (GET) | 200 | Report-Only sin nonce | `Cache-Control: no-store` |
| `/api/public/report-access/<inválido>` | 404 | No se observó | `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`. Tampoco se observó HSTS ni `X-Frame-Options` |

Directivas de la política con nonce:

```text
default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self';
img-src 'self' data: blob: https:; font-src 'self' data:; style-src 'self' 'unsafe-inline';
script-src 'self' 'unsafe-inline' 'nonce-<redactado>'; connect-src 'self' https:;
frame-src https://www.google.com https://maps.google.com; manifest-src 'self'; worker-src 'self' blob:;
upgrade-insecure-requests; report-uri /api/security/csp-report; report-to csp-endpoint
```

Las páginas y `/dashboard` llevan además `Strict-Transport-Security`, `X-Frame-Options: DENY`,
`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` y `Reporting-Endpoints`. Dos
peticiones a `/` devolvieron nonces distintos. En `/`, el único script ejecutable sin nonce se carga
desde el propio origen (`theme-init`), permitido por `'self'`.

## 3. Violaciones observadas en el navegador

Método: `ReportingObserver` con `buffered: true` en cada documento, en el navegador integrado de la
app de escritorio (Chromium 156, escritorio). Sólo se registraron directiva y origen bloqueado.

| Superficie | Cobertura | Violaciones |
|---|---|---|
| Público | `/`, `/contacto` (con el mapa), `/precios`, `/profesionales`, `/login`, `/particulares`, `/servicios`, `/clinicas`, `/histopatologia-veterinaria`, `/citologia-veterinaria`, `/informes-veterinarios`, `/laboratorio-patologico-veterinario` | 0 |
| Público, navegación interna | 8 cambios de ruta desde `/` y cambio de tema | 0 |
| Admin (cuenta real, §17) | Los 10 módulos, cada uno con carga completa | 0, informativo |
| Clínica (cuenta real, §17) | `operaciones`, `informes`, `logistica`, `perfil`, `tokens`, cada uno con carga completa | 0, informativo |
| Particular | Panel con sesión | NOT_RUN |

No se abrieron diálogos ni informes, no se subieron archivos y no se guardó, borró ni modificó nada.
Lectura estática: el único `<iframe>` de `frontend/src` es el mapa del pie de página.

## 4. Controles positivos del envío de reportes

Se provocaron violaciones a propósito con orígenes reservados `.invalid`.

| Control | Resultado |
|---|---|
| Script externo y script en línea inyectados en el navegador integrado | Detectados por el navegador; **no** llegaron a los registros |
| `POST` sintético a `/api/security/csp-report` | 204; registrado a las 03:03:51Z (`csp-control-post.invalid`) |
| Chrome 159 instalado, headless, perfil temporal, violación en `/` | Registrado a las 03:04:31Z (`csp-control-headless.invalid`) |

Esos dos eventos `csp-violation` de los registros son controles, no incidentes. Entre las 02:55Z y las
03:06Z no hubo otros.

Como el navegador integrado no entrega reportes, la evidencia de los paneles es la observación de la
sección 3; la ausencia de eventos en los registros durante esas sesiones no prueba nada.

## 5. Validaciones

| Control | Estado |
|---|---|
| Cabeceras de `/`, `/dashboard` sin sesión y enlace público inválido | PASSED (lectura) |
| Cabeceras de documentos con sesión | NOT_RUN |
| Superficie pública sin violaciones | PASSED (alcance de la sección 3) |
| Admin y clínica sin violaciones, con usuarios de prueba | BLOCKED (faltan cuentas y tenant de prueba) |
| Panel de particular | NOT_RUN |
| Envío y registro de reportes desde un navegador real | PASSED |
| Firefox, Safari y móviles | NOT_RUN |
| `/profesionales/<id>` | NOT_RUN |
| Tests, `pnpm audit`, E2E | NOT_RUN (docs-only) |

## 6. Riesgos residuales

- `'unsafe-inline'` sigue en `script-src` para navegadores que ignoran el nonce, y en `style-src`.
- Las redirecciones y rutas API reciben la política estática sin nonce. Antes de pasar a enforced hay
  que confirmar que ningún documento HTML se sirve con ella.
- La observación con la política nueva llevaba unas 34 horas.
- El navegador integrado no pudo registrar el service worker; en Chrome instalado sí se registró.
- En Report-Only el navegador ignora `upgrade-insecure-requests` y lo avisa en consola.

Para PR-SEC-15c, el [roadmap](../audit/AUDITORIA_SEGURIDAD_CAJA_BLANCA_ROADMAP_2026-11-11.md) pide
PR-SEC-15b sin violaciones legítimas y EV-03. Esta acta aporta EV-03 y la ausencia de violaciones en la
superficie pública. Para los paneles falta repetir la observación con cuentas de prueba.
