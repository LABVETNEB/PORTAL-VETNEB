# Runbook — saneo de `patientName` en auditoría histórica (SEC-08)

Script: `scripts/security/sanitize-report-audit-patient-name.ts`.

## Qué resuelve

Las filas `report.uploaded` escritas antes de #2025 guardan `patientName` en `audit_log.metadata`. Desde
#2107 las lecturas y exportaciones lo omiten, pero el dato sigue en la base.

## Clasificación

R3, **[MANUAL-NICO]**: lo ejecuta una persona con credenciales de DB, contra un entorno nombrado. Un
agente no lo ejecuta.

## Qué hace

En una sola transacción, quita la clave `patientName` de la metadata de las filas `report.uploaded`. No
borra filas ni toca otras claves. Si la cantidad modificada no coincide con la contada o queda alguna fila,
revierte todo. `fileName` no se modifica y puede contener un nombre.

**No se puede deshacer:** la única vía de recuperación es un backup previo, que también contiene los
nombres. No escribe una fila de auditoría propia; el registro es el acta.

## Pasos

1. Confirmar entorno y backup vigente.
2. Definir `AUDIT_SANITIZE_DATABASE_URL` sólo en el proceso (no usa `.env` ni `DATABASE_URL`).
3. Simular: `node --experimental-strip-types scripts/security/sanitize-report-audit-patient-name.ts --environment <entorno>`
4. Comprobar que `destino=` sea la base del entorno elegido y revisar la cantidad. Ejecutar agregando
   `--execute --confirm <valor que imprime la simulación>`: incluye usuario, host y base, sin contraseña.
   El script no conoce qué base corresponde a cada entorno; esa comprobación es del operador.
5. Simular de nuevo: debe informar `filas=0`.

## Acta

Entorno, commit, fecha UTC, operador, cantidad simulada, cantidad aplicada y verificación final. Sin
nombres, filas ni connection strings (AGENTS §9 y §17).
