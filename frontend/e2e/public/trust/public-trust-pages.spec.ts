import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { setClinicSession } from "../../helpers/session";

const CODE = "0123456789ABCDEFGHJK";
/** The fixture API answers with the digest of exactly these bytes. */
const ORIGINAL_FILE = "%PDF-1.7 informe de prueba";

/** The click only counts once React owns the page. */
async function waitForReact(page: Page) {
  await page.locator('[data-public-route-control-hydrated="true"]').first().waitFor({ state: "attached" });
}

async function expectNoSidewaysScroll(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  ).toBeLessThanOrEqual(0);
}

test("the footer leads to the legal pages and to the report check", async ({ page }) => {
  await page.goto("/");
  await waitForReact(page);

  const footer = page.getByRole("contentinfo");
  await expect(footer).toContainText("marca registrada");

  for (const [name, path, heading] of [
    ["Política de privacidad", "/privacidad", "Política de privacidad"],
    ["Términos y condiciones", "/terminos", "Términos y condiciones"],
    ["Verificar un informe", "/verificar", "Verificar un informe"],
  ]) {
    const link = footer.getByRole("link", { name, exact: true });
    await expect(link).toHaveAttribute("href", path);
    await link.click();
    await expect(page).toHaveURL(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
  }
});

for (const path of ["/privacidad", "/terminos", "/verificar"]) {
  test(`${path} reads well on a small phone`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(path);

    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`${path}$`));
    await expectNoSidewaysScroll(page);
    expect((await new AxeBuilder({ page }).include("main").analyze()).violations).toEqual([]);
  });
}

test("a printed code tells who issued the report and whether the file was changed", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/verificar");
  await waitForReact(page);

  // As somebody would copy it from the paper.
  await page.getByLabel("Código del informe").fill("01234-56789-abcde-fghjk");
  await page.getByRole("button", { name: "Verificar", exact: true }).click();

  await expect(page).toHaveURL(`/verificar/${CODE}`);
  await expect(page.locator("main").getByRole("heading", { level: 2 })).toHaveText("Informe emitido por VETNEB®");
  const result = page.locator(".public-verify-result");
  await expect(result).toContainText("Clínica Pública E2E");
  await expect(result).toContainText("Histopatología");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expectNoSidewaysScroll(page);
  expect((await new AxeBuilder({ page }).include("main").analyze()).violations).toEqual([]);

  const file = page.getByLabel("¿Tiene el PDF? Compruebe que nadie lo haya cambiado");
  const attach = (content: string) =>
    file.setInputFiles({ name: "informe.pdf", mimeType: "application/pdf", buffer: Buffer.from(content) });
  await attach(ORIGINAL_FILE);
  await expect(result.getByRole("status")).toContainText("Es el mismo archivo");
  await attach(`${ORIGINAL_FILE} con cambios`);
  await expect(result.getByRole("status")).toContainText("no es igual");
});

test("a code nobody issued is not presented as a failure of the service", async ({ page }) => {
  await page.goto("/verificar/ZZZZZZZZZZZZZZZZZZZZ");

  await expect(page.locator("main").getByRole("heading", { level: 2 })).toHaveText("No encontramos un informe con ese código");
  await expect(page.getByLabel("Verificar otro código")).toBeVisible();
});

test("a clinic turns the notices of this device on and off from a phone", async ({ page }) => {
  // The browser half of push needs https and a push service: only that half is replaced.
  await page.addInitScript(() => {
    const endpoint = "https://fcm.googleapis.com/fcm/send/e2e";
    let isSubscribed = false;
    const subscription = {
      endpoint,
      toJSON: () => ({ endpoint, keys: { p256dh: "clave", auth: "clave" } }),
      unsubscribe: async () => {
        isSubscribed = false;
        return true;
      },
    };
    const pushManager = {
      getSubscription: async () => (isSubscribed ? subscription : null),
      subscribe: async () => {
        isSubscribed = true;
        return subscription;
      },
    };
    navigator.serviceWorker.getRegistration = async () =>
      ({ pushManager }) as unknown as ServiceWorkerRegistration;
    Notification.requestPermission = async () => "granted";
  });

  const calls: Array<{ method: string; body: unknown }> = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/clinic/push" && request.method() !== "GET") {
      calls.push({ method: request.method(), body: request.postDataJSON() });
    }
  });

  await setClinicSession(page, "populated");
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/dashboard?module=informes");

  const menu = page.getByRole("button", { name: "Menú de la clínica" });
  const bell = page.getByRole("button", { name: "Notificaciones", exact: true });
  await expect(async () => {
    if (!(await bell.isVisible())) await menu.click();
    await expect(bell).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await bell.click();
  const panel = page.getByRole("dialog", { name: "Notificaciones" });
  const turnOn = panel.getByRole("button", { name: "Avisar en este equipo", exact: true });

  await expect(turnOn).toBeInViewport({ ratio: 1 });
  await turnOn.click();
  await expect(panel.getByText("Listo. Le avisaremos en este equipo")).toBeVisible();

  const turnOff = panel.getByRole("button", { name: "No avisar en este equipo", exact: true });
  await expect(turnOff).toBeInViewport({ ratio: 1 });
  await turnOff.click();
  await expect(turnOn).toBeVisible();

  const endpoint = "https://fcm.googleapis.com/fcm/send/e2e";
  expect(calls).toEqual([
    { method: "POST", body: { endpoint, keys: { p256dh: "clave", auth: "clave" } } },
    { method: "DELETE", body: { endpoint } },
  ]);
});
