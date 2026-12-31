import type { FastifyPluginAsync } from "fastify";

import { enforceTrustedOriginRequired, getAllowedOrigins } from "../lib/cors-headers.ts";
import { describeFailedPage, type ErrorAlerts } from "../lib/error-alerts.ts";
import { logWarn } from "../lib/logger.ts";
import {
  consumeRateLimitAttempt,
  createPersistentRateLimitStore,
  type RateLimitStore,
} from "../lib/rate-limit-store.ts";

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 10;

export type PublicPageErrorsNativeRoutesOptions = {
  errorAlerts?: ErrorAlerts;
  rateLimitStore?: RateLimitStore;
  rateLimitMaxAttempts?: number;
  now?: () => number;
};

async function loadDefaultRateLimitStore() {
  const db = await import("../db.ts");

  return createPersistentRateLimitStore({
    get: db.getLoginRateLimitEntry,
    set: db.setLoginRateLimitEntry,
    increment: db.incrementLoginRateLimitEntry,
    consume: db.consumeLoginRateLimitAttempt,
    cleanupExpired: db.deleteExpiredLoginRateLimitEntries,
    delete: db.deleteLoginRateLimitEntry,
  });
}

/** El navegador avisa que una página del portal no se pudo mostrar. Sólo dice cuál. */
export const publicPageErrorsNativeRoutes: FastifyPluginAsync<
  PublicPageErrorsNativeRoutesOptions
> = async (app, options) => {
  const allowedOrigins = new Set(getAllowedOrigins());
  let rateLimitStore = options.rateLimitStore;

  app.post("/", { bodyLimit: 1024 }, async (request, reply) => {
    if (!enforceTrustedOriginRequired(request, reply, allowedOrigins)) return reply;

    const page = describeFailedPage((request.body as { page?: unknown } | null)?.page);

    if (!page) {
      return reply.code(400).send({ success: false, error: "Página inválida" });
    }

    let attempts: number;

    try {
      rateLimitStore ??= await loadDefaultRateLimitStore();
      attempts = (
        await consumeRateLimitAttempt(rateLimitStore, `public-page-errors:ip:${request.ip || "unknown"}`, {
          windowMs: RATE_LIMIT_WINDOW_MS,
          now: (options.now ?? Date.now)(),
        })
      ).count;
    } catch {
      return reply.code(503).send({ success: false, error: "Servicio temporalmente no disponible" });
    }

    if (attempts > (options.rateLimitMaxAttempts ?? RATE_LIMIT_MAX_ATTEMPTS)) {
      return reply.code(429).send({ success: false, error: "Demasiados avisos" });
    }

    logWarn("CLIENT_PAGE_ERROR", { page, requestId: request.id });
    options.errorAlerts?.record({ source: "page", where: page });
    return reply.code(202).send({ success: true });
  });
};
