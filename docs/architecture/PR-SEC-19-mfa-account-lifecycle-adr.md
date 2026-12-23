# ADR PR-SEC-19 — MFA administrativo y ciclo de vida de cuentas (SEC-13)

## Estado

**Accepted** — D1 a D6 están decididas (WebAuthn) y Nico confirmó D7 a D11 el 2026-12-21 con las
recomendaciones de §15. Aceptar el ADR no autoriza despliegues ni cambios sobre una base real.

**Implementación (actualizado 2026-12-23):** 19b a 19n, D7 y D11 están en `main`. Este ADR no registra
evidencia atribuible a un deploy; el estado de las bases consultadas está en §11.4 de la
[auditoría](../audit/SEGURIDAD_DRIVE_REA_VETNEB_2026-11-10.md). Estado de las decisiones confirmadas:

| Decisión | Valor | Dónde |
| --- | --- | --- |
| D7 | Sesión admin de 8 h como máximo | Implementada (#2105): `min(SESSION_TTL_HOURS, 8)`; clínica y particular sin cambios |
| D8 | Perfil y buscador públicos ocultos, altas de informes bloqueadas; tokens de particulares y enlaces públicos se mantienen **salvo `security_incident`** | `docs/implementation/PR-SEC-19k-*` y `PR-SEC-19l-*` |
| D9 | Se puede deshabilitar al último `clinic_owner`, sólo por admin, con aviso | `docs/implementation/PR-SEC-19i-2-*` |
| D10 | La auditoría bloquea la operación (misma transacción) | `docs/implementation/PR-SEC-19i-2-*` |
| D11 | Aviso informativo de cambios de factores por el email ya configurado | Implementada (#2108); el break-glass por script no avisa |

Cambiar cualquiera de esos valores es un PR propio. Para operar y desplegar: `docs/ops/ACCOUNT_DISABLE_RUNBOOK.md` y
`docs/ops/SEC13_ROLLOUT_CHECKLIST.md`.

## Fecha

2026-12-10

Actualización 2026-12-11: H06-1 se fusionó en `3bb5056c` (PR #2058). H-06 queda mitigado, no cerrado;
las menciones a H-06 de este ADR describen la base auditada. Detalle en el
[informe H-06](../audit/H-06-admin-login-identifier-ceiling-analysis.md).

## 0. Estado base y scope

| Ítem | Valor |
| --- | --- |
| Base auditada | `main` = `origin/main` = `23d93210c00559f0fcf1356f950354c0e9ca9ab7` (PR #2057) |
| Rama de trabajo | `docs/pr-sec-19-mfa-account-lifecycle-adr` (local, durante la auditoría) |
| Riesgo | R0 (auditoría) + R1 (este documento) |
| Incluido | Auditoría estática, amenazas, diseño, plan de PR |
| Excluido | Código, schema, migraciones, auth, cookies, frontend, dependencias, configuración, DB, producción, Render, GitHub |
| Evidencia | Sólo lectura de código. **Ninguna observación runtime.** |

## 1. Contexto y problema

SEC-13 (P2, `docs/audit/AUDITORIA_SEGURIDAD_CAJA_BLANCA_ROADMAP_2026-11-11.md`): administración sin
MFA, sin timeout de inactividad (TTL sin cota) y sin estado «deshabilitado» para `admin_users`,
`clinic_users` ni `clinics`.

La superficie admin controla todas las clínicas, informes, tokens, sesiones y el borrado definitivo
de tenants. Hoy una contraseña filtrada o phisheada es suficiente para tomarla, y la única forma de
dar de baja un acceso es borrarlo.

### 1.1. Estado real de SEC-13

| Componente | Estado | Evidencia |
| --- | --- | --- |
| Inactividad admin | **Implementado** (PR-SEC-09): 30 min por defecto, 5–1440, fail-closed | `server/lib/session-expiry.ts`, `server/lib/fastify-admin-auth.ts` |
| Cota de TTL absoluto | **Implementado** (PR-SEC-09): `SESSION_TTL_HOURS` <= 24 | `server/lib/env.ts` |
| MFA administrativo | **Pendiente** | No existe tabla, endpoint ni evento |
| Cuentas deshabilitadas | **Pendiente** | `drizzle/schema.ts`: sin columnas de estado en las tres tablas |

### 1.2. Controles ya implementados (no se duplican)

- Argon2id para contraseñas; token de sesión de 256 bits, persistido sólo como SHA-256.
- Cookies separadas `admin_session_id` / `app_session_id`, `HttpOnly`, `SameSite=Lax`, `Secure` en
  producción (PR #2054).
- Expiración fail-closed (`expiresAt` nulo = vencida) e inactividad admin.
- Rate limit de login por identificador+IP (10/15 min) y tope por identificador sin IP (50/15 min);
  store persistente; fallo del store = 503.
- Cambio de contraseña (admin y clínica) revoca las demás sesiones en la misma sentencia; el reseteo
  de credencial de clínica por admin revoca todas.
- Revocación administrativa de una sesión individual, con bloqueo de auto-revocación y evento
  `auth.session.revoked`.
- Auditoría de login/logout (PR-SEC-13 de implementación) y registro de fallos en
  `login_failed_attempts`.
- Filtro de origen en métodos mutantes.

### 1.3. Hallazgos pendientes

| ID | Severidad | Hallazgo | Evidencia |
| --- | --- | --- | --- |
| H-01 | Alta | Un solo factor para administración | `server/routes/admin-auth.fastify.ts` (`/login`) |
| H-02 | Alta | **Existen dos caminos de login admin**: `/api/admin/auth/login` y el unificado `/api/auth/login` (`authenticateAdminCandidate`) crea sesión admin. MFA aplicado sólo al primero sería eludible | `server/routes/auth.fastify.ts` |
| H-03 | Media | Sin deshabilitación lógica: la baja exige borrar; el borrado deja en `NULL` el actor/target del `audit_log` | `drizzle/schema.ts` (`onDelete: "set null"`) |
| H-04 | Media | No se encontró en el repositorio ningún camino para crear, dar de baja o recuperar un `admin_users` fuera de tests: la recuperación depende hoy de acceso directo a la DB | búsqueda en `server/` y `scripts/` |
| H-05 | Media | Los fallos del login unificado se registran siempre con `surface: "clinic"`: un ataque contra la cuenta admin por esa vía no aparece como admin en las alertas | `server/routes/auth.fastify.ts` (`recordFailedLoginAttempt`) |
| H-06 | Media | El tope por identificador (50/15 min, independiente de IP, no se reinicia con éxito) permite bloquear el login del único administrador a quien conozca su usuario. Usuario y email cuentan como identificadores separados | `server/lib/login-rate-limit.ts` |
| H-07 | Media | No hay reautenticación (step-up) para acciones destructivas: con una sesión admin robada se puede borrar una clínica o resetear credenciales | `server/routes/admin-clinics.fastify.ts`, `admin-users-roles.fastify.ts` |
| H-08 | Baja | Usuario inexistente responde sin ejecutar Argon2: diferencia de tiempo observable (enumeración) | ambas rutas de login |

H-05, H-06 y H-08 no forman parte de SEC-13: se reportan para tratarlos aparte (H-05 conviene
resolverlo dentro del PR backend porque toca el mismo flujo).

## 2. Opciones MFA evaluadas

| Criterio | A. TOTP (RFC 6238) | B. WebAuthn/FIDO2 (llave de seguridad) | C. Passkeys (sincronizables) | D. Híbrida (WebAuthn + TOTP) |
| --- | --- | --- | --- | --- |
| Resistencia a phishing | **No**: el código se puede retransmitir en tiempo real | Sí: ligada al origen | Sí: ligada al origen | La del factor más débil admitido |
| Secreto en servidor | Compartido; debe cifrarse y gestionar clave | Sólo clave pública | Sólo clave pública | Ambos |
| Replay | Requiere guardar el último time-step aceptado | Challenge de un solo uso + contador | Challenge de un solo uso; contador suele ser 0 | Ambos controles |
| Enrolamiento | QR (el secreto es copiable) | Ceremonia con el dispositivo | Ceremonia; muy usable | Dos flujos |
| Pérdida de dispositivo | Códigos de recuperación | Segunda llave o códigos | La sincronización la mitiga; el riesgo pasa a la cuenta del proveedor | Más vías, más superficie |
| Costo | Ninguno | Hardware (2 llaves por admin) | Ninguno con teléfono/PC actuales | Ninguno a medio |
| Dependencias | Posible sin dependencias (`node:crypto`) | Requiere librería de verificación (R2) | Igual que B | Igual que B |
| Complejidad | Baja | Media | Media | Alta |

Referencias: [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html) exige ofrecer una
opción resistente a phishing en AAL2 y admite
[autenticadores sincronizables](https://pages.nist.gov/800-63-4/sp800-63b/syncable) hasta AAL2; las
salidas de un solo uso tipeadas no se consideran resistentes a phishing. Este ADR **no** declara
conformidad con ninguna norma.

C no es un protocolo distinto de B: una passkey es una credencial WebAuthn. La elección real es qué
autenticadores se aceptan y si se admite además un factor phisheable.

## 3. Recomendación técnica

**WebAuthn como único segundo factor**, aceptando passkeys sincronizables y llaves de seguridad,
con `userVerification: "required"`, **mínimo dos autenticadores registrados por administrador**,
códigos de recuperación offline y un procedimiento break-glass fuera de HTTP.

Motivos: resiste phishing (la amenaza dominante para un portal con un administrador), no obliga a
custodiar secretos compartidos ni una clave de cifrado nueva, y con dos autenticadores el lockout es
improbable sin introducir una vía débil.

**Condición:** si Nico no puede garantizar dos autenticadores compatibles, la alternativa es A
(TOTP) como solución transitoria, sabiendo que no protege contra phishing en tiempo real.

### Alternativas descartadas

| Alternativa | Motivo |
| --- | --- |
| TOTP como primario | Phisheable; agrega secreto compartido y gestión de clave |
| Híbrida con TOTP de respaldo | El atacante elige el factor débil: anula la resistencia a phishing |
| Código por email | El email pasa a ser la cuenta real; depende de SMTP/Gmail API |
| SMS | SIM swap, costo y proveedor nuevo |
| Preguntas secretas | Adivinables |
| Recuperación por endpoint HTTP o por email | Camino alternativo de compromiso |
| Variable de entorno «desactivar MFA» | Bypass global permanente |
| Proveedor de identidad externo | Cambio estructural de autenticación; desproporcionado hoy |

## 4. Diseño propuesto

### 4.1. Límites de confianza

```mermaid
flowchart LR
  subgraph NoConfiable[No confiable]
    B[Navegador]
    A[Autenticador del usuario]
  end
  subgraph Backend[Backend Fastify - confiable]
    L[Login: admin y unificado]
    M[Servicio MFA]
    R[Resolvedor de sesión admin]
  end
  DB[(PostgreSQL)]
  OP[Operador con acceso a DB - fuera de HTTP]
  A <--> B
  B -->|Next rewrite same-origin| L
  L --> M
  B --> R
  M --> DB
  R --> DB
  OP -->|break-glass| DB
```

El navegador nunca decide el `adminUserId`, el propósito del challenge, el RP ID ni si MFA es
requerido.

### 4.2. Login y verificación del segundo factor

```mermaid
sequenceDiagram
  participant U as Admin
  participant S as Servidor
  participant D as DB
  U->>S: POST login (usuario, contraseña)
  S->>D: valida cuenta activa y contraseña
  alt sin credencial MFA y MFA no obligatorio
    S->>D: crea admin_session
    S-->>U: Set-Cookie admin_session_id
  else MFA requerido
    S->>D: crea desafío pre-auth (5 min, un solo uso)
    S-->>U: mfaRequired + cookie pre-auth (sin sesión admin)
    U->>S: POST mfa/options
    S-->>U: challenge, rpId, credenciales permitidas
    U->>S: POST mfa/verify (assertion)
    S->>D: consume desafío (atómico) y valida origen, rpId, firma, UV, contador
    S->>D: crea admin_session con mfa_verified_at (token nuevo)
    S-->>U: Set-Cookie admin_session_id, borra pre-auth
  end
```

Reglas:

- El estado pre-auth vive en **tabla propia**, nunca como `admin_sessions` con una marca: cualquier
  consulta que olvidara la marca sería un bypass.
- Cookie pre-auth propuesta: `HttpOnly`, `Secure`, `SameSite=Strict`, `Path` acotado, sin valor en
  ninguna ruta admin.
- En el login unificado, contraseña admin correcta con MFA requerido **termina** la resolución: no se
  prueban los candidatos clínica ni particular.
- `mfaRequired` sólo se revela después de validar la contraseña.
- El éxito del paso 1 no reinicia el contador del segundo factor.

### 4.3. Enrolamiento

```mermaid
flowchart TD
  S[Sesión admin vigente] --> P[Reautenticar contraseña]
  P --> E{Ya tiene credencial}
  E -->|Sí| V[Step-up con credencial existente]
  E -->|No| F{MFA ya obligatorio}
  F -->|No| C
  F -->|Sí| O[Código de enrolamiento de un solo uso emitido por operador]
  V --> C[Ceremonia de registro WebAuthn]
  O --> C
  C --> T{Segunda credencial registrada}
  T -->|No| W[Aviso persistente: falta respaldo]
  W --> C
  T -->|Sí| K[Mostrar códigos de recuperación una sola vez]
```

El riesgo principal es que quien robó la contraseña de una cuenta sin MFA enrole su propio
autenticador. Por eso: enrolar a todos los administradores en la ventana opcional y, después, exigir
código emitido fuera de banda. Cada alta se audita y se notifica.

### 4.4. Recuperación

En orden de preferencia:

1. Segunda credencial registrada.
2. Código de recuperación: 10 códigos aleatorios (>= 128 bits), de un solo uso, guardados sólo como
   digest. Exige además la contraseña. **No otorga sesión admin completa**: sólo un estado restringido
   que permite registrar un autenticador nuevo. Al completarse: revoca todas las sesiones y
   credenciales perdidas, regenera códigos, audita y notifica.
3. Break-glass: script offline ejecutado por el operador con credenciales de DB (R3, [MANUAL-NICO],
   target y entorno explícitos). Revoca sesiones, anula credenciales, emite código de enrolamiento y
   deja evento `auth.admin.mfa.break_glass`. No expone endpoint ni permite saltar la contraseña.

No existe «recordar este dispositivo» en la primera versión.

### 4.5. Revocación y rotación

- Rotar = registrar la nueva y revocar la anterior (`revoked_at`; no se borra).
- No se puede revocar la última credencial activa con MFA obligatorio.
- Revocar una credencial revoca las sesiones creadas con ella y los desafíos pendientes.
- Cambiar contraseña, revocar o regenerar códigos exige step-up.

### 4.6. Modelo de datos propuesto

Migración aditiva futura (siguiente número disponible, hoy `0033`).

| Tabla | Columnas principales |
| --- | --- |
| `admin_mfa_credentials` | `id`, `admin_user_id` FK, `credential_id` único, `public_key`, `sign_count`, `transports`, `backup_eligible`, `backup_state`, `label`, `created_at`, `last_used_at`, `revoked_at` |
| `admin_mfa_recovery_codes` | `id`, `admin_user_id` FK, `code_digest` único, `batch_id`, `created_at`, `used_at` |
| `admin_auth_challenges` | `id`, `token_digest` único, `admin_user_id` FK, `purpose` (`login`, `register`, `step_up`, `recovery`, `operator_enrollment`), `challenge`, `session_id` nullable, `attempts`, `expires_at`, `consumed_at` |
| `admin_sessions` (nuevas) | `mfa_verified_at` nullable, `mfa_credential_id` nullable, `step_up_at` nullable |
| `admin_users`, `clinic_users`, `clinics` (nuevas) | `disabled_at` nullable, `disabled_by_admin_user_id` FK `set null`, `disabled_reason_code` nullable |

Si se eligiera TOTP: secreto cifrado con AES-256-GCM (`node:crypto`), AAD = id de admin y de
credencial, `key_id` para rotación, clave en variable de entorno nueva validada al arranque, y último
time-step aceptado para impedir replay.

Configuración nueva (WebAuthn): RP ID y lista exacta de orígenes, validados al arranque en
producción. Candidato: RP ID `vetneb.com.ar`, origen `https://vetneb.com.ar`. Cambiar el dominio
invalida las credenciales; cada entorno no productivo necesita las suyas. Un RP ID de dominio raíz
confía en los subdominios: la comparación exacta de origen es obligatoria.

### 4.7. Servicios y módulos afectados

| Módulo | Cambio |
| --- | --- |
| `server/features/admin-mfa/` (nuevo) | domain, application, infrastructure, siguiendo el patrón de features |
| `server/routes/admin-auth.fastify.ts` | login en dos pasos y rutas MFA |
| `server/routes/auth.fastify.ts` | misma decisión MFA vía **un único caso de uso compartido** |
| `server/lib/fastify-admin-auth.ts` | exigir cuenta activa y, si corresponde, `mfa_verified_at` |
| `server/lib/fastify-clinic-auth.ts` | exigir usuario y clínica activos |
| `server/db.ts` | consultas de sesión que filtran cuentas deshabilitadas |
| `server/lib/audit.ts`, `drizzle/schema.ts` | eventos y tipos |
| Frontend login y dashboard admin | paso MFA, enrolamiento, gestión |

La auditoría estática muestra que las rutas admin autentican a través de `authenticateFastifyAdmin` /
`getRequestAdminAuthContext`. El PR backend debe fijarlo con un guard de arquitectura.

### 4.8. Endpoints a incorporar

Bajo `/api/admin/auth`, todos con filtro de origen estricto (rechazar ausencia de
`Origin`/`Referer`), `no-store` y errores genéricos.

| Método y ruta | Requiere |
| --- | --- |
| `POST /mfa/login/options`, `POST /mfa/login/verify` | desafío pre-auth |
| `POST /mfa/recovery` | desafío pre-auth |
| `GET /mfa/credentials` | sesión admin |
| `POST /mfa/credentials/options`, `POST /mfa/credentials/verify` | sesión + contraseña/step-up, o estado de recuperación |
| `POST /mfa/credentials/:id/revoke` | sesión + step-up |
| `POST /mfa/recovery-codes` | sesión + step-up |
| `POST /step-up/options`, `POST /step-up/verify` | sesión admin |
| `POST /sessions/revoke-all` | sesión + step-up |

Para cuentas: `POST .../disable` y `POST .../enable` sobre `/api/admin/users-roles` (usuarios) y
`/api/admin/clinics/:clinicId`, con sesión + step-up y motivo obligatorio.

### 4.9. Eventos de auditoría

`auth.admin.mfa.enrolled`, `.revoked`, `.verified`, `.failed`, `.recovery_used`,
`.recovery_regenerated`, `.break_glass`; `auth.admin.step_up.succeeded`;
`admin_user.disabled` / `.enabled`; `clinic_user.disabled` / `.enabled`; `clinic.disabled` /
`.enabled`.

Metadata allowlisted: ids, código de motivo, cantidad de sesiones revocadas. Nunca challenge,
assertion, clave, código, digest, token ni cookie. `audit_log.event` es `varchar` sin constraint: los
eventos no requieren migración.

Para las acciones de disable, MFA y break-glass, la escritura de auditoría debería ser **parte de la
transacción** (hoy `writeAuditLog` captura sus errores y no bloquea). Es una decisión explícita (D10).

### 4.10. Rate limiting

| Control | Propuesta |
| --- | --- |
| Intentos por desafío | 5; después se invalida |
| Fallos de segundo factor por cuenta | 10 / 15 min, independiente de IP, store persistente, fail-closed |
| Creación de desafíos | 10 / 15 min por cuenta |
| Recuperación | 5 / hora por cuenta, con alerta al primer uso |
| Códigos | Consumo atómico (`update ... where used_at is null`) |

Sólo quien ya conoce la contraseña puede gastar estos cupos, así que no agravan H-06.

### 4.11. Política de sesión

- Token nuevo tras el segundo factor (sin fijación de sesión).
- Se conservan 30 min de inactividad y el máximo absoluto de 24 h. Evaluar un máximo admin menor
  (p. ej. 8 h): hoy `SESSION_TTL_HOURS` es común a las tres superficies (D7).
- Step-up válido 10 min para: borrar o deshabilitar clínica, resetear credenciales, deshabilitar
  cuentas, gestionar MFA, revocar sesiones.
- Al activar la obligatoriedad se revocan todas las sesiones admin sin `mfa_verified_at`.

## 5. Deshabilitación de cuentas

### 5.1. Política común

- Estado derivado de `disabled_at` (nulo = activa). No se modifican registros existentes.
- Actor, fecha y código de motivo cerrado (`security_incident`, `offboarding`, `billing`,
  `requested`, `other`). Sin texto libre en la primera versión (evita datos personales). El historial
  de ciclos vive en `audit_log`.
- Deshabilitar y revocar sesiones ocurre en **una transacción**.
- Además de revocar, **cada request verifica el estado**: cubre la carrera entre un login en curso y
  la deshabilitación.
- Nuevo login: mismo 401 genérico que credenciales inválidas, ejecutando la verificación de
  contraseña.
- Reactivar exige step-up, no restaura sesiones; si el motivo fue `security_incident`, exige reseteo
  de contraseña y re-enrolamiento.
- Deshabilitar no borra: conserva relaciones, autoría, auditoría y reserva el `username`. El borrado
  definitivo sigue siendo una operación separada.

### 5.2. Por entidad

| Entidad | Efectos | Salvaguardas |
| --- | --- | --- |
| `admin_users` | Sin login por ambos caminos; sesiones y desafíos revocados | Prohibido auto-deshabilitarse; prohibido dejar cero admins activos **con MFA utilizable**; serializar con bloqueo en transacción para que dos admins no se deshabiliten mutuamente |
| `clinic_users` | Sin login; `active_sessions` revocadas | El filtro va en la consulta por identificador, para que un usuario deshabilitado no oculte a otro activo que comparte email de clínica; definir qué pasa si es el último `clinic_owner` (D9) |
| `clinics` | Usuarios sin acceso por estado **derivado** (no se escribe en cada usuario, así reactivar no revive bajas individuales); sesiones revocadas | Ver tabla siguiente |

Efectos en cascada de una clínica deshabilitada (requieren D8):

| Superficie | Recomendación |
| --- | --- |
| Usuarios de clínica | Bloquear |
| Perfil y buscador público | Ocultar |
| Tokens particulares y enlaces públicos de informe | Mantener, salvo `security_incident` (entonces bloquear): son accesos de terceros a sus propios resultados |
| Carga admin de informes para esa clínica | Permitir lectura; bloquear altas |

Las URLs firmadas ya emitidas siguen vigentes hasta su vencimiento (máximo 15 min).

## 6. Análisis de amenazas (STRIDE)

| Cat. | Escenario | Impacto | Control propuesto | Residual |
| --- | --- | --- | --- | --- |
| Spoofing | Phishing o credential stuffing contra admin | Crítico | WebAuthn ligado a origen; ambos caminos de login | Malware en el equipo |
| Spoofing | Atacante con contraseña enrola su autenticador | Crítico | Ventana controlada + código de operador | Ventana inicial |
| Spoofing | Replay de assertion o desafío | Alto | Un solo uso, expiración, consumo atómico | Bajo |
| Tampering | Cliente altera usuario, propósito o RP | Alto | Todo ligado al desafío en servidor | Bajo |
| Tampering | Escritura directa en DB (credenciales, `disabled_at`) | Crítico | Acceso a DB restringido; alerta sobre cambios | Quien controla la DB controla el sistema |
| Repudiation | Admin niega una deshabilitación o un break-glass | Alto | Auditoría transaccional, actor, motivo | `audit_log` no es inmutable |
| Information disclosure | Enumeración de cuentas, MFA o estado | Medio | Respuestas genéricas; H-08 | Timing residual |
| Information disclosure | Fuga de códigos o desafíos en logs | Alto | Allowlist de metadata y redacción en logger | Bajo |
| Denial of service | Bloqueo del login del único admin (H-06) | Alto | Fuera de SEC-13: revisar el tope por identificador | Abierto |
| Denial of service | Pérdida de todos los factores | Alto | Dos autenticadores, códigos, break-glass | Depende de custodia |
| Elevation | Sesión clínica usada en rutas admin | Crítico | Cookies y tablas separadas (ya existe); desafíos sólo para admin | Bajo |
| Elevation | Estado pre-auth o de recuperación tratado como sesión | Crítico | Tabla separada; guard y tests negativos | Bajo |

### Escenarios especiales

| Escenario | Análisis |
| --- | --- |
| Robo de sesión administrativa | MFA **no** lo evita. Mitigan `HttpOnly`, inactividad, step-up y revocar-todas. XSS en el origen admin podría actuar dentro de la sesión (CSP aún Report-Only) |
| Secuestro de cuenta | MFA + notificación de altas/bajas; revocación de sesiones al cambiar factores |
| Pérdida del segundo factor | §4.4; un solo autenticador es el estado de mayor riesgo y debe ser visible en el dashboard |
| Abuso de recuperación | El código no da sesión completa y exige contraseña. **Un atacante que phishee contraseña + código puede enrolarse**: mitigar con notificación y, opcionalmente, retardo de 24 h cancelable (D5) |
| Deshabilitación maliciosa | Step-up, motivo, prohibición de dejar cero admins, reactivación; break-glass |
| Compromiso del único administrador | No hay segunda persona que lo detecte: notificación fuera de banda y procedimiento de incidente (revocar sesiones y credenciales, rotar contraseña, revisar `audit_log`) |
| Sesiones persistentes tras deshabilitar | Revocación transaccional + verificación por request |
| Escalada desde cuenta clínica | Ningún endpoint de esta propuesta acepta `app_session_id`; mantener tests cross-surface |

## 7. Impacto operativo

| Actor | Impacto |
| --- | --- |
| Administrador principal | Registrar dos autenticadores, guardar códigos offline; un paso extra por login y step-up en acciones destructivas |
| Otros administradores | Igual; alta con código de enrolamiento |
| Usuarios de clínica | Sin MFA. Sólo afectados si se los deshabilita |
| Particular | Sin cambios, salvo la política D8 |

Extender MFA a clínicas es una decisión futura y separada.

## 8. Plan de implementación

| PR | Contenido | Depende de | Riesgo | Rollback |
| --- | --- | --- | --- | --- |
| 19a | Este ADR | — | R1 | Revert |
| 19b | Schema MFA + SQL de rollback | D1–D3 | R2 | Revert; tablas aditivas quedan inertes o se eliminan con el SQL documentado |
| 19c | Backend: ceremonias, desafíos, login en dos pasos por ambos caminos (opcional por cuenta), auditoría, H-05; agrega la dependencia WebAuthn | 19b | R2 | Revert (ver §9) |
| 19d | Recuperación, revocación, break-glass y su runbook | 19c | R2 | Revert |
| 19e | UI de login, enrolamiento y gestión | 19d | R2 | Revert; el backend sigue siendo compatible |
| 19f | Step-up en acciones sensibles | 19c, 19e | R2 | Revert |
| 19g | Obligatoriedad: exigir MFA y revocar sesiones previas | 19e + enrolamiento verificado | R2/R3 | Revert |
| 19h | Schema de deshabilitación | D8, D9 | R2 | Revert; columnas nullable |
| 19i | Backend de deshabilitación y revocación | 19h | R2 | **Condicionado** (§9) |
| 19j | UI de deshabilitación | 19i | R2 | Revert |

- Nadie debe poder enrolarse en producción sin recuperación: 19c queda sin UI hasta fusionar 19d.
- No hay PR separado de «pruebas»: cada PR trae sus tests. La evidencia de staging va aparte
  (R3, §17 de AGENTS).
- La separación schema/backend sigue el patrón PR-SEC-11a/11b.
- La dependencia puede aislarse en su propio PR si se prefiere un lockfile independiente.
- 19h–19j son independientes de la línea MFA; con un solo administrador, MFA reduce más riesgo y va
  primero.

### Pruebas mínimas obligatorias

- Ambos caminos de login no emiten `admin_session_id` cuando MFA es requerido.
- Desafío expirado, consumido, de otro usuario o propósito; origen y RP ID incorrectos; sin UV.
- Consumo concurrente de un código de recuperación: sólo uno gana.
- Pre-auth y recuperación reciben 401 en todas las rutas admin.
- Deshabilitado: login rechazado y sesión viva recibe 401; carrera login/disable.
- Último admin: no se puede deshabilitar ni quedar sin credencial; dos operaciones concurrentes.
- Realinear (sin debilitar) censos de `test/architecture/`; `pnpm validate:local:schema`.

## 9. Plan de migración y rollback

### Migración

1. Aplicar schema aditivo (ejecución contra DB real: R3, delegación específica).
2. Desplegar backend con MFA opcional; sin cambios para cuentas sin credencial.
3. Desplegar UI; enrolar dos autenticadores por admin y verificar un login con cada uno.
4. Ensayar recuperación y break-glass en un entorno no productivo.
5. Activar obligatoriedad y revocar sesiones sin segundo factor.

Las sesiones admin existentes no se migran: expiran o se revocan. No hay backfill.

### Rollback — dos trampas

- **Revertir MFA devuelve el sistema a un solo factor de forma silenciosa.** Debe ser una decisión
  explícita, con rotación de contraseña admin.
- **Revertir el enforcement de deshabilitación reactiva de hecho a las cuentas deshabilitadas.**
  Antes del revert: listar cuentas con `disabled_at` y dejarles la contraseña inutilizable
  (operación R3), o no revertir y corregir hacia adelante.

Las columnas y tablas no se eliminan durante un incidente; se conservan para evidencia.

## 10. Consecuencias

**Positivas:** resistencia a phishing en administración; baja sin pérdida de historial; respuesta a
incidentes sin tocar la DB a mano.

**Costos:** una dependencia, tres tablas nuevas, columnas en cuatro, UI nueva, custodia de
autenticadores y códigos, runbook de break-glass.

## 11. Riesgos residuales

- Robo de sesión ya autenticada (mitigado, no eliminado).
- Compromiso de la cuenta del proveedor que sincroniza las passkeys.
- Acceso directo a la DB o al entorno de Render equivale a control total.
- `audit_log` mutable y sin alerta automática.
- H-06 y H-08 abiertos.
- Recuperación phisheable (contraseña + código) mientras no haya retardo.
- Todo el análisis es estático: no se observó comportamiento productivo, ni cuántos
  administradores existen.

## 12. Validación de este documento

| Gate | Estado |
| --- | --- |
| Existencia de las rutas existentes citadas | PASSED (`server/features/admin-mfa/` es propuesta, aún no existe) |
| `git diff --check` y `git diff --no-index --check` del archivo nuevo | PASSED (sin errores de whitespace) |
| Columnas consistentes en tablas Markdown | PASSED |
| Render de Mermaid | NOT_RUN |
| Tests, typecheck, build | NOT_RUN (docs-only) |
| DB, staging, producción | NOT_RUN |

## 13. No-alcance

MFA para clínicas y particulares; SSO; RLS; corrección de H-06 y H-08; CSP; inmutabilidad de
auditoría; alertas; alta y baja de administradores por UI.

## 14. Documentos relacionados

- `docs/audit/AUDITORIA_SEGURIDAD_CAJA_BLANCA_ROADMAP_2026-11-11.md`
- `docs/implementation/PR-SEC-09-session-expiry-idle-timeout.md`
- `docs/implementation/PR-SEC-13-security-audit-coverage.md`
- `docs/implementation/PR-SEC-14-session-cookie-samesite-lax.md`
- `docs/governance/adr-template.md`

## 15. Decisiones de Nico

D7 a D11 confirmadas el 2026-12-21: vale la columna «Recomendación».

| ID | Decisión | Recomendación |
| --- | --- | --- |
| D1 | Método de segundo factor | Sólo WebAuthn |
| D2 | ¿Passkeys sincronizables o sólo llaves físicas? | Aceptar ambas; al menos una independiente de la nube principal |
| D3 | ¿Autorizar dependencia WebAuthn, schema y variables nuevas? | Autorizar por PR, no en bloque |
| D4 | ¿Cuándo es obligatorio y para quién? | Todos los admins, tras ventana opcional verificada |
| D5 | ¿Retardo de 24 h en recuperación con código? | No, si hay un solo admin y dos autenticadores; revisar |
| D6 | ¿Quién custodia códigos y ejecuta break-glass? ¿Segundo admin de emergencia? | Nico; códigos offline en dos ubicaciones; segunda cuenta de emergencia con su propio factor |
| D7 | ¿Máximo de sesión admin menor a 24 h? | 8 h |
| D8 | Efecto de deshabilitar una clínica sobre accesos de particulares y públicos | Mantener salvo incidente |
| D9 | ¿Se puede deshabilitar el último `clinic_owner`? | Sí, sólo por admin, con aviso |
| D10 | ¿La auditoría de acciones críticas bloquea la operación si falla? | Sí |
| D11 | Canal de notificación de cambios de factores | Email ya configurado, sólo informativo |
| D12 | ¿Tratar H-06 (bloqueo del admin por rate limit) antes de 19g? | Sí, en PR propio |
