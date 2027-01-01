import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";

import "dotenv/config";
import { and, eq, inArray, sql } from "drizzle-orm";

process.env.NODE_ENV ??= "development";
process.env.SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY ??= "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-role-key";

// Ambas URLs deben nombrar la DB local aislada: este spec nunca reescribe el
// entorno, se niega a correr en cualquier otro lado (ejecutarlo es R3 manual).
for (const name of ["DATABASE_URL", "SUPABASE_DB_URL"] as const) {
  const value = process.env[name]?.trim();
  const target = value ? new URL(value) : undefined;
  if (
    !target ||
    !["localhost", "127.0.0.1"].includes(target.hostname) ||
    target.pathname !== "/portal_vetneb_ci"
  ) {
    throw new Error(
      `SEC-13 requiere ${name} apuntando a la DB aislada portal_vetneb_ci`,
    );
  }
}

const {
  db,
  closeDbConnection,
  getAdminUserByUsername,
  getClinicUserByUsername,
  createActiveSession,
} = await import("../../../server/db.ts");
const {
  activeSessions,
  adminSessions,
  adminUsers,
  auditLog,
  clinics,
  clinicUsers,
  particularTokens,
  pushSubscriptions,
} = await import("../../../drizzle/schema.ts");
const { createAccountDisableService } = await import(
  "../../../server/features/account-disable/application/account-disable-service.ts"
);
const { accountDisableRepository } = await import(
  "../../../server/features/account-disable/infrastructure/account-disable-repository.ts"
);
const { listAdminClinics } = await import(
  "../../../server/features/clinics/infrastructure/admin-clinics-repository.ts"
);
const { getParticularTokenByTokenHash, getParticularTokenById } = await import(
  "../../../server/features/particular-access/infrastructure/particular-access-repository.ts"
);

// SEC-13 contra PostgreSQL real: deshabilitar y reactivar cuentas es atómico,
// revoca sólo lo que corresponde, deja rastro de auditoría y se refleja en las
// lecturas de identidad, los listados y los accesos de terceros. Datos
// sintéticos, eliminados al final.

const service = createAccountDisableService({
  repository: accountDisableRepository,
  mfaRequired: false,
});

const suffix = `${process.pid}-${Date.now()}`;
const FUTURE = new Date(Date.now() + 48 * 3_600_000);
const HASH = "x".repeat(60);
const randomHash = () => randomBytes(32).toString("hex");

const auditContext = {
  method: "POST",
  originalUrl: "/api/admin/test",
  ip: "127.0.0.1",
  headers: {},
  requestId: `sec13-${suffix}`,
};

test("SEC-13-DB: deshabilitar y reactivar cuentas contra PostgreSQL real", async (t) => {
  const clinicIds: number[] = [];
  const adminIds: number[] = [];
  const clinicUserIds: number[] = [];
  t.after(async () => {
    try {
      if (clinicUserIds.length > 0) {
        await db.delete(auditLog).where(inArray(auditLog.targetClinicUserId, clinicUserIds));
      }
      if (clinicIds.length > 0) {
        await db.delete(auditLog).where(inArray(auditLog.clinicId, clinicIds));
        await db.delete(clinics).where(inArray(clinics.id, clinicIds));
      }
      if (adminIds.length > 0) {
        await db.delete(auditLog).where(inArray(auditLog.targetAdminUserId, adminIds));
        await db.delete(adminUsers).where(inArray(adminUsers.id, adminIds));
      }
    } finally {
      await closeDbConnection();
    }
  });

  async function createClinic(label: string) {
    // drizzle/schema.ts omite clinics.clinic_id (NOT NULL UNIQUE): SQL crudo.
    const inserted = (await db.execute(
      sql`insert into clinics (clinic_id, name) values (${`sec13-${label}-${suffix}`}, ${`sec13-${label}-${suffix}`}) returning id`,
    )) as unknown as Array<{ id: number }>;
    clinicIds.push(inserted[0].id);
    return inserted[0].id;
  }

  async function createClinicUser(clinicId: number, label: string, role = "clinic_staff") {
    const [user] = await db
      .insert(clinicUsers)
      .values({
        clinicId,
        username: `sec13-${label}-${suffix}`,
        passwordHash: HASH,
        role: role as "clinic_staff",
      })
      .returning({ id: clinicUsers.id, username: clinicUsers.username });
    clinicUserIds.push(user.id);
    return user;
  }

  async function createClinicSession(clinicUserId: number) {
    await db
      .insert(activeSessions)
      .values({ clinicUserId, tokenHash: randomHash(), expiresAt: FUTURE });
  }

  async function createAdmin(label: string) {
    const [admin] = await db
      .insert(adminUsers)
      .values({ username: `sec13-${label}-${suffix}`, passwordHash: HASH })
      .returning({ id: adminUsers.id, username: adminUsers.username });
    adminIds.push(admin.id);
    return admin;
  }

  async function createAdminSession(adminUserId: number) {
    await db.insert(adminSessions).values({
      adminUserId,
      tokenHash: randomHash(),
      expiresAt: FUTURE,
      lastAccess: new Date(),
    });
  }

  async function countClinicSessions(clinicUserId: number) {
    const rows = await db
      .select({ id: activeSessions.id })
      .from(activeSessions)
      .where(eq(activeSessions.clinicUserId, clinicUserId));
    return rows.length;
  }

  let devices = 0;
  async function createDevice(clinicUserId: number) {
    devices += 1;
    await db.insert(pushSubscriptions).values({
      endpoint: `https://fcm.googleapis.com/sec13-${suffix}/${devices}`,
      p256dh: "p",
      auth: "a",
      clinicUserId,
    });
  }

  async function countDevices(clinicUserId: number) {
    return db.$count(pushSubscriptions, eq(pushSubscriptions.clinicUserId, clinicUserId));
  }

  async function countAdminSessions(adminUserId: number) {
    const rows = await db
      .select({ id: adminSessions.id })
      .from(adminSessions)
      .where(eq(adminSessions.adminUserId, adminUserId));
    return rows.length;
  }

  async function auditEvents(targetClinicUserId: number) {
    const rows = await db
      .select({ event: auditLog.event })
      .from(auditLog)
      .where(eq(auditLog.targetClinicUserId, targetClinicUserId));
    return rows.map((row) => row.event).sort();
  }

  const actor = await createAdmin("actor");
  const other = await createAdmin("other");
  const clinicA = await createClinic("a");
  const clinicB = await createClinic("b");
  const target = await createClinicUser(clinicA, "target");
  const peer = await createClinicUser(clinicA, "peer");
  const foreign = await createClinicUser(clinicB, "foreign");
  for (const id of [target.id, target.id, peer.id, foreign.id]) {
    await createClinicSession(id);
    await createDevice(id);
  }
  const base = { actorAdminUserId: actor.id, auditContext, now: new Date() };

  await t.test("usuario de clínica: revoca sólo sus sesiones, audita y se reactiva", async () => {
    const disabled = await service.disable({
      ...base,
      kind: "clinic_user",
      id: target.id,
      reasonCode: "offboarding",
    });
    assert.deepEqual(
      { status: disabled.status, revoked: "sessionsRevoked" in disabled ? disabled.sessionsRevoked : -1 },
      { status: "disabled", revoked: 2 },
    );
    assert.equal(await countClinicSessions(target.id), 0);
    assert.equal(await countClinicSessions(peer.id), 1);
    assert.equal(await countClinicSessions(foreign.id), 1);
    assert.equal(await getClinicUserByUsername(target.username), undefined);
    assert.ok(await getClinicUserByUsername(peer.username));
    assert.deepEqual(await auditEvents(target.id), ["clinic_user.disabled"]);

    // Un login que ya había pasado la búsqueda no puede crear la sesión.
    let created = true;
    try {
      await createActiveSession({ clinicUserId: target.id, tokenHash: randomHash(), expiresAt: FUTURE });
    } catch {
      created = false;
    }
    assert.equal(created, false);
    assert.equal(await countClinicSessions(target.id), 0);

    assert.deepEqual(
      await service.disable({ ...base, kind: "clinic_user", id: target.id, reasonCode: "other" }),
      { status: "already_disabled" },
    );

    assert.deepEqual(
      await service.enable({ ...base, kind: "clinic_user", id: target.id }),
      { status: "enabled" },
    );
    assert.ok(await getClinicUserByUsername(target.username));
    // Reactivar no restaura sesiones ni avisos por equipo (RR-09).
    assert.equal(await countClinicSessions(target.id), 0);
    assert.deepEqual(
      [await countDevices(target.id), await countDevices(peer.id), await countDevices(foreign.id)],
      [0, 1, 1],
    );
    assert.deepEqual(await auditEvents(target.id), ["clinic_user.disabled", "clinic_user.enabled"]);
  });

  await t.test("clínica: estado derivado, revoca a todos sus usuarios y no toca a otra clínica", async () => {
    await createClinicSession(target.id);
    await createDevice(target.id);
    const result = await service.disable({
      ...base,
      kind: "clinic",
      id: clinicA,
      reasonCode: "billing",
    });
    assert.equal(result.status, "disabled");
    assert.deepEqual(
      [await countDevices(target.id), await countDevices(peer.id), await countDevices(foreign.id)],
      [0, 0, 1],
    );
    assert.equal(await countClinicSessions(target.id), 0);
    assert.equal(await countClinicSessions(peer.id), 0);
    assert.equal(await countClinicSessions(foreign.id), 1);
    // El estado se deriva: los usuarios no quedan marcados.
    assert.equal(await getClinicUserByUsername(peer.username), undefined);
    assert.ok(await getClinicUserByUsername(foreign.username));

    const [row] = await db
      .select({ disabledAt: clinicUsers.disabledAt })
      .from(clinicUsers)
      .where(eq(clinicUsers.id, peer.id));
    assert.equal(row.disabledAt, null);

    const listed = await listAdminClinics({ search: `sec13-a-${suffix}` });
    assert.equal(typeof listed.clinics[0]?.disabledAt, "string");
    assert.equal(listed.clinics[0]?.disabledReasonCode, "billing");

    assert.deepEqual(await service.enable({ ...base, kind: "clinic", id: clinicA }), {
      status: "enabled",
    });
    assert.ok(await getClinicUserByUsername(peer.username));
  });

  await t.test("admin: no se deshabilita a sí mismo y un incidente no se reactiva por la API", async () => {
    await createAdminSession(other.id);
    await createAdminSession(actor.id);

    assert.deepEqual(
      await service.disable({ ...base, kind: "admin_user", id: actor.id, reasonCode: "other" }),
      { status: "self" },
    );
    assert.equal(await countAdminSessions(actor.id), 1);

    const result = await service.disable({
      ...base,
      kind: "admin_user",
      id: other.id,
      reasonCode: "security_incident",
    });
    assert.equal(result.status, "disabled");
    assert.equal(await countAdminSessions(other.id), 0);
    assert.equal(await countAdminSessions(actor.id), 1);
    assert.equal(await getAdminUserByUsername(other.username), undefined);

    assert.deepEqual(
      await service.enable({ ...base, kind: "admin_user", id: other.id }),
      { status: "credentials_reset_required" },
    );
    assert.equal(await getAdminUserByUsername(other.username), undefined);

    // Otro motivo sí se reactiva.
    await db
      .update(adminUsers)
      .set({ disabledReasonCode: "offboarding" })
      .where(eq(adminUsers.id, other.id));
    assert.deepEqual(
      await service.enable({ ...base, kind: "admin_user", id: other.id }),
      { status: "enabled" },
    );
    assert.ok(await getAdminUserByUsername(other.username));
  });

  await t.test("tokens de particulares: sólo un incidente de seguridad los bloquea", async () => {
    const tokenHash = randomHash();
    const [token] = await db
      .insert(particularTokens)
      .values({
        clinicId: clinicA,
        tokenHash,
        tokenLast4: tokenHash.slice(-4),
        tutorLastName: "Sintetico",
        petName: "Sintetico",
        petAge: "1",
        petBreed: "Sintetico",
        petSex: "M",
        petSpecies: "Canino",
        sampleLocation: "Sintetico",
        sampleEvolution: "Sintetico",
        extractionDate: new Date(),
        shippingDate: new Date(),
      })
      .returning({ id: particularTokens.id });

    await service.disable({ ...base, kind: "clinic", id: clinicA, reasonCode: "offboarding" });
    assert.ok(await getParticularTokenByTokenHash(tokenHash));
    await service.enable({ ...base, kind: "clinic", id: clinicA });

    await service.disable({ ...base, kind: "clinic", id: clinicA, reasonCode: "security_incident" });
    assert.equal(await getParticularTokenByTokenHash(tokenHash), undefined);
    // La lectura administrativa sigue viendo el token.
    assert.ok(await getParticularTokenById(token.id));

    // Un motivo nulo con la clínica deshabilitada no bloquea (IS NOT DISTINCT FROM).
    await db
      .update(clinics)
      .set({ disabledReasonCode: null })
      .where(and(eq(clinics.id, clinicA)));
    assert.ok(await getParticularTokenByTokenHash(tokenHash));
    await db
      .update(clinics)
      .set({ disabledReasonCode: "security_incident" })
      .where(eq(clinics.id, clinicA));

    await service.enable({ ...base, kind: "clinic", id: clinicA });
    assert.ok(await getParticularTokenByTokenHash(tokenHash));
  });
});
