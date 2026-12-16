# H-06-D2 — Revisión de seguridad y diseño de la cookie de dispositivo administrativo

Fecha: 2026-12-11. Estado: **`H-06-D2 AUDITORÍA COMPLETADA — DECISIÓN DE DISEÑO PENDIENTE DE NICO`**.

**Actualización:** Nico aprobó D2 con condiciones; las correcciones están en §14. Las secciones 1–13
describen el estado auditado, previo a ellas.

Informe local, sin commit. El repositorio es público: no publicarlo mientras los hallazgos F1–F3 sigan
abiertos.

**Independencia:** la implementación auditada y esta revisión las hizo el mismo agente. No sustituye
una revisión por un tercero.

## 1. Resumen ejecutivo

**Recomendación: D2 APPROVED WITH CONDITIONS.** La corrección del contador por cuenta e IP funciona. La
cookie de dispositivo cumple su propósito y no permite autenticar sin contraseña, pero la implementación
actual **no debe fusionarse como está**.

| Id | Gravedad | Hallazgo |
| --- | --- | --- |
| F1 | Media | Regresión: con la cookie admin presente, una cuenta de clínica con el mismo identificador no puede entrar por el login unificado |
| F2 | Media | Cada login admin emite un cupo independiente y los anteriores siguen vivos: el límite por IP y el tope dejan de acotar a quien tenga cookies |
| F3 | Media | Cambiar la contraseña durante un ataque deja al admin sin reconocimiento y bloqueado en su siguiente login |
| F4 | Baja | La documentación H-06 afirma que la respuesta no revela el reconocimiento; no es cierto |
| F5 | Baja | El logout no revoca el dispositivo; en un equipo compartido queda hasta 30 días |
| F6 | Baja | Sin prefijo de nombre de cookie: una cookie homónima previa anula el beneficio |
| F7 | Baja | Los contadores de dispositivo se guardan sin metadata: no se pueden listar ni reiniciar |
| F8 | Info | `Path=/api` envía la cookie a todas las APIs, aunque sólo la usan dos rutas |
| F9 | Info | Una cookie con forma válida provoca una lectura de `admin_users` antes del rate limit |

No se halló bypass de autenticación ni falsificación de cookie.

## 2. Estado de Git

| Ítem | Valor |
| --- | --- |
| Rama | `fix/security-admin-distributed-lockout` |
| HEAD, `main`, `origin/main` | `3bb5056c5cabac30b994e8eba511fc375ce5fc7b` (referencias locales; sin `fetch` en esta fase) |
| Cambios | 12 modificados, 4 sin trackear antes de este informe, index vacío |
| Stashes | 5, preservados |
| PR #2059 / #2060 | Abiertas, heads `68f4a4c7` / `576ccdb0` (lectura) |

## 3. Causa raíz

El límite por IP se contaba por puerta de login (admin, unificado, clínica) y el tope de 50 por cuenta
es común. Una IP aportaba hasta 30. Además, un tope por identificador siempre puede agotarlo un tercero
con suficientes orígenes: el contador por cuenta e IP corrige lo primero, no lo segundo.

## 4. Auditoría de implementación

### 4.1. Flujo y contadores

| Paso | Sin cookie reconocida | Con cookie reconocida |
| --- | --- | --- |
| 1 | `login:v2:<puerta>:<id>:ip:<ip>` (10) | `login-device:v1:<nonce>` (10) |
| 2 | `login-source:v2:<espacio>:<id>:ip:<ip>` (10) | — |
| 3 | `login-ceiling[-token]:v2:<id>` (50) | — |
| 4 | Verificación de contraseña | Verificación de contraseña (unificado: sólo cuenta admin) |
| Acierto | Reinicia 1 y 2 | Reinicia 1 |

Ventana fija de 15 minutos. El login particular no evalúa la cookie.

### 4.2. Verificaciones solicitadas

| | Pregunta | Resultado | Evidencia |
| --- | --- | --- | --- |
| A | Una IP no consume presupuesto de otras | **Cumple sin cookie; con salvedad con cookie** (F2) | Tests; sonda: 40 verificaciones desde 1 IP con 3 cookies |
| B | Las puertas comparten límites | Cumple | Tests de 1–4 IP y de clínica y particular |
| C | El dispositivo recibe sólo lo previsto | **No cumple del todo** (F1) | Sonda de colisión |
| D | La cookie no sustituye contraseña ni MFA | Cumple para contraseña; MFA no existe aún | Test; código |
| E | Sin bypass por manipulación | Cumple | Falsa, alterada, vencida, otro admin, tras cambio de contraseña: camino estricto |
| F | Recuperación sin reset arbitrario | Cumple | No hay endpoint de reset; el script exige acceso a DB |
| G | Fallo del store sin degradación insegura | Cumple | Sonda: 503 y cero verificaciones, también con cookie |
| H | Múltiples instancias | Cumple por diseño; **no verificado en PostgreSQL** | Test con store en memoria compartido; `consume` es un upsert atómico (lectura) |

El fallo al leer `admin_users` para validar la cookie cae al camino estricto (inferido del código).

### 4.3. F1 — Colisión de identificador en el login unificado

Si la cookie es válida para el identificador escrito, sólo se prueba la cuenta admin
(`server/routes/auth.fastify.ts`). Una cuenta de clínica con ese mismo usuario o email, con su
contraseña correcta, recibe **200 sin la cookie y 401 con ella**. No hay salida desde la interfaz: el
logout no borra la cookie. Requiere identificador compartido y el mismo navegador, un caso plausible si
el administrador también tiene una cuenta de clínica con su email.

La misma colisión permite que un login de clínica correcto reinicie los contadores por IP del
identificador compartido (el tope global no se reinicia).

Corrección sugerida: si la cuenta admin no coincide, no probar otras cuentas sin cobrar antes el camino
estricto; o limitar la cookie a la puerta admin dedicada.

## 5. Análisis criptográfico

Formato: `v1.<vencimiento>.<nonce>.<mac>`.

| Aspecto | Evaluación |
| --- | --- |
| Entropía | Nonce de 16 bytes de `randomBytes` (128 bits). Suficiente |
| Integridad | HMAC-SHA-256 completo, comparación en tiempo constante, longitud verificada |
| Alcance del MAC | Versión, vencimiento, nonce, `admin.id` y `passwordHash`. El hash no viaja en la cookie |
| Clave | HKDF-SHA-256 desde `SUPABASE_SERVICE_ROLE_KEY`, con contexto propio. Aceptable; acopla la rotación del service key a la revocación de dispositivos. Quien tenga sólo la clave o sólo la DB no puede fabricar cookies |
| Almacenamiento servidor | Ninguno. El nonce no se guarda en claro; la clave del contador se hashea en el store persistente |
| Atributos | `HttpOnly`, `SameSite=Strict`, `Secure` si `cookieSecure`, `Path=/api`, sin `Domain` (host-only), `Max-Age` 30 días |
| Prefijo | Sin `__Secure-`/`__Host-`. Con una cookie homónima delante, se lee esa y se pierde el reconocimiento (sonda: 429). Es degradación, no bypass |

`HttpOnly` evita la lectura por script, no el uso: un XSS en el origen puede enviar intentos con la cookie,
y el acceso físico o malware puede copiarla.

## 6. Ciclo de vida

| Evento | Comportamiento actual | Evaluación |
| --- | --- | --- |
| Emisión | En cada login admin correcto, nonce nuevo | F2 |
| Rotación | Las anteriores no se invalidan | F2 |
| Expiración | Dentro del MAC, validada en servidor | Correcta |
| Logout | No la toca (verificado también en navegador) | Ver abajo |
| Cambio de contraseña | Invalida todas; **no emite una nueva** | F3 |
| Admin eliminado | Deja de validar | Correcto |
| Admin deshabilitado | No existe el estado hoy | Condición para PR-SEC-19 |
| Cookie robada | Hasta 10 intentos extra por ventana y por cookie; sigue haciendo falta la contraseña | F2 |
| Dispositivo perdido | Sólo revocable cambiando la contraseña o rotando el service key | Aceptable con un solo admin |

**Logout:** conviene conservar la cookie. Su utilidad es reconocer al dispositivo precisamente cuando no
hay sesión; borrarla devolvería al admin al camino bloqueable tras cada salida. Para equipos compartidos
puede agregarse una acción explícita «olvidar este dispositivo».

**30 días:** adecuado si cada login renueva el plazo (hoy lo hace) y se corrige F2. Quien entre menos de
una vez por mes pierde el reconocimiento.

**F2, detalle:** con K cookies válidas, una IP obtiene `10 + 10·K` verificaciones por ventana y el máximo
global pasa de 50 a `50 + 10·K`; K crece con cada login durante 30 días. Corrección sugerida: conservar el
nonce al reemitir sobre una cookie válida y añadir un tope agregado de dispositivo por admin.

**F3, detalle:** el cambio de contraseña mantiene la sesión actual pero invalida su cookie. Es justo la
respuesta esperable a un incidente. Corrección sugerida: reemitir la cookie en esa respuesta.

**F4, detalle:** con el tope agotado, el dispositivo reconocido recibe 401 con
`RateLimit-Remaining: 9` y el desconocido 429 con `0`. Sólo lo observa quien ya tiene la cookie; el
impacto es bajo, pero la frase de la documentación debe corregirse.

## 7. Pruebas adversariales

| # | Escenario | Estado | Resultado |
| --- | --- | --- | --- |
| 1 | Dos IP | Test del repo, ejecutado | Admin no se bloquea |
| 2 | Cinco IP | Test, ejecutado | Nuevo 429, conocido entra |
| 3 | Dispositivo conocido | Test, ejecutado | Entra |
| 4 | Dispositivo nuevo | Test, ejecutado | Bloqueado con 5 IP o más |
| 5 | Cookie robada | Test (cupo de 10) y sonda (100 IP: 10×401, 90×429) | Acotada **por cookie** |
| 6 | Cookie manipulada | Test, ejecutado | Camino estricto |
| 7 | Cookie expirada | Test y sonda en el límite exacto | Camino estricto |
| 8 | Cookie revocada | Sólo por cambio de contraseña | No hay revocación individual |
| 9 | Cambio de contraseña | Test y sonda durante ataque | Revoca; bloquea (F3) |
| 10 | Logout | **Sólo sonda** | Cookie sigue válida |
| 11 | Dos dispositivos legítimos | **Sólo sonda** | Ambos entran |
| 12 | Tope agotado | Test, ejecutado | Como 2 |
| 13 | Concurrencia | Test (40 IP, sin cookie) y sonda (con cookie) | Exacto |
| 14 | Múltiples instancias | Test con memoria compartida | **PostgreSQL no ejecutado** |

Faltan en el repositorio: logout, dos dispositivos, colisión de identificador, acumulación de cookies,
store caído con cookie y concurrencia con cookie.

Usuario y email siguen siendo topes separados: sonda, 100 verificaciones por ventana para una cuenta.

### 7.1. Ejecuciones

| Ejecución | Resultado |
| --- | --- |
| Suites de rate limit, controlador H-06, script de reset y contrato de cookies, en el árbol de trabajo | 119/119 |
| Suite completa en copia con los archivos nuevos versionados | 6141 pasan, 19 fallan, 1 omitido; mismos fallos que `main` sin cambios (11 PostgreSQL, 8 PR governance) |
| Sondas temporales fuera del repositorio | Ejecutadas; copia en el scratchpad de la sesión (`zz-d2-probe.test.ts.txt`), no durable |

Sondas reproducibles sobre el arnés del test H-06: colisión (usuario de clínica con el identificador
admin y contraseña propia); tres logins encadenados y 30 intentos por cookie desde una IP; cambio de
`passwordHash` tras agotar el tope; logout con sesión válida.

No ejecutado: PostgreSQL, staging, producción, build de frontend, `typecheck` y lint (el código no cambió
desde la validación anterior, verificado por hash).

## 8. Proxy Next

Prueba local aislada: Fastify con las tres rutas reales, store en memoria y datos sintéticos en modo
producción; `next dev` sobre una copia del frontend de `HEAD` con el rewrite real; navegador integrado.

| Comprobación | Resultado |
| --- | --- |
| Dos `Set-Cookie` a través del rewrite | Llegan separadas, con los mismos atributos que desde el backend |
| Login unificado admin | Dos cabeceras |
| Respuesta de error (401) | Sin `Set-Cookie` |
| Logout | Sólo borra `admin_session_id` |
| Navegador | Guarda ambas, ninguna visible a `document.cookie`; tras logout sólo envía `admin_device_id` |
| Alcance | La cookie viaja también a `/api/auth/login` de clínica |

El navegador llama siempre a su mismo origen (`resolveApiBaseUrlForRuntime`), así que `SameSite=Strict` y
la cookie host-only son coherentes. **No verificado:** build de producción (`next start`), dominio
público, HTTPS real y la plataforma de despliegue.

## 9. Compatibilidad con SEC-10

Se conservan el límite por IP, el tope por identificador sin reinicio, los espacios separados y el 503
ante fallo del store, **para quien no tiene cookie**. Con cookie, el intento no cobra ni IP ni tope: es
una excepción deliberada que hoy no está acotada en agregado (F2). Con F2 corregido queda acotada.

## 10. Compatibilidad con SEC-13 (PR-SEC-19)

La cookie no se consulta en enrolamiento, sesiones, revocación ni recuperación, y no sustituye WebAuthn.
No hay dependencia circular mientras los límites del segundo factor no la usen. Hoy se emite al validar la
contraseña, porque no existe segundo factor.

Ajustes recomendados al ADR (no modificado):

1. §4.2: emitir `admin_device_id` sólo junto con `admin_session_id` verificada con MFA; nunca en la rama
   pre-auth.
2. §4.4: aclarar que la cookie no es «recordar este dispositivo»: sólo elige un contador.
3. §4.10: los cupos de desafío, segundo factor y recuperación ignoran la cookie.
4. Recuperación y break-glass deben invalidar dispositivos: hoy sólo lo hace un cambio de contraseña.
5. §5: una cuenta deshabilitada no debe validar su cookie.

## 11. Comparación D1 / D2 / D3

- **D1:** contador por cuenta e IP, sin cookie.
- **D2:** D1 más dispositivo reconocido con cupo propio.
- **D3:** sin reconocimiento persistente; después de MFA, relajar el tope duro de la etapa de contraseña
  del admin (alerta y límite por IP) y limitar por cuenta el segundo factor.

| Criterio | D1 | D2 con condiciones | D3 |
| --- | --- | --- | --- |
| Seguridad | La mayor hoy: sin credencial nueva | Una credencial más, de poco poder | Buena sólo con MFA; antes, debilita la fuerza bruta |
| Disponibilidad del admin | Bloqueable con 5 IP | Protegida en dispositivos conocidos | Protegida en cualquier dispositivo, con MFA |
| Ataque distribuido | Tope intacto, bloqueo indefinido posible | Tope intacto más cupo acotado | Contraseña expuesta a más intentos |
| Complejidad | Baja | Media | Alta; depende de PR-SEC-19 completo |
| Experiencia | Sin cambios hasta el bloqueo | Transparente; falla en equipo nuevo | Transparente |
| MFA | Neutral | Compatible con §10 | Requiere MFA |
| Riesgo operacional | Bajo | Estado por navegador; depende del service key | Ventana de transición delicada |
| Recuperación | Reset con acceso a DB, repetible mientras dure el ataque | Igual para equipo nuevo | Depende de la recuperación MFA |

## 12. Riesgos residuales

Persisten aun con las condiciones cumplidas: dispositivo nuevo bloqueable durante un ataque desde 5 o más
IP; ningún dispositivo es conocido hasta su primer login posterior al despliegue; cuentas de clínica sin
protección equivalente; topes separados por usuario y email; PostgreSQL y despliegue real sin verificar.

## 13. Recomendación final

**D2 APPROVED WITH CONDITIONS.** La aprobación de producto es exclusivamente de Nico.

Antes de fusionar:

1. Corregir F1.
2. Corregir F2: nonce estable por dispositivo y tope agregado por admin.
3. Corregir F3.
4. Corregir la afirmación de F4 y documentar F5–F7.
5. Agregar los tests faltantes de §7.
6. Ejecutar las suites PostgreSQL sobre una base aislada.

Antes de desplegar: comprobar las dos cabeceras con build de producción en un entorno autorizado.

Antes de exigir MFA: aplicar §10 en el ADR.

Si Nico no aprueba D2 o sus condiciones, **D1 es aceptable como entrega intermedia**: cierra el caso de
dos IP sin credencial nueva, pero H-06 queda abierto.

| Control | Estado |
| --- | --- |
| H-06 | **Abierto**: decisión pendiente y F1–F3 sin corregir |
| SEC-10 | Compatible; con la salvedad de F2 en D2 |
| SEC-13 | Sin cambios; ADR en PR #2059 abierta, con ajustes pendientes |

## 14. Correcciones aplicadas (2026-12-11)

| Id | Corrección | Evidencia |
| --- | --- | --- |
| F1 | Otras cuentas se prueban sólo tras cobrar el camino estricto; su acierto no reinicia el cupo de dispositivo | Dos tests |
| F2 | Nonce estable al reemitir y tope agregado de 30 por admin; cupo agotado = camino estricto | Tres tests |
| F3 | El cambio de contraseña reemite la cookie del dispositivo reconocido | Un test |
| F4 | Documentación H-06 corregida | — |
| F5–F9 | Documentados como residuales; F5 queda por decisión de diseño | Test de logout |

El cupo de dispositivo agotado ya no responde 429 por sí mismo: se degrada al camino estricto.

Validación: 142/142 dirigidos; suite completa 6149 pasan, 19 fallan (los mismos que `main`), 1 omitido;
`typecheck`, `typecheck:test`, ESLint (una advertencia previa), build backend, `security:public-surface` y
`git diff --check` en PASSED. Antes de corregir fallaban los casos nuevos.

Siguen pendientes: suites PostgreSQL sobre base aislada, verificación con build de producción de Next en un
entorno autorizado y los ajustes al ADR de §10. No hubo una segunda revisión independiente.
