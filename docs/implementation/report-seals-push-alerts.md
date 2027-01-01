# QR de los informes, avisos en el equipo, alertas y páginas legales

## Estado base

Rama `feat/public-nearby-professionals`, encima de la [guía pública de clínicas](public-clinic-guide.md).
Pedido de Nico del 2026-12-30: privacidad y términos (con la marca registrada en INPI), aviso de caídas y errores,
Perfil de Empresa de Google, notificaciones de la app instalada y QR de autenticidad.

## Scope

- Incluido: `/privacidad`, `/terminos`, `/verificar`, sello con QR en los PDF nuevos, avisos Web Push para clínicas y
  particulares, correo ante fallas, control de disponibilidad cada 30 minutos y texto para el
  [Perfil de Empresa de Google](../ops/GOOGLE_BUSINESS_PROFILE.md).
- Excluido: sellar informes ya entregados, firma digital con validez legal, avisos para el administrador, métricas y
  paneles, cambio de plan en Render.
- Son cinco pedidos distintos. Para publicarlos conviene separarlos en PR propias (§4 de `AGENTS.md`): legales;
  QR y avisos (comparten la migración 0036); alertas; workflow de disponibilidad.

## Diseño

1. **QR.** Al subir un PDF, el servidor agrega al pie de cada hoja una franja con el QR, el código de 20 caracteres y la
   fecha. Guarda el código y la huella SHA-256 del archivo entregado en la misma transacción que el informe.
   `/verificar/<código>` muestra clínica, estudio y fecha; nunca paciente, resultado ni acceso al informe. Quien tiene el
   PDF puede comprobar que nadie lo cambió: la huella se calcula en su equipo y el archivo no se envía.
2. **El sello nunca impide entregar.** Sin tabla, sin dirección pública, con un PDF protegido o firmado, o si el archivo
   superaría el límite, se entrega el original y queda `REPORT_SEAL_SKIPPED` en los registros.
3. **Avisos.** Cada persona los activa por equipo en la campana («Avisar en este equipo»). El aviso lleva sólo su clase,
   cifrada; el texto («Hay un informe nuevo») vive en `sw.js`. No nombra pacientes, clínicas ni resultados. Hasta 10
   equipos por cuenta; los que dejan de existir se borran solos. En iPhone requiere la app en la pantalla de inicio.
4. **Errores.** Toda respuesta 5xx y toda página que se rompe en el navegador se junta y se manda por correo: el primero
   al minuto, después como mucho uno por hora. El servidor y las páginas van en correos separados, cada uno con su propio
   límite (RR-08). Lleva plantilla de ruta, cantidad y `requestId`; nunca la dirección
   pedida, el mensaje ni datos de personas. Una página rota avisa a partir de la tercera vez.
   Aparte, si al arrancar en producción el almacenamiento de informes está público, sale un correo urgente que dice cómo
   cerrarlo (SEC-18). No nombra el bucket, no demora ni impide el arranque y no cambia la configuración. Se repite en
   cada arranque mientras siga público.
5. **Caídas.** `.github/workflows/uptime-monitor.yml` consulta cada 30 minutos el sitio y `/health`. Si falla, GitHub le
   escribe a quien editó por última vez el horario. No usa secretos ni `GITHUB_TOKEN`.

## Configuración

| Variable (backend) | Para qué | Si falta |
|---|---|---|
| `PUBLIC_SITE_URL` | Dirección impresa en el QR | No hay QR: nunca se imprime una dirección supuesta |
| `WEB_PUSH_PRIVATE_KEY` | Clave P-256 de 32 bytes en base64url. La pública se deriva de ella | Los avisos quedan apagados y el botón no aparece |
| `ALERT_EMAIL_TO` | Destino de los correos de falla y del aviso de almacenamiento público | Se usa `CONTACT_TO` |

Generar la clave en una consola propia y cargarla en Render sin guardarla en el repositorio ni en un chat:

```powershell
node -e "const k=require('crypto').createECDH('prime256v1');k.generateKeys();console.log(Buffer.from(k.getPrivateKey('hex').padStart(64,'0'),'hex').toString('base64url'))"
```

Cambiarla más adelante invalida las suscripciones existentes: cada persona tendría que activar los avisos de nuevo.

## Migración 0036

`drizzle/migrations/0036_report_seals_push_subscriptions.sql` crea `report_seals` y `push_subscriptions`. No cambia
columnas ni filas existentes y puede aplicarse con la versión actual en marcha. **Va después de la 0035.**

Si se despliega antes de migrar, el backend nuevo no arranca y sigue atendiendo el anterior ([pasos de publicación](../ops/RELEASE_PUBLIC_GUIDE_AND_TRUST.md)).

Por cada base (R3, manual):

1. Verificar el historial: la base productiva tiene un historial Drizzle divergente.
2. Aplicar el contenido de `0036_report_seals_push_subscriptions.sql`.
3. Verificar RLS. Supabase lo activa con el trigger `ensure_rls`
   ([acta](ACTA-supabase-public-rls-grants-2026-12-14.md)), que no está en el repositorio:

   ```sql
   SELECT relname, relrowsecurity FROM pg_class
   WHERE relname IN ('report_seals', 'push_subscriptions');
   ```

   Si alguna devuelve `false`: `ALTER TABLE public.<tabla> ENABLE ROW LEVEL SECURITY;`

### Rollback

1. Volver a la versión anterior del backend y del frontend, que no usan estas tablas.
2. Opcional. Los QR ya impresos dejan de verificarse y los avisos activados se pierden:

   ```sql
   DROP TABLE IF EXISTS "push_subscriptions";
   DROP TABLE IF EXISTS "report_seals";
   ```

Con sólo el paso 1, los QR impresos llevan a una página inexistente hasta volver a desplegar.

## Seguridad

- El código tiene 100 bits al azar; la consulta admite 60 pedidos por IP cada 15 minutos y no se cachea.
- Una suscripción pertenece a la cuenta que la activó. Si otra persona entra en el mismo navegador, el servidor dice que
  no es suya, y al activarla cambia de dueño.
- Cambiar la contraseña de un usuario de clínica, revocarle una sesión desde administración o deshabilitar su cuenta o su
  clínica apaga sus avisos en todos los equipos, en la misma transacción (RR-09). Reactivar la cuenta no los devuelve:
  cada persona los activa de nuevo en la campana. Reiniciar la contraseña desde administración tiene el mismo efecto.
- Sólo se envían avisos a los servicios de Google, Mozilla, Apple y Microsoft: nadie puede usar el portal para llamar a
  otras direcciones.
- `POST /api/public/page-errors` exige un origen permitido y admite 10 reportes por IP cada 15 minutos.
- Dependencias nuevas: `pdf-lib` 1.17.1 (editar el PDF) y `uqr` 0.1.3 (dibujar el QR). El cifrado usa `node:crypto`.

## Validaciones

| Gate | Estado |
|---|---|
| `typecheck`, `typecheck:test`, `build`, `security:public-surface`; typecheck, lint y build del frontend | PASSED |
| `pnpm audit --prod` y `pnpm audit` | PASSED, sin vulnerabilidades conocidas |
| Suite completa con PostgreSQL 16 local, en una copia con todo confirmado e instalada desde cero | 6.431 de 6.432, 1 omitido |
| `e2e:ci` (Chromium, compilación de producción, API simulada) | 1.868 de 1.868 |
| Migración 0036: aplicar, revertir y volver a aplicar en la base local de prueba | PASSED |
| Vector de prueba del RFC 8291 y firma VAPID; lectura del QR en un PDF de 5 hojas | PASSED |
| Aviso recibido en un teléfono, correo de falla recibido, corrida programada de disponibilidad | NOT_RUN: requieren el despliegue y la clave |
| Capturas de referencia en Linux | NOT_RUN: se regeneran sólo en CI |
| Aplicar 0036 en producción | PASSED ([acta](ACTA-migraciones-0035-0036-produccion-2026-12-30.md)) |

## Riesgo residual

- El sello prueba el origen y la integridad del archivo. No es una firma digital en los términos de la Ley 25.506.
- Los avisos siguen activos al cerrar sesión, con el mismo texto genérico, hasta desactivarlos, cambiar de dueño o que se
  corte el acceso (RR-09). En particulares, revocar una sesión no los apaga; dejan de salir si el acceso se revoca, se
  desactiva o vence.
- Los correos de falla salen del mismo servidor: si está caído, avisa sólo el control de disponibilidad. Los errores
  juntados y no enviados se pierden al reiniciar.
- GitHub puede demorar las corridas programadas, y las suspende tras 60 días sin actividad en el repositorio.
- Los textos legales describen lo que hace el sistema; falta la revisión de un abogado y agregar razón social, CUIT y
  número de registro de la marca.
