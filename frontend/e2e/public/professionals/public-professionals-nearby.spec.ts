import { expect, test, type Page } from "@playwright/test";

// The E2E fixture has clinics around this point and nowhere else.
const BUENOS_AIRES = { latitude: -34.603722, longitude: -58.381592 };
const USHUAIA = { latitude: -54.8019, longitude: -68.303 };

function trackSearches(page: Page) {
  const searches: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/public/professionals/search") searches.push(url.search);
  });
  return searches;
}

/** The click only counts once React owns the page. */
async function pressNearby(page: Page) {
  await page.locator('[data-public-route-control-hydrated="true"]').first().waitFor({ state: "attached" });
  await page.getByRole("button", { name: "Cerca de mí" }).click();
}

test("Cerca de mí lists the closest clinic first and sends only an approximate position", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(BUENOS_AIRES);
  const searches = trackSearches(page);

  await page.goto("/profesionales");
  expect(searches).toEqual([]);
  await pressNearby(page);

  const rows = page.locator(".public-row");
  const names = rows.locator("h3");
  await expect(names).toHaveText(["Veterinaria Cercana E2E", "Veterinaria Lejana E2E"]);
  await expect(rows.first()).toContainText("a menos de 1 km");
  await expect(rows.last()).toContainText("a 2,9 km");
  await expect(page).toHaveURL(/\/profesionales\?cerca=1$/);
  expect(new Set(searches)).toEqual(new Set(["?lat=-34.60&lng=-58.38&limit=20&offset=0"]));

  // Coming back from a profile keeps the results without asking again.
  await page.getByRole("link", { name: "Ver la ficha de Veterinaria Cercana E2E" }).click();
  await expect(page).toHaveURL(/\/profesionales\/123$/);
  await page.goBack();
  await expect(names).toHaveText(["Veterinaria Cercana E2E", "Veterinaria Lejana E2E"]);

  // A text search leaves the nearby mode.
  await page.getByRole("searchbox").fill("Rosario");
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(page).toHaveURL(/\?q=Rosario$/);
  await expect(names).toHaveText(["Clínica Pública E2E"]);
  await expect(rows.first()).not.toContainText(" km");
  expect(searches.at(-1)).toBe("?q=Rosario&limit=20&offset=0");
});

test("without permission the visitor is told to search by town and nothing is requested", async ({ page }) => {
  const searches = trackSearches(page);
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (_ok, fail) =>
      fail?.({ code: 1, message: "denied" } as GeolocationPositionError);
  });

  await page.goto("/profesionales?cerca=1");
  await pressNearby(page);

  await expect(page.getByText("Puede escribir su localidad en el buscador.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Cerca de mí" })).toBeEnabled();
  expect(searches).toEqual([]);
});

test("Cerca de mí says so when no clinic is around and fits a phone", async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(USHUAIA);

  await page.goto("/profesionales");
  await pressNearby(page);

  await expect(page.getByText(/No hay clínicas de la guía con su punto en el mapa a menos de 100 km/)).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  ).toBeLessThanOrEqual(0);
});
