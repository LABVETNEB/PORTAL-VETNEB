import assert from "node:assert/strict";
import test from "node:test";
import { readSourceFile as read } from "../../../helpers/tracked-source-files.ts";

function catalog(source: string, name: string) {
  const block = new RegExp(`${name} = \\[([^\\]]*)\\]`).exec(source)?.[1] ?? "";
  return [...block.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
}
const CONTROL = "frontend/src/app/dashboard/admin/AdminAccountDisableControl.tsx";
const CARD = "frontend/src/app/dashboard/admin/AdminUsersRolesReadOnlyCard.tsx";
const DIALOG = "frontend/src/app/dashboard/admin/AdminUserRoleDetailDialog.tsx";
const DRAWER = "frontend/src/app/dashboard/admin/ClinicEditDrawer.tsx";

function occurrences(source: string, needle: string) {
  return source.split(needle).length - 1;
}

test("el catálogo de motivos del frontend es el del servidor, sin texto libre", () => {
  const codes = catalog(read("frontend/src/types/index.ts"), "ACCOUNT_DISABLE_REASON_CODES");
  const serverCodes = catalog(
    read("server/features/account-disable/application/account-disable-service.ts"),
    "DISABLE_REASON_CODES",
  );

  assert.deepEqual(codes, serverCodes);
  assert.ok(codes.length > 0);
  const control = read(CONTROL);
  for (const code of codes) assert.ok(control.includes(`${code}:`), code);
  assert.equal(/<textarea|<input/.test(control), false);
});

test("el cliente apunta a las seis rutas del backend con POST", () => {
  const api = read("frontend/src/lib/api.ts");

  for (const path of [
    "/api/admin/users-roles/admin/${target}",
    "/api/admin/users-roles/clinic/${target}",
    "/api/admin/clinics/${target}",
  ]) {
    assert.ok(api.includes(path), path);
  }
  assert.ok(api.includes("`${accountDisableBasePath(kind, id)}/disable`"));
  assert.ok(api.includes("`${accountDisableBasePath(kind, id)}/enable`"));
  assert.equal(occurrences(api, 'method: "POST", body: JSON.stringify({ reasonCode })'), 1);
});

test("el control confirma, no asume el resultado y no actúa sin estado conocido", () => {
  const control = read(CONTROL);

  assert.equal(occurrences(control, "window.confirm("), 2);
  // El estado cambia sólo después de que la llamada resuelve.
  assert.ok(
    control.indexOf("await disableAdminAccount(") < control.indexOf("setDisabledAt(now)"),
  );
  assert.ok(
    control.indexOf("await enableAdminAccount(") < control.indexOf("setDisabledAt(null)"),
  );
  assert.ok(control.includes("if (!stateKnown) return null;"));
  assert.ok(control.includes('result.warning === "last_clinic_owner"'));
  // Un incidente de seguridad no se reactiva desde la interfaz (409 del servidor).
  assert.ok(control.includes('reason === "security_incident" && kind !== "clinic"'));
});

test("la tarjeta monta el control en el detalle de escritorio y de móvil sin tocar la fila", () => {
  const card = read(CARD);

  assert.equal(occurrences(card, "<AdminAccountDisableControl"), 2);
  assert.equal(occurrences(card, "<AdminUserRoleDetailDialog"), 2);
  assert.ok(card.includes("patchUserDisabledState(user, next)"));
  // El diálogo de detalle sigue sin lógica propia: recibe las acciones resueltas.
  const dialog = read(DIALOG);
  assert.ok(dialog.includes("accountActions?: ReactNode"));
  assert.equal(/disableAdminAccount|enableAdminAccount|useState/.test(dialog), false);
});

test("el drawer de clínica monta el control y refresca el listado al cambiar", () => {
  const drawer = read(DRAWER);

  assert.equal(occurrences(drawer, "<AdminAccountDisableControl"), 1);
  assert.ok(drawer.includes('kind="clinic"'));
  assert.ok(drawer.includes("onAccountStateChanged?.()"));
  assert.ok(
    read("frontend/src/app/dashboard/admin/AdminClinicsManagementCard.tsx").includes(
      "onAccountStateChanged={loadClinics}",
    ),
  );
});
