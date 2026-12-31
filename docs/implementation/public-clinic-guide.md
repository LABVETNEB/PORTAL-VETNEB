# Guía pública de clínicas

## Estado base

Rama `feat/public-nearby-professionals`, sobre `fe7aa01f` (PR #2139, fusionada), con los enlaces reales
([public-crawlable-links.md](public-crawlable-links.md)) y la búsqueda por cercanía
([public-nearby-professionals.md](public-nearby-professionals.md)). `/profesionales` era un buscador vacío al entrar, sin
fichas en el sitemap, y se presentaba con el lenguaje del laboratorio.

## Scope

- Incluido: `/profesionales` como guía para dueños de mascotas, fichas y ciudades indexables, horarios, guardia,
  urgencias y equipo cargados por la clínica, y medición anónima.
- Excluido: reseñas, turnos, notificaciones, RLS tenant, cambio de plan de hosting y alta en Google Search Console.
- Backend, schema y frontend van juntos: las fichas no pueden mostrar horarios sin las tablas y las tablas no tienen
  otro consumidor. La frontera de rollback es la versión del backend.

## Diseño

1. **Guía.** `/profesionales` conserva su dirección y pasa a llamarse «Veterinarias» en menú, pie y continuidad. Las
   preguntas frecuentes del laboratorio no aparecen en la guía. Las primeras 20 clínicas viajan en el HTML, sin
   depender de JavaScript.
2. **Fichas.** Título «nombre en localidad», descripción propia y datos estructurados `VeterinaryCare` con dirección,
   teléfono, horarios y coordenadas cuando la clínica las cargó.
3. **Ciudades.** `/profesionales/ciudad/<ciudad-provincia>` existe sólo si hay una clínica publicada; si no, 404.
4. **Sitemap.** Se arma en cada consulta con las fichas y ciudades publicadas, con caché de 10 minutos. Si el backend no
   responde, el sitemap falla a propósito: publicar uno sin fichas haría que Google las quite.
5. **Horarios y equipo.** La clínica los carga en Perfil → «Horarios, guardia y equipo»: hasta dos turnos por día,
   guardia las 24 h, urgencias con teléfono propio e integrantes con especialidad. La provincia va en «Datos».
   «Abierto ahora» se calcula con la hora de Argentina. Los feriados no se cargan: la ficha pide confirmarlos.
6. **Medición.** Un contador por día, evento y asunto: visita a una ficha, contacto (WhatsApp, teléfono, correo, mapa),
   búsqueda, búsqueda sin resultados, «Cerca de mí» y visita a una ciudad. No guarda IP, cookie, dispositivo ni
   posición. El texto buscado sólo se guarda si no dio resultados y no contiene números ni arroba. La clínica ve sus
   30 días en Perfil; el admin ve el total en Clínicas → «Guía pública».

## Migración 0035

`drizzle/migrations/0035_public_clinic_guide.sql` crea `clinic_public_attention`, `public_guide_daily_metrics` y un
índice de búsqueda. No cambia columnas ni filas existentes, y puede aplicarse con la versión actual en marcha.

**Hay que aplicarla antes de fusionar** ([pasos de publicación](../ops/RELEASE_PUBLIC_GUIDE_AND_TRUST.md)). Render despliega solo y no migra: sin las
tablas, el backend nuevo no arranca y sigue atendiendo el anterior.

Orden, por cada base (R3, manual):

1. Verificar el historial: la base productiva tiene un historial Drizzle divergente.
2. Aplicar el contenido de `0035_public_clinic_guide.sql`.
3. Verificar que las dos tablas tienen RLS activado. Supabase lo activa con el trigger `ensure_rls`
   ([acta](ACTA-supabase-public-rls-grants-2026-12-14.md)), que no está en el repositorio:

   ```sql
   SELECT relname, relrowsecurity FROM pg_class
   WHERE relname IN ('clinic_public_attention', 'public_guide_daily_metrics');
   ```

   Si alguna devuelve `false`: `ALTER TABLE public.<tabla> ENABLE ROW LEVEL SECURITY;`
4. Recién entonces fusionar y desplegar.

### Rollback

1. Volver a la versión anterior del backend y del frontend, que no usan estas tablas.
2. Opcional. Se pierden los horarios, el equipo y los contadores cargados:

   ```sql
   DROP INDEX IF EXISTS "clinic_public_search_text_vector_idx";
   DROP TABLE IF EXISTS "public_guide_daily_metrics";
   DROP TABLE IF EXISTS "clinic_public_attention";
   ```

## Seguridad

- `POST /api/public/guide/events` exige un origen permitido, 120 eventos por IP y 18.000 en total cada 15 minutos. Sin
  contador de límites no escribe (503). Descarta clínicas y ciudades que no están en la guía.
- Las clínicas deshabilitadas, no verificadas o sin publicar no aparecen en listado, ciudades ni sitemap.
- Los nombres del equipo son públicos: los carga y los puede quitar la propia clínica.

## Validaciones

| Gate | Estado |
|---|---|
| `typecheck`, `typecheck:test`, typecheck y lint del frontend, build del frontend | PASSED |
| Suite completa con PostgreSQL 16 local, en una copia con todo confirmado | 6.397 de 6.399, 1 omitido; el fallo (conteo del catálogo E2E) se corrigió y su archivo pasa (9/9) |
| `e2e:ci` | 1.855 de 1.858; los 3 fallos se corrigieron y las carpetas afectadas pasan (422/422). La cohorte entera no se repitió |
| Migración 0035: aplicar, revertir y volver a aplicar en la base local de prueba | PASSED, sin cambios en las filas existentes |
| Capturas de referencia en Linux | NOT_RUN: se regeneran sólo en CI |
| Aplicar 0035 en producción | PASSED ([acta](ACTA-migraciones-0035-0036-produccion-2026-12-30.md)) |

## Riesgo residual

- Los contadores son orientativos: un tercero puede inflarlos dentro de los límites.
- `public_guide_daily_metrics` no se depura sola; crece por día y asunto, no por visita.
- Una clínica no puede vaciar un campo de texto ya guardado del perfil (comportamiento previo).
- Las capturas de referencia de Inicio, Clínicas (admin) y Perfil (clínica) cambian y se regeneran sólo en Linux.
- La indexación depende de Google; el sitemap se envía a mano en Search Console.
