// test/frontend-csp-report-endpoint-contract.test.ts
// VETNEB #748 - Contract tests for /api/security/csp-report.
//
// Two layers:
//   1) Source-level contract: the route.ts file must contain certain
//      structural guarantees (no console.log of raw payload, redaction,
//      size limit, accepted content types).
//   2) Functional: import POST/GET/etc and assert response shapes.

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  POST,
  GET,
  PUT,
  PATCH,
  DELETE,
  OPTIONS,
  HEAD,
} from "../../../../frontend/src/app/api/security/csp-report/route.ts";
import { readSourceFile } from "../../../helpers/tracked-source-files.ts";

const ROUTE_SOURCE = readSourceFile(
  "frontend/src/app/api/security/csp-report/route.ts",
);

// ----- Source-level contract -----

test("source: declares Node runtime", () => {
  assert.match(ROUTE_SOURCE, /runtime\s*=\s*["']nodejs["']/);
});

test("source: declares dynamic = force-dynamic", () => {
  assert.match(ROUTE_SOURCE, /dynamic\s*=\s*["']force-dynamic["']/);
});

test("source: accepts application/csp-report content type", () => {
  assert.match(ROUTE_SOURCE, /application\/csp-report/);
});

test("source: accepts application/reports+json content type", () => {
  assert.match(ROUTE_SOURCE, /application\/reports\+json/);
});

test("source: has a 16 KB body size guard", () => {
  // Allow either "16 * 1024" literal or "16384"
  assert.ok(
    /16\s*\*\s*1024/.test(ROUTE_SOURCE) || /\b16384\b/.test(ROUTE_SOURCE),
    "expected a 16 KB body size constant in route source",
  );
});

test("source: never logs raw payload via console.log/info/debug/table", () => {
  // Allow console.warn only with the sanitized object label.
  assert.ok(
    !/console\.log\s*\(/.test(ROUTE_SOURCE),
    "console.log must not appear",
  );
  assert.ok(
    !/console\.info\s*\(/.test(ROUTE_SOURCE),
    "console.info must not appear",
  );
  assert.ok(
    !/console\.debug\s*\(/.test(ROUTE_SOURCE),
    "console.debug must not appear",
  );
  assert.ok(
    !/console\.table\s*\(/.test(ROUTE_SOURCE),
    "console.table must not appear",
  );
});

test("source: redacts script-sample / sample fields", () => {
  assert.match(ROUTE_SOURCE, /\[redacted\]/);
});

test("source: strips query and hash from URLs", () => {
  assert.ok(
    /split\(["']\?["']\)/.test(ROUTE_SOURCE) &&
      /split\(["']#["']\)/.test(ROUTE_SOURCE),
    "expected query and hash stripping in URL sanitization",
  );
});

test("source: imports no new runtime dependencies", () => {
  // Only allowed imports: none (handler uses Web standard Request/Response).
  // Specifically must NOT import next/server, next/headers, axios, etc.
  assert.ok(
    !/from\s+["']next\/server["']/.test(ROUTE_SOURCE),
    "must not import next/server",
  );
  assert.ok(
    !/from\s+["']next\/headers["']/.test(ROUTE_SOURCE),
    "must not import next/headers",
  );
  assert.ok(
    !/from\s+["']axios["']/.test(ROUTE_SOURCE),
    "must not import axios",
  );
});

test("source: does not use browser storage", () => {
  assert.ok(!/localStorage/.test(ROUTE_SOURCE));
  assert.ok(!/sessionStorage/.test(ROUTE_SOURCE));
  assert.ok(!/indexedDB/i.test(ROUTE_SOURCE));
});

test("source: does not preserve original-policy field", () => {
  // We deliberately drop original-policy. Sanity check.
  assert.ok(!/originalPolicy/.test(ROUTE_SOURCE));
  assert.ok(!/original-policy/.test(ROUTE_SOURCE));
});

// ----- Functional contract -----

function makeRequest(
  body: string,
  contentType = "application/csp-report",
  extraHeaders: Record<string, string> = {},
): Request {
  return new Request("http://localhost/api/security/csp-report", {
    method: "POST",
    headers: { "content-type": contentType, ...extraHeaders },
    body,
  });
}

test("POST returns 204 for legacy { csp-report } payload", async () => {
  const body = JSON.stringify({
    "csp-report": {
      "document-uri": "https://example.test/?token=secret",
      "blocked-uri": "https://evil.test/x.js?secret=1",
      "violated-directive": "script-src",
      "script-sample": "alert(document.cookie)",
    },
  });
  const res = await POST(makeRequest(body));
  assert.equal(res.status, 204);

  // Production emits only one aggregate event: no document URL, query, sample.
  const { status, lines } = await postInProduction(body);
  assert.equal(status, 204);
  const [line, ...others] = lines;
  assert.deepEqual(others, []);
  const { timestamp, ...event } = JSON.parse(line);
  assert.equal(new Date(timestamp).toISOString(), timestamp);
  assert.deepEqual(event, {
    level: "warn",
    event: "csp-violation",
    directive: "script-src",
    disposition: "other",
    blockedOrigin: "https://evil.test",
  });
  assert.doesNotMatch(line, /secret|alert|example\.test/);
});

test("POST returns 204 for Reporting API array payload", async () => {
  const body = JSON.stringify([
    {
      type: "csp-violation",
      age: 0,
      url: "https://example.test/",
      body: {
        documentURL: "https://example.test/?token=secret",
        blockedURL: "https://evil.test/x.js",
        effectiveDirective: "script-src-elem",
        disposition: "report",
        sample: "alert(1)",
      },
    },
  ]);
  const res = await POST(makeRequest(body, "application/reports+json"));
  assert.equal(res.status, 204);
});

const LOG_WINDOW_MS = 10 * 60 * 1000;

// Holds the timers the route sets, so a test can end the log window on demand.
// It is also closed on exit: no test inherits the events of another one.
async function withCapturedLogs(
  nodeEnv: string,
  run: (lines: string[], endWindow: () => void) => Promise<void>,
): Promise<void> {
  const env = process.env as Record<string, string | undefined>;
  const previousEnv = env.NODE_ENV;
  const originalWarn = console.warn;
  const lines: string[] = [];
  console.warn = (...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
  };
  env.NODE_ENV = nodeEnv;
  const originalSetTimeout = globalThis.setTimeout;
  const pending: Array<() => void> = [];
  const endWindow = () => {
    for (const callback of pending.splice(0)) callback();
  };
  globalThis.setTimeout = ((callback: () => void, delay: number) => {
    assert.equal(delay, LOG_WINDOW_MS);
    pending.push(callback);
    return { unref() {} };
  }) as unknown as typeof setTimeout;
  try {
    await run(lines, endWindow);
  } finally {
    endWindow();
    globalThis.setTimeout = originalSetTimeout;
    env.NODE_ENV = previousEnv;
    console.warn = originalWarn;
  }
}

async function postInProduction(body: string, nodeEnv = "production") {
  let result = { status: 0, lines: [] as string[] };
  await withCapturedLogs(nodeEnv, async (lines) => {
    const res = await POST(makeRequest(body, "application/reports+json"));
    result = { status: res.status, lines: [...lines] };
  });
  return result;
}

function violation(host: string) {
  return {
    type: "csp-violation",
    url: "https://example.test/page?token=secret",
    body: {
      documentURL: "https://example.test/page?token=secret",
      blockedURL: `https://${host}/private/x.js?secret=1#frag`,
      effectiveDirective: "script-src-elem",
      disposition: "report",
      sample: "alert(document.cookie)",
    },
  };
}

test("POST emits one sanitized aggregate event per violation in a batch", async () => {
  const { status, lines } = await postInProduction(
    JSON.stringify([
      violation("a.test"),
      { type: "deprecation", body: { id: "x" } },
      violation("b.test"),
      { type: "csp-violation", body: null },
      violation("c.test"),
    ]),
  );

  assert.equal(status, 204);
  assert.deepEqual(
    lines.map((line) => JSON.parse(line).blockedOrigin),
    ["https://a.test", "https://b.test", "https://c.test"],
  );
  for (const line of lines) {
    assert.deepEqual(Object.keys(JSON.parse(line)), [
      "timestamp",
      "level",
      "event",
      "directive",
      "disposition",
      "blockedOrigin",
    ]);
    assert.doesNotMatch(line, /secret|alert|private|frag|example\.test/);
  }
});

test("POST emits timestamped, sanitized JSON per violation outside production", async () => {
  const { lines } = await postInProduction(
    JSON.stringify([violation("a.test"), violation("b.test")]),
    "development",
  );

  const events = lines.map((line) => JSON.parse(line));
  assert.deepEqual(
    events.map((e) => [e.level, e.event, e.blockedUri]),
    [
      ["warn", "csp-report", "https://a.test/private/x.js"],
      ["warn", "csp-report", "https://b.test/private/x.js"],
    ],
  );
  for (const { timestamp } of events) {
    assert.equal(new Date(timestamp).toISOString(), timestamp);
  }
  assert.doesNotMatch(lines.join("\n"), /secret|alert|frag/);
});

const summarize = (lines: string[]) =>
  lines.map((line) => {
    const { timestamp, level, event, ...fields } = JSON.parse(line);
    assert.equal(new Date(timestamp).toISOString(), timestamp);
    assert.equal(level, "warn");
    return event === "csp-violation" ? fields.blockedOrigin : { event, ...fields };
  });

test("POST logs a repeated violation once per window and then reports the count", async () => {
  await withCapturedLogs("production", async (lines, endWindow) => {
    const post = () =>
      POST(makeRequest(JSON.stringify([violation("a.test"), violation("a.test")])));

    for (let i = 0; i < 50; i += 1) assert.equal((await post()).status, 204);
    assert.deepEqual(summarize(lines), ["https://a.test"]);

    endWindow();
    await post();
    assert.deepEqual(summarize(lines), [
      "https://a.test",
      { event: "csp-violations-suppressed", repeated: 99, dropped: 0 },
      "https://a.test",
    ]);
  });
});

test("POST caps distinct violations per window across requests and recovers afterwards", async () => {
  await withCapturedLogs("production", async (lines, endWindow) => {
    const hosts = Array.from({ length: 200 }, (_, i) => `h${i}.test`);
    for (const host of hosts) {
      const res = await POST(makeRequest(JSON.stringify([violation(host)])));
      assert.equal(res.status, 204);
    }
    const shown = hosts.slice(0, 32).map((host) => `https://${host}`);
    assert.deepEqual(summarize(lines), shown);

    endWindow();
    await POST(makeRequest(JSON.stringify([violation("real.test")])));
    assert.deepEqual(summarize(lines), [
      ...shown,
      { event: "csp-violations-suppressed", repeated: 0, dropped: 168 },
      "https://real.test",
    ]);
    assert.doesNotMatch(lines.join("\n"), /secret|alert|private|frag|example\.test/);
  });
});

test("POST adds no summary when nothing was left out of the window", async () => {
  await withCapturedLogs("production", async (lines, endWindow) => {
    await POST(makeRequest(JSON.stringify([violation("a.test")])));
    endWindow();
    assert.deepEqual(summarize(lines), ["https://a.test"]);
  });
});

test("POST returns 415 for unsupported content type", async () => {
  const res = await POST(makeRequest("{}", "text/plain"));
  assert.equal(res.status, 415);
});

test("POST returns 413 when content-length declares > 16 KB", async () => {
  const big = "x".repeat(8); // tiny body, but lie about length
  const res = await POST(
    makeRequest(big, "application/csp-report", {
      "content-length": String(64 * 1024),
    }),
  );
  assert.equal(res.status, 413);
});

test("POST returns 413 when actual body length > 16 KB", async () => {
  const big = JSON.stringify({ "csp-report": { x: "a".repeat(32 * 1024) } });
  const res = await POST(makeRequest(big));
  assert.equal(res.status, 413);
});

test("POST answers 413 before the body ends and discards the rest without cancelling", async () => {
  // Models a listener-fed request stream: chunks keep arriving after the limit.
  let sent = 0;
  let cancelled = false;
  let enqueueError: unknown = null;
  let finish: () => void = () => {};
  const sourceDone = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const push = () => {
        try {
          if (sent === 16) {
            controller.close();
            finish();
            return;
          }
          sent += 1;
          controller.enqueue(new Uint8Array(4 * 1024));
          setImmediate(push);
        } catch (error) {
          enqueueError = error;
          finish();
        }
      };
      setImmediate(push);
    },
    cancel() {
      cancelled = true;
    },
  });

  const res = await POST(
    new Request("http://localhost/api/security/csp-report", {
      method: "POST",
      headers: { "content-type": "application/csp-report" },
      body,
      duplex: "half",
    } as RequestInit),
  );
  const sentAtResponse = sent;
  await sourceDone;

  assert.equal(res.status, 413);
  assert.ok(sentAtResponse < 16, `answered after ${sentAtResponse} chunks`);
  assert.equal(enqueueError, null);
  assert.equal(cancelled, false);
  assert.equal(sent, 16);
});

test("POST measures the actual body limit in UTF-8 bytes", async () => {
  const big = JSON.stringify({ "csp-report": { x: "á".repeat(9 * 1024) } });
  assert.ok(big.length < 16 * 1024);
  assert.ok(Buffer.byteLength(big, "utf8") > 16 * 1024);

  const res = await POST(makeRequest(big));
  assert.equal(res.status, 413);
});

test("POST returns 204 silently on invalid JSON", async () => {
  const res = await POST(makeRequest("not json at all"));
  assert.equal(res.status, 204);
});

test("POST returns 204 on empty body", async () => {
  const res = await POST(makeRequest(""));
  assert.equal(res.status, 204);
});

test("GET, HEAD and OPTIONS are probe methods that advertise the method contract", async () => {
  const get = await GET();
  assert.equal(get.status, 200);
  assert.equal(get.headers.get("allow"), "GET, HEAD, OPTIONS, POST");
  assert.equal((await HEAD()).status, 200);
  assert.equal((await OPTIONS()).status, 204);
});

test("PUT/PATCH/DELETE return 405", async () => {
  for (const handler of [PUT, PATCH, DELETE]) {
    const res = await handler();
    assert.equal(res.status, 405);
  }
});

test("POST does not echo raw payload in response body", async () => {
  const secret = "VERY_SECRET_TOKEN_DO_NOT_ECHO";
  const body = JSON.stringify({
    "csp-report": { "document-uri": `https://x.test/?t=${secret}` },
  });
  const res = await POST(makeRequest(body));
  const text = await res.text();
  assert.equal(text, "", "204 response must have empty body");
});

// ─── Payload contract additions (#752) ───────────────────────────────────────
// Browsers send content-type parameters (charset), flat bodies without the
// csp-report wrapper, application/json as a fallback, and Reporting API batches
// that may contain mixed report types. These four cases were not covered above.

test("POST accepts application/csp-report with charset parameter (browsers send this)", async () => {
  // Browsers commonly send: Content-Type: application/csp-report; charset=utf-8
  // extractBaseContentType() must strip the parameter before the Set lookup.
  const body = JSON.stringify({
    "csp-report": { "violated-directive": "script-src" },
  });
  const res = await POST(
    makeRequest(body, "application/csp-report; charset=utf-8"),
  );
  assert.equal(
    res.status,
    204,
    "content-type with charset parameter must not be rejected as 415",
  );
});

test("POST accepts application/json content type (functional)", async () => {
  // application/json is listed as an accepted fallback for tests / curl.
  // Verify the functional path, not just the source constant.
  const body = JSON.stringify({
    "csp-report": { "violated-directive": "style-src" },
  });
  const res = await POST(makeRequest(body, "application/json"));
  assert.equal(res.status, 204);
});

test("POST returns 204 for flat body without csp-report wrapper", async () => {
  // pickReportBody() treats a bare object with no recognized wrapper as flat body.
  // This covers test clients and edge cases where browsers omit the wrapper.
  const body = JSON.stringify({
    effectiveDirective: "img-src",
    documentURL: "https://example.test/page",
    disposition: "report",
  });
  const res = await POST(makeRequest(body));
  assert.equal(res.status, 204);
});

test("POST returns 204 silently for Reporting API array with no csp-violation entries", async () => {
  // A browser may batch mixed report types. Entries with unknown types must be
  // ignored gracefully. pickReportBody() returns null; endpoint must still 204.
  const body = JSON.stringify([
    { type: "deprecation", age: 0, url: "https://example.test/", body: {} },
    { type: "intervention", age: 0, url: "https://example.test/", body: {} },
  ]);
  const res = await POST(makeRequest(body, "application/reports+json"));
  assert.equal(res.status, 204);
});
