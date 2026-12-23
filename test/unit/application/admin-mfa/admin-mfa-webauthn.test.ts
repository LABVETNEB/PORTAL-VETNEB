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

function softAuthenticator(credentialName = "soft-credential-1") {
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
  const jwk = publicKey.export({ format: "jwk" });
  const id = Buffer.from(credentialName);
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
  const credentials: Array<Record<string, any>> = [];
  const codes: Array<Record<string, any>> = [];
  const challenges: Array<Record<string, any>> = [];

  const repository: Repository = {
    async listActiveCredentials(adminUserId) {
      return credentials.filter(
        (item) => item.adminUserId === adminUserId && !item.revokedAt,
      ) as never;
    },
    async countUnusedRecoveryCodes(adminUserId) {
      return codes.filter(
        (item) => item.adminUserId === adminUserId && !item.usedAt,
      ).length;
    },
    async replaceRecoveryCodes(input) {
      for (const item of codes) {
        if (item.adminUserId === input.adminUserId) item.usedAt ??= input.now;
      }
      for (const digest of input.digests) {
        codes.push({ adminUserId: input.adminUserId, digest, usedAt: null });
      }
    },
    async consumeRecoveryCode(adminUserId, digest) {
      const item = codes.find(
        (candidate) =>
          candidate.adminUserId === adminUserId &&
          candidate.digest === digest &&
          !candidate.usedAt,
      );
      if (!item) return false;
      item.usedAt = new Date();
      return true;
    },
    async revokeCredential(input) {
      const active = credentials.filter(
        (item) => item.adminUserId === input.adminUserId && !item.revokedAt,
      );
      const target = active.find((item) => item.id === input.credentialRowId);
      if (!target) return "not_found";
      if (active.length < 2) return "last_credential";
      target.revokedAt = input.now;
      return "revoked";
    },
    async completeRecovery(input) {
      for (const item of credentials) {
        if (item.adminUserId === input.adminUserId) item.revokedAt ??= input.now;
      }
      const id = credentials.length + 1;
      credentials.push({ ...input.credential, id, revokedAt: null });
      for (const item of codes) {
        if (item.adminUserId === input.adminUserId) item.usedAt ??= input.now;
      }
      for (const digest of input.digests) {
        codes.push({ adminUserId: input.adminUserId, digest, usedAt: null });
      }
      return id;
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

  return { repository, credentials, challenges, codes };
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

function loginDeps(
  sessions: Array<Record<string, unknown>>,
  createSession?: () => Promise<unknown>,
) {
  const never = async () => {
    throw new Error("no debía llamarse");
  };

  return {
    createAdminSession: async (input: Record<string, unknown>) => {
      if (createSession) {
        return createSession();
      }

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

async function addSecondCredential(
  context: Awaited<ReturnType<typeof enrolled>>,
  now: number,
) {
  const second = softAuthenticator("soft-credential-2");
  const started = await context.service.registrationOptions({
    adminUserId: ADMIN.id,
    username: ADMIN.username,
    sessionId: 1,
    now,
  });
  assert.ok(started);
  const registered = await context.service.verifyRegistration({
    token: started.token,
    adminUserId: ADMIN.id,
    sessionId: 1,
    response: second.register(started.options.challenge) as never,
    label: "respaldo",
    now,
  });
  assert.ok(registered);

  return { second, registered };
}

test("los códigos de recuperación salen con el segundo autenticador y valen una sola vez", async () => {
  const now = Date.now();
  const context = await enrolled(now);

  assert.equal(await context.service.issueInitialRecoveryCodes(ADMIN.id, now), null);

  await addSecondCredential(context, now);
  const codes = await context.service.issueInitialRecoveryCodes(ADMIN.id, now);

  assert.ok(codes);
  assert.deepEqual(codes.map((code) => code.length), Array(10).fill(39));
  assert.equal(
    await context.service.issueInitialRecoveryCodes(ADMIN.id, now),
    null,
    "no reemite mientras haya códigos vigentes",
  );
  assert.ok(
    context.codes.every((item) => !JSON.stringify(item).includes(codes[0])),
    "sólo se guarda el digest",
  );

  const first = await openLogin(context.service, now);
  const spent = await Promise.all([
    context.service.startRecovery({
      challenge: first.challenge,
      username: ADMIN.username,
      code: codes[0],
      now,
    }),
    context.service.startRecovery({
      challenge: first.challenge,
      username: ADMIN.username,
      code: codes[0],
      now,
    }),
  ]);
  assert.deepEqual(spent.map((item) => item !== null).sort(), [false, true]);

  const second = await openLogin(context.service, now + 1);
  assert.equal(
    await context.service.startRecovery({
      challenge: second.challenge,
      username: ADMIN.username,
      code: codes[0],
      now,
    }),
    null,
    "un código gastado no sirve",
  );
  assert.equal(
    await context.service.startRecovery({
      challenge: (await openLogin(context.service, now + 2)).challenge,
      username: ADMIN.username,
      code: "no-es-un-codigo",
      now,
    }),
    null,
  );
});

test("la recuperación reemplaza todas las credenciales y regenera los códigos", async () => {
  const now = Date.now();
  const context = await enrolled(now);
  await addSecondCredential(context, now);
  const codes = await context.service.issueInitialRecoveryCodes(ADMIN.id, now);
  assert.ok(codes);

  const login = await openLogin(context.service, now);
  const started = await context.service.startRecovery({
    challenge: login.challenge,
    username: ADMIN.username,
    code: codes[3].toUpperCase(),
    now,
  });
  assert.ok(started);

  const replacement = softAuthenticator("soft-credential-3");
  const completed = await context.service.completeRecovery({
    challenge: (await context.service.findRecoveryChallenge(
      started.token,
      now,
    ))!,
    response: replacement.register(started.options.challenge) as never,
    label: "nuevo",
    now,
  });

  assert.ok(completed);
  assert.equal(new Set(completed.recoveryCodes).size, 10);
  assert.deepEqual(
    (await context.service.listCredentials(ADMIN.id)).map((item) => item.label),
    ["nuevo"],
  );
  assert.equal(
    await context.service.findRecoveryChallenge(started.token, now),
    null,
    "el desafío de recuperación es de un solo uso",
  );

  const oldCode = await openLogin(context.service, now + 1);
  assert.equal(
    await context.service.startRecovery({
      challenge: oldCode.challenge,
      username: ADMIN.username,
      code: codes[4],
      now,
    }),
    null,
    "los códigos del lote anterior quedan inválidos",
  );
});

test("revocar una credencial exige otra activa", async () => {
  const now = Date.now();
  const context = await enrolled(now);
  const [only] = await context.service.listCredentials(ADMIN.id);

  assert.equal(
    await context.service.revokeCredential({
      adminUserId: ADMIN.id,
      credentialRowId: only.id,
      now,
    }),
    "last_credential",
  );

  const { registered } = await addSecondCredential(context, now);

  assert.equal(
    await context.service.revokeCredential({
      adminUserId: ADMIN.id,
      credentialRowId: registered.credentialRowId,
      now,
    }),
    "revoked",
  );
  assert.equal(
    await context.service.revokeCredential({
      adminUserId: ADMIN.id,
      credentialRowId: 999,
      now,
    }),
    "not_found",
  );
});

test("la recuperación por HTTP no entrega sesión y exige el desafío de login", async () => {
  const now = Date.now();
  const context = await enrolled(now);
  await addSecondCredential(context, now);
  const codes = await context.service.issueInitialRecoveryCodes(ADMIN.id, now);
  assert.ok(codes);
  const sessions: Array<Record<string, unknown>> = [];
  const changes: string[] = [];
  const app = Fastify();
  await app.register(adminMfaNativeRoutes, {
    prefix: "/api/admin/auth/mfa",
    ...loginDeps(sessions),
    sendFactorChangeEmail: async ({ change }: { change: string }) => {
      changes.push(change);
    },
    adminMfa: context.service,
    now: () => now,
  } as never);
  const url = "/api/admin/auth/mfa";
  const post = (path: string, cookie: string | undefined, payload: object) =>
    app.inject({
      method: "POST",
      url: `${url}${path}`,
      headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) },
      payload,
    });

  assert.equal((await post("/recovery", undefined, { code: codes[0] })).statusCode, 401);
  assert.equal((await post("/recovery/verify", undefined, {})).statusCode, 401);

  const login = await openLogin(context.service, now);
  const wrong = await post("/recovery", `admin_mfa_challenge=${login.token}`, {
    code: "0000-0000-0000-0000-0000-0000-0000-0000",
  });
  assert.equal(wrong.statusCode, 401);

  const again = await openLogin(context.service, now + 1);
  const started = await post("/recovery", `admin_mfa_challenge=${again.token}`, {
    code: codes[0],
  });
  assert.equal(started.statusCode, 200, started.body);
  const recoveryCookie = String(started.headers["set-cookie"]).split(";")[0];

  const completed = await post("/recovery/verify", recoveryCookie, {
    label: "nuevo",
    response: softAuthenticator("soft-credential-9").register(
      started.json().options.challenge,
    ),
  });

  assert.equal(completed.statusCode, 201, completed.body);
  assert.equal(new Set(completed.json().recoveryCodes).size, 10);
  assert.doesNotMatch(
    String(completed.headers["set-cookie"]),
    /admin_session_id/,
  );
  assert.deepEqual(sessions, []);
  assert.deepEqual(changes, ["recovery_completed"]);
  await app.close();
});

test("el step-up se acota a la sesión, sirve una vez y refresca la ventana", async () => {
  const now = Date.now();
  const context = await enrolled(now);
  const { service, authenticator } = context;

  assert.equal(await service.stepUpRequirement(ADMIN.id, null, now), "required");
  assert.equal(
    await service.stepUpRequirement(ADMIN.id, new Date(now - 9 * 60 * 1000), now),
    "satisfied",
  );
  assert.equal(
    await service.stepUpRequirement(ADMIN.id, new Date(now - 11 * 60 * 1000), now),
    "required",
  );
  assert.equal(await service.stepUpRequirement(999, null, now), "satisfied");

  const started = await service.startStepUp({ adminUserId: ADMIN.id, sessionId: 5, now });
  assert.ok(started);
  assert.equal(await service.findStepUpChallenge(started.token, 6, now), null);

  const challenge = await service.findStepUpChallenge(started.token, 5, now);
  assert.ok(challenge);
  assert.equal(await service.findLoginChallenge(started.token, now), null);

  const verified = await service.verifyLogin({
    challenge,
    response: authenticator.assert(challenge.challenge) as never,
    now,
  });
  assert.ok(verified);
  assert.equal(await service.findStepUpChallenge(started.token, 5, now), null);
});

test("sin credencial o sin RP no hay step-up posible", async () => {
  const now = Date.now();
  const empty = createAdminMfaService({
    repository: memoryRepository().repository,
    relyingParty: RP,
  });
  assert.equal(await empty.startStepUp({ adminUserId: ADMIN.id, sessionId: 1, now }), null);

  const { repository } = await enrolled(now);
  const noRp = createAdminMfaService({ repository, relyingParty: null });
  assert.equal(await noRp.startStepUp({ adminUserId: ADMIN.id, sessionId: 1, now }), null);
  assert.equal(await noRp.stepUpRequirement(ADMIN.id, new Date(now), now), "required");
});

test("revocar o regenerar sin autenticador reciente pide reconfirmar con el código del gate", async () => {
  const now = Date.now();
  const context = await enrolled(now);
  const [credential] = await context.service.listCredentials(ADMIN.id);
  const { ENV } = await import("../../../../server/lib/env.ts");
  const app = Fastify();
  const stale = { id: 5, adminUserId: ADMIN.id, expiresAt: new Date(now + 60_000), lastAccess: new Date(now), mfaVerifiedAt: new Date(now - 20 * 60_000) };

  await app.register(adminMfaNativeRoutes, {
    prefix: "/api/admin/auth/mfa",
    ...loginDeps([]),
    getAdminSessionByToken: async () => stale,
    updateAdminSessionLastAccess: async () => {},
    adminMfa: context.service,
    now: () => now,
  } as never);

  const call = (path: string) =>
    app.inject({
      method: "POST",
      url: `/api/admin/auth/mfa${path}`,
      headers: { origin: ORIGIN, cookie: `${ENV.adminCookieName}=tok` },
      payload: {},
    });

  for (const path of [`/credentials/${credential.id}/revoke`, "/recovery-codes"]) {
    const response = await call(path);

    assert.equal(response.statusCode, 403, `${path} ${response.body}`);
    assert.equal(response.json().code, "mfa_step_up_required", path);
  }
  await app.close();
});

test("no emite sesión si la credencial se revocó tras verificar el segundo factor", async () => {
  const now = Date.now();
  const { service, authenticator } = await enrolled(now);
  const app = Fastify();
  await app.register(adminMfaNativeRoutes, {
    prefix: "/api/admin/auth/mfa",
    ...loginDeps([], async () => null),
    adminMfa: service,
    now: () => now,
  } as never);
  const { token } = await openLogin(service, now);
  const headers = { origin: ORIGIN, cookie: `admin_mfa_challenge=${token}` };
  const url = "/api/admin/auth/mfa/login";
  const options = await app.inject({
    method: "POST",
    url: `${url}/options`,
    headers,
  });
  const verified = await app.inject({
    method: "POST",
    url: `${url}/verify`,
    headers,
    payload: {
      response: authenticator.assert(options.json().options.challenge),
    },
  });

  assert.equal(verified.statusCode, 401);
  assert.doesNotMatch(
    String(verified.headers["set-cookie"] ?? ""),
    /admin_session_id=/,
  );
  await app.close();
});

test("revocar y regenerar avisan por email sin que un fallo de envío corte la operación", async () => {
  const now = Date.now();
  const context = await enrolled(now);
  const { registered } = await addSecondCredential(context, now);
  const { ENV } = await import("../../../../server/lib/env.ts");
  const notices: Array<{ to: unknown; change: string }> = [];
  const app = Fastify();
  const fresh = { id: 5, adminUserId: ADMIN.id, expiresAt: new Date(now + 60_000), lastAccess: new Date(now), mfaVerifiedAt: new Date(now) };

  await app.register(adminMfaNativeRoutes, {
    prefix: "/api/admin/auth/mfa",
    ...loginDeps([]),
    getAdminUserById: async () => ({ ...ADMIN, email: "admin@example.test" }),
    getAdminSessionByToken: async () => fresh,
    updateAdminSessionLastAccess: async () => {},
    sendFactorChangeEmail: async ({ to, change }: { to: unknown; change: string }) => {
      notices.push({ to, change });
      throw new Error("transporte caído");
    },
    adminMfa: context.service,
    now: () => now,
  } as never);

  for (const path of [`/credentials/${registered.credentialRowId}/revoke`, "/recovery-codes"]) {
    const response = await app.inject({
      method: "POST",
      url: `/api/admin/auth/mfa${path}`,
      headers: { origin: ORIGIN, cookie: `${ENV.adminCookieName}=tok` },
      payload: {},
    });

    assert.equal(response.statusCode, 200, `${path} ${response.body}`);
  }

  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(notices, [
    { to: "admin@example.test", change: "revoked" },
    { to: "admin@example.test", change: "recovery_codes_regenerated" },
  ]);
  await app.close();
});
