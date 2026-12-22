import assert from "node:assert/strict";
import test from "node:test";

import {
  createAccountDisableService,
  isDisableReasonCode,
  type AccountDisableTransaction,
  type AdminLockRow,
  type DisableTarget,
  type DisableTargetKind,
} from "../../../../server/features/account-disable/application/account-disable-service.ts";

const NOW = new Date("2026-12-22T10:00:00.000Z");

type World = {
  admins?: AdminLockRow[];
  targets?: Partial<Record<DisableTargetKind, DisableTarget | null>>;
  otherOwners?: number;
  auditFails?: boolean;
};

function build(world: World, mfaRequired = false) {
  const calls: string[] = [];
  const audits: Array<Record<string, unknown>> = [];
  const states: Array<Record<string, unknown>> = [];
  let rolledBack = false;
  const tx: AccountDisableTransaction = {
    async lockAdmins() {
      calls.push("lock");
      return world.admins ?? [];
    },
    async findTarget(kind) {
      calls.push("find");
      return world.targets?.[kind] ?? null;
    },
    async countOtherActiveOwners() {
      calls.push("owners");
      return world.otherOwners ?? 0;
    },
    async setState(_kind, _id, state) {
      calls.push("set");
      states.push({ ...state });
    },
    async revokeSessions() {
      calls.push("revoke");
      return 3;
    },
    async audit(input) {
      calls.push("audit");
      if (world.auditFails) {
        throw new Error("audit down");
      }
      audits.push({ event: input.event, ...input.metadata });
    },
  };
  const service = createAccountDisableService({
    repository: {
      async transact(_scope, fn) {
        try {
          return await fn(tx);
        } catch (error) {
          rolledBack = true;
          throw error;
        }
      },
    },
    mfaRequired,
  });

  return { service, calls, audits, states, rolled: () => rolledBack };
}

const active = (id: number, hasActiveCredential = true): AdminLockRow => ({
  id,
  disabledAt: null,
  hasActiveCredential,
});
const target = (extra: Partial<DisableTarget> = {}): DisableTarget => ({
  id: 9,
  disabledAt: null,
  reasonCode: null,
  clinicId: 4,
  role: null,
  ...extra,
});
const base = {
  id: 9,
  reasonCode: "offboarding" as const,
  actorAdminUserId: 1,
  auditContext: {},
  now: NOW,
};

test("el catálogo de motivos es cerrado", () => {
  assert.equal(isDisableReasonCode("billing"), true);
  assert.equal(isDisableReasonCode("porque sí"), false);
  assert.equal(isDisableReasonCode(undefined), false);
});

test("nadie se deshabilita a sí mismo y no se toca la base", async () => {
  const w = build({ admins: [active(1), active(2)], targets: { admin_user: target({ id: 1 }) } });
  const result = await w.service.disable({ ...base, kind: "admin_user", id: 1 });

  assert.equal(result.status, "self");
  assert.deepEqual(w.calls, []);
});

test("no se deshabilita al último admin utilizable", async () => {
  const alone = build({ admins: [active(1), active(9)], targets: { admin_user: target() } });
  // sólo queda el actor (1): el objetivo (9) sale, el actor es el único restante
  assert.equal(
    (await alone.service.disable({ ...base, kind: "admin_user" })).status,
    "disabled",
  );

  const none = build({ admins: [active(9)], targets: { admin_user: target() } });

  assert.equal((await none.service.disable({ ...base, kind: "admin_user" })).status, "last_admin");
  assert.deepEqual(none.states, []);
});

test("con MFA obligatorio sólo cuentan los admins con autenticador activo", async () => {
  const world = {
    admins: [active(1, false), active(9)],
    targets: { admin_user: target() },
  };

  assert.equal(
    (await build(world, true).service.disable({ ...base, kind: "admin_user" })).status,
    "last_admin",
  );
  assert.equal(
    (await build(world, false).service.disable({ ...base, kind: "admin_user" })).status,
    "disabled",
  );
});

test("los admins ya deshabilitados no cuentan como restantes", async () => {
  const w = build({
    admins: [{ id: 1, disabledAt: NOW, hasActiveCredential: true }, active(9)],
    targets: { admin_user: target() },
  });

  assert.equal((await w.service.disable({ ...base, kind: "admin_user" })).status, "last_admin");
});

test("objetivo inexistente o ya deshabilitado", async () => {
  assert.equal(
    (await build({ targets: {} }).service.disable({ ...base, kind: "clinic" })).status,
    "not_found",
  );
  assert.equal(
    (
      await build({ targets: { clinic: target({ disabledAt: NOW }) } }).service.disable({
        ...base,
        kind: "clinic",
      })
    ).status,
    "already_disabled",
  );
});

test("deshabilitar marca, revoca y audita en ese orden dentro de la misma transacción", async () => {
  const w = build({ targets: { clinic: target() } });
  const result = await w.service.disable({ ...base, kind: "clinic" });

  assert.deepEqual(result, { status: "disabled", sessionsRevoked: 3, lastOwner: false });
  assert.deepEqual(w.calls, ["find", "set", "revoke", "audit"]);
  assert.deepEqual(w.states, [{ disabledAt: NOW, byAdminUserId: 1, reasonCode: "offboarding" }]);
  assert.deepEqual(w.audits, [
    { event: "clinic.disabled", reasonCode: "offboarding", sessionsRevoked: 3 },
  ]);
});

test("si la auditoría falla, la operación entera se revierte", async () => {
  const w = build({ targets: { clinic: target() }, auditFails: true });
  let failed = false;

  try {
    await w.service.disable({ ...base, kind: "clinic" });
  } catch {
    failed = true;
  }

  assert.equal(failed, true);
  assert.equal(w.rolled(), true);
});

test("deshabilitar al último clinic_owner se permite y avisa; con otro dueño o un staff, no", async () => {
  const last = build({
    targets: { clinic_user: target({ role: "clinic_owner" }) },
    otherOwners: 0,
  });

  assert.deepEqual(await last.service.disable({ ...base, kind: "clinic_user" }), {
    status: "disabled",
    sessionsRevoked: 3,
    lastOwner: true,
  });
  assert.equal(last.audits[0].lastOwner, true);

  for (const world of [
    { targets: { clinic_user: target({ role: "clinic_owner" }) }, otherOwners: 1 },
    { targets: { clinic_user: target({ role: "clinic_staff" }) }, otherOwners: 0 },
  ]) {
    const w = build(world);
    const result = await w.service.disable({ ...base, kind: "clinic_user" });

    assert.deepEqual(result, { status: "disabled", sessionsRevoked: 3, lastOwner: false });
    assert.equal("lastOwner" in w.audits[0], false);
  }
});

test("reactivar limpia el estado y audita; no restaura sesiones", async () => {
  const w = build({ targets: { clinic: target({ disabledAt: NOW, reasonCode: "billing" }) } });
  const result = await w.service.enable({ ...base, kind: "clinic" });

  assert.equal(result.status, "enabled");
  assert.deepEqual(w.states, [{ disabledAt: null, byAdminUserId: null, reasonCode: null }]);
  assert.deepEqual(w.audits, [{ event: "clinic.enabled", previousReasonCode: "billing" }]);
  assert.deepEqual(w.calls, ["find", "set", "revoke", "audit"]);
});

test("tras un incidente de seguridad, usuarios no vuelven sin reseteo de credenciales", async () => {
  for (const kind of ["admin_user", "clinic_user"] as const) {
    const w = build({
      targets: { [kind]: target({ disabledAt: NOW, reasonCode: "security_incident" }) },
    });

    assert.equal((await w.service.enable({ ...base, kind })).status, "credentials_reset_required");
    assert.deepEqual(w.states, []);
  }

  const clinic = build({
    targets: { clinic: target({ disabledAt: NOW, reasonCode: "security_incident" }) },
  });

  assert.equal((await clinic.service.enable({ ...base, kind: "clinic" })).status, "enabled");
});

test("reactivar una cuenta activa o inexistente", async () => {
  assert.equal(
    (await build({ targets: { clinic: target() } }).service.enable({ ...base, kind: "clinic" })).status,
    "not_disabled",
  );
  assert.equal(
    (await build({}).service.enable({ ...base, kind: "clinic" })).status,
    "not_found",
  );
});
