import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";

import type { AdminMfaService } from "../features/admin-mfa/index.ts";
import { STEP_UP_REQUIRED_CODE } from "../lib/admin-step-up-gate.ts";
import { buildAdminDeviceCookie } from "../lib/admin-login-device.ts";
import {
  buildAdminMfaCookie,
  readAdminMfaCookie,
} from "../lib/admin-mfa-cookie.ts";
import { AUDIT_EVENTS } from "../lib/audit.ts";
import {
  getAllowedOriginForCors,
  getAllowedOrigins,
  getRequestOrigin,
} from "../lib/cors-headers.ts";
import type { AdminMfaChange } from "../lib/email.ts";
import { ENV } from "../lib/env.ts";
import {
  authenticateFastifyAdmin,
  getRequestAdminAuthContext,
} from "../lib/fastify-admin-auth.ts";
import {
  buildLoginRateLimitKey,
  buildLoginRateLimitResponse,
  buildLoginRateLimitUnavailableResponse,
  getLoginRateLimitKeyMetadata,
  LOGIN_RATE_LIMIT_MAX_ATTEMPTS,
  LOGIN_RATE_LIMIT_UNAVAILABLE_RETRY_SECONDS,
  LOGIN_RATE_LIMIT_WINDOW_MS,
} from "../lib/login-rate-limit.ts";
import { logError, logWarn, serializeError } from "../lib/logger.ts";
import {
  consumeRateLimitAttempt,
  createMemoryRateLimitStore,
  createPersistentRateLimitStore,
  type RateLimitStore,
} from "../lib/rate-limit-store.ts";

const RECENT_MFA_MS = 10 * 60 * 1000;

type AdminRecord = {
  id: number;
  username: string;
  passwordHash: string;
  email?: string | null;
};

type SessionRecord = {
  id?: number;
  adminUserId: number;
  expiresAt: Date | null;
  lastAccess?: Date | null;
  mfaVerifiedAt?: Date | null;
};

export type AdminMfaNativeRoutesDeps = {
  adminMfa: AdminMfaService;
  createAdminSession: (input: {
    adminUserId: number;
    tokenHash: string;
    expiresAt: Date;
    mfaVerifiedAt: Date;
    mfaCredentialId: number;
  }) => Promise<unknown>;
  markAdminSessionMfaVerified: (input: {
    sessionId: number;
    mfaVerifiedAt: Date;
    mfaCredentialId: number;
  }) => Promise<void>;
  deleteAdminSession: (tokenHash: string) => Promise<void>;
  getAdminSessionByToken: (tokenHash: string) => Promise<SessionRecord | null>;
  getAdminUserById: (
    adminUserId: number,
  ) => Promise<AdminRecord | null | undefined>;
  updateAdminSessionLastAccess: (tokenHash: string) => Promise<void>;
  generateSessionToken: () => string;
  hashSessionToken: (token: string) => string;
  verifyPassword: (
    password: string,
    passwordHash: string,
  ) => Promise<{ valid: boolean }>;
  writeAuditLog: (req: unknown, input: never) => Promise<void>;
  recordLoginFailedAttempt: (input: {
    surface: "admin";
    username: string | null;
    reason: "invalid_credentials";
    ipAddress: string | null;
    userAgent: string | null;
    createdAt: Date;
  }) => Promise<unknown>;
  rateLimitStore: RateLimitStore;
  sendFactorChangeEmail: (input: {
    to: string | null | undefined;
    change: AdminMfaChange;
    occurredAt: Date;
    requestId: string;
  }) => Promise<unknown>;
};

export type AdminMfaNativeRoutesOptions = Partial<AdminMfaNativeRoutesDeps> & {
  now?: () => number;
};

async function loadDefaultDeps(): Promise<AdminMfaNativeRoutesDeps> {
  const db = await import("../db.ts");
  const authSecurity = await import("../lib/auth-security.ts");
  const audit = await import("../lib/audit.ts");
  const feature = await import("../features/admin-mfa/index.ts");
  const repository = await import(
    "../features/admin-mfa/infrastructure/admin-mfa-repository.ts"
  );

  const email = await import("../lib/email.ts");

  return {
    sendFactorChangeEmail: email.sendAdminMfaChangeEmail,
    adminMfa: feature.createDefaultAdminMfaService(),
    createAdminSession: repository.createAdminSessionForActiveCredential,
    markAdminSessionMfaVerified: db.markAdminSessionMfaVerified,
    deleteAdminSession: db.deleteAdminSession,
    getAdminSessionByToken: db.getAdminSessionByToken,
    getAdminUserById: db.getAdminUserById,
    updateAdminSessionLastAccess: db.updateAdminSessionLastAccess,
    generateSessionToken: authSecurity.generateSessionToken,
    hashSessionToken: authSecurity.hashSessionToken,
    verifyPassword: authSecurity.verifyPassword,
    writeAuditLog:
      audit.writeAuditLog as AdminMfaNativeRoutesDeps["writeAuditLog"],
    recordLoginFailedAttempt: db.recordLoginFailedAttempt,
    rateLimitStore: createPersistentRateLimitStore(
      {
        get: db.getLoginRateLimitEntry,
        set: db.setLoginRateLimitEntry,
        increment: db.incrementLoginRateLimitEntry,
        consume: db.consumeLoginRateLimitAttempt,
        cleanupExpired: db.deleteExpiredLoginRateLimitEntries,
        delete: db.deleteLoginRateLimitEntry,
      },
      { metadataForKey: getLoginRateLimitKeyMetadata },
    ),
  };
}

function reject(reply: FastifyReply, status: number, error: string) {
  return reply.code(status).send({ success: false, error });
}

// Mismo contrato que el gate: el cliente reconfirma y reintenta.
function requireStepUp(reply: FastifyReply) {
  return reply.code(403).send({
    success: false,
    code: STEP_UP_REQUIRED_CODE,
    error: "Confirmá con tu autenticador para continuar",
  });
}

function readBody(request: FastifyRequest): Record<string, unknown> {
  return request.body && typeof request.body === "object"
    ? (request.body as Record<string, unknown>)
    : {};
}

export const adminMfaNativeRoutes: FastifyPluginAsync<
  AdminMfaNativeRoutesOptions
> = async (app, options) => {
  const defaults =
    options.adminMfa && options.createAdminSession
      ? undefined
      : await loadDefaultDeps();
  const deps = {
    rateLimitStore: createMemoryRateLimitStore(),
    recordLoginFailedAttempt: async () => undefined,
    sendFactorChangeEmail: async () => undefined,
    ...defaults,
    ...options,
  } as AdminMfaNativeRoutesDeps;
  const now = options.now ?? (() => Date.now());
  const allowedOrigins = new Set(getAllowedOrigins());

  // Más estricto que el resto: un método mutante sin origen se rechaza.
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

  async function chargeAttempt(
    request: FastifyRequest,
    reply: FastifyReply,
    identifier: string,
    limit: { max: number; windowMs: number } = {
      max: LOGIN_RATE_LIMIT_MAX_ATTEMPTS,
      windowMs: LOGIN_RATE_LIMIT_WINDOW_MS,
    },
  ): Promise<string | null> {
    const key = buildLoginRateLimitKey({
      surface: "admin",
      identifier,
      ipAddress: null,
    });
    const currentTime = now();

    try {
      const entry = await consumeRateLimitAttempt(deps.rateLimitStore, key, {
        windowMs: limit.windowMs,
        now: currentTime,
      });

      if (entry.count > limit.max) {
        reply.code(429).send(
          buildLoginRateLimitResponse({
            resetAt: entry.resetAt,
            now: currentTime,
          }),
        );
        return null;
      }

      return key;
    } catch (error) {
      logError("ADMIN_MFA_RATE_LIMIT_FAILED", {
        requestId: request.id,
        errorName: serializeError(error).name,
      });
      reply.header(
        "Retry-After",
        String(LOGIN_RATE_LIMIT_UNAVAILABLE_RETRY_SECONDS),
      );
      reply.code(503).send(buildLoginRateLimitUnavailableResponse());
      return null;
    }
  }

  async function releaseAttempts(request: FastifyRequest, key: string) {
    try {
      await deps.rateLimitStore.delete?.(key);
    } catch (error) {
      // El cupo queda cobrado: el lado seguro.
      logError("ADMIN_MFA_RATE_LIMIT_RESET_FAILED", {
        requestId: request.id,
        errorName: serializeError(error).name,
      });
    }
  }

  function writeAudit(
    request: FastifyRequest,
    event: string,
    adminUserId: number,
    metadata: Record<string, unknown> = {},
  ) {
    return deps.writeAuditLog(
      {
        method: request.method,
        originalUrl: request.url,
        ip: request.ip,
        headers: request.headers,
      },
      {
        event,
        targetAdminUserId: adminUserId,
        metadata,
        actor: { type: "admin_user", adminUserId },
      } as never,
    );
  }

  // Informativo: ni espera al transporte ni puede hacer fallar el cambio.
  function notifyFactorChange(
    request: FastifyRequest,
    adminUserId: number,
    change: AdminMfaChange,
  ) {
    const occurredAt = new Date(now());

    void (async () => {
      const admin = await deps.getAdminUserById(adminUserId);
      await deps.sendFactorChangeEmail({
        to: admin?.email,
        change,
        occurredAt,
        requestId: request.id,
      });
    })().catch((error) => {
      logWarn("ADMIN_MFA_CHANGE_NOTICE_FAILED", {
        requestId: request.id,
        errorName: serializeError(error).name,
      });
    });
  }

  async function authenticate(request: FastifyRequest, reply: FastifyReply) {
    const authDeps = {
      deleteAdminSession: deps.deleteAdminSession,
      getAdminSessionByToken: deps.getAdminSessionByToken,
      getAdminUserById: async (adminUserId: number) =>
        (await deps.getAdminUserById(adminUserId)) ?? null,
      updateAdminSessionLastAccess: deps.updateAdminSessionLastAccess,
      hashSessionToken: deps.hashSessionToken,
      now,
    };
    const admin = await authenticateFastifyAdmin(request, reply, authDeps);

    if (!admin) {
      return null;
    }

    const context = await getRequestAdminAuthContext(request, authDeps);

    if (admin.sessionId === undefined || !context.ok) {
      reject(reply, 401, "Sesión admin inválida");
      return null;
    }

    return {
      admin,
      sessionId: admin.sessionId,
      session: context.session as SessionRecord,
    };
  }

  // Agregar un segundo autenticador exige haber usado uno hace poco: la
  // contraseña sola no alcanza para sumar factores a una cuenta ya protegida.
  function hasRecentMfa(session: SessionRecord) {
    const verifiedAt = session.mfaVerifiedAt?.getTime();

    return verifiedAt !== undefined && now() - verifiedAt <= RECENT_MFA_MS;
  }

  async function canEnroll(adminUserId: number, session: SessionRecord) {
    const credentials = await deps.adminMfa.listCredentials(adminUserId);

    return credentials.length === 0 || hasRecentMfa(session);
  }

  async function findLogin(request: FastifyRequest) {
    const token = readAdminMfaCookie(request.headers.cookie);

    return token ? deps.adminMfa.findLoginChallenge(token, now()) : null;
  }

  app.post("/login/options", async (request, reply) => {
    const challenge = await findLogin(request);

    if (!challenge) {
      return reject(reply, 401, "Verificación expirada");
    }

    const publicKey = await deps.adminMfa.loginOptions(challenge);

    return publicKey
      ? reply.code(200).send({ success: true, options: publicKey })
      : reject(reply, 503, "Verificación no disponible");
  });

  app.post("/login/verify", async (request, reply) => {
    const challenge = await findLogin(request);

    if (!challenge) {
      return reject(reply, 401, "Verificación expirada");
    }

    const limitKey = await chargeAttempt(
      request,
      reply,
      `mfa-verify:${challenge.adminUserId}`,
    );

    if (!limitKey) {
      return reply;
    }

    const currentTime = now();
    const verified = await deps.adminMfa.verifyLogin({
      challenge,
      response: readBody(request).response as never,
      now: currentTime,
    });
    const admin = await deps.getAdminUserById(challenge.adminUserId);

    if (!verified || !admin) {
      await writeAudit(
        request,
        AUDIT_EVENTS.ADMIN_MFA_FAILED,
        challenge.adminUserId,
      );
      await deps.recordLoginFailedAttempt({
        surface: "admin",
        username: admin?.username ?? null,
        reason: "invalid_credentials",
        ipAddress: request.ip || null,
        userAgent: request.headers["user-agent"] ?? null,
        createdAt: new Date(currentTime),
      });

      return reject(reply, 401, "Verificación fallida");
    }

    const token = deps.generateSessionToken();
    const expiresAt = new Date(
      currentTime + ENV.adminSessionTtlHours * 60 * 60 * 1000,
    );

    const session = await deps.createAdminSession({
      adminUserId: admin.id,
      tokenHash: deps.hashSessionToken(token),
      expiresAt,
      mfaVerifiedAt: new Date(currentTime),
      mfaCredentialId: verified.credentialRowId,
    });

    // La credencial se revocó entre la verificación y la sesión.
    if (session === null) {
      await writeAudit(
        request,
        AUDIT_EVENTS.ADMIN_MFA_FAILED,
        challenge.adminUserId,
      );

      return reject(reply, 401, "Verificación fallida");
    }

    await releaseAttempts(request, limitKey);
    await writeAudit(request, AUDIT_EVENTS.ADMIN_MFA_VERIFIED, admin.id, {
      credentialRowId: verified.credentialRowId,
    });
    await writeAudit(request, AUDIT_EVENTS.ADMIN_LOGIN_SUCCEEDED, admin.id, {
      username: admin.username,
      sessionExpiresAt: expiresAt,
    });

    const sessionCookie = [
      `${ENV.adminCookieName}=${encodeURIComponent(token)}`,
      "Path=/",
      "HttpOnly",
      `SameSite=${ENV.cookieSameSite}`,
      ...(ENV.cookieSecure ? ["Secure"] : []),
      `Max-Age=${ENV.adminSessionTtlHours * 60 * 60}`,
    ].join("; ");

    reply.header("set-cookie", [
      sessionCookie,
      buildAdminDeviceCookie(admin, currentTime),
      buildAdminMfaCookie("", 0),
    ]);

    return reply.code(200).send({
      success: true,
      admin: { id: admin.id, username: admin.username },
    });
  });

  app.get("/credentials", async (request, reply) => {
    const auth = await authenticate(request, reply);

    if (!auth) {
      return reply;
    }

    const credentials = await deps.adminMfa.listCredentials(auth.admin.id);

    return reply.code(200).send({
      success: true,
      credentials: credentials.map(({ id, label, createdAt, lastUsedAt }) => ({
        id,
        label,
        createdAt,
        lastUsedAt,
      })),
    });
  });

  app.post("/credentials/options", async (request, reply) => {
    const auth = await authenticate(request, reply);

    if (!auth) {
      return reply;
    }

    if (!deps.adminMfa.isConfigured()) {
      return reject(reply, 503, "Registro de autenticadores no disponible");
    }

    const limitKey = await chargeAttempt(
      request,
      reply,
      `mfa-enroll:${auth.admin.id}`,
    );

    if (!limitKey) {
      return reply;
    }

    const { password } = readBody(request);
    const record = await deps.getAdminUserById(auth.admin.id);

    if (
      typeof password !== "string" ||
      !record ||
      !(await deps.verifyPassword(password, record.passwordHash)).valid
    ) {
      return reject(reply, 403, "No se pudo verificar la credencial");
    }

    await releaseAttempts(request, limitKey);

    if (!(await canEnroll(auth.admin.id, auth.session))) {
      return requireStepUp(reply);
    }

    const started = await deps.adminMfa.registrationOptions({
      adminUserId: auth.admin.id,
      username: auth.admin.username,
      sessionId: auth.sessionId,
      now: now(),
    });

    if (!started) {
      return reject(reply, 429, "No se puede registrar otro autenticador");
    }

    reply.header("set-cookie", buildAdminMfaCookie(started.token));

    return reply.code(200).send({ success: true, options: started.options });
  });

  app.post("/credentials/verify", async (request, reply) => {
    const auth = await authenticate(request, reply);

    if (!auth) {
      return reply;
    }

    const body = readBody(request);
    const token = readAdminMfaCookie(request.headers.cookie);
    const label =
      typeof body.label === "string" ? body.label.trim().slice(0, 100) : "";

    if (!token || !label) {
      return reject(reply, 400, "Registro inválido");
    }

    if (!(await canEnroll(auth.admin.id, auth.session))) {
      return requireStepUp(reply);
    }

    const registered = await deps.adminMfa.verifyRegistration({
      token,
      adminUserId: auth.admin.id,
      sessionId: auth.sessionId,
      response: body.response as never,
      label,
      now: now(),
    });

    if (!registered) {
      return reject(reply, 400, "Registro inválido");
    }

    await writeAudit(request, AUDIT_EVENTS.ADMIN_MFA_ENROLLED, auth.admin.id, {
      credentialRowId: registered.credentialRowId,
    });
    notifyFactorChange(request, auth.admin.id, "enrolled");
    reply.header("set-cookie", buildAdminMfaCookie("", 0));

    // Con el segundo autenticador se entregan, una sola vez, los códigos.
    const recoveryCodes = await deps.adminMfa.issueInitialRecoveryCodes(
      auth.admin.id,
      now(),
    );

    return reply.code(201).send({
      success: true,
      ...(recoveryCodes ? { recoveryCodes } : {}),
    });
  });

  app.post<{ Params: { id: string } }>(
    "/credentials/:id/revoke",
    async (request, reply) => {
      const auth = await authenticate(request, reply);

      if (!auth) {
        return reply;
      }

      const credentialRowId = Number(request.params.id);

      if (!Number.isSafeInteger(credentialRowId) || credentialRowId < 1) {
        return reject(reply, 400, "Credencial inválida");
      }

      if (!hasRecentMfa(auth.session)) {
        return requireStepUp(reply);
      }

      const outcome = await deps.adminMfa.revokeCredential({
        adminUserId: auth.admin.id,
        credentialRowId,
        now: now(),
      });

      if (outcome === "not_found") {
        return reject(reply, 404, "Credencial no encontrada");
      }

      if (outcome === "last_credential") {
        return reject(reply, 409, "No se puede revocar la última credencial");
      }

      await writeAudit(request, AUDIT_EVENTS.ADMIN_MFA_REVOKED, auth.admin.id, {
        credentialRowId,
      });
      notifyFactorChange(request, auth.admin.id, "revoked");

      return reply.code(200).send({ success: true });
    },
  );

  app.post("/step-up/options", async (request, reply) => {
    const auth = await authenticate(request, reply);

    if (!auth) {
      return reply;
    }

    const limitKey = await chargeAttempt(
      request,
      reply,
      `mfa-step-up:${auth.admin.id}`,
    );

    if (!limitKey) {
      return reply;
    }

    const started = await deps.adminMfa.startStepUp({
      adminUserId: auth.admin.id,
      sessionId: auth.sessionId,
      now: now(),
    });

    if (!started) {
      return reject(reply, 409, "No hay un autenticador para reconfirmar");
    }

    reply.header("set-cookie", buildAdminMfaCookie(started.token));

    return reply.code(200).send({ success: true, options: started.options });
  });

  app.post("/step-up/verify", async (request, reply) => {
    const auth = await authenticate(request, reply);

    if (!auth) {
      return reply;
    }

    const token = readAdminMfaCookie(request.headers.cookie);
    const challenge = token
      ? await deps.adminMfa.findStepUpChallenge(token, auth.sessionId, now())
      : null;

    if (!challenge) {
      return reject(reply, 401, "Verificación expirada");
    }

    const limitKey = await chargeAttempt(
      request,
      reply,
      `mfa-verify:${auth.admin.id}`,
    );

    if (!limitKey) {
      return reply;
    }

    const currentTime = now();
    const verified = await deps.adminMfa.verifyLogin({
      challenge,
      response: readBody(request).response as never,
      now: currentTime,
    });

    if (!verified) {
      await writeAudit(request, AUDIT_EVENTS.ADMIN_MFA_FAILED, auth.admin.id, {
        method: "step_up",
      });

      return reject(reply, 401, "Verificación fallida");
    }

    await deps.markAdminSessionMfaVerified({
      sessionId: auth.sessionId,
      mfaVerifiedAt: new Date(currentTime),
      mfaCredentialId: verified.credentialRowId,
    });
    await releaseAttempts(request, limitKey);
    await writeAudit(request, AUDIT_EVENTS.ADMIN_MFA_VERIFIED, auth.admin.id, {
      credentialRowId: verified.credentialRowId,
      method: "step_up",
    });
    reply.header("set-cookie", buildAdminMfaCookie("", 0));

    return reply.code(200).send({ success: true });
  });

  app.post("/recovery-codes", async (request, reply) => {
    const auth = await authenticate(request, reply);

    if (!auth) {
      return reply;
    }

    const credentials = await deps.adminMfa.listCredentials(auth.admin.id);

    if (credentials.length === 0 || !hasRecentMfa(auth.session)) {
      return requireStepUp(reply);
    }

    const recoveryCodes = await deps.adminMfa.regenerateRecoveryCodes(
      auth.admin.id,
      now(),
    );

    await writeAudit(
      request,
      AUDIT_EVENTS.ADMIN_MFA_RECOVERY_REGENERATED,
      auth.admin.id,
    );
    notifyFactorChange(request, auth.admin.id, "recovery_codes_regenerated");

    return reply.code(200).send({ success: true, recoveryCodes });
  });

  // El desafío de login prueba la contraseña; el código reemplaza al
  // autenticador perdido sólo para registrar uno nuevo, nunca da sesión.
  app.post("/recovery", async (request, reply) => {
    const challenge = await findLogin(request);

    if (!challenge) {
      return reject(reply, 401, "Verificación expirada");
    }

    const limitKey = await chargeAttempt(
      request,
      reply,
      `mfa-recovery:${challenge.adminUserId}`,
      { max: 5, windowMs: 60 * 60 * 1000 },
    );

    if (!limitKey) {
      return reply;
    }

    const admin = await deps.getAdminUserById(challenge.adminUserId);
    const started = admin
      ? await deps.adminMfa.startRecovery({
          challenge,
          username: admin.username,
          code: readBody(request).code,
          now: now(),
        })
      : null;

    if (!admin || !started) {
      await writeAudit(
        request,
        AUDIT_EVENTS.ADMIN_MFA_FAILED,
        challenge.adminUserId,
        { method: "recovery_code" },
      );

      return reject(reply, 401, "Código inválido");
    }

    await writeAudit(
      request,
      AUDIT_EVENTS.ADMIN_MFA_RECOVERY_USED,
      challenge.adminUserId,
    );
    reply.header("set-cookie", buildAdminMfaCookie(started.token));

    return reply.code(200).send({ success: true, options: started.options });
  });

  app.post("/recovery/verify", async (request, reply) => {
    const token = readAdminMfaCookie(request.headers.cookie);
    const challenge = token
      ? await deps.adminMfa.findRecoveryChallenge(token, now())
      : null;
    const body = readBody(request);
    const label =
      typeof body.label === "string" ? body.label.trim().slice(0, 100) : "";

    if (!challenge || !label) {
      return reject(reply, 401, "Verificación expirada");
    }

    const completed = await deps.adminMfa.completeRecovery({
      challenge,
      response: body.response as never,
      label,
      now: now(),
    });

    if (!completed) {
      return reject(reply, 400, "Registro inválido");
    }

    await writeAudit(
      request,
      AUDIT_EVENTS.ADMIN_MFA_ENROLLED,
      challenge.adminUserId,
      { viaRecovery: true },
    );
    notifyFactorChange(request, challenge.adminUserId, "recovery_completed");
    reply.header("set-cookie", buildAdminMfaCookie("", 0));

    // Sin sesión: las anteriores se revocaron, hay que iniciar de nuevo.
    return reply
      .code(201)
      .send({ success: true, recoveryCodes: completed.recoveryCodes });
  });
};
