# PR-SEC-19g — MFA obligatorio para administradores (SEC-13)

## Estado base

Apilado sobre PR-SEC-19f-2 (#2090) y los anteriores, todos abiertos. ADR PR-SEC-19 §9 paso 5 y decisión D4.

## Scope

Incluido: variable `ADMIN_MFA_REQUIRED` (apagada por defecto), modo `required` del servicio MFA, descarte de
sesiones admin sin segundo factor, y emisión de un código de recuperación en el script de break-glass.
Excluido: schema, dependencias, frontend, deshabilitación de cuentas (19h–19j).

## Comportamiento con `ADMIN_MFA_REQUIRED=true`

- **Arranque:** exige `WEBAUTHN_RP_ID` y `WEBAUTHN_ORIGINS`; sin ellos el proceso no inicia (si no, ningún admin
  podría entrar).
- **Login:** una cuenta sin autenticador ya no entra con la contraseña sola: recibe el reto del segundo paso. Como no
  tiene credenciales, no hay reto WebAuthn posible (`/login/options` responde 503) y el único camino es el código de
  recuperación → registrar autenticador → iniciar sesión de nuevo (flujo de 19d-1).
- **Sesiones existentes:** `authenticateFastifyAdmin` descarta toda sesión sin `mfa_verified_at` y limpia la cookie.
  Así quedan revocadas las sesiones anteriores a la activación sin tocar la base (ADR §9: «no se migran»).
- **Break-glass:** además de revocar, emite un código de un solo uso (se imprime una vez; se guarda el digest).
- Apagada (por defecto) nada cambia.

## Secuencia de activación (ADR §9)

1. Desplegar la cadena de PR con MFA opcional y `WEBAUTHN_*` configuradas en un entorno **no productivo**.
2. Probar con un autenticador real: login, enrolamiento de dos autenticadores, step-up, recuperación y break-glass.
3. En producción: configurar `WEBAUTHN_*`, enrolar dos autenticadores por admin y verificar un login con cada uno.
4. Recién entonces `ADMIN_MFA_REQUIRED=true`. **No activar antes del paso 3**: un admin sin autenticador quedaría
   dependiendo del break-glass.

## Rollback

Poner `ADMIN_MFA_REQUIRED` vacía y redesplegar. Es una decisión explícita: devuelve el sistema a un solo factor para
cuentas sin autenticador (ADR §9), por lo que conviene rotar la contraseña admin.

## Límites

- Probado por unidad; sin Postgres ni autenticador real.
- Una cuenta con credenciales que pierde todos los autenticadores sólo se recupera con códigos o break-glass (ya así).
- Las sesiones válidas por la cookie de MFA previa no se ven afectadas: sólo cuentan las de `admin_session_id`.

## Validaciones

| Gate | Estado |
|---|---|
| `admin-mfa-required.test.ts` (4) y `admin-mfa-break-glass.test.ts` | PASSED |
| `typecheck`, `typecheck:test` | PASSED |
| Resto: ver cuerpo del PR | — |
