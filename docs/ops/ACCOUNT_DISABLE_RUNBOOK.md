# Runbook — deshabilitar y reactivar cuentas

Fuente: ADR PR-SEC-19 §5; implementación PR-SEC-19h a 19m. Quién lo usa: un admin con sesión, segundo factor reciente
(step-up) y motivo. No requiere acceso a la base.

## Qué se puede deshabilitar

| Entidad | Efecto |
|---|---|
| Admin | Sin login por ningún camino; sesiones y desafíos revocados |
| Usuario de clínica | Sin login; sus sesiones revocadas y sus avisos por equipo apagados (reactivar no los devuelve) |
| Clínica | Todos sus usuarios sin acceso (estado derivado: no se marca a cada usuario); sesiones de todos revocadas y avisos por equipo apagados; sale del perfil y del buscador públicos; no recibe altas de informes |

Se opera desde el detalle del usuario (Usuarios y roles) o el panel de edición de la clínica, o por las seis rutas
`POST /api/admin/users-roles/{admin|clinic}/:id/{disable|enable}` y `/api/admin/clinics/:id/{disable|enable}`.

## Motivo (obligatorio, catálogo cerrado)

| Código | Cuándo | Reactivación por la API |
|---|---|---|
| `security_incident` | Sospecha de compromiso | Admin y usuario de clínica: **no** (409); antes hay que restablecer credenciales. Clínica: sí |
| `offboarding` | Baja del personal | Sí |
| `billing` | Motivo comercial | Sí |
| `requested` | Pedido del titular | Sí |
| `other` | Otro | Sí |

No hay texto libre. El detalle va en el acta del incidente, no en el sistema.

## Qué sigue funcionando

| Acceso | Clínica deshabilitada |
|---|---|
| Lectura admin de sus informes | Sí |
| Tokens de particulares y enlaces públicos de informe | Sí, **salvo `security_incident`**, que los bloquea |
| URLs firmadas ya emitidas | Hasta su vencimiento (máximo 15 min) |

## Salvaguardas

- No se puede deshabilitar la propia cuenta ni dejar el sistema sin otro admin activo con acceso utilizable (con
  `ADMIN_MFA_REQUIRED=true`, con un autenticador activo).
- Deshabilitar al último `clinic_owner` está permitido, con aviso `last_clinic_owner` en la respuesta y en la auditoría.
- Cada acción se audita en la misma transacción (`admin_user|clinic_user|clinic` `.disabled|.enabled`); si la auditoría
  falla, no se aplica nada.

## Procedimiento ante un incidente

1. Deshabilitar la cuenta con motivo `security_incident` (corta sesiones de inmediato).
2. Si es admin: rotar su contraseña y, si hace falta cortar el segundo factor, usar el runbook de break-glass.
3. Si es una clínica: el motivo `security_incident` también corta sus tokens de particulares y enlaces públicos.
4. Revisar `audit_log` de la cuenta (eventos y sesiones) y dejar el acta con entorno, hora UTC y operador.
5. Para reactivar un admin o usuario de clínica: restablecer credenciales primero y cambiar el motivo no es una vía
   válida; si hace falta reactivar, se hace con SQL manual (R3, acta).

## Verificación sin tocar datos (lectura)

```sql
-- cuentas deshabilitadas
select id, disabled_at, disabled_reason_code from admin_users   where disabled_at is not null;
select id, disabled_at, disabled_reason_code from clinic_users  where disabled_at is not null;
select id, disabled_at, disabled_reason_code from clinics       where disabled_at is not null;
```

## Trampas

- **Revertir el enforcement de 19i reactiva de hecho a las cuentas deshabilitadas.** Antes de revertir hay que listar las
  cuentas con `disabled_at` (consulta de arriba) y dejarles la contraseña inutilizable (R3), o no revertir y corregir hacia
  adelante.
- **Código sin migración.** `drizzle/schema.ts` selecciona todas las columnas: con el código desplegado y la migración 0034
  sin aplicar, el login falla con `42703`. Ver el checklist de despliegue.
- Las columnas no se eliminan durante un incidente; se conservan como evidencia.

## Límites

- Sin aviso por email al titular: D11 (#2108) cubre cambios de factores MFA, no la deshabilitación. El aviso es la auditoría y el acta.
- Las filas de las tablas no muestran el estado; se ve al abrir el detalle.
- SQL ejercido sólo por el spec `account-disable-postgres.test.ts` en CI; sin ensayo en un entorno remoto.
