import assert from "node:assert/strict";
import crypto from "node:crypto";
import test, { after } from "node:test";

import { eq, inArray } from "drizzle-orm";

process.env.SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY ??= "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-role-key";

const databaseUrl = process.env.SUPABASE_DB_URL?.trim() ?? process.env.DATABASE_URL?.trim();
const target = databaseUrl ? new URL(databaseUrl) : undefined;

if (!target || !["localhost", "127.0.0.1"].includes(target.hostname) || target.pathname !== "/portal_vetneb_ci") {
  throw new Error("Requiere DATABASE_URL o SUPABASE_DB_URL para la DB aislada portal_vetneb_ci");
}

const { db, pgClient, closeDbConnection } = await import("../../../server/db.ts");
after(closeDbConnection);

const { adminUsers, clinics, clinicUsers, particularTokens, pushSubscriptions, reports } = await import(
  "../../../drizzle/schema.ts"
);
const seals = await import("../../../server/features/reports/infrastructure/report-seal-repository.ts");
const push = await import(
  "../../../server/features/push-notifications/infrastructure/push-subscription-repository.ts"
);

const RUN = `sello-${process.pid}-${Date.now()}`;
const NOW = new Date();
const keys = (id: string | number) => ({ endpoint: `https://fcm.googleapis.com/${RUN}/${id}`, p256dh: "p", auth: "a" });

test("sellos y avisos sobre la base real", async (t) => {
  const clinicIds: number[] = [];
  const [admin] = await db.insert(adminUsers).values({ username: RUN, passwordHash: "synthetic" }).returning();

  t.after(async () => {
    await db.delete(reports).where(inArray(reports.clinicId, clinicIds));
    await db.delete(clinics).where(inArray(clinics.id, clinicIds));
    await db.delete(adminUsers).where(eq(adminUsers.id, admin.id));
  });

  for (const name of ["A", "B"]) {
    const [{ id }] = await pgClient<Array<{ id: number }>>`
      insert into clinics (clinic_id, name) values (${`${RUN}-${name}`}, ${`Clínica ${name}`}) returning id`;
    clinicIds.push(id);
  }
  const [clinicId, otherClinicId] = clinicIds;

  const [report] = await db
    .insert(reports)
    .values({ clinicId, studyType: "Citología", storagePath: RUN, statusChangedByAdminUserId: admin.id })
    .returning();
  const addUser = async (clinic: number, name: string, disabledAt: Date | null = null) => {
    const [user] = await db
      .insert(clinicUsers)
      .values({ clinicId: clinic, username: `${RUN}-${name}`, passwordHash: "synthetic", disabledAt })
      .returning();
    return { kind: "clinic", clinicUserId: user.id } as const;
  };
  const addAccess = async (name: string, change: Partial<typeof particularTokens.$inferInsert> = {}) => {
    const hash = crypto.createHash("sha256").update(`${RUN}-${name}`).digest("hex");
    const [access] = await db
      .insert(particularTokens)
      .values({
        clinicId,
        reportId: report.id,
        tokenHash: hash,
        tokenLast4: hash.slice(-4),
        tutorLastName: "Sintetico",
        petName: "Mascota",
        petAge: "3",
        petBreed: "Mestizo",
        petSex: "M",
        petSpecies: "Canino",
        sampleLocation: "Piel",
        sampleEvolution: "Una semana",
        extractionDate: NOW,
        shippingDate: NOW,
        ...change,
      })
      .returning();
    return { kind: "particular", particularTokenId: access.id } as const;
  };
  const recipients = async () =>
    (await push.listReportPushSubscriptions({ clinicId, reportId: report.id, now: NOW }))
      .map(({ endpoint, audience }) => `${audience}:${endpoint.split("/").pop()}`)
      .sort();

  await t.test("un código encuentra su informe y se va con la transacción que falla", async () => {
    await seals.probeReportSealStorage();
    const seal = { code: `${Date.now()}`.padStart(20, "0"), sha256: "ab".repeat(32) };

    await assert.rejects(
      db.transaction(async (tx) => {
        await seals.insertReportSealWithinTransaction(tx, report.id, seal);
        throw new Error("falla posterior");
      }),
      /falla posterior/,
    );
    assert.equal(await seals.findSealedReportByCode(seal.code), null);

    await seals.insertReportSeal(report.id, seal);
    // Como lo escribiría una persona: con guiones y una letra O.
    const found = await seals.findSealedReportByCode(seal.code.replace("0", "o").replace(/.{5}(?=.)/g, "$&-"));
    assert.equal(await seals.findSealedReportByCode("nada"), null);
    assert.ok(found?.issuedAt instanceof Date);
    assert.deepEqual({ ...found, issuedAt: null }, {
      clinicName: "Clínica A",
      studyType: "Citología",
      issuedAt: null,
      sha256: seal.sha256,
    });
  });

  await t.test("se avisa a la clínica del informe y a los particulares con acceso vigente", async () => {
    await push.savePushSubscription(await addUser(clinicId, "activo"), keys("usuario"));
    await push.savePushSubscription(await addUser(clinicId, "baja", NOW), keys("usuario-baja"));
    await push.savePushSubscription(await addUser(otherClinicId, "ajeno"), keys("otra-clinica"));
    await push.savePushSubscription(await addAccess("vigente"), keys("familia"));
    await push.savePushSubscription(await addAccess("sin-informe", { reportId: null }), keys("otro-informe"));
    await push.savePushSubscription(await addAccess("inactivo", { isActive: false }), keys("inactivo"));
    await push.savePushSubscription(await addAccess("revocado", { revokedAt: NOW }), keys("revocado"));
    await push.savePushSubscription(
      await addAccess("vencido", { expiresAt: new Date(NOW.getTime() - 1000) }),
      keys("vencido"),
    );

    assert.deepEqual(await recipients(), ["clinic:usuario", "particular:familia"]);

    await db.update(clinics).set({ disabledAt: NOW }).where(eq(clinics.id, clinicId));
    assert.deepEqual(await recipients(), ["particular:familia"]);
    await db.update(clinics).set({ disabledAt: null }).where(eq(clinics.id, clinicId));
  });

  await t.test("un navegador tiene un solo dueño y sólo él lo da de baja", async () => {
    const first = await addUser(clinicId, "primero");
    const second = await addUser(otherClinicId, "segundo");
    const { endpoint } = keys("compartido");

    await push.savePushSubscription(first, keys("compartido"));
    assert.ok((await recipients()).includes("clinic:compartido"));
    await push.savePushSubscription(second, keys("compartido"));
    assert.equal((await recipients()).includes("clinic:compartido"), false);

    await push.deletePushSubscription(first, endpoint);
    assert.deepEqual(
      [await push.hasPushSubscription(first, endpoint), await push.hasPushSubscription(second, endpoint)],
      [false, true],
    );
    await push.deletePushSubscription(second, endpoint);
    assert.equal(await push.hasPushSubscription(second, endpoint), false);
  });

  await t.test("cada dueño conserva sus diez equipos más nuevos", async () => {
    const owner = await addUser(clinicId, "muchos");
    for (let index = 0; index < 12; index += 1) await push.savePushSubscription(owner, keys(`n${index}`));

    const rows = await db
      .select({ endpoint: pushSubscriptions.endpoint, id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.clinicUserId, owner.clinicUserId));
    assert.deepEqual(
      rows.map(({ endpoint }) => Number(endpoint.split("/n")[1])).sort((a, b) => a - b),
      [2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    );

    await push.deletePushSubscriptionsById(rows.map(({ id }) => id));
    await push.deletePushSubscriptionsById([]);
    assert.equal((await recipients()).some((entry) => entry.startsWith("clinic:n")), false);
  });

  await t.test("borrar al dueño borra su suscripción", async () => {
    const owner = await addUser(clinicId, "borrado");
    await push.savePushSubscription(owner, keys("borrado"));
    await db.delete(clinicUsers).where(eq(clinicUsers.id, owner.clinicUserId));
    assert.equal((await recipients()).includes("clinic:borrado"), false);
  });
});
