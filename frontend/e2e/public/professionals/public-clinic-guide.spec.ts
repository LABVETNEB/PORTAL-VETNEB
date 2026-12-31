import { expect, test, type Page } from "@playwright/test";

const CITY_PATH = "/profesionales/ciudad/rosario-santa-fe";

function trackPublicRequests(page: Page) {
  const searches: string[] = [];
  const events: unknown[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/public/professionals/search") searches.push(url.search);
    if (url.pathname === "/api/public/guide/events") events.push(request.postDataJSON());
  });
  return { searches, events };
}

/** The click only counts once React owns the page. */
async function waitForReact(page: Page) {
  await page.locator('[data-public-route-control-hydrated="true"]').first().waitFor({ state: "attached" });
}

async function readStructuredData(page: Page) {
  const scripts = await page.locator('script[type="application/ld+json"]').allTextContents();

  return scripts.flatMap((script) => JSON.parse(script)["@graph"] as Array<Record<string, unknown>>);
}

test.describe("without JavaScript, as a search engine reads it", () => {
  test.use({ javaScriptEnabled: false });

  test("the guide shows its clinics and links to every city", async ({ page }) => {
    await page.goto("/profesionales");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Encuentre una veterinaria cerca de usted.");
    await expect(page.locator(".public-row h3")).toHaveText(["Clínica Pública E2E"]);
    await expect(page.getByRole("link", { name: "Ver la ficha de Clínica Pública E2E" })).toHaveAttribute(
      "href",
      "/profesionales/123",
    );
    await expect(page.getByRole("link", { name: "Rosario, Santa Fe", exact: true })).toHaveAttribute("href", CITY_PATH);
    // The laboratory's questions (formol, samples) are not for pet owners.
    await expect(page.getByText("Preguntas frecuentes:")).toHaveCount(0);
  });

  test("a city page and a clinic page describe themselves", async ({ page }) => {
    await page.goto(CITY_PATH);
    await expect(page).toHaveTitle("Veterinarias en Rosario, Santa Fe | Portal VETNEB");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Veterinarias en Rosario, Santa Fe.");
    await expect(page.locator(".public-row h3")).toHaveText(["Clínica Pública E2E"]);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`${CITY_PATH}$`));
    expect((await readStructuredData(page)).map((entry) => entry["@type"])).toContain("ItemList");

    await page.goto("/profesionales/123");
    const clinic = (await readStructuredData(page)).find((entry) => entry["@type"] === "VeterinaryCare");
    expect(clinic).toMatchObject({
      name: "Clínica Pública E2E",
      telephone: "3411234567",
      address: { addressLocality: "Rosario", addressRegion: "Santa Fe" },
      employee: [{ "@type": "Person", name: "Ana Prueba", jobTitle: "Cardiología" }],
    });
  });
});

test("the sitemap lists every published clinic and city", async ({ request }) => {
  const xml = await (await request.get("/sitemap.xml")).text();

  for (const path of [
    CITY_PATH,
    "/profesionales/ciudad/villa-maria-cordoba",
    "/profesionales/123",
    "/profesionales/124",
  ]) {
    expect(xml).toContain(`${path}</loc>`);
  }
});

test("only cities with clinics have a page", async ({ page }) => {
  expect((await page.goto("/profesionales/ciudad/atlantida"))?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "Página no encontrada" })).toBeVisible();

  await page.goto("/profesionales/ciudad/villa-maria");
  await expect(page).toHaveURL(/\/ciudad\/villa-maria-cordoba$/);
  await expect(page.locator(".public-row h3")).toHaveText(["Veterinaria Lejana E2E"]);
});

test("the filters travel in the address and in the request", async ({ page }) => {
  const { searches, events } = trackPublicRequests(page);
  await page.goto(CITY_PATH);
  await waitForReact(page);
  expect(searches).toEqual([]);

  await page.getByRole("button", { name: "Urgencias", exact: true }).click();
  await expect(page).toHaveURL(/\/rosario-santa-fe\?urgencias=1$/);
  await page.getByRole("button", { name: "Abierto ahora" }).click();
  await expect(page).toHaveURL(/\?abierto=1&urgencias=1$/);
  await expect(page.getByRole("button", { name: "Abierto ahora" })).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(() => searches.at(-1))
    .toBe("?city=rosario-santa-fe&open=1&emergencies=1&limit=20&offset=0");
  await expect(page.locator(".public-row h3")).toHaveText(["Clínica Pública E2E"]);

  expect(new Set(events.map((event) => JSON.stringify(event)))).toEqual(
    new Set([JSON.stringify({ event: "city_view", city: "rosario-santa-fe" })]),
  );
});

test("Ver más clínicas adds the next page, and it all fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const { searches, events } = trackPublicRequests(page);
  await page.goto("/profesionales?q=Muchas");
  const names = page.locator(".public-row h3");
  await expect(names).toHaveCount(20);
  await expect(page.getByText("25 clínicas para “Muchas”.")).toBeVisible();

  await page.getByRole("button", { name: "Ver más clínicas" }).click();
  await expect(names).toHaveCount(25);
  expect(new Set(await names.allTextContents()).size).toBe(25);
  await expect(page.getByRole("button", { name: "Ver más clínicas" })).toHaveCount(0);
  expect(searches.at(-1)).toBe("?q=Muchas&limit=20&offset=20");
  expect(new Set(events.map((event) => JSON.stringify(event)))).toEqual(new Set(['{"event":"search"}']));

  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  ).toBeLessThanOrEqual(0);
});
