# Pendientes de seguridad — estado y requisitos (2026-12-14)

Documento docs-only. No ejecuta nada contra staging ni producción, y no cierra ningún control:
todo lo que describe sale del código en `main` (`0927a6b1`) o de actas ya registradas.

## 0. Actualización 2026-12-23 (`main@bdd640f4`)

Actualizó la fila C de §1 y el punto 2 de §6; el resto conserva su fecha.

- **C. MFA y ciclo de vida:** implementado en `main` (auditoría Drive §11.4; D7 en #2105, D11 en
  #2108). Pendiente de operación: enrolar autenticadores, ensayar recuperación y activar
  `ADMIN_MFA_REQUIRED`.
- **Restauración:** los objetivos RPO/RTO están documentados; no hay drill observado.
- Orden de los pasos manuales: [bloque operativo](../ops/SECURITY_OPERATIONS_BLOCK.md).

## 1. Bloques abiertos

| Bloque | Estado | Qué falta | Quién destraba |
|---|---|---|---|
| A. CSP | En observación | Cumplir la ventana (no antes del 2026-12-25 14:48Z), analizar, luego 15b y 15c | Tiempo; la captura diaria está programada |
| B. Bucket y RLS | EV-02 cerrado; RLS BLOCKED | Los criterios de §3 | Delegación R3 de Nico |
| C. MFA y ciclo de vida | Implementado en `main`; pendiente de operación | Enrolar autenticadores, ensayar recuperación y activar `ADMIN_MFA_REQUIRED` ([ADR](../architecture/PR-SEC-19-mfa-account-lifecycle-adr.md)) | Delegación R3 de Nico |
| D. Aislamiento entre clínicas | Local cubierto | Smoke CT-01..CT-16 en un entorno nombrado (§5) | Delegación R3 de Nico |
| E. Verificación productiva | Pendiente | Observar los valores de §4 | Delegación R3 de Nico |

La parte local de D está en [sec-20-cross-tenant-postgres-integration.md](sec-20-cross-tenant-postgres-integration.md).
Las dos observaciones que ese documento dejó sin corregir en logística se corrigieron en #2070.

A 2026-12-14 la observación CSP lleva 2 de 14 días y 0 eventos. No hay control positivo desde un
navegador real, así que cero eventos no demuestra que no haya violaciones.

## 2. Política de acceso a Storage (según el código)

- Un solo bucket (`SUPABASE_STORAGE_BUCKET`), con prefijos `clinics/<clinicId>/` (informes) y
  `clinic-avatars/<clinicId>/` (avatares).
- El backend accede con la clave de servicio. El acceso de lectura se entrega con URL firmada,
  después de autorizar en la aplicación (clínica, admin, particular, token público de informe y
  perfil público de profesionales).
- La vigencia de las URLs firmadas tiene un máximo de 900 s, validado al arrancar.
- El repositorio no contiene policies de `storage.objects` ni usa `getPublicUrl`.
- Si el bucket no existe, el arranque lo crea privado.
- **SEC-18:** si el bucket ya existe y no es privado, el arranque registra
  `STORAGE_BUCKET_NOT_PRIVATE` (nivel `warn`) y continúa; no lo corrige. No hay alertas sobre ese
  evento. Ver [PR-SEC-18](PR-SEC-18-storage-bucket-public-warning.md).

El 2026-12-14 se observó que el bucket `reports` es privado, sin policies de Storage y con RLS
activado en `storage.objects`, y que el backend `live` lo consulta al arrancar. **EV-02 PASSED**.
Detalle y límites en el [acta EV-02](ACTA-EV-02-storage-bucket-privacy-2026-12-14.md).

## 3. Criterios de entrada del piloto RLS (ADR §21)

Ninguno está cumplido. El piloto sigue bloqueado.

| Criterio | Estado | Precondición o motivo |
|---|---|---|
| Rol PostgreSQL efectivo verificado | NOT_RUN | Lectura sobre la base real |
| Rol tenant `NOBYPASSRLS` | BLOCKED | No está definido; depende de las lecturas previas |
| Ownership de tablas conocido | BLOCKED | Observado `postgres` en las 36 del proyecto leído ([acta](ACTA-supabase-public-rls-grants-2026-12-14.md)); falta confirmar que sea el del servicio |
| Pooler identificado | NOT_RUN | Lectura de la configuración real |
| Transacciones compatibles | NOT_RUN | Depende del pooler |
| Entorno no productivo controlado | BLOCKED | No hay uno confirmado |
| Datos Clinic A/B | BLOCKED | Solo existen fixtures sintéticos locales |
| Observabilidad | BLOCKED | Sin métricas ni alertas (`docs/ops/METRICS_BASELINE.md`) |
| Rollback | NOT_RUN | Drill sin observar |
| Restore/DR | NOT_RUN | Drill pendiente (`docs/ops/BACKUP_RESTORE_ROLLBACK.md`) |
| Tests DB | NOT_RUN | Hay pruebas de aislamiento aplicativo, no de RLS |
| Responsable de seguridad | BLOCKED | Rol nombrado, persona sin asignar |
| Responsable DB | BLOCKED | Persona sin asignar |
| Autorización explícita | BLOCKED | Sin autorización |

## 4. Valores esperados en producción (bloque E)

| Verificación | Esperado según el código | Cómo se observa |
|---|---|---|
| `Set-Cookie` de sesión | `Path=/`, `HttpOnly`, `SameSite=lax`, `Secure`; nombres `admin_session_id`, `app_session_id` y, por defecto, `particular_session_id` | Login con usuario de prueba; registrar solo nombres y atributos |
| Vigencia de sesión | Máximo 24 h | Atributo `Max-Age` de la misma respuesta |
| Vigencia de URL firmada | Máximo 900 s | Diferencia entre emisión y expiración; no registrar la URL |
| Token público de informe | 7 días por defecto, máximo 30 | `expiresAt` de un token de prueba |
| Token de particular | `PARTICULAR_TOKEN_TTL_DAYS`, entre 1 y 365 días | `expiresAt` de un token de prueba |
| IP de cliente (`TRUST_PROXY` y alternativas) | **EV-01 FAILED**: ninguna de las tres variables; SEC-02 abierto | [Acta EV-01](ACTA-EV-01-production-client-ip-source-2026-12-11.md) |
| Cabeceras HTTP | Parcial y provisoria, pendiente de ratificación | [Acta de cabeceras](ACTA-production-http-headers-2026-12-12.md) |

## 5. Preparación del smoke cross-tenant (bloque D)

El procedimiento y la plantilla de evidencia están en
[CROSS_TENANT_SMOKE_EVIDENCE_RUNBOOK.md](../ops/CROSS_TENANT_SMOKE_EVIDENCE_RUNBOOK.md). Antes de
ejecutarlo hacen falta:

- entorno y deploy nombrados (hoy hay servicios `vetneb-api-stg` y `vetneb-web-stg` cuyo propósito
  no está verificado);
- clínicas de prueba A y B, cada una con usuario y un informe sintético;
- un particular de prueba vinculado al informe de A;
- un token público de informe válido y otro revocado;
- un admin de prueba;
- responsable técnico y responsable de negocio.

## 6. Orden recomendado

1. Decidir si `PORTAL-VETNEB`, que no sirve el dominio, debe seguir activo con acceso a Storage.
2. Seguir el [bloque operativo](../ops/SECURITY_OPERATIONS_BLOCK.md) de MFA.
3. Nombrar o crear el entorno no productivo (destraba D y gran parte de §3).
4. A partir del 2026-12-25, veredicto CSP y decisión sobre PR-SEC-15b.
