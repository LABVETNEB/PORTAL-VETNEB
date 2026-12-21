# PR-SEC-19l — bloqueo de accesos de terceros por incidente de seguridad (SEC-13, D8)

## Estado base

Apilado sobre PR-SEC-19k (#2097). ADR [PR-SEC-19](../architecture/PR-SEC-19-mfa-account-lifecycle-adr.md) §5.2: tokens
de particulares y enlaces públicos se mantienen con la clínica deshabilitada, **salvo `security_incident`**.

## Cambios

`server/lib/clinic-disable-policy.ts` define una condición única, `clinicAllowsThirdPartyAccessSql`: bloquea cuando la
clínica tiene `disabled_at` y su motivo es `security_incident`. Se aplica en las tres entradas de terceros:

| Entrada | Lectura |
|---|---|
| Login de particular por token | `getParticularTokenByTokenHash` |
| Sesión de particular ya abierta | `getParticularSessionByToken` (y `getParticularTokenBySessionTokenHash`) |
| Enlace público de informe | `getReportAccessTokenWithReportByTokenHash` |

El resultado es el de un token inexistente: el flujo existente responde como ante un token inválido, sin mensaje nuevo
ni distinción que revele el estado de la clínica.

## Decisiones

- **Se evalúa en cada lectura**, sin copiar estado a los tokens ni revocar sesiones: reactivar la clínica devuelve los
  accesos tal como estaban, y las sesiones ya abiertas dejan de servir desde el primer pedido siguiente.
- **Otros motivos no bloquean** (baja, facturación, pedido del titular, otro): son accesos de terceros a sus propios
  resultados, como indica el ADR.
- **Las lecturas administrativas** (`getParticularTokenById`, listados) no filtran: el admin sigue viendo y puede revocar.
- Condición con `IS NOT DISTINCT FROM`: un motivo nulo no vuelve nula la condición ni excluye filas.

## Realineos (sin debilitar)

- `particular-access-m33-closeout` ancla el SHA-256 del repositorio «1:1 tras normalizar paths». Se normaliza el import
  nuevo como los demás y se re-ancla el hash al valor posterior; las consultas administrativas no cambian.
- M48: `server/lib` 40/6.552, features 169/21.557, total 262/55.620.

## Límites

- SQL no ejecutado contra PostgreSQL: los tests anclan el texto y la estructura de las consultas.
- Requiere la migración 0034; sin ella las lecturas de terceros fallarían con `42703`.
- Los enlaces de seguimiento de estudio por token usan la sesión de particular, así que quedan cubiertos por la misma
  lectura; no se verificó con navegador.

## Rollback

Revertir el commit. Sin datos ni schema.
