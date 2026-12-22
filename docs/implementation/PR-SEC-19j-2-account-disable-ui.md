# PR-SEC-19j-2 — interfaz para deshabilitar y reactivar cuentas (SEC-13)

## Estado base

Apilado sobre PR-SEC-19j-1 (#2095) y las rutas de 19i-2 (#2094). ADR
[PR-SEC-19](../architecture/PR-SEC-19-mfa-account-lifecycle-adr.md) §4.8.

## Scope

Incluido: control `AdminAccountDisableControl` (frontend), cliente `disableAdminAccount` / `enableAdminAccount`, montaje en
el detalle de usuarios y roles (admins y usuarios de clínica) y en el panel de edición de clínica, y tests.
Excluido: cambios de backend, columnas o badges nuevos en las filas, ocultar el perfil público de una clínica
deshabilitada, notificaciones.

## Decisiones

- **Sin geometría nueva en la tabla.** Las filas de usuarios son un canvas de altura fija (contrato zero-scroll, A03). El
  control vive en el diálogo de detalle (que ya existe en cada fila, escritorio y móvil) y en el panel de la clínica. El
  diálogo de detalle sigue sin lógica: recibe las acciones resueltas por la tarjeta (`accountActions`).
- **El servidor decide.** El estado local sólo cambia con la respuesta confirmada; los errores 409 y 403 del backend se
  muestran tal cual. Sin estado conocido (`disabledAt` ausente) el control no se muestra.
- **Motivo cerrado**, igual al catálogo del servidor (un test lo compara). Sin texto libre.
- **Confirmación** del navegador antes de cada acción, y el step-up lo resuelve el cliente HTTP (19f-2) sin cambios.
- **Aviso** si se deshabilitó al último propietario de una clínica (`last_clinic_owner`).
- **Incidente de seguridad:** el control no ofrece reactivar admins ni usuarios de clínica deshabilitados por ese motivo
  (el backend responde 409); explica que antes hay que restablecer credenciales.

## Límites

- **E2E no ejecutado:** no hay Chromium instalado; el comportamiento del diálogo y del drawer no se probó en navegador.
  Las cohortes `visual-contract`, `admin-mobile` y `extended` quedan NOT_RUN (el diseño evita tocar la geometría de filas,
  pero no está medido).
- Los tests son de contrato sobre el código fuente (sin DOM), como el resto de los tests de UI del repositorio.
- La fila no muestra un indicador de estado: sólo se ve al abrir el detalle.

## Rollback

Revertir el commit retira la interfaz; las rutas y los datos no cambian.
