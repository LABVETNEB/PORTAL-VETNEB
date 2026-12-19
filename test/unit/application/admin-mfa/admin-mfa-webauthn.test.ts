import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";

import Fastify from "fastify";

process.env.NODE_ENV ??= "test";
process.env.SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY ??= "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-role-key";
process.env.SUPABASE_DB_URL ??= "postgres://test:test@127.0.0.1:5432/test";

const { createAdminMfaService } = await import(
  "../../../../server/features/admin-mfa/application/admin-mfa-service.ts"
);
const { adminMfaNativeRoutes } = await import(
  "../../../../server/routes/admin-mfa.fastify.ts"
);
const { adminAuthNativeRoutes } = await import(
  "../../../../server/routes/admin-auth.fastify.ts"
);
const { clinicAuthNativeRoutes } = await import(
  "../../../../server/routes/auth.fastify.ts"
);

type Repository = Parameters<typeof createAdminMfaService>[0]["repository"];

const ORIGIN = "http://localhost:3000";
const RP = { rpId: "localhost", origins: [ORIGIN] };
const ADMIN = { id: 7, username: "root", passwordHash: "hash", email: null };

// CBOR mínimo para un autenticador por software.
function cbor(value: unknown): Buffer {
  const head = (major: number, size: number) =>
    size < 24
      ? Buffer.from([(major << 5) | size])
      : size < 256
        ? Buffer.from([(major << 5) | 24, size])
        : Buffer.from([(major << 5) | 25, size >> 8, size & 0xff]);

  if (typeof value === "number") {
    return value >= 0 ? head(0, value) : head(1, -1 - value);
  }

  if (typeof value === "string") {
    return Buffer.concat([head(3, value.length), Buffer.from(value)]);
  }

  if (Buffer.isBuffer(value)) {
    return Buffer.concat([head(2, value.length), value]);
  }

  const entries = [...(value as Map<unknown, unknown>)];

  return Buffer.concat([
    head(5, entries.length),
    ...entries.flatMap(([key, item]) => [cbor(key), cbor(item)]),
  ]);
}

function softAuthenticator() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
  const jwk = publicKey.export({ format: "jwk" });
  const id = Buffer.from("soft-credential-1");
  const cose = cbor(
    new Map<number, unknown>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(jwk.x!, "base64url")],
      [-3, Buffer.from(jwk.y!, "base64url")],
    ]),
  );
  let counter = 0;

  function authData(rpId: string, flags: number, attested: Buffer[]) {
    const count = Buffer.alloc(4);
    count.writeUInt32BE((counter += 1));

    return Buffer.concat([
      createHash("sha256").update(rpId).digest(),
      Buffer.from([flags]),
      count,
      ...attested,
    ]);
  }

  const clientData = (type: string, challenge: string, origin: string) =>
    Buffer.from(JSON.stringify({ type, challenge, origin }));

  const envelope = (response: Record<string, string>) => ({
    id: id.toString("base64url"),
    rawId: id.toString("base64url"),
    type: "public-key",
    clientExtensionResults: {},
    response,
  });

  return {
    register(challenge: string, origin = ORIGIN) {
      const length = Buffer.from([0, id.length]);
      const data = authData(RP.rpId, 0x45, [
        Buffer.alloc(16),
        length,
        id,
        cose,
      ]);

      return envelope({
        clientDataJSON: clientData(
          "webauthn.create",
          challenge,
          origin,
        ).toString("base64url"),
        attestationObject: cbor(
          new Map<string, unknown>([
            ["fmt", "none"],
            ["attStmt", new Map()],
            ["authData", data],
          ]),
        ).toString("base64url"),
      });
    },
    assert(
      challenge: string,
      { origin = ORIGIN, rpId = RP.rpId, flags = 0x05 } = {},
    ) {
      const data = authData(rpId, flags, []);
      const client = clientData("webauthn.get", challenge, origin);
      const signature = sign(
        "sha256",
        Buffer.concat([data, createHash("sha256").update(client).digest()]),
        privateKey,
      );

      return envelope({
        authenticatorData: data.toString("base64url"),
        clientDataJSON: client.toString("base64url"),
        signature: signature.toString("base64url"),
      });
    },
  };
}

function memoryRepository() {
  const credentials: Array<Record<string, unknown>> = [];
  const challenges: Array<Record<string, any>> = [];

  const repository: Repository = {
    async listActiveCredentials(adminUserId) {
      return credentials.filter(
        (item) => item.adminUserId === adminUserId,
      ) as never;
    },
    async insertCredential(credential) {
      const id = credentials.length + 1;
      credentials.push({
        ...credential,
        id,
        createdAt: new Date(),
        lastUsedAt: null,
      });
      return id;
    },
    async markCredentialUsed(input) {
      credentials.find((item) => item.id === input.id)!.signCount =
        input.signCount;
    },
    async createChallengeWithinLimit(challenge, limit) {
      const recent = challenges.filter(
        (item) =>
          item.adminUserId === challenge.adminUserId &&
          item.createdAt >= limit.since,
      );
      if (recent.length >= limit.max) return false;
      challenges.push({
        ...challenge,
        id: challenges.length + 1,
        attempts: 0,
        consumedAt: null,
      });
      return true;
    },
    async findLiveChallenge(input) {
      return (
        (challenges.find(
          (item) =>
            item.tokenDigest === input.tokenDigest &&
            item.purpose === input.purpose &&
            !item.consumedAt &&
            item.expiresAt > input.now &&
            item.attempts < input.maxAttempts,
        ) as never) ?? null
      );
    },
    async registerChallengeAttempt(id, maxAttempts) {
      const item = challenges[id - 1];
      if (item.consumedAt || item.attempts >= maxAttempts) return false;
      item.attempts += 1;
      return true;
    },
    async consumeChallenge(id, consumedAt) {
      const item = challenges[id - 1];
      if (item.consumedAt) return false;
      item.consumedAt = consumedAt;
      return true;
    },
  };

  return { repository, credentials, challenges };
}

async function enrolled(now = Date.now()) {
  const store = memoryRepository();
  const service = createAdminMfaService({
    repository: store.repository,
    relyingParty: RP,
  });
  const authenticator = softAuthenticator();
  const started = await service.registrationOptions({
    adminUserId: ADMIN.id,
    username: ADMIN.username,
    sessionId: 1,
    now,
  });

  assert.ok(started);

  const registered = await service.verifyRegistration({
    token: started.token,
    adminUserId: ADMIN.id,
    sessionId: 1,
    response: authenticator.register(started.options.challenge) as never,
    label: "llave",
    now,
  });

  assert.ok(registered);

  return { ...store, service, authenticator };
}

async function openLogin(
  service: ReturnType<typeof createAdminMfaService>,
  now: number,
) {
  const start = await service.startLogin(ADMIN.id, now);
  assert.equal(start.status, "challenge");
  const token = (start as { token: string }).token;
  const challenge = await service.findLoginChallenge(token, now);
  assert.ok(challenge);

  return { token, challenge };
}

test("sin credencial no exige MFA; con credencial y sin RP falla cerrado", async () => {
  const empty = createAdminMfaService({
    repository: memoryRepository().repository,
    relyingParty: null,
  });
  assert.deepEqual(await empty.startLogin(ADMIN.id, Date.now()), {
    status: "not_required",
  });

  const { repository } = await enrolled();
  const unconfigured = createAdminMfaService({
    repository,
    relyingParty: null,
  });
  assert.deepEqual(await unconfigured.startLogin(ADMIN.id, Date.now()), {
    status: "unavailable",
  });
});

test("el desafío es de un solo uso, vence y rechaza origen, RP ID y falta de UV", async () => {
  const now = Date.now();
  const { service, authenticator } = await enrolled(now);
  const { token, challenge } = await openLogin(service, now);

  for (const override of [
    { origin: "https://atacante.example" },
    { rpId: "atacante.example" },
    { flags: 0x01 },
  ]) {
    assert.equal(
      await service.verifyLogin({
        challenge,
        response: authenticator.assert(challenge.challenge, override) as never,
        now,
      }),
      null,
    );
  }

  const response = authenticator.assert(challenge.challenge) as never;
  assert.ok(await service.verifyLogin({ challenge, response, now }));
  assert.equal(await service.verifyLogin({ challenge, response, now }), null);
  assert.equal(await service.findLoginChallenge(token, now), null);

  const second = await openLogin(service, now);
  assert.equal(
    await service.findLoginChallenge(second.token, now + 5 * 60 * 1000 + 1),
    null,
  );
});

test("se invalida tras 5 intentos y limita la creación de desafíos", async () => {
  const now = Date.now();
  const { service, authenticator } = await enrolled(now);
  const { token, challenge } = await openLogin(service, now);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    await service.verifyLogin({ challenge, response: undefined, now });
  }

  assert.equal(await service.findLoginChallenge(token, now), null);
  assert.equal(
    await service.verifyLogin({
      challenge,
      response: authenticator.assert(challenge.challenge) as never,
      now,
    }),
    null,
  );

  let status = "";
  for (let index = 0; index < 10; index += 1) {
    status = (await service.startLogin(ADMIN.id, now)).status;
  }
  assert.equal(status, "limited");
});

function loginDeps(sessions: Array<Record<string, unknown>>) {
  const never = async () => {
    throw new Error("no debía llamarse");
  };

  return {
    createAdminSession: async (input: Record<string, unknown>) => {
      sessions.push(input);
    },
    deleteAdminSession: never,
    getAdminSessionByToken: async () => null,
    getAdminUserById: async () => ADMIN,
    getAdminUserByUsername: async () => ADMIN,
    getAdminUserByIdentifier: async () => ADMIN,
    updateAdminSessionLastAccess: never,
    generateSessionToken: () => "session-token",
    hashSessionToken: (token: string) => `h:${token}`,
    verifyPassword: async (password: string) => ({
      valid: password === "correcta",
      needsRehash: false,
    }),
    writeAuditLog: async () => {},
    writeAdminAuditLog: async () => {},
    createActiveSession: never,
    deleteActiveSession: never,
    getActiveSessionByToken: never,
    getClinicUserById: never,
    getClinicUserByUsername: never,
    getClinicUserByIdentifier: never,
    updateSessionLastAccess: never,
    upsertClinicUser: never,
    hashPassword: never,
    createParticularSession: never,
    getParticularTokenByTokenHash: never,
    updateParticularTokenLastLogin: never,
    recordLoginFailedAttempt: async () => {},
  };
}

test("los dos logins no emiten admin_session_id cuando MFA es requerido", async () => {
  const { service } = await enrolled();
  const sessions: Array<Record<string, unknown>> = [];
  const app = Fastify();
  const options = { ...loginDeps(sessions), adminMfa: service };
  await app.register(adminAuthNativeRoutes, {
    prefix: "/api/admin/auth",
    ...options,
  } as never);
  await app.register(clinicAuthNativeRoutes, {
    prefix: "/api/auth",
    ...options,
  } as never);

  for (const [url, payload] of [
    ["/api/admin/auth/login", { username: "root", password: "correcta" }],
    ["/api/auth/login", { identifier: "root", password: "correcta" }],
  ] as const) {
    const response = await app.inject({
      method: "POST",
      url,
      headers: { origin: ORIGIN },
      payload,
    });
    const cookies = String(response.headers["set-cookie"]);

    assert.equal(response.statusCode, 200, url);
    assert.deepEqual(response.json(), { success: true, mfaRequired: true });
    assert.match(cookies, /^admin_mfa_challenge=/);
    assert.match(cookies, /SameSite=Strict/);
    assert.doesNotMatch(cookies, /admin_session_id|admin_device_id/);
  }

  assert.deepEqual(sessions, []);
  await app.close();
});

test("el segundo factor por HTTP crea la sesión marcada como verificada", async () => {
  const now = Date.now();
  const { service, authenticator } = await enrolled(now);
  const sessions: Array<Record<string, unknown>> = [];
  const app = Fastify();
  await app.register(adminMfaNativeRoutes, {
    prefix: "/api/admin/auth/mfa",
    ...loginDeps(sessions),
    adminMfa: service,
    now: () => now,
  } as never);
  const { token } = await openLogin(service, now);
  const headers = { origin: ORIGIN, cookie: `admin_mfa_challenge=${token}` };
  const url = "/api/admin/auth/mfa/login";

  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: `${url}/verify`,
        headers: { cookie: headers.cookie },
      })
    ).statusCode,
    403,
    "sin Origin",
  );

  const options = await app.inject({
    method: "POST",
    url: `${url}/options`,
    headers,
  });
  assert.equal(options.statusCode, 200);
  assert.equal(options.headers["cache-control"], "no-store");

  const verified = await app.inject({
    method: "POST",
    url: `${url}/verify`,
    headers,
    payload: {
      response: authenticator.assert(options.json().options.challenge),
    },
  });

  assert.equal(verified.statusCode, 200, verified.body);
  assert.match(String(verified.headers["set-cookie"]), /admin_session_id=/);
  assert.ok(sessions.at(0));
  assert.deepEqual(sessions[0].mfaVerifiedAt, new Date(now));
  assert.equal(sessions[0].mfaCredentialId, 1);
  await app.close();
});

test("logins simultáneos no superan el cupo de desafíos", async () => {
  const now = Date.now();
  const { service } = await enrolled(now);

  const starts = await Promise.all(
    Array.from({ length: 15 }, () => service.startLogin(ADMIN.id, now)),
  );

  // El enrolamiento ya consumió un lugar de la ventana.
  assert.deepEqual(
    starts.map((start) => start.status).sort(),
    [...Array(9).fill("challenge"), ...Array(6).fill("limited")],
  );
});
