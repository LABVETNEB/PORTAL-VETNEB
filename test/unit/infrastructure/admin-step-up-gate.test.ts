import assert from "node:assert/strict";
import test from "node:test";

process.env.NODE_ENV ??= "development";
process.env.SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY ??= "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-role-key";
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/postgres";
process.env.SUPABASE_DB_URL ??= process.env.DATABASE_URL;

const { ENV } = await import("../../../server/lib/env.ts");
const { createAdminStepUpGate, isStepUpProtectedRequest, STEP_UP_REQUIRED_CODE } =
  await import("../../../server/lib/admin-step-up-gate.ts");

const { createFastifyApp } = await import("../../../server/fastify-app.ts");

type AdminStepUpGateDeps = Parameters<typeof createAdminStepUpGate>[0];

const COOKIE = `${ENV.adminCookieName}=tok`;

function run(
  overrides: Partial<AdminStepUpGateDeps> = {},
  request: { method?: string; route?: string; cookie?: string } = {},
) {
  const sent: Array<{ status: number; body: Record<string, unknown> }> = [];
  let status = 0;
  const reply = {
    code(value: number) {
      status = value;
      return reply;
    },
    send(body: Record<string, unknown>) {
      sent.push({ status, body });
      return reply;
    },
  };
  const calls: string[] = [];
  const gate = createAdminStepUpGate({
    getAdminSessionByToken: async (hash) => {
      calls.push(`session:${hash}`);
      return { adminUserId: 7, mfaVerifiedAt: null };
    },
    hashSessionToken: (token) => `h:${token}`,
    requirement: async () => {
      calls.push("requirement");
      return "required";
    },
    now: () => 0,
    ...overrides,
  });

  return {
    sent,
    calls,
    result: gate(
      {
        method: request.method ?? "DELETE",
        url: "/api/admin/clinics/3",
        routeOptions: { url: request.route ?? "/api/admin/clinics/:clinicId" },
        id: "req",
        headers: { cookie: request.cookie ?? COOKIE },
      } as never,
      reply as never,
    ),
  };
}

test("sólo las acciones destructivas declaradas pasan por el gate", () => {
  const protectedCases: Array<[string, string]> = [
    ["DELETE", "/api/admin/clinics/3"],
    ["DELETE", "/api/admin/clinics/:clinicId/"],
    ["PATCH", "/api/admin/users-roles/clinic/9/role"],
    ["PATCH", "/api/admin/users-roles/clinic/9/credentials"],
    ["POST", "/api/admin/sessions/clinic/12/revoke"],
  ];
  const openCases: Array<[string, string]> = [
    ["GET", "/api/admin/clinics/3"],
    ["PATCH", "/api/admin/clinics/3"],
    ["POST", "/api/admin/clinics"],
    ["GET", "/api/admin/sessions"],
    ["DELETE", "/api/admin/clinics/3/extra"],
    ["POST", "/api/admin/auth/mfa/step-up/options"],
  ];

  assert.deepEqual(
    protectedCases.map(([method, url]) => isStepUpProtectedRequest(method, url)),
    [true, true, true, true, true],
  );
  assert.deepEqual(
    openCases.map(([method, url]) => isStepUpProtectedRequest(method, url)),
    [false, false, false, false, false, false],
  );
});

test("exige reconfirmar cuando el requisito no se cumple", async () => {
  const { sent, calls, result } = run();

  await result;
  assert.deepEqual(calls, ["session:h:tok", "requirement"]);
  assert.equal(sent[0].status, 403);
  assert.equal(sent[0].body.code, STEP_UP_REQUIRED_CODE);
});

test("deja pasar si el requisito se cumple, no hay sesión o la ruta no es sensible", async () => {
  const satisfied = run({ requirement: async () => "satisfied" });
  await satisfied.result;
  assert.deepEqual(satisfied.sent, []);

  const anonymous = run({}, { cookie: "otra=1" });
  await anonymous.result;
  assert.deepEqual(anonymous.calls, []);
  assert.deepEqual(anonymous.sent, []);

  const unknown = run({ getAdminSessionByToken: async () => null });
  await unknown.result;
  assert.deepEqual(unknown.sent, []);

  const open = run({}, { method: "GET" });
  await open.result;
  assert.deepEqual(open.calls, []);
});

test("si no puede decidir, falla cerrado sin filtrar el motivo", async () => {
  const { sent, result } = run({
    requirement: async () => {
      throw new Error("connection refused postgres://secreto");
    },
  });

  await result;
  assert.equal(sent[0].status, 503);
  assert.equal(JSON.stringify(sent[0].body).includes("secreto"), false);
});

test("el gate cubre la ruta resuelta aunque la dirección llegue codificada", async () => {
  let gateRuns = 0;
  const app = await createFastifyApp({
    adminStepUpGate: {
      getAdminSessionByToken: async () => {
        gateRuns += 1;
        return { adminUserId: 7, mfaVerifiedAt: null };
      },
      hashSessionToken: (token) => `h:${token}`,
      requirement: async () => "required",
      now: () => 0,
    },
  });
  // Marca las peticiones que superan el gate sin ejecutar el handler real.
  app.addHook("preHandler", async (_request, reply) =>
    reply.code(299).send({ reached: true }),
  );

  const inject = async (method: string, url: string) => {
    gateRuns = 0;
    const response = await app.inject({
      method: method as "POST",
      url,
      headers: {
        cookie: COOKIE,
        origin: ENV.corsOrigins[0] ?? "http://localhost:3000",
      },
      payload: {},
    });

    return { url, status: response.statusCode, gateRuns };
  };
  const encode = (url: string, index: number) =>
    `${url.slice(0, index)}%${url.charCodeAt(index).toString(16)}${url.slice(index + 1)}`;

  try {
    for (const [method, url] of [
      ["DELETE", "/api/admin/clinics/3"],
      ["PATCH", "/api/admin/users-roles/clinic/9/role"],
      ["PATCH", "/api/admin/users-roles/clinic/9/credentials"],
      ["POST", "/api/admin/sessions/clinic/12/revoke"],
      ["POST", "/api/admin/users-roles/admin/3/disable"],
      ["POST", "/api/admin/users-roles/admin/3/enable"],
      ["POST", "/api/admin/users-roles/clinic/3/disable"],
      ["POST", "/api/admin/users-roles/clinic/3/enable"],
      ["POST", "/api/admin/clinics/3/disable"],
      ["POST", "/api/admin/clinics/3/enable"],
    ]) {
      const variants = [
        url,
        `${url}?x=1`,
        encode(url, "/api/admin/".length),
        encode(url, url.length - 1),
      ];

      for (const variant of variants) {
        assert.deepEqual(await inject(method, variant), {
          url: variant,
          status: 403,
          gateRuns: 1,
        });
      }
    }

    // Una ruta admin no declarada sigue sin pasar por el gate.
    assert.deepEqual(await inject("PATCH", "/api/admin/clinics/3"), {
      url: "/api/admin/clinics/3",
      status: 299,
      gateRuns: 0,
    });
  } finally {
    await app.close();
  }
});
