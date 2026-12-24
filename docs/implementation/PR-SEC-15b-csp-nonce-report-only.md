# PR-SEC-15b — nonce por solicitud y sin `unsafe-eval` en Report-Only (SEC-11)

## Estado base

`main@81e22805`. **No publicar antes del 2026-12-25 14:48Z** (ventana de observación de PR-SEC-15a).

## Cambio

- `frontend/src/proxy.ts` genera un nonce por documento y emite `Content-Security-Policy-Report-Only`
  en la solicitud (Next marca sus scripts) y en la respuesta.
- `script-src` pierde `'unsafe-eval'` en producción. `'unsafe-inline'` queda como respaldo; los
  navegadores que aplican el nonce lo ignoran. `style-src` no cambia.
- El layout raíz espera la solicitud (`connection()`): todas las páginas pasan a ser dinámicas.
- La cabecera estática de `next.config.ts` se conserva para lo que el proxy no intercepta.

## Costo

Catorce páginas antes estáticas se renderizan en cada visita: se pierde la revalidación barata del HTML y
aumenta el trabajo del servidor. No se midió latencia ni capacidad. Las cabeceras `Cache-Control`
declaradas se mantienen en `/`, `/login` y `/offline`.

Los documentos dejan de ofrecer `ETag`: no hay respuestas 304, porque emparejarían un cuerpo guardado con
un nonce nuevo. El spec `public-document-cache-policy` pasa a exigir que no haya validador.

## Fuera de alcance

Pasar a `Content-Security-Policy` enforced (PR-SEC-15c).

## Rollback

Revertir el commit y redesplegar. No hay datos que migrar.
