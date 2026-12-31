import { createHash } from "node:crypto";

import {
  consumeRateLimitAttempt,
  type RateLimitEntry,
  type RateLimitStore,
} from "./rate-limit-store.ts";

export const LOGIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_RATE_LIMIT_MAX_ATTEMPTS = 10;
export const LOGIN_RATE_LIMIT_CODE = "LOGIN_RATE_LIMITED";
export const LOGIN_RATE_LIMIT_ERROR_MESSAGE =
  "Demasiados intentos de inicio de sesión. Intentá nuevamente más tarde.";
export const LOGIN_RATE_LIMIT_UNAVAILABLE_CODE = "LOGIN_RATE_LIMIT_UNAVAILABLE";
export const LOGIN_RATE_LIMIT_UNAVAILABLE_MESSAGE =
  "No pudimos procesar la solicitud en este momento. Intentá nuevamente en unos minutos.";
export const LOGIN_RATE_LIMIT_UNAVAILABLE_RETRY_SECONDS = 30;
export const LOGIN_RATE_LIMIT_EXPOSED_HEADERS =
  "RateLimit-Policy, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, Retry-After";

export const LOGIN_RATE_LIMIT_KEY_VERSION = "v2";

const LOGIN_RATE_LIMIT_IDENTIFIER_MAX_LENGTH = 256;
const LOGIN_RATE_LIMIT_HASH_PREFIX = "login-rate-limit";
const LOGIN_RATE_LIMIT_MISSING_IDENTIFIER = "missing";

export type LoginRateLimitSurface =
  | "admin"
  | "clinic"
  | "particular"
  | "unified";

export type LoginRateLimitKeyMetadata = {
  surface: LoginRateLimitSurface | "source";
  identifierHash: string;
  ipHash: string;
  keyVersion: typeof LOGIN_RATE_LIMIT_KEY_VERSION;
};

export function normalizeLoginRateLimitIdentifier(identifier: string): string {
  return (
    identifier
      .trim()
      .toLowerCase()
      .slice(0, LOGIN_RATE_LIMIT_IDENTIFIER_MAX_LENGTH) || "unknown"
  );
}

// Un token pegado como usuario, entero o cortado, no se registra: es una credencial.
const TOKEN_LIKE_IDENTIFIER_RE = /[0-9a-f]{32,}/i;

export function loginIdentifierForLog(
  identifier: string | null | undefined,
): string | null {
  const trimmed = identifier?.trim();

  return trimmed && !TOKEN_LIKE_IDENTIFIER_RE.test(trimmed) ? trimmed : null;
}

export function normalizeLoginRateLimitIpAddress(
  ipAddress?: string | null,
): string {
  return ipAddress?.trim() || "unknown";
}

export function hashLoginRateLimitIdentifier(identifier: string): string {
  return createHash("sha256")
    .update(
      [
        LOGIN_RATE_LIMIT_HASH_PREFIX,
        LOGIN_RATE_LIMIT_KEY_VERSION,
        "identifier",
        normalizeLoginRateLimitIdentifier(identifier),
      ].join(":"),
    )
    .digest("hex");
}

export function hashLoginRateLimitIpAddress(
  ipAddress?: string | null,
): string {
  return createHash("sha256")
    .update(
      [
        LOGIN_RATE_LIMIT_HASH_PREFIX,
        LOGIN_RATE_LIMIT_KEY_VERSION,
        "ip",
        normalizeLoginRateLimitIpAddress(ipAddress),
      ].join(":"),
    )
    .digest("hex");
}

export function buildLoginRateLimitKeyMetadata(input: {
  surface: LoginRateLimitSurface;
  identifier: string;
  ipAddress?: string | null;
}): LoginRateLimitKeyMetadata {
  return {
    surface: input.surface,
    identifierHash: hashLoginRateLimitIdentifier(input.identifier),
    ipHash: hashLoginRateLimitIpAddress(input.ipAddress),
    keyVersion: LOGIN_RATE_LIMIT_KEY_VERSION,
  };
}

export function buildLoginRateLimitKey(input: {
  surface: LoginRateLimitSurface;
  identifier: string;
  ipAddress?: string | null;
}): string {
  const normalizedIdentifier = normalizeLoginRateLimitIdentifier(
    input.identifier,
  );
  const normalizedIpAddress = normalizeLoginRateLimitIpAddress(input.ipAddress);

  return [
    "login",
    LOGIN_RATE_LIMIT_KEY_VERSION,
    input.surface,
    normalizedIdentifier,
    "ip",
    normalizedIpAddress,
  ].join(":");
}

// SEC-10: la IP no es una identidad autenticada (depende de la cadena de proxies
// de la plataforma). Este tope por identificador no depende de ella: rotar o
// falsificar la IP no evita que los intentos contra un mismo identificador se
// acumulen. Es independiente de la superficie para que repartir intentos entre
// superficies no multiplique el cupo. No se reinicia con un login exitoso.
export const LOGIN_IDENTIFIER_CEILING_MULTIPLIER = 5;

// El token particular es una credencial distinta de una cuenta: su cupo va en un
// espacio propio para que ese login no consuma el de un usuario o email.
export type LoginCeilingCredentialSpace = "account" | "particular_token";

export function buildLoginIdentifierCeilingKey(
  identifier: string,
  credentialSpace: LoginCeilingCredentialSpace = "account",
): string {
  return [
    credentialSpace === "account" ? "login-ceiling" : "login-ceiling-token",
    LOGIN_RATE_LIMIT_KEY_VERSION,
    normalizeLoginRateLimitIdentifier(identifier),
  ].join(":");
}

const LOGIN_SOURCE_KEY_PREFIX = `login-source:${LOGIN_RATE_LIMIT_KEY_VERSION}:`;

// Contador por cuenta e IP común a todas las superficies: es lo que acota cuánto
// del tope puede aportar un origen.
export function buildLoginSourceKey(input: {
  identifier: string;
  ipAddress?: string | null;
  credentialSpace?: LoginCeilingCredentialSpace;
}): string {
  return `${LOGIN_SOURCE_KEY_PREFIX}${input.credentialSpace ?? "account"}:${normalizeLoginRateLimitIdentifier(input.identifier)}:ip:${normalizeLoginRateLimitIpAddress(input.ipAddress)}`;
}

// Devuelve la entrada ya cobrada por IP, o una entrada excedida si el origen o
// el tope por identificador se superaron (el llamador reutiliza su rama 429).
// H-06: un intento rechazado por IP no evalúa la credencial y no se cobra al
// tope; un mismo origen aporta como máximo maxAttempts sumando las superficies.
export async function applyLoginIdentifierCeiling(
  store: RateLimitStore,
  chargedEntry: RateLimitEntry,
  input: {
    identifier: string;
    ipAddress: string | null;
    windowMs: number;
    now: number;
    maxAttempts: number;
    credentialSpace?: LoginCeilingCredentialSpace;
  },
): Promise<RateLimitEntry> {
  if (chargedEntry.count > input.maxAttempts) {
    return chargedEntry;
  }

  const sourceEntry = await consumeRateLimitAttempt(
    store,
    buildLoginSourceKey(input),
    { windowMs: input.windowMs, now: input.now },
  );

  if (sourceEntry.count > input.maxAttempts) {
    return {
      count: Math.max(chargedEntry.count, sourceEntry.count),
      resetAt: Math.max(chargedEntry.resetAt, sourceEntry.resetAt),
    };
  }

  const ceilingEntry = await consumeRateLimitAttempt(
    store,
    buildLoginIdentifierCeilingKey(input.identifier, input.credentialSpace),
    { windowMs: input.windowMs, now: input.now },
  );

  if (ceilingEntry.count <= input.maxAttempts * LOGIN_IDENTIFIER_CEILING_MULTIPLIER) {
    return chargedEntry;
  }

  return {
    count: Math.max(chargedEntry.count, input.maxAttempts + 1),
    resetAt: Math.max(chargedEntry.resetAt, ceilingEntry.resetAt),
  };
}

export function buildMissingCredentialsLoginRateLimitKey(input: {
  surface: LoginRateLimitSurface;
  ipAddress?: string | null;
}): string {
  return buildLoginRateLimitKey({
    surface: input.surface,
    identifier: LOGIN_RATE_LIMIT_MISSING_IDENTIFIER,
    ipAddress: input.ipAddress,
  });
}

export function getLoginRateLimitKeyMetadata(
  key: string,
): LoginRateLimitKeyMetadata | undefined {
  const ipSeparator = ":ip:";

  if (key.startsWith(LOGIN_SOURCE_KEY_PREFIX)) {
    const body = key.slice(LOGIN_SOURCE_KEY_PREFIX.length);
    const identifierStart = body.indexOf(":") + 1;
    const ipStart = body.lastIndexOf(ipSeparator);

    return {
      surface: "source",
      identifierHash: hashLoginRateLimitIdentifier(
        body.slice(identifierStart, ipStart),
      ),
      ipHash: hashLoginRateLimitIpAddress(
        body.slice(ipStart + ipSeparator.length),
      ),
      keyVersion: LOGIN_RATE_LIMIT_KEY_VERSION,
    };
  }

  const keyPrefix = `login:${LOGIN_RATE_LIMIT_KEY_VERSION}:`;
  const ipMarker = ":ip:";

  if (!key.startsWith(keyPrefix)) {
    return undefined;
  }

  const keyBody = key.slice(keyPrefix.length);
  const surfaceSeparatorIndex = keyBody.indexOf(":");
  const ipMarkerIndex = keyBody.lastIndexOf(ipMarker);

  if (surfaceSeparatorIndex <= 0 || ipMarkerIndex <= surfaceSeparatorIndex) {
    return undefined;
  }

  const surface = keyBody.slice(
    0,
    surfaceSeparatorIndex,
  ) as LoginRateLimitSurface;

  if (!["admin", "clinic", "particular", "unified"].includes(surface)) {
    return undefined;
  }

  return buildLoginRateLimitKeyMetadata({
    surface,
    identifier: keyBody.slice(surfaceSeparatorIndex + 1, ipMarkerIndex),
    ipAddress: keyBody.slice(ipMarkerIndex + ipMarker.length),
  });
}

export function getLoginRateLimitResetSeconds(input: {
  resetAt: number;
  now: number;
}) {
  return Math.max(Math.ceil((input.resetAt - input.now) / 1000), 0);
}

export type LoginRateLimitHeaderInput = {
  max: number;
  windowMs: number;
  failedCount: number;
  resetAt: number;
  now: number;
  includeRetryAfter?: boolean;
};

export function buildLoginRateLimitHeaders(input: LoginRateLimitHeaderInput) {
  const resetSeconds = getLoginRateLimitResetSeconds(input);
  const headers: Record<string, string> = {
    "RateLimit-Policy": `${input.max};w=${Math.ceil(input.windowMs / 1000)}`,
    "RateLimit-Limit": String(input.max),
    "RateLimit-Remaining": String(
      Math.max(input.max - input.failedCount, 0),
    ),
    "RateLimit-Reset": String(resetSeconds),
  };

  if (input.includeRetryAfter) {
    headers["Retry-After"] = String(resetSeconds);
  }

  return headers;
}

/** Store failure: the attempt could not be charged, so the credentials are never checked. */
export function buildLoginRateLimitUnavailableResponse() {
  return {
    success: false,
    error: LOGIN_RATE_LIMIT_UNAVAILABLE_MESSAGE,
    code: LOGIN_RATE_LIMIT_UNAVAILABLE_CODE,
    retryAfterSeconds: LOGIN_RATE_LIMIT_UNAVAILABLE_RETRY_SECONDS,
  };
}

export function buildLoginRateLimitResponse(input: {
  resetAt: number;
  now: number;
}) {
  return {
    success: false,
    error: LOGIN_RATE_LIMIT_ERROR_MESSAGE,
    code: LOGIN_RATE_LIMIT_CODE,
    retryAfterSeconds: getLoginRateLimitResetSeconds(input),
  };
}
