# H-06 — Corrección del bloqueo administrativo distribuido

Estado: **`H-06 FIX IMPLEMENTADO LOCALMENTE — PENDIENTE DE REVISIÓN Y AUTORIZACIÓN DE NICO`**. Sin
commit, push, PR ni despliegue.

## 1. Estado base y scope

| Ítem | Valor |
| --- | --- |
| Base | `origin/main` = `3bb5056c5cabac30b994e8eba511fc375ce5fc7b` (PR #2058) |
| Rama | `fix/security-admin-distributed-lockout` |
| Scope | Backend: login y rate limit. Riesgo R2 |
| Excluido | Schema, migraciones, dependencias, configuración, variables de entorno, frontend, CI, DB, staging, producción |

Skills aplicadas:

| Skill | Aplicación |
| --- | --- |
| `vetneb-security-production-invariants` | Cookies de sesión sin cambios, errores genéricos, datos sintéticos, sin `.env` |
| `vetneb-briefing-planificacion-diseno-desarrollo-pruebas` | Requisitos A–J como criterios, alternativas antes del código, no-alcance |
| `vetneb-protocolos-comunicacion` | Cada puerta de login revisada: método, status, cabeceras de cookie y origen |
| `vetneb-staff-senior-full-stack-engineer` | Rojo sobre las rutas Fastify reales antes de implementar |

## 2. Defecto y causa raíz

Después de #2058, pocos orígenes todavía podían agotar el cupo compartido de una cuenta.

**Causa:** el contador por IP era propio de cada puerta de login, mientras el tope por identificador
es común a todas. Un origen aportaba al tope más de lo que cada límite por IP hacía suponer.

El tope además no distingue quién pide: cualquier conteo por identificador puede ser agotado por un
tercero con suficientes orígenes. Mover umbrales no lo resuelve.

## 3. Diseño

| Control | Antes | Después |
| --- | --- | --- |
| Límite por identificador + IP | 10 / 15 min por puerta | Igual |
| Aporte de una IP a una cuenta | 10 por puerta | **10 en total** (`login-source:v2:`) |
| Tope por identificador | 50, independiente de IP | Igual |
| Admin en dispositivo conocido | No existía | Cupo propio de 10 / 15 min (`login-device:v1:`) en lugar de los anteriores |
| Todas las cookies de un admin | — | 30 / 15 min en conjunto (`login-device-ceiling:v1:`) |

### 3.1. Contador por cuenta e IP

Se cobra después del límite por puerta y antes del tope. Si se excede, responde la misma 429 y no
toca el tope. Un login correcto lo reinicia, igual que al contador por puerta. Los tokens
particulares usan un espacio separado.

### 3.2. Dispositivo administrativo conocido

Tras un login admin correcto (por cualquiera de los dos caminos) el backend emite
`admin_device_id`: `HttpOnly`, `SameSite=Strict`, `Path=/api`, `Secure` en producción, 30 días.

- Firmada con HMAC-SHA-256; la clave se deriva por HKDF del service key existente. Sin tabla ni
  variable nueva; la aceptan todas las instancias.
- Ligada al admin y a su contraseña vigente: **cambiarla revoca los dispositivos**.
- **No autentica.** Sólo elige el contador; la contraseña se exige igual.
- Un login admin con una cookie válida la reemite con el **mismo nonce**: un dispositivo, un cupo.
- Agotado el cupo del dispositivo o el agregado, rige el camino sin cookie: **la cookie nunca deja al
  admin peor que no tenerla**.
- En el login unificado, ese cupo sólo prueba la cuenta admin. Si no coincide, antes de probar clínica o
  particular se cobra el camino estricto, y sólo esos contadores se reinician con ese acierto. El login
  de clínica legado y el de particular no leen la cookie.
- Cambiar la contraseña invalida todas las cookies y **reemite la del dispositivo que hizo el cambio**.
- Cookie ausente, falsa, alterada, vencida o error al verificarla: camino anterior, el estricto.
- Quien ya tiene la cookie puede notar que fue reconocida (status y `RateLimit-Remaining` distintos
  bajo ataque). Sin la cookie no se obtiene información.

## 4. Alternativas descartadas

| Alternativa | Motivo |
| --- | --- |
| Quitar o subir el tope | Debilita la resistencia a fuerza bruta |
| Reiniciar el tope al acertar | Regala cupo y no ayuda a quien ya está bloqueado |
| Sólo el contador por cuenta e IP | Cierra el caso de pocos orígenes, pero no con muchos |
| Penalización progresiva | El atacante mantiene la penalización: empeora la disponibilidad |
| Confiar en la IP del último login | La IP no es una identidad (SEC-10) |
| CAPTCHA o proveedor externo | Dependencia nueva y no impide el agotamiento |
| Reset por endpoint público o email | Vía para reiniciar límites a voluntad (requisito J) |
| WebAuthn sin contraseña | Requiere PR-SEC-19 y decisiones pendientes |

La cookie corresponde a la opción H06-D2 del análisis H-06. Es separable: sin ella queda sólo §3.1,
que **no** cumple el requisito de que un tercero no pueda bloquear al administrador.

## 5. Requisitos

| Req. | Cumplimiento |
| --- | --- |
| A. Protección por IP | Sí, sin cambios y más estricta |
| B. Fuerza bruta distribuida | Sí: 50 por ventana, más 30 como máximo entre todas las cookies de un admin |
| C. Sin bloqueo indefinido | **Sólo para dispositivos que ya iniciaron sesión.** Ver §9 |
| D. Una IP no consume presupuesto ajeno | Sí: 10 por cuenta sin cookie; con cookies robadas, 40 como máximo |
| E. Separación de superficies | Sí |
| F. Errores genéricos | Sí |
| G. Auditoría sin secretos | Sin cambios; la cookie no se registra |
| H. Varias instancias | Sí: `consume` atómico y firma sin estado |
| I. Sin bypass de autenticación | Sí |
| J. Sin recuperación pública | Sí |

## 6. Compatibilidad

- **SEC-10:** tope, límite por IP, no reinicio del tope, fallo del store = 503. Con este cambio vuelve a
  ser cierto que agotar el tope exige al menos 5 IP. Excepción acotada: el dispositivo conocido no cobra
  IP ni tope, con el máximo agregado de §3.
- **Sesiones:** `admin_session_id`, `app_session_id` y la de particular, sin cambios. Logout no cambia.
- **CSRF:** el filtro de origen sólo mira cookies de sesión; la nueva no participa.
- **Contratos:** mismos endpoints, status y cuerpos. El login admin ahora devuelve **dos** cabeceras
  `Set-Cookie`; se realineó el contrato que exigía una. El cambio de contraseña agrega la de dispositivo
  sólo si la request traía una válida; sin ella no emite cabecera, como antes.
- **MFA futuro (PR-SEC-19):** sin incompatibilidad. La cookie no es un segundo factor ni «recordar este
  dispositivo» para saltarlo (el ADR §4.4 lo excluye); debe seguir así.
- **Reset operativo:** borra también los contadores nuevos por cuenta e IP. No borra el cupo de un
  dispositivo: expira en 15 min o al borrar la cookie.

## 7. Tests

Nuevo: `test/integration/adapters/controllers/admin-distributed-lockout.fastify.test.ts` (rutas reales,
store en memoria, reloj inyectado). Cubre: 1 a 5 orígenes, concurrencia, ataque sostenido, usuario y
email, ambos caminos admin, clínica, particular, acierto tras fallos, expiración, reinicio del store,
dos instancias y cookie falsa, alterada, vencida o revocada. Antes de la corrección fallaban 15 de los
17 casos iniciales.

Segunda tanda (hallazgos de la revisión D2): identificador compartido, nonce estable, tope agregado,
cupo agotado, reemisión al cambiar la contraseña, logout, dos dispositivos y store caído.

Realineados, sin debilitar: contrato de cookies de sesión, censo LOC M48, ancla de hash de
particular-auth, llamada del helper en los tests de SEC-10, contrato del script de reset y baseline del
censo 01B de tests de integración (615 → 770, sin ampliar la tolerancia).

## 8. Validaciones

Resultados observados en §10. Los tests de controlador de auth, admin-auth y particular-auth están incluidos
en la suite completa.

## 9. Riesgos residuales

- Un dispositivo nuevo, o sin cookie, sigue pudiendo quedar bloqueado mientras dure un ataque desde 5 o
  más orígenes. Recuperación: reset con acceso a DB y login inmediato.
- Tras desplegar, ningún dispositivo es conocido hasta su primer login.
- La cookie sigue siendo válida 30 días tras el logout; en equipos compartidos conviene borrarla. No se
  puede revocar una sola: se revocan todas cambiando la contraseña o rotando el service key.
- Una cookie robada comparte el cupo del dispositivo original y puede agotarlo: el admin vuelve entonces
  al camino sin cookie.
- Los contadores de dispositivo se guardan sin metadata: el script de reset no los lista; expiran solos.
- La cookie no usa prefijo `__Secure-`: una homónima enviada delante anula el reconocimiento.
- `Path=/api` envía la cookie a todas las APIs.
- Sólo una cookie emitida por el servidor y vigente llega a leer `admin_users` antes del rate limit; una
  inventada se descarta sin tocar la base. Una auténtica robada o revocada sí provoca esa lectura.
- Usuarios de clínica conservan el riesgo con 5 o más orígenes.
- Usuario y email siguen siendo cupos separados.
- Con IP compartida entre admin y atacante, un dispositivo nuevo queda bloqueado con 10 intentos.
- No verificado: PostgreSQL, build de producción de Next, dominio público, staging y producción. En
  local con `next dev`, las dos cabeceras `Set-Cookie` atraviesan el rewrite sin cambios.

## 10. Evidencia de validación

| Gate | Estado |
| --- | --- |
| Tests dirigidos | PASSED: 142/142 (rate limit, H-06, cambio de contraseña, cookies y script de reset) |
| Suite completa en copia con los archivos nuevos versionados | FAILED: 6149 pasan, 19 fallan, 1 omitido; ningún fallo atribuible al cambio |
| Los mismos fallos sobre `main` sin cambios | Sí: entorno local (PostgreSQL aislado y firma Git) |
| `pnpm typecheck`, `typecheck:test` | PASSED |
| ESLint de archivos modificados | PASSED: 0 errores; 1 advertencia previa en el script de reset |
| `pnpm build`, `security:public-surface` | PASSED (backend; el build de frontend es NOT_RUN: sin cambios en frontend) |
| `git diff --check` | PASSED |
| PostgreSQL, staging, producción | BLOCKED: sin base aislada configurada ni delegación |

## 11. Rollback

Revertir el cambio. Sin migraciones ni variables: las claves nuevas expiran en 15 min y la cookie queda
inerte. El revert reabre el defecto de §2.
