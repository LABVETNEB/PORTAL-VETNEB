# PR-SEC-19e-2 — gestión de autenticadores desde el dashboard admin (SEC-13)

## Estado base

Apilado sobre PR-SEC-19e-1 (#2087), 19d-2 (#2086) y 19d-1 (#2085), todos abiertos. ADR PR-SEC-19 fase 19e, segunda parte.

## Scope

Incluido (frontend): diálogo «Seguridad de mi cuenta» con la lista de autenticadores, alta (con contraseña),
revocación, aviso de cero o un solo autenticador y regeneración de códigos de recuperación; cliente de las
rutas `/credentials*` y `/recovery-codes`; dos disparadores en el módulo Usuarios y roles; tests y
realineación del censo 01B (+1 importador del lector canónico).

Excluido: backend, step-up en acciones sensibles (19f), obligatoriedad (19g), cambios de layout del módulo
o del shell, dependencias.

## Comportamiento

- El diálogo es un overlay (`ModuleDialog`): no cambia la altura ni el layout del módulo. Se abre con
  «Mi seguridad» (barra de escritorio) o «Seguridad» (cabecera móvil) del módulo Usuarios y roles, que sólo
  existe para admin; la barra superior compartida no se toca (paridad admin/clínica).
- Alta: exige nombre y contraseña actual (reautenticación que pide el backend), luego la ceremonia WebAuthn.
  Con el segundo autenticador el backend entrega el primer lote de códigos; se muestran una sola vez.
- Revocar: deshabilitado si queda un solo autenticador; el backend vuelve a verificarlo (409). Revoca también
  las sesiones creadas con esa credencial.
- Regenerar códigos: reemplaza el lote; los anteriores dejan de valer.
- Al cerrar el diálogo se descartan códigos, contraseña y lista del estado. Nada va a storage ni a logs.
- Revocar y regenerar exigen haber usado el autenticador en los últimos 10 minutos: si no, el backend
  responde 403 y el mensaje se muestra.

## Límites

- El aviso de «un solo autenticador» vive dentro del diálogo; un aviso persistente en el dashboard queda para
  cuando el módulo de seguridad tenga un lugar propio (requiere decisión de producto sobre el shell).
- Sin prueba con autenticador real.

## Validaciones

| Gate | Estado |
|---|---|
| `admin-mfa-management-dialog.test.ts` (3) y guards (census 01B realineado) | PASSED con los archivos nuevos visibles |
| Frontend `lint`, `typecheck`, `build` y `pnpm security:public-surface` | PASSED |
| `pnpm test` | FAILED por entorno (PostgreSQL y un test de integración); los guards que leen sólo archivos rastreados pasan al ver los archivos nuevos |
| `e2e:visual-contract` (zero-scroll) | BLOCKED: Chromium de Playwright no está instalado (1201 fallos de `browserType.launch`); instalarlo es una descarga que requiere autorización |
| `e2e:admin-mobile` | NOT_RUN por el mismo motivo |
| Prueba manual con autenticador físico | NOT_RUN |

## Rollback

Revertir el commit; el backend sigue siendo compatible.
