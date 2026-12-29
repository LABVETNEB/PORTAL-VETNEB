import { type Locator, type Page, expect, test } from "@playwright/test";

const primaryDestinations = [
  "Servicios",
  "Profesionales",
  "Clínicas",
  "Precios",
  "Particulares",
  "Contacto",
];

const prohibitedPublicCopy = [
  "MUESTRA",
  "DEMOSTRATIVO",
  "ejemplo visual",
  "sin datos reales",
  "caso demo",
  "DEMO-000",
  "DEMO-CLINICA-001",
  "paciente demostrativo",
  "clínica demostrativa",
  "preview de informe simulado",
  "panel operativo simulado",
  "dashboard ficticio",
  "informe inventado",
  "datos ficticios visibles",
];

test("desktop navbar and footer preserve the public information architecture", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1536, height: 900 });
  await page.goto("/");

  const desktopNav = page.getByRole("navigation", {
    name: "Navegación principal",
  });
  await expect(desktopNav).toBeVisible();
  await expect(desktopNav).not.toContainText("Diagnóstico");
  await expect(desktopNav).not.toContainText("Operación");
  await expect(desktopNav).not.toContainText("Acceso");

  for (const destination of primaryDestinations) {
    await expect(
      desktopNav.getByRole("button", { name: destination, exact: true }),
    ).toBeVisible();
  }

  const header = page.getByRole("banner");
  await expect(
    header.getByRole("button", { name: "Iniciar sesión", exact: true }),
  ).toBeVisible();
  await expect(
    header.getByRole("button", { name: "Solicitar acceso", exact: true }),
  ).toBeVisible();

  const footer = page.getByRole("contentinfo");
  await expect(footer).toContainText("Navegación");
  await expect(footer).toContainText("Acceso");
  await expect(footer).not.toContainText("Diagnóstico / Servicios");
  await expect(footer).not.toContainText("Operación clínica");
  await expect(footer).toContainText("Blvd. Italia 274 - Villa María - Córdoba");
  await expect(footer).toContainText("Lunes a viernes de 8 a 17hs");
  await expect(footer).toContainText("WhatsApp");
  await expect(footer).toContainText("lab.vetneb@gmail.com");
  await expect(
    footer.getByTitle("Mapa de ubicación de Servicio Patológico VETNEB"),
  ).toHaveCount(1);

  for (const text of prohibitedPublicCopy) {
    await expect(page.locator("body")).not.toContainText(text);
  }
});

test("mobile navigation opens closes and retains public links", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");

  const toggle = page.getByLabel("Abrir navegación VETNEB");
  const mobileNav = page.getByRole("navigation", {
    name: "Navegación mobile",
  });

  await expect(mobileNav).not.toBeVisible();
  await toggle.click();
  await expect(mobileNav).toBeVisible();

  for (const destination of primaryDestinations) {
    await expect(
      mobileNav.getByRole("button", { name: destination, exact: true }),
    ).toBeVisible();
  }

  await expect(
    page.getByRole("banner").getByRole("button", {
      name: "Iniciar sesión",
      exact: true,
    }),
  ).toBeVisible();

  await toggle.click();
  await expect(mobileNav).not.toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => document.documentElement.clientWidth),
  );
});

test("the full-screen menu closes with Escape or a choice and locks the page behind it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/servicios");

  const toggle = page.getByLabel("Abrir navegación VETNEB");
  const mobileNav = page.getByRole("navigation", { name: "Navegación mobile" });

  await expect(async () => {
    if (!(await mobileNav.isVisible())) await toggle.click();
    await page.keyboard.press("Escape");
    await expect(mobileNav).toBeHidden({ timeout: 1_000 });
  }).toPass();
  await expect(toggle).toBeFocused();

  await toggle.click();
  await expect(mobileNav).toBeVisible();
  await expect(page.locator("html")).toHaveCSS("overflow-y", "hidden");

  await expect
    .poll(() => mobileNav.evaluate((panel) => Math.round(panel.getBoundingClientRect().bottom)))
    .toBe(812);
  await expect(mobileNav.getByRole("button", { name: "Solicitar acceso" })).toBeInViewport({ ratio: 1 });

  await mobileNav.getByRole("button", { name: "Servicios", exact: true }).click();
  await expect(mobileNav).toBeHidden();
  await expect(page.locator("html")).not.toHaveCSS("overflow-y", "hidden");
});

test("footer copies contact data and the FAQ keeps one answer open", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/servicios");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          document.documentElement.dataset.copied = text;
        },
      },
    });
  });

  const footer = page.getByRole("contentinfo");
  await expect(async () => {
    await footer.getByRole("button", { name: "Copiar mail" }).click();
    await expect(footer.getByRole("status").filter({ hasText: "Copiado" })).toHaveCount(1, { timeout: 1_000 });
  }).toPass();
  await expect(page.locator("html")).toHaveAttribute("data-copied", "lab.vetneb@gmail.com");

  const faq = page.getByRole("region", { name: "Preguntas frecuentes:" });
  await faq.getByText("¿Cómo se envía la muestra?").click();
  await expect(faq.getByText("bolsa tipo ziploc")).toBeVisible();
  await faq.getByText("¿Cuál es el costo de estudio?").click();
  await expect(faq.getByText("Existe un costo básico")).toBeVisible();
  await expect(faq.getByText("bolsa tipo ziploc")).toBeHidden();
});

const intermediateOverflowRoutes = ["/", "/servicios", "/precios", "/contacto"];

for (const width of [1024, 1180]) {
  test(`public routes have no horizontal overflow at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });

    for (const route of intermediateOverflowRoutes) {
      await page.goto(route);
      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(
        overflow,
        `${route} must not overflow horizontally at ${width}px`,
      ).toBeLessThanOrEqual(0);
    }
  });
}

test("desktop navbar becomes visible at xl width", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");

  await expect(
    page.getByRole("navigation", { name: "Navegación principal" }),
  ).toBeVisible();
});

for (const activation of [
  { key: "Enter", width: 1280 },
  { key: "Space", width: 375 },
] as const) {
  test(`keyboard users activate the skip control with ${activation.key}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: activation.width, height: 812 });
    await page.goto("/");

    const skipControl = page.getByRole("button", {
      name: "Saltar al contenido principal",
    });

    const hidden = await skipControl.boundingBox();
    expect(hidden, "skip control must exist in the public layout").not.toBeNull();
    expect(hidden!.y).toBeLessThan(0);

    await page.keyboard.press("Tab");
    await expect(skipControl).toBeFocused();

    const revealed = await skipControl.boundingBox();
    expect(revealed).not.toBeNull();
    expect(revealed!.y).toBeGreaterThanOrEqual(0);
    expect(revealed!.x).toBeGreaterThanOrEqual(0);
    expect(revealed!.x + revealed!.width).toBeLessThanOrEqual(activation.width);

    await page.keyboard.press(activation.key);
    await expect(page.locator("#main-content")).toBeFocused();
    await expect(page.locator("#main-content")).toHaveAttribute(
      "tabindex",
      "-1",
    );

    await page.keyboard.press("Tab");
    await expect(page.locator("#main-content")).not.toBeFocused();
    await expect(page.locator("#main-content")).not.toHaveAttribute("tabindex");

    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });
}

test("VETNEB badge position across desktop viewports", async ({ page }) => {
  test.setTimeout(90_000);

  for (const width of [1280, 1366, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/servicios");

    const nav = page.getByRole("navigation", {
      name: "Navegación principal",
    });

    await expect(nav).toBeVisible();

    const clinics = nav.getByRole("button", {
      name: "Clínicas",
      exact: true,
    });

    const logo = nav.getByRole("button", {
      name: "VETNEB",
      exact: true,
    });

    const particulars = nav.getByRole("button", {
      name: "Particulares",
      exact: true,
    });

    await expect(clinics).toBeVisible();
    await expect(logo).toBeVisible();
    await expect(particulars).toBeVisible();

    const labels = (await nav.getByRole("button").allTextContents())
      .map((value) => value.trim());

    const clinicIndex = labels.indexOf("Clínicas");
    const logoIndex = labels.indexOf("VETNEB");
    const particularIndex = labels.indexOf("Particulares");

    expect(clinicIndex).toBeGreaterThanOrEqual(0);
    expect(logoIndex).toBe(clinicIndex + 1);
    expect(particularIndex).toBe(logoIndex + 1);

    const a = await clinics.boundingBox();
    const b = await logo.boundingBox();
    const c = await particulars.boundingBox();

    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect(c).not.toBeNull();

    expect(a!.x + a!.width).toBeLessThanOrEqual(b!.x + 1);
    expect(b!.x + b!.width).toBeLessThanOrEqual(c!.x + 1);

    const centers = [
      a!.y + a!.height / 2,
      b!.y + b!.height / 2,
      c!.y + c!.height / 2,
    ];

    expect(Math.max(...centers) - Math.min(...centers))
      .toBeLessThanOrEqual(4);

    const geometry = await page.evaluate(() => {
      const header = document.querySelector("header");
      const controls = Array.from(
        header?.querySelectorAll("button") ?? [],
      ).filter((button) => {
        const rect = button.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      });

      const overlaps = controls.some((first, index) => {
        const a = first.getBoundingClientRect();

        return controls.slice(index + 1).some((second) => {
          if (first.contains(second) || second.contains(first)) {
            return false;
          }

          const b = second.getBoundingClientRect();

          return (
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2
          );
        });
      });

      return {
        overlaps,
        overflow:
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      };
    });

    expect(geometry.overlaps).toBe(false);
    expect(geometry.overflow).toBeLessThanOrEqual(0);

    await logo.click();
    await expect(page).toHaveURL(/127\.0\.0\.1:3000\/?$/);
  }
});

test("VETNEB navigation remains responsive", async ({ page }) => {
  test.setTimeout(90_000);

  for (const width of [375, 768, 1024, 1180]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");

    const desktopNav = page.getByRole("navigation", {
      name: "Navegación principal",
    });

    await expect(desktopNav).toBeHidden();

    const toggle = page.getByLabel("Abrir navegación VETNEB");

    const mobileNav = page.getByRole("navigation", {
      name: "Navegación mobile",
    });

    await expect(toggle).toBeVisible();
    await expect(mobileNav).toBeHidden();

    await toggle.click();
    await expect(mobileNav).toBeVisible();

    await expect(
      mobileNav.getByRole("button", {
        name: "Clínicas",
        exact: true,
      }),
    ).toBeVisible();

    await expect(
      mobileNav.getByRole("button", {
        name: "Particulares",
        exact: true,
      }),
    ).toBeVisible();

    await toggle.click();
    await expect(mobileNav).toBeHidden();

    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );

    expect(overflow).toBeLessThanOrEqual(0);
  }
});

test("desktop navbar menu stays geometrically centered in the container", async ({
  page,
}) => {
  test.setTimeout(90_000);

  const expectedOrder = [
    "Servicios",
    "Profesionales",
    "Clínicas",
    "VETNEB",
    "Particulares",
    "Contacto",
    "Precios",
  ];

  for (const width of [1280, 1366, 1440, 1535, 1536, 1759, 1760, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/servicios");

    const nav = page.getByRole("navigation", {
      name: "Navegación principal",
    });

    await expect(nav).toBeVisible();

    const labels = (await nav.getByRole("button").allTextContents()).map(
      (value) => value.trim(),
    );

    expect(labels, `order at ${width}px`).toEqual(expectedOrder);

    const measures = await page.evaluate(() => {
      const container = document.querySelector("header > div");
      const menu = document.querySelector(
        'nav[aria-label="Navegación principal"]',
      );
      const actions = container?.lastElementChild;

      if (!container || !menu || !actions) {
        return null;
      }

      const c = container.getBoundingClientRect();
      const n = menu.getBoundingClientRect();
      const r = actions.getBoundingClientRect();
      const style = getComputedStyle(container);
      const paddingLeft = Number.parseFloat(style.paddingLeft);
      const paddingRight = Number.parseFloat(style.paddingRight);
      const contentLeft = c.left + paddingLeft;
      const contentRight = c.right - paddingRight;

      return {
        containerCenter: (contentLeft + contentRight) / 2,
        navCenter: n.left + n.width / 2,
        navLeft: n.left,
        navRight: n.right,
        actionsLeft: r.left,
        actionsRight: r.right,
        contentLeft,
        contentRight,
        overflow:
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      };
    });

    expect(measures, `measures at ${width}px`).not.toBeNull();

    const m = measures!;
    const centerError = Math.abs(m.navCenter - m.containerCenter);

    expect(centerError, `center error at ${width}px`).toBeLessThanOrEqual(2);
    expect(m.actionsLeft - m.navRight, `gap at ${width}px`).toBeGreaterThanOrEqual(
      16,
    );
    expect(m.navLeft, `nav left at ${width}px`).toBeGreaterThanOrEqual(
      m.contentLeft,
    );
    expect(m.actionsRight, `actions right at ${width}px`).toBeLessThanOrEqual(
      m.contentRight + 1,
    );
    expect(m.overflow, `overflow at ${width}px`).toBeLessThanOrEqual(0);

    await expect(
      nav.getByRole("button", { name: "VETNEB", exact: true }),
    ).toBeInViewport({ ratio: 1 });
  }
});

test("access CTA visibility follows the 1280 and 1536 breakpoints", async ({
  page,
}) => {
  test.setTimeout(90_000);

  const cases = [
    { width: 1279, visible: true },
    { width: 1280, visible: false },
    { width: 1535, visible: false },
    { width: 1536, visible: true },
  ];

  for (const { width, visible } of cases) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/servicios");

    const cta = page
      .getByRole("banner")
      .getByRole("button", { name: "Solicitar acceso", exact: true });

    if (visible) {
      await expect(cta, `CTA at ${width}px`).toBeVisible();
    } else {
      await expect(cta, `CTA at ${width}px`).toBeHidden();
    }

    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
      `overflow at ${width}px`,
    ).toBeLessThanOrEqual(0);

    const contact = page
      .getByRole("banner")
      .getByRole("navigation", { name: "Navegación principal" })
      .getByRole("button", { name: "Contacto", exact: true });

    if (width >= 1280) {
      await expect(contact, `Contacto at ${width}px`).toBeVisible();
    }
  }
});

/** Visible is not enough: the fixed header can cover a heading in the viewport. */
async function expectBelowHeader(page: Page, heading: Locator) {
  await expect(heading).toBeInViewport({ ratio: 1 });
  await expect
    .poll(async () => {
      const [header, title] = await Promise.all([page.getByRole("banner").boundingBox(), heading.boundingBox()]);
      return Math.round(title!.y - (header!.y + header!.height));
    })
    .toBeGreaterThanOrEqual(0);
}

for (const { width, height, isMenu } of [
  { width: 1600, height: 900, isMenu: false },
  { width: 390, height: 812, isMenu: true },
]) {
  test(`Solicitar acceso shows the contact form title below the header at ${width}px, also when repeated`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/servicios");

    const header = page.getByRole("banner");
    const heading = page.locator("#contact-form-heading");
    const requestAccess = async () => {
      if (isMenu) await header.locator("summary").first().click();
      await header.getByRole("button", { name: "Solicitar acceso", exact: true }).click();
    };

    await requestAccess();
    await expect(page).toHaveURL("/contacto#contact-form");
    await expectBelowHeader(page, heading);

    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect(heading).not.toBeInViewport();
    await requestAccess();
    await expectBelowHeader(page, heading);
  });
}

test("the two laboratory studies lead to their own block", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  for (const [name, anchor] of [
    ["Tinciones Especiales", "tinciones-especiales"],
    ["Diagnóstico Integral", "diagnostico-integral"],
  ] as const) {
    await page.goto("/");
    await page.getByRole("button", { name: `Ver ${name}` }).click();
    await expect(page).toHaveURL(`/laboratorio-patologico-veterinario#${anchor}`);
    await expectBelowHeader(page, page.locator(`#${anchor}`).getByRole("heading"));
  }
});

test("the footer also leads to Precios", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Navegación secundaria" })
    .getByRole("button", { name: "Precios", exact: true })
    .click();
  await expect(page).toHaveURL("/precios");
});
