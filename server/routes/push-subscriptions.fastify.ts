import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";

import type { ParticularToken } from "../../drizzle/schema.ts";
import {
  loadPushNotificationsService,
  parsePushEndpoint,
  parsePushSubscription,
  type PushNotificationsService,
  type PushSubscriptionOwner,
} from "../features/push-notifications/index.ts";
import {
  enforceTrustedOriginRequired,
  getAllowedOriginForCors,
  getAllowedOrigins,
} from "../lib/cors-headers.ts";
import { ENV } from "../lib/env.ts";
import {
  authenticateFastifyClinicUser,
  type FastifyClinicAuthDeps,
} from "../lib/fastify-clinic-auth.ts";
import { logError, serializeError } from "../lib/logger.ts";
import { isParticularTokenExpired, isSessionExpired } from "../lib/session-expiry.ts";

type ParticularAuthDeps = {
  hashSessionToken: (token: string) => string;
  getParticularSessionByToken: (
    tokenHash: string,
  ) => Promise<{ particularTokenId: number; expiresAt: Date | null } | null | undefined>;
  getParticularTokenById: (
    id: number,
  ) => Promise<
    | Pick<ParticularToken, "id" | "isActive" | "createdAt" | "expiresAt" | "revokedAt">
    | null
    | undefined
  >;
};

export type PushSubscriptionsRoutesOptions = {
  pushService?: PushNotificationsService;
  clinicAuth?: FastifyClinicAuthDeps;
  particularAuth?: ParticularAuthDeps;
  now?: () => number;
};

type Authenticate = (
  request: FastifyRequest,
  reply: FastifyReply,
  options: PushSubscriptionsRoutesOptions,
) => Promise<PushSubscriptionOwner | null>;

async function loadClinicAuth(): Promise<FastifyClinicAuthDeps> {
  const db = await import("../db.ts");
  const { hashSessionToken } = await import("../lib/auth-security.ts");

  return { ...db, hashSessionToken };
}

async function loadParticularAuth(): Promise<ParticularAuthDeps> {
  const access = await import("../features/particular-access/infrastructure/index.ts");
  const { hashSessionToken } = await import("../lib/auth-security.ts");

  return { ...access, hashSessionToken };
}

const authenticateClinic: Authenticate = async (request, reply, options) => {
  const deps = options.clinicAuth ?? (await loadClinicAuth());
  const user = await authenticateFastifyClinicUser(request, reply, deps, options.now ?? Date.now);

  return user && { kind: "clinic", clinicUserId: user.id };
};

function readParticularSession(request: FastifyRequest): string | null {
  const prefix = `${ENV.particularCookieName}=`;
  const pair = request.headers.cookie
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));

  try {
    return pair ? decodeURIComponent(pair.slice(prefix.length)) || null : null;
  } catch {
    return null;
  }
}

const authenticateParticular: Authenticate = async (request, reply, options) => {
  const session = readParticularSession(request);
  const now = (options.now ?? Date.now)();
  const deps = options.particularAuth ?? (await loadParticularAuth());
  const record = session
    ? await deps.getParticularSessionByToken(deps.hashSessionToken(session))
    : null;
  const access =
    record && !isSessionExpired(record.expiresAt, now)
      ? await deps.getParticularTokenById(record.particularTokenId)
      : null;

  if (
    !access?.isActive ||
    isParticularTokenExpired(access.createdAt, ENV.particularTokenTtlDays, now, access)
  ) {
    reply.code(401).send({ success: false, error: "Particular no autenticado" });
    return null;
  }

  return { kind: "particular", particularTokenId: access.id };
};

/** Activa y desactiva los avisos en el navegador de quien tiene la sesión abierta. */
function createPushSubscriptionsRoutes(
  authenticate: Authenticate,
): FastifyPluginAsync<PushSubscriptionsRoutesOptions> {
  return async (app, options) => {
    const allowedOrigins = new Set(getAllowedOrigins());
    const loadService = async () => options.pushService ?? (await loadPushNotificationsService());

    app.addHook("onRequest", async (request, reply) => {
      const origin = getAllowedOriginForCors(request, allowedOrigins);

      if (origin) {
        reply.header("vary", "Origin");
        reply.header("access-control-allow-origin", origin);
        reply.header("access-control-allow-credentials", "true");
      }
    });

    const preflight = async (request: FastifyRequest, reply: FastifyReply) => {
      reply.header("access-control-allow-methods", "GET,POST,DELETE,OPTIONS");
      reply.header(
        "access-control-allow-headers",
        request.headers["access-control-request-headers"] ?? "content-type",
      );
      return reply.code(204).send();
    };
    app.options("/", preflight);
    app.options("/status", preflight);

    app.get("/", async (request, reply) => {
      const owner = await authenticate(request, reply, options);
      if (!owner) return reply;

      return reply
        .code(200)
        .send({ success: true, publicKey: (await loadService()).getPublicKey() });
    });

    // Un navegador sabe que está suscripto, pero no a nombre de qué cuenta. La
    // dirección viaja en el cuerpo para que no quede en los registros.
    app.post("/status", { bodyLimit: 4096 }, async (request, reply) => {
      if (!enforceTrustedOriginRequired(request, reply, allowedOrigins)) return reply;

      const owner = await authenticate(request, reply, options);
      if (!owner) return reply;

      const endpoint = parsePushEndpoint(request.body);
      const isOn = endpoint !== null && (await (await loadService()).isSubscribed(owner, endpoint));

      return reply.code(200).send({ success: true, isOn });
    });

    app.post("/", { bodyLimit: 4096 }, async (request, reply) => {
      if (!enforceTrustedOriginRequired(request, reply, allowedOrigins)) return reply;

      const owner = await authenticate(request, reply, options);
      if (!owner) return reply;

      const service = await loadService();
      const subscription = parsePushSubscription(request.body);

      if (!subscription || !service.getPublicKey()) {
        return reply.code(400).send({ success: false, error: "Suscripción inválida" });
      }

      try {
        await service.subscribe(owner, subscription);
      } catch (error) {
        logError("PUSH_SUBSCRIBE_ERROR", {
          requestId: request.id,
          errorName: serializeError(error).name,
        });
        return reply
          .code(500)
          .send({ success: false, error: "No se pudieron activar los avisos" });
      }

      return reply.code(201).send({ success: true });
    });

    app.delete("/", { bodyLimit: 4096 }, async (request, reply) => {
      if (!enforceTrustedOriginRequired(request, reply, allowedOrigins)) return reply;

      const owner = await authenticate(request, reply, options);
      if (!owner) return reply;

      const endpoint = parsePushEndpoint(request.body);

      if (!endpoint) {
        return reply.code(400).send({ success: false, error: "Suscripción inválida" });
      }

      await (await loadService()).unsubscribe(owner, endpoint);
      return reply.code(200).send({ success: true });
    });
  };
}

export const clinicPushSubscriptionsRoutes = createPushSubscriptionsRoutes(authenticateClinic);
export const particularPushSubscriptionsRoutes =
  createPushSubscriptionsRoutes(authenticateParticular);
