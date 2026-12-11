# H-06 — Bloqueo del login administrativo por el tope por identificador

Estado: **`H-06 AUDITADO — IMPLEMENTACIÓN PENDIENTE DE AUTORIZACIÓN DE NICO`**
Fecha: 2026-12-10. La auditoría no modificó código productivo; H06-1 se implementó después (§14).

## 1. Resumen ejecutivo

**Hipótesis confirmada, y es más grave que lo planteado.** Un tercero sin autenticación que conozca
el usuario del administrador puede impedir todo login nuevo de esa identidad:

- **Basta una sola IP**: 51 peticiones cada 15 minutos. El tope por identificador se cobra también
  en las peticiones que el límite por IP ya rechazó.
- **Sirven cuatro puertas**, incluidas dos que nunca evalúan la contraseña admin (login de clínica
  legado y login de particular).
- Con el cupo agotado, **la contraseña correcta devuelve 429 sin evaluarse**. Un login exitoso no
  reinicia el contador, y los exitosos también consumen cupo.
- Usuario y email son cupos separados. El email sólo funciona en el login unificado y es la única
  salida si el atacante conoce sólo el usuario.
- Las sesiones ya abiertas no se ven afectadas (caducan a los 30 min de inactividad o 24 h).

Hallazgo adicional, condicionado a la topología: si el backend ve la misma IP para administrador y
atacante, bastan **10 peticiones** (límite identificador+IP), sin llegar al tope.

**Recomendación:** (a) cobrar el tope sólo cuando el límite por IP aceptó la petición; (b) cupo
propio para dispositivos administrativos ya conocidos. (a) encarece el ataque; sólo (b) lo resuelve.

## 2. Estado base y scope

| Ítem | Valor |
| --- | --- |
| Base | `23d93210c00559f0fcf1356f950354c0e9ca9ab7` (= `main` = `origin/main`) |
| Rama | `docs/pr-sec-19-mfa-account-lifecycle-adr` (sin commits nuevos) |
| Riesgo | R0 análisis, R1 documento y test de evidencia |
| Excluido | Código productivo, configuración, schema, dependencias, DB, staging, producción, Render, MCP, GitHub |

### Skills aplicadas

| Skill | Aplicación |
| --- | --- |
| `vetneb-security-production-invariants` | Datos sintéticos, sin `.env` real, cookies admin/clínica separadas, respuestas genéricas preservadas en las alternativas |
| `vetneb-briefing-planificacion-diseno-desarrollo-pruebas` | Hipótesis, matriz A–K como criterios, no-alcance y PR separados |
| `vetneb-protocolos-comunicacion` | Método, ruta, origen, IP y status por cada puerta de login; filtro de origen |
| `vetneb-staff-senior-full-stack-engineer` | Diagnóstico sobre las rutas Fastify reales antes de proponer diseño |

Instrucciones leídas: `AGENTS.md` y `.cursor/rules/*.mdc`.

## 3. Código analizado

| Aspecto | Comportamiento | Fuente |
| --- | --- | --- |
| Contador | Ventana **fija** de 15 min; `consume` suma 1 aunque ya esté excedido | `server/lib/rate-limit-store.ts` |
| Clave del tope | `login-ceiling:v2:<identificador>`; sin superficie ni IP | `server/lib/login-rate-limit.ts` |
| Umbral | `count <= 50` pasa; la petición 51 se rechaza | `applyLoginIdentifierCeiling` |
| Clave por IP | `login:v2:<superficie>:<identificador>:ip:<ip>`, 10 por ventana | `buildLoginRateLimitKey` |
| Orden | Se cobra IP y **siempre** después el tope, sin mirar el resultado del primero | las tres rutas de login |
| Éxito | `markSuccess` borra sólo la clave por IP | ídem |
| Normalización | `trim` + minúsculas + 256 caracteres. La búsqueda por usuario es exacta; por email, en minúsculas | `login-rate-limit.ts`, `server/db.ts` |
| Origen | `enforceTrustedOrigin` admite peticiones sin `Origin`/`Referer` | `server/lib/cors-headers.ts` |
| Fallo del store | 503 sin evaluar credenciales | las tres rutas |
| Persistencia | Tabla `login_rate_limits`; `INSERT … ON CONFLICT DO UPDATE` atómico | `server/db.ts` |
| Reinicio / instancias | Con store persistente el bloqueo sobrevive y se comparte; en memoria se pierde al reiniciar | `server/lib/rate-limit-store.ts` |
| Reset operativo | `pnpm auth:reset-login-rate-limit` borra el tope (requiere acceso a la DB) | `scripts/dev/reset-login-rate-limit.ts` |

### Diferencias entre flujos

| Puerta | Evalúa contraseña admin | Acepta email admin | Superficie del cupo por IP | Fallo registrado como |
| --- | --- | --- | --- | --- |
| `/api/admin/auth/login` | Sí | No | `admin` | `admin` |
| `/api/auth/login` con `identifier` | Sí | Sí | `unified` | `clinic` |
| `/api/auth/login` con `username` | No | No | `clinic` | `clinic` |
| `/api/particular/auth/login` con `token` | No | No | `particular` | `particular` |

Las cuatro cobran el mismo tope por identificador. El login dedicado usa `getAdminUserByUsername`;
el unificado, `getAdminUserByIdentifier`.

## 4. Pruebas reproducibles

Archivo: `docs/audit/evidence/H-06/login-ceiling-lockout.evidence.test.ts`. Usa las rutas Fastify
reales con constantes reales, store en memoria, reloj inyectado, dependencias sintéticas y sin DB.
Queda fuera de `pnpm test` a propósito: afirma el comportamiento vulnerable actual.

El archivo **no se versiona**: `AGENTS.md` §4 separa test y documentación, y los casos que protegen la
corrección ya están en `test/security/security-ip-independent-ceilings.test.ts`. El comando siguiente
sólo aplica a la copia local sobre la base `23d93210`. Desde la raíz, en PowerShell:

```powershell
$env:DOTENV_CONFIG_PATH='nonexistent.env'; node --experimental-strip-types --experimental-specifier-resolution=node --test docs/audit/evidence/H-06/login-ceiling-lockout.evidence.test.ts
```

`DOTENV_CONFIG_PATH` apunta a un archivo inexistente para no cargar ningún `.env`. La variable queda
definida en esa terminal.

## 5. Resultados

21/21 PASSED en tres corridas consecutivas, sin esperas reales.

| Caso | Escenario | Resultado observado |
| --- | --- | --- |
| A | 49 fallos | 401, contraseña evaluada |
| B | Intento 50 | 401, evaluada |
| C | Intento 51 | 429, **no** evaluada |
| — | 51 peticiones desde una IP; admin desde otra | Admin recibe 429 |
| D | Contraseña correcta tras 50 fallos | 429, no evaluada |
| E | 49 fallos + éxito + otro intento correcto | 200 y luego 429 |
| E2 | 50 logins exitosos | El 51 recibe 429 |
| F | Un ms antes de expirar / al expirar | 429 / 200. Lo bloqueado no extiende la ventana; se vuelve a agotar con 50 |
| G | Usuario agotado, email libre | Email: 200 en unificado, 401 en dedicado |
| G2 | Mayúsculas y espacios | Mismo cupo, sin bypass |
| G3 | Presupuesto de adivinación por cuenta | **100** evaluaciones por ventana (usuario + email) |
| H | 5 IP × 10, sexta IP | 429 |
| I | 60 intentos a otro identificador desde la misma IP | Admin sin afectar |
| J | Cada una de las cuatro puertas | Bloquea ambos logins admin |
| J2 | Fallo contra admin por el unificado | Registrado como `clinic` |
| K | 200 concurrentes desde IP distintas | Exactamente 50 evaluadas |
| K2 | Dos instancias / store nuevo | Bloqueo compartido / desaparece |
| L | Admin y atacante con la misma IP | Bloqueo con 10 peticiones |
| M | Sesión admin ya abierta durante el bloqueo | `/me` 200 |

### Evidencia no obtenida

| Ítem | Estado |
| --- | --- |
| Concurrencia y persistencia sobre PostgreSQL | NOT_RUN (se pidió sólo memoria). La atomicidad SQL es análisis estático; K y K2 demuestran la lógica, no la base |
| IP que ve el backend en producción (escenario L) | BLOCKED: requiere autorización R3 |
| Protecciones de borde (WAF, bloqueo por IP) fuera del repositorio | NOT_RUN |
| Prototipo de las soluciones propuestas | NOT_RUN: no se implementó ninguna |

## 6. Impacto y severidad

**Severidad propuesta: Alta (P2), sólo disponibilidad.** No compromete confidencialidad ni integridad.

| Factor | Valor |
| --- | --- |
| Autenticación requerida | Ninguna |
| Conocimiento requerido | Usuario del admin (y su email para el bloqueo total) |
| Esfuerzo | 51 peticiones / 15 min (~3,4 por minuto); 102 para ambos identificadores |
| Duración | Indefinida mientras se repita |
| Alcance | Todo login nuevo de esa identidad; si hay un solo admin, la administración completa |
| Recuperación actual | Reset con acceso a DB (R3); el atacante vuelve a bloquear en segundos |
| Efecto colateral | Cada rechazo escribe una fila en `login_failed_attempts` (análisis estático) |

El mismo mecanismo afecta a cualquier usuario de clínica cuyo identificador sea conocido, incluido
el email de contacto, que suele ser público.

## 7. Alternativas

| Alternativa | Anti fuerza bruta | Resistencia a DoS | Riesgo de bypass | Experiencia admin | Complejidad | MFA/WebAuthn | Multiinstancia | Auditoría | Rollback |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1. Enfriamiento progresivo | Igual o mejor | Baja: el atacante mantiene el enfriamiento | Bajo | Mala bajo ataque | Media (estado nuevo, quizá schema) | Neutra | Sí, si es atómico | Buena | Revert |
| 2. Bucket sólo de fallos con reposición gradual | Buena si se cobra antes y se devuelve al acertar | Baja-media: el atacante consume la reposición | Carrera si se cobra después | Algo mejor | Media (cambia SQL) | Neutra | Sí, con SQL atómico | Buena | Revert |
| 3. Reinicio al acertar | **Peor**: regala cupo | Nula: bloqueado no se puede acertar | Medio | Igual | Baja | Neutra | Sí | Buena | Revert |
| 4a. Tope cobrado sólo si pasó el límite por IP | Igual: máximo 50 evaluaciones | Media: exige 5 IP o más | Ninguno nuevo | Mejor ante un único origen | **Muy baja** | Neutra | Sí | Igual | Revert |
| 4b. Tope por cuenta (usuario = email) | Mejor: 50 en vez de 100 | **Peor**: elimina la salida por email | Puede revelar que usuario y email son la misma cuenta | Peor bajo ataque | Media (consulta antes de limitar) | Neutra | Sí | Mejor | Revert |
| 5. Cupo propio para dispositivo admin conocido | Igual para desconocidos; +10 por ventana con un dispositivo robado | **Alta** | Robo o falsificación del identificador de dispositivo: firmado, revocable | Buena | Media (cookie nueva, secreto o tabla) | Compatible; se emite tras login completo | Sí | Buena | Revert; la cookie queda inerte |
| 6a. CAPTCHA | Mejor contra bots simples | Media | Servicios de resolución | Peor | Media, proveedor externo | Neutra | Sí | Parcial | Revert |
| 6b. Acceso con passkey sin contraseña | No adivinable | **Alta** | Depende del enrolamiento | Muy buena | Alta; requiere PR-SEC-19 y ampliar D1 | Es WebAuthn | Sí | Buena | Revert |
| 6c. Reset operativo (existe hoy) | Sin cambio | Muy baja | Requiere DB | Mala | Ninguna | Neutra | Sí | Débil | — |

**Límite de diseño:** un tope independiente de IP que bloquea sin distinguir quién pide siempre puede
ser agotado por un tercero. Para eliminar el DoS sin debilitar SEC-10 hace falta una **prueba de
legitimidad distinta de la contraseña** (alternativas 5 o 6b).

## 8. Recomendación técnica

1. **4a, primero.** Llamar a `applyLoginIdentifierCeiling` sólo si el contador por IP no excedió.
   Es el mismo criterio que ya usa `consumeGlobalCeiling`. Una petición rechazada por IP nunca
   evalúa la contraseña, así que cobrarla no protege nada.
2. **Aislar el login de particular** en un espacio de claves propio: su identificador es un token,
   no una cuenta, y no evalúa contraseñas admin ni de clínica. No eleva el presupuesto de
   adivinación de ninguna contraseña.
3. **5, como solución real y sólo para administración.** Un dispositivo que completó un login
   recibe una credencial firmada y revocable. Con ella el intento usa un cupo propio del dispositivo
   (p. ej. 10/15 min) **en lugar** del cupo por identificador+IP y del tope compartido. Así resuelve
   también el escenario L. Sin ella, nada cambia respecto de SEC-10.
4. **Visibilidad:** evento estructurado al superar el tope y corrección de la superficie registrada
   (H-05), sin usuario, email ni IP completa.
5. **Mientras tanto:** documentar el reset como respuesta a incidente y valorar una segunda cuenta
   admin de emergencia con identificador no público. Crear esa cuenta es una operación sobre DB
   (R3, [MANUAL-NICO]).

No se recomienda: quitar el tope, subir el multiplicador (sólo encarece linealmente), reiniciarlo al
acertar ni unificar usuario y email sin tener antes la alternativa 5.

### Decisiones para Nico

| ID | Decisión | Recomendación |
| --- | --- | --- |
| H06-D1 | Aplicar 4a y el aislamiento de particular | Sí |
| H06-D2 | Dispositivo conocido para admin (cookie nueva) | Sí, antes de hacer obligatorio MFA |
| H06-D3 | Segunda cuenta de emergencia | Evaluar junto con D6 de PR-SEC-19 |
| H06-D4 | Unificar usuario y email en un cupo | Sólo después de H06-D2 |

## 9. Compatibilidad con SEC-10

| Garantía | 4a + aislamiento | Dispositivo conocido |
| --- | --- | --- |
| Fuerza bruta distribuida | Máximo 50 evaluaciones por identificador, igual que hoy | 50 para desconocidos, más un cupo acotado por dispositivo emitido |
| Independencia de IP | Se conserva: rotar IP sigue cobrando el tope | El cupo del dispositivo tampoco depende de IP |
| Límite por identificador | Se conserva | Se conserva para clientes sin credencial |
| Errores genéricos | Sin cambios | La respuesta no debe revelar si el dispositivo fue reconocido |
| Auditoría sin datos sensibles | Sin cambios | Id de dispositivo, nunca el valor de la cookie |

Los tests de `test/security/security-ip-independent-ceilings.test.ts` deben seguir pasando sin
debilitarse. Los de este informe que describen el defecto (una sola IP, puerta de particular) deben
invertirse en el PR de corrección.

## 10. Dependencias con PR-SEC-19

| Área | Efecto de H-06 |
| --- | --- |
| Enrolamiento WebAuthn | Requiere sesión admin; durante el bloqueo no se puede obtener una. La reautenticación debe usar clave por cuenta, no el tope de login |
| Recuperación de autenticadores | Los códigos exigen antes la contraseña: **la recuperación queda inaccesible** bajo ataque |
| Login administrativo | El segundo factor no ayuda: el rechazo ocurre antes de la contraseña |
| Login unificado | Es puerta de ataque y, hoy, única salida por email |
| Último administrador | Un tercero puede dejar el sistema sin administración |
| Emergencia (break-glass) | Emitir código de enrolamiento no basta: hay que reiniciar también el tope |

**¿Resolver antes de MFA?** No bloquea el schema, el backend ni la UI opcional. **Sí debe resolverse
antes de la obligatoriedad (19g)**, y la alternativa 5 conviene decidirla junto con la recuperación
(19d). El ADR de PR-SEC-19 describe H-06 de forma incompleta (no menciona la IP única ni la puerta
de particular); este informe lo precisa.

## 11. Plan de implementación

| PR | Contenido | Riesgo | Pruebas | Rollback |
| --- | --- | --- | --- | --- |
| H06-1 | 4a en las tres rutas + aislamiento de particular | R2 (rate limits) | Invertir casos "una IP" y particular; SEC-10 intacto; actualizar `PR-SEC-10-ip-independent-ceilings.md`, script de reset si cambia la clave, anclas de hash/censos | Revert; sin migración. Claves nuevas expiran solas |
| H06-2 | Superficie correcta en fallos unificados y evento de tope excedido | R2 | Redacción y alertas por superficie | Revert |
| H06-3 | Diseño aprobado y backend de dispositivo conocido; schema aparte si se usa tabla | R2 | Cookie falsa, revocada, robada; cupo propio; sin enumeración | Revert; vuelve al comportamiento de H06-1 |
| H06-4 | Runbook de incidente: reset y verificación | R1 docs | Ensayo local | Revert |

La ejecución en staging o producción de cualquiera de estos PR requiere delegación R3 aparte.

## 12. Riesgos residuales

- Tras H06-1, un atacante con 5 o más IP (o IP falsificable) sigue pudiendo bloquear.
- Un dispositivo nuevo del administrador sigue expuesto mientras dure el ataque.
- Usuarios de clínica conservan el mismo riesgo; la alternativa 5 propuesta es sólo para admin.
- Presupuesto de 100 evaluaciones por cuenta hasta resolver H06-D4.
- La topología real de IP en producción no está verificada.
- La evidencia es local, en memoria y con dependencias sintéticas.

## 13. Validaciones

| Gate | Estado |
| --- | --- |
| Test de evidencia H-06 | PASSED (21/21, 3 corridas) |
| Typecheck del test de evidencia (`tsc`, config temporal) | PASSED |
| Tests existentes de rate limit (5 archivos) | PASSED (66/66) |
| `git diff --no-index --check` de los dos archivos nuevos y `git diff --check` | PASSED |
| `pnpm test` completo, build, frontend | NOT_RUN (sin cambios productivos) |
| PostgreSQL, staging, producción | NOT_RUN |

Tests existentes ejecutados: `test/security/security-ip-independent-ceilings.test.ts`,
`test/security/security-rate-limit-fail-closed.test.ts`,
`test/integration/adapters/controllers/login-rate-limit-reset-on-success.test.ts`,
`test/unit/infrastructure/login-rate-limit.test.ts`, `test/unit/domain/rate-limit-store.test.ts`.

El test de evidencia y este documento son scopes distintos (test y docs); el informe se versiona solo.

## 14. Implementación de H06-1

Autorizada por Nico el 2026-12-10, en la rama `fix/h06-login-ceiling-accepted-attempts`. Las §§1–13
describen la base `23d93210`; la evidencia de §4 reproduce el defecto sólo sobre esa base.

- El tope por identificador se cobra únicamente si el intento no excedió el límite por IP.
- Los tokens particulares usan un espacio de claves propio.
- Ajuste respecto de §8.2: el login unificado también evalúa tokens particulares (cuando
  `identifier` es igual a `password`). Separar sólo la ruta particular habría duplicado el
  presupuesto por token (50 → 100). Como ese payload también puede ser una cuenta, cobra ambos
  espacios (corrección posterior a la revisión de la PR, commit `9221aece`).
- El reset operativo cubre ambos espacios.

Sin cambios: el tope sigue siendo 50 por identificador e independiente de IP. **H-06 queda mitigado,
no cerrado**: con 5 o más IP el bloqueo sigue siendo posible, y usuario y email siguen siendo cupos
separados. El escenario L (IP compartida) tampoco cambia. Requiere H06-D2.

| Gate (H06-1) | Estado |
| --- | --- |
| `security-ip-independent-ceilings.test.ts` | PASSED (17/17; los casos nuevos fallaron antes del cambio) |
| `pnpm typecheck`, `typecheck:test`, `build`, `security:public-surface` | PASSED |
| `pnpm test` | FAILED: 6130 pasan, 1 omitido, 11 suites PostgreSQL sin base aislada local |
| 11 suites PostgreSQL, incluida `login-rate-limit-reset-postgres.test.ts` | BLOCKED localmente; las cubre Backend CI |
| Evidencia de §4 sobre el código corregido | 13 pasan y 8 fallan, como se esperaba: agotaban el tope desde una sola IP |

H06-1 se fusionó en `main` como `3bb5056c` (PR #2058).
