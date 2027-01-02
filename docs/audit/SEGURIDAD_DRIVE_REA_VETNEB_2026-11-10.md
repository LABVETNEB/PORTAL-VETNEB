# Auditoría experimental de seguridad Google Drive (REA) y contraste con PORTAL-VETNEB

**Fecha de cierre declarada:** 2026-11-10\
**Estado del documento:** registro documental consolidado para versionado, basado en los informes de cierre proporcionados en la conversación.\
**Procedencia:** resultados relatados por Claude Code/REA y el usuario; **no es una exportación íntegra ni una copia certificada del artefacto original «SEGURIDAD DRIVE»**.\
**Naturaleza:** auditoría documental, sin implementación ni aprobación de PR.\
**Clasificación:** evidencia sanitizada; no contiene URLs privadas de documentos, IDs de Google, capturas sin filtrar, cookies, tokens ni credenciales.

> **Límite de evidencia:** Este informe preserva el cierre que fue comunicado. La evidencia primaria y el plan de PR completo permanecen en el artefacto original «SEGURIDAD DRIVE» de Claude. Los resultados runtime proceden del relato del agente ejecutor, no de una repetición independiente realizada para este documento. La auditoría de VETNEB fue estática salvo donde se indique lo contrario.

## 1. Propósito y alcance

- Investigar mediante REA el comportamiento de seguridad de Google Drive/Docs sobre **recursos exclusivamente sintéticos** de una cuenta personal de ensayo (identidad **A**).
- Evaluar acceso anónimo, enlaces compartidos, revocación, herencia, cabeceras HTTP, actividad, restricciones de descarga y ciclo de papelera.
- Comparar los mecanismos observables con controles de seguridad de `LABVETNEB/PORTAL-VETNEB`, sin asumir equivalencia funcional de arquitecturas.
- Preservar límites entre **lo observado**, **lo documentado**, **lo inferido** y **lo no verificado**.

**No alcance:** no se auditaron las infraestructuras internas de Google, cifrado/retención del backend, el acceso entre dos identidades autenticadas ni el despliegue productivo de VETNEB. No hubo cambios a PORTAL-VETNEB ni escrituras Git/GitHub durante la investigación relatada.

## 2. Entorno y recursos de prueba

| Componente | Estado final informado |
|---|---|
| Laboratorio | `C:\REA-LAB`, aislado de los perfiles ordinarios |
| REA | Versión 6.5.0 durante la ejecución |
| Chrome autenticado | Perfil experimental, CDP loopback puerto `19222` |
| Visitante anónimo | Chrome aislado temporal, sin cuenta ni cookies iniciales; cerrado al finalizar |
| Identidad autenticada | Únicamente A; no se incorporaron otras identidades |
| Carpeta principal | `SYN-LAB`, conservada |
| Subcarpeta | `P`, conservada dentro de `SYN-LAB` |
| Documentos principales | `SYN-F1` (`SYN-0001`), `SYN-F2` (`SYN-0002`), `SYN-F3` (`SYN-0003`), `SYN-F4` (`SYN-0004`) |
| Jerarquía | F1/F3/F4 dentro de SYN-LAB; F2 dentro de P |
| Documento desechable E10 | `SYN-DEL-E10`, eliminado definitivamente tras ensayos de restauración |

El usuario confirmó visualmente los textos exactos de los cuatro documentos. REA confirmó además la persistencia de ocho caracteres después de recargar. Los **44 elementos preexistentes** de la cuenta no se abrieron, alteraron ni utilizaron.

### 2.1. Hallazgo instrumental de creación y edición

El menú de Drive ofrecía **«Nueva carpeta»** dentro de `ul[aria-label="Menú de carpeta"]`, no «Carpeta nueva». La entrada de texto en Google Docs requirió enfocar primero el editor y escribir mediante el `[contenteditable]` interno del `iframe.docs-texteventtarget-iframe`; las pulsaciones enviadas al editor visible podían completarse sin error pero no escribir contenido. Esto impide considerar una interacción Playwright exitosa como prueba de persistencia.

## 3. Matriz final E1–E10

**Conteo comunicado:** 5 `PASSED`, 3 `PARTIAL`, 2 `BLOCKED`, 0 `FAILED`. Los `PASSED` están delimitados a la cuenta A y/o un visitante anónimo; no equivalen a certificación de los servicios internos de Google.

| ID | Estado | Evidencia experimental comunicada | Limitación principal |
|---|---|---|---|
| **E1** — Segundo usuario autorizado | **BLOCKED** | No se dispuso de una segunda identidad; no se enviaron invitaciones. | No verifica permisos entre dos usuarios autenticados. |
| **E2** — Tercero sin permiso | **PASSED** | Las cuatro URL directas, desde perfil anónimo, respondieron `302` hacia inicio de sesión; el visitante no recibió contenido. | No se comparó con URL inexistente ni se cubrieron terceros autenticados; la condición inicial «Restringido» era inferida en la primera pasada. |
| **E3** — Revocación de enlace | **PASSED** | Tras revertir permisos, una nueva solicitud exigió login y un `POST /leave` asociado a la sesión anterior respondió `401`. | Una pestaña ya abierta no se cerró automáticamente; no prueba invalidación de todas las representaciones ya cargadas. |
| **E4** — Restringido ↔ por enlace | **PASSED** | `SYN-F3` pasó temporalmente a «Cualquier persona con el enlace», rol Lector; anónimo lo visualizó en solo lectura y, tras revertir, volvió a recibir login. | El texto exacto visto por el anónimo no se extrajo; se corroboró longitud de ocho caracteres. |
| **E5** — Caducidad | **BLOCKED** | La interfaz de enlace no expuso vencimiento; la caducidad para permisos individuales requería otra identidad. | No se verificó expiración temporal de permisos individuales. |
| **E6** — Cabeceras HTTP | **PARTIAL** | Captura autenticada de SYN-F1: 603 eventos, 197 respuestas; nombres de cabeceras distinguidos por recurso. | REA no permitía filtrar valores por nombre antes de capturarlos; no se recopilaron valores por privacidad. La captura de eventos fue declarada incompleta. |
| **E7** — Actividad y trazabilidad | **PARTIAL** | La vista «Actividad» mostró la creación de seis recursos; edición visible solo en SYN-F1. | No mostró ediciones de F2–F4; no es una auditoría administrativa ni un log interno del servidor. |
| **E8** — Herencia de permisos | **PASSED** | La compartición temporal por enlace de la carpeta `P` habilitó acceso anónimo al documento `SYN-F2` sin cambiar sus permisos individuales; al revertir P, volvió el login. | Alcance limitado a anónimo y a una jerarquía sintética. |
| **E9** — Descarga, copia, impresión | **PARTIAL** | El servidor emitió la exportación de `SYN-F3`, pero REA canceló la descarga y no se guardó archivo. | No se inspeccionó la configuración de restricciones ni se probó persistencia de archivo exportado. |
| **E10** — Papelera y eliminación | **PASSED** | `SYN-DEL-E10`: creado, enviado a papelera, restaurado, enviado otra vez y eliminado definitivamente. Su URL indicó que el archivo se había eliminado. | No demuestra la retención física ni la purga de copias internas del proveedor. |

## 4. Evidencia HTTP y seguridad de navegación (E6)

Se observaron **nombres** de cabeceras, no valores. No extrapolar sus directivas efectivas:

| Superficie | Presencia observada | Pendiente |
|---|---|---|
| Documento principal de Docs | CSP efectiva, HSTS, Referrer-Policy, Cache-Control, Pragma, Expires y X-Content-Type-Options | Directivas CSP, `frame-ancestors`, `max-age`, directivas exactas de caché |
| Marco de compartición | CSP efectiva y Report-Only, COOP, HSTS y X-Frame-Options | Valores y aplicación efectiva por contexto |
| Recursos estáticos | CSP Report-Only y/o COOP/COOP Report-Only y CORP | Valores, alcance y diferencias entre respuestas |
| APIs autenticadas | X-Content-Type-Options, X-Frame-Options y Cache-Control; algunas también HSTS | Valores y política por endpoint |

El documento principal no mostró X-Frame-Options por nombre; eso **no demuestra** que pueda incrustarse, porque `frame-ancestors` podría estar definido en su CSP efectiva. Los encabezados de navegación no prueban autorización, cifrado ni retención del contenido almacenado.

En la ampliación documental se consultaron W3C CSP Level 3, RFC 9111 (caché), RFC 6797 (HSTS), W3C Referrer Policy, RFC 7034 (X-Frame-Options), WHATWG HTML (COOP) y documentación general de Google. Se diferenciaron explícitamente las descripciones normativas de los valores realmente enviados por Docs, que **continúan sin verificarse**.

## 5. Actividad visible y trazabilidad (E7)

El contenido de «Actividad» se presentó desde un iframe de Drive. El panel de SYN-LAB registró cinco entradas agregadas relacionadas con **seis creaciones y una edición**. El panel de P mostró dos creaciones. SYN-F1 indicó «Has editado un elemento» y «Has creado un elemento»; SYN-F2, F3 y F4 mostraron creación, sin edición. La atribución visible «Has...» identifica al usuario actual, no prueba trazabilidad multiusuario.

No se comprobó el historial completo de versiones, la retención de eventos ni la auditoría administrativa de Google Workspace (no disponible para la cuenta personal usada). No se releyó la actividad después de las pruebas de compartición.

## 6. Hallazgos y limitaciones transversales de Drive

1. **Decisiones observables por solicitud:** las peticiones anónimas posteriores a una revocación fueron redirigidas a login; la evidencia permite describir el comportamiento externo del servidor, no su implementación interna.
2. **Metadatos del propietario:** el visor anónimo de un documento compartido mostraba un nombre visible del propietario; no se registró su valor. No se calificó automáticamente como vulnerabilidad.
3. **Revocación de vistas existentes:** una pestaña con contenido ya representado no se cerró automáticamente tras revocar el enlace; ello no demuestra que nuevas peticiones sigan autorizadas.
4. **Documentos recién creados:** un documento inicialmente en blanco no apareció en la lista de la carpeta hasta renombrarlo; se observó como comportamiento instrumental, no como defecto confirmado de seguridad.
5. **REA/Chrome:** una pestaña de documento en blanco interrumpió la conexión de REA y fue cerrada; no se interrumpió el resto de la cuenta.
6. **Descargas:** no quedó ningún archivo descargado; E9 sigue parcial.
7. **Restricciones estructurales:** E1 y E5 requieren una segunda identidad autenticada. E6 requiere captura de valores HTTP con redacción previa segura; REA no ofrecía ese filtro.

## 7. Recuperación de estado y cierre de la investigación experimental

Según el cierre del agente ejecutor:

- `SYN-LAB`, `P` y `SYN-F1…SYN-F4` permanecían presentes, sin duplicados y con contenido original.
- `SYN-F3` y `P` regresaron a **Restringido**. La cuenta A verificó el estado de SYN-F3; el visitante anónimo recibió login al acceder a SYN-F1…F4 y P.
- No quedaron comparticiones temporales activas **dentro de los recursos probados** según esas comprobaciones.
- El Chrome anónimo temporal y su perfil fueron cerrados/eliminados; no se usó el CDP ordinario `9222`.
- `SYN-DEL-E10` fue eliminado definitivamente; los cuatro documentos principales no fueron enviados a papelera.
- Ninguno de los 44 elementos preexistentes fue abierto o modificado.
- No hubo mutaciones en PORTAL-VETNEB, Git ni GitHub durante los experimentos descritos.

**Nota:** la documentación del cierre no constituye una verificación remota independiente actual del estado de Drive.

## 8. Auditoría estática comparativa de PORTAL-VETNEB

Se incorporan **solo** los hallazgos relatados en la conversación. El análisis completo con referencias por función y el plan PR-1…PR-11 está en el artefacto original de Claude y no fue recuperable como fuente íntegra para este archivo.

### 8.1. Controles identificados como positivos en código

- Separación de cookies por frontera, `HttpOnly`, tokens aleatorios de 256 bits almacenados como hash y rotación de token en login.
- Argon2id para contraseñas nuevas y migración del hash heredado al autenticarse.
- Filtro de origen para métodos inseguros con cookies de sesión.
- `clinicId` derivado de la sesión y acceso a informes de otra clínica con respuesta 404, evitando confirmar su existencia.
- Permisos y roles aplicados en el backend; validación de `?next=` en el frontend.
- CI con SHA fijados y permisos limitados según la auditoría relatada.

**Precisión:** la validación de ruta, firma del contenido y origen de URL firmada era **opcional**, bajo `?viewer=1`, y estaba limitada al visor del administrador; no se debe atribuir a las emisiones por defecto ni a clínica, particular o público.

### 8.2. Hallazgos reportados y recomendaciones condicionadas

| ID / tema | Evidencia comunicada | Riesgo o tarea posterior |
|---|---|---|
| **V-01 — Revocación de sesiones al cambiar contraseña** | En clínica y administrador, el cambio no revoca otras sesiones; un test conserva ese comportamiento. | Riesgo de persistencia de una sesión sustraída; prioridad reforzada para administrador. |
| **V-02 — Cobertura de auditoría** | No todos los accesos autenticados, URLs firmadas y cierres de sesión están auditados. **La revocación administrativa sí emite `auth.session.revoked`.** | Instrumentar eventos faltantes sin registrar datos sensibles. |
| **V-03 — `TRUST_PROXY`** | Valor por defecto `false`, sin exigencia de configuración de producción en el código revisado; valor productivo desconocido. | Confirmar topología y evitar rate limiting basado en IP incorrecta. |
| **CSP** | `Content-Security-Policy-Report-Only` con `'unsafe-inline'` y `'unsafe-eval'`; no se observó nonce efectivo en el código revisado. | PR independiente para madurar CSP efectiva, tras analizar reportes y compatibilidad. |
| **Caché de acceso público a informes** | Ruta pública que emite URL firmadas sin `Cache-Control` explícito en el handler; exclusión de `/api/public/*` del no-store general. | Verificar cabeceras reales ante proxy; proponer `no-store` en respuestas sensibles. |
| **Revocación de URL firmadas** | Revocar token de aplicación bloquea emisiones nuevas, pero URLs ya expedidas conservan su vigencia hasta vencimiento (15 min por defecto, configuración real pendiente). | Separar revocación del permiso de aplicación y caducidad de URL ya emitida. |
| **V-12 — Tokens de particulares** | Sin expiración temporal ni `revokedAt` en el esquema inspeccionado; control `isActive`. | Riesgo de acceso prolongado a informes y datos asociados si se filtra un token. |
| **V-13 — Auditoría de particulares** | Login y emisión de URLs firmadas no auditados; modelo sin actor «particular». | Ampliar taxonomía de actores y eventos. |
| **V-14 — Orden de subida** | Carga en almacenamiento antes de insertar en DB. | Investigar limpieza/consistencia ante error parcial. |
| **V-15 / V-16 — RLS y bucket** | Ausencia reconocida de RLS nativa; bucket preexistente no verificado como privado por el inicializador analizado. | No ejecutar RLS; requiere criterios de entrada de `AGENTS.md` y evidencia de infraestructura. |
| **V-18 — JSON-LD** | Marcado sin escape en ocho páginas con datos estáticos. | Evaluar contexto de inyección y controles; no inferir explotación. |
| **Otros P2/informativos** | Cookies de producción `SameSite=None`; posibles variaciones temporales en login; mecanismos de limitación y auditoría fail-open; confianza en MIME declarado; endpoint `/` revela entorno y `/health` es público. | Confirmar mitigaciones, condiciones de exposición y tests funcionales. |

La clasificación final de severidad requiere impacto, probabilidad y controles compensatorios; la **confianza en la evidencia** es un eje separado. Ninguno de estos hallazgos está confirmado en ejecución productiva en el material disponible.

### 8.3. Cobertura y deuda de verificación declaradas

- Recuento informado: **616 tests backend**, de los que **441 (72 %)** inspeccionan texto fuente y **126** ejercitan rutas. La clasificación procede de la auditoría de Claude; no fue recalculada aquí.
- **134 especificaciones E2E**, mayoritariamente visuales, sin prueba E2E de aislamiento interclínica en el censo comunicado.
- Áreas incompletas: parte de rutas de logística y administración, seguimiento de estudios de clínica, handlers de `frontend/src/app/api`, emisión/entrega del token de particular y evidencia productiva de headers, proxy, bucket, CSP y expiración de URLs firmadas.
- Validaciones ejecutadas durante la auditoría estática según lo comunicado: **ninguna**. `pnpm audit`: **NOT_RUN**. No atribuir `PASSED` por equivalencia con CI.

### 8.4. Hoja de ruta reportada (sin autorización de implementación)

La auditoría original propuso **11 PR independientes** con dependencias. Se preserva únicamente el orden de los primeros cinco que fue comunicado, sin inventar el alcance literal de los demás:

1. Fijar `Cache-Control: no-store` para la ruta pública sensible de informes.
2. Revocar las demás sesiones al cambiar contraseña, con especial atención al administrador.
3. Auditar accesos autenticados, emisión de URLs firmadas y actores particulares.
4. Verificar/exigir configuración de `TRUST_PROXY` para el despliegue productivo cuando corresponda.
5. Incorporar caducidad y revocación temporal a los tokens de particulares.

Otros trabajos identificados: CSP efectiva (PR autónomo), endurecimiento de subida/almacenamiento, controles y pruebas runtime, mejoras de auditoría y análisis de RLS **bloqueado hasta cumplir los criterios de entrada establecidos en `AGENTS.md`**. La enumeración exacta PR-6 a PR-11 **no se hallaba en el material compartido** y debe copiarse desde el artefacto original antes de usarla como plan ejecutivo.

## 9. Baseline y procedencia de VETNEB

**Baseline de la inspección local comunicado por Claude:** rama `style/drive-workspace-frames`, HEAD abreviado `b550da76`, índice vacío, 35 archivos modificados, 6 sin seguimiento y 5 stashes. El árbol se preservó; estos datos no equivalen a baseline del entorno actual.

**Referencia remota consultada para preparar el documento:** `main@e4fe86ce253dda60d7b420955ae6a2b7201047fe` (GitHub, 2026-11-10). El repositorio tiene `main` protegido. No se realizó ninguna escritura remota al crear este Markdown.

## 10. Riesgos residuales, próximos pasos y estado de entrega

- Experimentos que requieren identidad adicional: **E1 y E5**.
- Cobertura pendiente: valores de E6 con filtrado seguro, historial completo de E7, configuración y recepción de E9, y pruebas runtime de las brechas VETNEB.
- No elevar conclusiones del cliente a garantías internas de Google ni reportar cumplimiento normativo no auditado.
- Mantener este documento como **registro histórico de evidencia**, no como fuente normativa rectora que reemplace los documentos de seguridad del repositorio.
- Las mejoras de VETNEB requieren aprobación, PR por scope y validaciones según `AGENTS.md`.

### Estado de validaciones para esta entrega documental

| Control | Estado | Explicación |
|---|---|---|
| Revisión de Markdown y ausencia de secretos | PASSED | Documento construido únicamente con evidencias sanitizadas de la conversación. |
| Enlace directo al artefacto completo de Claude | NOT_AVAILABLE | El artefacto no fue accesible como fuente íntegra en esta sesión; no se incorporó un enlace con identificador privado. |
| Tests/backend/frontend de VETNEB | NOT_RUN | No corresponde a documentación histórica; no se ejecutaron. |
| Git local del usuario | NOT_AVAILABLE | Este entorno no tiene acceso al árbol `C:\PORTAL-VETNEB` de Windows. |
| Commit/PR/merge en GitHub | NOT_RUN | No se ejecutaron escrituras remotas. |

**Conclusión:** auditoría experimental REA + Drive declarada cerrada con **5 PASSED / 3 PARTIAL / 2 BLOCKED / 0 FAILED**, dentro del alcance indicado. La auditoría comparativa de VETNEB identifica riesgos y una hoja de ruta, **sin implementación ni validación productiva**.

## 11. Reconciliación de §8 con `main` (2026-12-15)

Continuación documental. Contrasta los hallazgos de §8.2 con `main@a59e98ad`. La numeración
`SEC-xx` es la de [AUDITORIA_SEGURIDAD_CAJA_BLANCA_ROADMAP_2026-11-11.md](AUDITORIA_SEGURIDAD_CAJA_BLANCA_ROADMAP_2026-11-11.md),
que absorbió y reclasificó los `V-xx` de este informe. Es lectura estática: no hay evidencia
runtime y ninguna fila equivale a verificación productiva.

Columna «Base»: **código** = leído en el árbol actual; **commit** = inferido del título y los
archivos del PR fusionado, sin releer el código.

| Hallazgo de §8.2 | SEC | Estado en `main` | Base |
|---|---|---|---|
| V-01 revocación al cambiar contraseña | SEC-01 | Cerrado: `changeClinicUserPasswordAndRevokeOtherSessions` y `changeAdminPasswordAndRevokeOtherSessions` | código |
| V-02 / V-13 auditoría | SEC-07 | Cerrado en eventos de particular y logout (#2029); log de particular acotado a sus eventos (#2057). `writeAuditLog` presente en las rutas de particular (7 usos) y clínica (10) | código + commit |
| V-03 `TRUST_PROXY` | SEC-02 | **Abierto.** `ENV.trustProxy` cae a `false` sin `TRUST_PROXY`/`TRUST_PROXY_CHAIN`; `registerSignedClientIp` sólo actúa con `CLIENT_IP_SIGNING_SECRET` y, si falta, `request.ip` no cambia. El guard que exigía una de las tres variables en producción (#2064) hizo fallar el deploy y se revirtió (#2068); ya no existe en `env.ts`. EV-01 FAILED, acotado al deploy observado: el 2026-12-12 el log de arranque del intento de desplegar `150aea39` (que incluía #2064) en `portal-vetneb-backend-staging`, servicio de `api.vetneb.com.ar`, mostró que no tenía ninguna de las tres variables. Tras el revert el servicio quedó `live` en `f7e97aad` y las variables no se releyeron: su configuración actual no está verificada. La IP firmada no basta: el proxy de Next sólo firma con `CLIENT_IP_EDGE_CIDRS`, sin validar (E4 bloqueado); `TRUST_PROXY_CHAIN` exige rangos edge publicados que Render no garantiza. Postura aceptada: los topes críticos de login no dependen de la IP (#2010); permanecen el bucket compartido por IP y la atribución degradada en audit. Cierre: obtener una fuente de IP validada (E4) y reponer el fail-fast | código + acta |
| CSP | SEC-11 | **Implementado en `main`** (actualizado el 2026-12-26, §11.10): #2125 (PR-SEC-15c) emite `Content-Security-Policy` enforced, con nonce por documento, sin `'unsafe-eval'` en producción y conservando `'unsafe-inline'`. El sink de reportes se mantiene. Fusionada con precondiciones abiertas; en producción verificada sólo la superficie pública (§11.10) | código |
| Caché de informes públicos | SEC-04 | Cerrado: hook `onRequest` fija `cache-control: no-store` en todas las respuestas del plugin (#2024) | código |
| URLs firmadas / revocación | SEC-10 | Acotado: `SIGNED_URL_MAX_EXPIRES_IN_SECONDS = 900` validado en `env.ts` (#2028); vencimiento obligatorio del token público (#2045). Una URL ya emitida sigue vigente hasta expirar, por diseño | código + commit |
| V-12 tokens de particular | SEC-03 | Cerrado: `expires_at`/`revoked_at` (#2047); login y sesión comprueban ambos campos (#2048); migración 0032 aplicada en producción (#2051) | código + commit |
| V-14 orden de subida | SEC-09 | Cerrado: `runReportPersistence` agrupa en una transacción el bloqueo del token, el informe, el vínculo, el seguimiento, la notificación y el audit; si falla, `compensateUnpersistedUpload` borra el objeto sólo si la ruta es exacta y no está referenciada, y ante commit ambiguo relee por `storagePath`. Los casos `preserved_*` dejan el objeto a propósito y se registran. Inventario de huérfanos de sólo lectura para admin (#2030–#2035) | código |
| V-15 / V-16 bucket y RLS | SEC-18 | **Parcial.** `ensureStorageBucketExists` registra `STORAGE_BUCKET_NOT_PRIVATE` (warn) si el bucket existente tiene `public !== false`, y continúa sin corregirlo ni abortar; si no existe lo crea con `public: false`. No hay alerta sobre ese evento. EV-02 PASSED el 2026-12-14 para el bucket `reports`: `public=false`, sin policies de Storage y RLS activa en `storage.objects`; la correspondencia con el backend live es temporal, no por identificador. El bucket observado no tenía `file_size_limit` ni `allowed_mime_types`. Desde #2111 el inicializador fija ambos sólo al **crear** un bucket; el existente no se modificó ([límites](../implementation/PR-SEC-18-storage-bucket-limits.md)). No se probó acceso anónimo por HTTP. **RLS de `public` sigue BLOQUEADA** por §14 | código + acta |
| V-18 JSON-LD | SEC-17 | Cerrado: los `dangerouslySetInnerHTML` JSON-LD usan `serializeJsonLd` (#2026) | código |
| Cookies `SameSite=None` | SEC-12 | Cerrado: `cookieSameSite: "lax"` | código |
| Fail-open de rate limit y logs no-op | SEC-06 | Cerrado: 0 usos de `request.log.`/`app.log.` en `server/`; login de clínica, admin y particular responde 503 con `Retry-After` si el store de rate limit falla | código |
| Errores PostgreSQL con mensaje crudo | SEC-05 | Cerrado: los SQLSTATE 23505/23503/22P02/42703 responden el mensaje fijo `Solicitud inválida` (#2023) | código |
| Confianza en MIME declarado | SEC-15 | Cerrado: `supabase.ts` rechaza con 400 si `detectDocumentMime` no coincide con el MIME declarado (#2044) | código |
| `/` y `/health` | SEC-16 | Cerrado: `GET /` responde sólo `success` y `service`; `/health` y `/api/health` sólo `success` y `status` (allowlist, #2027). El detalle (`checks`, `uptimeSeconds`, latencia) vive en `/api/admin/system/health`, que autentica admin. Las sondas públicas siguen revelando si la app está degradada; no es un hallazgo | código |
| Sesión sin vencimiento / inactividad | SEC-14 / SEC-13 | `expiresAt` nulo ⇒ expirada (`session-expiry.ts`); tope de `SESSION_TTL_HOURS` e inactividad admin (#2000) | código |
| MFA y estado «deshabilitado» | SEC-13 | **Implementado en `main`** (actualizado el 2026-12-22 contra `3a942390`; detalle en §11.4): segundo factor WebAuthn para admin, step-up en acciones sensibles y deshabilitación de cuentas de admin, usuario de clínica y clínica. **Pendiente de operación:** la obligatoriedad (`ADMIN_MFA_REQUIRED`) no se activó en este trabajo y no hay evidencia runtime del login ni de una ceremonia WebAuthn real; D7 (sesión admin de 8 h como máximo) implementada después (#2105, contrastada el 2026-12-23 contra `81e22805`); D11 (aviso por email de cambios de factores) implementada (#2108), sin evidencia de entrega real | código + catálogo de la base |
| Datos de paciente en auditoría y logs (hallazgo del roadmap, no de §8.2) | SEC-08 | **Cerrado en escritura y lectura:** la metadata del audit de subida de informe ya no incluye `patientName` y el log de fallo de notificación registra sólo el nombre del error (#2025; contrastado el 2026-12-23 contra `81e22805`). Las lecturas y exportaciones omiten `patientName` (#2107). **Riesgo residual:** las filas `report.uploaded` anteriores no se modificaron ([PR-SEC-03](../implementation/PR-SEC-03-report-audit-privacy.md)); #2110 agregó un saneador offline ([runbook](../ops/REPORT_AUDIT_PATIENT_NAME_SANITIZE_RUNBOOK.md)); ejecutarlo es R3 [MANUAL-NICO], no hay acta de ejecución y no se consultó cuántas filas hay en ninguna base. `fileName` se conserva y puede contener un nombre | código |

### 11.1. Pendientes del experimento Drive

Sin cambios respecto de §10: E1 y E5 necesitan una segunda identidad; E6 necesita captura de
valores con redacción previa; E7 y E9 siguen PARTIAL. Los equivalentes en VETNEB (valores de
cookies, vigencia de URLs y tokens, cabeceras, IP de cliente) están en §4 de
[security-open-items-status-2026-12-14.md](../implementation/security-open-items-status-2026-12-14.md)
y requieren delegación R3.

### 11.2. Estado de validaciones de esta sección

| Control | Estado |
|---|---|
| Lectura estática de código y `git log` | PASSED (sólo lectura) |
| Tests, `pnpm audit`, E2E | NOT_RUN (docs-only) |
| Evidencia runtime de staging/producción | BLOCKED (sin delegación R3) |

### 11.3. SEC-13 tras PR #2080 y control operativo de despliegue

Actualiza sólo la fila SEC-13 de §11, contra `main@74fb4f7a`. El resto de la tabla conserva su
contraste contra `a59e98ad`.

[PR #2080](https://github.com/LABVETNEB/PORTAL-VETNEB/pull/2080) (PR-SEC-19b, fusionado el
2026-12-17 como `9402cc3f`;
[documento de implementación](../implementation/PR-SEC-19b-admin-mfa-schema.md)) agregó en
`drizzle/schema.ts` y en la
[migración 0033](../../drizzle/migrations/0033_admin_mfa_schema.sql):

- tablas `admin_mfa_credentials`, `admin_mfa_recovery_codes` y `admin_auth_challenges`;
- columnas `mfa_verified_at`, `mfa_credential_id` y `step_up_at` en `admin_sessions`.

**SEC-13 sigue Parcial:** es sólo schema; ningún flujo pide ni verifica un segundo factor.

**Aplicación de 0033.** El PR no aplicó la migración, y su documento declara que no se ejecutó contra
ninguna base. Nico informó después una aplicación manual en Supabase. No tiene acta versionada ni se
verificó para esta actualización: no constituye evidencia productiva ni dice nada sobre otras bases
(`AGENTS.md` §17).

**Control operativo nuevo: orden entre migración y despliegue.** No es un hallazgo `V-xx` ni `SEC-xx`
ni modifica ninguna clasificación. Origen informado por Nico, sin acta versionada: al fusionar #2080,
Render desplegó sin migrar y el login admin falló, porque las consultas a `admin_sessions` incluyen
las columnas nuevas. Regla: aplicar los cambios aditivos de schema antes de fusionar. Una verificación
automática en el build está en preparación y **no está en `main` ni activada en Render**; mientras
tanto el control es manual.

| Control | Estado |
|---|---|
| Lectura estática de código y metadatos del PR #2080 | PASSED (sólo lectura) |
| Tests, `pnpm audit`, E2E | NOT_RUN (docs-only) |
| Verificación de la migración 0033 en bases reales | NOT_RUN |

### 11.4. SEC-13 al 2026-12-22

Reemplaza el estado «Parcial» de §11.3, que queda como registro histórico. Contraste contra
`main@3a942390`; el resto de la tabla de §11 no se releyó.

| Bloque | PR en `main` |
|---|---|
| Segundo factor WebAuthn, revocación, recuperación, UI y gestión de credenciales | #2083, #2084, #2085, #2088 (incluyen lo fusionado antes en ramas intermedias) |
| Step-up, obligatoriedad opcional y deshabilitación de cuentas (schema, enforcement, rutas, UI, efectos públicos, tokens) | #2102 |
| Creación de sesiones serializada con la deshabilitación y revocación al reactivar | #2103 |

D7 a D11 fueron confirmadas el 2026-12-21. D8, D9 y D10 siguen lo que hace el código; D7 (sesión admin de
8 h como máximo) y D11 (notificación de cambios de factores) no estaban implementadas en `3a942390`.

**Actualización 2026-12-23 (`main@81e22805`).** D7 está implementada en
[#2105](https://github.com/LABVETNEB/PORTAL-VETNEB/pull/2105)
([documento](../implementation/PR-SEC-19-d7-admin-session-max.md)); las sesiones emitidas antes del
despliegue conservan su vencimiento, y no hay evidencia runtime. D11 está implementada en
[#2108](https://github.com/LABVETNEB/PORTAL-VETNEB/pull/2108)
([documento](../implementation/PR-SEC-19-d11-admin-mfa-change-notice.md)), sin evidencia de entrega real.
La sección «Estado» del [ADR PR-SEC-19](../architecture/PR-SEC-19-mfa-account-lifecycle-adr.md) recoge
ambas. Operación y
despliegue: [runbook](../ops/ACCOUNT_DISABLE_RUNBOOK.md) y
[checklist](../ops/SEC13_ROLLOUT_CHECKLIST.md).

**Base consultada (2026-12-22).** En el único proyecto Supabase de la cuenta, por lectura del
catálogo: 0033 ya estaba aplicada. 0034 faltaba con #2102 fusionado; se aplicó con autorización de
Nico y se verificó (9 columnas, 3 checks, 3 claves foráneas, ninguna cuenta deshabilitada). El rollback
de 0034 no se ensayó antes de aplicarla. La correspondencia entre ese proyecto y el backend live no se
comprobó por identificador, así que estas lecturas no son evidencia atribuible a un deploy.

| Control | Estado |
|---|---|
| Schema de 0033 y 0034 en la base del backend productivo | BLOCKED (falta atar el proyecto consultado a un deploy) |
| Login de admin y clínica en producción tras #2102/#2103 | NOT_RUN |
| Ceremonia WebAuthn con autenticador real y ensayo de break-glass | NOT_RUN |
| Activación de `ADMIN_MFA_REQUIRED` | NOT_RUN |
| E2E de la UI de cuentas y MFA con navegador en local | NOT_RUN |

### 11.5. Pendientes al 2026-12-23 (`main@bdd640f4`)

No se identificó código de los hallazgos de §8.2 que pueda implementarse hoy sin una precondición
externa. Sólo se releyó lo que tocan #2110 y #2111; el resto resume las filas anteriores.

| Pendiente | Precondición | Actor |
|---|---|---|
| SEC-11: decidir PR-SEC-15c (enforced); PR-SEC-15b ya está publicada (§11.9) | Decisión sobre la cobertura de §11.9 | Decisión: Nico. Código: agente con autorización R2 |
| SEC-02: fuente de IP de cliente validada y reponer el fail-fast | E4 bloqueado | Infraestructura (Nico) |
| SEC-08: sanear las filas históricas | Backup vigente y entorno nombrado | [MANUAL-NICO], R3 |
| SEC-18: límites en el bucket existente | Entorno nombrado | [MANUAL-NICO], R3 |
| SEC-18: alerta sobre `STORAGE_BUCKET_NOT_PRIVATE` | No hay sistema de alertas | Decisión de Nico |
| SEC-18: RLS | Criterios de entrada de `AGENTS.md` §14 | BLOCKED |
| SEC-13: verificación operativa (§11.4) | Deploy identificado y autenticador real | [MANUAL-NICO], R3 |
| Smoke cross-tenant CT-01..CT-16 | Entorno y datos de prueba nombrados | Delegación R3 |
| Drive E1, E5 (BLOCKED) y E6, E7, E9 (PARTIAL) | §11.1 | Experimento, fuera del repositorio |

### 11.6. E2E de la UI de cuentas y MFA (2026-12-24, `main@f97b9efc`)

[PR #2113](https://github.com/LABVETNEB/PORTAL-VETNEB/pull/2113), fusionada, agrega
`admin-mfa-account-lifecycle.spec.ts` a la cohorte `smoke`: segundo factor en el login, recuperación,
step-up con reintento y cancelación, deshabilitar/reactivar y autenticador de respaldo. Los endpoints
de seguridad y la ceremonia WebAuthn son fabricados: prueba el cableado de la UI, no el servidor, un
autenticador real ni producción. Actualiza la última fila de §11.4; el resto de §11.4 y §11.5 no
cambia.

El head verificado `c8cdeae2` tiene el mismo árbol git que `main@f97b9efc`.

| Control | Estado |
|---|---|
| Spec nuevo y `admin-c19-batch-2.spec.ts`, local (17 casos, `next dev`, Chromium 1248, sobre `9d8a4415`) | PASSED |
| `validate-frontend` sobre `c8cdeae2` | PASSED en el intento 2 |
| `E2E Completeness` (`e2e:full`) sobre `c8cdeae2` | PASSED |

En el intento 1 de `frontend-heavy-validation` falló un caso de `dashboard-global-search.spec.ts`
(«admin Informes … opens report 7435»: el detalle no apareció en 25 s). No se reprodujo en 8
repeticiones locales y la causa no se determinó: queda como posible intermitencia.

La corrida completa incluye las cohortes del paso 9 del
[checklist SEC-13](../ops/SEC13_ROLLOUT_CHECKLIST.md), pero no reemplaza su verificación en navegador
contra un backend real.

### 11.7. MFA contra backend real en entorno local (2026-12-24, `main@f97b9efc`)

Recorrido temporal (no versionado) con frontend en `next dev`, backend y PostgreSQL 17 locales
migrados desde cero, datos sintéticos, Storage simulado y autenticadores virtuales WebAuthn de
Chromium. Servidor y ceremonias fueron reales; el autenticador y el dominio, no. No es evidencia de
staging ni de producción.

| Control | Estado |
|---|---|
| Alta de dos autenticadores; el segundo exige step-up y entrega los códigos | PASSED |
| Contraseña sola no abre sesión admin; login con segundo factor sí | PASSED |
| Cuenta admin y de clínica: step-up cancelado no deshabilita | PASSED |
| Cuenta admin y de clínica: deshabilitar cierra la sesión y bloquea el login | PASSED |
| Cuenta admin y de clínica: reactivar no revive la sesión y permite login nuevo | PASSED |
| Recuperación con código revoca los autenticadores anteriores; el código no se reutiliza | PASSED |
| Break-glass y `ADMIN_MFA_REQUIRED=true` | NOT_RUN |

El vencimiento del step-up se forzó editando la marca de la sesión en la base de prueba. La fila de
§11.4 sobre autenticador real y break-glass sigue en NOT_RUN.

### 11.8. Verificaciones desde sesión remota (2026-12-25, `main@a1d25ef`)

**Operador:** agente Claude Code en una sesión remota, a pedido de Nico. Las consultas a Render fueron
de sólo lectura; las horas son UTC.

**SEC-11: PR-SEC-15b se publicó antes de la fecha fijada.**
[PR #2121](https://github.com/LABVETNEB/PORTAL-VETNEB/pull/2121) (nonce, sin `'unsafe-eval'`, sigue en
Report-Only) indicaba no publicar antes del 2026-12-25 14:48Z. El despliegue automático de Render lo
dejó `live` en `portal-vetneb-frontend-staging` (`dep-dcml9u3bc2fs73c99bq0`, commit `5f19ae0`) el
2026-12-24 a las 17:25Z, unas 21 h 23 min antes. Según
[ACTA-EV-01](../implementation/ACTA-EV-01-production-client-ip-source-2026-12-11.md), ese servicio
atiende `www.vetneb.com.ar` (no releído). La observación de PR-SEC-15a con la política anterior quedó en
unos 13 días en lugar de 14.

**Reportes CSP.** En los registros de aplicación de ese servicio, consultados el 2026-12-25 a las 03:28Z
con el filtro `csp-report`, no hubo ningún evento. Los registros disponibles empiezan el 2026-12-18: el
tramo 2026-12-11 a 2026-12-18 no se pudo revisar. Cero eventos no prueba ausencia de violaciones; sigue
sin control positivo desde un navegador real. No alcanza para decidir PR-SEC-15c.

**MFA obligatorio en local.** Backend y PostgreSQL 16 locales migrados desde cero, un admin sintético sin
autenticador y peticiones HTTP sin navegador. La app se levantó sin el preflight de Storage. No es
evidencia de staging ni de producción.

| Comprobación | `ADMIN_MFA_REQUIRED=false` | `ADMIN_MFA_REQUIRED=true` |
|---|---|---|
| Login con contraseña | 200, emite `admin_session_id` | 200 `mfaRequired`, emite sólo `admin_mfa_challenge` |
| `GET /api/admin/auth/me` y `/api/admin/clinics` | 200 | 401 |
| Filas en `admin_sessions` | 1 | 0 |

No se probó el alta del primer autenticador ni el login completo con `true`. El script de break-glass no se
ejecutó contra ninguna base: su runbook lo reserva a una persona.

**CI sobre el mismo árbol.** El head `912c9ab3` de
[PR #2116](https://github.com/LABVETNEB/PORTAL-VETNEB/pull/2116) tiene el mismo árbol git que
`main@a1d25ef`, y en él pasaron `validate-backend`, `validate-frontend` y `E2E Completeness`
(`e2e:full`, que incluye las cohortes `visual-contract`, `admin-mobile` y `extended`).

| Control | Estado |
|---|---|
| Fila «Break-glass y `ADMIN_MFA_REQUIRED=true`» de §11.7: `true`, primer paso del login | PASSED (local) |
| Misma fila: alta y login completo con `true` | NOT_RUN |
| Misma fila: break-glass contra PostgreSQL | NOT_RUN |
| Tests unitarios de MFA obligatorio y break-glass (9 casos) | PASSED |
| Cohortes del bloque E sobre `a1d25ef` (por árbol idéntico en CI) | PASSED |
| Verificación en navegador del bloque E contra backend real desplegado | NOT_RUN |

### 11.9. CSP en producción (2026-12-26, `main@a9a054de`)

[Acta](../implementation/ACTA-SEC-11-csp-production-verification-2026-12-26.md). Actualiza SEC-11 en
§11 y §11.5, y agrega a §11.8 el control positivo desde un navegador real.

| Control | Estado |
|---|---|
| 12 rutas públicas sin violaciones (Chromium de escritorio) | PASSED |
| 10 módulos de admin y 5 de clínica con usuarios de prueba | BLOCKED (se observaron con cuentas reales; no computa, §17) |
| Reporte de una violación provocada desde Chrome instalado hasta los registros | PASSED |
| Panel de particular, Firefox, Safari y móviles | NOT_RUN |
| PR-SEC-15c (política enforced) | NOT_RUN |

### 11.10. CSP obligatoria fusionada (2026-12-26, `main@2ee4e7bf`)

[PR #2125](https://github.com/LABVETNEB/PORTAL-VETNEB/pull/2125) fusionada a las 05:45Z
([documento](../implementation/PR-SEC-15c-csp-enforce.md)). Actualiza la última fila de §11.9, que
queda como registro histórico. Sobre `bef394ed` pasaron todos los checks, incluida `E2E Completeness`,
con datos fabricados. Se fusionó sin los paneles de producción con cuentas de prueba, sin el panel de
particular ni otros navegadores, y con menos de dos semanas de observación de la política con nonce.

| Control | Estado |
|---|---|
| Política obligatoria en `main` | PASSED (lectura) |
| Deploy del frontend: `dep-dcnl92a9lscs73btvoi0`, commit `2ee4e7bf`, `live` 05:47Z | PASSED |
| Superficie pública (15 rutas, anchos 1366 y 390, Chrome, 05:48–05:50Z): sin bloqueos ni errores de página, service worker registrado | PASSED |
| Registros del frontend 05:46–05:50Z sin `csp-violation` | PASSED (lectura) |
| Paneles con la política obligatoria, con cuentas de prueba (§17) | BLOCKED: no existen cuentas de prueba |
| Panel de particular, vista previa y descarga de informes | NOT_RUN |

Informativo, no es evidencia (§17, cuenta real): a las 05:52Z el login de admin funcionó y la carga
de sus 10 módulos no registró bloqueos en el navegador ni en los registros del frontend.
Lo mismo a las 06:00Z con el login de clínica y sus 5 módulos.

Pendiente de SEC-11: verificar con cuentas de prueba los paneles (incluido particular) y la vista
previa y descarga de informes.

### 11.11. Pendientes al 2026-12-26 (`main@42eaeb55`)

Reemplaza la lista de §11.5. No se releyó código: resume §11 a §11.10.

**CSP obligatoria, lectura posterior.** Registros del frontend entre las 05:46Z y las 14:35Z, con
`2ee4e7bf` todavía `live`: ningún evento `csp-violation` (PASSED, sólo lectura). Cero eventos no prueba
que no haya habido bloqueos.

| Pendiente | Precondición | Actor |
|---|---|---|
| SEC-11: paneles (incluido particular) y vista previa y descarga de informes en producción | Cuentas e informes de prueba | Cuentas: Nico. Recorrido: agente con delegación R3 |
| SEC-11: CSP en Safari real y en dispositivos móviles (§11.13) | Dispositivos | Nico |
| SEC-13: atar el schema 0033 y 0034 a la base del backend productivo (BLOCKED, §11.4) | Deploy identificado | [MANUAL-NICO], R3 |
| SEC-13: login de admin y clínica en producción con cuentas de prueba (§11.4; en §11.10 sólo informativo) | Cuentas de prueba | Agente con delegación R3; inicios de sesión: Nico |
| SEC-13: obligatoriedad, autenticador real, break-glass y navegador contra el backend desplegado (§11.4, §11.8) | Deploy identificado y autenticador real | [MANUAL-NICO], R3 |
| SEC-13: break-glass contra PostgreSQL (§11.8) | Base local; su runbook lo reserva a una persona | [MANUAL-NICO] |
| SEC-13: entrega real del aviso de factores (D11) y vencimiento de sesión admin (D7) | Deploy identificado | [MANUAL-NICO], R3 |
| SEC-02: fuente de IP de cliente validada y reponer el fail-fast | E4 bloqueado | Infraestructura (Nico) |
| SEC-08: sanear las filas históricas | Backup vigente y entorno nombrado | [MANUAL-NICO], R3 |
| SEC-18: límites en el bucket existente | Entorno nombrado | [MANUAL-NICO], R3 |
| SEC-18: probar el acceso anónimo por HTTP al bucket (§11) | Entorno nombrado | Agente con delegación R3 |
| SEC-18: alerta sobre `STORAGE_BUCKET_NOT_PRIVATE` | No hay sistema de alertas | Decisión de Nico |
| SEC-18: RLS | Criterios de entrada de `AGENTS.md` §14 | BLOCKED |
| Smoke cross-tenant CT-01..CT-16 | Entorno y datos de prueba nombrados | Delegación R3 |
| Drive E1, E5 (BLOCKED) y E6, E7, E9 (PARTIAL) | §11.1 | Experimento, fuera del repositorio |

### 11.12. MFA obligatorio en local (2026-12-26, `main@42eaeb55`)

Cierra la fila «alta y login completo con `true`» de §11.8. Backend y PostgreSQL 17 locales migrados
desde cero, frontend en build productivo (`next start`), Chromium con autenticadores virtuales,
Storage simulado, sin correo y datos sintéticos. El código de recuperación se insertó en la base de
prueba; el break-glass no se ejecutó. No es evidencia de staging ni de producción.

| Comprobación | Estado |
|---|---|
| Con MFA opcional: alta de dos autenticadores; el segundo exige step-up | PASSED (local) |
| Al activar `true`, una sesión abierta sólo con contraseña se rechaza y se borra | PASSED (local) |
| Con `true`: la contraseña sola no abre sesión y cada uno de los dos autenticadores sí | PASSED (local) |
| Con `true`: un admin sin autenticador no puede entrar (`Verificación no disponible`) | PASSED (local) |
| Con `true`: alta con código de recuperación y login con el autenticador nuevo | PASSED (local) |

Para activarlo en producción se confirma la secuencia de
[PR-SEC-19g](../implementation/PR-SEC-19g-admin-mfa-required.md): enrolar dos autenticadores por admin
antes de poner `true`. Un admin sin autenticador sólo entra con un código de recuperación, que para una
cuenta que nunca enroló emite el break-glass.

### 11.13. CSP en Firefox y WebKit (2026-12-26, `main@42eaeb55`)

Frontend `live` en `42eaeb55`. Firefox 162.0.1 y WebKit 27.2 de Playwright en Windows, sin iniciar
sesión ni enviar formularios, 15:24–15:29Z.

| Control | Estado |
|---|---|
| 15 rutas públicas en anchos 1366 y 390, por cada motor: política obligatoria, sin violaciones ni errores | PASSED |
| Navegación interna y registro del service worker | PASSED |
| Registros del frontend 14:35–15:30Z sin `csp-violation` | PASSED (lectura) |
| Safari real, dispositivos móviles y paneles en estos motores | NOT_RUN |

### 11.14. Pendientes al 2026-12-30 (`main@3ccba6b2`)

Reemplaza la lista de §11.11. Se leyeron los cambios de `main` posteriores a `42eaeb55` que tocan
`server/` o la seguridad del frontend, y los documentos enlazados. No se consultó producción ni staging.

**Qué cambió desde §11.11**

- **SEC-02 pesa más.** El directorio público admite 60 búsquedas y 60 perfiles por `request.ip` cada
  15 minutos, también cuando responde la caché
  ([#2139](https://github.com/LABVETNEB/PORTAL-VETNEB/pull/2139),
  [documento](../implementation/public-professionals-capacity.md)). Sin una IP de cliente validada, los
  visitantes pueden compartir ese cupo. Desde
  [#2135](https://github.com/LABVETNEB/PORTAL-VETNEB/pull/2135) el servidor lee el perfil, así que también
  lo consumen los bots que no ejecutan JavaScript
  ([documento](../implementation/public-destinations-and-profile-read.md)). Las variables productivas no
  se releyeron desde EV-01.
- **SEC-11: la evidencia pública quedó anterior al rediseño.** §11.10 y §11.13 se tomaron sobre
  `2ee4e7bf` y `42eaeb55`, antes de #2128 a #2135. No se repitieron sobre el sitio actual.
- **SEC-13: el efecto público de deshabilitar una clínica ya no es inmediato.** La caché de #2139 puede
  mostrarla en el directorio hasta 60 segundos más. Es un costo aceptado en su documento; no cambia el
  bloqueo del login ni de las sesiones.

| Pendiente | Precondición | Actor |
|---|---|---|
| SEC-02: fuente de IP de cliente validada y reponer el fail-fast | E4 bloqueado | Infraestructura (Nico) |
| SEC-13: atar el schema 0033 y 0034 a la base del backend productivo (BLOCKED, §11.4) | Deploy identificado | [MANUAL-NICO], R3 |
| SEC-13: login de admin y clínica en producción con cuentas de prueba | Cuentas de prueba | Agente con delegación R3; inicios de sesión: Nico |
| SEC-13: autenticador real, dos por admin, navegador contra el backend desplegado y obligatoriedad ([bloque operativo](../ops/SECURITY_OPERATIONS_BLOCK.md)) | Deploy identificado y autenticadores | [MANUAL-NICO], R3 |
| SEC-13: ensayo de recuperación y break-glass | Entorno no productivo nombrado | [MANUAL-NICO], R3 |
| SEC-13: entrega real del aviso de factores (D11) y vencimiento de sesión admin (D7) | Deploy identificado | [MANUAL-NICO], R3 |
| SEC-11: paneles (incluido particular) y vista previa y descarga de informes en producción | Cuentas e informes de prueba | Cuentas: Nico. Recorrido: agente con delegación R3 |
| SEC-11: repetir la superficie pública sobre el sitio rediseñado | Deploy identificado | Agente con delegación R3 |
| SEC-11: Safari real y dispositivos móviles | Dispositivos | Nico |
| Smoke cross-tenant CT-01..CT-16 | Entorno y datos de prueba nombrados | Delegación R3 |
| SEC-08: sanear las filas históricas | Backup vigente y entorno nombrado | [MANUAL-NICO], R3 |
| SEC-18: límites en el bucket existente | Entorno nombrado | [MANUAL-NICO], R3 |
| SEC-18: probar el acceso anónimo por HTTP al bucket | Entorno nombrado | Agente con delegación R3 |
| SEC-18: alerta sobre `STORAGE_BUCKET_NOT_PRIVATE` | No hay sistema de alertas en `main` | Decisión de Nico |
| SEC-18: RLS | Criterios de entrada de `AGENTS.md` §14 | BLOCKED |
| Drive E1, E5 (BLOCKED) y E6, E7, E9 (PARTIAL) | §11.1 | Experimento, fuera del repositorio |

**Pendientes que §11.11 no listaba**

| Pendiente | Estado | Fuente |
|---|---|---|
| Restore drill y rollback drill observados; son criterio de entrada de RLS | BLOCKED (falta entorno no productivo) | [Objetivos RPO/RTO](../ops/data-recovery-objectives.md) |
| Atributos de `Set-Cookie` y vigencia real de sesiones, URLs firmadas y tokens | BLOCKED (falta delegación R3 y usuario de prueba) | [Estado de pendientes, §4](../implementation/security-open-items-status-2026-12-14.md) |
| Acta de cabeceras HTTP productivas, parcial y provisoria | Sin ratificar | [Acta](../implementation/ACTA-production-http-headers-2026-12-12.md) |
| Revisión de los archivos de rutas del backend; #2069 y #2070 cubrieron sólo una parte | Lectura hecha el 2026-12-30; hallazgos corregidos en `main` (§11.15) y rutas nuevas revisadas (§11.16) | [Roadmap, §8](AUDITORIA_SEGURIDAD_CAJA_BLANCA_ROADMAP_2026-11-11.md) |

**PR abierta** (fusionada el 2026-12-31; ver §11.16). [#2141](https://github.com/LABVETNEB/PORTAL-VETNEB/pull/2141) no está en `main` y no cierra
ninguna fila. Agrega correo ante errores 5xx y control de disponibilidad, pero no avisa por
`STORAGE_BUCKET_NOT_PRIVATE`. Su acta de las migraciones 0035 y 0036 aporta indicios de que la base
consultada es la del backend publicado; no identifica el deploy, así que la fila de 0033 y 0034 sigue
BLOCKED. Al fusionarse habrá que releer SEC-11 (service worker y páginas públicas nuevas).

| Control de esta sección | Estado |
|---|---|
| Lectura de código, historial y documentos | PASSED (sólo lectura) |
| Tests, `pnpm audit`, E2E | NOT_RUN (docs-only) |
| Evidencia runtime de staging o producción | NOT_RUN |

### 11.15. Revisión de las rutas del backend (2026-12-30, `main@3ccba6b2`)

Se leyeron los handlers de los 40 archivos de `server/routes/` (clínica, logística, administración,
particular y públicas) y, por muestreo, los servicios y repositorios que usan. No se consultó producción
ni staging. No se cambió código.

**Sin hallazgo.** En las rutas de clínica la clínica sale de la sesión y las consultas revisadas filtran
por ella; no se vio acceso cruzado. Las rutas de administración autentican antes de operar. Particular
queda limitado a su token y a su informe vinculado.

**Hallazgos.** El detalle técnico no se publica mientras sigan abiertos, porque el repositorio es público.
La prioridad es sugerida.

| Id | Área | Prioridad | Evidencia | Estado |
|---|---|---|---|---|
| RR-01 | Cobertura de la reconfirmación MFA en acciones sensibles de admin; exige una sesión admin válida | P2 | Reproducido en local | Corregido en `main` (#2145); despliegue sin verificar |
| RR-02 | Datos que conserva el registro de intentos de acceso fallidos | P2 | Reproducido en local | Corregido en `main` (#2145); despliegue sin verificar |
| RR-03 | Exportaciones CSV: contenido no confiable en celdas | P3 | Reproducido en local | Corregido en `main` (#2145); despliegue sin verificar |
| RR-04 | Diferencias observables en el login | P3 | Reproducido en local | Corregido en `main` (#2145); despliegue sin verificar |
| RR-05 | Logística: consistencia de estados y de su auditoría, dentro de la propia clínica | P3 | Lectura de código | Corregido en `main` (#2145); despliegue sin verificar |
| RR-06 | Logística: consumo de memoria de una caché, con usuario autenticado | P3 | Lectura de código | Corregido en `main` (#2145); despliegue sin verificar |
| RR-07 | Auditoría: acciones sobre tokens de particular y emisión de enlaces a clínica y admin sin evento | P3 | Lectura de código | Corregido en `main` (#2145); despliegue sin verificar |

**Correcciones (actualizado el 2026-12-31, §11.16).** Las siete están en `main` desde
[#2145](https://github.com/LABVETNEB/PORTAL-VETNEB/pull/2145)
([detalle](../implementation/PR-SEC-RR-backend-routes-review-fixes.md)). Cada hallazgo se cierra con el
despliegue verificado. Las filas ya guardadas por RR-02 no se revisaron.

| Control de esta sección | Estado |
|---|---|
| Lectura de los handlers de `server/routes/` | PASSED (sólo lectura) |
| Reproducción de RR-01 a RR-04 con dependencias simuladas y datos sintéticos | PASSED (local) |
| Reproducción de RR-05 a RR-07 | NOT_RUN |
| Tests del repositorio, `pnpm audit`, E2E | NOT_RUN (docs-only) |
| Evidencia runtime de staging o producción | NOT_RUN |

### 11.16. Rutas nuevas de #2141 y relectura (2026-12-31, `main@6e124094`)

Continúa §11.14 y §11.15. Se contrastaron en el código las correcciones RR-01 a RR-07 y se leyó lo que
agregó [#2141](https://github.com/LABVETNEB/PORTAL-VETNEB/pull/2141), que no había entrado en la revisión:
guía pública, verificación de informes, avisos por equipo, reporte de páginas caídas, correo de fallas,
service worker y cabeceras. No se consultó producción ni staging. Después de la revisión se corrigió RR-08.

**RR-01 a RR-07.** Las siete correcciones están en `main@6e124094` y sus tests pasan en local.

**Sin hallazgo en lo nuevo.** El dueño de un aviso sale de la sesión, nunca del pedido, y el servidor sólo
escribe a los servicios de avisos de los navegadores. La verificación de un informe no muestra paciente,
resultado ni archivo. Las consultas nuevas de la guía usan parámetros o textos fijos y excluyen clínicas no
publicadas. Los datos estructurados con texto de clínicas usan `serializeJsonLd` (SEC-17). El service
worker no guarda rutas privadas y los avisos no llevan datos.

**Hallazgos.** Descritos sin detalle técnico, igual que en §11.15. La prioridad es sugerida.

| Id | Área | Prioridad | Evidencia | Estado |
|---|---|---|---|---|
| RR-08 | Correo de fallas: un aviso del servidor puede llegar tarde o incompleto | P3 | Reproducido en local | Corregido en `main` ([#2148](https://github.com/LABVETNEB/PORTAL-VETNEB/pull/2148)); despliegue sin verificar |
| RR-09 | Avisos por equipo: siguen activos tras cambiar la contraseña o revocar sesiones. El aviso es genérico; amplía el riesgo ya aceptado para el cierre de sesión ([documento](../implementation/report-seals-push-alerts.md)) | P3 | Lectura de código | Corregido en `main` (#2150, §11.17); despliegue sin verificar |

**Corrección de RR-08.** Los errores del servidor y los avisos de página van en correos separados, cada uno con
su límite de uno por hora ([documento](../implementation/report-seals-push-alerts.md)).

**Qué cambia en los pendientes de §11.14.** Las filas que no figuran acá siguen igual.

| Pendiente | Cambio |
|---|---|
| SEC-02 | Suma tres cupos por `request.ip` cada 15 minutos: 60 verificaciones de informe, 120 eventos de la guía y 10 reportes de página. Sin IP de cliente validada, los visitantes pueden compartirlos y un QR auténtico puede no verificarse por cupo agotado |
| SEC-11 | La política CSP no cambió. `Permissions-Policy` pasó a `geolocation=(self)`. La repetición pendiente de la superficie pública debe incluir `/privacidad`, `/terminos`, `/verificar`, `/profesionales/ciudad/*` y el service worker nuevo |
| SEC-18, alertas | Ya hay correo ante respuestas 5xx, pero `STORAGE_BUCKET_NOT_PRIVATE` seguía sin aviso: se registra al arrancar y no produce una respuesta. Resuelto en §11.18 |
| SEC-13, schema 0033 y 0034 | Sigue BLOCKED. El arranque exige las tablas de 0035 y 0036; no comprueba las de 0033 ni las columnas de 0034 |

**Control de disponibilidad.** `uptime-monitor.yml` está programado cada 30 minutos. Entre la fusión de
#2141 (06:58Z) y las 18:31Z hubo una sola corrida programada, a las 15:13Z, exitosa. GitHub puede demorar
u omitir corridas: hoy no sirve para detectar una caída en media hora.

| Control de esta sección | Estado |
|---|---|
| Lectura de código, historial y corridas de GitHub | PASSED (sólo lectura) |
| Reproducción de RR-08 con datos sintéticos | PASSED (local) |
| Reproducción de RR-09 | NOT_RUN |
| Tests dirigidos de RR-01 a RR-07, rutas nuevas, avisos, sello, CSP y service worker (25 archivos) | PASSED (local). El guard de CSP se corrió en una copia limpia: en el árbol de trabajo falla por archivos ajenos sin versionar |
| `pnpm audit --prod` y `pnpm audit` sobre los manifiestos de `6e124094` | PASSED, sin vulnerabilidades conocidas |
| Checks requeridos de #2141, #2145 y #2146 | PASSED (lectura) |
| `typecheck`, `typecheck:test`, empaquetado del backend con `esbuild` y auditoría de superficie pública, con RR-08 corregido | PASSED (local) |
| Suite del repositorio con RR-08 corregido | PASSED (local): 6.307 y 1 omitido, sin los 16 archivos de PostgreSQL |
| 16 archivos de PostgreSQL | BLOCKED en local (sin la base aislada `portal_vetneb_ci`); los ejecuta el CI |
| E2E | NOT_RUN (sin cambios de frontend) |
| Despliegue de `6e124094` y evidencia runtime | NOT_RUN (requiere delegación R3) |

### 11.17. RR-09 corregido (2026-12-31, `main@1a0010da`)

RR-08 llegó a `main` con #2148. Nico decidió corregir RR-09 y no aceptarlo como riesgo.

**Corrección.** Los avisos por equipo de un usuario de clínica se dan de baja en la misma transacción que corta su
acceso: cambio de contraseña propio o desde administración, revocación de una sesión y deshabilitación del usuario o
de la clínica. Abarca todos los equipos de ese usuario, incluido el que usa en ese momento, porque una suscripción no
está atada a una sesión. Si la escritura falla, no se da de baja nada. No hay migración ni cambios de API.

**Fuera de la corrección.** Cerrar sesión no apaga los avisos (riesgo ya aceptado). Revocar la sesión de un particular
tampoco; sus avisos dependen de que el acceso siga vigente.

| Control de esta sección | Estado |
|---|---|
| Reproducción de RR-09: los tests nuevos fallan con el código anterior | PASSED (local, PostgreSQL 16 vacío y descartable) |
| Tests de contraseña, deshabilitación y avisos con la corrección | PASSED (local, misma base) |
| Suite completa, incluidos los archivos de PostgreSQL | PASSED (local): 6.400 de 6.401, 1 omitido |
| `typecheck`, `typecheck:test` y empaquetado del backend con `esbuild` | PASSED (local) |
| E2E | NOT_RUN (sin cambios de frontend) |
| Despliegue y evidencia runtime | NOT_RUN (requiere delegación R3) |

### 11.18. Correo si el bucket de informes es público (SEC-18, 2027-01-01, `main@389c6b33`)

RR-09 llegó a `main` con [#2150](https://github.com/LABVETNEB/PORTAL-VETNEB/pull/2150). Nico decidió agregar el aviso que §11.5, §11.11 y §11.14 dejaban pendiente. Cierra sólo la fila «alerta sobre
`STORAGE_BUCKET_NOT_PRIVATE`»; los límites del bucket existente, la prueba de acceso anónimo y RLS siguen igual.

**Cambio.** Al arrancar en producción con el bucket público sale un correo a `ALERT_EMAIL_TO`. No se espera su
entrega, no aborta el arranque y no modifica el bucket. Si el correo falla,
no hay destinatarios o no está configurado, queda `PUBLIC_BUCKET_ALERT_NOT_SENT`.

**Límite.** Se comprueba sólo al arrancar: si el bucket se hace público con el servidor en marcha, el aviso llega en
el próximo arranque.

| Control de esta sección | Estado |
|---|---|
| Tests del aviso, del correo y del inicializador del bucket | PASSED (local) |
| Servidor real en modo producción contra Storage y SMTP simulados: público, un correo; privado, ninguno; desarrollo, ninguno; SMTP caído o sin responder, arranca igual | PASSED (local) |
| Suite completa, incluidos los archivos de PostgreSQL | PASSED (local): 6.404 de 6.405, 1 omitido |
| `typecheck`, `typecheck:test`, empaquetado del backend con `esbuild` y auditoría de superficie pública | PASSED (local) |
| Entrega real del correo y estado actual del bucket productivo | NOT_RUN (requiere delegación R3) |

### 11.19. Relectura de `main` (2027-01-01, `main@389c6b33`)

Cubre lo que entró después de §11.16: el mapa nuevo de la ficha de clínica
([#2149](https://github.com/LABVETNEB/PORTAL-VETNEB/pull/2149)), textos públicos (#2147), esperas de E2E (#2151) y
dependencias (#2152). No se consultó producción ni staging.

**Mapa de la ficha de clínica: sin hallazgo.** Se carga sólo al abrir la ventana, dentro del panel. El estilo y los
íconos se sirven desde el portal; sólo los datos del mapa vienen de `tiles.openfreemap.org`, sin clave ni cuenta. Ese
servicio recibe la dirección IP, el origen del portal y la zona que se mira, no el nombre de la clínica ni la ruta del
panel (`Referrer-Policy`). No se muestra HTML del tercero. `/privacidad` lo nombra. La CSP no cambió.

**Dependencias: sin hallazgo.** Los 13 cambios de #2152 son versiones menores o parches. Los scripts de instalación
declarados siguen deshabilitados en `pnpm-workspace.yaml`.

**Observación: `connect-src` más amplio de lo necesario (P3, previa a #2149).** La CSP permite que el navegador se
conecte a cualquier dirección `https:`. En el código, los destinos externos son tres: los datos del mapa, el buscador de
direcciones (`apis.datos.gob.ar`) y el almacenamiento de informes. Limitarlo a esa lista agrega una barrera si alguna vez
se ejecuta código ajeno en la página; no corrige una falla conocida. Exige probar la vista previa de informes y la
ventana del mapa. Decisión de Nico.

**Control de disponibilidad: no cumple su horario.** Está programado cada 30 minutos. Entre las 06:58Z del 2026-12-31 y
las 18:05Z del 2027-01-01 hubo cinco corridas programadas, todas exitosas, separadas por entre 4,5 y 8,5 horas; se esperaban
unas 70. Una caída corta puede pasar inadvertida. Para detectarla en minutos hace falta un servicio de monitoreo
externo al repositorio. Decisión de Nico.

**Qué cambia en los pendientes de §11.14.** Las filas que no figuran acá ni en §11.16 siguen igual.

| Pendiente | Cambio |
|---|---|
| SEC-18: alerta sobre `STORAGE_BUCKET_NOT_PRIVATE` | Cerrado en código (§11.18); falta ver la entrega real |
| SEC-11: paneles en producción | Sumar la ventana del mapa de la ficha de clínica |
| SEC-11: `connect-src` | Nuevo; decisión de Nico. Resuelto en `main` (§11.20) |
| Control de disponibilidad | Nuevo; decisión de Nico |

| Control de esta sección | Estado |
|---|---|
| Lectura de código, historial y corridas de GitHub | PASSED (sólo lectura) |
| `pnpm audit --prod` y `pnpm audit` sobre `389c6b33` | PASSED, sin vulnerabilidades conocidas |
| Checks requeridos de #2147, #2149, #2150, #2151 y #2152 | PASSED (lectura) |
| E2E | NOT_RUN en local |
| Despliegue de `389c6b33` y evidencia runtime | NOT_RUN (requiere delegación R3) |

### 11.20. `connect-src` limitado y servidor del frontend (2027-01-01, `main@1efaee5f`)

**`connect-src`.** Nico pidió limitarlo y llegó a `main` con
[#2154](https://github.com/LABVETNEB/PORTAL-VETNEB/pull/2154)
([detalle](../implementation/PR-SEC-15d-csp-connect-src.md)). Sólo quedan permitidos el portal, Supabase, los datos del
mapa y el buscador de direcciones. Falta confirmar que `SUPABASE_URL` de producción termina en `.supabase.co`: con un
dominio propio, el visor no podría abrir los PDF.

**Revisión del servidor del frontend.** Cubre un área que §8.3 declaraba incompleta: los handlers de
`frontend/src/app/api`, las dos acciones de servidor, `proxy.ts`, las lecturas del panel y de la guía pública en el
servidor, las redirecciones y los enlaces externos.

**Sin hallazgo.** Las acciones de servidor sólo leen y usan la sesión del navegador; el backend decide el acceso. La de
auditoría no entrega IP, agente ni metadatos completos. El destino posterior al login no sale del portal. El enlace al
mapa de una clínica sólo se guarda con `https:`. El proxy descarta la IP que envíe el navegador. En producción los
errores de lectura no registran rutas ni parámetros.

**Hallazgo.** Descrito sin detalle técnico, igual que en §11.15. La prioridad es sugerida.

| Id | Área | Prioridad | Evidencia | Estado |
|---|---|---|---|---|
| RR-10 | Reportes de CSP: pueden generar registros sin un tope en el tiempo, lo que taparía violaciones reales. No expone datos | P3 | Reproducido en local | Corregido en rama (§11.21), sin fusionar ni desplegar |

**Observación: `img-src` más amplio de lo necesario (P3).** Permite imágenes de cualquier dirección `https:`, una vía de
salida de datos que #2154 dejó abierta. En el código, las imágenes externas vienen de dos lugares: Supabase (fotos de
clínicas e informes en imagen) y `tile.openstreetmap.org` (mapa de respaldo). Se puede cerrar con una lista, igual que
`connect-src`. Decisión de Nico.

**Qué cambia en los pendientes de §11.14.** Las filas que no figuran acá, en §11.16 ni en §11.19 siguen igual.

| Pendiente | Cambio |
|---|---|
| SEC-11: `connect-src` | En `main` (#2154); despliegue sin verificar |
| SEC-11: paneles en producción | Sumar la apertura de un PDF y la ventana del mapa con la política nueva |
| SEC-11: `img-src` | Nuevo; decisión de Nico |
| RR-10 | Nuevo; decisión de Nico. Corregido en rama (§11.21) |

| Control de esta sección | Estado |
|---|---|
| Lectura de código e historial | PASSED (sólo lectura) |
| Reproducción de RR-10 con datos sintéticos | PASSED (local) |
| #2154: suite completa con PostgreSQL 16 local | PASSED: 6.401 de 6.402, 1 omitido |
| #2154: Chromium sobre el build de producción, servicios externos simulados | PASSED (local): PDF, mapa, búsqueda, respaldo con imágenes y host ajeno bloqueado |
| Checks requeridos de #2154 | PASSED (lectura) |
| Firefox y Safari con la política nueva | NOT_RUN |
| Despliegue de `1efaee5f` y evidencia runtime | NOT_RUN (requiere delegación R3) |

### 11.21. RR-10 corregido (2027-01-02, `main@c4c7bd2a`)

Nico pidió seguir con los cambios de esta auditoría. RR-10 está corregido en la rama `fix/csp-report-log-cap`, sin
fusionar ni desplegar ([detalle](../implementation/PR-SEC-15e-csp-report-log-cap.md)).

**Cambio.** En producción, cada violación distinta se registra una vez cada 10 minutos, con un máximo de 32 líneas. Si algo
quedó afuera, un resumen indica cuántas eran repetidas y cuántas no se mostraron. Las respuestas del endpoint, los datos
que se registran y la política CSP no cambian.

**Límite.** Muchas violaciones inventadas y distintas todavía pueden dejar afuera una real; el resumen avisa que el
registro de esa ventana está incompleto. El tope es por proceso.

**Qué cambia en los pendientes.** Al leer los registros de CSP, sumar `csp-violations-suppressed`: la cantidad de líneas
`csp-violation` ya no es la cantidad de violaciones. De los cambios de código anotados en §11.20 queda `img-src`, a
decisión de Nico.

| Control de esta sección | Estado |
|---|---|
| Los tests nuevos del tope fallan con el código anterior | PASSED (local) |
| Tests de CSP, invariantes de seguridad y censo de tests | PASSED (local) |
| Suite completa, incluidos los archivos de PostgreSQL | FAILED (local): 6.405 de 6.407, 1 omitido y 1 fallo ajeno al cambio, el límite de latencia del test del cupo del buscador. Ese archivo solo pasó 3 de 3 |
| `lint`, `typecheck` y `build` del frontend, `typecheck:test` y auditoría de superficie pública | PASSED (local) |
| `next start` con 600 reportes sintéticos y la ventana acortada a 6 segundos | PASSED (local): 32 líneas, un resumen y registro normal en la ventana siguiente |
| E2E | NOT_RUN (sin cambios de interfaz) |
| Despliegue y evidencia runtime | NOT_RUN (requiere delegación R3) |
