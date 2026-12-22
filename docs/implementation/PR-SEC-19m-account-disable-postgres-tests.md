# PR-SEC-19m — pruebas con PostgreSQL real de la deshabilitación de cuentas (SEC-13)

## Por qué

Toda la serie 19h–19l se validó con tests de lógica y de forma de las consultas, pero **ningún SQL corrió contra una
base**: `FOR UPDATE`, `DELETE ... RETURNING`, la auditoría transaccional, la revocación por clínica y los filtros de
identidad y de terceros. Este PR agrega el spec que los ejerce en CI (job `backend-ci`, base `portal_vetneb_ci`).

## Scope

Incluido: `test/integration/app/account-disable-postgres.test.ts`. Excluido: cualquier cambio de producción.

## Qué verifica

| Caso | Verificación |
|---|---|
| Usuario de clínica | Revoca sólo sus sesiones (no las del par ni las de otra clínica), audita `clinic_user.disabled`/`enabled`, `already_disabled`, no restaura sesiones, vuelve a resolverse al reactivar |
| Clínica | Estado derivado (los usuarios no se marcan), revoca a todos sus usuarios y no toca otra clínica; el listado informa `disabledAt` y el motivo |
| Admin | No se deshabilita a sí mismo; revoca sus sesiones; un `security_incident` no se reactiva por la API; otro motivo sí |
| Tokens de particulares | Sólo `security_incident` bloquea el login por token; `offboarding` no; la lectura administrativa sigue viendo el token; un motivo nulo no bloquea |

## Garantías del spec

- Se niega a correr salvo con `DATABASE_URL` y `SUPABASE_DB_URL` hacia `localhost`/`127.0.0.1` y la base
  `portal_vetneb_ci`, como los demás specs PostgreSQL. Ejecutarlo es R3 manual.
- Datos sintéticos con sufijo único; limpia sus filas (incluida la auditoría) al terminar.

## Límites

- **No se ejecutó**: no hay base aislada delegada en esta sesión. Estado: NOT_RUN localmente; la primera ejecución real es
  la de CI. Si CI lo pone en rojo, el hallazgo es información valiosa sobre el SQL, no un fallo del spec por sí solo.
- El caso «último admin» no se cubre: depende de que la base de CI no tenga otros admins activos, lo que no se garantiza.
- No cubre el perfil y el buscador públicos (D8): exige armar la elegibilidad por informes de histopatología.

## Rollback

Revertir el commit; sólo agrega un test.
