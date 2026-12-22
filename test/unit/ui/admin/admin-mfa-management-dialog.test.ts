import assert from "node:assert/strict";
import test from "node:test";
import { readSourceFile as read } from "../../../helpers/tracked-source-files.ts";

const DIALOG = "frontend/src/app/dashboard/admin/AdminMfaSecurityDialog.tsx";

test("la gestión de MFA exige contraseña para registrar y no persiste secretos", () => {
  const source = read(DIALOG);

  assert.ok(source.includes("requestAdminMfaRegistrationOptions(password)"));
  assert.ok(source.includes('setPassword("")'));
  assert.ok(source.includes("setRecoveryCodes([])"));
  assert.equal(/localStorage|sessionStorage|document\.cookie|console\./.test(source), false);
  assert.equal(source.includes("next/link"), false);
});

test("no permite revocar el último autenticador desde la interfaz", () => {
  const source = read(DIALOG);

  assert.ok(source.includes("disabled={isBusy || count < 2}"));
  assert.ok(source.includes("Registre un respaldo"));
});

test("el diálogo se abre desde las dos barras del módulo de usuarios y roles", () => {
  const source = read("frontend/src/app/dashboard/admin/AdminUsersRolesReadOnlyCard.tsx");

  assert.equal(source.split("<AdminMfaSecurityDialog").length - 1, 2);
});

test("el cliente resuelve el step-up antes de publicar el acceso denegado y no lo repite", () => {
  const api = read("frontend/src/lib/api.ts");
  const stepUp = api.indexOf("isStepUpRequiredResponse(res)");
  const accessDenied = api.indexOf("publishAdminAccessErrorStatus(res.status)");

  assert.ok(stepUp > 0 && stepUp < accessDenied);
  assert.ok(api.includes("!stepUpRetried && (await requestAdminStepUp())"));
  assert.ok(api.includes("return apiFetch<T>(path, options, true);"));
});

test("el aviso de reconfirmación se monta una vez en la página admin", () => {
  const page = read("frontend/src/app/dashboard/admin/page.tsx");

  assert.equal(page.split("<AdminStepUpPrompt />").length - 1, 1);
});

test("regenerar descarta los códigos a la vista antes de pedir el lote nuevo", () => {
  const source = read(DIALOG);
  const regenerate = source.slice(source.indexOf("function regenerate()"));

  assert.ok(
    regenerate.indexOf("setRecoveryCodes([])") <
      regenerate.indexOf("regenerateAdminMfaRecoveryCodes()"),
  );
});
