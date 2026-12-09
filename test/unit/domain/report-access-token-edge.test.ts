import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPublicReportAccessPath,
  canAccessReportPublicly,
  clinicCreateReportAccessTokenSchema,
  getReportAccessTokenState,
  isReportAccessTokenExpired,
  isReportAccessTokenRevoked,
  reportAccessTokenRawTokenSchema,
} from "../../../server/features/report-access/index.ts";

test("reportAccessTokenRawTokenSchema rechaza longitudes distintas de 64", () => {
  const tooShort = reportAccessTokenRawTokenSchema.safeParse("a".repeat(63));
  const tooLong = reportAccessTokenRawTokenSchema.safeParse("a".repeat(65));

  assert.equal(tooShort.success, false);
  assert.equal(tooLong.success, false);
});

test("reportAccessTokenRawTokenSchema rechaza caracteres no hex y acepta uppercase", () => {
  const invalid = reportAccessTokenRawTokenSchema.safeParse(`${"a".repeat(63)}z`);
  const upper = reportAccessTokenRawTokenSchema.safeParse("A".repeat(64));

  assert.equal(invalid.success, false);

  if (!upper.success) {
    assert.fail(upper.error.message);
  }

  assert.equal(upper.success, true);
  assert.equal(upper.data, "A".repeat(64));
});

test("clinicCreateReportAccessTokenSchema acepta expiresAt vacío y conserva reportId válido", () => {
  const parsed = clinicCreateReportAccessTokenSchema.safeParse({
    reportId: "12",
    expiresAt: "",
  });

  if (!parsed.success) {
    assert.fail(parsed.error.message);
  }

  assert.equal(parsed.success, true);
  assert.equal(parsed.data.reportId, 12);
  assert.equal(parsed.data.expiresAt, undefined);
});

test("isReportAccessTokenExpired considera expirado el instante exacto del borde", () => {
  const now = new Date("2026-04-15T12:00:00.000Z");

  assert.equal(
    isReportAccessTokenExpired(new Date("2026-04-15T12:00:00.000Z"), now),
    true,
  );
  assert.equal(
    isReportAccessTokenExpired(new Date("2026-04-15T12:00:00.001Z"), now),
    false,
  );
  assert.equal(isReportAccessTokenExpired(null, now), false);
  assert.equal(isReportAccessTokenExpired(undefined, now), false);
});

test("getReportAccessTokenState prioriza revoked sobre expired y mantiene active sin expiresAt", () => {
  const now = new Date("2026-04-15T12:00:00.000Z");

  assert.equal(
    getReportAccessTokenState(
      {
        expiresAt: new Date("2026-04-14T12:00:00.000Z"),
        revokedAt: new Date("2026-04-15T11:00:00.000Z"),
      } as any,
      now,
    ),
    "revoked",
  );

  assert.equal(
    getReportAccessTokenState(
      {
        expiresAt: null,
        revokedAt: null,
      } as any,
      now,
    ),
    "active",
  );
});

test("isReportAccessTokenRevoked solo considera revocado cuando revokedAt es Date", () => {
  assert.equal(isReportAccessTokenRevoked(new Date("2026-04-15T12:00:00.000Z")), true);
  assert.equal(isReportAccessTokenRevoked(null), false);
  assert.equal(isReportAccessTokenRevoked(undefined), false);
});

test("canAccessReportPublicly mantiene la tabla esperada de estados públicos", () => {
  const cases = [
    ["uploaded", false],
    ["processing", false],
    ["ready", true],
    ["delivered", true],
  ] as const;

  for (const [status, expected] of cases) {
    assert.equal(canAccessReportPublicly(status), expected);
  }
});

test("buildPublicReportAccessPath codifica tokens arbitrarios de forma segura", () => {
  const token = "abc/def?x=1 y=2";

  assert.equal(
    buildPublicReportAccessPath(token),
    "/api/public/report-access/abc%2Fdef%3Fx%3D1%20y%3D2",
  );
});

process.env.SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY ??= "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-role-key";
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/postgres";
process.env.SUPABASE_DB_URL ??= process.env.DATABASE_URL;

process.env.SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY ??= "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-role-key";
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/postgres";
process.env.SUPABASE_DB_URL ??= process.env.DATABASE_URL;

function captureMessage(run: () => unknown): string | null {
  try {
    run();
  } catch (error) {
    return (error as Error).message;
  }
  return null;
}

test("SEC-12b: dominio y repositorio exigen expiresAt válido antes de tocar la base", async () => {
  const { assertReportAccessTokenExpiry } = await import(
    "../../../server/features/report-access/domain/index.ts"
  );
  const { createReportAccessToken } = await import(
    "../../../server/features/report-access/infrastructure/report-access-repository.ts"
  );
  const valid = new Date("2099-01-01T00:00:00.000Z");

  assert.equal(assertReportAccessTokenExpiry(valid), valid);

  for (const value of [null, undefined, new Date("invalid"), "2099-01-01", 0]) {
    assert.match(
      captureMessage(() => assertReportAccessTokenExpiry(value)) ?? "",
      /expiresAt/,
    );
  }

  for (const expiresAt of [null, undefined, new Date("invalid")]) {
    let message = "";
    try {
      await createReportAccessToken({
        clinicId: 7,
        reportId: 41,
        tokenHash: "digest",
        tokenLast4: "cdef",
        expiresAt: expiresAt as unknown as Date,
        createdByClinicUserId: 19,
        createdByAdminUserId: null,
        revokedByClinicUserId: null,
        revokedByAdminUserId: null,
      });
    } catch (error) {
      message = (error as Error).message;
    }
    assert.match(message, /expiresAt/);
  }
});
