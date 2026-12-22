# PR-SEC-19i-1 — enforcement de cuentas deshabilitadas (SEC-13)

## Estado base

Apilado sobre PR-SEC-19h (#2092) y los anteriores, todos abiertos. ADR
[PR-SEC-19](../architecture/PR-SEC-19-mfa-account-lifecycle-adr.md) §5.1 y §5.2.

## Por qué 19i se parte

19i del ADR mezcla dos cosas de distinto riesgo: **leer** el estado (login y sesiones) y **escribirlo** (rutas
disable/enable con transacción, step-up, motivo, auditoría y salvaguardas del último admin). Este PR es sólo lo
primero; las rutas son 19i-2. Es el orden más seguro: el enforcement existe antes de que algo pueda deshabilitar una
cuenta, y no hay forma de tocar el estado desde la API todavía.

## Scope

Incluido: `server/db.ts` (lecturas de identidad), test, realineo del censo M48 y este documento.
Excluido: rutas disable/enable, step-up, auditoría, revocación de sesiones y desafíos, salvaguarda del último admin,
ocultar perfil y buscador público de una clínica deshabilitada, bloquear altas de informes de una clínica
deshabilitada, UI (19j), ejecución contra DB.

## Comportamiento

Toda lectura de identidad excluye las cuentas con `disabled_at`:

- **Admin:** `getAdminUserById`, `getAdminUserByUsername`, `getAdminUserByIdentifier` y el join de
  `getAdminSessionWithUser`. El login por ambos caminos (admin y unificado) trata una cuenta deshabilitada como
  inexistente: mismo 401 genérico y misma verificación de contraseña de siempre. Una sesión viva cuyo usuario se
  deshabilita cae en `missing_user`: se borra la sesión, se limpia la cookie y responde 401 **en el request
  siguiente**, sin depender de que alguien la revoque (ADR §5.1: «cada request verifica el estado»).
- **Clínica:** `getClinicUserById`, `getClinicUserByUsername` y `getClinicUserByIdentifier` exigen usuario **y
  clínica** activos. El estado de la clínica se deriva en la lectura, no se copia a sus usuarios, así reactivarla no
  revive bajas individuales. El filtro de `getClinicUserByIdentifier` está dentro de la consulta, para que un usuario
  deshabilitado no oculte a otro activo que comparte el email de la clínica.
- Sin filas deshabilitadas (hoy ninguna: 19h no tiene escritores) el comportamiento es idéntico al anterior.

## Decisiones tomadas por defecto (D8/D9 siguen abiertas)

Sin respuesta de Nico a D8/D9, se siguen las recomendaciones del ADR sin implementarlas todavía: una clínica
deshabilitada bloquea a sus usuarios (este PR) y mantiene tokens de particulares y enlaces públicos salvo
`security_incident`; ocultar perfil/buscador y bloquear altas de informes se define en 19i-2. D9 (último
`clinic_owner`) afecta sólo a la escritura, en 19i-2.

## Rollback

Revertir el commit. Es seguro: no hay cuentas deshabilitadas mientras 19i-2 no exista. **Después de 19i-2**, revertir
este enforcement reactiva de hecho las cuentas deshabilitadas (ADR §9): no revertir sin antes listar `disabled_at` y
dejar inutilizable la contraseña de esas cuentas, o corregir hacia adelante.

## Límites

- Probado sin DB: contrato de fuente sobre `server/db.ts` y comportamiento de ambos caminos de autenticación con
  usuario ausente. **El SQL real no se ejecutó** (Postgres de CI no disponible aquí).
- Otras consultas directas a `clinic_users`/`admin_users` que no son de identidad (listados de users-roles, destinatarios
  de correo, búsqueda) no filtran; pertenecen a 19i-2.
- Requiere que 0034 esté aplicada antes de desplegar (el schema ya la declara desde 19h).

## Validaciones

| Gate | Estado |
|---|---|
| `account-disable-enforcement.test.ts` (5) | PASSED (con índice temporal: archivo nuevo sin versionar) |
| `pnpm typecheck`, `pnpm typecheck:test` | PASSED |
| Resto: ver cuerpo del PR | — |
