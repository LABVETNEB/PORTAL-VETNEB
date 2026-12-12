import type {
  FastifyPluginAsync,
  FastifyReply,
  FastifyRequest,
} from "fastify";
import type { ParticularToken, Report } from "../../drizzle/schema.ts";

import {
  enforceTrustedOrigin,
  getAllowedOriginForCors,
  getAllowedOrigins,
  getRequestOrigin,
} from "../lib/cors-headers.ts";
import { AUDIT_EVENTS, buildParticularTokenActor } from "../lib/audit.ts";
import type { AuditWriteInput } from "../lib/audit.ts";
import { ENV } from "../lib/env.ts";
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
  createMemoryRateLimitStore,
  createPersistentRateLimitStore,
  consumeRateLimitAttempt,
  type RateLimitEntry,
  type RateLimitStore,
} from "../lib/rate-limit-store.ts";
import { serializeParticularTokenDetail } from "../features/particular-access/index.ts";
import { logRequestCompletion } from "../middlewares/request-logger.ts";
import { logError, logWarn, serializeError } from "../lib/logger.ts";
import {
  createRuntimeTimer,
  type RuntimeTimer,
} from "../lib/runtime-timing.ts";
import { shouldRefreshSessionLastAccess } from "../lib/session-last-access.ts";
import {
  isParticularTokenExpired,
  isSessionExpired,
} from "../lib/session-expiry.ts";

type ParticularSessionRecord = {
  particularTokenId: number;
  expiresAt: Date | null;
  lastAccess?: Date | null;
};

type ParticularTokenAuthRecord = {
  id: number;
  clinicId: number;
  reportId: number | null;
  isActive: boolean;
  createdAt: Date;
  expiresAt?: Date | null;
  revokedAt?: Date | null;
};

type AuthenticatedParticularUser = {
  tokenId: number;
  clinicId: number;
  reportId: number | null;
  sessionToken: string;
};

type LoginFailedAttemptReason =
  | "missing_credentials"
  | "invalid_credentials"
  | "rate_limited";

type RecordLoginFailedAttemptInput = {
  surface: "particular";
  username?: string | null;
  reason: LoginFailedAttemptReason;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: Date;
};

export type ParticularAuthNativeRoutesOptions = {
  createParticularSession?: (input: {
    particularTokenId: number;
    tokenHash: string;
    lastAccess: Date;
    expiresAt: Date;
  }) => Promise<unknown>;
  deleteParticularSession?: (tokenHash: string) => Promise<void>;
  getParticularSessionByToken?: (
    tokenHash: string,
  ) => Promise<ParticularSessionRecord | null>;
  getParticularTokenById?: (
    id: number,
  ) => Promise<ParticularToken | ParticularTokenAuthRecord | null>;
  getParticularTokenByTokenHash?: (
    tokenHash: string,
  ) => Promise<(ParticularToken & { isActive: boolean }) | null>;
  updateParticularSessionLastAccess?: (tokenHash: string) => Promise<void>;
  updateParticularTokenLastLogin?: (tokenId: number) => Promise<void>;
  getReportById?: (reportId: number) => Promise<Report | null>;
  getClinicScopedReportById?: (
    reportId: number,
    clinicId: number,
  ) => Promise<Report | null | undefined>;
  createSignedReportUrl?: (storagePath: string) => Promise<string>;
  createSignedReportDownloadUrl?: (
    storagePath: string,
    fileName?: string,
  ) => Promise<string>;
  generateSessionToken?: () => string;
  hashSessionToken?: (token: string) => string;
  recordLoginFailedAttempt?: (
    input: RecordLoginFailedAttemptInput,
  ) => Promise<unknown>;
  writeAuditLog?: (req: unknown, input: AuditWriteInput) => Promise<void>;
  loginRateLimitWindowMs?: number;
  loginRateLimitMaxAttempts?: number;
  loginRateLimitStore?: RateLimitStore;
  now?: () => number;
};

const REQUEST_TIMER_KEY = "__particularAuthRequestTimer";

type ParticularAuthFastifyRequest = FastifyRequest & {
  [REQUEST_TIMER_KEY]?: RuntimeTimer;
};

type NativeParticularAuthDeps = Required<
  Pick<
    ParticularAuthNativeRoutesOptions,
    | "createParticularSession"
    | "deleteParticularSession"
    | "getParticularSessionByToken"
    | "getParticularTokenById"
    | "getParticularTokenByTokenHash"
    | "updateParticularSessionLastAccess"
    | "updateParticularTokenLastLogin"
    | "getClinicScopedReportById"
    | "createSignedReportUrl"
    | "createSignedReportDownloadUrl"
    | "generateSessionToken"
    | "hashSessionToken"
    | "recordLoginFailedAttempt"
    | "writeAuditLog"
  >
>;

type NativeParticularAuthDefaultDeps = NativeParticularAuthDeps & {
  loginRateLimitStore: RateLimitStore;
};

let defaultDepsPromise: Promise<NativeParticularAuthDefaultDeps> | undefined;

async function loadDefaultDeps(): Promise<NativeParticularAuthDefaultDeps> {
  if (!defaultDepsPromise) {
    defaultDepsPromise = (async () => {
      const db = await import("../db.ts");
      const dbParticular = await import("../features/particular-access/infrastructure/index.ts");
      const authSecurity = await import("../lib/auth-security.ts");
      const supabase = await import("../lib/supabase.ts");
      const audit = await import("../lib/audit.ts");
      const reportCommands = await import(
        "../features/reports/composition/index.ts"
      );

      return {
        createParticularSession: dbParticular.createParticularSession,
        deleteParticularSession: dbParticular.deleteParticularSession,
        getParticularSessionByToken: dbParticular.getParticularSessionByToken,
        getParticularTokenById: dbParticular.getParticularTokenById,
        getParticularTokenByTokenHash:
          dbParticular.getParticularTokenByTokenHash,
        updateParticularSessionLastAccess:
          dbParticular.updateParticularSessionLastAccess,
        updateParticularTokenLastLogin:
          dbParticular.updateParticularTokenLastLogin,
        getClinicScopedReportById:
          reportCommands.getClinicScopedReportById,
        createSignedReportUrl: supabase.createSignedReportUrl,
        createSignedReportDownloadUrl:
          supabase.createSignedReportDownloadUrl,
        generateSessionToken: authSecurity.generateSessionToken,
        hashSessionToken: authSecurity.hashSessionToken,
        recordLoginFailedAttempt: db.recordLoginFailedAttempt,
        writeAuditLog: audit.writeAuditLog as (
          req: unknown,
          input: AuditWriteInput,
        ) => Promise<void>,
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

function parseCookies(cookieHeader: string | undefined) {
  const result: Record<string, string> = {};

  if (!cookieHeader) {
    return result;
  }

  for (const part of cookieHeader.split(";")) {
    const [rawName, ...rawValueParts] = part.split("=");

    if (!rawName) {
      continue;
    }

    const name = rawName.trim();

    if (!name) {
      continue;
    }

    const rawValue = rawValueParts.join("=").trim();

    try {
      result[name] = decodeURIComponent(rawValue);
    } catch {
      result[name] = rawValue;
    }
  }

  return result;
}

function getParticularSessionToken(request: FastifyRequest) {
  const cookieHeader =
    typeof request.headers.cookie === "string"
      ? request.headers.cookie
      : undefined;

  const cookies = parseCookies(cookieHeader);
  const raw = cookies[ENV.particularCookieName];

  if (typeof raw !== "string") {
    return undefined;
  }

  const trimmed = raw.trim();
  return trimmed ? trimmed : undefined;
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

function buildParticularSessionCookie(token: string) {
  return serializeCookie({
    name: ENV.particularCookieName,
    value: token,
    maxAgeSeconds: ENV.sessionTtlHours * 60 * 60,
  });
}

function buildClearParticularSessionCookie() {
  return serializeCookie({
    name: ENV.particularCookieName,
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

function getUserAgent(request: FastifyRequest) {
  const value = request.headers["user-agent"];

  return typeof value === "string" && value.trim() ? value : null;
}

async function buildParticularResponse(
  deps: NativeParticularAuthDeps,
  tokenId: number,
) {
  const particularToken = await deps.getParticularTokenById(tokenId);

  if (!particularToken) {
    return null;
  }

  const report =
    typeof particularToken.reportId === "number"
      ? await deps.getClinicScopedReportById(
          particularToken.reportId,
          particularToken.clinicId,
        )
      : null;

  return serializeParticularTokenDetail(
    particularToken as ParticularToken,
    report,
  );
}

async function authenticateParticularUser(
  request: FastifyRequest,
  reply: FastifyReply,
  deps: NativeParticularAuthDeps,
  now: () => number,
): Promise<AuthenticatedParticularUser | null> {
  const token = getParticularSessionToken(request);

  if (!token) {
    reply.code(401).send({
      success: false,
      error: "Particular no autenticado",
    });
    return null;
  }

  const tokenHash = deps.hashSessionToken(token);
  const session = await deps.getParticularSessionByToken(tokenHash);

  if (!session) {
    reply.code(401).send({
      success: false,
      error: "Sesión particular inválida",
    });
    return null;
  }

  if (isSessionExpired(session.expiresAt, now())) {
    await deps.deleteParticularSession(tokenHash);

    reply.header("set-cookie", buildClearParticularSessionCookie());
    reply.code(401).send({
      success: false,
      error: "Sesión particular expirada",
    });
    return null;
  }

  const particularToken = await deps.getParticularTokenById(
    session.particularTokenId,
  );

  if (!particularToken || !particularToken.isActive) {
    await deps.deleteParticularSession(tokenHash);

    reply.header("set-cookie", buildClearParticularSessionCookie());
    reply.code(401).send({
      success: false,
      error: "Token particular inválido o inactivo",
    });
    return null;
  }

  if (
    isParticularTokenExpired(
      particularToken.createdAt,
      ENV.particularTokenTtlDays,
      now(),
    { expiresAt: particularToken.expiresAt, revokedAt: particularToken.revokedAt },
    )
  ) {
    await deps.deleteParticularSession(tokenHash);

    reply.header("set-cookie", buildClearParticularSessionCookie());
    reply.code(401).send({
      success: false,
      error: "Token particular inválido o inactivo",
    });
    return null;
  }

  if (shouldRefreshSessionLastAccess(session.lastAccess ?? null, now())) {
    await deps.updateParticularSessionLastAccess(tokenHash);
  }

  return {
    tokenId: particularToken.id,
    clinicId: particularToken.clinicId,
    reportId: particularToken.reportId ?? null,
    sessionToken: token,
  };
}

export const particularAuthNativeRoutes: FastifyPluginAsync<
  ParticularAuthNativeRoutesOptions
> = async (app, options) => {
  const hasAllInjectedDeps =
    !!options.createParticularSession &&
    !!options.deleteParticularSession &&
    !!options.getParticularSessionByToken &&
    !!options.getParticularTokenById &&
    !!options.getParticularTokenByTokenHash &&
    !!options.updateParticularSessionLastAccess &&
    !!options.updateParticularTokenLastLogin &&
    (!!options.getClinicScopedReportById || !!options.getReportById) &&
    !!options.createSignedReportUrl &&
    !!options.createSignedReportDownloadUrl &&
    !!options.generateSessionToken &&
    !!options.hashSessionToken;

  const defaultDeps = hasAllInjectedDeps ? undefined : await loadDefaultDeps();

  const deps: NativeParticularAuthDeps = {
    createParticularSession:
      options.createParticularSession ?? defaultDeps!.createParticularSession,
    deleteParticularSession:
      options.deleteParticularSession ?? defaultDeps!.deleteParticularSession,
    getParticularSessionByToken:
      options.getParticularSessionByToken ??
      defaultDeps!.getParticularSessionByToken,
    getParticularTokenById:
      options.getParticularTokenById ?? defaultDeps!.getParticularTokenById,
    getParticularTokenByTokenHash:
      options.getParticularTokenByTokenHash ??
      defaultDeps!.getParticularTokenByTokenHash,
    updateParticularSessionLastAccess:
      options.updateParticularSessionLastAccess ??
      defaultDeps!.updateParticularSessionLastAccess,
    updateParticularTokenLastLogin:
      options.updateParticularTokenLastLogin ??
      defaultDeps!.updateParticularTokenLastLogin,
    getClinicScopedReportById:
      options.getClinicScopedReportById ??
      (options.getReportById
        ? async (reportId: number, clinicId: number) => {
            const report = await options.getReportById!(reportId);
            return report?.clinicId === clinicId ? report : null;
          }
        : defaultDeps!.getClinicScopedReportById),
    createSignedReportUrl:
      options.createSignedReportUrl ?? defaultDeps!.createSignedReportUrl,
    createSignedReportDownloadUrl:
      options.createSignedReportDownloadUrl ??
      defaultDeps!.createSignedReportDownloadUrl,
    generateSessionToken:
      options.generateSessionToken ?? defaultDeps!.generateSessionToken,
    hashSessionToken:
      options.hashSessionToken ?? defaultDeps!.hashSessionToken,
    recordLoginFailedAttempt:
      options.recordLoginFailedAttempt ??
      defaultDeps?.recordLoginFailedAttempt ??
      (async () => undefined),
    writeAuditLog:
      options.writeAuditLog ??
      defaultDeps?.writeAuditLog ??
      (async () => undefined),
  };

  const auditParticular = (
    request: FastifyRequest,
    event: AuditWriteInput["event"],
    subject: { tokenId: number; clinicId: number; reportId: number | null },
    metadata?: Record<string, unknown>,
  ) =>
    deps.writeAuditLog(
      {
        method: request.method,
        originalUrl: request.url,
        ip: request.ip,
        headers: { "user-agent": getUserAgent(request) ?? undefined },
        requestId: request.id,
      },
      {
        event,
        clinicId: subject.clinicId,
        reportId: subject.reportId,
        actor: buildParticularTokenActor(),
        metadata: { particularTokenId: subject.tokenId, ...metadata },
      },
    );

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
    (request as ParticularAuthFastifyRequest)[REQUEST_TIMER_KEY] =
      createRuntimeTimer();

    applyCorsHeaders(request, reply, allowedOrigins);

    return undefined;
  });

  app.addHook("onResponse", async (request, reply) => {
    const timer =
      (request as ParticularAuthFastifyRequest)[REQUEST_TIMER_KEY] ??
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
  app.options("/report/preview-url", optionsHandler);
  app.options("/report/download-url", optionsHandler);

  app.post<{
    Body: {
      token?: unknown;
    };
  }>("/login", async (request, reply) => {
    if (!enforceTrustedOrigin(request, reply, allowedOrigins)) {
      return reply;
    }

    const currentTime = now();

    // Leer token antes de la clave para poder aislar por identifier
    const providedToken =
      typeof request.body?.token === "string" ? request.body.token.trim() : "";

    const recordFailedLoginAttempt = async (input: {
      reason: LoginFailedAttemptReason;
    }) => {
      try {
        await deps.recordLoginFailedAttempt({
          surface: "particular",
          username: null,
          reason: input.reason,
          ipAddress: request.ip || null,
          userAgent: getUserAgent(request),
          createdAt: new Date(currentTime),
        });
      } catch (error) {
        logWarn("PARTICULAR_LOGIN_FAILED_ATTEMPT_RECORD_FAILED", {
          requestId: request.id,
          surface: "particular",
          reason: input.reason,
          errorName: serializeError(error).name,
        });
      }
    };

    const markMissingCredentials = async () => {
      const missingRateLimitKey = buildMissingCredentialsLoginRateLimitKey({
        surface: "particular",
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
        logError("PARTICULAR_LOGIN_MISSING_CREDENTIALS_RATE_LIMIT_FAILED", {
          requestId: request.id,
          route: "/api/particular/auth/login",
          errorName: serializeError(error).name,
        });
      }

      await recordFailedLoginAttempt({
        reason: "missing_credentials",
      });
    };

    if (!providedToken) {
      await markMissingCredentials();

      return reply.code(400).send({
        success: false,
        error: "Token obligatorio",
      });
    }

    const rateLimitKey = buildLoginRateLimitKey({
      surface: "particular",
      identifier: providedToken,
      ipAddress: request.ip || null,
    });

    let chargedEntry: RateLimitEntry;

    try {
      chargedEntry = await consumeRateLimitAttempt(
        loginRateLimitStore,
        rateLimitKey,
        { windowMs: loginRateLimitWindowMs, now: currentTime },
      );
      chargedEntry = await applyLoginIdentifierCeiling(
        loginRateLimitStore,
        chargedEntry,
        {
          identifier: providedToken,
          ipAddress: request.ip || null,
          credentialSpace: "particular_token",
          windowMs: loginRateLimitWindowMs,
          now: currentTime,
          maxAttempts: loginRateLimitMaxAttempts,
        },
      );
    } catch (error) {
      logError("PARTICULAR_LOGIN_RATE_LIMIT_GET_FAILED", {
        requestId: request.id,
        route: "/api/particular/auth/login",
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
          await loginRateLimitStore.delete(rateLimitKey);
          await loginRateLimitStore.delete(
            buildLoginSourceKey({
              identifier: providedToken,
              ipAddress: request.ip || null,
              credentialSpace: "particular_token",
            }),
          );
        } catch (error) {
          logWarn("PARTICULAR_LOGIN_RATE_LIMIT_RESET_FAILED", {
            requestId: request.id,
            route: "/api/particular/auth/login",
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

    const tokenHash = deps.hashSessionToken(providedToken);
    const particularToken = await deps.getParticularTokenByTokenHash(tokenHash);

    if (!particularToken || !particularToken.isActive) {
      await markFailure({
        reason: "invalid_credentials",
      });

      return reply.code(401).send({
        success: false,
        error: "Token inválido",
      });
    }

    if (
      isParticularTokenExpired(
        particularToken.createdAt,
        ENV.particularTokenTtlDays,
        currentTime,
      { expiresAt: particularToken.expiresAt, revokedAt: particularToken.revokedAt },
      )
    ) {
      await markFailure({
        reason: "invalid_credentials",
      });

      return reply.code(401).send({
        success: false,
        error: "Token inválido",
      });
    }

    const sessionToken = deps.generateSessionToken();
    const sessionTokenHash = deps.hashSessionToken(sessionToken);
    const expiresAt = new Date(
      currentTime + ENV.sessionTtlHours * 60 * 60 * 1000,
    );

    await deps.createParticularSession({
      particularTokenId: particularToken.id,
      tokenHash: sessionTokenHash,
      lastAccess: new Date(currentTime),
      expiresAt,
    });

    await deps.updateParticularTokenLastLogin(particularToken.id);

    reply.header("set-cookie", buildParticularSessionCookie(sessionToken));
    await markSuccess();

    await auditParticular(
      request,
      AUDIT_EVENTS.PARTICULAR_LOGIN_SUCCEEDED,
      {
        tokenId: particularToken.id,
        clinicId: particularToken.clinicId,
        reportId: particularToken.reportId ?? null,
      },
      { sessionExpiresAt: expiresAt },
    );

    return reply.code(200).send({
      success: true,
      particular: await buildParticularResponse(deps, particularToken.id),
    });
  });

  app.get("/me", async (request, reply) => {
    const particular = await authenticateParticularUser(request, reply, deps, now);

    if (!particular) {
      return reply;
    }

    const response = await buildParticularResponse(deps, particular.tokenId);

    if (!response) {
      return reply.code(404).send({
        success: false,
        error: "Token particular no encontrado",
      });
    }

    return reply.code(200).send({
      success: true,
      particular: response,
    });
  });

  app.post("/logout", async (request, reply) => {
    if (!enforceTrustedOrigin(request, reply, allowedOrigins)) {
      return reply;
    }

    const particular = await authenticateParticularUser(
      request,
      reply,
      deps,
      now,
    );

    if (!particular) {
      return reply;
    }

    const tokenHash = deps.hashSessionToken(particular.sessionToken);
    await deps.deleteParticularSession(tokenHash);

    await auditParticular(request, AUDIT_EVENTS.PARTICULAR_LOGOUT, {
      tokenId: particular.tokenId,
      clinicId: particular.clinicId,
      reportId: particular.reportId,
    });

    reply.header("set-cookie", buildClearParticularSessionCookie());

    return reply.code(200).send({
      success: true,
      message: "Sesión particular cerrada correctamente",
    });
  });

  app.get("/report/preview-url", async (request, reply) => {
    const particular = await authenticateParticularUser(
      request,
      reply,
      deps,
      now,
    );

    if (!particular) {
      return reply;
    }

    const reportId = particular.reportId;

    if (typeof reportId !== "number") {
      return reply.code(409).send({
        success: false,
        error: "El token particular no tiene un informe vinculado",
      });
    }

    const report = await deps.getClinicScopedReportById(
      reportId,
      particular.clinicId,
    );

    if (!report) {
      return reply.code(404).send({
        success: false,
        error: "Informe no encontrado",
      });
    }

    const previewUrl = await deps.createSignedReportUrl(report.storagePath);

    await auditParticular(
      request,
      AUDIT_EVENTS.REPORT_PARTICULAR_URL_ISSUED,
      {
        tokenId: particular.tokenId,
        clinicId: particular.clinicId,
        reportId,
      },
      { disposition: "preview" },
    );

    return reply.code(200).send({
      success: true,
      previewUrl,
    });
  });

  app.get("/report/download-url", async (request, reply) => {
    const particular = await authenticateParticularUser(
      request,
      reply,
      deps,
      now,
    );

    if (!particular) {
      return reply;
    }

    const reportId = particular.reportId;

    if (typeof reportId !== "number") {
      return reply.code(409).send({
        success: false,
        error: "El token particular no tiene un informe vinculado",
      });
    }

    const report = await deps.getClinicScopedReportById(
      reportId,
      particular.clinicId,
    );

    if (!report) {
      return reply.code(404).send({
        success: false,
        error: "Informe no encontrado",
      });
    }

    const downloadUrl = await deps.createSignedReportDownloadUrl(
      report.storagePath,
      report.fileName ?? undefined,
    );

    await auditParticular(
      request,
      AUDIT_EVENTS.REPORT_PARTICULAR_URL_ISSUED,
      {
        tokenId: particular.tokenId,
        clinicId: particular.clinicId,
        reportId,
      },
      { disposition: "download" },
    );

    return reply.code(200).send({
      success: true,
      downloadUrl,
    });
  });
};
