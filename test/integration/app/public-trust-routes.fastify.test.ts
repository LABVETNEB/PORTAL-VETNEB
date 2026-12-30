import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import Fastify, { type FastifyPluginAsync } from "fastify";

import type { AlertableError } from "../../../server/lib/error-alerts.ts";
import type {
  PushNotificationsService,
  PushSubscriptionOwner,
} from "../../../server/features/push-notifications/index.ts";
import type { PushSubscriptionsRoutesOptions } from "../../../server/routes/push-subscriptions.fastify.ts";

process.env.SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY ??= "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-role-key";
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/postgres";
process.env.SUPABASE_DB_URL ??= process.env.DATABASE_URL;

const { ENV } = await import("../../../server/lib/env.ts");
const { createMemoryRateLimitStore } = await import("../../../server/lib/rate-limit-store.ts");
const { buildFastifyDispatchRouteStubs } = await import("../../helpers/fastify-app-route-stubs.ts");
const { createFastifyApp } = await import("../../../server/fastify-app.ts");
const { parseReportSealCode } = await import(
  "../../../server/features/reports/infrastructure/report-seal-code.ts"
);
const { publicReportSealsNativeRoutes } = await import("../../../server/routes/public-report-seals.fastify.ts");
const { publicPageErrorsNativeRoutes } = await import("../../../server/routes/public-page-errors.fastify.ts");
const { clinicPushSubscriptionsRoutes, particularPushSubscriptionsRoutes } = await import(
  "../../../server/routes/push-subscriptions.fastify.ts"
);

const CODE = "0123456789ABCDEFGHJK";
const ORIGIN = "http://localhost:3000";
const NOW = Date.UTC(2026, 11, 30);
const SUBSCRIPTION = {
  endpoint: "https://fcm.googleapis.com/fcm/send/sintetico",
  keys: {
    p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
    auth: "BTBZMqHH6r4Tts7J_aSIgg",
  },
};
const brokenStore = {
  ...createMemoryRateLimitStore(),
  consume: () => Promise.reject(new Error("sin base")),
  increment: () => Promise.reject(new Error("sin base")),
  get: () => Promise.reject(new Error("sin base")),
};

async function serve<T extends object>(t: TestContext, plugin: FastifyPluginAsync<T>, options: T) {
  const app = Fastify();
  t.after(() => app.close());
  await app.register(plugin, { prefix: "/x", ...options } as never);
  return app;
}

test("verificar un código dice qué laboratorio lo emitió y nada del paciente", async (t) => {
  const app = await serve(t, publicReportSealsNativeRoutes, {
    rateLimitStore: createMemoryRateLimitStore(),
    rateLimitMaxAttempts: 3,
    findSealedReportByCode: async (value: string) =>
      parseReportSealCode(value) === CODE
        ? { clinicName: "Clínica Prueba", studyType: null, issuedAt: new Date(NOW), sha256: "ab".repeat(32), petName: "x" }
        : null,
  });

  const found = await app.inject("/x/01234-56789-abcde-fghjk");
  assert.equal(found.statusCode, 200);
  assert.equal(found.headers["cache-control"], "no-store");
  assert.deepEqual(found.json(), {
    success: true,
    report: {
      clinicName: "Clínica Prueba",
      studyType: null,
      issuedAt: "2026-12-30T00:00:00.000Z",
      sha256: "ab".repeat(32),
    },
  });

  // Un código mal escrito y uno que no existe se responden igual.
  const missing = await app.inject(`/x/${"Z".repeat(20)}`);
  const invalid = await app.inject("/x/nada");
  assert.deepEqual([missing.statusCode, missing.body], [404, invalid.body]);
  assert.equal((await app.inject(`/x/${CODE}`)).statusCode, 429);
});

test("sin el contador de límites no se verifica ni se recibe nada", async (t) => {
  const refuse = () => assert.fail("no debe consultarse");
  const seals = await serve(t, publicReportSealsNativeRoutes, {
    rateLimitStore: brokenStore,
    findSealedReportByCode: refuse,
  });
  const pages = await serve(t, publicPageErrorsNativeRoutes, {
    rateLimitStore: brokenStore,
    errorAlerts: { record: refuse },
  });

  assert.equal((await seals.inject(`/x/${CODE}`)).statusCode, 503);
  const response = await pages.inject({ method: "POST", url: "/x", headers: { origin: ORIGIN }, payload: { page: "/" } });
  assert.equal(response.statusCode, 503);
});

test("la página que falló se registra sólo desde el portal y con un límite", async (t) => {
  const recorded: AlertableError[] = [];
  const app = await serve(t, publicPageErrorsNativeRoutes, {
    rateLimitStore: createMemoryRateLimitStore(),
    rateLimitMaxAttempts: 1,
    errorAlerts: { record: (error: AlertableError) => void recorded.push(error) },
  });
  const post = async (payload: object, headers: Record<string, string> = { origin: ORIGIN }) =>
    (await app.inject({ method: "POST", url: "/x", headers, payload })).statusCode;

  assert.equal(await post({ page: "/login" }, {}), 403);
  assert.equal(await post({ page: "/login" }, { origin: "https://ajeno.example" }), 403);
  assert.equal(await post({ page: "/otra-cosa" }), 400);
  assert.equal(await post({}), 400);
  assert.equal(await post({ page: `/verificar/${CODE}` }), 202);
  assert.equal(await post({ page: "/login" }), 429);
  assert.deepEqual(recorded, [{ source: "page", where: "/verificar/:id" }]);
});

test("una respuesta 5xx avisa la plantilla de la ruta, no la dirección pedida", async (t) => {
  const recorded: AlertableError[] = [];
  const app = await createFastifyApp({
    ...buildFastifyDispatchRouteStubs(),
    errorAlerts: { record: (error) => void recorded.push(error) },
    publicReportSealsRoutes: {
      rateLimitStore: createMemoryRateLimitStore(),
      findSealedReportByCode: async (value) => {
        if (value === CODE) throw new Error("dato interno");
        return null;
      },
    },
  });
  t.after(() => app.close());

  assert.equal((await app.inject(`/api/public/report-seals/${CODE}`)).statusCode, 500);
  assert.equal((await app.inject("/api/public/report-seals/nada")).statusCode, 404);
  const [{ requestId, ...error }, ...others] = recorded;
  assert.deepEqual(others, []);
  assert.deepEqual(error, { source: "api", where: "GET /api/public/report-seals/:code (500)" });
  assert.match(requestId ?? "", /^[0-9a-f-]{36}$/);
});

function createPushHarness(publicKey: string | null = "clave") {
  const calls: Array<[action: string, owner: PushSubscriptionOwner, endpoint: string]> = [];
  const pushService: PushNotificationsService = {
    getPublicKey: () => publicKey,
    isSubscribed: async (owner, endpoint) => {
      calls.push(["ask", owner, endpoint]);
      return true;
    },
    subscribe: async (owner, { endpoint }) => void calls.push(["on", owner, endpoint]),
    unsubscribe: async (owner, endpoint) => void calls.push(["off", owner, endpoint]),
    announceReport: async () => undefined,
  };
  const particular = (id: number, change: object = {}) => ({
    id,
    isActive: true,
    createdAt: new Date(NOW - 1000),
    expiresAt: null,
    revokedAt: null,
    ...change,
  });
  const accesses = [
    particular(1),
    particular(2, { isActive: false }),
    particular(3, { revokedAt: new Date(NOW - 1) }),
    particular(4, { expiresAt: new Date(NOW - 1) }),
  ];
  const options: PushSubscriptionsRoutesOptions = {
    pushService,
    now: () => NOW,
    clinicAuth: {
      hashSessionToken: (value) => value,
      deleteActiveSession: async () => undefined,
      updateSessionLastAccess: async () => undefined,
      getActiveSessionByToken: async (value) =>
        value === "clinica" ? { clinicUserId: 5, expiresAt: new Date(NOW + 1000), lastAccess: new Date(NOW) } : null,
      getClinicUserById: async (id) => ({ id, clinicId: 8, username: "u", role: "clinic_staff" }),
    },
    particularAuth: {
      hashSessionToken: (value) => value,
      getParticularSessionByToken: async (value) => ({
        particularTokenId: Number(value.slice(1)),
        expiresAt: new Date(NOW + (value.startsWith("v") ? -1 : 1000)),
      }),
      getParticularTokenById: async (id) => accesses.find((access) => access.id === id),
    },
  };

  return { calls, options };
}

test("los avisos se activan y desactivan para el dueño de la sesión, no para el que diga el pedido", async (t) => {
  const { calls, options } = createPushHarness();
  const surfaces = [
    [clinicPushSubscriptionsRoutes, `${ENV.cookieName}=clinica`, { kind: "clinic", clinicUserId: 5 }],
    [particularPushSubscriptionsRoutes, `${ENV.particularCookieName}=p1`, { kind: "particular", particularTokenId: 1 }],
  ] as const;

  for (const [plugin, cookie, owner] of surfaces) {
    const app = await serve(t, plugin, options);
    const send = (method: "GET" | "POST" | "DELETE", payload?: object, headers: object = { cookie, origin: ORIGIN }) =>
      app.inject({ method, url: "/x", headers: { ...headers }, payload });

    for (const method of ["GET", "POST", "DELETE"] as const) {
      assert.equal((await send(method, method === "GET" ? undefined : SUBSCRIPTION, { origin: ORIGIN })).statusCode, 401);
    }
    assert.equal((await send("POST", SUBSCRIPTION, { cookie })).statusCode, 403);
    assert.equal((await send("DELETE", SUBSCRIPTION, { cookie, origin: "https://ajeno.example" })).statusCode, 403);
    assert.deepEqual(calls, []);

    assert.deepEqual((await send("GET")).json(), { success: true, publicKey: "clave" });
    const intruder = { ...SUBSCRIPTION, clinicUserId: 99, particularTokenId: 99, clinicId: 99 };
    assert.equal((await send("POST", intruder)).statusCode, 201);
    assert.equal((await send("DELETE", intruder)).statusCode, 200);
    assert.equal((await send("POST", { ...SUBSCRIPTION, endpoint: "https://127.0.0.1/x" })).statusCode, 400);
    assert.equal((await send("DELETE", {})).statusCode, 400);
    const status = (payload: object, origin = ORIGIN) =>
      app.inject({ method: "POST", url: "/x/status", headers: { cookie, origin }, payload });
    assert.equal((await status(SUBSCRIPTION, "https://ajeno.example")).statusCode, 403);
    assert.deepEqual((await status({})).json(), { success: true, isOn: false });
    assert.deepEqual((await status(intruder)).json(), { success: true, isOn: true });
    assert.deepEqual(calls.splice(0), [
      ["on", owner, SUBSCRIPTION.endpoint],
      ["off", owner, SUBSCRIPTION.endpoint],
      ["ask", owner, SUBSCRIPTION.endpoint],
    ]);
  }
});

test("un acceso particular vencido, revocado o inactivo no recibe avisos", async (t) => {
  const { calls, options } = createPushHarness();
  const app = await serve(t, particularPushSubscriptionsRoutes, options);

  for (const session of ["p2", "p3", "p4", "p9", "v1", "%"]) {
    const response = await app.inject({
      method: "POST",
      url: "/x",
      headers: { cookie: `${ENV.particularCookieName}=${session}`, origin: ORIGIN },
      payload: SUBSCRIPTION,
    });
    assert.equal(response.statusCode, 401, session);
  }
  assert.deepEqual(calls, []);
});

test("sin clave configurada los avisos no se ofrecen ni se aceptan", async (t) => {
  const { calls, options } = createPushHarness(null);
  const app = await serve(t, clinicPushSubscriptionsRoutes, options);
  const headers = { cookie: `${ENV.cookieName}=clinica`, origin: ORIGIN };

  assert.equal((await app.inject({ url: "/x", headers })).json().publicKey, null);
  assert.equal((await app.inject({ method: "POST", url: "/x", headers, payload: SUBSCRIPTION })).statusCode, 400);
  assert.deepEqual(calls, []);
});
