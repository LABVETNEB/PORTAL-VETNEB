# Auditoría cruzada de #2059 y #2060 (SEC-13 / H-06): merge readiness

Fecha: 2026-12-11. Estado: **`AUDITORÍA CRUZADA COMPLETADA — MERGE DECISION PENDIENTE DE NICO`**

> Este informe describe una debilidad abierta que no figura en los documentos publicados. El
> repositorio es público: versionarlo o publicarlo es una decisión de Nico.

## 1. Resumen ejecutivo

| PR | Veredicto | Motivo principal |
| --- | --- | --- |
| #2059 | **READY WITH REQUIRED CHANGES** | Afirma que tras #2058 se necesitan 5 o más IP para bloquear al admin. Alcanzan **2** |
| #2060 | **READY WITH REQUIRED CHANGES** | La evidencia es correcta y reproducible, pero el archivo no dice dónde está la regresión ni cómo ejecutarlo |

**Hallazgo principal (F1, Alta).** El límite por IP se cuenta por superficie (`admin`, `unified`,
`clinic`), pero el tope por identificador es común a las tres. Una sola IP acepta 30 intentos por
ventana contra la cuenta (10 por puerta); dos IP agotan el tope de 50. El defecto está en el código de
`main` (#2058), no en los PR auditados; ellos lo documentan como resuelto.

CI está verde en ambos. Ningún gate de CI cubre F1: el test de regresión de una sola IP sólo usa la
puerta admin dedicada.

## 2. Estado Git y GitHub

### Local

| Ítem | Valor |
| --- | --- |
| Rama | `fix/test-fastify-requestid-flake` |
| HEAD | `123b5d5b3b7655ecf4f875e747da8e37009715f3` (publicada, sin PR abierto) |
| Árbol al iniciar | limpio, sin untracked ni diff |
| Stashes | 5, listados y no manipulados |
| `origin/main` | `3bb5056c5cabac30b994e8eba511fc375ce5fc7b`, igual al remoto (`git ls-remote`) |
| `main` local | `6698e2c1`, 14 commits atrás |
| Rama actual contra `main` | **no contiene** `3bb5056c` (#2058), `23d93210` (#2057), `2fe6100f` (#2054), `89cec74a` (#2053) ni `11c69fc8` (#2036) |

El código se auditó sobre copias de `origin/main` y `23d93210` exportadas con `git archive` a una
carpeta temporal. No se cambió de rama.

### GitHub

| Ítem | #2059 | #2060 |
| --- | --- | --- |
| Estado | OPEN, no draft, `MERGEABLE` / `CLEAN` | OPEN, no draft, `MERGEABLE` / `CLEAN` |
| Head | `68f4a4c77dab309194965245d8c558591f3afdc0` | `576ccdb0d1c8a02a054c555476ed6252ea1527aa` |
| Base | `main` @ `3bb5056c` | `main` @ `3bb5056c` |
| Archivos | **3**: ADR, informe H-06 y `docs/audit/2026-12-11-handoff-sec-13-h06.md` | 1 |
| Cuatro required | SUCCESS | SUCCESS |
| Heavy backend | skipped | un run `push` y un run `pull_request`: uno pasó y otro quedó skipped; contexto final SUCCESS |
| `e2e-full-completeness` (no required) | pass | pass |
| Reviews formales / threads | 0 / 0 | 0 / 0 |
| Comentarios | resumen de Codex: sin hallazgos, sobre `fd73633` | resumen de Codex: sin hallazgos, sobre `576ccdb` |

- En #2059 la revisión de Codex **no cubre el head actual**: el handoff se agregó después.
- En ninguno corrió la security review de Codex (`status: null`).
- Branch protection: `strict: true`, conversaciones resueltas obligatorias, 0 aprobaciones requeridas.
  Al fusionar uno, el otro quedará atrasado y necesitará `update-branch` y checks nuevos.
- `main` no avanzó desde la base de ambos.
- Otros PR abiertos: #2055 y #2056 (Dependabot).

## 3. Auditoría de #2059

### 3.1. Verificado contra `main`

Coinciden con el código: inactividad admin 30 min (5–1440) y TTL <= 24 h; Argon2id; cookies
`SameSite=Lax`; revocación de sesiones al cambiar contraseña; bloqueo de auto-revocación; ausencia de
MFA y de columnas de deshabilitación; migración siguiente `0033`; los dos caminos de login admin;
fallos del login unificado registrados como `clinic` (H-05); sin Argon2 para usuario inexistente
(H-08); `audit_log.event` como `varchar(120)`; documentos referenciados en §14 del ADR.

Referencias NIST SP 800-63B-4 contrastadas con la publicación: en AAL2 el verificador **SHALL**
ofrecer una opción resistente a phishing, los autenticadores sincronizables llegan hasta AAL2 y OTP no
es resistente a phishing. El ADR **no** declara conformidad. Correcto.

Está claro que nada de MFA ni de deshabilitación está implementado. H-06 figura como mitigado, no
cerrado, en el ADR (encabezado), el informe (§14) y el handoff.

### 3.2. Defectos

| ID | Sev. | Dónde | Defecto | Cambio mínimo |
| --- | --- | --- | --- | --- |
| F1 | Alta | Informe H-06 §7 (4a), §12 y §14; handoff, tabla «Estado» | «Exige 5 o más IP» es falso: alcanzan 2 | Corregir la cifra, describir el reparto entre puertas y dejar el arreglo como pendiente |
| F2 | Media | Informe H-06, encabezado, §1, §3, §4 y §11 | Estado «implementación pendiente de autorización» y presente («comportamiento vulnerable actual») cuando #2058 ya está fusionado | Cambiar el estado a «H06-1 fusionado; H-06 abierto» y marcar §1–§13 como descripción de la base `23d93210` |
| F3 | Media | ADR §4.2, §4.3 y §4.8 | Con MFA obligatorio y sin credencial no se emite sesión, pero el diagrama de enrolamiento parte de «Sesión admin vigente» y ningún endpoint canjea el código de operador. El break-glass de §4.4 queda sin salida | Definir el flujo y endpoint de canje del propósito `operator_enrollment` sin sesión, y la rama «MFA obligatorio sin credencial» en el diagrama de login |
| F4 | Media | ADR §8 | «19h–19j son independientes de la línea MFA», pero §4.8 y §5.1 exigen step-up (19f) y «admins activos con MFA utilizable» | 19i depende de 19f; quitar la afirmación o definir un step-up por contraseña |
| F5 | Media | ADR §9, rollback | Listar cuentas con `disabled_at` no cubre usuarios de clínicas deshabilitadas, cuyo bloqueo es derivado (§5.2) | Incluir esos usuarios y las superficies públicas de la clínica en el paso previo al revert |
| F6 | Media | ADR §8, 19c | «19c queda sin UI hasta 19d» no impide enrolar por HTTP: con una contraseña robada se puede registrar un autenticador ajeno y dejar afuera al admin sin recuperación | Feature flag apagado hasta 19d, o fusionar 19c y 19d juntos |
| F7 | Baja | ADR §8 y D12; informe H-06 §10 | 19g no lista la dependencia de H-06 que el informe exige; D12 quedó desactualizada tras H06-1 | Agregar la dependencia y reformular D12 sobre F1 y H06-D2 |
| F8 | Baja | Informe H-06 §4 | El comando se ejecuta sobre la base `23d93210`, donde el archivo no existe; no se explica cómo llevarlo | Documentar el procedimiento |
| F9 | Baja | Descripción del PR y orden de merge | La descripción no menciona el handoff; el informe y el handoff citan un archivo que sólo entra con #2060 | Mencionarlo y fusionar #2060 primero |
| F10 | Info | ADR §1.3 | Los IDs locales H-01..H-08 chocan con H-02 (cifrado de backups, #2040) | Prefijar los locales en una revisión posterior |

F1 y F2 son correcciones de hechos: deberían entrar antes del merge. F3–F6 son defectos de diseño de
un ADR `Proposed`: pueden fusionarse como pendientes, pero deben resolverse antes de aprobar D1–D12 o
de abrir 19b.

### 3.3. Evaluación

| Criterio | Resultado |
| --- | --- |
| Seguridad | Sin secretos ni datos reales. Publica debilidades abiertas (decisión ya declarada en el PR) y subestima F1 |
| Calidad documental | Buena en el análisis de base; F2–F7 |
| Pruebas | No aplica (docs). Render de Mermaid NOT_RUN |
| Trazabilidad | Base y PR citados; F9 |
| AGENTS.md | Scope docs-only, rollback declarado. Cumple |
| Riesgo residual | Un lector puede dar por suficiente H06-1 |

## 4. Auditoría de #2060

### 4.1. Los 21 escenarios

Ejecución local propia, dos corridas cada una, Node 24.14.1:

| Base | Resultado |
| --- | --- |
| `23d93210` (anterior a #2058) | 21/21 PASSED |
| `3bb5056c` (`main`) | 13 pasan, 8 fallan, como declara el PR |

Fallan: «una sola IP», F, G, las cuatro puertas J y K2. Los ocho agotan el tope desde una única IP; F,
G y K2 fallan por ese paso previo, no porque hayan cambiado la ventana fija, la separación
usuario/email o el store compartido. El archivo pasa `tsc` con la configuración del proyecto
(`skipLibCheck`).

| Aspecto | Verificación |
| --- | --- |
| Rutas Fastify reales | Sí: los tres plugins de login |
| Dependencias | Sintéticas. `getClinicUserByIdentifier` cae en el mock por username: sin llamadas a DB |
| Store y reloj | Memoria e inyectado |
| DB real | No. `DATABASE_URL` sintética en el puerto 1 |
| Secretos | Ninguno. El archivo no fija `DOTENV_CONFIG_PATH`: ejecutado sin él, `dotenv/config` carga el `.env` local |
| Reproducibilidad | Sí; sin esperas reales |
| Independencia de IP | A–D, H, K |
| Usuario y email | G, G2, G3 |
| Login dedicado, unificado, particular | J. Particular sólo con el username como token |
| Concurrencia | K: demuestra la lógica en un proceso, no la atomicidad en PostgreSQL |
| Persistencia entre instancias | K2: objeto compartido en memoria, no la tabla |
| Recuperación por TTL | F |
| Sesiones abiertas | M, sólo admin y con `/me` simulado |
| Cruce de superficies (F1) | **No cubierto** |

### 4.2. Claridad para el lector

| Requisito | ¿En el archivo? |
| --- | --- |
| A. Reproduce el defecto en la base anterior a #2058 | Sí, encabezado |
| B. No es una suite de regresión | Parcial: sólo «no forma parte de `pnpm test`» |
| C. Los fallos sobre el código corregido son deliberados | Sí |
| D. La regresión está en `test/security/security-ip-independent-ceilings.test.ts` | **No** (sólo en la descripción del PR) |

**Cambio mínimo requerido:** ampliar el encabezado con (D), la frase «no es una suite de regresión»,
el comando de ejecución con `DOTENV_CONFIG_PATH='nonexistent.env'` y cómo ejecutarlo sobre
`23d93210`. Sin cambios en los casos.

### 4.3. Ubicación

`docs/audit/evidence/H-06/` es aceptable: AGENTS.md no fija ubicación para evidencia local (§17 trata
staging y producción), queda fuera del glob de `pnpm test` y CI pasó. No se justifica moverlo. Nota:
es el primer archivo bajo `docs/audit/evidence/` en `main` y ningún gate lo compila, así que se
degradará sin aviso; es aceptable porque documenta una base fija.

### 4.4. Evaluación

| Criterio | Resultado |
| --- | --- |
| Seguridad | Sin secretos. Es una prueba de concepto pública contra el código anterior; F1 sigue explotable |
| Calidad | Clara; falta D |
| Pruebas | Reproducidas |
| Trazabilidad | Base declarada |
| AGENTS.md | Scope test-only separado de docs (§4). Cumple |
| Riesgo residual | Un lector puede interpretar los fallos de F, G y K2 como pérdida de esas propiedades |

## 5. Auditoría de #2058

### 5.1. Qué corrigió

`applyLoginIdentifierCeiling` retorna sin cobrar si el intento excedió el límite por IP
(`server/lib/login-rate-limit.ts`). Antes, una IP bloqueada seguía consumiendo el tope. Además, los
tokens particulares usan `login-ceiling-token:v2:`, y el unificado cobra ambos espacios cuando
`identifier` es igual a `password`.

### 5.2. Qué permanece de SEC-10

Tope de 50 por identificador, independiente de IP; límite por IP de 10; sin reinicio del tope al
acertar; store persistente con `consume` atómico; fallo del store = 503 sin evaluar credenciales.

### 5.3. F1: reproducción

Sonda local sobre `3bb5056c`, rutas reales y store en memoria: 10 intentos fallidos a cada una de
estas puertas por cada IP atacante, y luego un login correcto del admin desde otra IP.

| Puerta | Payload | Superficie del contador por IP |
| --- | --- | --- |
| `/api/admin/auth/login` | `username` | `admin` |
| `/api/auth/login` | `identifier` | `unified` |
| `/api/auth/login` | `username` | `clinic` |

| IP atacantes | Fallos aceptados (401) | Rechazados (429) | Login correcto del admin |
| --- | --- | --- | --- |
| 1 | 30 | 0 | 200 |
| 2 | 50 | 10 | **429** |

Contradice a `docs/implementation/PR-SEC-10-ip-independent-ceilings.md` («agotar el tope exige al
menos 5 IP») y al informe H-06. El comentario del código («un solo origen no pueda agotar el cupo») es
cierto, con un margen de 30 sobre 50.

**Corrección propuesta (no implementada, R2):** cobrar el tope de cuenta sólo mientras el par
(identificador, IP) no supere 10, con un contador sin superficie. Restituye el mínimo de 5 IP.
Pruebas: cruce de las tres puertas con 1 y 4 IP deja entrar al admin; con 5 lo bloquea.

### 5.4. Reset administrativo

La semántica es correcta: dry-run por defecto; sin `--ip-address` borra contadores por IP de la
superficie indicada y el tope; con IP conserva el tope salvo `--include-identifier-ceiling`; el
espacio de token se agrega con `particular` o `unified`. Matiz operativo: los contadores por IP se
borran **sólo de la superficie elegida**, así que tras un ataque multi-puerta conviene ejecutarlo por
cada una.

### 5.5. Tests

Los seis archivos de rate limit y reset: 81/81 PASSED sobre `main`.

### 5.6. Riesgos residuales

- F1 (2 IP); con IPv6 u origen rotativo, el atacante dispone de muchas.
- Usuario y email son cupos separados (100 evaluaciones por ventana).
- IP compartida entre admin y atacante: bastan 10 peticiones; topología productiva no verificada.
- Cada rechazo escribe en `login_failed_attempts`: crecimiento controlable por un tercero.
- El mismo bloqueo aplica a cuentas de clínica.

## 6. Contradicciones detectadas

| # | Contradicción | Prevalece |
| --- | --- | --- |
| C1 | Documentos: «5 o más IP». Código: 2 | Código |
| C2 | Informe H-06: «pendiente de autorización» y §14 «implementado» | §14 |
| C3 | ADR: 19h–19j independientes, pero requieren step-up | Requisitos del ADR (§4.8) |
| C4 | `PR-SEC-10-ip-independent-ceilings.md` sigue «PR #2010 abierta»; está fusionada | Git |
| C5 | Las cuatro skills cierran con `gh pr merge --squash --delete-branch`; AGENTS §5.8–§5.9 exige `--match-head-commit` y borrar después del readback | AGENTS.md |
| C6 | Memoria y pedido de trabajo hablan de dos documentos en #2059; son tres | GitHub |

## 7. Evaluación de merge readiness

**#2060: READY WITH REQUIRED CHANGES.** Sólo el encabezado (§4.2). Fusionarlo primero.

**#2059: READY WITH REQUIRED CHANGES.** Obligatorios antes del merge: F1 y F2. Recomendados en el
mismo cambio por ser baratos: F3–F7. F8–F10 son opcionales.

Cada commit nuevo cambia el head: los checks de hoy dejan de ser evidencia (AGENTS §5.7). No se aprobó
ni fusionó nada.

## 8. Riesgos residuales

Además de §5.6: administración con un solo factor; sin deshabilitación lógica; sin step-up; CSP en
Report-Only; sin evidencia cross-tenant en staging; todo lo anterior sobre H-06 es local y en memoria.

## 9. Estado de SEC-13

| Componente | Implementado | Probado localmente | CI | Staging | Producción |
| --- | --- | --- | --- | --- | --- |
| Inactividad y TTL admin (#2000) | Sí | No en esta auditoría (lectura de código) | Sí, al fusionar | Sin evidencia | Sin evidencia |
| MFA admin | No (ADR `Proposed`) | No | No | No | No |
| Deshabilitación lógica | No | No | No | No | No |
| Step-up | No | No | No | No | No |

**SEC-13: parcial.** Pendiente: D1–D12, F3–F6 y PR 19b–19j.

## 10. Estado de H-06

| Componente | Implementado | Probado localmente | CI | Staging | Producción |
| --- | --- | --- | --- | --- | --- |
| H06-1 (#2058) | Sí, en `main` | Sí (81/81 y evidencia) | Sí, al fusionar | Sin evidencia | Sin verificar el despliegue ni el comportamiento |
| Cruce de superficies (F1) | No | Defecto reproducido | Sin test | No | No |
| H06-2, H06-3, H06-4 | No | No | No | No | No |

**H-06: mitigado parcialmente, abierto.**

## 11. Propuesta de actualización del roadmap

`AUDITORIA_SEGURIDAD_CAJA_BLANCA_ROADMAP_2026-11-11.md` es una foto fechada sobre `42f09525`. No
reescribirlo: agregarle una sección «Estado al 2026-12-11» en un PR docs-only con esta tabla.

«Fusionado» significa implementado en `main` con CI. Salvo lo indicado, **no** hay verificación en
staging ni producción.

| ID | Estado propuesto | PR | Evidencia pendiente |
| --- | --- | --- | --- |
| SEC-01 | Cerrado en código | #1997 | Runtime |
| SEC-02 | **Parcial** | #2001, #2005, #2006, #2010 | E4 bloqueado; `TRUST_PROXY` no es obligatorio en producción |
| SEC-03 | Mitigado | #2018, #2047, #2048 | `0032` aplicada en producción (#2051); verificación funcional NOT_RUN |
| SEC-04 | Cerrado en código | #2024 | Headers productivos |
| SEC-05 | Cerrado en código | #2023 | — |
| SEC-06 | Cerrado en código | #1998, #1999 | — |
| SEC-07 | Cerrado en código | #2029, #2057 | — |
| SEC-08 | Cerrado en código | #2025 | — |
| SEC-09 | Mitigado | #2030–#2035 | Inventario de huérfanos real |
| SEC-10 (URLs) | Cerrado en código | #2028, #2045 | TTL efectivo en producción |
| SEC-11 | **Parcial** | #2046 | 15b no antes del 2026-12-24; 15c; EV-03 |
| SEC-12 | Cerrado en código | #2054 | `Set-Cookie` productivo |
| SEC-13 | **Parcial** | #2000 | §9 |
| SEC-14 | Cerrado en código | #2000 | — |
| SEC-15 | Cerrado en código | #2044 | — |
| SEC-16 | Cerrado en código | #2027 | Runtime |
| SEC-17 | Cerrado en código | #2026 | — |
| SEC-18 | **Bloqueado** | ninguno | EV-02 y criterios AGENTS §14 |
| SEC-20 | Local y CI; staging **bloqueado** | #2057 | Smoke cross-tenant (R3) |
| EV-01 | Parcial (arnés y acta E4) | #2001, #2017 | Topología productiva |
| EV-02, EV-03 | Pendientes | — | Actas |
| H-06 | **Abierto** | #2058 (parcial) | F1; H06-2..4 |

Relacionado fuera de los IDs SEC: cifrado de backups (#2040); el restore drill sigue sin evidencia en
este análisis.

Sin PR asignado: F1, H-05 (superficie del login unificado), H-07 (step-up, cubierto por 19f del ADR),
H-08 (timing), H-04 (alta y recuperación de admins, parcialmente en 19d), alertas e inmutabilidad de
`audit_log`.

## 12. Próximos PR recomendados

Orden por riesgo y dependencias; no implica hacerlos todos ahora.

| Orden | Trabajo | Prioridad | Riesgo | Depende de | Nota |
| --- | --- | --- | --- | --- | --- |
| 1 | Correcciones de #2060 y #2059 | Alta | R1 | — | Sin código productivo |
| 2 | **H06-1b**: cerrar el cruce de superficies (F1) | Alta | R2 | autorización | Cambio chico, sin schema; corregir también el doc de SEC-10 |
| 3 | H06-4: runbook de recuperación | Alta | R1 | mejor tras H06-1b | Hoy la única salida es el reset con acceso a DB |
| 4 | H06-2: superficie correcta y telemetría de rechazos | Media | R2 | — | Puede absorber H-05 |
| 5 | Decidir D1 y H06-D2 | Alta | decisión | F3, F4, F6 corregidos | Bloquea 6 y 7 |
| 6 | H06-3: dispositivo conocido o alternativa WebAuthn | Media | R2 | H06-D2 | Única solución real al DoS; antes de la obligatoriedad |
| 7 | SEC-13 MFA (19b–19g) | Alta | R2/R3 | D1–D4; 19g tras H06-3 | Con enrolamiento apagado hasta tener recuperación |
| 8 | SEC-11: observar CSP y luego enforce | Media | R2 | 2026-12-24 o posterior; EV-03 | Corre en paralelo |
| 9 | SEC-20: evidencia A/B en staging | Media | R3 | delegación y datos sintéticos | Corre en paralelo |
| 10 | SEC-13 deshabilitación (19h–19j) | Media | R2 | D8, D9, 19f | — |
| 11 | SEC-18: Storage y RLS | Baja | R3 | EV-02, restore y rollback probados | Bloqueado |

## 13. Decisiones para Nico

1. ¿Publicar F1 en el repositorio antes de corregirlo, o corregir primero (recomendado: H06-1b primero
   y que #2059 describa el estado resultante)?
2. ¿Autorizar H06-1b?
3. ¿Aceptar F3–F6 como pendientes del ADR o exigirlos antes del merge de #2059?
4. ¿Orden de merge #2060 y después #2059, con `update-branch`?
5. ¿Quedarse con el handoff dentro de `docs/audit/`?
6. D1 y H06-D2 antes de abrir cualquier trabajo de MFA.

## Anexo: validaciones

| Gate | Estado |
| --- | --- |
| Evidencia H-06 sobre `23d93210` | PASSED (21/21, 2 corridas) |
| Evidencia H-06 sobre `3bb5056c` | FAILED esperado (13/8, 2 corridas) |
| Seis archivos de rate limit y reset sobre `main` | PASSED (81/81) |
| `tsc` del archivo de evidencia | PASSED |
| Sonda F1 | PASSED (reproduce el bloqueo con 2 IP) |
| Contraste NIST | PASSED para las tres afirmaciones; la regla específica de tipeo manual (§3.2.5) no se leyó literal |
| `git diff --check`, referencias y tablas de este informe | ver respuesta final |
| Render de Mermaid de #2059 | NOT_RUN (no hay herramienta en el repo) |
| `pnpm test`, build, frontend | NOT_RUN (sin cambios de código) |
| PostgreSQL, staging, producción | NOT_RUN |
