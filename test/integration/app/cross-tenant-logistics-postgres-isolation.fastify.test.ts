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
    "CROSS-TENANT-LOGISTICS-DB requiere DATABASE_URL o SUPABASE_DB_URL para la DB aislada portal_vetneb_ci",
  );
}

process.env.DATABASE_URL = databaseUrl;
process.env.SUPABASE_DB_URL = databaseUrl;

const { db, closeDbConnection, pgClient } = await import("../../../server/db.ts");
const { createFastifyApp } = await import("../../../server/fastify-app.ts");
const { ENV } = await import("../../../server/lib/env.ts");
const { hashPassword } = await import("../../../server/lib/auth-security.ts");
const schema = await import("../../../drizzle/schema.ts");
const {
  adminUsers,
  auditLog,
  clinicPublicProfiles,
  clinicUsers,
  clinics,
  fieldVisits,
  particularTokens,
  reportAccessTokens,
  reports,
  routeEvents,
  routePlans,
  routeStops,
  slaInstances,
  slaPolicies,
  studyTrackingCases,
  timeWindows,
  visitLocations,
} = schema;

// PR-SEC-20 · surfaces left out of the first cross-tenant run: logistics, clinic
// avatar and admin writes that pair a clinic with another clinic's records.
// Real app, real PostgreSQL, real logins; only Storage is replaced.

const ORIGIN = "http://localhost:3000";
const MISSING_ID = 2_000_000_000;

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type Json = Record<string, any>;

test("CROSS-TENANT-LOGISTICS-DB: logística, avatar y escrituras admin no cruzan clínicas", async (t) => {
  const suffix = `${process.pid}-${Date.now()}`;
  const password = `Synthetic-${suffix}!`;
  const network = 1 + Math.floor(Math.random() * 250);
  let requestCount = 0;
  const nextAddress = () => {
    requestCount += 1;
    return `10.${network}.${requestCount >> 8}.${requestCount & 255}`;
  };

  const clinicIds: number[] = [];
  const adminIds: number[] = [];
  const uploads: number[] = [];
  const deleted: string[] = [];

  t.after(async () => {
    try {
      if (clinicIds.length > 0) {
        await db.delete(auditLog).where(inArray(auditLog.clinicId, clinicIds));
        await db.delete(clinics).where(inArray(clinics.id, clinicIds));
      }
      if (adminIds.length > 0) {
        await db.delete(adminUsers).where(inArray(adminUsers.id, adminIds));
      }
    } finally {
      await closeDbConnection();
    }
  });

  const sign = async (storagePath: string) => `https://signed.invalid/${encodeURIComponent(storagePath)}`;
  const app = await createFastifyApp({
    particularTokensRoutes: { sendParticularTokenEmail: async () => ({ sent: true }) as never },
    adminParticularTokensRoutes: { sendParticularTokenEmail: async () => ({ sent: true }) as never },
    clinicPublicProfileRoutes: {
      createSignedStorageUrl: sign,
      uploadClinicAvatar: async ({ clinicId }) => {
        uploads.push(clinicId);
        return `synthetic/xtenant/avatar/${clinicId}-${suffix}.png`;
      },
      deleteStorageObject: async (storagePath) => {
        deleted.push(storagePath);
      },
    },
  });
  t.after(() => app.close());

  const send = (method: Method, url: string, cookie?: string, payload?: Json | FormData) =>
    app.inject({
      method,
      url,
      remoteAddress: nextAddress(),
      headers: { ...(cookie ? { cookie } : {}), ...(method === "GET" ? {} : { origin: ORIGIN }) },
      ...(payload ? { payload } : {}),
    });
  const get = (url: string, cookie?: string) => send("GET", url, cookie);

  const sessionCookie = (response: Awaited<ReturnType<typeof send>>, name: string) => {
    const header = [response.headers["set-cookie"]].flat().find((value) => value?.startsWith(`${name}=`));
    assert.ok(header, `Set-Cookie ${name} present: ${response.body}`);
    return header.split(";")[0]!;
  };

  const withoutRequestId = (body: string) => {
    const { requestId: _requestId, missingFieldVisitIds: _ids, ...rest } = JSON.parse(body) as Json;
    return rest;
  };

  // ---------------------------------------------------------------- fixtures
  const createTenant = async (label: "A" | "B") => {
    const marker = `XL${label}-${suffix}`;
    const [clinic] = await pgClient<{ id: number }[]>`
      insert into clinics (clinic_id, name) values (${marker}, ${`Clinica ${marker}`}) returning id
    `;
    assert.ok(clinic);
    clinicIds.push(clinic.id);
    const username = `owner-${marker}`.toLowerCase();
    await db
      .insert(clinicUsers)
      .values({ clinicId: clinic.id, username, passwordHash: await hashPassword(password), role: "clinic_owner" });
    const [report] = await db
      .insert(reports)
      .values({
        clinicId: clinic.id,
        patientName: `Paciente ${marker}`,
        fileName: `${marker}.pdf`,
        studyType: `estudio-${marker}`,
        storagePath: `synthetic/xtenant/${marker}/principal.pdf`,
        currentStatus: "ready" as never,
      })
      .returning({ id: reports.id });
    assert.ok(report);
    await db.insert(clinicPublicProfiles).values({ clinicId: clinic.id, displayName: `Perfil ${marker}` });
    return { label, marker, id: clinic.id, username, reportId: report.id, cookie: "" };
  };

  const A = await createTenant("A");
  const B = await createTenant("B");
  type Tenant = typeof A;
  const directions = [
    { own: A, foreign: B },
    { own: B, foreign: A },
  ];

  for (const tenant of [A, B]) {
    const login = await send("POST", "/api/auth/login", undefined, { username: tenant.username, password });
    assert.equal(login.statusCode, 200, login.body);
    tenant.cookie = sessionCookie(login, ENV.cookieName);
  }

  const assertNoForeignData = (body: string, foreign: Tenant, where: string) => {
    assert.equal(body.includes(foreign.marker), false, `${where}: no foreign marker`);
  };

  /** A foreign id and a never-existing id must produce the same refusal. */
  const assertHidden = async (
    method: Method,
    url: (id: number) => string,
    foreignId: number,
    own: Tenant,
    foreign: Tenant,
    payload?: (id: number) => Json,
  ) => {
    const blocked = await send(method, url(foreignId), own.cookie, payload?.(foreignId));
    const missing = await send(method, url(MISSING_ID), own.cookie, payload?.(MISSING_ID));
    const where = `${method} ${url(foreignId)}`;
    assert.equal(blocked.statusCode, 404, `${where}: ${blocked.body}`);
    assert.equal(missing.statusCode, 404, `${where} (missing): ${missing.body}`);
    assert.deepEqual(withoutRequestId(blocked.body), withoutRequestId(missing.body), `${where}: same answer`);
    assertNoForeignData(blocked.body, foreign, where);
  };

  const created = async (url: string, tenant: Tenant, payload: Json) => {
    const response = await send("POST", url, tenant.cookie, payload);
    assert.equal(response.statusCode, 201, `${url}: ${response.body}`);
    return response.json<Json>();
  };

  /** Every logistics row owned by a clinic, to prove that nothing moved. */
  const logisticsOf = async (clinicId: number) => {
    const visits = await db.select().from(fieldVisits).where(eq(fieldVisits.clinicId, clinicId)).orderBy(fieldVisits.id);
    const plans = await db.select().from(routePlans).where(eq(routePlans.clinicId, clinicId)).orderBy(routePlans.id);
    const visitIds = visits.map((row) => row.id);
    const planIds = plans.map((row) => row.id);
    return {
      visits,
      plans,
      locations: await db.select().from(visitLocations).where(inArray(visitLocations.fieldVisitId, visitIds)).orderBy(visitLocations.id),
      windows: await db.select().from(timeWindows).where(inArray(timeWindows.fieldVisitId, visitIds)).orderBy(timeWindows.id),
      stops: await db.select().from(routeStops).where(inArray(routeStops.routePlanId, planIds)).orderBy(routeStops.id),
      events: await db.select().from(routeEvents).where(eq(routeEvents.clinicId, clinicId)).orderBy(routeEvents.id),
    };
  };

  const logistics: Record<string, { visitId: number; planId: number; stopId: number; eventId: number; policyId: number; instanceId: number }> = {};

  await t.test("Logística: cada clínica crea sus visitas, planes, paradas y eventos", async () => {
    for (const tenant of [A, B]) {
      const visit = await created("/api/logistics/field-visits", tenant, { notes: `Notas ${tenant.marker}` });
      const visitId = visit.fieldVisit.id as number;
      const location = await send("PUT", `/api/logistics/field-visits/${visitId}/location`, tenant.cookie, {
        addressRaw: `Calle ${tenant.marker}`,
        lat: -34.6,
        lng: -58.4,
      });
      assert.equal(location.statusCode, 200, location.body);
      await created(`/api/logistics/field-visits/${visitId}/time-windows`, tenant, {
        windowStart: "2026-01-05T10:00:00.000Z",
        windowEnd: "2026-01-05T12:00:00.000Z",
      });
      const plan = await created("/api/logistics/route-plans", tenant, { serviceDate: "2026-01-05" });
      const planId = plan.routePlan.id as number;
      const stop = await created(`/api/logistics/route-plans/${planId}/stops`, tenant, { fieldVisitId: visitId, sequence: 1 });
      const event = await created("/api/logistics/route-events", tenant, {
        routePlanId: planId,
        eventType: "route.created",
        eventTime: "2026-01-05T09:00:00.000Z",
        payload: { note: `Evento ${tenant.marker}` },
      });

      const [policy] = await db
        .insert(slaPolicies)
        .values({ clinicId: tenant.id, name: `Politica ${tenant.marker}`, scope: "clinic", targetType: "field_visit", dueMinutes: 60 })
        .returning({ id: slaPolicies.id });
      assert.ok(policy);
      const [instance] = await db
        .insert(slaInstances)
        .values({
          clinicId: tenant.id,
          policyId: policy.id,
          targetType: "field_visit",
          targetId: visitId,
          startedAt: new Date("2026-01-01T00:00:00.000Z"),
          dueAt: new Date("2026-01-02T00:00:00.000Z"),
        })
        .returning({ id: slaInstances.id });
      assert.ok(instance);

      logistics[tenant.label] = {
        visitId,
        planId,
        stopId: stop.routeStop.id,
        eventId: event.routeEvent.id,
        policyId: policy.id,
        instanceId: instance.id,
      };
    }
  });

  await t.test("Logística: listados y lecturas quedan acotados al tenant", async () => {
    for (const { own, foreign } of directions) {
      const mine = logistics[own.label]!;
      const other = logistics[foreign.label]!;

      // Own reads first, so the clinic-scoped caches are warm before the foreign ones.
      for (const url of [
        `/api/logistics/route-plans/${mine.planId}`,
        `/api/logistics/route-plans/${mine.planId}/metrics`,
        `/api/logistics/field-visits/${mine.visitId}/location`,
      ]) {
        const response = await get(url, own.cookie);
        assert.equal(response.statusCode, 200, `${url}: ${response.body}`);
      }

      const lists: Array<[string, string, number]> = [
        ["/api/logistics/field-visits", "fieldVisits", mine.visitId],
        ["/api/logistics/route-plans", "routePlans", mine.planId],
        ["/api/logistics/route-events", "routeEvents", mine.eventId],
        ["/api/logistics/route-events/poll", "routeEvents", mine.eventId],
        ["/api/logistics/sla/policies", "policies", mine.policyId],
        ["/api/logistics/sla/instances", "instances", mine.instanceId],
        ["/api/logistics/sla/overdue", "instances", mine.instanceId],
      ];
      for (const [base, key, ownId] of lists) {
        const url = `${base}?limit=100&clinicId=${foreign.id}`;
        const response = await get(url, own.cookie);
        assert.equal(response.statusCode, 200, `${url}: ${response.body}`);
        const rows = response.json<Json>()[key] as Json[];
        const ids = rows.map((row) => row.id as number);
        assert.equal(ids.includes(ownId), true, `${url}: own row listed`);
        // Global SLA policies are shared by design; everything else is clinic-scoped.
        assert.deepEqual(
          rows.filter((row) => typeof row.clinicId === "number" && row.clinicId !== own.id),
          [],
          `${url}: no foreign rows`,
        );
        const foreignId = { fieldVisits: other.visitId, routePlans: other.planId, routeEvents: other.eventId, policies: other.policyId, instances: other.instanceId }[key]!;
        assert.equal(ids.includes(foreignId), false, `${url}: foreign row hidden`);
        assertNoForeignData(response.body, foreign, url);
      }

      const summary = await get(`/api/logistics/sla/summary?clinicId=${foreign.id}`, own.cookie);
      assert.equal(summary.statusCode, 200, summary.body);
      assert.equal(summary.json<Json>().summary.clinicId, own.id);

      await assertHidden("GET", (id) => `/api/logistics/route-plans/${id}`, other.planId, own, foreign);
      await assertHidden("GET", (id) => `/api/logistics/route-plans/${id}/metrics`, other.planId, own, foreign);
      await assertHidden("GET", (id) => `/api/logistics/field-visits/${id}/location`, other.visitId, own, foreign);

      // Collection reads under a foreign parent answer empty, like a missing parent.
      for (const [url, key] of [
        [(id: number) => `/api/logistics/route-plans/${id}/stops`, "routeStops"],
        [(id: number) => `/api/logistics/field-visits/${id}/time-windows`, "timeWindows"],
        [(id: number) => `/api/logistics/route-events/route-plans/${id}`, "routeEvents"],
      ] as const) {
        const parentId = key === "timeWindows" ? other.visitId : other.planId;
        const response = await get(url(parentId), own.cookie);
        assert.equal(response.statusCode, 200, response.body);
        assert.deepEqual(response.json<Json>()[key], [], url(parentId));
        assertNoForeignData(response.body, foreign, url(parentId));
      }
    }
  });

  await t.test("Logística: mutaciones ajenas rechazadas sin efecto", async () => {
    for (const { own, foreign } of directions) {
      const mine = logistics[own.label]!;
      const other = logistics[foreign.label]!;
      const before = await logisticsOf(foreign.id);
      const ownBefore = await logisticsOf(own.id);

      await assertHidden("PATCH", (id) => `/api/logistics/field-visits/${id}`, other.visitId, own, foreign, () => ({ notes: "ajeno" }));
      await assertHidden("PUT", (id) => `/api/logistics/field-visits/${id}/location`, other.visitId, own, foreign, () => ({
        addressRaw: "ajeno",
      }));
      await assertHidden("POST", (id) => `/api/logistics/field-visits/${id}/time-windows`, other.visitId, own, foreign, () => ({
        windowStart: "2026-01-06T10:00:00.000Z",
        windowEnd: "2026-01-06T12:00:00.000Z",
      }));
      await assertHidden("PATCH", (id) => `/api/logistics/route-plans/${id}`, other.planId, own, foreign, () => ({ totalPlannedMin: 999 }));
      // Foreign plan with own visit, and own plan with foreign visit.
      await assertHidden("POST", (id) => `/api/logistics/route-plans/${id}/stops`, other.planId, own, foreign, () => ({
        fieldVisitId: mine.visitId,
        sequence: 2,
      }));
      await assertHidden("POST", () => `/api/logistics/route-plans/${mine.planId}/stops`, other.visitId, own, foreign, (id) => ({
        fieldVisitId: id,
        sequence: 2,
      }));
      await assertHidden(
        "PATCH",
        (id) => `/api/logistics/route-plans/${mine.planId}/stops/${id}`,
        other.stopId,
        own,
        foreign,
        () => ({ sequence: 9 }),
      );
      for (const action of ["release", "start", "complete", "cancel"]) {
        await assertHidden("POST", (id) => `/api/logistics/route-plans/${id}/${action}`, other.planId, own, foreign);
      }
      await assertHidden("POST", () => "/api/logistics/route-events", other.planId, own, foreign, (id) => ({
        routePlanId: id,
        eventType: "route.created",
        eventTime: "2026-01-05T09:30:00.000Z",
      }));
      await assertHidden("POST", () => "/api/logistics/route-events", other.stopId, own, foreign, (id) => ({
        routeStopId: id,
        eventType: "stop.arrived",
        eventTime: "2026-01-05T09:30:00.000Z",
      }));

      const heuristic = await send("POST", "/api/logistics/route-plans/heuristic", own.cookie, {
        serviceDate: "2026-01-07",
        fieldVisitIds: [mine.visitId, other.visitId],
      });
      assert.equal(heuristic.statusCode, 404, heuristic.body);
      assertNoForeignData(heuristic.body, foreign, "heuristic");

      assert.deepEqual(await logisticsOf(foreign.id), before, "foreign logistics untouched");
      assert.deepEqual(await logisticsOf(own.id), ownBefore, "nothing written from a refused request");
    }
  });

  await t.test("Avatar: la subida y el borrado sólo afectan al perfil propio", async () => {
    const avatarOf = async (clinicId: number) =>
      (await db.select().from(clinicPublicProfiles).where(eq(clinicPublicProfiles.clinicId, clinicId)))[0]!.avatarStoragePath;

    for (const { own, foreign } of directions) {
      const form = new FormData();
      form.append("clinicId", String(foreign.id));
      // PNG signature plus an IHDR declaring 200x200, enough for the dimension check.
      const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000c8000000c80806000000", "hex");
      form.append("avatar", new Blob([png], { type: "image/png" }), "a.png");
      const foreignBefore = await avatarOf(foreign.id);
      uploads.length = 0;
      const response = await send("POST", `/api/clinic/profile/avatar?clinicId=${foreign.id}`, own.cookie, form);
      assert.equal(response.statusCode, 201, response.body);
      assert.deepEqual(uploads, [own.id], "stored under the session clinic");
      assert.equal(await avatarOf(foreign.id), foreignBefore, "foreign avatar untouched");
      assertNoForeignData(response.body, foreign, "avatar upload");
    }

    const bBefore = await avatarOf(B.id);
    assert.ok(bBefore);
    deleted.length = 0;
    const removed = await send("DELETE", `/api/clinic/profile/avatar?clinicId=${B.id}`, A.cookie);
    assert.equal(removed.statusCode, 200, removed.body);
    assert.equal(await avatarOf(A.id), null);
    assert.equal(await avatarOf(B.id), bBefore, "foreign avatar survives");
    assert.equal(deleted.includes(bBefore), false, "foreign object never deleted");
  });

  await t.test("Admin: no se puede asociar un informe o token de otra clínica", async () => {
    const adminUsername = `admin-xl-${suffix}`;
    const [admin] = await db
      .insert(adminUsers)
      .values({ username: adminUsername, passwordHash: await hashPassword(password) })
      .returning({ id: adminUsers.id });
    assert.ok(admin);
    adminIds.push(admin.id);
    const login = await send("POST", "/api/admin/auth/login", undefined, { username: adminUsername, password });
    assert.equal(login.statusCode, 200, login.body);
    const adminCookie = sessionCookie(login, ENV.adminCookieName);

    const particularPayload = (clinicId: number, reportId: number): Json => ({
      clinicId,
      reportId,
      recipientEmail: "particular@example.invalid",
      tutorLastName: "Tutor sintetico",
      petName: "Mascota sintetica",
      petAge: "4",
      petBreed: "mestizo",
      petSex: "hembra",
      petSpecies: "canino",
      sampleLocation: "zona sintetica",
      sampleEvolution: "evolucion sintetica",
      extractionDate: "2026-01-02",
      shippingDate: "2026-01-03",
    });
    const rowsOf = async (clinicId: number) => ({
      particular: await db.select().from(particularTokens).where(eq(particularTokens.clinicId, clinicId)).orderBy(particularTokens.id),
      access: await db.select().from(reportAccessTokens).where(eq(reportAccessTokens.clinicId, clinicId)).orderBy(reportAccessTokens.id),
      tracking: await db.select().from(studyTrackingCases).where(eq(studyTrackingCases.clinicId, clinicId)).orderBy(studyTrackingCases.id),
    });

    const ownToken = await send("POST", "/api/admin/particular-tokens", adminCookie, particularPayload(A.id, A.reportId));
    assert.equal(ownToken.statusCode, 201, ownToken.body);
    const tokenA = ownToken.json<Json>().particularToken.id as number;
    const trackingA = (await rowsOf(A.id)).tracking[0];
    assert.ok(trackingA, "the particular token opened its tracking case");

    const before = { A: await rowsOf(A.id), B: await rowsOf(B.id) };
    const attempts: Array<[Method, string, Json]> = [
      ["POST", "/api/admin/particular-tokens", particularPayload(A.id, B.reportId)],
      ["PATCH", `/api/admin/particular-tokens/${tokenA}/report`, { reportId: B.reportId }],
      ["POST", "/api/admin/report-access-tokens", { clinicId: A.id, reportId: B.reportId }],
      ["POST", "/api/admin/study-tracking", { clinicId: A.id, reportId: B.reportId, receptionAt: "2026-01-04" }],
      ["PATCH", `/api/admin/study-tracking/${trackingA.id}`, { reportId: B.reportId }],
      ["POST", "/api/admin/study-tracking", { clinicId: B.id, particularTokenId: tokenA, receptionAt: "2026-01-04" }],
    ];
    for (const [method, url, payload] of attempts) {
      const response = await send(method, url, adminCookie, payload);
      assert.equal(response.statusCode, 400, `${method} ${url}: ${response.body}`);
      assert.match(response.body, /no pertenece a la clínica/, `${method} ${url}`);
    }
    assert.deepEqual({ A: await rowsOf(A.id), B: await rowsOf(B.id) }, before, "no cross-clinic link was written");
  });
});
