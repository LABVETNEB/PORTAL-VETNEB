# PR-SEC-19k — efectos públicos de deshabilitar una clínica (SEC-13, D8)

## Estado base

Apilado sobre PR-SEC-19j-2 (#2096). ADR [PR-SEC-19](../architecture/PR-SEC-19-mfa-account-lifecycle-adr.md) §5.2 (cascada
de una clínica deshabilitada). Completa D8 con las recomendaciones del ADR; D8 sigue formalmente sin decidir por Nico.

## Scope

Incluido: exclusión de la clínica deshabilitada del perfil y del buscador públicos; rechazo de altas de informes para ella.
Excluido: tokens de particulares y enlaces públicos de informe (se mantienen, ver abajo), lectura de informes, UI, schema.

## Cambios

| Superficie (ADR) | Efecto |
|---|---|
| Perfil público (`getPublicProfessionalByClinicId`) | No devuelve la clínica si `clinics.disabled_at` no es nulo |
| Buscador público (`searchPublicProfessionals`) | La excluye con el mismo predicado |
| Alta admin de informes (`uploadAdminReport`) | Resultado `clinic_disabled`; la ruta responde 409 «La clínica está deshabilitada» antes de tocar el storage |
| Lectura de informes de esa clínica | Sin cambios (el ADR permite lectura) |

El predicado se evalúa **al consultar**, no al sincronizar `clinic_public_search`: deshabilitar y reactivar surten efecto
de inmediato, sin resincronizar ni dejar un snapshot desactualizado. Es un `NOT EXISTS` sobre `clinics` por clave primaria.

**Actualización:** el directorio público usa una caché por proceso de 60 segundos. Una clínica deshabilitada o reactivada
puede tardar hasta ese plazo en reflejarse en el buscador y el perfil. Ver `public-professionals-capacity.md`.

## Decisión sobre tokens (no cambia)

El ADR recomienda mantener los tokens de particulares y los enlaces públicos aun con la clínica deshabilitada, y
bloquearlos sólo si el motivo fue `security_incident`. **Esa excepción no está implementada**: este PR no toca esos
accesos. Es un PR aparte si Nico decide D8 así; los accesos de terceros a sus propios resultados siguen vigentes.

## Límites

- SQL no ejecutado contra PostgreSQL: los tests anclan el texto de las consultas y el flujo del servicio.
- Requiere 0034 aplicada (columna `clinics.disabled_at`); sin ella la búsqueda pública fallaría con `42703`.
- Los realineos son sólo de censo (M48) y de nombres de test; ningún guard se debilitó.

## Rollback

Revertir el commit. No hay datos ni schema involucrados.
