# Gate de schema antes del despliegue

## Problema

Render despliega `main` sin migrar. Si `drizzle/schema.ts` declara una columna que la base no tiene, las
consultas fallan con `42703` (o `42P01` si falta la tabla). Ocurrió con la migración 0033 y el login admin.

## Control

`scripts/db/verify-deployed-schema.ts` compara cada tabla y columna de `drizzle/schema.ts` con el catálogo de
la base (`pg_catalog`). Solo lee. Usa la misma URL que el backend: `SUPABASE_DB_URL` o `DATABASE_URL`.

| `SCHEMA_CHECK_MODE` | Faltan columnas o no se puede leer la base |
|---|---|
| sin definir o `report` | avisa y el build continúa |
| `enforce` | el build falla; Render mantiene el deploy anterior |
| otro valor | el build falla |

Solo cuentan tablas (también particionadas): una vista con el mismo nombre se informa como faltante.
No cubre tipos, constraints, índices, RLS ni grants. No detecta cambios hechos en la base después del build.

## Activación (manual, por servicio)

El control no hace nada hasta que se agrega al build command en Render:

```text
<build command actual> && pnpm exec tsx scripts/db/verify-deployed-schema.ts
```

1. `portal-vetneb-backend-staging` en `report`. Revisar en el log del build que conecta y qué informa.
2. Resolver las diferencias preexistentes.
3. Repetir en `PORTAL-VETNEB`.
4. Definir `SCHEMA_CHECK_MODE=enforce` y volver a construir ("Save, rebuild, and deploy").

## Proceso para cambios de schema

1. Antes de aplicar SQL en una base real: documentar el rollback y probarlo en un entorno sin datos reales
   (`AGENTS.md` §14). Sin rollback probado, no se aplica.
2. Cambios aditivos: aplicar el SQL en cada base **antes** de fusionar. Las tablas nuevas se crean con RLS
   activa.
3. Borrados y renombres: desplegar primero el código que ya no los usa y borrar después. El gate no cubre
   este caso.
4. No ejecutar `db:migrate` contra producción: su historial Drizzle está desalineado.

Aplicar SQL en una base real es una operación R3 (`AGENTS.md` §3.1) y requiere autorización específica.

## Si el gate bloquea un deploy

Aplicar el SQL pendiente y lanzar "Manual deploy". El servicio sigue atendiendo con la versión anterior.

El backend puede quedar retenido mientras el frontend ya se desplegó: verificar que la UI nueva no dependa de
endpoints todavía no publicados.

## Bypass y rollback

Para un arreglo urgente con la base inaccesible: `SCHEMA_CHECK_MODE=report` y reconstruir. Para retirar el
control: quitar el fragmento del build command y redesplegar. Ninguna de las dos acciones toca datos.
