# Acta EV-01 — fuente de IP de cliente en producción (2026-12-11)

Estado: **EV-01 FAILED.** Acta documental (docs-only): no modifica código, tests, variables, servicios ni despliegues. Sin valores de variables, secretos, cookies ni cabeceras.

Actualización 2026-12-12: el servicio productivo quedó identificado y el FAILED está medido sobre él (sección 8). Las secciones 1 a 6 se conservan como se escribieron.

Bloqueo que cierra: PR #2064 (SEC-02, squash `096dfd41`) declaró «No desplegar hasta que EV-01 confirme que el backend de producción tiene al menos una de las tres variables (solo nombres)». Esta acta registra que **no las tiene**.

## 1. Alcance de la evidencia

| Campo | Valor |
|---|---|
| Entorno | Render, workspace de VETNEB, región Ohio |
| Servicio evaluado | `PORTAL-VETNEB` (`srv-d7p5d457vvec73buii70`), plan Free, rama `main` |
| Commit bajo prueba | `096dfd415746edff92dd65b3e1093d3adf6f7eff` (#2064) |
| Deploy | `dep-dce5enjncjis739aa6fg`, estado `update_failed` (creado 2026-12-11 20:04:46Z, terminado 20:06:35Z) |
| Deploy servido | `dep-dce4eagu01pc73djd5f0`, commit `d508626c` (#2063), `live` |
| Fecha de la lectura | 2026-12-11 (UTC) |
| Resultado | **FAILED** |

Procedencia: los nombres de variables provienen de una lectura R0 de Nico/del agente previo el 2026-12-11; el estado de los deploys se releyó por la API de Render en esta sesión (R0). Los nombres no se volvieron a leer aquí.

## 2. Resultado (solo nombres)

Claves presentes en el servicio: `ADMIN_COOKIE_NAME`, `COOKIE_NAME`, `CORS_ORIGIN`, `DATABASE_URL`, `MAX_UPLOAD_FILE_SIZE_MB`, `NODE_ENV`, `NODE_VERSION`, `PARTICULAR_COOKIE_NAME`, `PARTICULAR_TOKEN_TTL_DAYS`, `SESSION_TTL_HOURS`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SIGNED_URL_EXPIRES_IN_SECONDS`, `SUPABASE_STORAGE_BUCKET`, `SUPABASE_URL`.

Ausentes a nivel de servicio: `TRUST_PROXY`, `TRUST_PROXY_CHAIN`, `CLIENT_IP_SIGNING_SECRET`. La lista de variables del servicio no incluye las heredadas de grupos de entorno vinculados, así que por sí sola no prueba la ausencia en runtime; la prueba es la evidencia de runtime de abajo.

Evidencia de runtime (log de la aplicación, instancia `srv-d7p5d457vvec73buii70-7fq6n`, nivel `error`, 2026-12-11 20:06:34Z y 20:07:02Z): `Error: NODE_ENV=production exige TRUST_PROXY, TRUST_PROXY_CHAIN o CLIENT_IP_SIGNING_SECRET para resolver la IP de cliente`. Ese mensaje lo emite `assertProductionClientIpTrust` (`server/lib/env.ts`) solo cuando las tres variables son `undefined` en el proceso, es decir, tras resolver también cualquier grupo de entorno vinculado. Con esto la ausencia en runtime y la causa del `update_failed` quedan establecidas para `PORTAL-VETNEB`, sin leer valores.

Limitación: los grupos de entorno vinculados siguen sin listarse por API. No cambia la conclusión para este servicio, pero indica dónde mirar si se decidiera configurar las variables en un grupo.

## 3. Impacto observado

- Sin caída: Render conserva el deploy anterior (`d508626c`) como `live`.
- `main` no es desplegable en este servicio mientras falte una de las tres variables o se revierta #2064. Las correcciones posteriores a `d508626c` quedan fuera del servicio hasta resolverlo.

## 4. Discrepancia de identidad de servicio (abierta)

La lectura R0 de esta sesión muestra dos servicios con `main` como rama y auto-deploy activo:

| Servicio | Id | Plan | Auto-deploy | Último deploy observado |
|---|---|---|---|---|
| `PORTAL-VETNEB` | `srv-d7p5d457vvec73buii70` | Free | `commit` | `096dfd41` → `update_failed`; live `d508626c` |
| `portal-vetneb-backend-staging` | `srv-d86p7jfavr4c73ebb6ug` | Starter | `checksPass` | live `d508626c`; sin deploy de `096dfd41` a la hora de la lectura |

Una nota de 2026-11-12 sostiene que los nombres están **invertidos**: el servicio llamado `-staging` (Starter) serviría `api.vetneb.com.ar` y `PORTAL-VETNEB` (Free) solo `onrender.com`. La API usada no devuelve dominios personalizados, por lo que **no se pudo confirmar cuál sirve producción real**.

Consecuencias, sin afirmarlas como hechos:

1. El FAILED de esta acta es válido para `PORTAL-VETNEB`. Si el servicio productivo real es `portal-vetneb-backend-staging`, EV-01 **no se ha medido sobre él**.
2. Ambos servicios auto-despliegan `main`: `096dfd41` puede llegar también al servicio Starter y fallar igual si le faltan las tres variables.

Pendiente [MANUAL-NICO]/R0: confirmar en el dashboard (pestaña Custom Domains) qué servicio tiene `api.vetneb.com.ar`, y listar solo los nombres de variables del otro.

## 5. Opciones evaluadas (análisis; no ejecutado)

Base: `PR-SEC-10-E4-TRUST-BOUNDARY-ANALYSIS.md`, `PR-SEC-10-signed-client-ip.md`, `server/lib/env.ts`, `frontend/src/proxy.ts`.

| Opción | Hechos del código | Riesgo |
|---|---|---|
| (a) `CLIENT_IP_SIGNING_SECRET` en backend y frontend | El backend arranca. El proxy de Next solo firma si además existe `CLIENT_IP_EDGE_CIDRS`, y esos rangos no están validados (E4 bloqueado). Sin ellos no se firma nada | Satisface el guard sin cambiar el comportamiento: el guard pasa a ser formal. Con CIDR no verificados, la IP firmada podría ser incorrecta |
| (b) `TRUST_PROXY_CHAIN` | Requiere `TRUST_PROXY_EDGE_CIDRS` con rangos publicados; Render no garantiza la estructura de `X-Forwarded-For` (E4 §2 filas 11 y 12). Sin `edge`, la cadena no llega al cliente | No hay cadena verificable hoy |
| (c) Revertir #2064 | Restaura el comportamiento de `d508626c`, que ya es el servido. Elimina el guard fail-closed | Sin cambio de comportamiento productivo; se pierde el guard hasta que E4 permita una fuente real de IP |

## 6. Riesgo residual

- Sin una fuente de IP validada, `request.ip` puede ser el peer del proxy en tráfico directo: bucket compartido por IP y atribución de auditoría degradada. Postura aceptada de PR-SEC-10: los límites críticos no dependen de la IP.
- La identidad del servicio productivo está sin confirmar (sección 4).

## 7. Rollback de esta acta

Revert del commit documental. Sin migraciones, datos ni configuración.

## 8. Adenda 2026-12-12 — servicio productivo confirmado

Resuelve la discrepancia abierta en la sección 4. Lectura delegada por Nico («Sí, revisalo»); sin POST, sin cambios en servicios, variables ni despliegues, sin abrir la página de variables y sin copiar valores, cookies, IP ni cuerpos.

**Conclusión:** la API de producción es `portal-vetneb-backend-staging` (`srv-d86p7jfavr4c73ebb6ug`), aunque su nombre diga «staging». `PORTAL-VETNEB` no sirve `api.vetneb.com.ar`.

| Evidencia (2026-12-12 UTC) | Observación |
|---|---|
| DNS público | `api.vetneb.com.ar` es CNAME de `portal-vetneb-backend-staging.onrender.com`; `www.vetneb.com.ar`, de `portal-vetneb-frontend-staging.onrender.com` |
| Panel de Render, Settings del backend | `api.vetneb.com.ar` figura en el servicio; el panel lo ubica en el entorno `Production` del proyecto |
| Log de aplicación de `srv-d86p7jfavr4c73ebb6ug` | 00:03:35Z, `HEAD /api/auth/me` con 401, coincidente con la lectura del [acta de cabeceras](ACTA-production-http-headers-2026-12-12.md). Ningún request registrado en `srv-d7p5d457vvec73buii70` entre 00:02Z y 00:05Z |
| Mismo log, al desplegar `150aea39` (incluye #2064) | 00:06:39Z y 00:06:52Z, nivel `error`: `NODE_ENV=production exige TRUST_PROXY, TRUST_PROXY_CHAIN o CLIENT_IP_SIGNING_SECRET para resolver la IP de cliente` |

Consecuencias:

- **EV-01 FAILED también en el servicio productivo:** en runtime no tiene ninguna de las tres variables. La consecuencia 1 de la sección 4 queda cerrada.
- Deploy servido al leer (15:15Z): `dep-dcem85tg1s2s738v25p0`, commit `f7e97aad` (#2069), `live`. #2064 está revertido por #2068.
- SEC-02 sigue abierto. Las opciones de la sección 5 no cambian: identificar el servicio no aporta una fuente de IP validada.

No verificado: variables del frontend, grupos de entorno vinculados y el propósito de los servicios `vetneb-api-stg` y `vetneb-web-stg` que hoy lista el workspace.
