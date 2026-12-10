import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";

import "dotenv/config";
import { and, asc, eq, inArray } from "drizzle-orm";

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
    "CROSS-TENANT-DB requiere DATABASE_URL o SUPABASE_DB_URL para la DB aislada portal_vetneb_ci",
  );
}

process.env.DATABASE_URL = databaseUrl;
process.env.SUPABASE_DB_URL = databaseUrl;

const { db, closeDbConnection, pgClient } = await import("../../../server/db.ts");
const { createFastifyApp } = await import("../../../server/fastify-app.ts");
const { ENV } = await import("../../../server/lib/env.ts");
const { hashPassword, hashSessionToken } = await import("../../../server/lib/auth-security.ts");
const schema = await import("../../../drizzle/schema.ts");
const {
  adminUsers,
  auditLog,
  clinicPublicProfiles,
  clinicUsers,
  clinics,
  particularTokens,
  reportAccessTokens,
  reportStatusHistory,
  reports,
  studyTrackingCases,
  studyTrackingNotifications,
} = schema;

// PR-SEC-20 · runtime cross-tenant evidence (local half of CT-01..CT-16).
// Real app, real PostgreSQL, real logins and real authorization; only Storage
// signing and email delivery are replaced. Synthetic data, never staging.

const ORIGIN = "http://localhost:3000";
const SIGNED_PREFIX = "https://signed.invalid/";

type Method = "GET" | "POST" | "PATCH";
type Json = Record<string, any>;

test("CROSS-TENANT-DB: Clinic A y Clinic B quedan aisladas en lectura y mutación sobre PostgreSQL real", async (t) => {
  const suffix = `${process.pid}-${Date.now()}`;
  const password = `Synthetic-${suffix}!`;
  // One source address per request: the per-IP rate limits are not under test and
  // their buckets persist in the shared database.
  const network = 1 + Math.floor(Math.random() * 250);
  let requestCount = 0;
  const nextAddress = () => {
    requestCount += 1;
    return `10.${network}.${requestCount >> 8}.${requestCount & 255}`;
  };

  const clinicIds: number[] = [];
  const adminIds: number[] = [];
  const signedPaths: string[] = [];
  const secrets: string[] = [password];
  const logLines: string[] = [];
  const consoleMethods = ["log", "info", "warn", "error", "debug"] as const;
  const originalConsole = consoleMethods.map((name) => console[name]);
  for (const name of consoleMethods) {
    console[name] = (...args: unknown[]) => {
      logLines.push(args.map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg))).join(" "));
    };
  }

  t.after(async () => {
    consoleMethods.forEach((name, index) => {
      console[name] = originalConsole[index]!;
    });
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

  const sign = async (storagePath: string) => {
    signedPaths.push(storagePath);
    return `${SIGNED_PREFIX}${encodeURIComponent(storagePath)}`;
  };
  const signing = { createSignedReportUrl: sign, createSignedReportDownloadUrl: sign };
  const app = await createFastifyApp({
    reportsRoutes: signing,
    particularAuthRoutes: signing,
    publicReportAccessRoutes: signing,
    particularTokensRoutes: { sendParticularTokenEmail: async () => ({ sent: true }) as never },
    clinicPublicProfileRoutes: { createSignedStorageUrl: sign },
  });
  t.after(() => app.close());

  const send = async (method: Method, url: string, cookie?: string, payload?: Json, origin = ORIGIN) => {
    const response = await app.inject({
      method,
      url,
      remoteAddress: nextAddress(),
      headers: { ...(cookie ? { cookie } : {}), ...(method === "GET" ? {} : { origin }) },
      ...(payload ? { payload } : {}),
    });
    return response;
  };
  const get = (url: string, cookie?: string) => send("GET", url, cookie);

  const sessionCookie = (response: Awaited<ReturnType<typeof send>>, name: string) => {
    const header = [response.headers["set-cookie"]].flat().find((value) => value?.startsWith(`${name}=`));
    assert.ok(header, `Set-Cookie ${name} present`);
    assert.match(header, /;\s*HttpOnly/i);
    assert.match(header, /;\s*SameSite=Lax/i);
    const [pair] = header.split(";");
    secrets.push(pair!.slice(name.length + 1));
    return pair!;
  };

  const withoutRequestId = (body: string) => {
    const { requestId: _requestId, ...rest } = JSON.parse(body) as Json;
    return rest;
  };

  // ---------------------------------------------------------------- fixtures
  const createTenant = async (label: "A" | "B") => {
    const marker = `XT${label}-${suffix}`;
    // `clinics.clinic_id` is a legacy NOT NULL column the Drizzle schema does not declare.
    const [clinic] = await pgClient<{ id: number }[]>`
      insert into clinics (clinic_id, name) values (${marker}, ${`Clinica ${marker}`}) returning id
    `;
    assert.ok(clinic);
    clinicIds.push(clinic.id);
    const username = `owner-${marker}`.toLowerCase();
    const [user] = await db
      .insert(clinicUsers)
      .values({ clinicId: clinic.id, username, passwordHash: await hashPassword(password), role: "clinic_owner" })
      .returning({ id: clinicUsers.id });
    assert.ok(user);
    const storagePath = (name: string) => `synthetic/xtenant/${marker}/${name}.pdf`;
    const insertReport = async (name: string, status = "uploaded") => {
      const [row] = await db
        .insert(reports)
        .values({
          clinicId: clinic.id,
          patientName: `Paciente ${marker} ${name}`,
          fileName: `${marker}-${name}.pdf`,
          studyType: `estudio-${marker}`,
          storagePath: storagePath(name),
          currentStatus: status as never,
        })
        .returning({ id: reports.id });
      assert.ok(row);
      return row.id;
    };
    // The principal report is publishable; the secondary one is the status-mutation target.
    const reportId = await insertReport("principal", "ready");
    const secondReportId = await insertReport("secundario");
    await db.insert(clinicPublicProfiles).values({ clinicId: clinic.id, displayName: `Perfil ${marker}` });
    return { label, marker, id: clinic.id, userId: user.id, username, reportId, secondReportId, storagePath };
  };

  const A = await createTenant("A");
  const B = await createTenant("B");
  type Tenant = typeof A;

  const reportRow = async (id: number) => (await db.select().from(reports).where(eq(reports.id, id)))[0]!;
  const historyOf = (id: number) =>
    db.select().from(reportStatusHistory).where(eq(reportStatusHistory.reportId, id));
  const particularTokensOf = (clinicId: number) =>
    db.select().from(particularTokens).where(eq(particularTokens.clinicId, clinicId)).orderBy(asc(particularTokens.id));
  const accessTokensOf = (clinicId: number) =>
    db.select().from(reportAccessTokens).where(eq(reportAccessTokens.clinicId, clinicId)).orderBy(asc(reportAccessTokens.id));

  /** Nothing that identifies the other tenant's records may travel in a response. */
  const assertNoForeignData = (body: string, foreign: Tenant, where: string) => {
    assert.equal(body.includes(foreign.marker), false, `${where}: no foreign marker`);
    assert.equal(body.includes(foreign.marker.toLowerCase()), false, `${where}: no foreign username`);
    assert.equal(body.includes(`synthetic/xtenant/`), false, `${where}: no storage path`);
  };

  /** Foreign and never-existing ids must be indistinguishable. */
  const assertHidden = async (
    method: Method,
    url: (id: number) => string,
    foreignId: number,
    cookie: string,
    foreign: Tenant,
    payload?: (id: number) => Json,
  ) => {
    const missingId = 2_000_000_000;
    const blocked = await send(method, url(foreignId), cookie, payload?.(foreignId));
    const missing = await send(method, url(missingId), cookie, payload?.(missingId));
    const where = `${method} ${url(foreignId)}`;
    assert.equal(blocked.statusCode, 404, `${where}: ${blocked.body}`);
    assert.equal(missing.statusCode, 404, `${where} (missing): ${missing.body}`);
    assert.deepEqual(withoutRequestId(blocked.body), withoutRequestId(missing.body), `${where}: same answer`);
    assertNoForeignData(blocked.body, foreign, where);
  };

  // ------------------------------------------------------------- CT-01 / CT-02
  const cookies: Record<"A" | "B", string> = { A: "", B: "" };
  await t.test("CT-01/CT-02 · login real y /me devuelven la clínica propia", async () => {
    for (const tenant of [A, B]) {
      const login = await send("POST", "/api/auth/login", undefined, { username: tenant.username, password });
      assert.equal(login.statusCode, 200, login.body);
      cookies[tenant.label] = sessionCookie(login, ENV.cookieName);
      const me = await get("/api/auth/me", cookies[tenant.label]);
      assert.equal(me.statusCode, 200, me.body);
      assert.match(String(me.headers["cache-control"]), /no-store/);
      assert.equal(me.body.includes(tenant.username), true, "own identity");
      assert.equal(me.body.includes((tenant === A ? B : A).username), false, "never the other identity");
    }
  });
  const cookieA = cookies.A;
  const cookieB = cookies.B;
  const directions = [
    { own: A, foreign: B, cookie: cookieA },
    { own: B, foreign: A, cookie: cookieB },
  ];

  // ------------------------------------------------------------- CT-03 / CT-04
  await t.test("CT-03/CT-04 · informes: lista, búsqueda, detalle e historial acotados al tenant", async () => {
    for (const { own, foreign, cookie } of directions) {
      for (const url of ["/api/reports?limit=100", `/api/reports/search?query=${suffix}&limit=100`]) {
        const response = await get(url, cookie);
        assert.equal(response.statusCode, 200, response.body);
        const ids = response.json<{ reports: Array<{ id: number }> }>().reports.map((row) => row.id).sort((a, b) => a - b);
        assert.deepEqual(ids, [own.reportId, own.secondReportId], `${url}: exactly the own reports`);
        assertNoForeignData(response.body, foreign, url);
      }
      const studyTypes = await get("/api/reports/study-types", cookie);
      assert.equal(studyTypes.statusCode, 200, studyTypes.body);
      // Canonical catalogue, not tenant rows: only the disclosure check applies.
      assertNoForeignData(studyTypes.body, foreign, "study-types");

      for (const url of ["/api/reports", "/api/reports/search", "/api/reports/study-types"]) {
        const selected = await get(`${url}?clinicId=${foreign.id}`, cookie);
        assert.equal(selected.statusCode, 403, `${url}?clinicId: ${selected.body}`);
        assertNoForeignData(selected.body, foreign, url);
      }

      assert.equal((await get(`/api/reports/${own.reportId}`, cookie)).statusCode, 200);
      assert.equal((await get(`/api/reports/${own.reportId}/history`, cookie)).statusCode, 200);
      await assertHidden("GET", (id) => `/api/reports/${id}`, foreign.reportId, cookie, foreign);
      await assertHidden("GET", (id) => `/api/reports/${id}/history`, foreign.reportId, cookie, foreign);
    }
  });

  // ------------------------------------------------------------- CT-05 / CT-06
  await t.test("CT-05/CT-06 · URLs firmadas: sólo para el informe propio", async () => {
    for (const { own, foreign, cookie } of directions) {
      for (const [path, field] of [["preview-url", "previewUrl"], ["download-url", "downloadUrl"]] as const) {
        signedPaths.length = 0;
        const allowed = await get(`/api/reports/${own.reportId}/${path}`, cookie);
        assert.equal(allowed.statusCode, 200, allowed.body);
        assert.equal(allowed.json<Json>()[field].startsWith(SIGNED_PREFIX), true, "signedUrl=present");
        assert.deepEqual(signedPaths, [own.storagePath("principal")]);

        signedPaths.length = 0;
        await assertHidden("GET", (id) => `/api/reports/${id}/${path}`, foreign.reportId, cookie, foreign);
        assert.deepEqual(signedPaths, [], "nothing was signed for the foreign report");
      }
    }
  });

  // ------------------------------------------------------------- CT-13 / CT-14
  await t.test("CT-13/CT-14 · cambio de estado propio permitido, ajeno sin mutación", async () => {
    for (const { own, foreign, cookie } of directions) {
      const before = await reportRow(foreign.secondReportId);
      const historyBefore = await historyOf(foreign.secondReportId);
      await assertHidden(
        "PATCH",
        (id) => `/api/reports/${id}/status`,
        foreign.secondReportId,
        cookie,
        foreign,
        () => ({ status: "processing", note: "intento ajeno" }),
      );
      assert.deepEqual(await reportRow(foreign.secondReportId), before, "foreign report untouched");
      assert.deepEqual(await historyOf(foreign.secondReportId), historyBefore, "no history written");

      const allowed = await send("PATCH", `/api/reports/${own.secondReportId}/status`, cookie, { status: "processing" });
      assert.equal(allowed.statusCode, 200, allowed.body);
      assert.equal((await reportRow(own.secondReportId)).currentStatus, "processing");
      const events = await db
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.clinicId, own.id), eq(auditLog.reportId, own.secondReportId)));
      assert.equal(events.some((row) => row.event === "report.status.changed"), true, "own change audited");
    }

    const untrusted = await send(
      "PATCH",
      `/api/reports/${A.reportId}/status`,
      cookieA,
      { status: "delivered" },
      "https://evil.invalid",
    );
    assert.equal(untrusted.statusCode, 403, untrusted.body);
    assert.equal((await reportRow(A.reportId)).currentStatus, "ready", "untrusted origin never mutates");
  });

  // ------------------------------------------------------- report access tokens
  const accessTokens: Record<"A" | "B", { id: number; raw: string }> = { A: { id: 0, raw: "" }, B: { id: 0, raw: "" } };
  await t.test("Report access tokens: crear, listar, leer y revocar sólo los propios", async () => {
    for (const { own, cookie } of directions) {
      const created = await send("POST", "/api/report-access-tokens", cookie, { reportId: own.reportId });
      assert.equal(created.statusCode, 201, created.body);
      const body = created.json<Json>();
      accessTokens[own.label] = { id: body.reportAccessToken.id, raw: body.token };
      secrets.push(body.token);
    }

    for (const { own, foreign, cookie } of directions) {
      const before = await accessTokensOf(foreign.id);

      const list = await get("/api/report-access-tokens?limit=100", cookie);
      assert.equal(list.statusCode, 200, list.body);
      assert.deepEqual(
        list.json<Json>().reportAccessTokens.map((row: Json) => row.id),
        [accessTokens[own.label].id],
      );
      const filtered = await get(`/api/report-access-tokens?reportId=${foreign.reportId}&clinicId=${foreign.id}`, cookie);
      assert.equal(filtered.statusCode, 200, filtered.body);
      assert.deepEqual(filtered.json<Json>().reportAccessTokens, []);

      assert.equal((await get(`/api/report-access-tokens/${accessTokens[own.label].id}`, cookie)).statusCode, 200);
      const foreignTokenId = accessTokens[foreign.label].id;
      await assertHidden("GET", (id) => `/api/report-access-tokens/${id}`, foreignTokenId, cookie, foreign);
      await assertHidden("PATCH", (id) => `/api/report-access-tokens/${id}/revoke`, foreignTokenId, cookie, foreign);
      await assertHidden("POST", () => "/api/report-access-tokens", foreign.reportId, cookie, foreign, () => ({
        reportId: foreign.reportId,
      }));
      assert.deepEqual(await accessTokensOf(foreign.id), before, "foreign tokens untouched, none added");
      assert.deepEqual(
        (await accessTokensOf(own.id)).map((row) => row.id),
        [accessTokens[own.label].id],
        "no token minted over a foreign report",
      );
    }
  });

  // ------------------------------------------------------------- CT-09 / CT-10
  await t.test("CT-09/CT-10 · token público: su informe; inválido, revocado o cruzado sin disclosure", async () => {
    for (const { own, foreign } of directions) {
      signedPaths.length = 0;
      const response = await get(`/api/public/report-access/${accessTokens[own.label].raw}`);
      assert.equal(response.statusCode, 200, response.body);
      assert.equal(response.body.includes(own.marker), true);
      assert.equal(response.body.includes(foreign.marker), false);
      assert.deepEqual([...new Set(signedPaths)], [own.storagePath("principal")]);
    }

    const unknown = await get(`/api/public/report-access/${"0".repeat(64)}`);
    assert.equal(unknown.statusCode, 404, unknown.body);

    const revoked = await send("PATCH", `/api/report-access-tokens/${accessTokens.A.id}/revoke`, cookieA);
    assert.equal(revoked.statusCode, 200, revoked.body);
    signedPaths.length = 0;
    const afterRevoke = await get(`/api/public/report-access/${accessTokens.A.raw}`);
    assert.equal(afterRevoke.statusCode, 404, afterRevoke.body);
    assert.deepEqual(withoutRequestId(afterRevoke.body), withoutRequestId(unknown.body), "revoked == unknown");

    // Inconsistent row (token of A pointing at a report of B): must fail closed.
    await db.update(reportAccessTokens).set({ reportId: B.secondReportId }).where(eq(reportAccessTokens.id, accessTokens.B.id));
    await db.update(reportAccessTokens).set({ clinicId: A.id }).where(eq(reportAccessTokens.id, accessTokens.B.id));
    const crossed = await get(`/api/public/report-access/${accessTokens.B.raw}`);
    assert.equal(crossed.statusCode, 404, crossed.body);
    assert.deepEqual(withoutRequestId(crossed.body), withoutRequestId(unknown.body));
    assert.deepEqual(signedPaths, [], "nothing signed for revoked or crossed tokens");
  });

  // ---------------------------------------------------------- particular tokens
  const particular: Record<"A" | "B", { id: number; cookie: string }> = { A: { id: 0, cookie: "" }, B: { id: 0, cookie: "" } };
  const particularPayload = (tenant: Tenant, reportId: number): Json => ({
    recipientEmail: `particular-${tenant.label.toLowerCase()}@example.invalid`,
    tutorLastName: `Tutor ${tenant.marker}`,
    petName: `Mascota ${tenant.marker}`,
    petAge: "4",
    petBreed: "mestizo",
    petSex: "hembra",
    petSpecies: "canino",
    sampleLocation: "zona sintetica",
    sampleEvolution: "evolucion sintetica",
    extractionDate: "2026-01-02",
    shippingDate: "2026-01-03",
    reportId,
  });

  await t.test("Particular tokens: la clínica sólo crea, lee y vincula dentro de su tenant", async () => {
    const rawTokens: Record<string, string> = {};
    for (const { own, cookie } of directions) {
      const created = await send("POST", "/api/particular-tokens", cookie, particularPayload(own, own.reportId));
      assert.equal(created.statusCode, 201, created.body);
      const body = created.json<Json>();
      particular[own.label].id = body.particularToken.id;
      rawTokens[own.label] = body.token;
      secrets.push(body.token);
    }

    for (const { own, foreign, cookie } of directions) {
      const before = await particularTokensOf(foreign.id);
      const ownBefore = await particularTokensOf(own.id);

      const list = await get(`/api/particular-tokens?limit=100&clinicId=${foreign.id}`, cookie);
      assert.equal(list.statusCode, 200, list.body);
      assert.deepEqual(list.json<Json>().particularTokens.map((row: Json) => row.id), [particular[own.label].id]);
      assertNoForeignData(list.body, foreign, "particular token list");

      const foreignTokenId = particular[foreign.label].id;
      await assertHidden("GET", (id) => `/api/particular-tokens/${id}`, foreignTokenId, cookie, foreign);
      await assertHidden("PATCH", (id) => `/api/particular-tokens/${id}/report`, foreignTokenId, cookie, foreign, () => ({
        reportId: null,
      }));
      await assertHidden("PATCH", () => `/api/particular-tokens/${particular[own.label].id}/report`, foreign.reportId, cookie, foreign, (id) => ({
        reportId: id,
      }));
      const overForeignReport = await send("POST", "/api/particular-tokens", cookie, particularPayload(own, foreign.reportId));
      assert.equal(overForeignReport.statusCode, 404, overForeignReport.body);
      assertNoForeignData(overForeignReport.body, foreign, "create over foreign report");

      assert.deepEqual(await particularTokensOf(foreign.id), before, "foreign particular tokens untouched");
      assert.deepEqual(await particularTokensOf(own.id), ownBefore, "own token not relinked, none added");

      const relink = await send("PATCH", `/api/particular-tokens/${particular[own.label].id}/report`, cookie, {
        reportId: own.reportId,
      });
      assert.equal(relink.statusCode, 200, relink.body);

      const login = await send("POST", "/api/particular/auth/login", undefined, { token: rawTokens[own.label] });
      assert.equal(login.statusCode, 200, login.body);
      particular[own.label].cookie = sessionCookie(login, ENV.particularCookieName);
    }
  });

  // ------------------------------------------------------------- CT-07 / CT-08
  await t.test("CT-07/CT-08 · particular: sólo su informe vinculado, selectores ajenos ignorados", async () => {
    for (const { own, foreign } of directions) {
      const cookie = particular[own.label].cookie;
      const me = await get(`/api/particular/auth/me?clinicId=${foreign.id}`, cookie);
      assert.equal(me.statusCode, 200, me.body);
      assert.equal(me.body.includes(own.marker), true);
      assert.equal(me.body.includes(foreign.marker), false);

      for (const path of ["preview-url", "download-url"]) {
        signedPaths.length = 0;
        const response = await get(
          `/api/particular/auth/report/${path}?reportId=${foreign.reportId}&clinicId=${foreign.id}`,
          cookie,
        );
        assert.equal(response.statusCode, 200, response.body);
        assert.deepEqual(signedPaths, [own.storagePath("principal")], "hostile selector never changes the report");
      }
      assert.equal((await get(`/api/reports/${foreign.reportId}`, cookie)).statusCode, 401, "no clinic realm");
    }

    // Inconsistent row (particular token of A pointing at a report of B): fail closed.
    await db.update(particularTokens).set({ reportId: B.secondReportId }).where(eq(particularTokens.id, particular.A.id));
    signedPaths.length = 0;
    for (const path of ["preview-url", "download-url"]) {
      const crossed = await get(`/api/particular/auth/report/${path}`, particular.A.cookie);
      assert.equal(crossed.statusCode, 404, crossed.body);
      assertNoForeignData(crossed.body, B, path);
    }
    const crossedMe = await get("/api/particular/auth/me", particular.A.cookie);
    assertNoForeignData(crossedMe.body, B, "me with crossed link");
    assert.deepEqual(signedPaths, [], "nothing signed for the foreign report");
    await db.update(particularTokens).set({ reportId: A.reportId }).where(eq(particularTokens.id, particular.A.id));
  });

  // ------------------------------------------------------------- study tracking
  await t.test("Seguimientos y notificaciones: clínica y particular acotados a su identidad", async () => {
    const tracking: Record<string, { caseId: number; notificationId: number }> = {};
    for (const tenant of [A, B]) {
      // Creating the particular token already opened its tracking case.
      const [trackingCase] = await db
        .update(studyTrackingCases)
        .set({ notes: `Notas ${tenant.marker}` })
        .where(eq(studyTrackingCases.particularTokenId, particular[tenant.label].id))
        .returning({ id: studyTrackingCases.id, clinicId: studyTrackingCases.clinicId });
      assert.ok(trackingCase);
      assert.equal(trackingCase.clinicId, tenant.id);
      const [notification] = await db
        .insert(studyTrackingNotifications)
        .values({
          studyTrackingCaseId: trackingCase.id,
          clinicId: tenant.id,
          reportId: tenant.reportId,
          particularTokenId: particular[tenant.label].id,
          type: "special_stain_required",
          title: `Aviso ${tenant.marker}`,
          message: `Mensaje ${tenant.marker}`,
        })
        .returning({ id: studyTrackingNotifications.id });
      assert.ok(notification);
      tracking[tenant.label] = { caseId: trackingCase.id, notificationId: notification.id };
    }
    const notificationRow = async (label: string) =>
      (await db.select().from(studyTrackingNotifications).where(eq(studyTrackingNotifications.id, tracking[label]!.notificationId)))[0]!;

    for (const { own, foreign, cookie } of directions) {
      const list = await get(`/api/study-tracking?limit=100&clinicId=${foreign.id}&reportId=${own.reportId}`, cookie);
      assert.equal(list.statusCode, 200, list.body);
      assert.deepEqual(list.json<Json>().trackingCases.map((row: Json) => row.id), [tracking[own.label]!.caseId]);
      for (const query of [`reportId=${foreign.reportId}`, `particularTokenId=${particular[foreign.label].id}`]) {
        const filtered = await get(`/api/study-tracking?${query}`, cookie);
        assert.deepEqual(filtered.json<Json>().trackingCases, [], query);
      }
      assert.equal((await get(`/api/study-tracking/${tracking[own.label]!.caseId}`, cookie)).statusCode, 200);
      await assertHidden("GET", (id) => `/api/study-tracking/${id}`, tracking[foreign.label]!.caseId, cookie, foreign);

      for (const [base, actorCookie] of [
        ["/api/study-tracking", cookie],
        ["/api/particular/study-tracking", particular[own.label].cookie],
      ] as const) {
        const notifications = await get(`${base}/notifications?limit=100&clinicId=${foreign.id}`, actorCookie);
        assert.equal(notifications.statusCode, 200, notifications.body);
        const listed = notifications.json<Json>().notifications as Json[];
        assert.equal(listed.some((row) => row.id === tracking[own.label]!.notificationId), true);
        assert.equal(listed.some((row) => row.id === tracking[foreign.label]!.notificationId), false);
        assertNoForeignData(notifications.body, foreign, `${base}/notifications`);
        await assertHidden(
          "PATCH",
          (id) => `${base}/notifications/${id}/read`,
          tracking[foreign.label]!.notificationId,
          actorCookie,
          foreign,
        );
      }

      const mine = await get(`/api/particular/study-tracking/me?particularTokenId=${particular[foreign.label].id}`, particular[own.label].cookie);
      assert.equal(mine.statusCode, 200, mine.body);
      assert.equal(mine.body.includes(own.marker), true);
      assert.equal(mine.body.includes(foreign.marker), false);
    }

    for (const base of ["/api/study-tracking", "/api/particular/study-tracking"]) {
      await db.update(studyTrackingNotifications).set({ isRead: false, readAt: null }).where(inArray(studyTrackingNotifications.clinicId, clinicIds));
      const actorCookie = base === "/api/study-tracking" ? cookieA : particular.A.cookie;
      const readAll = await send("PATCH", `${base}/notifications/read-all`, actorCookie);
      assert.equal(readAll.statusCode, 200, readAll.body);
      assert.equal((await notificationRow("A")).isRead, true, `${base}: own acknowledged`);
      assert.equal((await notificationRow("B")).isRead, false, `${base}: foreign untouched`);
    }
  });

  // --------------------------------------------------------------------- CT-11
  await t.test("CT-11 · auditoría de clínica y particular: sólo eventos propios", async () => {
    for (const { own, foreign, cookie } of directions) {
      for (const query of ["limit=100", `limit=100&clinicId=${foreign.id}`]) {
        const response = await get(`/api/clinic/audit-log?${query}`, cookie);
        assert.equal(response.statusCode, 200, response.body);
        const items = response.json<{ items: Array<{ clinicId: number }> }>().items;
        assert.ok(items.length > 0, "own events visible");
        assert.deepEqual([...new Set(items.map((item) => item.clinicId))], [own.id], query);
        assertNoForeignData(response.body, foreign, "clinic audit");
      }
      const filtered = await get(`/api/clinic/audit-log?reportId=${foreign.reportId}`, cookie);
      assert.deepEqual(filtered.json<Json>().items, []);

      const csv = await get(`/api/clinic/audit-log/export.csv?clinicId=${foreign.id}`, cookie);
      assert.equal(csv.statusCode, 200, csv.body);
      assertNoForeignData(csv.body, foreign, "clinic audit export");

      const mine = await get(`/api/particular/audit-log?limit=100&clinicId=${foreign.id}`, particular[own.label].cookie);
      assert.equal(mine.statusCode, 200, mine.body);
      assertNoForeignData(mine.body, foreign, "particular audit");
      const mineItems = mine.json<{ items: Array<{ clinicId: number }> }>().items;
      assert.ok(mineItems.length > 0, "own particular events visible");
      assert.deepEqual([...new Set(mineItems.map((item) => item.clinicId))], [own.id]);
    }
  });

  // SEC-20-F1 regression: particular and report access token ids come from
  // different sequences and must never be compared with each other.
  await t.test(
    "CT-11 · particular: la colisión de ids no expone auditoría de otra clínica",
    async () => {
      // Negative ids never collide with either sequence.
      const sharedId = -(1 + Math.floor(Math.random() * 1_000_000_000));
      const rawParticular = randomBytes(32).toString("hex");
      const rawPublic = randomBytes(32).toString("hex");
      const { recipientEmail: _email, reportId: _reportId, extractionDate: _extraction, shippingDate: _shipping, ...pet } =
        particularPayload(A, A.reportId);
      await db.insert(particularTokens).values({
        ...(pet as { tutorLastName: string; petName: string; petAge: string; petBreed: string; petSex: string; petSpecies: string; sampleLocation: string; sampleEvolution: string }),
        id: sharedId,
        clinicId: A.id,
        reportId: A.reportId,
        tokenHash: hashSessionToken(rawParticular),
        tokenLast4: rawParticular.slice(-4),
        extractionDate: new Date("2026-01-02T00:00:00.000Z"),
        shippingDate: new Date("2026-01-03T00:00:00.000Z"),
      });
      await db.insert(reportAccessTokens).values({
        id: sharedId,
        clinicId: B.id,
        reportId: B.reportId,
        tokenHash: hashSessionToken(rawPublic),
        tokenLast4: rawPublic.slice(-4),
      });

      const access = await get(`/api/public/report-access/${rawPublic}`);
      assert.equal(access.statusCode, 200, access.body);
      const login = await send("POST", "/api/particular/auth/login", undefined, { token: rawParticular });
      assert.equal(login.statusCode, 200, login.body);
      const cookie = sessionCookie(login, ENV.particularCookieName);

      const response = await get("/api/particular/audit-log?limit=100", cookie);
      assert.equal(response.statusCode, 200, response.body);
      const items = response.json<{
        items: Array<{ clinicId: number; actorType: string; metadata: { particularTokenId?: number } }>;
      }>().items;
      assert.ok(items.length > 0, "particular A sees its own events");
      for (const item of items) {
        assert.equal(item.clinicId, A.id);
        assert.equal(item.actorType, "particular_token");
        assert.equal(item.metadata.particularTokenId, sharedId);
      }

      const csv = await get("/api/particular/audit-log/export.csv", cookie);
      assert.equal(csv.statusCode, 200, csv.body);
      assert.equal(csv.body.includes("auth.particular.login.succeeded"), true, "own event exported");
      assert.equal(csv.body.includes("report.public_accessed"), false, "foreign event not exported");
    },
  );

  // ------------------------------------------------------------ public profile
  await t.test("Perfil de clínica: selectores ajenos en query y body no mueven el tenant", async () => {
    const profileOf = async (clinicId: number) =>
      (await db.select().from(clinicPublicProfiles).where(eq(clinicPublicProfiles.clinicId, clinicId)))[0]!;
    for (const { own, foreign, cookie } of directions) {
      const before = await profileOf(foreign.id);
      const read = await get(`/api/clinic/profile?clinicId=${foreign.id}`, cookie);
      assert.equal(read.statusCode, 200, read.body);
      assert.equal(read.body.includes(own.marker), true);
      assert.equal(read.body.includes(foreign.marker), false);

      const patched = await send("PATCH", `/api/clinic/profile?clinicId=${foreign.id}`, cookie, {
        clinicId: foreign.id,
        aboutText: `Texto ${own.marker}`,
      });
      assert.equal(patched.statusCode, 200, patched.body);
      assert.equal(patched.body.includes(foreign.marker), false);
      assert.equal((await profileOf(own.id)).aboutText, `Texto ${own.marker}`);
      assert.deepEqual(await profileOf(foreign.id), before, "foreign profile untouched");
    }
  });

  // --------------------------------------------------------------------- CT-12
  await t.test("CT-12 · export de auditoría admin sin secretos y vedado a clínica", async () => {
    const adminUsername = `admin-xt-${suffix}`;
    const [admin] = await db
      .insert(adminUsers)
      .values({ username: adminUsername, passwordHash: await hashPassword(password) })
      .returning({ id: adminUsers.id });
    assert.ok(admin);
    adminIds.push(admin.id);
    const login = await send("POST", "/api/admin/auth/login", undefined, { username: adminUsername, password });
    assert.equal(login.statusCode, 200, login.body);
    const adminCookie = sessionCookie(login, ENV.adminCookieName);

    const tokenHashes = [
      ...(await db.select({ hash: reportAccessTokens.tokenHash }).from(reportAccessTokens).where(inArray(reportAccessTokens.clinicId, clinicIds))),
      ...(await db.select({ hash: particularTokens.tokenHash }).from(particularTokens).where(inArray(particularTokens.clinicId, clinicIds))),
    ].map((row) => row.hash);

    for (const tenant of [A, B]) {
      for (const url of [`/api/admin/audit-log?clinicId=${tenant.id}`, `/api/admin/audit-log/export.csv?clinicId=${tenant.id}`]) {
        const response = await get(url, adminCookie);
        assert.equal(response.statusCode, 200, response.body);
        assert.equal(response.body.includes("report.status.changed"), true, `${url}: export carries events`);
        for (const secret of [...secrets, ...tokenHashes, "synthetic/xtenant/", SIGNED_PREFIX]) {
          assert.equal(response.body.includes(secret), false, `${url}: no secret material`);
        }
        for (const cookie of [cookieA, cookieB, particular.A.cookie, particular.B.cookie]) {
          assert.equal((await get(url, cookie)).statusCode, 401, `${url}: admin realm only`);
        }
      }
    }
  });

  // -------------------------------------------------------- logout + CT-16
  await t.test("Logout invalida sólo la sesión propia", async () => {
    const logout = await send("POST", "/api/auth/logout", cookieA);
    assert.equal(logout.statusCode, 200, logout.body);
    assert.equal((await get("/api/auth/me", cookieA)).statusCode, 401);
    assert.equal((await get(`/api/reports/${A.reportId}`, cookieA)).statusCode, 401);
    assert.equal((await get("/api/auth/me", cookieB)).statusCode, 200);
  });

  await t.test("CT-16 (parcial) · los logs del proceso no contienen secretos", () => {
    const output = logLines.join("\n");
    assert.ok(logLines.length > 0, "log capture saw the run");
    for (const secret of [...secrets, SIGNED_PREFIX, "synthetic/xtenant/"]) {
      assert.equal(output.includes(secret), false, "no secret material in logs");
    }
  });
});
