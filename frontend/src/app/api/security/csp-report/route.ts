// frontend/src/app/api/security/csp-report/route.ts
// VETNEB #748 - CSP violation report sink.
// Same-origin endpoint for browser CSP reports under Report-Only mode.
//
// Hard contract:
//   - POST accepts reports; GET/HEAD expose a minimal liveness probe.
//   - OPTIONS returns 204 for same-origin/platform probes, without CORS grants.
//   - Other methods -> 405.
//   - Accepted Content-Types: application/csp-report, application/reports+json,
//     application/json (fallback for tests / manual curl).
//   - Body size limit: 16 KB. Excess -> 413.
//   - Response on accepted body: 204 No Content (always silent in production).
//   - Never echo, log, or persist the raw payload.
//   - Sanitization keeps a whitelist of fields, strips query/hash from URLs,
//     truncates long strings, and replaces script-sample with "[redacted]".
//   - Development: the sanitized report may be emitted via console.warn.
//   - Production: only aggregate single-line JSON events are emitted via
//     console.warn (directive, disposition, blocked origin). No document URL,
//     path, query, fragment, source file, sample or raw body.
//   - Production: each distinct event is logged once per time window, up to a
//     fixed number of lines. What was left out is reported as counts only.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 16 * 1024;
const LOG_WINDOW_MS = 10 * 60 * 1000;
const MAX_EVENTS_PER_WINDOW = 32;
const MAX_STRING_LEN = 1024;
const MAX_DIRECTIVE_LEN = 128;
const MAX_DISPOSITION_LEN = 32;

const ACCEPTED_CONTENT_TYPES: ReadonlySet<string> = new Set([
  "application/csp-report",
  "application/reports+json",
  "application/json",
]);

type UnknownRecord = Record<string, unknown>;

type SanitizedReport = {
  documentUri: string | null;
  blockedUri: string | null;
  violatedDirective: string | null;
  disposition: string | null;
  sourceFile: string | null;
  lineNumber: number | null;
  columnNumber: number | null;
  statusCode: number | null;
  scriptSample: "[redacted]" | null;
};

function extractBaseContentType(value: string | null): string {
  if (!value) return "";
  return value.split(";")[0].trim().toLowerCase();
}

function truncateString(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  if (value.length === 0) return null;
  return value.length > max ? value.slice(0, max) : value;
}

function stripUrlSensitiveParts(value: unknown, max: number): string | null {
  const s = truncateString(value, max);
  if (!s) return null;
  // Remove query and fragment to avoid storing tokens/PII present in URLs.
  const cleaned = s.split("?")[0].split("#")[0];
  return cleaned.length > max ? cleaned.slice(0, max) : cleaned;
}

const DIRECTIVE_PATTERN = /^[a-z][a-z-]{0,63}$/;
const DISPOSITION_PATTERN = /^(enforce|report)$/;
const KEYWORD_PATTERN = /^[a-z]{1,16}$/;

type AggregateEvent = {
  directive: string;
  disposition: string;
  blockedOrigin: string;
};

function aggregateDirective(value: string | null): string {
  const first = value?.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  return DIRECTIVE_PATTERN.test(first) ? first : "other";
}

function aggregateBlockedOrigin(value: string | null): string {
  if (!value) return "none";
  const lower = value.toLowerCase();
  if (KEYWORD_PATTERN.test(lower)) return lower;
  try {
    const url = new URL(value);
    if (url.protocol === "http:" || url.protocol === "https:") {
      return url.origin;
    }
    return KEYWORD_PATTERN.test(url.protocol.slice(0, -1))
      ? url.protocol.slice(0, -1)
      : "other";
  } catch {
    return "other";
  }
}

function toAggregateEvent(report: SanitizedReport): AggregateEvent {
  const disposition = report.disposition?.toLowerCase() ?? "";
  return {
    directive: aggregateDirective(report.violatedDirective),
    disposition: DISPOSITION_PATTERN.test(disposition) ? disposition : "other",
    blockedOrigin: aggregateBlockedOrigin(report.blockedUri),
  };
}

function readNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function sanitizeBody(body: UnknownRecord): SanitizedReport {
  const hasSample =
    typeof body["script-sample"] === "string" ||
    typeof body["sample"] === "string";

  return {
    documentUri: stripUrlSensitiveParts(
      body["documentURL"] ?? body["document-uri"],
      MAX_STRING_LEN,
    ),
    blockedUri: stripUrlSensitiveParts(
      body["blockedURL"] ?? body["blocked-uri"],
      MAX_STRING_LEN,
    ),
    violatedDirective: truncateString(
      body["effectiveDirective"] ??
        body["violated-directive"] ??
        body["effective-directive"],
      MAX_DIRECTIVE_LEN,
    ),
    disposition: truncateString(body["disposition"], MAX_DISPOSITION_LEN),
    sourceFile: stripUrlSensitiveParts(
      body["sourceFile"] ?? body["source-file"],
      MAX_STRING_LEN,
    ),
    lineNumber: readNumber(body["lineNumber"] ?? body["line-number"]),
    columnNumber: readNumber(body["columnNumber"] ?? body["column-number"]),
    statusCode: readNumber(body["statusCode"] ?? body["status-code"]),
    scriptSample: hasSample ? "[redacted]" : null,
  };
}

function pickReportBodies(raw: unknown): UnknownRecord[] {
  // Reporting API: [{ type: 'csp-violation', body: {...} }, ...]
  if (Array.isArray(raw)) {
    const bodies: UnknownRecord[] = [];
    for (const entry of raw) {
      if (entry && typeof entry === "object") {
        const e = entry as UnknownRecord;
        if (
          e["type"] === "csp-violation" &&
          e["body"] &&
          typeof e["body"] === "object"
        ) {
          bodies.push(e["body"] as UnknownRecord);
        }
      }
    }
    return bodies;
  }

  // Legacy: { "csp-report": {...} }
  if (raw && typeof raw === "object") {
    const obj = raw as UnknownRecord;
    const legacy = obj["csp-report"];
    if (legacy && typeof legacy === "object") {
      return [legacy as UnknownRecord];
    }
    // Some test clients post the body flat.
    return [obj];
  }

  return [];
}

function warnEvent(event: string, fields: object): void {
  console.warn(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "warn",
      event,
      ...fields,
    }),
  );
}

type LogWindow = { logged: Set<string>; repeated: number; dropped: number };

// Per process. The endpoint is public, so its log volume must not depend on
// how many reports arrive.
let logWindow: LogWindow | null = null;

function openLogWindow(): LogWindow {
  const opened: LogWindow = { logged: new Set(), repeated: 0, dropped: 0 };
  setTimeout(() => {
    logWindow = null;
    const { repeated, dropped } = opened;
    if (repeated + dropped > 0) {
      // dropped > 0: some distinct violations were never shown.
      warnEvent("csp-violations-suppressed", { repeated, dropped });
    }
  }, LOG_WINDOW_MS).unref();
  return opened;
}

function logAggregateEvent(event: AggregateEvent): void {
  logWindow ??= openLogWindow();
  const key = JSON.stringify(event);
  if (logWindow.logged.has(key)) {
    logWindow.repeated += 1;
  } else if (logWindow.logged.size >= MAX_EVENTS_PER_WINDOW) {
    logWindow.dropped += 1;
  } else {
    logWindow.logged.add(key);
    warnEvent("csp-violation", event);
  }
}

function logReport(body: UnknownRecord): void {
  const sanitized = sanitizeBody(body);
  if (process.env.NODE_ENV !== "production") {
    // Sanitized form only. Never log the raw payload.
    warnEvent("csp-report", sanitized);
  } else {
    logAggregateEvent(toAggregateEvent(sanitized));
  }
}

type BodyReader = ReadableStreamDefaultReader<Uint8Array>;

async function discardRemaining(reader: BodyReader): Promise<void> {
  while (!(await reader.read()).done) {
    // Dropped on purpose.
  }
}

// Stops at the limit (content-length may be absent) so 413 is not held back.
// Never cancel: Next's listener-fed request stream would still enqueue and throw.
async function readBodyWithinLimit(req: Request): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      void discardRemaining(reader).catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export async function POST(req: Request): Promise<Response> {
  const baseType = extractBaseContentType(req.headers.get("content-type"));
  if (!ACCEPTED_CONTENT_TYPES.has(baseType)) {
    return new Response(null, { status: 415 });
  }

  const declaredLengthHeader = req.headers.get("content-length");
  if (declaredLengthHeader !== null) {
    const declared = Number(declaredLengthHeader);
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
      return new Response(null, { status: 413 });
    }
  }

  let raw: string | null;
  try {
    raw = await readBodyWithinLimit(req);
  } catch {
    // Unreadable body: swallow silently (avoid leaking parser internals).
    return new Response(null, { status: 204 });
  }

  if (raw === null) {
    return new Response(null, { status: 413 });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // Invalid JSON: still 204. Reports are attacker-controlled, do not reveal
    // any details about parser behavior.
    return new Response(null, { status: 204 });
  }

  for (const body of pickReportBodies(parsed)) {
    logReport(body);
  }

  return new Response(null, { status: 204 });
}

const ALLOW_HEADER = "GET, HEAD, OPTIONS, POST";

function methodNotAllowed(): Response {
  return new Response(null, {
    status: 405,
    headers: { Allow: ALLOW_HEADER },
  });
}

function probeHeaders(): Headers {
  return new Headers({
    Allow: ALLOW_HEADER,
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  });
}

export async function GET(): Promise<Response> {
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: probeHeaders(),
  });
}
export async function PUT(): Promise<Response> {
  return methodNotAllowed();
}
export async function PATCH(): Promise<Response> {
  return methodNotAllowed();
}
export async function DELETE(): Promise<Response> {
  return methodNotAllowed();
}
export async function OPTIONS(): Promise<Response> {
  // Deliberately do not emit Access-Control-Allow-* headers. Same-origin
  // browser reports do not require CORS; cross-origin callers stay denied.
  return new Response(null, {
    status: 204,
    headers: { Allow: ALLOW_HEADER, "Cache-Control": "no-store" },
  });
}
export async function HEAD(): Promise<Response> {
  return new Response(null, {
    status: 200,
    headers: probeHeaders(),
  });
}
