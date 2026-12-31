import test from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";

process.env.NODE_ENV ??= "development";
process.env.SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY ??= "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-role-key";
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/postgres";
process.env.SUPABASE_DB_URL ??= process.env.DATABASE_URL;

const { createMemoryRateLimitStore } = await import(
  "../../../../server/lib/rate-limit-store.ts"
);
const { adminAuthNativeRoutes } = await import(
  "../../../../server/routes/admin-auth.fastify.ts"
);
const { clinicAuthNativeRoutes } = await import(
  "../../../../server/routes/auth.fastify.ts"
);
const { particularAuthNativeRoutes } = await import(
  "../../../../server/routes/particular-auth.fastify.ts"
);
const {
  buildLoginSourceKey,
  getLoginRateLimitKeyMetadata,
  hashLoginRateLimitIdentifier,
  hashLoginRateLimitIpAddress,
} = await import("../../../../server/lib/login-rate-limit.ts");

// H-06: el presupuesto de una cuenta no puede agotarse desde pocas IP, y un
// dispositivo administrativo conocido no depende del tope compartido.

const MAX = 10;
const CEILING = 50;
const WINDOW_MS = 15 * 60 * 1000;
const START = 1_800_000_000_000;
const USERNAME = "synthetic-admin";
const EMAIL = "synthetic-admin@example.test";
const CLINIC = "synthetic-clinic";
const TOKEN = "synthetic-particular-token";
const GOOD = "synthetic-good";
const BAD = "synthetic-bad";
const CLINIC_PASSWORD = "synthetic-clinic-pass";
const DEVICE_CEILING = MAX * 3;
const ADMIN_IP = "203.0.113.10";
const DEVICE_COOKIE = "admin_device_id";

const attackerIp = (n: number) => `198.51.100.${n + 1}`;

type Shared = {
  store: ReturnType<typeof createMemoryRateLimitStore>;
  clock: { now: number };
  admin: { id: number; username: string; passwordHash: string };
  clinicUsername: string;
};

function createShared(): Shared {
  return {
    store: createMemoryRateLimitStore(),
    clock: { now: START },
    admin: { id: 1, username: USERNAME, passwordHash: "synthetic-hash" },
    clinicUsername: CLINIC,
  };
}

async function build(shared: Shared = createShared()) {
  const seen = {
    passwordChecks: 0,
    adminPasswordChecks: 0,
    adminLookups: 0,
  };
  const byIdentifier = async (value: string) => {
    seen.adminLookups += 1;
    return value === USERNAME || value.toLowerCase() === EMAIL
      ? shared.admin
      : null;
  };
  const common = {
    generateSessionToken: () => "synthetic-session",
    hashSessionToken: (value: string) => `h:${value}`,
    verifyPassword: async (password: string, hash: string | null) => {
      seen.passwordChecks += 1;
      const expected = hash === "clinic-hash" ? CLINIC_PASSWORD : GOOD;
      if (hash !== "clinic-hash") seen.adminPasswordChecks += 1;
      return { valid: password === expected, needsRehash: false };
    },
    writeAuditLog: async () => {},
    recordLoginFailedAttempt: async () => {},
    loginRateLimitStore: shared.store,
    now: () => shared.clock.now,
  };
  const app = Fastify();

  await app.register(adminAuthNativeRoutes, {
    ...common,
    prefix: "/api/admin/auth",
    createAdminSession: async () => {},
    deleteAdminSession: async () => {},
    getAdminSessionByToken: async () => ({
      adminUserId: 1,
      expiresAt: new Date(START + 60 * 60 * 1000),
      lastAccess: new Date(START),
    }),
    getAdminUserForPasswordChange: async () => shared.admin,
    hashPassword: async () => "synthetic-hash-rotated",
    changeAdminPasswordAndRevokeOtherSessions: async (input: {
      passwordHash: string;
    }) => {
      shared.admin.passwordHash = input.passwordHash;
      return { revokedSessionCount: 0 };
    },
    getAdminUserById: async () => shared.admin,
    getAdminUserByUsername: async (value: string) => {
      seen.adminLookups += 1;
      return value === USERNAME ? shared.admin : null;
    },
    updateAdminSessionLastAccess: async () => {},
  });

  await app.register(clinicAuthNativeRoutes, {
    ...common,
    prefix: "/api/auth",
    createActiveSession: async () => {},
    deleteActiveSession: async () => {},
    getActiveSessionByToken: async () => null,
    getClinicUserById: async () => null,
    getClinicUserByUsername: async (value: string) =>
      value === shared.clinicUsername
        ? {
            id: 7,
            clinicId: 3,
            username: value,
            passwordHash: "clinic-hash",
            authProId: null,
            role: "clinic_owner",
          }
        : null,
    updateSessionLastAccess: async () => {},
    upsertClinicUser: async () => {},
    hashPassword: async () => "synthetic-hash",
    createAdminSession: async () => {},
    getAdminUserByUsername: async () => null,
    getAdminUserByIdentifier: byIdentifier,
    writeAdminAuditLog: async () => {},
    createParticularSession: async () => {},
    getParticularTokenByTokenHash: async () => null,
    updateParticularTokenLastLogin: async () => {},
  });

  await app.register(particularAuthNativeRoutes, {
    ...common,
    prefix: "/api/particular/auth",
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

  const post = (url: string, payload: object, ip: string, cookie?: string) =>
    app.inject({
      method: "POST",
      url,
      payload,
      remoteAddress: ip,
      headers: cookie ? { cookie } : {},
    });

  const dedicated = (password: string, ip: string, cookie?: string) =>
    post("/api/admin/auth/login", { username: USERNAME, password }, ip, cookie);
  const unified = (
    identifier: string,
    password: string,
    ip: string,
    cookie?: string,
  ) => post("/api/auth/login", { identifier, password }, ip, cookie);
  const clinic = (
    username: string,
    password: string,
    ip: string,
    cookie?: string,
  ) => post("/api/auth/login", { username, password }, ip, cookie);
  const changePassword = (cookie: string) =>
    post(
      "/api/admin/auth/change-password",
      { currentPassword: GOOD, newPassword: "synthetic-new-password" },
      ADMIN_IP,
      `admin_session_id=synthetic-session; ${cookie}`,
    );
  const particular = (token: string, ip: string) =>
    post("/api/particular/auth/login", { token }, ip);

  const accountDoors = (ip: string) => [
    () => dedicated(BAD, ip),
    () => unified(USERNAME, BAD, ip),
    () => clinic(USERNAME, BAD, ip),
  ];

  // Cada IP intenta MAX veces por cada una de las tres puertas.
  const flood = async (ips: number) => {
    for (let n = 0; n < ips; n += 1) {
      for (const door of accountDoors(attackerIp(n))) {
        for (let i = 0; i < MAX; i += 1) await door();
      }
    }
  };

  return {
    app,
    shared,
    seen,
    post,
    dedicated,
    unified,
    clinic,
    particular,
    changePassword,
    accountDoors,
    flood,
  };
}

type Response = { headers: Record<string, unknown>; statusCode: number };

function countStatus(statuses: number[], expected: number): number {
  return statuses.filter((status) => status === expected).length;
}

function cookiesOf(response: Response): string[] {
  const raw = response.headers["set-cookie"];
  if (Array.isArray(raw)) return raw.map(String);
  return raw ? [String(raw)] : [];
}

function deviceCookieOf(response: Response): string {
  const header = cookiesOf(response).find((value) =>
    value.startsWith(`${DEVICE_COOKIE}=`),
  );
  assert.ok(header, "falta la cookie de dispositivo");
  return header.split(";")[0];
}

async function trustDevice(h: Awaited<ReturnType<typeof build>>) {
  const response = await h.dedicated(GOOD, ADMIN_IP);
  assert.equal(response.statusCode, 200);
  return deviceCookieOf(response);
}

for (const ips of [1, 2, 3, 4]) {
  test(`${ips} IP alternando las tres puertas no bloquean al admin`, async () => {
    const h = await build();
    await h.flood(ips);
    assert.equal(h.seen.passwordChecks, ips * MAX);
    assert.equal((await h.dedicated(GOOD, ADMIN_IP)).statusCode, 200);
    await h.app.close();
  });
}

test("5 IP agotan el tope: un dispositivo nuevo queda fuera y uno conocido entra", async () => {
  const h = await build();
  const cookie = await trustDevice(h);
  await h.flood(5);
  assert.equal(h.seen.passwordChecks, CEILING);
  assert.equal((await h.dedicated(GOOD, ADMIN_IP)).statusCode, 429);
  assert.equal((await h.dedicated(GOOD, ADMIN_IP, cookie)).statusCode, 200);
  assert.equal(
    (await h.unified(USERNAME, GOOD, ADMIN_IP, cookie)).statusCode,
    200,
  );
  await h.app.close();
});

test("ataque concurrente desde 40 IP evalúa exactamente el tope y no bloquea al conocido", async () => {
  const h = await build();
  const cookie = await trustDevice(h);
  const responses = await Promise.all(
    Array.from({ length: 600 }, (_, i) =>
      h.accountDoors(attackerIp(i % 40))[i % 3](),
    ),
  );
  // El login que registró el dispositivo ya consumió una unidad del tope.
  const statuses = responses.map((response) => response.statusCode);
  assert.equal(countStatus(statuses, 401), CEILING - 1);
  assert.equal(countStatus(statuses, 429), 600 - (CEILING - 1));
  assert.equal((await h.dedicated(GOOD, ADMIN_IP, cookie)).statusCode, 200);
  await h.app.close();
});

test("ataque sostenido: el dispositivo conocido entra en cada ventana", async () => {
  const h = await build();
  const cookie = await trustDevice(h);
  for (let window = 0; window < 4; window += 1) {
    h.shared.clock.now = START + window * WINDOW_MS;
    await h.flood(8);
    assert.equal((await h.dedicated(GOOD, ADMIN_IP, cookie)).statusCode, 200);
  }
  await h.app.close();
});

test("la cookie de dispositivo vale para usuario y para email", async () => {
  const h = await build();
  const cookie = await trustDevice(h);
  for (let n = 0; n < 5; n += 1) {
    for (let i = 0; i < MAX; i += 1) {
      await h.unified(EMAIL, BAD, attackerIp(n));
      await h.unified(USERNAME, BAD, attackerIp(n));
    }
  }
  assert.equal((await h.unified(EMAIL, GOOD, ADMIN_IP)).statusCode, 429);
  assert.equal(
    (await h.unified(EMAIL, GOOD, ADMIN_IP, cookie)).statusCode,
    200,
  );
  assert.equal((await h.dedicated(GOOD, ADMIN_IP, cookie)).statusCode, 200);
  await h.app.close();
});

test("la cookie la emiten ambos caminos admin con atributos restrictivos", async () => {
  const h = await build();
  for (const response of [
    await h.dedicated(GOOD, ADMIN_IP),
    await h.unified(USERNAME, GOOD, ADMIN_IP),
  ]) {
    const header = cookiesOf(response).find((value) =>
      value.startsWith(`${DEVICE_COOKIE}=`),
    );
    assert.match(header ?? "", /; Path=\/api; HttpOnly; SameSite=Strict/);
    assert.match(header ?? "", /; Max-Age=2592000/);
    assert.ok(
      cookiesOf(response).some((value) => value.startsWith("admin_session_id=")),
    );
  }
  await h.app.close();
});

test("sin contraseña correcta la cookie no autentica; agotado su cupo rige el camino estricto", async () => {
  const h = await build();
  const cookie = await trustDevice(h);
  await h.flood(5);
  const before = h.seen.passwordChecks;
  const statuses: number[] = [];
  for (let i = 0; i < MAX * 3; i += 1) {
    statuses.push(
      (await h.dedicated(BAD, attackerIp(i), cookie)).statusCode,
    );
  }
  assert.equal(countStatus(statuses, 401), MAX);
  assert.equal(countStatus(statuses, 429), MAX * 2);
  assert.equal(h.seen.passwordChecks - before, MAX);
  await h.app.close();
});

test("agotar el cupo de dispositivo no deja peor al admin que no tener cookie", async () => {
  const h = await build();
  const cookie = await trustDevice(h);
  for (let i = 0; i < MAX; i += 1) {
    await h.dedicated(BAD, attackerIp(1), cookie);
  }
  assert.equal((await h.dedicated(GOOD, ADMIN_IP, cookie)).statusCode, 200);
  await h.app.close();
});

test("el login repetido conserva el identificador y no suma cupos", async () => {
  const h = await build();
  const first = await trustDevice(h);
  const again = await h.dedicated(GOOD, ADMIN_IP, first);
  const unified = await h.unified(USERNAME, GOOD, ADMIN_IP, first);
  const nonce = first.split(".")[2];
  for (const response of [again, unified]) {
    assert.equal(deviceCookieOf(response).split(".")[2], nonce);
  }
  await h.app.close();
});

test("muchas cookies válidas comparten un tope agregado por admin", async () => {
  const h = await build();
  const cookies: string[] = [];
  for (let i = 0; i < 6; i += 1) cookies.push(await trustDevice(h));
  await h.flood(5);
  const before = h.seen.passwordChecks;
  for (const cookie of cookies) {
    for (let i = 0; i < MAX; i += 1) {
      await h.dedicated(BAD, attackerIp(100), cookie);
    }
  }
  assert.equal(h.seen.passwordChecks - before, DEVICE_CEILING);
  await h.app.close();
});

test("identificador compartido: la cookie admin no impide el login de clínica", async () => {
  const h = await build({ ...createShared(), clinicUsername: USERNAME });
  const cookie = await trustDevice(h);
  for (let i = 0; i < MAX * 2; i += 1) {
    const response = await h.unified(
      USERNAME,
      CLINIC_PASSWORD,
      ADMIN_IP,
      cookie,
    );
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().role, "clinic");
  }
  assert.equal((await h.dedicated(GOOD, ADMIN_IP, cookie)).statusCode, 200);
  await h.app.close();
});

test("identificador compartido: un acierto de clínica no recarga el cupo del dispositivo", async () => {
  const h = await build({ ...createShared(), clinicUsername: USERNAME });
  const cookie = await trustDevice(h);
  const before = h.seen.adminPasswordChecks;
  for (let round = 0; round < 20; round += 1) {
    for (let i = 0; i < MAX - 1; i += 1) {
      await h.unified(USERNAME, BAD, ADMIN_IP, cookie);
    }
    await h.unified(USERNAME, CLINIC_PASSWORD, ADMIN_IP, cookie);
  }
  assert.ok(h.seen.adminPasswordChecks - before <= MAX + CEILING);
  await h.app.close();
});

test("cambiar la contraseña reemite la cookie del dispositivo conocido", async () => {
  const h = await build();
  const cookie = await trustDevice(h);
  await h.flood(5);
  const changed = await h.changePassword(cookie);
  assert.equal(changed.statusCode, 200);
  const renewed = deviceCookieOf(changed);
  assert.equal(renewed.split(".")[2], cookie.split(".")[2]);
  assert.equal((await h.dedicated(GOOD, ADMIN_IP, renewed)).statusCode, 200);
  assert.equal((await h.dedicated(GOOD, ADMIN_IP, cookie)).statusCode, 429);
  await h.app.close();
});

test("el logout conserva el reconocimiento y dos dispositivos son independientes", async () => {
  const h = await build();
  const first = await trustDevice(h);
  const second = await trustDevice(h);
  assert.notEqual(first, second);
  const logout = await h.post(
    "/api/admin/auth/logout",
    {},
    ADMIN_IP,
    `admin_session_id=synthetic-session; ${first}`,
  );
  assert.equal(logout.statusCode, 200);
  assert.equal(
    cookiesOf(logout).some((value) => value.startsWith(`${DEVICE_COOKIE}=`)),
    false,
  );
  await h.flood(5);
  for (const cookie of [first, second]) {
    assert.equal((await h.dedicated(GOOD, ADMIN_IP, cookie)).statusCode, 200);
  }
  await h.app.close();
});

test("con el store caído la cookie no evita el 503", async () => {
  const shared = createShared();
  const h = await build(shared);
  const cookie = await trustDevice(h);
  shared.store.consume = () => {
    throw new Error("synthetic store outage");
  };
  const before = h.seen.passwordChecks;
  assert.equal((await h.dedicated(GOOD, ADMIN_IP, cookie)).statusCode, 503);
  assert.equal(h.seen.passwordChecks, before);
  await h.app.close();
});

test("cookie falsa, alterada, vencida o previa a un cambio de contraseña no da cupo", async () => {
  const h = await build();
  const cookie = await trustDevice(h);
  await h.flood(5);

  const [version, expiresAt, nonce, mac] = cookie.split("=")[1].split(".");
  const rejected = [
    `${DEVICE_COOKIE}=basura`,
    `${DEVICE_COOKIE}=${version}.${expiresAt}.${nonce}x.${mac}`,
    `${DEVICE_COOKIE}=${version}.${Number(expiresAt) + 1}.${nonce}.${mac}`,
  ];
  const anonymous = await h.dedicated(GOOD, ADMIN_IP);
  for (const forged of rejected) {
    const response = await h.dedicated(GOOD, ADMIN_IP, forged);
    assert.equal(response.statusCode, 429, forged);
    assert.deepEqual(response.json(), anonymous.json());
  }

  h.shared.admin.passwordHash = "synthetic-rotated-hash";
  assert.equal((await h.dedicated(GOOD, ADMIN_IP, cookie)).statusCode, 429);
  h.shared.admin.passwordHash = "synthetic-hash";

  h.shared.clock.now = Number(expiresAt);
  await h.flood(5);
  assert.equal((await h.dedicated(GOOD, ADMIN_IP, cookie)).statusCode, 429);
  await h.app.close();
});

test("la cookie admin no cambia los cupos de clínica ni habilita otras cuentas", async () => {
  const h = await build();
  const cookie = await trustDevice(h);
  for (let n = 0; n < 5; n += 1) {
    for (let i = 0; i < MAX; i += 1) {
      await h.clinic(CLINIC, BAD, attackerIp(n));
    }
  }
  assert.equal(
    (await h.clinic(CLINIC, GOOD, ADMIN_IP, cookie)).statusCode,
    429,
  );
  assert.equal(
    (await h.unified(CLINIC, GOOD, ADMIN_IP, cookie)).statusCode,
    429,
  );
  await h.app.close();
});

test("clínica: una IP no suma cupo repartiendo entre sus dos puertas", async () => {
  const h = await build();
  for (let i = 0; i < MAX; i += 1) await h.clinic(CLINIC, BAD, attackerIp(0));
  assert.equal(
    (await h.unified(CLINIC, BAD, attackerIp(0))).statusCode,
    429,
  );
  assert.equal(
    (await h.clinic(CLINIC, CLINIC_PASSWORD, ADMIN_IP)).statusCode,
    200,
  );
  await h.app.close();
});

test("particular: una IP no suma cupo repartiendo entre sus dos puertas", async () => {
  const h = await build();
  for (let i = 0; i < MAX; i += 1) await h.particular(TOKEN, attackerIp(0));
  assert.equal(
    (await h.unified(TOKEN, TOKEN, attackerIp(0))).statusCode,
    429,
  );
  await h.app.close();
});

test("tras intentos fallidos el acierto reinicia los contadores propios de la IP", async () => {
  const h = await build();
  for (let round = 0; round < 3; round += 1) {
    for (let i = 0; i < MAX - 1; i += 1) await h.dedicated(BAD, ADMIN_IP);
    assert.equal((await h.dedicated(GOOD, ADMIN_IP)).statusCode, 200);
  }
  await h.app.close();
});

test("una cookie no emitida por el servidor no provoca lecturas de la base", async () => {
  const h = await build();
  const cookie = await trustDevice(h);
  await h.flood(5);
  const [version, expiresAt, nonce, mac] = cookie.split("=")[1].split(".");
  const forged = [
    `${DEVICE_COOKIE}=${version}.${expiresAt}.${nonce}.${"A".repeat(mac.length)}`,
    `${DEVICE_COOKIE}=${version}.${Number(expiresAt) + 1}.${nonce}.${mac}`,
  ];
  const before = h.seen.adminLookups;
  for (const value of forged) {
    assert.equal((await h.dedicated(GOOD, ADMIN_IP, value)).statusCode, 429);
    assert.equal(
      (await h.unified(USERNAME, GOOD, ADMIN_IP, value)).statusCode,
      429,
    );
  }
  assert.equal(h.seen.adminLookups, before);
  await h.app.close();
});

test("al vencer la ventana vuelve el cupo de un dispositivo nuevo", async () => {
  const h = await build();
  await h.flood(5);
  h.shared.clock.now = START + WINDOW_MS - 1;
  assert.equal((await h.dedicated(GOOD, ADMIN_IP)).statusCode, 429);
  h.shared.clock.now = START + WINDOW_MS;
  assert.equal((await h.dedicated(GOOD, ADMIN_IP)).statusCode, 200);
  await h.app.close();
});

test("dos instancias comparten contadores y aceptan la misma cookie; reiniciar el store no la invalida", async () => {
  const shared = createShared();
  const first = await build(shared);
  const second = await build(shared);
  const cookie = await trustDevice(first);
  await first.flood(5);
  assert.equal((await second.dedicated(GOOD, ADMIN_IP)).statusCode, 429);
  assert.equal(
    (await second.dedicated(GOOD, ADMIN_IP, cookie)).statusCode,
    200,
  );

  const restarted = await build({
    ...shared,
    store: createMemoryRateLimitStore(),
  });
  assert.equal(
    (await restarted.dedicated(GOOD, ADMIN_IP, cookie)).statusCode,
    200,
  );
  await Promise.all(
    [first, second, restarted].map((instance) => instance.app.close()),
  );
});

test("el contador por cuenta e IP persiste metadata para el reset operativo", () => {
  const metadata = getLoginRateLimitKeyMetadata(
    buildLoginSourceKey({
      identifier: " Synthetic:Admin ",
      ipAddress: "2001:db8::1",
      credentialSpace: "particular_token",
    }),
  );

  assert.deepEqual(metadata, {
    surface: "source",
    identifierHash: hashLoginRateLimitIdentifier("synthetic:admin"),
    ipHash: hashLoginRateLimitIpAddress("2001:db8::1"),
    keyVersion: "v2",
  });
});
