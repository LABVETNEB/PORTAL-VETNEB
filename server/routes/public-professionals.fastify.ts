import type {
  FastifyPluginAsync,
  FastifyReply,
  FastifyRequest,
} from "fastify";

import {
  getPublicProfessionalDetail,
  resolvePublicProfessionalsQueryDeps,
  searchPublicProfessionalsDirectory,
} from "../features/public-professionals/public-professionals-query-service.ts";
import { withPublicProfessionalsCache } from "../features/public-professionals/public-professionals-cache.ts";
import { ENV } from "../lib/env.ts";
import {
  PUBLIC_PROFESSIONALS_SEARCH_GLOBAL_CEILING,
  PUBLIC_PROFESSIONALS_SEARCH_RATE_LIMIT_ERROR_MESSAGE,
  PUBLIC_PROFESSIONALS_SEARCH_RATE_LIMIT_MAX_ATTEMPTS,
  PUBLIC_PROFESSIONALS_SEARCH_RATE_LIMIT_WINDOW_MS,
  PUBLIC_PROFESSIONAL_DETAIL_GLOBAL_CEILING,
  PUBLIC_PROFESSIONAL_DETAIL_RATE_LIMIT_ERROR_MESSAGE,
  PUBLIC_PROFESSIONAL_DETAIL_RATE_LIMIT_MAX_ATTEMPTS,
  PUBLIC_PROFESSIONAL_DETAIL_RATE_LIMIT_WINDOW_MS,
} from "../features/public-professionals/infrastructure/public-professionals-rate-limit.ts";
import {
  consumeGlobalCeiling,
  consumeRateLimitAttempt,
  createPersistentRateLimitStore,
  type RateLimitStore,
} from "../lib/rate-limit-store.ts";
import {
  createRuntimeTimer,
  type RuntimeTimer,
} from "../lib/runtime-timing.ts";
import { logRequestCompletion } from "../middlewares/request-logger.ts";

type PublicProfessionalRow = {
  clinicId: number;
  displayName: string;
  avatarStoragePath: string | null;
  aboutText: string | null;
  specialtyText: string | null;
  servicesText: string | null;
  email: string | null;
  phone: string | null;
  publicAddress?: string | null;
  mapLink?: string | null;
  locality: string | null;
  country: string | null;
  updatedAt: Date;
  profileQualityScore?: number;
  rank?: number;
  similarity?: number;
  score?: number;
  mapPoint?: [lat: number, lng: number];
  province?: string | null;
  openingHours?: Array<{ day: number; open: string; close: string }> | null;
  handlesEmergencies?: boolean | null;
  isOpen24h?: boolean | null;
  emergencyPhone?: string | null;
  staff?: Array<{ name: string; specialty: string }> | null;
};

type SearchPublicProfessionalsInput = {
  query?: string;
  locality?: string;
  country?: string;
  city?: string;
  openNow?: boolean;
  emergencies?: boolean;
  near?: { lat: number; lng: number };
  limit: number;
  offset: number;
};

type SearchPublicProfessionalsResult = {
  rows: PublicProfessionalRow[];
  total: number;
  limit: number;
  offset: number;
};

type SearchPublicProfessionalsFn = (
  input: SearchPublicProfessionalsInput,
) => Promise<SearchPublicProfessionalsResult>;

type GetPublicProfessionalByClinicIdFn = (
  clinicId: number,
) => Promise<PublicProfessionalRow | null | undefined>;

type CreateSignedStorageUrlFn = (
  path: string,
) => Promise<string | null>;

export type PublicProfessionalsNativeRoutesOptions = {
  searchPublicProfessionals?: SearchPublicProfessionalsFn;
  getPublicProfessionalByClinicId?: GetPublicProfessionalByClinicIdFn;
  createSignedStorageUrl?: CreateSignedStorageUrlFn;
  searchRateLimitWindowMs?: number;
  searchRateLimitMaxAttempts?: number;
  searchRateLimitStore?: RateLimitStore;
  searchGlobalCeiling?: number;
  detailRateLimitWindowMs?: number;
  detailRateLimitMaxAttempts?: number;
  detailRateLimitStore?: RateLimitStore;
  detailGlobalCeiling?: number;
  now?: () => number;
};

const REQUEST_TIMER_KEY = "__publicProfessionalsRequestTimer";

type PublicProfessionalsFastifyRequest = FastifyRequest & {
  [REQUEST_TIMER_KEY]?: RuntimeTimer;
};

function getAllowedOrigins(): string[] {
  const configuredOrigins = ENV.corsOrigins.map((origin) =>
    origin.trim().toLowerCase(),
  );

  if (configuredOrigins.length > 0) {
    return configuredOrigins;
  }

  if (ENV.isDevelopment) {
    return [
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://localhost:3001",
      "http://127.0.0.1:3001",
      "http://localhost:5173",
      "http://127.0.0.1:5173",
    ];
  }

  return [];
}

function normalizeOrigin(origin: string) {
  return origin.trim().toLowerCase();
}

function normalizeText(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function parsePositiveInt(value: unknown, fallback: number, max?: number) {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    return fallback;
  }

  return typeof max === "number" ? Math.min(parsed, max) : parsed;
}

function parseOffset(value: unknown, fallback = 0) {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed < 0) {
    return fallback;
  }

  return parsed;
}

/** Dos decimales (~1 km): alcanza para ordenar y no recibe la posición exacta. */
function parseNearbyPoint(lat: unknown, lng: unknown) {
  if (lat === undefined && lng === undefined) {
    return undefined;
  }

  const [latitude, longitude] = [lat, lng].map((value) =>
    typeof value === "string" && value.trim()
      ? Math.round(Number(value) * 100) / 100
      : Number.NaN,
  );

  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180
    ? { lat: latitude, lng: longitude }
    : null;
}

function parseCity(value: unknown) {
  return typeof value === "string" && /^[a-z0-9-]{1,160}$/.test(value) ? value : undefined;
}

function parseClinicId(value: unknown) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function applyCorsHeaders(
  request: FastifyRequest,
  reply: FastifyReply,
  allowedOrigins: ReadonlySet<string>,
) {
  const rawOrigin = request.headers.origin;

  if (typeof rawOrigin !== "string" || !rawOrigin.trim()) {
    return true;
  }

  const origin = rawOrigin.trim();

  if (!allowedOrigins.has(normalizeOrigin(origin))) {
    reply.code(403).send({
      success: false,
      error: "Origin no permitido",
      path: request.url,
    });
    return false;
  }

  reply.header("vary", "Origin");
  reply.header("access-control-allow-origin", origin);
  reply.header("access-control-allow-credentials", "true");
  reply.header(
    "access-control-expose-headers",
    "RateLimit-Policy, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset",
  );

  return true;
}

function setRateLimitHeaders(
  reply: FastifyReply,
  input: {
    max: number;
    windowMs: number;
    remaining: number;
    resetAt: number;
    now: number;
  },
) {
  reply.header(
    "RateLimit-Policy",
    `${input.max};w=${Math.ceil(input.windowMs / 1000)}`,
  );
  reply.header("RateLimit-Limit", String(input.max));
  reply.header("RateLimit-Remaining", String(Math.max(input.remaining, 0)));
  reply.header(
    "RateLimit-Reset",
    String(Math.max(Math.ceil((input.resetAt - input.now) / 1000), 0)),
  );
}

let defaultRateLimitStorePromise: Promise<RateLimitStore> | undefined;

// SEC-10: en producción los contadores viven en la tabla compartida de rate
// limit (atómicos entre instancias). El store en memoria sólo entra por
// inyección explícita (tests); nunca como fallback.
function loadDefaultRateLimitStore(): Promise<RateLimitStore> {
  if (!defaultRateLimitStorePromise) {
    defaultRateLimitStorePromise = import("../db.ts").then((db) =>
      createPersistentRateLimitStore({
        get: db.getLoginRateLimitEntry,
        set: db.setLoginRateLimitEntry,
        increment: db.incrementLoginRateLimitEntry,
        consume: db.consumeLoginRateLimitAttempt,
        cleanupExpired: db.deleteExpiredLoginRateLimitEntries,
        delete: db.deleteLoginRateLimitEntry,
      }),
    );
    defaultRateLimitStorePromise.catch(() => {
      defaultRateLimitStorePromise = undefined;
    });
  }

  return defaultRateLimitStorePromise;
}

function createFixedWindowRateLimit(config: {
  scope: string;
  windowMs: number;
  max: number;
  errorMessage: string;
  store?: RateLimitStore;
  now?: () => number;
}) {
  const now = config.now ?? (() => Date.now());

  return async (request: FastifyRequest, reply: FastifyReply) => {
    const currentTime = now();
    let entry: { count: number; resetAt: number };

    try {
      const store = config.store ?? (await loadDefaultRateLimitStore());

      entry = await consumeRateLimitAttempt(
        store,
        `public-professionals:${config.scope}:ip:${request.ip || "unknown"}`,
        { windowMs: config.windowMs, now: currentTime },
      );
    } catch {
      // Fail-closed: sin store no se evalúa el límite ni se sirve la request.
      return reply.code(503).send({
        success: false,
        error: "Servicio temporalmente no disponible",
      });
    }

    setRateLimitHeaders(reply, {
      max: config.max,
      windowMs: config.windowMs,
      remaining: config.max - entry.count,
      resetAt: entry.resetAt,
      now: currentTime,
    });

    if (entry.count > config.max) {
      return reply.code(429).send({
        success: false,
        error: config.errorMessage,
      });
    }

    return undefined;
  };
}

type CeilingConfig = {
  scope: string;
  windowMs: number;
  max: number;
  ceiling: number;
  errorMessage: string;
  store?: RateLimitStore;
  now?: () => number;
};

class GlobalCeilingError extends Error {
  readonly resetAt: number | null;

  constructor(resetAt: number | null) {
    super("Public professionals global ceiling");
    this.resetAt = resetAt;
  }
}

function createGlobalCeiling(config: CeilingConfig) {
  const now = config.now ?? (() => Date.now());

  return {
    async charge() {
      let exceeded: { resetAt: number } | null;

      try {
        exceeded = await consumeGlobalCeiling(
          config.store ?? (await loadDefaultRateLimitStore()),
          {
            scope: config.scope,
            windowMs: config.windowMs,
            now: now(),
            maxAttempts: config.ceiling,
          },
        );
      } catch {
        // Fail-closed: sin store no se consulta la base.
        throw new GlobalCeilingError(null);
      }

      if (exceeded) {
        throw new GlobalCeilingError(exceeded.resetAt);
      }
    },
    errorHandler(error: Error, _request: FastifyRequest, reply: FastifyReply) {
      if (!(error instanceof GlobalCeilingError)) {
        throw error;
      }

      if (error.resetAt === null) {
        return reply.code(503).send({
          success: false,
          error: "Servicio temporalmente no disponible",
        });
      }

      setRateLimitHeaders(reply, {
        max: config.max,
        windowMs: config.windowMs,
        remaining: 0,
        resetAt: error.resetAt,
        now: now(),
      });

      return reply.code(429).send({
        success: false,
        error: config.errorMessage,
      });
    },
  };
}

export const publicProfessionalsNativeRoutes: FastifyPluginAsync<
  PublicProfessionalsNativeRoutesOptions
> = async (app, options) => {
  const sourceDeps = await resolvePublicProfessionalsQueryDeps({
    searchPublicProfessionals: options.searchPublicProfessionals,
    getPublicProfessionalByClinicId:
      options.getPublicProfessionalByClinicId,
    createSignedStorageUrl: options.createSignedStorageUrl,
  });

  const allowedOrigins = new Set(getAllowedOrigins());

  const searchRateLimit = createFixedWindowRateLimit({
    scope: "public-professionals-search",
    windowMs:
      options.searchRateLimitWindowMs ??
      PUBLIC_PROFESSIONALS_SEARCH_RATE_LIMIT_WINDOW_MS,
    max:
      options.searchRateLimitMaxAttempts ??
      PUBLIC_PROFESSIONALS_SEARCH_RATE_LIMIT_MAX_ATTEMPTS,
    errorMessage: PUBLIC_PROFESSIONALS_SEARCH_RATE_LIMIT_ERROR_MESSAGE,
    store: options.searchRateLimitStore,
    now: options.now,
  });

  const detailRateLimit = createFixedWindowRateLimit({
    scope: "public-professionals-detail",
    windowMs:
      options.detailRateLimitWindowMs ??
      PUBLIC_PROFESSIONAL_DETAIL_RATE_LIMIT_WINDOW_MS,
    max:
      options.detailRateLimitMaxAttempts ??
      PUBLIC_PROFESSIONAL_DETAIL_RATE_LIMIT_MAX_ATTEMPTS,
    errorMessage: PUBLIC_PROFESSIONAL_DETAIL_RATE_LIMIT_ERROR_MESSAGE,
    store: options.detailRateLimitStore,
    now: options.now,
  });

  const searchCeiling = createGlobalCeiling({
    scope: "public-professionals-search",
    windowMs:
      options.searchRateLimitWindowMs ??
      PUBLIC_PROFESSIONALS_SEARCH_RATE_LIMIT_WINDOW_MS,
    max:
      options.searchRateLimitMaxAttempts ??
      PUBLIC_PROFESSIONALS_SEARCH_RATE_LIMIT_MAX_ATTEMPTS,
    ceiling: options.searchGlobalCeiling ?? PUBLIC_PROFESSIONALS_SEARCH_GLOBAL_CEILING,
    errorMessage: PUBLIC_PROFESSIONALS_SEARCH_RATE_LIMIT_ERROR_MESSAGE,
    store: options.searchRateLimitStore,
    now: options.now,
  });

  const detailCeiling = createGlobalCeiling({
    scope: "public-professionals-detail",
    windowMs:
      options.detailRateLimitWindowMs ??
      PUBLIC_PROFESSIONAL_DETAIL_RATE_LIMIT_WINDOW_MS,
    max:
      options.detailRateLimitMaxAttempts ??
      PUBLIC_PROFESSIONAL_DETAIL_RATE_LIMIT_MAX_ATTEMPTS,
    ceiling: options.detailGlobalCeiling ?? PUBLIC_PROFESSIONAL_DETAIL_GLOBAL_CEILING,
    errorMessage: PUBLIC_PROFESSIONAL_DETAIL_RATE_LIMIT_ERROR_MESSAGE,
    store: options.detailRateLimitStore,
    now: options.now,
  });

  const queryDeps = withPublicProfessionalsCache(sourceDeps, {
    now: options.now,
    beforeSearch: searchCeiling.charge,
    beforeDetail: detailCeiling.charge,
  });

  app.addHook("onRequest", async (request, reply) => {
    (request as PublicProfessionalsFastifyRequest)[REQUEST_TIMER_KEY] =
      createRuntimeTimer();

    const corsAccepted = applyCorsHeaders(request, reply, allowedOrigins);

    if (!corsAccepted) {
      return reply;
    }

    return undefined;
  });

  app.addHook("onResponse", async (request, reply) => {
    const timer =
      (request as PublicProfessionalsFastifyRequest)[REQUEST_TIMER_KEY] ??
      createRuntimeTimer();

    const durationMs = timer.elapsedMs();

    logRequestCompletion({
      method: request.method,
      routeTemplate: request.routeOptions?.url,
      statusCode: reply.statusCode,
      durationMs,
      requestId: request.id,
    });
  });

  app.get<{
    Querystring: {
      q?: string | number;
      query?: string | number;
      locality?: string | number;
      country?: string | number;
      city?: string;
      open?: string;
      emergencies?: string;
      lat?: string;
      lng?: string;
      limit?: string | number;
      offset?: string | number;
    };
  }>(
    "/search",
    {
      preHandler: searchRateLimit,
      errorHandler: searchCeiling.errorHandler,
    },
    async (request, reply) => {
      const query = normalizeText(request.query.q ?? request.query.query);
      const locality = normalizeText(request.query.locality);
      const country = normalizeText(request.query.country);
      const limit = parsePositiveInt(request.query.limit, 20, 50);
      const offset = parseOffset(request.query.offset, 0);
      const city = parseCity(request.query.city);
      const near = parseNearbyPoint(request.query.lat, request.query.lng);

      if (near === null) {
        return reply.code(400).send({
          success: false,
          error: "Ubicación inválida",
        });
      }

      const result = await searchPublicProfessionalsDirectory(
        {
          query,
          locality,
          country,
          ...(near ? { near } : {}),
          ...(city ? { city } : {}),
          ...(request.query.open === "1" ? { openNow: true } : {}),
          ...(request.query.emergencies === "1" ? { emergencies: true } : {}),
          limit,
          offset,
        },
        queryDeps,
      );

      return reply.code(200).send({
        success: true,
        count: result.professionals.length,
        total: result.total,
        professionals: result.professionals,
        filters: {
          query: query ?? null,
          locality: locality ?? null,
          country: country ?? null,
        },
        pagination: {
          limit: result.limit,
          offset: result.offset,
        },
      });
    },
  );

  app.get<{
    Params: {
      clinicId: string;
    };
  }>(
    "/:clinicId",
    {
      preHandler: detailRateLimit,
      errorHandler: detailCeiling.errorHandler,
    },
    async (request, reply) => {
      const clinicId = parseClinicId(request.params.clinicId);

      if (!clinicId) {
        return reply.code(400).send({
          success: false,
          error: "ID de clinica invalido",
        });
      }

      const professional = await getPublicProfessionalDetail(
        clinicId,
        queryDeps,
      );

      if (!professional) {
        return reply.code(404).send({
          success: false,
          error: "Perfil publico no encontrado",
        });
      }

      return reply.code(200).send({
        success: true,
        professional,
      });
    },
  );
};
