# Enlaces reales en la web pública

## Estado base

Base `86903562`. Las páginas públicas no tenían ningún `<a href>`: toda la navegación eran botones. Google sólo
garantiza seguir enlaces `<a>` con `href`, así que el sitemap era la única vía segura para descubrir páginas.

## Scope

- Incluido: `PublicRouteControl`, estilos que apuntaban a `button`, cierre del menú móvil, animación de cambio de página,
  regla de `AGENTS.md` §10, auditor de superficie pública y tests.
- Excluido: panel privado, controles externos (WhatsApp, mail, mapas), sitemap, fichas de clínicas, precios, contenido
  y backend.

## Cambios

1. `PublicRouteControl` genera un `<a href>` cuando el destino es público (`PUBLIC_PAGES`, perfiles y `/login`) y la
   página actual no es del dashboard. En el dashboard, en los hash sueltos y deshabilitado sigue siendo un botón.
2. El clic normal navega igual que antes, con sus animaciones. Con Ctrl, Cmd, Shift o Alt decide el navegador.
3. `<a>` sigue prohibido fuera de `PublicRouteControl`; `next/link` sigue prohibido en todo el frontend. Lo verifican el
   auditor y los contratos de `test/unit/ui/`.

## Costo aceptado

El navegador vuelve a mostrar la dirección al pasar el mouse por un enlace público. La regla anterior existía para
evitarlo (#736); Nico autorizó el cambio el 2026-12-30. Las direcciones del dashboard siguen sin mostrarse.

## Verificación

- `public-routes.spec.ts`: siguiendo enlaces desde Inicio se llega a todas las páginas del sitemap y a ninguna del
  dashboard; Ctrl+clic abre otra pestaña sin mover la actual.
- Comparación con producción (mismo commit base): 1.608 controles en 14 rutas y 4 tamaños con la misma posición, tamaño
  y estilo. Única diferencia: tres enlaces de texto ahora muestran el cursor de mano.

## Riesgo residual

Los resultados del directorio aparecen sólo después de buscar, por lo que las fichas de clínicas todavía no se
descubren siguiendo enlaces. Va en un cambio aparte.

## Rollback

Revertir el commit. No hay datos, schema, dependencias ni variables involucradas.
