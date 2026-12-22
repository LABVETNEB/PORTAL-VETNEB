import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";

process.env.NODE_ENV ??= "test";
process.env.SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY ??= "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-role-key";
process.env.SUPABASE_DB_URL ??= "postgres://test:test@127.0.0.1:5432/test";

const { createAdminMfaService } = await import(
  "../../../../server/features/admin-mfa/application/admin-mfa-service.ts"
);
const { getRequestAdminAuthContext } = await import(
  "../../../../server/lib/fastify-admin-auth.ts"
);
const { ENV } = await import("../../../../server/lib/env.ts");

type Repository = Parameters<typeof createAdminMfaService>[0]["repository"];

const RP = { rpId: "localhost", origins: ["http://localhost:3000"] };

function service(required: boolean) {
  const repository = {
    listActiveCredentials: async () => [],
    createChallengeWithinLimit: async () => 1,
  } as unknown as Repository;

  return createAdminMfaService({ repository, relyingParty: RP, required });
}

test("sin la obligatoriedad, una cuenta sin autenticador entra con contraseña", async () => {
  const result = await service(false).startLogin(7, Date.now());

  assert.equal(result.status, "not_required");
});

test("con obligatoriedad, una cuenta sin autenticador pasa por el segundo paso", async () => {
  const result = await service(true).startLogin(7, Date.now());

  assert.notEqual(result.status, "not_required");
});

test("con obligatoriedad, no se arma un reto sin credenciales y la sesión sin segundo factor se descarta", async () => {
  assert.equal(
    await service(true).loginOptions({ adminUserId: 7, challenge: "c" } as never),
    null,
  );

  const deleted: string[] = [];
  const unverified = {
    id: 1,
    adminUserId: 7,
    expiresAt: new Date(Date.now() + 60_000),
    lastAccess: new Date(),
    mfaVerifiedAt: null as Date | null,
  };
  const deps = (session: typeof unverified) =>
    ({
      getAdminSessionByToken: async () => session,
      deleteAdminSession: async (hash: string) => void deleted.push(hash),
      updateAdminSessionLastAccess: async () => {},
      hashSessionToken: (token: string) => `h:${token}`,
      getAdminUserById: async () => ({ id: 7, username: "root", email: null }),
      now: () => Date.now(),
    }) as never;
  const request = () => ({ headers: { cookie: `${ENV.adminCookieName}=tok` } }) as never;
  const mutable = ENV as { adminMfaRequired: boolean };

  try {
    mutable.adminMfaRequired = true;
    const rejected = await getRequestAdminAuthContext(request(), deps(unverified));

    assert.equal(rejected.ok, false);
    assert.deepEqual(deleted, ["h:tok"]);

    const accepted = await getRequestAdminAuthContext(
      request(),
      deps({ ...unverified, mfaVerifiedAt: new Date() }),
    );

    assert.equal(accepted.ok, true);
  } finally {
    mutable.adminMfaRequired = false;
  }
});

test("exigir MFA sin configurar WebAuthn impide arrancar", () => {
  const probe = (extra: Record<string, string>) =>
    spawnSync(
      process.execPath,
      [
        "--experimental-strip-types",
        "--input-type=module",
        "-e",
        'await import("./server/lib/env.ts")',
      ],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          NODE_ENV: "test",
          ADMIN_MFA_REQUIRED: "true",
          WEBAUTHN_RP_ID: "",
          WEBAUTHN_ORIGINS: "",
          ...extra,
        },
        stdio: ["ignore", "pipe", "pipe"],
        encoding: "utf8",
        timeout: 60_000,
      },
    );

  const blocked = probe({});

  assert.notEqual(blocked.status, 0);
  assert.match(blocked.stderr, /ADMIN_MFA_REQUIRED exige configurar WEBAUTHN/);
  assert.equal(
    probe({ WEBAUTHN_RP_ID: "localhost", WEBAUTHN_ORIGINS: "http://localhost:3000" }).status,
    0,
  );
});
