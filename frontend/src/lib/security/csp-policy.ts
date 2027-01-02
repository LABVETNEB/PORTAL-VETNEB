// frontend/src/lib/security/csp-policy.ts
// VETNEB #748 - CSP policy builder. Enforced since PR-SEC-15c.
// Pure function. No I/O, no runtime side-effects, no external dependencies.
//
// INVARIANTS (do not break without explicit PR):
// - Without options, returned policy MUST stay byte-equivalent (directive set
//   and order) to the baseline from PRs #746/#747, except `connect-src` and
//   `img-src`, which PR-SEC-15d and PR-SEC-15f narrowed to closed lists.
// - Adding only `reportUri` appends `report-uri <uri>` as the LAST directive,
//   preserving the rest of the order. If `reportTo` is present, it follows
//   `report-uri` and MUST match a Reporting-Endpoints header.
// - This module builds the value only; callers choose the header name.
// - This module MUST NOT emit `report-to` unless a caller provides a reporting
//   group after validating a confirmed absolute canonical origin.
// - `'unsafe-inline'` stays in `script-src` for documents that carry the static
//   policy without a nonce; browsers that honour a nonce ignore it.
// - `'unsafe-eval'` is emitted only when the caller asks (development tooling).

/** Signed report and clinic photo files. Only the backend knows the project host. */
const SUPABASE_FILES = "https://*.supabase.co";

/**
 * Every host the browser reads data from, besides this origin. A new one must be
 * added here or the browser blocks it.
 */
const CONNECT_SOURCES = [
  "'self'",
  SUPABASE_FILES,
  // Clinic location map: map data and address search.
  "https://tiles.openfreemap.org",
  "https://apis.datos.gob.ar",
] as const;

/** Every place the browser loads images from. Same rule as CONNECT_SOURCES. */
const IMAGE_SOURCES = [
  "'self'",
  "data:",
  "blob:",
  SUPABASE_FILES,
  // Clinic location map: fallback when the vector map cannot be drawn.
  "https://tile.openstreetmap.org",
] as const;

export type BuildCspOptions = {
  /**
   * If provided, `'nonce-<nonce>'` is appended to `script-src`. `style-src`
   * keeps `'unsafe-inline'`: a nonce there cannot cover style attributes.
   */
  nonce?: string;

  /** Adds `'unsafe-eval'` to `script-src`. Never in production. */
  allowEval?: boolean;

  /**
   * If provided, `report-uri <uri>` is appended as the last directive.
   * Must be a same-origin path or an absolute https URL. Caller is responsible
   * for validity; this helper does not validate URLs.
   */
  reportUri?: string;

  /**
   * If provided, `report-to <group>` is appended after `report-uri`.
   * Callers must only provide this after a canonical https reporting origin
   * has been validated and a matching Reporting-Endpoints header is emitted.
   */
  reportTo?: string;
};

function buildDirectives(options: BuildCspOptions): readonly string[] {
  const { nonce, allowEval, reportUri, reportTo } = options;

  const scriptSrc: string[] = ["'self'", "'unsafe-inline'"];
  const styleSrc: string[] = ["'self'", "'unsafe-inline'"];

  if (allowEval) {
    scriptSrc.push("'unsafe-eval'");
  }

  if (nonce) {
    scriptSrc.push(`'nonce-${nonce}'`);
  }

  const directives: string[] = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `img-src ${IMAGE_SOURCES.join(" ")}`,
    "font-src 'self' data:",
    `style-src ${styleSrc.join(" ")}`,
    `script-src ${scriptSrc.join(" ")}`,
    `connect-src ${CONNECT_SOURCES.join(" ")}`,
    "frame-src https://www.google.com https://maps.google.com",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
    "upgrade-insecure-requests",
  ];

  if (reportUri) {
    directives.push(`report-uri ${reportUri}`);
  }

  if (reportTo) {
    directives.push(`report-to ${reportTo}`);
  }

  return directives;
}

export function buildCsp(
  options: BuildCspOptions = {},
): string {
  return buildDirectives(options).join("; ");
}

export function buildCspDirectives(
  options: BuildCspOptions = {},
): readonly string[] {
  return buildDirectives(options);
}

/**
 * Canonical report-uri path for the same-origin CSP report sink.
 * Kept here so callers (next.config.ts, tests) share a single source of truth.
 */
export const CSP_REPORT_URI_PATH = "/api/security/csp-report";

export const CSP_REPORT_TO_GROUP = "csp-endpoint";

export type CspReportingEndpointConfig = {
  origin: string;
  endpointUrl: string;
  reportToGroup: typeof CSP_REPORT_TO_GROUP;
  reportingEndpointsHeaderValue: string;
};

const LOCAL_REPORTING_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "[::1]",
]);

export function resolveCanonicalReportingOrigin(
  rawOrigin: string | null | undefined,
): string | null {
  const value = rawOrigin?.trim();
  if (!value) return null;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }

  if (url.protocol !== "https:") return null;
  if (!url.hostname) return null;
  if (url.username || url.password) return null;
  if (url.pathname !== "/" && url.pathname !== "") return null;
  if (url.search || url.hash) return null;

  const hostname = url.hostname.toLowerCase();
  if (LOCAL_REPORTING_HOSTS.has(hostname)) return null;
  if (hostname.startsWith("127.")) return null;

  return url.origin;
}

export function buildCspReportingEndpointConfig(
  rawOrigin: string | null | undefined,
): CspReportingEndpointConfig | null {
  const origin = resolveCanonicalReportingOrigin(rawOrigin);
  if (!origin) return null;

  const endpointUrl = `${origin}${CSP_REPORT_URI_PATH}`;

  return {
    origin,
    endpointUrl,
    reportToGroup: CSP_REPORT_TO_GROUP,
    reportingEndpointsHeaderValue: `${CSP_REPORT_TO_GROUP}="${endpointUrl}"`,
  };
}
