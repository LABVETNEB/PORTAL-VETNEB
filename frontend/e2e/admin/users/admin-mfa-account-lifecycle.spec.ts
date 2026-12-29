import { expect, test, type Page, type Route } from "@playwright/test";
import { setAdminSession } from "../../helpers/session";

// SEC-13 — the admin second factor and account disable UI, driven in a real
// browser. The security endpoints and the WebAuthn ceremony are fabricated, so
// this proves the UI wiring only: never the server checks or a real
// authenticator.

const RECOVERY_CODE = "codigo-sintetico-0001";

async function stubWebAuthn(page: Page) {
  await page.addInitScript(() => {
    const credential = { toJSON: () => ({ id: "credencial-sintetica" }) };
    Object.assign(window.PublicKeyCredential, {
      parseRequestOptionsFromJSON: (options: unknown) => options,
      parseCreationOptionsFromJSON: (options: unknown) => options,
    });
    Object.assign(navigator.credentials, {
      get: async () => credential,
      create: async () => credential,
    });
  });
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

const callOf = (route: Route) =>
  `${route.request().method()} ${new URL(route.request().url()).pathname.replace("/api/admin/", "")}`;

async function submitAdminLogin(page: Page) {
  await page.route(
    (url) => url.pathname === "/api/auth/login",
    (route) => json(route, { success: true, mfaRequired: true }),
  );
  await page.goto("/login");
  const form = page.getByRole("form", { name: "Formulario de inicio de sesión" });
  // Hydration replaces the field values, so retry until the submit is handled.
  await expect(async () => {
    await form.getByLabel("Usuario o email").fill("admin_sintetico");
    await form.locator("#password").fill("clave-sintetica");
    await form.locator('button[type="submit"]').click();
    await expect(page.locator('[data-admin-mfa-step="authenticator"]')).toBeVisible({
      timeout: 2_000,
    });
  }).toPass();
}

async function openUsersRoles(page: Page) {
  await setAdminSession(page, "populated");
  await page.goto("/dashboard/admin?module=admin-users-roles");
}

async function openFirstUserDetail(page: Page) {
  await page
    .getByRole("button", { name: /^Ver detalle del usuario / })
    .first()
    .click();
  return page.getByRole("region", { name: "Estado de la cuenta" });
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubWebAuthn(page);
});

test("login with a second factor verifies the authenticator and enters the dashboard", async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route(
    (url) => url.pathname.startsWith("/api/admin/auth/mfa/"),
    async (route) => {
      calls.push(callOf(route));
      if (route.request().url().endsWith("/login/verify")) {
        await setAdminSession(page, "populated");
      }
      await json(route, { success: true, options: {} });
    },
  );

  await submitAdminLogin(page);
  await page.getByRole("button", { name: "Verificar con mi autenticador" }).click();

  // `next dev` compiles the dashboard route on this first visit.
  await expect(page).toHaveURL(/\/dashboard\/admin/, { timeout: 15_000 });
  expect(calls).toEqual(["POST auth/mfa/login/options", "POST auth/mfa/login/verify"]);
});

test("recovery shows the new codes once and requires acknowledging them", async ({ page }) => {
  const calls: string[] = [];
  await page.route(
    (url) => url.pathname.startsWith("/api/admin/auth/mfa/"),
    async (route) => {
      calls.push(callOf(route));
      await json(route, { success: true, options: {}, recoveryCodes: [RECOVERY_CODE] });
    },
  );

  await submitAdminLogin(page);
  await page.getByRole("button", { name: "Perdí mi autenticador" }).click();
  await page.getByLabel("Código de recuperación").fill("codigo-sintetico-previo");
  await page.getByRole("button", { name: "Registrar autenticador nuevo" }).click();

  await expect(page.getByRole("list", { name: "Códigos de recuperación" })).toContainText(
    RECOVERY_CODE,
  );
  const restart = page.getByRole("button", { name: "Volver a iniciar sesión" });
  await expect(restart).toBeDisabled();
  await page.getByLabel("Guardé los códigos de recuperación.").check();
  await restart.click();

  await expect(page.getByRole("form", { name: "Formulario de inicio de sesión" })).toBeVisible();
  await expect(page.getByText(RECOVERY_CODE)).toHaveCount(0);
  expect(calls).toEqual(["POST auth/mfa/recovery", "POST auth/mfa/recovery/verify"]);
});

test("disabling an account asks for step-up, retries once and can be reverted", async ({
  page,
}) => {
  let steppedUp = false;
  let disableAttempts = 0;
  await page.route(
    (url) => url.pathname.startsWith("/api/admin/auth/mfa/step-up/"),
    async (route) => {
      if (route.request().url().endsWith("/verify")) steppedUp = true;
      await json(route, { success: true, options: {} });
    },
  );
  await page.route(
    (url) => url.pathname.endsWith("/disable"),
    async (route) => {
      disableAttempts += 1;
      if (!steppedUp) {
        await json(route, { code: "mfa_step_up_required" }, 403);
        return;
      }
      await json(route, { success: true, sessionsRevoked: 2 });
    },
  );
  await page.route(
    (url) => url.pathname.endsWith("/enable"),
    (route) => json(route, { success: true, sessionsRevoked: 0 }),
  );
  page.on("dialog", (dialog) => void dialog.accept());

  await openUsersRoles(page);
  const account = await openFirstUserDetail(page);
  await account.getByRole("button", { name: "Deshabilitar cuenta" }).click();
  await page.getByRole("button", { name: "Confirmar con mi autenticador" }).click();

  await expect(account.getByRole("status")).toContainText("Sesiones cerradas: 2.");
  await expect(account.locator('[data-account-state="disabled"]')).toBeVisible();
  expect(disableAttempts).toBe(2);

  await account.getByRole("button", { name: "Reactivar cuenta" }).click();
  await expect(account.locator('[data-account-state="active"]')).toBeVisible();
});

test("cancelling step-up leaves the account active and does not retry", async ({ page }) => {
  let disableAttempts = 0;
  await page.route(
    (url) => url.pathname.endsWith("/disable"),
    async (route) => {
      disableAttempts += 1;
      await json(route, { code: "mfa_step_up_required" }, 403);
    },
  );
  page.on("dialog", (dialog) => void dialog.accept());

  await openUsersRoles(page);
  const account = await openFirstUserDetail(page);
  await account.getByRole("button", { name: "Deshabilitar cuenta" }).click();
  await page.getByRole("button", { name: "Cancelar" }).click();

  await expect(account.getByRole("alert")).toContainText("Se necesita reconfirmar");
  await expect(account.locator('[data-account-state="active"]')).toBeVisible();
  expect(disableAttempts).toBe(1);
});

test("my security registers a backup authenticator and forgets the codes on close", async ({
  page,
}) => {
  const credential = {
    id: 1,
    label: "Llave principal",
    createdAt: "2026-01-01T00:00:00.000Z",
    lastUsedAt: null,
  };
  let registered = false;
  await page.route(
    (url) => url.pathname.startsWith("/api/admin/auth/mfa/credentials"),
    async (route) => {
      const isVerify = route.request().url().endsWith("/verify");
      if (isVerify) registered = true;
      await json(route, {
        success: true,
        options: {},
        credentials: registered
          ? [credential, { ...credential, id: 2, label: "Respaldo" }]
          : [credential],
        recoveryCodes: isVerify ? [RECOVERY_CODE] : undefined,
      });
    },
  );

  await setAdminSession(page, "populated");
  await page.goto("/dashboard/admin?module=admin-users-roles");
  const trigger = page.getByRole("button", { name: /^(Mi seguridad|Seguridad)$/ });
  const dialog = page.getByRole("dialog", { name: "Seguridad de mi cuenta" });
  // The trigger is server rendered: a click before hydration is lost.
  await expect(async () => {
    await trigger.click();
    await expect(dialog).toBeVisible({ timeout: 2_000 });
  }).toPass();

  await expect(dialog.getByRole("button", { name: "Revocar" })).toBeDisabled();
  await dialog.getByLabel("Nombre del autenticador").fill("Respaldo");
  await dialog.getByLabel("Su contraseña").fill("clave-sintetica");
  await dialog.getByRole("button", { name: "Agregar autenticador" }).click();

  await expect(dialog.getByRole("list", { name: "Códigos de recuperación" })).toContainText(
    RECOVERY_CODE,
  );
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await trigger.click();
  const registeredList = dialog.getByRole("list", { name: "Autenticadores registrados" });
  await expect(registeredList.getByRole("listitem")).toHaveCount(2);
  await expect(registeredList).toContainText("Respaldo");
  await expect(dialog.getByRole("button", { name: "Revocar" }).first()).toBeEnabled();
  await expect(page.getByText(RECOVERY_CODE)).toHaveCount(0);
});
