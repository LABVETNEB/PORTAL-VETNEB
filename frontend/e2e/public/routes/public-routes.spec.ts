import { expect, test, type Page } from "@playwright/test";

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

async function clickAndExpectNavigation(
  page: Page,
  name: string,
  expectedUrl: string,
): Promise<void> {
  const control = page.getByRole("link", { name });

  await expect(control).toBeVisible();
  await expect(control).toBeEnabled();
  await control.click();
  await expect(page).toHaveURL(expectedUrl);
}

const routes = [
  { path: "/", text: /VETNEB/i },
  { path: "/servicios", text: /servicios/i },
  { path: "/profesionales", text: /Encuentre una veterinaria/i },
  { path: "/clinicas", text: /Portal para cl.nicas veterinarias/i },
  { path: "/particulares", text: /Acceda al seguimiento y al informe de su caso con token seguro/i },
  { path: "/contacto", text: /contacto/i },
  { path: "/login", text: /VETNEB|login|acceso/i },
];

for (const route of routes) {
  test(`renders public route ${route.path}`, async ({ page }) => {
    const response = await page.goto(route.path);

    expect(response?.ok(), `${route.path} should return a successful response`).toBeTruthy();
    await expect(page.locator("body")).toBeVisible();
    await expect(page.locator("body")).toContainText(route.text);
  });
}

const seoLandings = [
  {
    path: "/citologia-veterinaria",
    heading: "Citología veterinaria",
    title:
      "Citología Veterinaria | Servicio Citológico y Citopatológico Veterinario | Portal VETNEB",
  },
  {
    path: "/histopatologia-veterinaria",
    heading: "Histopatología veterinaria",
    title:
      "Histopatología Veterinaria | Servicio Histopatológico Veterinario | Portal VETNEB",
  },
  {
    path: "/informes-veterinarios",
    heading: "Informes veterinarios",
    title:
      "Informes Veterinarios | Resultados Veterinarios Online | Portal VETNEB",
  },
  {
    path: "/laboratorio-patologico-veterinario",
    heading: "Laboratorio patológico veterinario",
    title:
      "Laboratorio Patológico Veterinario | Anatomía Patológica Veterinaria | Portal VETNEB",
  },
];

type JsonLdNode = Record<string, unknown>;

function collectJsonLdNodes(documents: unknown[]): JsonLdNode[] {
  return documents.flatMap((document) => {
    const roots = Array.isArray(document) ? document : [document];
    return roots.flatMap((root) => {
      if (!root || typeof root !== "object") return [];
      const graph = (root as JsonLdNode)["@graph"];
      return [root as JsonLdNode, ...(Array.isArray(graph) ? graph : [])];
    });
  });
}

function isServiceNode(node: JsonLdNode): boolean {
  const type = node["@type"];
  return Array.isArray(type) ? type.includes("Service") : type === "Service";
}

for (const landing of seoLandings) {
  test(`renders SEO identity for ${landing.path}`, async ({ page }) => {
    const response = await page.goto(landing.path);

    expect(response?.ok(), `${landing.path} should return a successful response`).toBeTruthy();
    await expect(
      page.getByRole("heading", { level: 1, name: landing.heading, exact: true }),
    ).toBeVisible();
    await expect(page).toHaveTitle(landing.title);

    const canonical = page.locator('link[rel="canonical"]');
    await expect(canonical).toHaveCount(1);
    const canonicalHref = await canonical.getAttribute("href");
    expect(canonicalHref).not.toBeNull();
    const canonicalUrl = new URL(canonicalHref!);
    expect(canonicalUrl.pathname).toBe(landing.path);

    const jsonLdDocuments = await page
      .locator('script[type="application/ld+json"]')
      .evaluateAll((scripts) =>
        scripts.map((script) => JSON.parse(script.textContent ?? "null")),
      );
    const matchingServices = collectJsonLdNodes(jsonLdDocuments).filter(
      (node) =>
        isServiceNode(node) &&
        typeof node.url === "string" &&
        new URL(node.url).href === canonicalUrl.href,
    );
    expect(
      matchingServices,
      `${landing.path} should publish one Service JSON-LD node for its canonical`,
    ).toHaveLength(1);
  });
}

test.describe("particulares hero action hierarchy (PR-PUX1)", () => {
  test("renders hero, primary action and next-step zone", async ({ page }) => {
    await page.goto("/particulares");

    await expect(page.locator('[data-particulares-hero="true"]')).toBeVisible();
    await expect(
      page.locator('[data-particulares-primary-action="true"]'),
    ).toBeVisible();
    await expect(
      page.locator('[data-particulares-next-step-zone="true"]'),
    ).toBeVisible();
  });

  test("primary action is visible in the first viewport on mobile without horizontal overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/particulares");

    const primaryAction = page.locator(
      '[data-particulares-primary-action="true"]',
    );
    await expect(primaryAction).toBeVisible();
    await expect(primaryAction).toBeInViewport();

    await expectNoHorizontalOverflow(page);
  });
});

test.describe("particulares mobile no-regression evidence (PR-PUX4)", () => {
  const mobileViewports = [
    { width: 390, height: 844 },
    { width: 360, height: 740 },
  ];

  for (const viewport of mobileViewports) {
    test(`keeps hero, primary action and next-step zone visible without horizontal overflow at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto("/particulares");

      await expect(page.locator('[data-particulares-hero="true"]')).toBeVisible();

      const primaryAction = page.locator(
        '[data-particulares-primary-action="true"]',
      );
      await expect(primaryAction).toBeVisible();
      await expect(primaryAction).toBeInViewport();

      await expect(
        page.locator('[data-particulares-next-step-zone="true"]'),
      ).toBeVisible();

      await expectNoHorizontalOverflow(page);
    });
  }

  test("keeps public navigation to /login reachable from /particulares on mobile", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/particulares");

    await expectNoHorizontalOverflow(page);

    await clickAndExpectNavigation(
      page,
      "Inicie sesión en el portal",
      "/login",
    );
  });
});

test("unknown route renders the branded not-found page without mobile overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    window.localStorage.setItem("vetneb-theme-mode", "dark-gray");
  });

  const response = await page.goto("/ruta-institucional-inexistente", {
    waitUntil: "domcontentloaded",
  });

  expect(response?.status()).toBe(404);
  await expect(page.locator("html")).toHaveAttribute(
    "data-theme",
    "dark-gray",
  );
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Página no encontrada",
    }),
  ).toBeVisible();
  await expect(page.locator("body")).toContainText("VETNEB");
  await expect(
    page.getByRole("link", { name: "Volver al inicio" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Ver servicios" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Contactar" }),
  ).toBeVisible();
  const robotsDirectives = await page
    .locator('meta[name="robots"]')
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("content") ?? ""),
    );
  expect(
    robotsDirectives.some((directive) => /noindex/i.test(directive)),
    "not-found must include Next.js automatic noindex",
  ).toBeTruthy();

  for (const prohibited of [
    "DEMO-000",
    "caso demo",
    "datos ficticios",
    "stack trace",
    "Internal Server Error",
  ]) {
    await expect(page.locator("body")).not.toContainText(prohibited);
  }

  await expectNoHorizontalOverflow(page);

  await clickAndExpectNavigation(page, "Ver servicios", "/servicios");

  await page.goto("/ruta-institucional-inexistente", {
    waitUntil: "domcontentloaded",
  });
  await clickAndExpectNavigation(page, "Contactar", "/contacto");

  await page.goto("/ruta-institucional-inexistente", {
    waitUntil: "domcontentloaded",
  });
  await clickAndExpectNavigation(page, "Volver al inicio", "/");
});

test("global metadata publishes one dedicated OpenGraph and Twitter image", async ({
  page,
  request,
}) => {
  await page.goto("/");

  await expect(page.locator('meta[property="og:image"]')).toHaveCount(1);
  await expect(
    page.locator('meta[property="og:image:width"]'),
  ).toHaveAttribute("content", "1200");
  await expect(
    page.locator('meta[property="og:image:height"]'),
  ).toHaveAttribute("content", "630");
  await expect(page.locator('meta[name="twitter:image"]')).toHaveCount(1);
  await expect(
    page.locator('meta[name="twitter:image:width"]'),
  ).toHaveAttribute("content", "1200");
  await expect(
    page.locator('meta[name="twitter:image:height"]'),
  ).toHaveAttribute("content", "630");

  const openGraphImage = new URL(
    (await page
      .locator('meta[property="og:image"]')
      .getAttribute("content"))!,
  );
  const twitterImage = new URL(
    (await page
      .locator('meta[name="twitter:image"]')
      .getAttribute("content"))!,
  );

  expect(openGraphImage.pathname).toBe("/images/og-vetneb.png");
  expect(twitterImage.pathname).toBe("/images/og-vetneb.png");

  for (const imageUrl of [openGraphImage, twitterImage]) {
    const imageResponse = await request.get(
      `${imageUrl.pathname}${imageUrl.search}`,
    );
    expect(imageResponse.ok()).toBeTruthy();
    expect(imageResponse.headers()["content-type"]).toContain("image/png");

    const bytes = await imageResponse.body();
    expect([...bytes.subarray(0, 8)]).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    expect(bytes.readUInt32BE(16)).toBe(1200);
    expect(bytes.readUInt32BE(20)).toBe(630);
  }
});

test("following links from the home page reaches every page of the sitemap", async ({ request }) => {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  const listed = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => new URL(url).pathname);
  const seen = new Set(["/"]);

  for (const path of seen) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const html = (await response.text()).replace(/<script[\s\S]*?<\/script>/g, "");

    for (const [, href] of html.matchAll(/<a\s[^>]*?href="(\/[^"#?]*)/g)) seen.add(href);
  }

  expect(listed.length).toBeGreaterThan(1);
  expect(listed.filter((path) => !seen.has(path))).toEqual([]);
  expect([...seen].filter((path) => path.startsWith("/dashboard"))).toEqual([]);
});

test("a public link opens in a new tab and leaves the current page in place", async ({ page, context }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const link = page.getByRole("navigation", { name: "Navegación principal" }).getByRole("link", { name: "Servicios", exact: true });
  await expect(link).toHaveAttribute("data-public-route-control-hydrated", "true");

  const opened = context.waitForEvent("page");
  await link.click({ modifiers: ["ControlOrMeta"] });
  await expect(await opened).toHaveURL("/servicios");
  await expect(page).toHaveURL("/");
  await expect(page.locator(".public-cover")).toHaveCount(0);
});
