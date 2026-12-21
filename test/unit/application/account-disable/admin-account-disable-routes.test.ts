import assert from "node:assert/strict";
import test from "node:test";

import Fastify from "fastify";

process.env.NODE_ENV ??= "test";
process.env.SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY ??= "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-role-key";
process.env.SUPABASE_DB_URL ??= "postgres://test:test@127.0.0.1:5432/test";

const { adminAccountDisableRoutes } = await import(
  "../../../../server/routes/admin-account-disable.fastify.ts"
);
const { isStepUpProtectedRequest } = await import(
  "../../../../server/lib/admin-step-up-gate.ts"
);
const { getAllowedOrigins } = await import("../../../../server/lib/cors-headers.ts");
const { ENV } = await import("../../../../server/lib/env.ts");

const ORIGIN = getAllowedOrigins()[0] ?? "http://localhost:3000";

async function harness(result: unknown = { status: "disabled", sessionsRevoked: 2, lastOwner: false }) {
  const calls: Array<Record<string, unknown>> = [];
  const app = Fastify();
  const service = {
    disable: async (input: Record<string, unknown>) => {
      calls.push({ op: "disable", ...input });
      return result;
    },
    enable: async (input: Record<string, unknown>) => {
      calls.push({ op: "enable", ...input });
      return result;
    },
  };

  await app.register(adminAccountDisableRoutes, {
    prefix: "/api/admin",
    accountDisable: service,
    deleteAdminSession: async () => {},
    getAdminSessionByToken: async () => ({
      id: 5,
      adminUserId: 1,
      expiresAt: new Date(Date.now() + 60_000),
      lastAccess: new Date(),
    }),
    getAdminUserById: async () => ({ id: 1, username: "root" }),
    updateAdminSessionLastAccess: async () => {},
    hashSessionToken: (token: string) => `h:${token}`,
  } as never);

  const post = (url: string, body: unknown = {}, headers: Record<string, string> = {}) =>
    app.inject({
      method: "POST",
      url,
      headers: {
        origin: ORIGIN,
        cookie: `${ENV.adminCookieName}=tok`,
        ...headers,
      },
      payload: body as never,
    });

  return { app, calls, post };
}

test("las tres entidades exponen disable y enable", async () => {
  const h = await harness();

  for (const [url, kind] of [
    ["/api/admin/users-roles/admin/9", "admin_user"],
    ["/api/admin/users-roles/clinic/9", "clinic_user"],
    ["/api/admin/clinics/9", "clinic"],
  ] as const) {
    const off = await h.post(`${url}/disable`, { reasonCode: "billing" });
    const on = await h.post(`${url}/enable`);

    assert.equal(off.statusCode, 200, url);
    assert.equal(off.json().sessionsRevoked, 2);
    assert.equal(on.statusCode, 200, url);
    assert.deepEqual(
      h.calls.slice(-2).map((call) => [call.op, call.kind, call.id, call.actorAdminUserId]),
      [["disable", kind, 9, 1], ["enable", kind, 9, 1]],
    );
  }
  await h.app.close();
});

test("sin sesión admin, sin origen o con datos inválidos no llega al servicio", async () => {
  const h = await harness();
  const url = "/api/admin/clinics/9/disable";

  assert.equal((await h.post(url, { reasonCode: "billing" }, { cookie: "" })).statusCode, 401);
  assert.equal((await h.post(url, { reasonCode: "billing" }, { origin: "https://evil.example" })).statusCode, 403);
  assert.equal((await h.post("/api/admin/clinics/abc/disable", { reasonCode: "billing" })).statusCode, 400);
  assert.equal((await h.post("/api/admin/clinics/0/disable", { reasonCode: "billing" })).statusCode, 400);
  assert.equal((await h.post(url, {})).statusCode, 400);
  assert.equal((await h.post(url, { reasonCode: "texto libre" })).statusCode, 400);
  assert.deepEqual(h.calls, []);
  await h.app.close();
});

test("cada resultado del servicio tiene su código y mensaje", async () => {
  const expected: Array<[unknown, number]> = [
    [{ status: "not_found" }, 404],
    [{ status: "already_disabled" }, 409],
    [{ status: "self" }, 409],
    [{ status: "last_admin" }, 409],
    [{ status: "disabled", sessionsRevoked: 0, lastOwner: true }, 200],
  ];

  for (const [result, status] of expected) {
    const h = await harness(result);
    const response = await h.post("/api/admin/users-roles/clinic/9/disable", { reasonCode: "other" });

    assert.equal(response.statusCode, status);
    if (status === 200) {
      assert.equal(response.json().warning, "last_clinic_owner");
    }
    await h.app.close();
  }

  for (const [result, status] of [
    [{ status: "not_disabled" }, 409],
    [{ status: "credentials_reset_required" }, 409],
    [{ status: "enabled" }, 200],
  ] as Array<[unknown, number]>) {
    const h = await harness(result);

    assert.equal((await h.post("/api/admin/clinics/9/enable")).statusCode, status);
    await h.app.close();
  }
});

test("un error del servicio no filtra detalles", async () => {
  const h = await harness();
  const app = Fastify();

  await app.register(adminAccountDisableRoutes, {
    prefix: "/api/admin",
    accountDisable: {
      disable: async () => {
        throw new Error("password=hunter2 host=db.internal");
      },
      enable: async () => ({ status: "enabled" }),
    },
    deleteAdminSession: async () => {},
    getAdminSessionByToken: async () => ({
      id: 5,
      adminUserId: 1,
      expiresAt: new Date(Date.now() + 60_000),
      lastAccess: new Date(),
    }),
    getAdminUserById: async () => ({ id: 1, username: "root" }),
    updateAdminSessionLastAccess: async () => {},
    hashSessionToken: (token: string) => `h:${token}`,
  } as never);

  const response = await app.inject({
    method: "POST",
    url: "/api/admin/clinics/9/disable",
    headers: { origin: ORIGIN, cookie: `${ENV.adminCookieName}=tok` },
    payload: { reasonCode: "other" },
  });

  assert.equal(response.statusCode, 500);
  assert.doesNotMatch(response.body, /hunter2|db\.internal/);
  await app.close();
  await h.app.close();
});

test("el gate de step-up cubre las seis rutas y nada más", () => {
  for (const url of [
    "/api/admin/users-roles/admin/3/disable",
    "/api/admin/users-roles/admin/3/enable",
    "/api/admin/users-roles/clinic/3/disable",
    "/api/admin/users-roles/clinic/3/enable",
    "/api/admin/clinics/3/disable",
    "/api/admin/clinics/3/enable",
  ]) {
    assert.equal(isStepUpProtectedRequest("POST", url), true, url);
    assert.equal(isStepUpProtectedRequest("GET", url), false, url);
  }

  assert.equal(isStepUpProtectedRequest("POST", "/api/admin/clinics/3/disable/x"), false);
  assert.equal(isStepUpProtectedRequest("POST", "/api/admin/pricing/3/disable"), false);
});
