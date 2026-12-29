import { expect, test, type Page } from "@playwright/test";

const publicRoutes = ["/", "/servicios", "/clinicas", "/precios", "/contacto"];

const band = (page: Page) => page.getByRole("navigation", { name: "Página siguiente" }).getByRole("button");
const cover = (page: Page) => page.locator(".public-cover");

async function waitForHydration(page: Page) {
  await expect(band(page)).toHaveAttribute("data-public-route-control-hydrated", "true");
}

async function scrollToEnd(page: Page) {
  await expect(async () => {
    await page.evaluate(() =>
      window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
    );
    // The band is the last thing on the page: seeing all of it is being at the end.
    await expect(band(page)).toBeInViewport({ ratio: 0.99, timeout: 250 });
  }).toPass();
}

const pull = (page: Page) =>
  band(page).evaluate((element) => Number(getComputedStyle(element).getPropertyValue("--q")));

async function notchUntil(page: Page, settled: () => Promise<void>) {
  await page.mouse.move(640, 300);
  await expect(async () => {
    await page.mouse.wheel(0, 120);
    await settled();
  }).toPass({ intervals: [80], timeout: 10_000 });
}

for (const route of publicRoutes) {
  test(`${route} closes with the next page, outside header, main and footer`, async ({ page }) => {
    const response = await page.goto(route);

    expect(response?.ok(), `${route} should return a successful response`).toBeTruthy();
    await expect(band(page)).toHaveCount(1);
    await expect(page.getByRole("banner").locator(".public-follow")).toHaveCount(0);
    await expect(page.getByRole("main").locator(".public-follow")).toHaveCount(0);
    await expect(page.getByRole("contentinfo").locator(".public-follow")).toHaveCount(0);
  });

  test(`${route} keeps mobile free of horizontal overflow while scrolling`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(route);

    for (const scrollY of [0, 600, 1600, 99999]) {
      const horizontalOverflow = await page.evaluate(async (y) => {
        window.scrollTo(0, y);
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        });
        const { scrollWidth, clientWidth } = document.documentElement;

        return scrollWidth - clientWidth;
      }, scrollY);

      expect(
        horizontalOverflow,
        `${route} must not overflow horizontally at scrollY=${scrollY}`,
      ).toBeLessThanOrEqual(1);
    }
  });
}

test("a single notch at the end springs back and insisting opens the next page at its top", async ({ page }) => {
  await page.goto("/servicios");
  await waitForHydration(page);
  await scrollToEnd(page);

  await notchUntil(page, async () => expect(await pull(page)).toBeGreaterThan(0));
  await expect.poll(() => pull(page)).toBe(0);
  await expect(page).toHaveURL(/\/servicios$/);

  await notchUntil(page, () => expect(page).toHaveURL(/\/profesionales$/, { timeout: 60 }));
  await expect(cover(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBeLessThan(200);
});

test("the band is also an ordinary control", async ({ page }) => {
  await page.goto("/precios");
  await waitForHydration(page);
  await band(page).focus();
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL(/\/$/);
  await expect(cover(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "VETNEB" })).toBeInViewport();
});

test("a sample card grows into its page and back returns to the list", async ({ page }) => {
  await page.goto("/");
  await waitForHydration(page);
  await page.getByRole("button", { name: "Ver Estudio Citológico" }).click();

  await expect(page).toHaveURL(/\/citologia-veterinaria$/);
  await expect(cover(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();

  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("button", { name: "Ver Estudio Citológico" })).toBeVisible();
});

test("the header is clear over the hero and solid past it, and its links close a curtain", async ({ page }) => {
  await page.goto("/servicios");
  await waitForHydration(page);
  const header = page.locator(".public-header");
  const ground = () => header.evaluate((element) => getComputedStyle(element).backgroundColor);

  await expect.poll(ground).toBe("rgba(0, 0, 0, 0)");
  await scrollToEnd(page);
  await expect(header).toHaveAttribute("data-past", "");
  await expect.poll(ground).not.toBe("rgba(0, 0, 0, 0)");

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  const links = page.getByRole("navigation", { name: "Navegación principal" });
  await links.getByRole("button", { name: "Contacto" }).click();
  await expect(page.locator(".public-cover-curtain")).toHaveText("Contacto");
  await expect(page).toHaveURL(/\/contacto$/);
  await expect(cover(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Contacto" })).toBeInViewport();
});

test("contact explains a wrong field and ticks a right one without sending anything", async ({ page }) => {
  let sent = 0;
  await page.route("**/api/contact", (route) => {
    sent += 1;
    return route.abort();
  });
  await page.goto("/contacto");
  await waitForHydration(page);

  const name = page.getByLabel("Nombre", { exact: true });
  await page.getByRole("button", { name: "Enviar mensaje" }).click();
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription("Escriba su nombre.");
  await name.fill("Ana");
  await expect(name).toHaveAccessibleDescription("");
  await expect(page.locator(".public-field-box", { has: page.locator("#nombre") }).locator(".public-tick")).toHaveCSS("opacity", "1");
  expect(sent).toBe(0);
});

// The page clips what sticks out, so its own width does not reveal a cut card.
test("phones show every title, text and control whole", async ({ page }) => {
  for (const path of ["/", "/servicios", "/clinicas", "/contacto", "/precios", "/histopatologia-veterinaria"]) {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(path);
    await waitForHydration(page);

    for (const width of [320, 375]) {
      await page.setViewportSize({ width, height: 812 });
      const cut = await page.locator(".public-shell > main, .public-footer").evaluateAll((areas) =>
        areas.flatMap((area) =>
          [...area.querySelectorAll<HTMLElement>("h1, h2, h3, p, li, button, input, textarea, article")]
            .filter((element) => {
              const { left, right, width: size } = element.getBoundingClientRect();
              return size > 1 && element.checkVisibility() && (left < -1 || right > window.innerWidth + 1);
            })
            .map((element) => element.textContent?.trim().slice(0, 40)),
        ),
      );
      expect(cut, `${path} at ${width}px`).toEqual([]);
    }
  }
});

test("the specimen trail fills with scroll and the header steps aside and returns", async ({ page }) => {
  await page.goto("/");
  await waitForHydration(page);

  const trail = page.locator(".public-steps-trail").first();
  const filled = (offset: number) =>
    trail.evaluate(async (element, distance) => {
      window.scrollBy({ top: element.getBoundingClientRect().top - distance, behavior: "instant" });
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
      return Number(getComputedStyle(element, "::before").scale.split(" ").at(-1));
    }, offset);

  const early = await filled(300);
  const late = await filled(-200);
  expect(late).toBeGreaterThan(early);

  const header = page.locator(".public-header");
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, 240);
  await expect(header).not.toBeInViewport();
  await page.mouse.wheel(0, -240);
  await expect(header).toBeInViewport({ ratio: 1 });
});

test("home stays readable down to the footer", async ({ page }) => {
  await page.goto("/");

  const journey = page.getByRole("heading", { name: "Recorrido de la muestra" });
  await journey.scrollIntoViewIfNeeded();
  await expect(journey).toBeVisible();
  await page.getByRole("contentinfo").scrollIntoViewIfNeeded();
  await expect(page.getByRole("contentinfo")).toBeVisible();
});

test("reduced motion leaves plain scrolling and a plain control", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();

  await page.goto("/servicios");
  await waitForHydration(page);
  await scrollToEnd(page);
  await expect(band(page)).toContainText("Continuar en");
  await expect(band(page).getByText("Siga bajando")).toBeHidden();
  await expect(page.locator(".public-header")).toBeInViewport({ ratio: 1 });

  await page.mouse.move(640, 300);
  for (let notch = 0; notch < 6; notch += 1) await page.mouse.wheel(0, 120);
  expect(await pull(page)).toBe(0);
  await expect(page).toHaveURL(/\/servicios$/);

  await band(page).click();
  await expect(page).toHaveURL(/\/profesionales$/);
  await expect(cover(page)).toHaveCount(0);
  await context.close();
});

test("mobile navbar still opens and closes over the public pages", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");

  const toggle = page.getByLabel("Abrir navegación VETNEB");
  const mobileNav = page.getByRole("navigation", { name: "Navegación mobile" });

  await toggle.click();
  await expect(mobileNav).toBeVisible();

  await toggle.click();
  await expect(mobileNav).toBeHidden();
});
