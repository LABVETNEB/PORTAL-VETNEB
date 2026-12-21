import type {
  FastifyPluginAsync,
  FastifyReply,
  FastifyRequest,
} from "fastify";

import type {
  AccountDisableService,
  DisableTargetKind,
} from "../features/account-disable/index.ts";
import {
  getAllowedOriginForCors,
  getAllowedOrigins,
  getRequestOrigin,
} from "../lib/cors-headers.ts";
import { authenticateFastifyAdmin } from "../lib/fastify-admin-auth.ts";
import { logError, serializeError } from "../lib/logger.ts";

type SessionRecord = {
  id?: number;
  adminUserId: number;
  expiresAt: Date | null;
  lastAccess?: Date | null;
  mfaVerifiedAt?: Date | null;
};

export type AdminAccountDisableRoutesDeps = {
  accountDisable: AccountDisableService;
  deleteAdminSession: (tokenHash: string) => Promise<void>;
  getAdminSessionByToken: (tokenHash: string) => Promise<SessionRecord | null>;
  getAdminUserById: (
    adminUserId: number,
  ) => Promise<{ id: number; username: string } | null | undefined>;
  updateAdminSessionLastAccess: (tokenHash: string) => Promise<void>;
  hashSessionToken: (token: string) => string;
};

export type AdminAccountDisableRoutesOptions =
  Partial<AdminAccountDisableRoutesDeps> & { now?: () => number };

async function loadDefaultDeps(): Promise<AdminAccountDisableRoutesDeps> {
  const db = await import("../db.ts");
  const authSecurity = await import("../lib/auth-security.ts");
  const feature = await import("../features/account-disable/index.ts");

  return {
    accountDisable: feature.createDefaultAccountDisableService(),
    deleteAdminSession: db.deleteAdminSession,
    getAdminSessionByToken: db.getAdminSessionByToken,
    getAdminUserById: db.getAdminUserById,
    updateAdminSessionLastAccess: db.updateAdminSessionLastAccess,
    hashSessionToken: authSecurity.hashSessionToken,
  };
}

function reject(reply: FastifyReply, status: number, error: string) {
  return reply.code(status).send({ success: false, error });
}

function parseId(value: unknown): number | null {
  if (typeof value !== "string" || !/^[0-9]{1,9}$/.test(value)) {
    return null;
  }

  const id = Number(value);

  return id > 0 ? id : null;
}

function auditContext(request: FastifyRequest) {
  return {
    method: request.method,
    originalUrl: request.url,
    ip: request.ip,
    headers: request.headers,
    requestId: request.id,
  };
}

export const adminAccountDisableRoutes: FastifyPluginAsync<
  AdminAccountDisableRoutesOptions
> = async (app, options) => {
  const defaults = options.accountDisable ? undefined : await loadDefaultDeps();
  const deps = { ...defaults, ...options } as AdminAccountDisableRoutesDeps;
  const now = options.now ?? (() => Date.now());
  const allowedOrigins = new Set(getAllowedOrigins());
  const { isDisableReasonCode } = await import(
    "../features/account-disable/application/account-disable-service.ts"
  );

  app.addHook("onRequest", async (request, reply) => {
    reply.header("cache-control", "no-store");

    const allowed = getAllowedOriginForCors(request, allowedOrigins);

    if (allowed) {
      reply.header("vary", "Origin");
      reply.header("access-control-allow-origin", allowed);
      reply.header("access-control-allow-credentials", "true");
    }

    const origin = getRequestOrigin(request);

    if (request.method !== "GET" && (!origin || !allowedOrigins.has(origin))) {
      return reject(reply, 403, "Origen no permitido");
    }

    return undefined;
  });

  async function authenticate(request: FastifyRequest, reply: FastifyReply) {
    return authenticateFastifyAdmin(request, reply, {
      deleteAdminSession: deps.deleteAdminSession,
      getAdminSessionByToken: deps.getAdminSessionByToken,
      getAdminUserById: async (adminUserId: number) =>
        (await deps.getAdminUserById(adminUserId)) ?? null,
      updateAdminSessionLastAccess: deps.updateAdminSessionLastAccess,
      hashSessionToken: deps.hashSessionToken,
      now,
    });
  }

  function unexpected(request: FastifyRequest, reply: FastifyReply, error: unknown) {
    logError("ADMIN_ACCOUNT_DISABLE_FAILED", {
      requestId: request.id,
      errorName: serializeError(error).name,
    });

    return reject(reply, 500, "No se pudo completar la operación");
  }

  const disableHandler =
    (kind: DisableTargetKind) =>
    async (request: FastifyRequest, reply: FastifyReply) => {
      const admin = await authenticate(request, reply);

      if (!admin) {
        return reply;
      }

      const params = request.params as Record<string, unknown>;
      const id = parseId(params.targetId);
      const body = (request.body ?? {}) as Record<string, unknown>;

      if (id === null) {
        return reject(reply, 400, "Identificador inválido");
      }

      if (!isDisableReasonCode(body.reasonCode)) {
        return reject(reply, 400, "Motivo inválido");
      }

      try {
        const result = await deps.accountDisable.disable({
          kind,
          id,
          reasonCode: body.reasonCode,
          actorAdminUserId: admin.id,
          auditContext: auditContext(request),
          now: new Date(now()),
        });

        switch (result.status) {
          case "not_found":
            return reject(reply, 404, "No encontrado");
          case "already_disabled":
            return reject(reply, 409, "La cuenta ya está deshabilitada");
          case "self":
            return reject(reply, 409, "No podés deshabilitar tu propia cuenta");
          case "last_admin":
            return reject(
              reply,
              409,
              "No se puede dejar el sistema sin otro administrador con acceso",
            );
          default:
            return reply.code(200).send({
              success: true,
              sessionsRevoked: result.sessionsRevoked,
              ...(result.lastOwner ? { warning: "last_clinic_owner" } : {}),
            });
        }
      } catch (error) {
        return unexpected(request, reply, error);
      }
    };

  const enableHandler =
    (kind: DisableTargetKind) =>
    async (request: FastifyRequest, reply: FastifyReply) => {
      const admin = await authenticate(request, reply);

      if (!admin) {
        return reply;
      }

      const id = parseId((request.params as Record<string, unknown>).targetId);

      if (id === null) {
        return reject(reply, 400, "Identificador inválido");
      }

      try {
        const result = await deps.accountDisable.enable({
          kind,
          id,
          actorAdminUserId: admin.id,
          auditContext: auditContext(request),
          now: new Date(now()),
        });

        switch (result.status) {
          case "not_found":
            return reject(reply, 404, "No encontrado");
          case "not_disabled":
            return reject(reply, 409, "La cuenta no está deshabilitada");
          case "credentials_reset_required":
            return reject(
              reply,
              409,
              "Tras un incidente de seguridad hay que resetear las credenciales antes de reactivar",
            );
          default:
            return reply.code(200).send({ success: true });
        }
      } catch (error) {
        return unexpected(request, reply, error);
      }
    };

  app.post("/users-roles/admin/:targetId/disable", disableHandler("admin_user"));
  app.post("/users-roles/admin/:targetId/enable", enableHandler("admin_user"));
  app.post("/users-roles/clinic/:targetId/disable", disableHandler("clinic_user"));
  app.post("/users-roles/clinic/:targetId/enable", enableHandler("clinic_user"));
  app.post("/clinics/:targetId/disable", disableHandler("clinic"));
  app.post("/clinics/:targetId/enable", enableHandler("clinic"));
};
