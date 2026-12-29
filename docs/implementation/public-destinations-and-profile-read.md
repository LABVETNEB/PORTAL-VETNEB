# Destinos públicos y lectura del perfil profesional (PR #2135)

## Estado base

- Base `cd6d0d4e` (#2132); head revisado `5780b534`.
- El head reemplazaba los botones de navegación pública por `<a href>` y relajaba la auditoría de superficie pública, contra `AGENTS.md` §10.

## Scope

- Incluido: destinos de navegación pública, bloques del laboratorio, 404 de perfiles profesionales y firma de IP de esa lectura.
- Excluido: backend, valores de los límites, `AGENTS.md`, variables de entorno, activación de SEC-10 y dashboards.

## Auditoría previa

| Hallazgo | Evidencia |
|---|---|
| `<a>` contradice §10 | `AGENTS.md`, sección 10 |
| El header tapa el título del formulario | Título en y=0 bajo un header de 77 px, a 390 y 1600 px |
| La lectura del perfil en el servidor no llevaba la IP firmada y se repetía en el navegador | Con el límite de 20 lecturas, un perfil inexistente volvía a responder 200 |
| Un id fuera del rango `integer` llegaba a la API | `parsePublicProfessionalClinicId` no tenía máximo |
| `/profesionales/0123` y `/0x7b` abrían el perfil 123 como páginas indexables distintas, con la lectura sin firmar | Medido sobre `cabe50f2` con el bundle productivo |

## Cambios

1. La navegación vuelve a `button` + `router.push`. La auditoría y sus tests recuperan la regla sin excepciones.
2. "Solicitar acceso" y "Consultar alta de clínica" llevan a `/contacto#contact-form`. Un destino público con hash conserva la recuperación de clics previa a la hidratación; un hash suelto o de dashboard sigue sin ella.
3. `#contact-form` y los bloques del laboratorio reservan 96 px para el header.
4. El perfil se lee una sola vez, en el servidor. Si no existe responde 404; si la lectura falla, el navegador la reintenta. El id solo se acepta en decimal simple, igual que en `proxy.ts`; cualquier otra escritura responde 404.
5. `frontend/src/proxy.ts` firma esa lectura con el mecanismo de [PR-SEC-10](PR-SEC-10-signed-client-ip.md), ligada a `GET` y a la ruta exacta. La página solo reenvía las tres cabeceras. En todo documento el proxy elimina las que envíe el navegador. El secreto no sale de `proxy.ts`.

## Archivos

`frontend/src/proxy.ts`, `frontend/src/lib/security/client-ip-signing.ts`, `frontend/src/app/profesionales/[clinicId]/page.tsx`, `ProfesionalDetailContent.tsx`, `PublicRouteControl.tsx`, `public-professionals.ts`, `routes.ts`, `pages.css`, páginas públicas que enlazan a los destinos y sus tests.

## Validaciones

| Gate | Estado |
|---|---|
| `pnpm lint:backend`, `typecheck`, `typecheck:test`, `build` | PASSED |
| `pnpm db:migrate` y `pnpm test`, con una base local descartable | PASSED |
| `pnpm --dir frontend lint`, `typecheck`, `build` | PASSED |
| `pnpm security:public-surface` | PASSED |
| `pnpm --dir frontend e2e:full`, Chromium Linux, bundle productivo | FAILED: 2 comparaciones visuales del dashboard a 1536 px |
| Entorno remoto y teléfono físico | NOT_RUN |

Las dos comparaciones difieren en los mismos 1555 píxeles, solo en el suavizado del texto, sobre la base `cd6d0d4e` en el mismo entorno: no las causa este cambio. Las 10 pruebas que esos fallos dejaron sin ejecutar se corrieron aparte: 9 pasaron y `admin-dashboard dark-gray` a 1920 px difirió, con una hora renderizada fuera de UTC. El resultado válido de las visuales es el de CI: sobre `cabe50f2` pasaron las 2304 pruebas.

## Riesgo residual

- La firma solo actúa con `CLIENT_IP_SIGNING_SECRET` y `CLIENT_IP_EDGE_CIDRS` configurados. Según el [acta EV-01](ACTA-EV-01-production-client-ip-source-2026-12-11.md), producción no tenía el secreto el 2026-12-12. Sin él, todos los visitantes comparten 20 lecturas de perfil cada 15 minutos, como antes de este PR. Agotado ese cupo, un perfil inexistente responde 200 con el mensaje de error.
- Como la lectura pasó del navegador al servidor, ahora también la consumen los buscadores y bots que no ejecutan JavaScript. Hasta activar la firma, el cupo compartido puede agotarse antes que con la versión anterior.
- Los destinos públicos no se pueden abrir con Ctrl+clic ni los siguen los rastreadores: es la consecuencia de §10.

## Rollback

Revertir el PR. Sin migraciones, datos ni configuración.

## Estado final

Implementado localmente. Sin desplegar.
