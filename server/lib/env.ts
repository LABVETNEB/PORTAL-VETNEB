import "dotenv/config";
import { isIP } from "node:net";
import { z } from "zod";

import {
  ADMIN_SESSION_COOKIE_NAME,
  CLINIC_SESSION_COOKIE_NAME,
} from "../../shared/session-cookie-names.ts";
import { SIGNED_CLIENT_IP_MIN_SECRET_LENGTH } from "./signed-client-ip.ts";
import { resolveParticularSessionCookieName } from "./session-cookie-names.ts";
import {
  isValidEdgeCidrList,
  parseTrustedHopChain,
  resolveTrustProxy,
} from "./trusted-proxy.ts";
import {
  ADMIN_SESSION_IDLE_TIMEOUT_DEFAULT_MINUTES,
  ADMIN_SESSION_MAX_TTL_HOURS,
  ADMIN_SESSION_IDLE_TIMEOUT_MAX_MINUTES,
  ADMIN_SESSION_IDLE_TIMEOUT_MIN_MINUTES,
  SESSION_MAX_TTL_HOURS,
} from "./session-expiry.ts";

export const SIGNED_URL_MAX_EXPIRES_IN_SECONDS = 900;

const emptyToUndefined = (value: unknown) => {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
};

const parseBooleanishEnv = (value: unknown) => {
  if (typeof value !== "string") return value;
  const normalized = value.trim().toLowerCase();

  if (normalized.length === 0) return undefined;
  if (["true", "1", "yes", "si", "sí"].includes(normalized)) return true;
  if (["false", "0", "no"].includes(normalized)) return false;

  return value;
};

function parseDelimitedList(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(/[;,]/g)
    .map((item) => item.trim())
    .filter(Boolean);
}

// TRUST_PROXY: Fastify 5.12.1 deshabilitó el modelo hop-count numérico por
// seguridad (no puede validar el peer inmediato, permite que un cliente
// directo falsifique X-Forwarded-* agregando hops). El contrato acepta sólo
// IP/CIDR explícitos separados por coma; valores legacy numéricos o
// booleanos se rechazan en el schema, nunca se reinterpretan en silencio.
function isValidTrustProxyEntry(entry: string): boolean {
  const cidrMatch = entry.match(/^(.+)\/(\d{1,3})$/);
  if (cidrMatch) {
    const [, address, prefixRaw] = cidrMatch;
    const prefix = Number(prefixRaw);
    const family = isIP(address);
    if (family === 4) return prefix >= 0 && prefix <= 32;
    if (family === 6) return prefix >= 0 && prefix <= 128;
    return false;
  }
  return isIP(entry) !== 0;
}

export function isValidTrustProxyConfig(value: string): boolean {
  const entries = value.split(",").map((entry) => entry.trim());
  return entries.every((entry) => entry.length > 0 && isValidTrustProxyEntry(entry));
}


function parseDatabaseMaxConnections(value: string | undefined): number {
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    return DB_MAX_CONNECTIONS_DEFAULT;
  }

  return Math.min(
    Math.max(Math.trunc(parsed), DB_MAX_CONNECTIONS_FLOOR),
    DB_MAX_CONNECTIONS_CEILING,
  );
}

// URL pública canónica del portal para los links de email (token particular).
// Concepto distinto de CORS_ORIGIN (allowlist de seguridad). Normaliza al origen
// (sin trailing slash, sin path) y valida el esquema: https en producción;
// http://localhost o http://127.0.0.1 solo se admite en development/test.
// Devuelve undefined si no está configurada (el consumidor cae al fallback CORS).
export function resolvePublicSiteUrl(
  rawValue: string | undefined,
  env: "development" | "test" | "production",
): string | undefined {
  if (!rawValue) {
    return undefined;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawValue);
  } catch {
    throw new Error(
      "PUBLIC_SITE_URL debe ser una URL absoluta válida (ej: https://vetneb.com.ar)",
    );
  }

  const isHttps = parsed.protocol === "https:";
  const isLocalHttp =
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");

  const allowed = env === "production" ? isHttps : isHttps || isLocalHttp;

  if (!allowed) {
    throw new Error(
      "PUBLIC_SITE_URL debe usar https (http://localhost solo se admite en development/test)",
    );
  }

  return parsed.origin;
}
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).optional(),
  PORT: z.coerce.number().int().positive().optional(),
  DATABASE_URL: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SUPABASE_DB_URL: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  DATABASE_MAX_CONNECTIONS: z.preprocess(emptyToUndefined, z.string().optional()),
  SUPABASE_URL: z.preprocess(emptyToUndefined, z.string().url()),
  SUPABASE_ANON_KEY: z.preprocess(emptyToUndefined, z.string().min(1)),
  SUPABASE_SERVICE_ROLE_KEY: z.preprocess(emptyToUndefined, z.string().min(1)),
  SUPABASE_STORAGE_BUCKET: z.preprocess(
    emptyToUndefined,
    z.string().min(1).optional(),
  ),
  PARTICULAR_COOKIE_NAME: z.preprocess(
    emptyToUndefined,
    z.string().min(1).optional(),
  ),
  CORS_ORIGIN: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  PUBLIC_SITE_URL: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  // Opcionales: sin clave no hay avisos en la app instalada; sin destinatario, los
  // avisos de errores van a CONTACT_TO.
  WEB_PUSH_PRIVATE_KEY: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .refine((value) => Buffer.from(value, "base64url").length === 32, {
        message: "WEB_PUSH_PRIVATE_KEY debe ser una clave P-256 de 32 bytes en base64url",
      })
      .optional(),
  ),
  ALERT_EMAIL_TO: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  TRUST_PROXY: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .min(1)
      .refine(isValidTrustProxyConfig, {
        message:
          "TRUST_PROXY debe ser una lista de IP/CIDR separada por coma (ej. '203.0.113.10' o '203.0.113.0/24'); valores hop-count numéricos y booleanos ya no son válidos (Fastify 5.12.1 deshabilitó trust proxy numérico por seguridad)",
      })
      .optional(),
  ),
  TRUST_PROXY_CHAIN: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .refine((value) => parseTrustedHopChain(value) !== null, {
        message:
          "TRUST_PROXY_CHAIN debe ser una lista ordenada (peer primero, máximo 4) de loopback, private o edge",
      })
      .optional(),
  ),
  TRUST_PROXY_EDGE_CIDRS: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .refine(isValidEdgeCidrList, {
        message:
          "TRUST_PROXY_EDGE_CIDRS debe ser una lista de IP/CIDR acotados (IPv4 >= /8, IPv6 >= /16)",
      })
      .optional(),
  ),
  CLIENT_IP_SIGNING_SECRET: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .min(SIGNED_CLIENT_IP_MIN_SECRET_LENGTH, {
        message: `CLIENT_IP_SIGNING_SECRET debe tener al menos ${SIGNED_CLIENT_IP_MIN_SECRET_LENGTH} caracteres`,
      })
      .optional(),
  ),
  OWNER_OPEN_ID: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  LAB_UPLOAD_USERNAMES: z.preprocess(
    emptyToUndefined,
    z.string().min(1).optional(),
  ),
  MAX_UPLOAD_FILE_SIZE_MB: z.coerce.number().positive().optional(),
  SUPABASE_SIGNED_URL_EXPIRES_IN_SECONDS: z.preprocess(
    emptyToUndefined,
    z.coerce
      .number()
      .int({
        message:
          "SUPABASE_SIGNED_URL_EXPIRES_IN_SECONDS debe ser un entero de segundos",
      })
      .positive({
        message: "SUPABASE_SIGNED_URL_EXPIRES_IN_SECONDS debe ser mayor que 0",
      })
      .max(SIGNED_URL_MAX_EXPIRES_IN_SECONDS, {
        message: `SUPABASE_SIGNED_URL_EXPIRES_IN_SECONDS no puede superar ${SIGNED_URL_MAX_EXPIRES_IN_SECONDS} segundos`,
      })
      .optional(),
  ),
  PARTICULAR_TOKEN_TTL_DAYS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(365),
  ),
  SESSION_TTL_HOURS: z.coerce
    .number()
    .positive()
    .max(SESSION_MAX_TTL_HOURS, {
      message: `SESSION_TTL_HOURS no puede superar ${SESSION_MAX_TTL_HOURS} horas`,
    })
    .refine((hours) => Number.isInteger(hours * 3600), {
      message:
        "SESSION_TTL_HOURS debe equivaler a una cantidad entera de segundos (p. ej. 24, 8, 1.5)",
    })
    .optional(),
  ADMIN_SESSION_IDLE_TIMEOUT_MINUTES: z.preprocess(
    emptyToUndefined,
    z.coerce
      .number()
      .int()
      .min(ADMIN_SESSION_IDLE_TIMEOUT_MIN_MINUTES)
      .max(ADMIN_SESSION_IDLE_TIMEOUT_MAX_MINUTES)
      .optional(),
  ),
  WEBAUTHN_RP_ID: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  WEBAUTHN_ORIGINS: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  ADMIN_MFA_REQUIRED: z.preprocess(parseBooleanishEnv, z.boolean().optional()),
  SMTP_HOST: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SMTP_PORT: z.coerce.number().int().positive().optional(),
  SMTP_SECURE: z.preprocess(parseBooleanishEnv, z.boolean().optional()),
  SMTP_USER: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SMTP_PASS: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SMTP_FROM: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  GMAIL_API_CLIENT_ID: z.preprocess(
    emptyToUndefined,
    z.string().min(1).optional(),
  ),
  GMAIL_API_CLIENT_SECRET: z.preprocess(
    emptyToUndefined,
    z.string().min(1).optional(),
  ),
  GMAIL_API_REFRESH_TOKEN: z.preprocess(
    emptyToUndefined,
    z.string().min(1).optional(),
  ),
  GMAIL_API_FROM: z.preprocess(
    emptyToUndefined,
    z.string().min(1).optional(),
  ),
  CONTACT_TO: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  APP_VERSION: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  RENDER_GIT_COMMIT: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  CLIENT_MIN_VERSION: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
});

const rawEnv = envSchema.parse(process.env);

const resolvedTrustProxy = resolveTrustProxy({
  trustProxy: rawEnv.TRUST_PROXY,
  chain: rawEnv.TRUST_PROXY_CHAIN,
  edgeCidrs: rawEnv.TRUST_PROXY_EDGE_CIDRS,
});

const nodeEnv = rawEnv.NODE_ENV ?? "development";
const port = rawEnv.PORT ?? 3000;

const databaseUrl = rawEnv.SUPABASE_DB_URL ?? rawEnv.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL o SUPABASE_DB_URL es obligatorio");
}

const DB_MAX_CONNECTIONS_DEFAULT = 3;
const DB_MAX_CONNECTIONS_FLOOR = 1;
const DB_MAX_CONNECTIONS_CEILING = 10;
const databaseMaxConnections = parseDatabaseMaxConnections(rawEnv.DATABASE_MAX_CONNECTIONS);

const LOCAL_CORS_ORIGINS = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:3001",
  "http://127.0.0.1:3001",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
];

const configuredCorsOrigins = parseDelimitedList(rawEnv.CORS_ORIGIN);

if (nodeEnv === "production" && configuredCorsOrigins.length === 0) {
  throw new Error("CORS_ORIGIN es obligatorio cuando NODE_ENV=production");
}

const corsOrigins =
  nodeEnv === "production"
    ? configuredCorsOrigins
    : Array.from(new Set([...configuredCorsOrigins, ...LOCAL_CORS_ORIGINS]));

const publicSiteUrl = resolvePublicSiteUrl(rawEnv.PUBLIC_SITE_URL, nodeEnv);
// Contacto que exigen los servicios de avisos: la dirección explícita o el primer origen https.
const publicOrigin =
  publicSiteUrl ?? corsOrigins.find((origin) => origin.startsWith("https://"));

const smtpEnabled = Boolean(
  rawEnv.SMTP_HOST &&
    rawEnv.SMTP_PORT &&
    rawEnv.SMTP_USER &&
    rawEnv.SMTP_PASS &&
    rawEnv.SMTP_FROM,
);

const gmailApiEnabled = Boolean(
  rawEnv.GMAIL_API_CLIENT_ID &&
    rawEnv.GMAIL_API_CLIENT_SECRET &&
    rawEnv.GMAIL_API_REFRESH_TOKEN &&
    rawEnv.GMAIL_API_FROM,
);

const appVersion =
  rawEnv.APP_VERSION ?? rawEnv.RENDER_GIT_COMMIT ?? "development";

// Opcionales a propósito: el servicio arranca sin ellas y sólo las exige MFA.
const webauthnOrigins = parseDelimitedList(rawEnv.WEBAUTHN_ORIGINS);
const webauthn =
  rawEnv.WEBAUTHN_RP_ID && webauthnOrigins.length > 0
    ? { rpId: rawEnv.WEBAUTHN_RP_ID, origins: webauthnOrigins }
    : null;

// Exigir MFA sin poder verificarlo dejaría fuera a todos los administradores.
const adminMfaRequired = rawEnv.ADMIN_MFA_REQUIRED === true;

if (adminMfaRequired && !webauthn) {
  throw new Error(
    "ADMIN_MFA_REQUIRED exige configurar WEBAUTHN_RP_ID y WEBAUTHN_ORIGINS.",
  );
}

export const ENV = {
  nodeEnv,
  isDevelopment: nodeEnv === "development",
  isTest: nodeEnv === "test",
  isProduction: nodeEnv === "production",
  port,
  databaseUrl,
  databaseMaxConnections,
  appVersion,
  clientMinVersion: rawEnv.CLIENT_MIN_VERSION ?? appVersion,
  clientVersionGateEnforced: Boolean(rawEnv.CLIENT_MIN_VERSION),
  supabaseUrl: rawEnv.SUPABASE_URL,
  supabaseAnonKey: rawEnv.SUPABASE_ANON_KEY,
  supabaseServiceRoleKey: rawEnv.SUPABASE_SERVICE_ROLE_KEY,
  supabaseStorageBucket: rawEnv.SUPABASE_STORAGE_BUCKET ?? "reports",
  cookieName: CLINIC_SESSION_COOKIE_NAME,
  adminCookieName: ADMIN_SESSION_COOKIE_NAME,
  particularCookieName: resolveParticularSessionCookieName(
    rawEnv.PARTICULAR_COOKIE_NAME,
  ),
  corsOrigins,
  publicSiteUrl,
  webauthn,
  adminMfaRequired,
  trustProxy: resolvedTrustProxy,
  clientIpSigningSecret: rawEnv.CLIENT_IP_SIGNING_SECRET,
  cookieSecure: nodeEnv === "production",
  cookieSameSite: "lax",
  ownerOpenId: rawEnv.OWNER_OPEN_ID ?? "",
  labUploadUsernames: parseDelimitedList(rawEnv.LAB_UPLOAD_USERNAMES),
  contactTo: parseDelimitedList(rawEnv.CONTACT_TO),
  alertTo: parseDelimitedList(rawEnv.ALERT_EMAIL_TO ?? rawEnv.CONTACT_TO),
  webPush:
    rawEnv.WEB_PUSH_PRIVATE_KEY && publicOrigin
      ? { privateKey: rawEnv.WEB_PUSH_PRIVATE_KEY, subject: publicOrigin }
      : null,
  maxUploadFileSizeMb: rawEnv.MAX_UPLOAD_FILE_SIZE_MB ?? 20,
  signedUrlExpiresInSeconds:
    rawEnv.SUPABASE_SIGNED_URL_EXPIRES_IN_SECONDS ?? 60 * 15,
  sessionTtlHours: rawEnv.SESSION_TTL_HOURS ?? 24,
  adminSessionTtlHours: Math.min(
    rawEnv.SESSION_TTL_HOURS ?? 24,
    ADMIN_SESSION_MAX_TTL_HOURS,
  ),
  particularTokenTtlDays: rawEnv.PARTICULAR_TOKEN_TTL_DAYS,
  adminSessionIdleTimeoutMs:
    (rawEnv.ADMIN_SESSION_IDLE_TIMEOUT_MINUTES ??
      ADMIN_SESSION_IDLE_TIMEOUT_DEFAULT_MINUTES) *
    60 *
    1000,
  smtp: {
    enabled: smtpEnabled,
    host: rawEnv.SMTP_HOST ?? "",
    port: rawEnv.SMTP_PORT ?? 587,
    secure: rawEnv.SMTP_SECURE ?? false,
    user: rawEnv.SMTP_USER ?? "",
    pass: rawEnv.SMTP_PASS ?? "",
    from: rawEnv.SMTP_FROM ?? "",
  },
  gmailApi: {
    enabled: gmailApiEnabled,
    clientId: rawEnv.GMAIL_API_CLIENT_ID ?? "",
    clientSecret: rawEnv.GMAIL_API_CLIENT_SECRET ?? "",
    refreshToken: rawEnv.GMAIL_API_REFRESH_TOKEN ?? "",
    from: rawEnv.GMAIL_API_FROM ?? "",
  },
} as const;
