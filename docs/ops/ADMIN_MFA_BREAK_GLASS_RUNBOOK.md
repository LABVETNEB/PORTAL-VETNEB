# Runbook — break-glass del segundo factor admin

Fuente: ADR PR-SEC-19 §4.4 (vía 3). Script: `scripts/security/admin-mfa-break-glass.ts`.

## Cuándo usarlo

Sólo si se perdieron **todos** los autenticadores **y** los códigos de recuperación, o se sospecha que
la cuenta está comprometida y hay que cortar todo acceso de inmediato. Antes se prueba, en orden: segunda
credencial, código de recuperación (`POST /api/admin/auth/mfa/recovery`).

## Clasificación

R3, **[MANUAL-NICO]**: lo ejecuta una persona con credenciales de DB, contra un entorno nombrado. Un
agente no lo ejecuta.

## Qué hace

En una sola transacción, con la fila del admin bloqueada:

1. Revoca todas las credenciales WebAuthn (`revoked_at`, no se borran).
2. Borra todas las sesiones de la cuenta.
3. Invalida desafíos pendientes y códigos de recuperación sin usar.
4. Emite **un** código de recuperación de un solo uso (sólo se guarda su digest) y lo imprime una vez.
5. Inserta `auth.admin.mfa.break_glass` en `audit_log` con motivo, entorno, operador y cantidades (nunca el código).

No toca la contraseña, no abre ninguna ruta HTTP y **no entrega sesión ni salta la contraseña**. Con
`ADMIN_MFA_REQUIRED=true` la cuenta inicia sesión con su contraseña, elige «usar un código de recuperación» en
el segundo paso, ingresa el código impreso y registra un autenticador nuevo; después inicia sesión de nuevo.
El código impreso es un secreto: se entrega por un canal distinto al de la contraseña y no se pega en tickets ni chats.

## Salvaguardas del script

- Dry-run por defecto; `--execute` exige `--confirm usuario@entorno` idéntico.
- Sólo lee `BREAK_GLASS_DATABASE_URL`: no usa `.env` ni `DATABASE_URL`, para no actuar sobre un destino
  distinto del que se nombró.
- El entorno y el operador son obligatorios y quedan en la auditoría.
- La auditoría va en la misma transacción: si falla, no se aplica nada.

## Límites

- No avisa a nadie: el aviso por email de D11 (#2108) sólo sale desde las rutas HTTP, no desde este script. El aviso es la auditoría y el acta.
- No hay restricción de rol de DB: usar un rol con permiso sólo sobre estas tablas es una mejora pendiente.
- Para una cuenta comprometida, además hay que rotar su contraseña por separado.
