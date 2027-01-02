import { type Page, type Request, expect, test } from "@playwright/test";

const CLINIC_ID = 123;
const DETAIL_PATH = `/profesionales/${CLINIC_ID}`;
const INVALID_DETAIL_PATH = "/profesionales/no-valido";
const MISSING_DETAIL_PATH = "/profesionales/999999";
// The E2E fixture answers 500 for this id.
const FAILING_DETAIL_PATH = "/profesionales/500";
const PHOTO_DETAIL_PATH = "/profesionales/150";
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
const DETAIL_API_PATH = `/api/public/professionals/${CLINIC_ID}`;
const FAILING_DETAIL_API_PATH = "/api/public/professionals/500";
const APP_VERSION_API_PATH = "/api/app-version";
const EVENTS_API_PATH = "/api/public/guide/events";
const ALLOWED_API_PATHS = new Set([DETAIL_API_PATH, FAILING_DETAIL_API_PATH, APP_VERSION_API_PATH]);
const DETAIL_TITLE = "Clínica Pública E2E — Veterinaria en Rosario, Santa Fe | Portal VETNEB";
const ERROR_COPY = "No se pudo cargar la ficha de la clínica.";

// Only a profile the server could not read is requested by the browser. next dev
// runs React StrictMode, which mounts the fetch effect twice (the
// first response is discarded by its isCurrent guard); the production runner
// behind e2e:ci (next start) mounts it once.
const isProductionRunner =
  process.env.CI === "true" && process.env.VETNEB_E2E_PRODUCTION_RUNNER === "1";
const MAX_DETAIL_FETCHES = isProductionRunner ? 1 : 2;

function trackApiRequests(page: Page) {
  const requests: Request[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/")) {
      requests.push(request);
    }
  });

  const pathnameOf = (request: Request) => new URL(request.url()).pathname;

  return {
    detailRequests: () => requests.filter((request) => [DETAIL_API_PATH, FAILING_DETAIL_API_PATH].includes(pathnameOf(request))),
    professionalApiPathnames: () =>
      requests
        .map(pathnameOf)
        .filter((pathname) => pathname.startsWith("/api/public/professionals")),
    events: () =>
      requests.filter((request) => pathnameOf(request) === EVENTS_API_PATH).map((request) => request.postDataJSON()),
    // Allow only GETs to the professional detail endpoint, the anonymous counters
    // and the public production AppVersionGate request; every other call fails closed.
    unexpectedApiCalls: () =>
      requests
        .filter((request) =>
          pathnameOf(request) === EVENTS_API_PATH
            ? request.method() !== "POST"
            : !ALLOWED_API_PATHS.has(pathnameOf(request)) || request.method() !== "GET",
        )
        .map((request) => `${request.method()} ${pathnameOf(request)}`),
  };
}

// External contact controls are buttons that call window.open on click; the
// stub records the constructed target so no popup or external request happens.
async function recordExternalOpens(page: Page) {
  await page.addInitScript(() => {
    const opened: Array<{ url: string; target: string; features: string }> = [];
    Object.defineProperty(window, "__professionalDetailOpens", { value: opened });
    window.open = (url, target, features) => {
      opened.push({ url: String(url), target: String(target), features: String(features) });
      return null;
    };
  });

  return () =>
    page.evaluate(
      () =>
        (window as unknown as { __professionalDetailOpens: Array<{ url: string; target: string; features: string }> })
          .__professionalDetailOpens,
    );
}

function expectDetailFetches(detailRequests: Request[]) {
  expect(detailRequests.length).toBeGreaterThanOrEqual(1);
  expect(detailRequests.length).toBeLessThanOrEqual(MAX_DETAIL_FETCHES);
  for (const request of detailRequests) {
    expect(request.method()).toBe("GET");
  }
}

async function expectDetailMetadata(page: Page, path: string) {
  await expect(page).toHaveTitle(DETAIL_TITLE);
  const canonical = page.locator('link[rel="canonical"]');
  await expect(canonical).toHaveCount(1);
  const canonicalHref = await canonical.getAttribute("href");
  expect(canonicalHref).not.toBeNull();
  expect(new URL(canonicalHref!).pathname).toBe(path);
}

test.describe("profesionales/[clinicId] — public professional detail", () => {
  test("renders the public profile with metadata and contact fields", async ({ page }) => {
    const api = trackApiRequests(page);
    const openedTargets = await recordExternalOpens(page);
    const response = await page.goto(DETAIL_PATH);
    expect(response?.ok(), `${DETAIL_PATH} should return a successful response`).toBeTruthy();

    await expect(
      page.getByRole("heading", { level: 1, name: "Clínica Pública E2E", exact: true }),
    ).toBeVisible();
    await expectDetailMetadata(page, DETAIL_PATH);

    const profile = page.getByRole("article");
    for (const chip of ["Guardia 24 h", "Atiende urgencias", "Clínica verificada"]) {
      await expect(profile.getByText(chip, { exact: true })).toBeVisible();
    }
    await expect(profile.getByText("Rosario, Santa Fe", { exact: true })).toBeVisible();
    await expect(profile.getByText("08:00 a 12:00 y 16:00 a 20:00", { exact: true })).toBeVisible();
    await expect(profile.getByText("Martes a domingo", { exact: true })).toBeVisible();
    await expect(profile.getByRole("heading", { name: "Equipo" })).toBeVisible();
    await expect(profile.getByText("Ana Prueba", { exact: true })).toBeVisible();
    await expect(
      profile.getByRole("button", { name: "Llamar a las urgencias de Clínica Pública E2E" }),
    ).toHaveText("341 555 0000");
    await expect(profile.getByRole("link", { name: "Más veterinarias en Rosario, Santa Fe" })).toHaveAttribute(
      "href",
      "/profesionales/ciudad/rosario-santa-fe",
    );
    await expect(profile.getByText("Histopatología", { exact: true })).toBeVisible();
    await expect(profile.getByText("Biopsias", { exact: true })).toBeVisible();
    await expect(
      profile.getByText("Perfil público controlado para validación E2E.", { exact: true }),
    ).toBeVisible();
    await expect(profile.getByText("Dirección pública E2E 123", { exact: true })).toBeVisible();
    await expect(profile.getByText("Trabaja con VETNEB, el laboratorio")).toBeVisible();

    const email = profile.getByRole("button", { name: "Enviar email a Clínica Pública E2E" });
    await expect(email).toBeVisible();
    await expect(email).toHaveText("public-profile@example.com");

    const phone = profile.getByRole("button", {
      name: "Escribir por WhatsApp a Clínica Pública E2E",
    });
    await expect(phone).toBeVisible();
    await expect(phone).toHaveText("3411234567");

    const map = profile.getByRole("button", { name: "Abrir mapa de Clínica Pública E2E" });
    await expect(map).toBeVisible();
    await expect(map).toHaveText("Ver ubicación en mapa");

    await phone.click();
    await map.click();
    expect(await openedTargets()).toEqual([
      { url: "https://wa.me/5493411234567", target: "_blank", features: "noopener,noreferrer" },
      { url: "https://example.com/map", target: "_blank", features: "noopener,noreferrer" },
    ]);
    expect(new URL(page.url()).pathname).toBe(DETAIL_PATH);

    const back = page.getByRole("link", { name: "Volver a la búsqueda" });
    await expect(back).toBeVisible();
    await expect(back).toHaveAttribute("href", "/profesionales");

    expect(api.detailRequests(), "the server already read this profile").toEqual([]);
    expect(api.unexpectedApiCalls()).toEqual([]);
    // Only what happened and on which clinic.
    expect(new Set(api.events().map((event) => JSON.stringify(event)))).toEqual(
      new Set(
        ["profile_view", "contact_whatsapp", "contact_map"].map((event) =>
          JSON.stringify({ event, clinicId: CLINIC_ID }),
        ),
      ),
    );
  });

  // A blocked image keeps its box, so only its decoded size proves it loaded.
  test("loads the clinic photo from signed storage and blocks images from any other host", async ({ page }) => {
    await page.route(/^https:\/\/(example\.supabase\.co|blocked\.example\.test)\//, (route) =>
      route.fulfill({ contentType: "image/png", body: PIXEL }),
    );
    await page.goto(PHOTO_DETAIL_PATH);

    const photo = page.getByRole("img", { name: "Logo o avatar de Clínica Pública E2E" });
    await expect.poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1);

    const outcome = await page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          document.addEventListener("securitypolicyviolation", (event) => resolve(event.effectiveDirective), {
            once: true,
          });
          const image = new Image();
          image.onload = () => resolve("loaded");
          image.src = "https://blocked.example.test/pixel.png";
        }),
    );
    expect(outcome).toBe("img-src");
  });

  test("renders the public error state when the detail endpoint fails", async ({ page }) => {
    const api = trackApiRequests(page);
    const response = await page.goto(FAILING_DETAIL_PATH);
    expect(response?.ok(), `${FAILING_DETAIL_PATH} should return a successful response`).toBeTruthy();

    await expect(
      page.getByRole("heading", { level: 1, name: "Clínica veterinaria", exact: true }),
    ).toBeVisible();
    await expect(page.getByText(ERROR_COPY)).toBeVisible();
    await expect(page.getByText("Clínica Pública E2E")).toHaveCount(0);
    await expect(page.getByRole("article")).toHaveCount(0);

    expectDetailFetches(api.detailRequests());
    expect(api.unexpectedApiCalls()).toEqual([]);
  });

  for (const path of [INVALID_DETAIL_PATH, MISSING_DETAIL_PATH, "/profesionales/99999999999", "/profesionales/0123", "/profesionales/0x7b"]) {
    test(`${path} answers 404 without a professional request from the browser`, async ({ page }) => {
      const api = trackApiRequests(page);

      const response = await page.goto(path);
      expect(response?.status()).toBe(404);

      await expect(page.getByRole("heading", { level: 1, name: "Página no encontrada" })).toBeVisible();
      expect(api.professionalApiPathnames()).toEqual([]);
    });
  }
});
