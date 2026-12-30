import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";

import { parseGuideEvent } from "../features/public-professionals/domain/index.ts";
import {
  PUBLIC_GUIDE_EVENTS_GLOBAL_CEILING,
  PUBLIC_GUIDE_EVENTS_RATE_LIMIT_MAX_ATTEMPTS,
  PUBLIC_GUIDE_EVENTS_RATE_LIMIT_WINDOW_MS,
} from "../features/public-professionals/infrastructure/public-professionals-rate-limit.ts";
import {
  createPublicGuideService,
  type PublicGuideServiceOverrides,
} from "../features/public-professionals/public-guide-service.ts";
import {
  enforceTrustedOriginRequired,
  getAllowedOriginForCors,
  getAllowedOrigins,
} from "../lib/cors-headers.ts";
import {
  consumeGlobalCeiling,
  consumeRateLimitAttempt,
  createPersistentRateLimitStore,
  type RateLimitStore,
} from "../lib/rate-limit-store.ts";

export type PublicGuideNativeRoutesOptions = PublicGuideServiceOverrides & {
  eventsRateLimitStore?: RateLimitStore;
  eventsRateLimitMaxAttempts?: number;
  eventsGlobalCeiling?: number;
};

const DIRECTORY_CACHE_CONTROL = "public, max-age=60, stale-while-revalidate=300";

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

/** Guía pública de clínicas: qué ciudades y fichas hay, y contadores anónimos de uso. */
export const publicGuideNativeRoutes: FastifyPluginAsync<
  PublicGuideNativeRoutesOptions
> = async (app, options) => {
  const service = createPublicGuideService(options);
  const allowedOrigins = new Set(getAllowedOrigins());
  const now = options.now ?? (() => Date.now());
  const windowMs = PUBLIC_GUIDE_EVENTS_RATE_LIMIT_WINDOW_MS;
  let rateLimitStore = options.eventsRateLimitStore;

  function applyCorsHeaders(request: FastifyRequest, reply: FastifyReply) {
    const origin = getAllowedOriginForCors(request, allowedOrigins);

    if (origin) {
      reply.header("vary", "Origin");
      reply.header("access-control-allow-origin", origin);
      reply.header("access-control-allow-credentials", "true");
    }
  }

  async function isWithinLimits(ip: string) {
    const store = (rateLimitStore ??= await loadDefaultRateLimitStore());
    const entry = await consumeRateLimitAttempt(store, `public-guide:events:ip:${ip}`, {
      windowMs,
      now: now(),
    });

    if (entry.count > (options.eventsRateLimitMaxAttempts ?? PUBLIC_GUIDE_EVENTS_RATE_LIMIT_MAX_ATTEMPTS)) {
      return false;
    }

    return !(await consumeGlobalCeiling(store, {
      scope: "public-guide-events",
      windowMs,
      now: now(),
      maxAttempts: options.eventsGlobalCeiling ?? PUBLIC_GUIDE_EVENTS_GLOBAL_CEILING,
    }));
  }

  app.addHook("onRequest", async (request, reply) => {
    applyCorsHeaders(request, reply);
  });

  app.get("/directory", async (_request, reply) => {
    const directory = await service.getDirectory();

    reply.header("Cache-Control", DIRECTORY_CACHE_CONTROL);
    return reply.code(200).send({ success: true, ...directory });
  });

  app.options("/events", async (request, reply) => {
    reply.header("access-control-allow-methods", "POST,OPTIONS");
    reply.header(
      "access-control-allow-headers",
      request.headers["access-control-request-headers"] ?? "content-type",
    );
    return reply.code(204).send();
  });

  // Una respuesta 200 no confirma que el evento se haya contado: una clínica o ciudad
  // que no está en la guía se descarta sin decirlo.
  app.post("/events", { bodyLimit: 1024 }, async (request, reply) => {
    if (!enforceTrustedOriginRequired(request, reply, allowedOrigins)) {
      return reply;
    }

    const event = parseGuideEvent(request.body);

    if (!event) {
      return reply.code(400).send({ success: false, error: "Evento inválido" });
    }

    let isAllowed: boolean;

    try {
      isAllowed = await isWithinLimits(request.ip || "unknown");
    } catch {
      // Fail-closed: sin contador de límites no se escribe nada.
      return reply.code(503).send({ success: false, error: "Servicio temporalmente no disponible" });
    }

    if (!isAllowed) {
      return reply.code(429).send({ success: false, error: "Demasiados eventos" });
    }

    await service.recordEvent(event);
    return reply.code(200).send({ success: true });
  });
};
