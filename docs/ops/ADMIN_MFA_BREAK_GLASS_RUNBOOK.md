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
4. Inserta `auth.admin.mfa.break_glass` en `audit_log` con motivo, entorno, operador y cantidades.

No toca la contraseña, no abre ninguna ruta HTTP y **no entrega sesión ni salta la contraseña**. Con MFA
opcional (hoy) la cuenta vuelve a iniciar sesión sólo con contraseña y puede enrolar un autenticador
nuevo; cuando el MFA sea obligatorio (19g) este procedimiento deberá emitir además un código de
enrolamiento, y 19g debe actualizarlo.

## Procedimiento

1. Confirmar la identidad de quien lo pide por un canal distinto del portal y anotar quién lo autoriza.
2. Definir el entorno (`staging` o `production`) y obtener la URL de DB con permiso de escritura.
3. Ensayo previo en un entorno no productivo con una cuenta de prueba (acta obligatoria, ADR §7).
4. En la terminal, sin guardar la URL en archivos ni en el historial:

```powershell
$env:BREAK_GLASS_DATABASE_URL = Read-Host -MaskInput "URL de DB"
node --experimental-strip-types scripts/security/admin-mfa-break-glass.ts --username <admin> --reason lost_authenticator --environment <entorno> --operator <operador>
```

   Sin `--execute` sólo cuenta credenciales, sesiones y códigos (DRY-RUN) y no cambia nada.
5. Revisar que las cifras coincidan con lo esperado y ejecutar con la confirmación exacta que imprime:

```powershell
node --experimental-strip-types scripts/security/admin-mfa-break-glass.ts --username <admin> --reason lost_authenticator --environment <entorno> --operator <operador> --execute --confirm <admin>@<entorno>
```

6. Limpiar: `Remove-Item Env:BREAK_GLASS_DATABASE_URL`.
7. Verificar: iniciar sesión con la cuenta, enrolar un autenticador nuevo y comprobar el evento
   `auth.admin.mfa.break_glass` en la auditoría.
8. Registrar el acta: entorno, commit del script, timestamp UTC, operador, motivo y resultado. Sin
   URLs, contraseñas, códigos ni identificadores de credenciales.

Motivos válidos de `--reason`: `lost_authenticator`, `lost_recovery_codes`, `suspected_compromise`, `other`.

## Salvaguardas del script

- Dry-run por defecto; `--execute` exige `--confirm usuario@entorno` idéntico.
- Sólo lee `BREAK_GLASS_DATABASE_URL`: no usa `.env` ni `DATABASE_URL`, para no actuar sobre un destino
  distinto del que se nombró.
- El entorno y el operador son obligatorios y quedan en la auditoría.
- La auditoría va en la misma transacción: si falla, no se aplica nada.

## Límites

- No avisa a nadie (D11 sigue abierto): el aviso es la auditoría y el acta.
- No hay restricción de rol de DB: usar un rol con permiso sólo sobre estas tablas es una mejora pendiente.
- Para una cuenta comprometida, además hay que rotar su contraseña por separado.
