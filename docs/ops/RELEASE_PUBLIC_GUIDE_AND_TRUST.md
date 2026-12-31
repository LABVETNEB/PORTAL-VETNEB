# Publicación: guía de clínicas, QR, avisos y páginas legales

Orden para publicar sin cortes la [guía pública](../implementation/public-clinic-guide.md) y
[QR, avisos y alertas](../implementation/report-seals-push-alerts.md). Los pasos sobre la base productiva son R3: los hace
Nico, o el agente con un pedido específico.

## Qué pasa si algo se saltea

| Situación | Resultado |
|---|---|
| Se fusiona sin aplicar 0035 o 0036 | El backend nuevo no arranca, Render marca el despliegue como fallido y sigue el anterior. El registro dice `DATABASE_MIGRATION_PENDING` y qué migración falta |
| Se aplican las migraciones antes de fusionar | Nada cambia: la versión actual no usa esas tablas |
| El frontend sube antes que el backend (siempre pasa: 10 a 23 minutos en los últimos despliegues) | Todas las páginas abren, salvo `/sitemap.xml` y `/profesionales/ciudad/*`, que dan error hasta que sube el backend. Si una clínica guarda sus horarios en ese rato, se le pide reintentar |
| Falta `PUBLIC_SITE_URL` | Los informes salen sin QR. No se usa otra dirección: un QR impreso no se puede corregir |
| `PUBLIC_SITE_URL` o `WEB_PUSH_PRIVATE_KEY` mal escritas | El backend no arranca y sigue el anterior |
| Falta `WEB_PUSH_PRIVATE_KEY` | No se ofrecen los avisos |

## Pasos

Los pasos 1 y 2 ya se hicieron en producción el 2026-12-30
([acta](../implementation/ACTA-migraciones-0035-0036-produccion-2026-12-30.md)). Quedan para otras bases.

1. **Tablas.** En Supabase → SQL Editor, pegar y ejecutar completo
   `drizzle/migrations/0035_public_clinic_guide.sql` y después `drizzle/migrations/0036_report_seals_push_subscriptions.sql`.
   Repetirlos no hace daño. No usar `pnpm db:migrate`: el historial productivo está desalineado.
2. **Comprobar.** Tiene que devolver cuatro filas, todas con `protegida = true`:

   ```sql
   SELECT relname AS tabla, relrowsecurity AS protegida FROM pg_class
   WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname IN
     ('clinic_public_attention', 'public_guide_daily_metrics', 'report_seals', 'push_subscriptions')
   ORDER BY 1;
   ```

   Si alguna da `false`: `ALTER TABLE public.<tabla> ENABLE ROW LEVEL SECURITY;`
3. **Dirección del sitio.** En Render → `portal-vetneb-backend-staging` (es el backend productivo) → Environment:
   `PUBLIC_SITE_URL` = `https://www.vetneb.com.ar`.
4. **Fusionar** con los cuatro controles en verde y esperar el despliegue del backend.
5. **Registro de arranque.** `PORTAL_FEATURES` muestra qué quedó activo: `reportQr`, `deviceNotices`, `errorEmails`.
6. **Prueba pública**, sin credenciales:

   ```powershell
   pnpm smoke:prod:public
   ```

7. **Primer QR.** Subir un informe de prueba, abrir el PDF, escanear el QR y confirmar que muestra clínica, estudio y fecha.
8. **Avisos.** Generar y cargar `WEB_PUSH_PRIVATE_KEY`
   ([comando](../implementation/report-seals-push-alerts.md#configuración)) y activarlos en un teléfono.

## Volver atrás

Render → servicio → Deploys → **Rollback** al despliegue anterior, en backend y frontend. Las tablas pueden quedar: la
versión anterior no las usa. Los QR ya entregados no se verifican mientras dure la vuelta atrás. El SQL que borra las tablas
está al final de cada migración y sólo hace falta si se abandona la función.

## Ensayo (2026-12-30, base local PostgreSQL 16 y compilación de producción)

| Prueba | Estado |
|---|---|
| Vuelta atrás de 0036 y 0035, y aplicarlas de nuevo dos veces | PASSED |
| Backend nuevo sin 0035 o sin 0036: no arranca e informa cuál falta | PASSED |
| Backend de `main` (`86903562`) con las tablas nuevas | PASSED |
| Frontend nuevo con backend de `main`, y con backend nuevo | PASSED, con las dos páginas indicadas arriba |
| `smoke:prod:public` contra el conjunto nuevo | PASSED |
| Pasos 1 y 2 en producción | PASSED |
| Pasos 3 a 8 en producción | NOT_RUN |
