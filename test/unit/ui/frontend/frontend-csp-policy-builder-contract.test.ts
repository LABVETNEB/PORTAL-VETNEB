// test/frontend-csp-policy-builder-contract.test.ts
// VETNEB #748 - Contract tests for buildCsp.

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  buildCspReportingEndpointConfig,
  buildCsp,
  buildCspDirectives,
  CSP_REPORT_TO_GROUP,
  CSP_REPORT_URI_PATH,
  resolveCanonicalReportingOrigin,
} from "../../../../frontend/src/lib/security/csp-policy.ts";

const EXPECTED_BASE_DIRECTIVES: readonly string[] = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "img-src 'self' data: blob: https://*.supabase.co https://tile.openstreetmap.org",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline'",
  "connect-src 'self' https://*.supabase.co https://tiles.openfreemap.org https://apis.datos.gob.ar",
  "frame-src https://www.google.com https://maps.google.com",
  "manifest-src 'self'",
  "worker-src 'self' blob:",
  "upgrade-insecure-requests",
];

// ----- #747 invariants (must not regress) -----

test("buildCsp() without options matches the #746/#747 contract exactly", () => {
  assert.deepEqual(buildCspDirectives(), EXPECTED_BASE_DIRECTIVES);
});

test("buildCsp() returns a single-line header value", () => {
  const csp = buildCsp();
  assert.equal(typeof csp, "string");
  assert.ok(!csp.includes("\n"));
  assert.ok(csp.includes("default-src 'self'; "));
});

test("buildCsp({ nonce }) appends 'nonce-...' to script-src only", () => {
  const nonce = "abc123TESTNONCE==";
  const directives = buildCspDirectives({ nonce });
  const scriptSrc = directives.find((d) => d.startsWith("script-src "));
  const styleSrc = directives.find((d) => d.startsWith("style-src "));
  assert.ok(scriptSrc?.includes(`'nonce-${nonce}'`));
  assert.equal(styleSrc, "style-src 'self' 'unsafe-inline'");
});

test("'unsafe-eval' is emitted only when the caller allows it", () => {
  const csp = buildCsp({ nonce: "abc123TESTNONCE==" });
  assert.ok(csp.includes("'unsafe-inline'"));
  assert.ok(!csp.includes("'unsafe-eval'"));
  assert.ok(buildCsp({ allowEval: true }).includes("'unsafe-eval'"));
});

test("buildCsp() preserves Google Maps frame-src", () => {
  assert.ok(
    buildCsp().includes(
      "frame-src https://www.google.com https://maps.google.com",
    ),
  );
});

test("buildCsp() preserves worker-src and manifest-src", () => {
  const csp = buildCsp();
  assert.ok(csp.includes("worker-src 'self' blob:"));
  assert.ok(csp.includes("manifest-src 'self'"));
});

// ----- #748 new invariants -----

test("CSP_REPORT_URI_PATH is the canonical same-origin endpoint", () => {
  assert.equal(CSP_REPORT_URI_PATH, "/api/security/csp-report");
});

test("buildCsp({ reportUri }) appends report-uri as the LAST directive", () => {
  const directives = buildCspDirectives({
    reportUri: CSP_REPORT_URI_PATH,
  });
  assert.equal(
    directives[directives.length - 1],
    `report-uri ${CSP_REPORT_URI_PATH}`,
  );
});

test("buildCsp({ reportUri }) preserves all base directives in order before report-uri", () => {
  const directives = buildCspDirectives({
    reportUri: CSP_REPORT_URI_PATH,
  });
  assert.deepEqual(directives.slice(0, -1), EXPECTED_BASE_DIRECTIVES);
});

test("buildCsp({ nonce, reportUri }) supports both at once", () => {
  const csp = buildCsp({
    nonce: "abc123TESTNONCE==",
    reportUri: CSP_REPORT_URI_PATH,
  });
  assert.ok(csp.includes("'nonce-abc123TESTNONCE=='"));
  assert.ok(csp.endsWith(`report-uri ${CSP_REPORT_URI_PATH}`));
});

test("buildCsp() emits report-to only when a reporting group is provided", () => {
  for (const opts of [
    {},
    { nonce: "x" },
    { reportUri: CSP_REPORT_URI_PATH },
  ]) {
    const csp = buildCsp(opts);
    assert.ok(
      !/\breport-to\b/.test(csp),
      `report-to must require an explicit group (opts=${JSON.stringify(opts)})`,
    );
  }

  const csp = buildCsp({
    reportUri: CSP_REPORT_URI_PATH,
    reportTo: CSP_REPORT_TO_GROUP,
  });

  assert.ok(csp.includes(`report-uri ${CSP_REPORT_URI_PATH}`));
  assert.ok(csp.endsWith(`report-to ${CSP_REPORT_TO_GROUP}`));
});

test("buildCsp() never claims an enforcing CSP", () => {
  const csp = buildCsp({ reportUri: CSP_REPORT_URI_PATH });
  assert.ok(!csp.toLowerCase().includes("content-security-policy:"));
});

test("directive count: 14 base + optional report-uri/report-to directives", () => {
  assert.equal(buildCspDirectives().length, 14);
  assert.equal(
    buildCspDirectives({ reportUri: CSP_REPORT_URI_PATH }).length,
    15,
  );
  assert.equal(
    buildCspDirectives({
      reportUri: CSP_REPORT_URI_PATH,
      reportTo: CSP_REPORT_TO_GROUP,
    }).length,
    16,
  );
});

test("resolveCanonicalReportingOrigin normalizes a strict https root origin", () => {
  assert.equal(
    resolveCanonicalReportingOrigin(" https://Portal.Example.com/ "),
    "https://portal.example.com",
  );
  assert.equal(
    resolveCanonicalReportingOrigin("https://portal.example.com:443/"),
    "https://portal.example.com",
  );
  assert.equal(
    resolveCanonicalReportingOrigin("https://portal.example.com:8443/"),
    "https://portal.example.com:8443",
  );
});

test("resolveCanonicalReportingOrigin rejects unsafe or non-canonical origins", () => {
  const unsafeOrigins = [
    undefined,
    null,
    "",
    "not a url",
    "http://portal.example.com",
    "https://portal.example.com/path",
    "https://portal.example.com/?q=1",
    "https://portal.example.com/#hash",
    "https://user@portal.example.com",
    "https://user:pass@portal.example.com",
    "https://localhost",
    "https://127.0.0.1",
    "https://127.1.2.3",
    "https://0.0.0.0",
    "https://[::1]",
  ];

  for (const origin of unsafeOrigins) {
    assert.equal(
      resolveCanonicalReportingOrigin(origin),
      null,
      `expected unsafe origin to be rejected: ${String(origin)}`,
    );
  }
});

test("buildCspReportingEndpointConfig builds Reporting-Endpoints from the canonical origin", () => {
  const config = buildCspReportingEndpointConfig("https://Portal.Example.com/");

  assert.deepEqual(config, {
    origin: "https://portal.example.com",
    endpointUrl: `https://portal.example.com${CSP_REPORT_URI_PATH}`,
    reportToGroup: CSP_REPORT_TO_GROUP,
    reportingEndpointsHeaderValue: `${CSP_REPORT_TO_GROUP}="https://portal.example.com${CSP_REPORT_URI_PATH}"`,
  });
});

test("buildCspReportingEndpointConfig returns null when no trusted canonical origin exists", () => {
  assert.equal(buildCspReportingEndpointConfig(undefined), null);
  assert.equal(buildCspReportingEndpointConfig("http://portal.example.com"), null);
  assert.equal(buildCspReportingEndpointConfig("https://localhost"), null);
});
