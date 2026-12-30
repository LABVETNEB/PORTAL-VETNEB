# Avisos de la app instalada

- Owner: suscripciones de navegadores y envío de avisos Web Push (RFC 8291 y 8292).
- Entrada pública: `index.ts`. `reports` la usa al entregar un informe y `server/routes/push-subscriptions.fastify.ts` para
  activar y desactivar.
- El contenido del aviso es sólo su clase (`report-clinic`, `report-particular`). Textos y destinos viven en
  `frontend/public/sw.js`.
- Sin `WEB_PUSH_PRIVATE_KEY` la función queda apagada y el resto del portal no cambia.
