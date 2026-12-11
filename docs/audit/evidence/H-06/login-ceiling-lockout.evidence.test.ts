// Evidencia H-06: reproduce el fallo sobre la base 23d93210, anterior a H06-1.
// Sobre código posterior 8 casos fallan a propósito. No forma parte de `pnpm test`.
import test from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";

process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY = "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
process.env.DATABASE_URL = "postgresql://synthetic:synthetic@127.0.0.1:1/synthetic";
process.env.SUPABASE_DB_URL = process.env.DATABASE_URL;
process.env.PARTICULAR_TOKEN_TTL_DAYS = "90";

const { createMemoryRateLimitStore } = await import(
  "../../../../server/lib/rate-limit-store.ts"
);
const { LOGIN_RATE_LIMIT_WINDOW_MS, LOGIN_RATE_LIMIT_MAX_ATTEMPTS } =
  await import("../../../../server/lib/login-rate-limit.ts");
const { adminAuthNativeRoutes } = await import(
  "../../../../server/routes/admin-auth.fastify.ts"
);
const { clinicAuthNativeRoutes } = await import(
  "../../../../server/routes/auth.fastify.ts"
);
const { particularAuthNativeRoutes } = await import(
  "../../../../server/routes/particular-auth.fastify.ts"
);

const START = 1_800_000_000_000;
const WINDOW = LOGIN_RATE_LIMIT_WINDOW_MS;
const CEILING = 50;
const USERNAME = "synthetic-admin";
const EMAIL = "synthetic-admin@example.test";
const GOOD = "synthetic-good-password";
const BAD = "synthetic-bad-password";
const ADMIN = { id: 1, username: USERNAME, passwordHash: "synthetic-hash" };

type Store = ReturnType<typeof createMemoryRateLimitStore>;

async function build(store: Store = createMemoryRateLimitStore()) {
  const clock = { now: START };
  const seen = { passwordChecks: 0, surfaces: [] as string[] };

  const shared = {
    generateSessionToken: () => "synthetic-session",
    hashSessionToken: (value: string) => `h:${value}`,
    verifyPassword: async (password: string) => {
      seen.passwordChecks += 1;
      return { valid: password === GOOD, needsRehash: false };
    },
    writeAuditLog: async () => {},
    recordLoginFailedAttempt: async (input: { surface: string }) => {
      seen.surfaces.push(input.surface);
    },
    loginRateLimitStore: store,
    now: () => clock.now,
  };

  const app = Fastify();

  await app.register(adminAuthNativeRoutes, {
    prefix: "/api/admin/auth",
    ...shared,
    createAdminSession: async () => {},
    deleteAdminSession: async () => {},
    getAdminSessionByToken: async () => ({
      adminUserId: ADMIN.id,
      expiresAt: new Date(clock.now + 60 * 60 * 1000),
      lastAccess: new Date(clock.now),
    }),
    getAdminUserById: async () => ADMIN,
    getAdminUserByUsername: async (value: string) =>
      value === USERNAME ? ADMIN : null,
    updateAdminSessionLastAccess: async () => {},
  });

  await app.register(clinicAuthNativeRoutes, {
    prefix: "/api/auth",
    ...shared,
    createActiveSession: async () => {},
    deleteActiveSession: async () => {},
    getActiveSessionByToken: async () => null,
    getClinicUserById: async () => null,
    getClinicUserByUsername: async () => null,
    updateSessionLastAccess: async () => {},
    upsertClinicUser: async () => {},
    hashPassword: async () => "synthetic-hash",
    createAdminSession: async () => {},
    getAdminUserByUsername: async () => null,
    getAdminUserByIdentifier: async (value: string) =>
      value === USERNAME || value.toLowerCase() === EMAIL ? ADMIN : null,
    writeAdminAuditLog: async () => {},
    createParticularSession: async () => {},
    getParticularTokenByTokenHash: async () => null,
    updateParticularTokenLastLogin: async () => {},
  });

  await app.register(particularAuthNativeRoutes, {
    prefix: "/api/particular/auth",
    ...shared,
    createParticularSession: async () => {},
    deleteParticularSession: async () => {},
    getParticularSessionByToken: async () => null,
    getParticularTokenById: async () => null,
    getParticularTokenByTokenHash: async () => null,
    updateParticularSessionLastAccess: async () => {},
    updateParticularTokenLastLogin: async () => {},
    getClinicScopedReportById: async () => null,
    createSignedReportUrl: async (value: string) => value,
    createSignedReportDownloadUrl: async (value: string) => value,
  });

  // Sin Origin/Referer: igual que un cliente de línea de comandos.
  const post = async (url: string, payload: object, ip: string) =>
    (await app.inject({ method: "POST", url, payload, remoteAddress: ip }))
      .statusCode;

  const dedicated = (password: string, ip: string, username = USERNAME) =>
    post("/api/admin/auth/login", { username, password }, ip);
  const unified = (password: string, ip: string, identifier = USERNAME) =>
    post("/api/auth/login", { identifier, password }, ip);

  return { app, clock, seen, store, post, dedicated, unified };
}

const ip = (n: number) => `198.51.${Math.floor(n / 250)}.${(n % 250) + 1}`;
const ADMIN_IP = "203.0.113.10";
const ATTACKER_IP = "198.51.100.99";

async function spend(
  count: number,
  send: (index: number) => Promise<number>,
) {
  const statuses: number[] = [];
  for (let i = 0; i < count; i += 1) statuses.push(await send(i));
  return statuses;
}

test("constantes reales en uso", () => {
  assert.equal(LOGIN_RATE_LIMIT_MAX_ATTEMPTS, 10);
  assert.equal(WINDOW, 15 * 60 * 1000);
});

test("A/B/C: 49 y 50 se evalúan, 51 devuelve 429 sin evaluar contraseña", async () => {
  const h = await build();
  const first49 = await spend(49, (i) => h.dedicated(BAD, ip(i)));
  assert.deepEqual(new Set(first49), new Set([401]));
  assert.equal(await h.dedicated(BAD, ip(49)), 401);
  assert.equal(h.seen.passwordChecks, 50);
  assert.equal(await h.dedicated(BAD, ip(50)), 429);
  assert.equal(h.seen.passwordChecks, 50);
  await h.app.close();
});

test("UNA sola IP basta: 51 peticiones bloquean al admin desde otra IP", async () => {
  const h = await build();
  const statuses = await spend(51, () => h.dedicated(BAD, ATTACKER_IP));
  assert.equal(statuses.filter((s) => s === 401).length, 10);
  assert.equal(statuses.filter((s) => s === 429).length, 41);
  assert.equal(await h.dedicated(GOOD, ADMIN_IP), 429);
  await h.app.close();
});

test("D: contraseña correcta tras 50 fallos queda bloqueada sin evaluarse", async () => {
  const h = await build();
  await spend(50, (i) => h.dedicated(BAD, ip(i)));
  const checks = h.seen.passwordChecks;
  assert.equal(await h.dedicated(GOOD, ADMIN_IP), 429);
  assert.equal(h.seen.passwordChecks, checks);
  await h.app.close();
});

test("E: el login exitoso no reinicia el tope", async () => {
  const h = await build();
  await spend(49, (i) => h.dedicated(BAD, ip(i)));
  assert.equal(await h.dedicated(GOOD, ADMIN_IP), 200);
  assert.equal(await h.dedicated(GOOD, ADMIN_IP), 429);
  await h.app.close();
});

test("E2: los logins exitosos también consumen el cupo", async () => {
  const h = await build();
  const ok = await spend(CEILING, () => h.dedicated(GOOD, ADMIN_IP));
  assert.deepEqual(new Set(ok), new Set([200]));
  assert.equal(await h.dedicated(GOOD, ADMIN_IP), 429);
  await h.app.close();
});

test("F: ventana fija; lo bloqueado no la extiende y al vencer se reabre", async () => {
  const h = await build();
  await spend(51, () => h.dedicated(BAD, ATTACKER_IP));
  h.clock.now = START + WINDOW - 1;
  await spend(100, () => h.dedicated(BAD, ATTACKER_IP));
  assert.equal(await h.dedicated(GOOD, ADMIN_IP), 429);
  h.clock.now = START + WINDOW;
  assert.equal(await h.dedicated(GOOD, ADMIN_IP), 200);
  await spend(50, () => h.dedicated(BAD, ATTACKER_IP));
  assert.equal(await h.dedicated(GOOD, ADMIN_IP), 429);
  await h.app.close();
});

test("G: usuario y email son cupos distintos; el email sólo sirve en el unificado", async () => {
  const h = await build();
  await spend(51, () => h.dedicated(BAD, ATTACKER_IP));
  assert.equal(await h.dedicated(GOOD, ADMIN_IP, EMAIL), 401);
  assert.equal(await h.unified(GOOD, ADMIN_IP, USERNAME), 429);
  assert.equal(await h.unified(GOOD, ADMIN_IP, EMAIL), 200);
  await spend(50, () => h.unified(BAD, ATTACKER_IP, EMAIL));
  assert.equal(await h.unified(GOOD, ADMIN_IP, EMAIL), 429);
  await h.app.close();
});

test("G2: mayúsculas y espacios comparten el mismo cupo", async () => {
  const h = await build();
  await spend(51, (i) =>
    h.dedicated(BAD, ip(i), i % 2 ? "  SYNTHETIC-ADMIN " : USERNAME),
  );
  assert.equal(await h.dedicated(GOOD, ADMIN_IP), 429);
  await h.app.close();
});

test("G3: presupuesto de adivinación por cuenta = 100 (usuario + email)", async () => {
  const h = await build();
  await spend(80, (i) => h.unified(BAD, ip(i), USERNAME));
  await spend(80, (i) => h.unified(BAD, ip(100 + i), EMAIL));
  assert.equal(h.seen.passwordChecks, 100);
  await h.app.close();
});

test("H: mismo identificador desde IP distintas comparte el tope", async () => {
  const h = await build();
  for (let origin = 0; origin < 5; origin += 1) {
    const statuses = await spend(10, () => h.dedicated(BAD, ip(origin)));
    assert.deepEqual(new Set(statuses), new Set([401]));
  }
  assert.equal(await h.dedicated(GOOD, ip(6)), 429);
  await h.app.close();
});

test("I: identificadores distintos desde la misma IP no se afectan", async () => {
  const h = await build();
  await spend(60, () => h.dedicated(BAD, ATTACKER_IP, "synthetic-other"));
  assert.equal(await h.dedicated(GOOD, ATTACKER_IP), 200);
  await h.app.close();
});

const doors: Array<[string, string, object]> = [
  ["admin dedicado", "/api/admin/auth/login", { username: USERNAME, password: BAD }],
  ["unificado", "/api/auth/login", { identifier: USERNAME, password: BAD }],
  ["clínica legado", "/api/auth/login", { username: USERNAME, password: BAD }],
  ["particular", "/api/particular/auth/login", { token: USERNAME }],
];

for (const [name, url, payload] of doors) {
  test(`J: la puerta "${name}" agota el tope de ambos logins admin`, async () => {
    const h = await build();
    await spend(51, () => h.post(url, payload, ATTACKER_IP));
    assert.equal(await h.dedicated(GOOD, ADMIN_IP), 429);
    assert.equal(await h.unified(GOOD, ADMIN_IP), 429);
    await h.app.close();
  });
}

test("J2: el fallo contra el admin por el unificado se registra como clinic", async () => {
  const h = await build();
  await h.unified(BAD, ATTACKER_IP);
  assert.deepEqual(h.seen.surfaces, ["clinic"]);
  await h.app.close();
});

test("K: concurrencia con IP distintas deja pasar exactamente 50", async () => {
  const h = await build();
  const statuses = await Promise.all(
    Array.from({ length: 200 }, (_, i) => h.dedicated(BAD, ip(i))),
  );
  assert.equal(statuses.filter((s) => s === 401).length, 50);
  assert.equal(statuses.filter((s) => s === 429).length, 150);
  await h.app.close();
});

test("K2: dos instancias con store compartido comparten el bloqueo; store nuevo lo borra", async () => {
  const first = await build();
  const second = await build(first.store);
  await spend(51, () => first.dedicated(BAD, ATTACKER_IP));
  assert.equal(await second.dedicated(GOOD, ADMIN_IP), 429);
  const restarted = await build();
  assert.equal(await restarted.dedicated(GOOD, ADMIN_IP), 200);
  await Promise.all([first.app.close(), second.app.close(), restarted.app.close()]);
});

test("L: si admin y atacante comparten IP de salida, bastan 10 peticiones", async () => {
  const h = await build();
  await spend(10, () => h.dedicated(BAD, ATTACKER_IP));
  assert.equal(await h.dedicated(GOOD, ATTACKER_IP), 429);
  await h.app.close();
});

test("M: una sesión admin ya abierta no se ve afectada", async () => {
  const h = await build();
  await spend(51, () => h.dedicated(BAD, ATTACKER_IP));
  const response = await h.app.inject({
    method: "GET",
    url: "/api/admin/auth/me",
    headers: { cookie: "admin_session_id=synthetic-session" },
  });
  assert.equal(response.statusCode, 200);
  await h.app.close();
});
