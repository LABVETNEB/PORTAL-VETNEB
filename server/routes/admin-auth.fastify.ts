import type {
  FastifyPluginAsync,
  FastifyReply,
  FastifyRequest,
} from "fastify";
import { AUDIT_EVENTS } from "../lib/audit.ts";
import { logError, logWarn, serializeError } from "../lib/logger.ts";
import {
  enforceTrustedOrigin,
  getAllowedOriginForCors,
  getAllowedOrigins,
  getRequestOrigin,
} from "../lib/cors-headers.ts";
import { ENV } from "../lib/env.ts";
import {
  authenticateFastifyAdmin,
  clearRequestAdminAuthContext,
} from "../lib/fastify-admin-auth.ts";
import {
  buildLoginRateLimitResponse,
  buildLoginRateLimitHeaders,
  buildLoginRateLimitUnavailableResponse,
  applyLoginIdentifierCeiling,
  buildLoginRateLimitKey,
  buildLoginSourceKey,
  buildMissingCredentialsLoginRateLimitKey,
  getLoginRateLimitKeyMetadata,
  LOGIN_RATE_LIMIT_EXPOSED_HEADERS,
  LOGIN_RATE_LIMIT_MAX_ATTEMPTS,
  LOGIN_RATE_LIMIT_UNAVAILABLE_RETRY_SECONDS,
  LOGIN_RATE_LIMIT_WINDOW_MS,
} from "../lib/login-rate-limit.ts";
import {
  buildAdminDeviceCookie,
  chargeAdminDeviceAttempt,
  resolveAdminDevice,
} from "../lib/admin-login-device.ts";
import { buildAdminMfaCookie } from "../lib/admin-mfa-cookie.ts";
import type { AdminMfaService } from "../features/admin-mfa/index.ts";
import {
  createMemoryRateLimitStore,
  createPersistentRateLimitStore,
  consumeRateLimitAttempt,
  type RateLimitEntry,
  type RateLimitStore,
} from "../lib/rate-limit-store.ts";
import { logRequestCompletion } from "../middlewares/request-logger.ts";
import {
  createRuntimeTimer,
  type RuntimeTimer,
} from "../lib/runtime-timing.ts";

type VerifyPasswordResult = {
  valid: boolean;
  needsRehash: boolean;
};

type AdminUserRecord = {
  id: number;
  username: string;
  passwordHash: string;
};

type SessionAdminUserRecord = {
  id: number;
  username: string;
};

type AdminSessionRecord = {
  adminUserId: number;
  expiresAt: Date | null;
  lastAccess?: Date | null;
};

type AuthenticatedAdminUser = {
  id: number;
  username: string;
  sessionToken: string;
};

type AuditWriteInput = {
  event: string;
  targetAdminUserId?: number | null;
  metadata?: Record<string, unknown>;
  actor?: {
    type: string;
    adminUserId?: number | null;
  };
};

type LoginFailedAttemptReason =
  | "missing_credentials"
  | "invalid_credentials"
  | "rate_limited";

type RecordLoginFailedAttemptInput = {
  surface: "admin";
  username?: string | null;
  reason: LoginFailedAttemptReason;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: Date;
};

export type AdminAuthNativeRoutesOptions = {
  adminMfa?: Pick<AdminMfaService, "startLogin">;
  createAdminSession?: (input: {
    adminUserId: number;
    tokenHash: string;
    expiresAt: Date;
  }) => Promise<unknown>;
  deleteAdminSession?: (tokenHash: string) => Promise<void>;
  getAdminSessionByToken?: (
    tokenHash: string,
  ) => Promise<AdminSessionRecord | null>;
  getAdminUserById?: (
    adminUserId: number,
  ) => Promise<SessionAdminUserRecord | null>;
  getAdminUserByUsername?: (
    username: string,
  ) => Promise<AdminUserRecord | null>;
  getAdminUserForPasswordChange?: (
    adminUserId: number,
  ) => Promise<AdminUserRecord | null>;
  updateAdminSessionLastAccess?: (tokenHash: string) => Promise<void>;
  changeAdminPasswordAndRevokeOtherSessions?: (input: {
    adminUserId: number;
    passwordHash: string;
    keepSessionTokenHash: string;
  }) => Promise<{ revokedSessionCount: number } | null>;
  generateSessionToken?: () => string;
  hashPassword?: (password: string) => Promise<string>;
  hashSessionToken?: (token: string) => string;
  verifyPassword?: (
    password: string,
    passwordHash: string,
  ) => Promise<VerifyPasswordResult>;
  writeAuditLog?: (req: unknown, input: AuditWriteInput) => Promise<void>;
  recordLoginFailedAttempt?: (
    input: RecordLoginFailedAttemptInput,
  ) => Promise<unknown>;
  loginRateLimitWindowMs?: number;
  loginRateLimitMaxAttempts?: number;
  loginRateLimitStore?: RateLimitStore;
  now?: () => number;
};

const REQUEST_TIMER_KEY = "__adminAuthRequestTimer";
const PASSWORD_CHANGE_MIN_LENGTH = 8;
const PASSWORD_CHANGE_ERROR_MESSAGE = "No se pudo actualizar la credencial.";
const ADMIN_PASSWORD_CHANGED_AUDIT_EVENT = "auth.admin.password.changed";

type AdminAuthFastifyRequest = FastifyRequest & {
  [REQUEST_TIMER_KEY]?: RuntimeTimer;
};

type NativeAdminAuthDeps = Required<
  Pick<
    AdminAuthNativeRoutesOptions,
    | "createAdminSession"
    | "deleteAdminSession"
    | "getAdminSessionByToken"
    | "getAdminUserById"
    | "getAdminUserByUsername"
    | "getAdminUserForPasswordChange"
    | "updateAdminSessionLastAccess"
    | "changeAdminPasswordAndRevokeOtherSessions"
    | "generateSessionToken"
    | "hashPassword"
    | "hashSessionToken"
    | "verifyPassword"
    | "writeAuditLog"
    | "recordLoginFailedAttempt"
  >
>;

type NativeAdminAuthDefaultDeps = NativeAdminAuthDeps & {
  adminMfa: Pick<AdminMfaService, "startLogin">;
  loginRateLimitStore: RateLimitStore;
};

let defaultDepsPromise: Promise<NativeAdminAuthDefaultDeps> | undefined;

async function loadDefaultDeps(): Promise<NativeAdminAuthDefaultDeps> {
  if (!defaultDepsPromise) {
    defaultDepsPromise = (async () => {
      const db = await import("../db.ts");
      const authSecurity = await import("../lib/auth-security.ts");
      const audit = await import("../lib/audit.ts");
      const mfa = await import("../features/admin-mfa/index.ts");

      return {
        adminMfa: mfa.createDefaultAdminMfaService(),
        createAdminSession: db.createAdminSession,
        deleteAdminSession: db.deleteAdminSession,
        getAdminSessionByToken: db.getAdminSessionByToken,
        getAdminUserById: db.getAdminUserById,
        getAdminUserByUsername: db.getAdminUserByUsername,
        getAdminUserForPasswordChange: db.getAdminUserById,
        updateAdminSessionLastAccess: db.updateAdminSessionLastAccess,
        changeAdminPasswordAndRevokeOtherSessions:
          db.changeAdminPasswordAndRevokeOtherSessions,
        generateSessionToken: authSecurity.generateSessionToken,
        hashPassword: authSecurity.hashPassword,
        hashSessionToken: authSecurity.hashSessionToken,
        verifyPassword: authSecurity.verifyPassword,
        writeAuditLog: audit.writeAuditLog as (
          req: unknown,
          input: AuditWriteInput,
        ) => Promise<void>,
        recordLoginFailedAttempt: db.recordLoginFailedAttempt,
        loginRateLimitStore: createPersistentRateLimitStore(
          {
            get: db.getLoginRateLimitEntry,
            set: db.setLoginRateLimitEntry,
            increment: db.incrementLoginRateLimitEntry,
            consume: db.consumeLoginRateLimitAttempt,
            cleanupExpired: db.deleteExpiredLoginRateLimitEntries,
            delete: db.deleteLoginRateLimitEntry,
          },
          {
            metadataForKey: getLoginRateLimitKeyMetadata,
          },
        ),
      };
    })();
  }

  return defaultDepsPromise;
}

function applyCorsHeaders(
  request: FastifyRequest,
  reply: FastifyReply,
  allowedOrigins: ReadonlySet<string>,
) {
  const allowedOrigin = getAllowedOriginForCors(request, allowedOrigins);

  if (!allowedOrigin) {
    return;
  }

  reply.header("vary", "Origin");
  reply.header("access-control-allow-origin", allowedOrigin);
  reply.header("access-control-allow-credentials", "true");
  reply.header(
    "access-control-expose-headers",
    LOGIN_RATE_LIMIT_EXPOSED_HEADERS,
  );
}

function serializeCookie(input: {
  name: string;
  value: string;
  maxAgeSeconds?: number;
  expires?: string;
}) {
  const parts = [
    `${input.name}=${encodeURIComponent(input.value)}`,
    "Path=/",
    "HttpOnly",
    `SameSite=${ENV.cookieSameSite}`,
  ];

  if (ENV.cookieSecure) {
    parts.push("Secure");
  }

  if (typeof input.maxAgeSeconds === "number") {
    parts.push(`Max-Age=${input.maxAgeSeconds}`);
  }

  if (input.expires) {
    parts.push(`Expires=${input.expires}`);
  }

  return parts.join("; ");
}

function buildAdminSessionCookie(token: string) {
  return serializeCookie({
    name: ENV.adminCookieName,
    value: token,
    maxAgeSeconds: ENV.adminSessionTtlHours * 60 * 60,
  });
}

function buildClearAdminSessionCookie() {
  return serializeCookie({
    name: ENV.adminCookieName,
    value: "",
    maxAgeSeconds: 0,
    expires: "Thu, 01 Jan 1970 00:00:00 GMT",
  });
}

function setLoginRateLimitHeaders(
  reply: FastifyReply,
  input: {
    max: number;
    windowMs: number;
    failedCount: number;
    resetAt: number;
    now: number;
    includeRetryAfter?: boolean;
  },
) {
  for (const [headerName, headerValue] of Object.entries(
    buildLoginRateLimitHeaders(input),
  )) {
    reply.header(headerName, headerValue);
  }
}

function sendLoginRateLimitUnavailable(reply: FastifyReply) {
  reply.header("Retry-After", String(LOGIN_RATE_LIMIT_UNAVAILABLE_RETRY_SECONDS));

  return reply.code(503).send(buildLoginRateLimitUnavailableResponse());
}

function isPasswordChangeBody(
  body: unknown,
): body is { currentPassword: string; newPassword: string } {
  if (!body || typeof body !== "object") {
    return false;
  }

  const candidate = body as {
    currentPassword?: unknown;
    newPassword?: unknown;
  };

  return (
    typeof candidate.currentPassword === "string" &&
    candidate.currentPassword.length > 0 &&
    typeof candidate.newPassword === "string" &&
    candidate.newPassword.length >= PASSWORD_CHANGE_MIN_LENGTH &&
    candidate.newPassword.trim().length >= PASSWORD_CHANGE_MIN_LENGTH
  );
}

function sendPasswordChangeRejected(reply: FastifyReply) {
  return reply.code(400).send({
    success: false,
    error: PASSWORD_CHANGE_ERROR_MESSAGE,
  });
}

function createMissingAdminPasswordChangeDep(name: string) {
  return async () => {
    throw new Error(`${name} dependency is required for admin password change`);
  };
}

function getUserAgent(request: FastifyRequest) {
  const value = request.headers["user-agent"];

  return typeof value === "string" && value.trim() ? value : null;
}

function createAuditRequestLike(
  request: FastifyRequest,
  admin?: Pick<AuthenticatedAdminUser, "id" | "username">,
) {
  return {
    method: request.method,
    originalUrl: request.url,
    ip: request.ip,
    headers: request.headers,
    adminAuth: admin
      ? {
          id: admin.id,
          username: admin.username,
        }
      : undefined,
  };
}

async function authenticateAdminUser(
  request: FastifyRequest,
  reply: FastifyReply,
  deps: NativeAdminAuthDeps,
  now: () => number,
): Promise<AuthenticatedAdminUser | null> {
  return authenticateFastifyAdmin(request, reply, {
    deleteAdminSession: deps.deleteAdminSession,
    getAdminSessionByToken: deps.getAdminSessionByToken,
    getAdminUserById: deps.getAdminUserById,
    updateAdminSessionLastAccess: deps.updateAdminSessionLastAccess,
    hashSessionToken: deps.hashSessionToken,
    now,
  });
}

export const adminAuthNativeRoutes: FastifyPluginAsync<
  AdminAuthNativeRoutesOptions
> = async (app, options) => {
  const hasAllInjectedDeps =
    !!options.createAdminSession &&
    !!options.deleteAdminSession &&
    !!options.getAdminSessionByToken &&
    !!options.getAdminUserById &&
    !!options.getAdminUserByUsername &&
    !!options.updateAdminSessionLastAccess &&
    !!options.generateSessionToken &&
    !!options.hashSessionToken &&
    !!options.verifyPassword &&
    !!options.writeAuditLog;

  const defaultDeps = hasAllInjectedDeps ? undefined : await loadDefaultDeps();

  const deps: NativeAdminAuthDeps = {
    createAdminSession:
      options.createAdminSession ?? defaultDeps!.createAdminSession,
    deleteAdminSession:
      options.deleteAdminSession ?? defaultDeps!.deleteAdminSession,
    getAdminSessionByToken:
      options.getAdminSessionByToken ?? defaultDeps!.getAdminSessionByToken,
    getAdminUserById:
      options.getAdminUserById ?? defaultDeps!.getAdminUserById,
    getAdminUserByUsername:
      options.getAdminUserByUsername ?? defaultDeps!.getAdminUserByUsername,
    getAdminUserForPasswordChange:
      options.getAdminUserForPasswordChange ??
      defaultDeps?.getAdminUserForPasswordChange ??
      (async (adminUserId: number) => {
        const getAdminUserById =
          options.getAdminUserById ?? defaultDeps?.getAdminUserById;
        const record = await getAdminUserById?.(adminUserId);

        return record && "passwordHash" in record
          ? (record as AdminUserRecord)
          : null;
      }),
    updateAdminSessionLastAccess:
      options.updateAdminSessionLastAccess ??
      defaultDeps!.updateAdminSessionLastAccess,
    changeAdminPasswordAndRevokeOtherSessions:
      options.changeAdminPasswordAndRevokeOtherSessions ??
      defaultDeps?.changeAdminPasswordAndRevokeOtherSessions ??
      createMissingAdminPasswordChangeDep(
        "changeAdminPasswordAndRevokeOtherSessions",
      ),
    generateSessionToken:
      options.generateSessionToken ?? defaultDeps!.generateSessionToken,
    hashPassword:
      options.hashPassword ??
      defaultDeps?.hashPassword ??
      createMissingAdminPasswordChangeDep("hashPassword"),
    hashSessionToken:
      options.hashSessionToken ?? defaultDeps!.hashSessionToken,
    verifyPassword: options.verifyPassword ?? defaultDeps!.verifyPassword,
    writeAuditLog: options.writeAuditLog ?? defaultDeps!.writeAuditLog,
    recordLoginFailedAttempt:
      options.recordLoginFailedAttempt ??
      defaultDeps?.recordLoginFailedAttempt ??
      (async () => undefined),
  };

  const adminMfa = options.adminMfa ?? defaultDeps?.adminMfa;
  const now = options.now ?? (() => Date.now());
  const loginRateLimitWindowMs =
    options.loginRateLimitWindowMs ?? LOGIN_RATE_LIMIT_WINDOW_MS;
  const loginRateLimitMaxAttempts =
    options.loginRateLimitMaxAttempts ?? LOGIN_RATE_LIMIT_MAX_ATTEMPTS;
  const allowedOrigins = new Set(getAllowedOrigins());
  const loginRateLimitStore =
    options.loginRateLimitStore ??
    defaultDeps?.loginRateLimitStore ??
    createMemoryRateLimitStore();

  app.addHook("onRequest", async (request, reply) => {
    (request as AdminAuthFastifyRequest)[REQUEST_TIMER_KEY] =
      createRuntimeTimer();

    applyCorsHeaders(request, reply, allowedOrigins);

    return undefined;
  });

  app.addHook("onResponse", async (request, reply) => {
    const timer =
      (request as AdminAuthFastifyRequest)[REQUEST_TIMER_KEY] ??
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

  const optionsHandler = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    const requestOrigin = getRequestOrigin(request);

    if (requestOrigin && !allowedOrigins.has(requestOrigin)) {
      return reply.code(403).send({
        success: false,
        error: "Origen no permitido",
      });
    }

    applyCorsHeaders(request, reply, allowedOrigins);
    reply.header("access-control-allow-methods", "GET,POST,OPTIONS");

    const requestedHeaders =
      typeof request.headers["access-control-request-headers"] === "string"
        ? request.headers["access-control-request-headers"]
        : "content-type";

    reply.header("access-control-allow-headers", requestedHeaders);
    return reply.code(204).send();
  };

  app.options("/login", optionsHandler);
  app.options("/me", optionsHandler);
  app.options("/logout", optionsHandler);
  app.options("/change-password", optionsHandler);

  app.post<{
    Body: {
      username?: unknown;
      password?: unknown;
    };
  }>("/login", async (request, reply) => {
    if (!enforceTrustedOrigin(request, reply, allowedOrigins)) {
      return reply;
    }

    const currentTime = now();

    const username =
      typeof request.body?.username === "string"
        ? request.body.username.trim()
        : "";
    const password =
      typeof request.body?.password === "string" ? request.body.password : "";

    const recordFailedLoginAttempt = async (input: {
      username?: string | null;
      reason: LoginFailedAttemptReason;
    }) => {
      try {
        await deps.recordLoginFailedAttempt({
          surface: "admin",
          username: input.username?.trim() || null,
          reason: input.reason,
          ipAddress: request.ip || null,
          userAgent: getUserAgent(request),
          createdAt: new Date(currentTime),
        });
      } catch (error) {
        logWarn("ADMIN_LOGIN_FAILED_ATTEMPT_RECORD_FAILED", {
          requestId: request.id,
          surface: "admin",
          reason: input.reason,
          errorName: serializeError(error).name,
        });
      }
    };

    const markMissingCredentials = async () => {
      const missingRateLimitKey = buildMissingCredentialsLoginRateLimitKey({
        surface: "admin",
        ipAddress: request.ip || null,
      });

      try {
        const updatedMissingEntry = await consumeRateLimitAttempt(
          loginRateLimitStore,
          missingRateLimitKey,
          { windowMs: loginRateLimitWindowMs, now: currentTime },
        );

        setLoginRateLimitHeaders(reply, {
          max: loginRateLimitMaxAttempts,
          windowMs: loginRateLimitWindowMs,
          failedCount: updatedMissingEntry.count,
          resetAt: updatedMissingEntry.resetAt,
          now: currentTime,
        });
      } catch (error) {
        logError("ADMIN_LOGIN_MISSING_CREDENTIALS_RATE_LIMIT_FAILED", {
          requestId: request.id,
          route: "/api/admin/auth/login",
          errorName: serializeError(error).name,
        });
      }

      await recordFailedLoginAttempt({
        username: null,
        reason: "missing_credentials",
      });
    };

    if (!username || !password) {
      await markMissingCredentials();

      return reply.code(400).send({
        success: false,
        error: "Usuario y contraseña requeridos",
      });
    }

    const device = await resolveAdminDevice({
      cookieHeader: request.headers.cookie,
      findAdmin: () => deps.getAdminUserByUsername(username),
      now: currentTime,
    });
    const rateLimitKey = buildLoginRateLimitKey({
      surface: "admin",
      identifier: username,
      ipAddress: request.ip || null,
    });
    let resetKeys = [
      rateLimitKey,
      buildLoginSourceKey({
        identifier: username,
        ipAddress: request.ip || null,
      }),
    ];

    let chargedEntry: RateLimitEntry;

    try {
      const trusted = device
        ? await chargeAdminDeviceAttempt(loginRateLimitStore, device, {
            windowMs: loginRateLimitWindowMs,
            now: currentTime,
            maxAttempts: loginRateLimitMaxAttempts,
          })
        : null;

      if (trusted) {
        chargedEntry = trusted.entry;
        resetKeys = [trusted.deviceKey];
      } else {
        chargedEntry = await consumeRateLimitAttempt(
          loginRateLimitStore,
          rateLimitKey,
          { windowMs: loginRateLimitWindowMs, now: currentTime },
        );
        chargedEntry = await applyLoginIdentifierCeiling(
          loginRateLimitStore,
          chargedEntry,
          {
            identifier: username,
            ipAddress: request.ip || null,
            windowMs: loginRateLimitWindowMs,
            now: currentTime,
            maxAttempts: loginRateLimitMaxAttempts,
          },
        );
      }
    } catch (error) {
      logError("ADMIN_LOGIN_RATE_LIMIT_GET_FAILED", {
        requestId: request.id,
        route: "/api/admin/auth/login",
        errorName: serializeError(error).name,
      });

      return sendLoginRateLimitUnavailable(reply);
    }

    if (chargedEntry.count > loginRateLimitMaxAttempts) {
      setLoginRateLimitHeaders(reply, {
        max: loginRateLimitMaxAttempts,
        windowMs: loginRateLimitWindowMs,
        failedCount: chargedEntry.count,
        resetAt: chargedEntry.resetAt,
        now: currentTime,
        includeRetryAfter: true,
      });

      await recordFailedLoginAttempt({
        username,
        reason: "rate_limited",
      });

      return reply.code(429).send(
        buildLoginRateLimitResponse({
          resetAt: chargedEntry.resetAt,
          now: currentTime,
        }),
      );
    }

    const markFailure = async (input: {
      username?: string | null;
      reason: LoginFailedAttemptReason;
    }) => {
      setLoginRateLimitHeaders(reply, {
        max: loginRateLimitMaxAttempts,
        windowMs: loginRateLimitWindowMs,
        failedCount: chargedEntry.count,
        resetAt: chargedEntry.resetAt,
        now: currentTime,
      });

      await recordFailedLoginAttempt(input);
    };

    const markSuccess = async () => {
      if (loginRateLimitStore.delete) {
        try {
          for (const key of resetKeys) {
            await loginRateLimitStore.delete(key);
          }
        } catch (error) {
          logWarn("ADMIN_LOGIN_RATE_LIMIT_RESET_FAILED", {
            requestId: request.id,
            route: "/api/admin/auth/login",
            errorName: serializeError(error).name,
          });
          setLoginRateLimitHeaders(reply, {
            max: loginRateLimitMaxAttempts,
            windowMs: loginRateLimitWindowMs,
            failedCount: chargedEntry.count,
            resetAt: chargedEntry.resetAt,
            now: currentTime,
          });

          return;
        }
      }

      setLoginRateLimitHeaders(reply, {
        max: loginRateLimitMaxAttempts,
        windowMs: loginRateLimitWindowMs,
        failedCount: 0,
        resetAt: currentTime + loginRateLimitWindowMs,
        now: currentTime,
      });
    };

    const admin = await deps.getAdminUserByUsername(username);

    if (!admin) {
      await markFailure({
        username,
        reason: "invalid_credentials",
      });

      return reply.code(401).send({
        success: false,
        error: "Credenciales inválidas",
      });
    }

    const valid = await deps.verifyPassword(password, admin.passwordHash);

    if (!valid.valid) {
      await markFailure({
        username,
        reason: "invalid_credentials",
      });

      return reply.code(401).send({
        success: false,
        error: "Credenciales inválidas",
      });
    }

    const mfa = await adminMfa?.startLogin(admin.id, currentTime);

    if (mfa?.status === "unavailable") {
      return reply.code(503).send({
        success: false,
        error: "Verificación no disponible",
      });
    }

    if (mfa?.status === "limited") {
      return reply.code(429).send({
        success: false,
        error: "Demasiados intentos de verificación",
      });
    }

    if (mfa?.status === "challenge") {
      reply.header("set-cookie", buildAdminMfaCookie(mfa.token));
      await markSuccess();

      return reply.code(200).send({ success: true, mfaRequired: true });
    }

    const token = deps.generateSessionToken();
    const tokenHash = deps.hashSessionToken(token);
    const expiresAt = new Date(
      currentTime + ENV.adminSessionTtlHours * 60 * 60 * 1000,
    );

    await deps.createAdminSession({
      adminUserId: admin.id,
      tokenHash,
      expiresAt,
    });

    await deps.writeAuditLog(createAuditRequestLike(request), {
      event: AUDIT_EVENTS.ADMIN_LOGIN_SUCCEEDED,
      targetAdminUserId: admin.id,
      metadata: {
        username: admin.username,
        sessionExpiresAt: expiresAt,
      },
      actor: {
        type: "admin_user",
        adminUserId: admin.id,
      },
    });

    reply.header("set-cookie", [
      buildAdminSessionCookie(token),
      buildAdminDeviceCookie(admin, currentTime, device?.nonce),
    ]);
    await markSuccess();

    return reply.code(200).send({
      success: true,
      admin: {
        id: admin.id,
        username: admin.username,
      },
    });
  });

  app.get("/me", async (request, reply) => {
    const admin = await authenticateAdminUser(request, reply, deps, now);

    if (!admin) {
      return reply;
    }

    return reply.code(200).send({
      success: true,
      admin: {
        id: admin.id,
        username: admin.username,
      },
    });
  });

  app.post<{
    Body: {
      currentPassword?: unknown;
      newPassword?: unknown;
    };
  }>("/change-password", async (request, reply) => {
    if (!enforceTrustedOrigin(request, reply, allowedOrigins)) {
      return reply;
    }

    const admin = await authenticateAdminUser(request, reply, deps, now);

    if (!admin) {
      return reply;
    }

    const currentTime = now();
    const rateLimitKey = buildLoginRateLimitKey({
      surface: "admin",
      identifier: `password-change:${admin.id}`,
      ipAddress: request.ip || null,
    });

    let chargedEntry: RateLimitEntry;

    try {
      chargedEntry = await consumeRateLimitAttempt(
        loginRateLimitStore,
        rateLimitKey,
        { windowMs: loginRateLimitWindowMs, now: currentTime },
      );
    } catch (error) {
      logError("ADMIN_PASSWORD_CHANGE_RATE_LIMIT_GET_FAILED", {
        requestId: request.id,
        route: "/api/admin/auth/change-password",
        errorName: serializeError(error).name,
      });

      return sendLoginRateLimitUnavailable(reply);
    }

    if (chargedEntry.count > loginRateLimitMaxAttempts) {
      setLoginRateLimitHeaders(reply, {
        max: loginRateLimitMaxAttempts,
        windowMs: loginRateLimitWindowMs,
        failedCount: chargedEntry.count,
        resetAt: chargedEntry.resetAt,
        now: currentTime,
        includeRetryAfter: true,
      });

      return reply.code(429).send(
        buildLoginRateLimitResponse({
          resetAt: chargedEntry.resetAt,
          now: currentTime,
        }),
      );
    }

    const markFailure = async () => {
      setLoginRateLimitHeaders(reply, {
        max: loginRateLimitMaxAttempts,
        windowMs: loginRateLimitWindowMs,
        failedCount: chargedEntry.count,
        resetAt: chargedEntry.resetAt,
        now: currentTime,
      });
    };

    const markSuccess = async () => {
      if (loginRateLimitStore.delete) {
        try {
          await loginRateLimitStore.delete(rateLimitKey);
        } catch (error) {
          logWarn("ADMIN_PASSWORD_CHANGE_RATE_LIMIT_RESET_FAILED", {
            requestId: request.id,
            route: "/api/admin/auth/change-password",
            errorName: serializeError(error).name,
          });
          setLoginRateLimitHeaders(reply, {
            max: loginRateLimitMaxAttempts,
            windowMs: loginRateLimitWindowMs,
            failedCount: chargedEntry.count,
            resetAt: chargedEntry.resetAt,
            now: currentTime,
          });

          return;
        }
      }

      setLoginRateLimitHeaders(reply, {
        max: loginRateLimitMaxAttempts,
        windowMs: loginRateLimitWindowMs,
        failedCount: 0,
        resetAt: currentTime + loginRateLimitWindowMs,
        now: currentTime,
      });
    };

    if (!isPasswordChangeBody(request.body)) {
      await markFailure();

      return sendPasswordChangeRejected(reply);
    }

    const adminUser = await deps.getAdminUserForPasswordChange(admin.id);

    if (!adminUser || adminUser.id !== admin.id || !adminUser.passwordHash) {
      await markFailure();

      return sendPasswordChangeRejected(reply);
    }

    const currentPasswordCheck = await deps.verifyPassword(
      request.body.currentPassword,
      adminUser.passwordHash,
    );

    if (!currentPasswordCheck.valid) {
      await markFailure();

      return sendPasswordChangeRejected(reply);
    }

    const newPasswordMatchesCurrent =
      request.body.newPassword === request.body.currentPassword ||
      (
        await deps.verifyPassword(request.body.newPassword, adminUser.passwordHash)
      ).valid;

    if (newPasswordMatchesCurrent) {
      await markFailure();

      return sendPasswordChangeRejected(reply);
    }

    // Se reconoce con la credencial vigente, antes de reemplazarla.
    const device = await resolveAdminDevice({
      cookieHeader: request.headers.cookie,
      findAdmin: async () => adminUser,
      now: currentTime,
    });
    const newPasswordHash = await deps.hashPassword(request.body.newPassword);

    let revocation: { revokedSessionCount: number } | null;

    try {
      revocation = await deps.changeAdminPasswordAndRevokeOtherSessions({
        adminUserId: admin.id,
        passwordHash: newPasswordHash,
        keepSessionTokenHash: deps.hashSessionToken(admin.sessionToken),
      });
    } catch (error) {
      logError("ADMIN_PASSWORD_CHANGE_COMMIT_FAILED", {
        requestId: request.id,
        route: "/api/admin/auth/change-password",
        errorName: serializeError(error).name,
      });
      revocation = null;
    }

    if (!revocation) {
      return reply.code(500).send({
        success: false,
        error: PASSWORD_CHANGE_ERROR_MESSAGE,
      });
    }

    await deps.writeAuditLog(createAuditRequestLike(request, admin), {
      event: ADMIN_PASSWORD_CHANGED_AUDIT_EVENT,
      targetAdminUserId: admin.id,
      metadata: {
        username: admin.username,
        selfService: true,
        sessionMaintained: true,
        otherSessionsRevoked: revocation.revokedSessionCount,
      },
      actor: {
        type: "admin_user",
        adminUserId: admin.id,
      },
    });

    // El cambio invalida las cookies previas: este dispositivo conserva la suya.
    if (device) {
      reply.header(
        "set-cookie",
        buildAdminDeviceCookie(
          { id: admin.id, passwordHash: newPasswordHash },
          currentTime,
          device.nonce,
        ),
      );
    }

    await markSuccess();

    return reply.code(200).send({
      success: true,
    });
  });

  app.post("/logout", async (request, reply) => {
    if (!enforceTrustedOrigin(request, reply, allowedOrigins)) {
      return reply;
    }

    const admin = await authenticateAdminUser(request, reply, deps, now);

    if (!admin) {
      return reply;
    }

    const tokenHash = deps.hashSessionToken(admin.sessionToken);
    await deps.deleteAdminSession(tokenHash);
    clearRequestAdminAuthContext(request);

    await deps.writeAuditLog(
      { ...createAuditRequestLike(request, admin), requestId: request.id },
      {
        event: AUDIT_EVENTS.ADMIN_LOGOUT,
        targetAdminUserId: admin.id,
        metadata: { username: admin.username },
        actor: { type: "admin_user", adminUserId: admin.id },
      },
    );

    reply.header("set-cookie", buildClearAdminSessionCookie());

    return reply.code(200).send({
      success: true,
      message: "Sesión admin cerrada correctamente",
    });
  });
};
