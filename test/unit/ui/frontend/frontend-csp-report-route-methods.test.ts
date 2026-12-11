import test from "node:test";
import assert from "node:assert/strict";

import {
  DELETE,
  GET,
  HEAD,
  OPTIONS,
  PATCH,
  PUT,
} from "../../../../frontend/src/app/api/security/csp-report/route.ts";

const ALLOW = "GET, HEAD, OPTIONS, POST";

test("CSP report endpoint GET exposes only a minimal no-store liveness response", async () => {
  const response = await GET();

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("allow"), ALLOW);
});

test("CSP report endpoint HEAD is a bodyless liveness response", async () => {
  const response = await HEAD();

  assert.equal(response.status, 200);
  assert.equal(await response.text(), "");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("allow"), ALLOW);
});

test("CSP report endpoint OPTIONS succeeds without granting cross-origin access", async () => {
  const response = await OPTIONS();

  assert.equal(response.status, 204);
  assert.equal(await response.text(), "");
  assert.equal(response.headers.get("allow"), ALLOW);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("access-control-allow-origin"), null);
  assert.equal(response.headers.get("access-control-allow-methods"), null);
  assert.equal(response.headers.get("access-control-allow-headers"), null);
});

test("CSP report endpoint rejects unsupported methods and advertises its method contract", async () => {
  for (const handler of [PUT, PATCH, DELETE]) {
    const response = await handler();
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("allow"), ALLOW);
  }
});
