# Acta — Migraciones 0035 y 0036 en producción (2026-12-30)

Estado: **PASSED**. Sólo se agregaron tablas e índices; no se modificó ni borró ninguna fila.

| Campo | Valor |
|---|---|
| Entorno | Base productiva: único proyecto Supabase de la cuenta, PostgreSQL 17.6; identificador omitido por ser repositorio público |
| Autorización | Pedido de Nico «APLICARLA Y LUEGO COMMIT, PUSH Y PR», en respuesta a «¿Aplico las migraciones 0035 y 0036 en la base de producción?» |
| Ejecutor | Agente, con el conector de Supabase |
| Hora | Entre 2026-12-30 20:12:44 y 20:13:21 UTC |
| Backend publicado | Versión anterior a este cambio; no usa las tablas nuevas |
| Contenido | Las sentencias de `0035_public_clinic_guide.sql` y `0036_report_seals_push_subscriptions.sql`, cada archivo en una transacción con `lock_timeout` de 5 s y `statement_timeout` de 30 s |

## Antes

- La base es la del backend publicado: contiene la misma clínica que devuelve la búsqueda pública, y el servidor había
  escrito en ella 23 segundos antes.
- Existían `immutable_unaccent` (inmutable), las cuatro tablas referidas con su clave primaria y el trigger `ensure_rls`.
- No existía ninguno de los objetos nuevos ni había consultas largas en curso.
- La vuelta atrás se probó en una base local ([ensayo](../ops/RELEASE_PUBLIC_GUIDE_AND_TRUST.md)). No se tomó un respaldo
  previo: ningún dato existente cambia.

## Después

| Control | Estado |
|---|---|
| `clinic_public_attention`, `public_guide_daily_metrics`, `report_seals`, `push_subscriptions`: columnas, claves y restricciones | PASSED |
| RLS activado en las cuatro, y los mismos permisos y propietario que las tablas existentes | PASSED |
| `clinic_public_search_text_vector_idx` válido, y los índices de `push_subscriptions` presentes | PASSED |
| `/health`, búsqueda pública y precios responden 200 | PASSED |
| Funciones nuevas en producción | NOT_RUN: requieren desplegar esta versión |

El historial de Drizzle no se tocó: ya estaba desalineado y se concilia aparte.

## Vuelta atrás

El SQL está al final de cada migración. Antes hay que volver el backend a una versión que no use las tablas.
