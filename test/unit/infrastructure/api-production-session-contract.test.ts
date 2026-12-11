import assert from "node:assert/strict";
import { test } from "node:test";
import { readSourceFile as readRepoFile } from "../../helpers/tracked-source-files.ts";

test("production browser API contract keeps calls same-origin with credentials", () => {
  const apiClient = readRepoFile("frontend/src/lib/api.ts");

  assert.match(
    apiClient,
    /const\s+SAME_ORIGIN_API_BASE_URL\s*=\s*["']["']/,
    "browser API base must remain same-origin so /api/* can be served by the deployed frontend host",
  );

  assert.match(
    apiClient,
    /if\s*\(\s*isBrowserRuntime\s*\)\s*\{\s*return\s+SAME_ORIGIN_API_BASE_URL;\s*\}/s,
    "browser runtime must return the same-origin API base before using NEXT_PUBLIC_API_URL directly",
  );

  assert.match(
    apiClient,
    /credentials:\s*options\.credentials\s*\?\?\s*["']include["']/,
    "apiFetch must default to credentials include so session cookies are sent",
  );

  for (const requiredPath of [
    "/api/auth/login",
    "/api/auth/me",
    "/api/auth/logout",
    "/api/particular/auth/login",
    "/api/particular/auth/me",
    "/api/contact",
    "/api/admin/clinics",
    "/api/clinic/profile",
    "/api/particular-tokens",
    "/api/admin/particular-tokens",
  ]) {
    assert.ok(
      apiClient.includes(requiredPath),
      `frontend API client must keep critical route ${requiredPath}`,
    );
  }
});

test("next production rewrite contract proxies same-origin /api routes to configured backend", () => {
  const nextConfig = readRepoFile("frontend/next.config.ts");

  assert.match(
    nextConfig,
    /process\.env\.NEXT_PUBLIC_API_URL/,
    "Next rewrites must be driven by NEXT_PUBLIC_API_URL",
  );

  assert.match(
    nextConfig,
    /replace\(\s*\/\\\/\+\$\/\s*,\s*["']["']\s*\)/,
    "NEXT_PUBLIC_API_URL must be normalized by trimming trailing slashes",
  );

  assert.match(
    nextConfig,
    /async\s+rewrites\s*\(\s*\)/,
    "Next config must expose async rewrites()",
  );

  assert.match(
    nextConfig,
    /source:\s*["']\/api\/:path\*["']/,
    "Next config must rewrite same-origin /api/:path* requests",
  );

  assert.match(
    nextConfig,
    /destination:\s*`?\$\{?apiUrl\}?\/api\/:path\*`?/,
    "Next config must forward /api/:path* to the configured backend API URL",
  );

  assert.doesNotMatch(
    nextConfig,
    /destination:\s*["']https:\/\/api\.vetneb\.com\.ar\/api\/:path\*["']/,
    "backend API URL must not be hardcoded; deploy config must provide NEXT_PUBLIC_API_URL",
  );
});

test("backend production CORS and session cookie env contract stays credential-safe", () => {
  const env = readRepoFile("server/lib/env.ts");

  assert.match(
    env,
    /CORS_ORIGIN:\s*z\.preprocess/,
    "backend must expose CORS_ORIGIN env parsing",
  );

  assert.match(
    env,
    /nodeEnv\s*===\s*["']production["']\s*&&\s*configuredCorsOrigins\.length\s*===\s*0/s,
    "production backend must fail fast when CORS_ORIGIN is missing",
  );

  assert.match(
    env,
    /corsOrigins\s*=\s*[\s\S]*nodeEnv\s*===\s*["']production["']\s*\?\s*configuredCorsOrigins/s,
    "production CORS origins must come from configured CORS_ORIGIN",
  );

  assert.match(
    env,
    /cookieSecure:\s*nodeEnv\s*===\s*["']production["']/,
    "production cookies must remain Secure",
  );

  assert.match(
    env,
    /cookieSameSite:\s*["']lax["'],/,
    "production cookies must remain SameSite=Lax",
  );

  // A04 R2: the names moved to the fixed shared contract consumed by env.ts.
  const sharedContract = readRepoFile("shared/session-cookie-names.ts");

  for (const cookieName of [
    "app_session_id",
    "admin_session_id",
    "particular_session_id",
  ]) {
    assert.ok(
      sharedContract.includes(cookieName),
      `session cookie name ${cookieName} must remain part of the production contract`,
    );
  }
  assert.ok(
    env.includes('from "../../shared/session-cookie-names.ts"'),
    "env must consume the shared session cookie contract",
  );
});

test("critical backend routes keep credentialed CORS preflight coverage", () => {
  const routeFiles = [
    "server/routes/auth.fastify.ts",
    "server/routes/admin-auth.fastify.ts",
    "server/routes/particular-auth.fastify.ts",
    "server/routes/contact.fastify.ts",
    "server/routes/admin-clinics.fastify.ts",
    "server/routes/clinic-public-profile.fastify.ts",
    "server/routes/particular-tokens.fastify.ts",
    "server/routes/admin-particular-tokens.fastify.ts",
    "server/routes/report-access-tokens.fastify.ts",
    "server/routes/admin-report-access-tokens.fastify.ts",
  ];

  for (const file of routeFiles) {
    const source = readRepoFile(file);

    assert.match(
      source,
      /function\s+applyCorsHeaders|const\s+applyCorsHeaders/,
      `${file} must keep explicit CORS header application`,
    );

    assert.match(
      source,
      /access-control-allow-origin/,
      `${file} must emit Access-Control-Allow-Origin`,
    );

    assert.match(
      source,
      /access-control-allow-credentials["']?\s*,\s*["']true["']/,
      `${file} must allow credentialed CORS`,
    );

    assert.match(
      source,
      /app\.options\(/,
      `${file} must keep OPTIONS preflight handlers`,
    );

    assert.match(
      source,
      /enforceTrustedOrigin/,
      `${file} must keep trusted-origin protection for mutating requests`,
    );
  }
});

// Atributos reales de cookie: node --test aísla cada archivo en su proceso y ENV se deriva en producción.
process.env.NODE_ENV = "production";
process.env.CORS_ORIGIN = "https://vetneb.com.ar";
process.env.PUBLIC_SITE_URL = "https://vetneb.com.ar";
process.env.CLIENT_IP_SIGNING_SECRET ??= "test-client-ip-signing-secret-0123456789";
process.env.PARTICULAR_TOKEN_TTL_DAYS ??= "90";
process.env.SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY ??= "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-role-key";
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/postgres";
process.env.SUPABASE_DB_URL ??= process.env.DATABASE_URL;

const { default: Fastify } = await import("fastify");
const { ENV } = await import("../../../server/lib/env.ts");
const { createMemoryRateLimitStore } = await import("../../../server/lib/rate-limit-store.ts");
const { adminAuthNativeRoutes } = await import("../../../server/routes/admin-auth.fastify.ts");
const { clinicAuthNativeRoutes } = await import("../../../server/routes/auth.fastify.ts");
const { particularAuthNativeRoutes } = await import("../../../server/routes/particular-auth.fastify.ts");

const ORIGIN = "https://vetneb.com.ar";
const noop = async () => {};
const validPassword = async () => ({ valid: true, needsRehash: false });

const adminUser = { id: 1, username: "admin-synthetic", passwordHash: "stored-hash" };
const clinicUser = {
  id: 10,
  clinicId: 3,
  username: "clinic-synthetic",
  passwordHash: "stored-hash",
  authProId: null,
  role: "clinic_owner",
};
const particularToken = {
  id: 7,
  clinicId: 3,
  reportId: null,
  tokenLast4: "ABCD",
  tutorLastName: "Synthetic",
  petName: "Synthetic",
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date(),
  expiresAt: null,
  revokedAt: null,
};

const liveSession = () => ({ expiresAt: new Date(Date.now() + 3_600_000), lastAccess: new Date() });

const shared = () => ({
  loginRateLimitStore: createMemoryRateLimitStore(),
  generateSessionToken: () => "synthetic-session",
  hashSessionToken: (token: string) => `hash:${token}`,
  recordLoginFailedAttempt: noop,
  writeAuditLog: noop,
});

async function buildApp() {
  const app = Fastify();

  await app.register(adminAuthNativeRoutes as any, {
    ...shared(),
    prefix: "/api/admin/auth",
    createAdminSession: noop,
    deleteAdminSession: noop,
    getAdminSessionByToken: async () => ({ adminUserId: adminUser.id, ...liveSession() }),
    getAdminUserById: async () => adminUser,
    getAdminUserByUsername: async () => adminUser,
    updateAdminSessionLastAccess: noop,
    verifyPassword: validPassword,
  });

  await app.register(clinicAuthNativeRoutes as any, {
    ...shared(),
    prefix: "/api/auth",
    createActiveSession: noop,
    deleteActiveSession: noop,
    getActiveSessionByToken: async () => ({ clinicUserId: clinicUser.id, ...liveSession() }),
    getClinicUserById: async () => clinicUser,
    getClinicUserByUsername: async (value: string) =>
      value === clinicUser.username ? clinicUser : null,
    getClinicUserByIdentifier: async (value: string) =>
      value === clinicUser.username ? clinicUser : null,
    updateSessionLastAccess: noop,
    upsertClinicUser: noop,
    hashPassword: async () => "rehash",
    verifyPassword: validPassword,
    createAdminSession: noop,
    getAdminUserByUsername: async (value: string) =>
      value === adminUser.username ? adminUser : null,
    writeAdminAuditLog: noop,
    createParticularSession: noop,
    getParticularTokenByTokenHash: async (hash: string) =>
      hash === "hash:SYNTHETIC-TOKEN" ? particularToken : null,
    updateParticularTokenLastLogin: noop,
  });

  await app.register(particularAuthNativeRoutes as any, {
    ...shared(),
    prefix: "/api/particular/auth",
    createParticularSession: noop,
    deleteParticularSession: noop,
    getParticularSessionByToken: async () => ({ particularTokenId: particularToken.id, ...liveSession() }),
    getParticularTokenById: async () => particularToken,
    getParticularTokenByTokenHash: async () => particularToken,
    updateParticularSessionLastAccess: noop,
    updateParticularTokenLastLogin: noop,
    getReportById: async () => null,
  });

  return app;
}

function setCookies(response: { headers: Record<string, unknown> }): string[] {
  const raw = response.headers["set-cookie"];
  return Array.isArray(raw) ? raw.map(String) : typeof raw === "string" ? [raw] : [];
}

function assertProductionCookie(
  response: { statusCode: number; headers: Record<string, unknown>; body: string },
  name: string,
  { adminDevice = false } = {},
) {
  assert.equal(response.statusCode, 200, response.body);
  const cookies = setCookies(response);
  assert.deepEqual(
    cookies.map((cookie) => cookie.split("=")[0]),
    adminDevice ? [name, "admin_device_id"] : [name],
    "exactly one session Set-Cookie, for this surface",
  );

  // H-06: sólo el login admin agrega la cookie de dispositivo, que no es sesión.
  if (adminDevice) {
    const device = cookies[1].split(";").map((part) => part.trim());
    for (const attribute of ["Path=/api", "HttpOnly", "SameSite=Strict", "Secure"]) {
      assert.ok(device.includes(attribute), cookies[1]);
    }
    assert.equal(device.some((part) => part.startsWith("Domain=")), false);
  }

  const [pair, ...attributes] = cookies[0].split(";").map((part) => part.trim());
  assert.ok(pair.startsWith(`${name}=`), pair);
  // Los valores de SameSite no distinguen mayúsculas (RFC 6265bis); el serializador emite "lax".
  assert.ok(attributes.some((part) => /^SameSite=lax$/i.test(part)), cookies[0]);
  assert.ok(attributes.includes("Secure"), cookies[0]);
  assert.ok(attributes.includes("HttpOnly"), cookies[0]);
  assert.ok(attributes.includes("Path=/"), cookies[0]);
  assert.equal(attributes.some((part) => part.startsWith("Domain=")), false);
  assert.equal(attributes.some((part) => /^SameSite=(none|strict)$/i.test(part)), false);
}

const surfaces = [
  {
    surface: "admin",
    cookie: () => ENV.adminCookieName,
    login: "/api/admin/auth/login",
    payload: { username: adminUser.username, password: "synthetic" },
    logout: "/api/admin/auth/logout",
  },
  {
    surface: "clinic",
    cookie: () => ENV.cookieName,
    login: "/api/auth/login",
    payload: { username: clinicUser.username, password: "synthetic" },
    logout: "/api/auth/logout",
  },
  {
    surface: "particular",
    cookie: () => ENV.particularCookieName,
    login: "/api/particular/auth/login",
    payload: { token: "SYNTHETIC-TOKEN" },
    logout: "/api/particular/auth/logout",
  },
] as const;

test("producción deriva SameSite=Lax y Secure", () => {
  assert.equal(ENV.nodeEnv, "production");
  assert.equal(ENV.cookieSameSite, "lax");
  assert.equal(ENV.cookieSecure, true);
});

for (const item of surfaces) {
  test(`${item.surface}: login y logout emiten la cookie endurecida`, async () => {
    const app = await buildApp();

    try {
      const login = await app.inject({
        method: "POST",
        url: item.login,
        headers: { origin: ORIGIN },
        payload: item.payload,
      });
      assertProductionCookie(login, item.cookie(), {
        adminDevice: item.surface === "admin",
      });

      const logout = await app.inject({
        method: "POST",
        url: item.logout,
        headers: { origin: ORIGIN, cookie: `${item.cookie()}=synthetic-session` },
      });
      assertProductionCookie(logout, item.cookie());
      assert.ok(setCookies(logout)[0].includes("Max-Age=0"));
    } finally {
      await app.close();
    }
  });
}

const unified = [
  { surface: "admin", cookie: () => ENV.adminCookieName, identifier: adminUser.username, password: "synthetic" },
  { surface: "clinic", cookie: () => ENV.cookieName, identifier: clinicUser.username, password: "synthetic" },
  { surface: "particular", cookie: () => ENV.particularCookieName, identifier: "SYNTHETIC-TOKEN", password: "SYNTHETIC-TOKEN" },
] as const;

for (const item of unified) {
  test(`login unificado ${item.surface}: una sola sesión, la de su superficie`, async () => {
    const app = await buildApp();

    try {
      const response = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        headers: { origin: ORIGIN },
        payload: { identifier: item.identifier, password: item.password },
      });
      assertProductionCookie(response, item.cookie(), {
        adminDevice: item.surface === "admin",
      });
    } finally {
      await app.close();
    }
  });
}

test("método inseguro con cookie y origen ajeno sigue bloqueado", async () => {
  const app = await buildApp();

  try {
    for (const item of surfaces) {
      const response = await app.inject({
        method: "POST",
        url: item.logout,
        headers: { origin: "https://evil.example", cookie: `${item.cookie()}=synthetic-session` },
      });
      assert.equal(response.statusCode, 403, item.surface);
      assert.equal(response.headers["access-control-allow-origin"], undefined);
      assert.deepEqual(setCookies(response), []);
    }
  } finally {
    await app.close();
  }
});
