import assert from "node:assert/strict";
import test from "node:test";

import "dotenv/config";
import { eq, inArray } from "drizzle-orm";

process.env.NODE_ENV ??= "development";
process.env.SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY ??= "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-role-key";

const databaseUrl =
  process.env.SUPABASE_DB_URL?.trim() ?? process.env.DATABASE_URL?.trim();
const databaseTarget = databaseUrl ? new URL(databaseUrl) : undefined;

if (
  !databaseTarget ||
  !["localhost", "127.0.0.1"].includes(databaseTarget.hostname) ||
  databaseTarget.pathname !== "/portal_vetneb_ci"
) {
  throw new Error(
    "ROUTE-PLAN-SCOPE-DB requiere DATABASE_URL o SUPABASE_DB_URL para la DB aislada portal_vetneb_ci",
  );
}

process.env.DATABASE_URL = databaseUrl;
process.env.SUPABASE_DB_URL = databaseUrl;

const { db, closeDbConnection, pgClient } = await import("../../../server/db.ts");
const { createFastifyApp } = await import("../../../server/fastify-app.ts");
const { ENV } = await import("../../../server/lib/env.ts");
const { hashPassword } = await import("../../../server/lib/auth-security.ts");
const { auditLog, clinicUsers, clinics, fieldVisits, routePlans, routeStops } =
  await import("../../../drizzle/schema.ts");

const ORIGIN = "http://localhost:3000";

test("ROUTE-PLAN-SCOPE-DB: las escrituras de planes respetan el plan de la URL y la autoría de la sesión", async (t) => {
  const suffix = `${process.pid}-${Date.now()}`;
  const marker = `RPS-${suffix}`;
  const username = `owner-${marker}`.toLowerCase();
  const password = `Synthetic-${suffix}!`;
  // One source address per request: per-IP rate limits persist in the shared database.
  const network = 1 + Math.floor(Math.random() * 250);
  let requestCount = 0;
  const nextAddress = () => `10.${network}.200.${++requestCount}`;
  let clinicId: number | undefined;

  t.after(async () => {
    try {
      if (clinicId !== undefined) {
        await db.delete(auditLog).where(inArray(auditLog.clinicId, [clinicId]));
        await db.delete(clinics).where(eq(clinics.id, clinicId));
      }
    } finally {
      await closeDbConnection();
    }
  });

  const app = await createFastifyApp();
  t.after(() => app.close());

  // `clinics.clinic_id` is a legacy NOT NULL column the Drizzle schema does not declare.
  const [clinic] = await pgClient<{ id: number }[]>`
    insert into clinics (clinic_id, name) values (${marker}, ${`Clinica ${marker}`}) returning id
  `;
  assert.ok(clinic);
  clinicId = clinic.id;
  const [user] = await db
    .insert(clinicUsers)
    .values({ clinicId, username, passwordHash: await hashPassword(password), role: "clinic_owner" })
    .returning({ id: clinicUsers.id });
  assert.ok(user);

  const login = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    remoteAddress: nextAddress(),
    headers: { origin: ORIGIN },
    payload: { username, password },
  });
  assert.equal(login.statusCode, 200, login.body);
  const cookie = [login.headers["set-cookie"]]
    .flat()
    .find((value) => value?.startsWith(`${ENV.cookieName}=`))
    ?.split(";")[0];
  assert.ok(cookie, "session cookie present");

  const send = (method: "POST" | "PATCH", url: string, payload: Record<string, unknown>) =>
    app.inject({
      method,
      url,
      remoteAddress: nextAddress(),
      headers: { cookie, origin: ORIGIN },
      payload,
    });

  await t.test("POST route-plans deriva createdById de la sesión e ignora el del body", async () => {
    const response = await send("POST", "/api/logistics/route-plans", {
      serviceDate: "2026-05-05",
      createdById: user.id + 1_000_000,
    });
    assert.equal(response.statusCode, 201, response.body);
    const planId = response.json().routePlan.id as number;
    const [stored] = await db.select().from(routePlans).where(eq(routePlans.id, planId));
    assert.equal(stored!.createdByType, "clinic");
    assert.equal(stored!.createdById, user.id);
  });

  await t.test("PATCH de una parada por la URL de otro plan responde 404 sin escribir", async () => {
    const insertPlan = async () => {
      const [plan] = await db
        .insert(routePlans)
        .values({ clinicId: clinic.id, serviceDate: new Date("2026-05-05T00:00:00.000Z") })
        .returning({ id: routePlans.id });
      return plan!.id;
    };
    const urlPlanId = await insertPlan();
    const ownerPlanId = await insertPlan();
    const [visit] = await db
      .insert(fieldVisits)
      .values({ clinicId: clinic.id })
      .returning({ id: fieldVisits.id });
    const [stop] = await db
      .insert(routeStops)
      .values({ routePlanId: ownerPlanId, fieldVisitId: visit!.id, sequence: 1 })
      .returning();
    const storedStop = async () =>
      (await db.select().from(routeStops).where(eq(routeStops.id, stop!.id)))[0]!;

    const blocked = await send(
      "PATCH",
      `/api/logistics/route-plans/${urlPlanId}/stops/${stop!.id}`,
      { sequence: 9 },
    );
    assert.equal(blocked.statusCode, 404, blocked.body);
    assert.deepEqual(await storedStop(), stop, "la parada de otro plan no se modifica");

    const allowed = await send(
      "PATCH",
      `/api/logistics/route-plans/${ownerPlanId}/stops/${stop!.id}`,
      { sequence: 9 },
    );
    assert.equal(allowed.statusCode, 200, allowed.body);
    assert.equal((await storedStop()).sequence, 9);
  });
});
