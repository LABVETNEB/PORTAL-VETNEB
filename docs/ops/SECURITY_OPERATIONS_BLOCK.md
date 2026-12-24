# Bloque operativo de seguridad — MFA obligatorio y primera restauración

Lista de Nico. Ordena pasos que ya gobiernan otros documentos; si algo difiere, mandan ellos. Todos
los pasos sobre un entorno son R3 **[MANUAL-NICO]**. Escribir esta lista no ejecuta ni verifica nada.

- [Checklist SEC-13](SEC13_ROLLOUT_CHECKLIST.md)
- [Break-glass](ADMIN_MFA_BREAK_GLASS_RUNBOOK.md)
- [Objetivos RPO/RTO](data-recovery-objectives.md)
- [Backup, restore y rollback](BACKUP_RESTORE_ROLLBACK.md)

## A. Decisiones previas

- [ ] Nombrar el entorno **no productivo** (base, backend, frontend). Sin él, los bloques C y D quedan
      BLOCKED.
- [ ] Asignar responsables de DB/DevOps, técnico y de negocio.
- [ ] Fijar ventana y criterio de parada.

## B. Autenticadores en producción (MFA todavía opcional)

- [ ] Comprobar que el deploy activo corresponde a `main` y anotar su commit.
- [ ] Comprobar que la base de ese deploy tiene 0033 y 0034 ([gate de schema](SCHEMA_DEPLOY_GATE.md)).
- [ ] Definir `WEBAUTHN_RP_ID` (dominio del login admin, sin esquema) y `WEBAUTHN_ORIGINS` (orígenes
      exactos) y redesplegar. **No** definir `ADMIN_MFA_REQUIRED`.
- [ ] Cada admin: Usuarios → **Mi seguridad** → agregar **dos** autenticadores distintos.
- [ ] Guardar los códigos de recuperación fuera del equipo que tiene el autenticador.
- [ ] Cada admin: cerrar sesión y entrar una vez con **cada** autenticador.

Parar si: un admin no puede entrar. No seguir al bloque E.

## C. Ensayo de recuperación (entorno no productivo)

- [ ] Registrar autenticadores propios de ese entorno (los de producción no valen en otro dominio).
- [ ] Entrar con un código de recuperación y registrar un autenticador nuevo.
- [ ] Ejecutar break-glass en dry-run y después con `--execute`; entrar con el código emitido.
- [ ] Deshabilitar y reactivar una cuenta de prueba, confirmando el step-up.

## D. Primera restauración (entorno no productivo)

- [ ] Completar los criterios de entrada de la §8 de los objetivos RPO/RTO; incluyen datos sintéticos
      y un backup dentro del RPO de 24 h. La exportación del 2026-06-08 no sirve para eso.
- [ ] Medir cada clase desde la autorización hasta que sus validaciones estén PASSED, y registrar RPO
      (antigüedad del backup) y RTO por separado:

| Clase | RPO | RTO | Validación mínima |
|---|---:|---:|---|
| PostgreSQL | 24 h | 8 h | schema, conectividad, auth, lecturas propias y mutaciones controladas |
| Storage `reports` | 24 h | 12 h | objetos de prueba presentes, bucket privado, descarga propia, sin acceso cross-tenant |
| Audit log | 24 h | 12 h | eventos de prueba presentes, orden y actor preservados, sin disclosure |

- [ ] Validar schema, conectividad, smoke público, ruta privada bloqueada sin cookie y aislamiento entre
      dos clínicas sintéticas.
- [ ] Restaurar y validar Storage por separado: el dump de la base no incluye los objetos.

## E. Activar MFA obligatorio

Sólo con B y C completos, y con el paso 9 del [checklist SEC-13](SEC13_ROLLOUT_CHECKLIST.md) en
PASSED sobre el commit a desplegar (no es R3; puede pedirse a un agente):

- [ ] Verificar en navegador: login con segundo factor, step-up, deshabilitar y reactivar.
- [ ] Correr las cohortes `visual-contract`, `admin-mobile` y `extended`.

- [ ] Definir `ADMIN_MFA_REQUIRED=true` y redesplegar.
- [ ] Cada admin: entrar de nuevo.
- [ ] Rollback si alguien queda fuera: vaciar `ADMIN_MFA_REQUIRED`, redesplegar y registrar la
      decisión (vuelve a un solo factor).

## Acta

Por bloque: entorno, commit/deploy, hora UTC, operador, resultado de cada paso y riesgos residuales.
Sin secretos, códigos de recuperación, connection strings ni datos reales (`AGENTS.md` §9 y §17).
