import assert from "node:assert/strict";
import test from "node:test";
import { readSourceFile as read } from "../../../helpers/tracked-source-files.ts";
import { parseTsx } from "../dashboard/dashboard-source-oracle.ts";
import { runModule } from "../admin/source-function-runner.ts";

const NAVBAR_PATH = "frontend/src/components/layout/Navbar.tsx";
const FOOTER_PATH = "frontend/src/components/layout/Footer.tsx";
const SHELL_CSS_PATH = "frontend/src/styles/public/shell.css";
const PUBLIC_LAYOUT_PATH = "frontend/src/components/layout/PublicLayout.tsx";
const HOME_PAGE_PATH = "frontend/src/app/page.tsx";
const SERVICIOS_PAGE_PATH = "frontend/src/app/servicios/page.tsx";
const PUBLIC_ROUTE_CONTROL_PATH = "frontend/src/components/public/PublicRouteControl.tsx";
const SPECIMEN_JOURNEY_COMPONENT_PATH =
  "frontend/src/components/public/SpecimenJourneySection.tsx";

// ─── PR #899: Secondary hero gradient + servicios card hover palette ─────────

test("servicios premium-card hover palette avoids legacy sky color classes", () => {
  const source = read(SERVICIOS_PAGE_PATH);

  assert.equal(source.includes("bg-sky-50"), false);
  assert.equal(source.includes("border-sky-300"), false);
  assert.equal(source.includes("hover:[&_.premium-card]:shadow-xl"), false);
});

// ─── PR #900: CTA interactions + FAQ chevron feedback ────────────────────────

test("footer FAQ opens one question at a time and its icon turns into a close mark", () => {
  const source = read(FOOTER_PATH);
  const css = read(SHELL_CSS_PATH);

  assert.ok(source.includes('<details key={item.question} name="public-faq">'));
  assert.match(css, /\.public-faq details\[open\] \.public-faq-icon \{\s*rotate: 135deg;/);
});

test("footer map CTA is an opaque light pill over the dark footer", () => {
  const source = read(FOOTER_PATH);

  assert.ok(source.includes("public-pill public-pill-small public-pill-light"));
  assert.match(read(SHELL_CSS_PATH), /\.public-pill-light \{\s*--pill-bg: #fff;\s*--pill-fg: hsl\(205 58% 15%\);/);
  assert.equal(source.includes("border-white/15"), false);
  assert.equal(source.includes("bg-white/8"), false);
});

// ─── PR #901: Subtle depth in flat public sections ────────────────────────────

test("home trust section sits on the soft canvas without its own gradient", () => {
  const source = read(HOME_PAGE_PATH);

  assert.ok(source.includes('<section className="public-section" aria-labelledby="clinical-trust-heading">'));
  assert.equal(
    source.includes("bg-gradient-to-b from-white via-white to-vetneb-surface/40"),
    false,
  );
});

test("home final CTA section stands on the dark surface", () => {
  const source = read(HOME_PAGE_PATH);

  assert.ok(source.includes('className="public-section public-section-dark"\n          aria-labelledby="cta-heading"'));
});

test("public shell styles stay scoped and leave display to the Particular layer", () => {
  const css = read(SHELL_CSS_PATH).replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((rule) => ({
    selector: rule[1].trim(),
    body: rule[2],
  }));

  assert.ok(rules.length > 50);
  assert.ok(read(PUBLIC_LAYOUT_PATH).includes('import "@/styles/public/shell.css";'));

  for (const { selector, body } of rules) {
    assert.ok(selector === "from" || selector.includes(".public-"), `${selector} is not scoped`);
    if (/(^|,)\s*\.public-(footer|faq)$/.test(selector)) {
      assert.equal(/(^|;)\s*display:/.test(body), false, `${selector} must not set display`);
    }
  }
});

// ─── PR #902: Scroll reveal + process step depth ──────────────────────────────

test("home journey numbers light up as the trail reaches them", () => {
  const source = read(SPECIMEN_JOURNEY_COMPONENT_PATH);

  assert.ok(source.includes("public-steps public-steps-trail"));
  assert.match(
    read("frontend/src/styles/public/pages.css"),
    /\.public-steps-trail \.public-steps-number \{\s*animation: public-steps-light linear both;/,
  );
});

// ─── PR #903: Navbar depth + active route state ───────────────────────────────

test("navbar blurs through a pseudo-element so its full-screen menu covers the viewport", () => {
  const css = read(SHELL_CSS_PATH);

  assert.ok(read(NAVBAR_PATH).includes('<header className="public-header">'));
  assert.match(css, /\.public-header::before \{[^}]*backdrop-filter: blur\(16px\);/);
  assert.equal(css.indexOf("backdrop-filter"), css.lastIndexOf("backdrop-filter"));
});

test("navbar desktop and mobile nav links pass activeClassName to PublicRouteControl", () => {
  const source = read(NAVBAR_PATH);

  const css = read(SHELL_CSS_PATH);

  for (const name of ["public-header-link-current", "public-menu-link-current"]) {
    assert.ok(source.includes(`activeClassName="${name}"`));
    assert.ok(css.includes(`.${name}`), `${name} must be styled`);
  }
});

test("navbar CTA controls carry no activeClassName — only nav link loops do", () => {
  const source = read(NAVBAR_PATH);

  const occurrences = (source.match(/activeClassName=/g) ?? []).length;

  assert.equal(
    occurrences,
    2,
    `activeClassName must appear exactly in desktop and mobile nav link loops (expected 2, got ${occurrences})`,
  );
});

test("PublicRouteControl imports usePathname and declares activeClassName prop", () => {
  const source = read(PUBLIC_ROUTE_CONTROL_PATH);

  assert.ok(source.includes("usePathname"));
  assert.ok(source.includes("activeClassName?: string;"));
});

test("PublicRouteControl emits aria-current=page when the route is active", () => {
  const source = read(PUBLIC_ROUTE_CONTROL_PATH);

  assert.ok(source.includes('aria-current={isRouteActive ? "page" : undefined}'));
});

test("TEST-GLOBAL-08 G06-P16 kills M-P04 when a later prop spread clears aria-current", () => {
  const source = read(PUBLIC_ROUTE_CONTROL_PATH);
  const ariaCurrent = (candidate: string) => {
    const PublicRouteControl = runModule(
      parseTsx(candidate, PUBLIC_ROUTE_CONTROL_PATH),
      {
        react: { useCallback: (callback: unknown) => callback, useEffect: () => undefined },
        "next/navigation": { usePathname: () => "/profesionales", useRouter: () => ({}) },
        "@/components/ui/button": { buttonVariants: () => "" },
        "@/lib/public-page-sequence": { publicPagePath: (href: string) => href },
        "@/lib/routes": { isDashboardRoute: () => false, ROUTES: {} },
        "@/lib/utils": { cn: (...classes: unknown[]) => classes.filter(Boolean).join(" ") },
      },
      { React: { createElement: (type: unknown, props: Record<string, unknown>) => ({ type, props }) } },
    ).PublicRouteControl as (props: Record<string, unknown>) => { props: Record<string, unknown> };
    return PublicRouteControl({
      href: "/profesionales",
      children: "Profesionales",
      variant: "bare",
      activeClassName: "active",
    }).props["aria-current"];
  };

  assert.equal(ariaCurrent(source), "page");
  const mutant = source.replace(
    'aria-current={isRouteActive ? "page" : undefined}',
    'aria-current={isRouteActive ? "page" : undefined} {...{ "aria-current": undefined }}',
  );
  assert.notEqual(mutant, source, "M-P04 must be applicable");
  assert.equal(ariaCurrent(mutant), undefined, "M-P04 clears the active-route state");
});

test("PublicRouteControl active route logic: root exact-only, nested prefix-aware", () => {
  const source = read(PUBLIC_ROUTE_CONTROL_PATH);

  assert.ok(source.includes("activeClassName != null &&"));
  assert.ok(source.includes('href === "/" ? pathname === "/" :'));
  assert.ok(source.includes('pathname === href || pathname.startsWith(href + "/")'));
});

type RenderedControl = { type: unknown; props: Record<string, unknown> };

/** Runs the real control and returns the native element it ends up rendering. */
function renderRouteControl(props: Record<string, unknown>, pathname = "/", pushed: string[] = []): RenderedControl {
  const { publicPagePath } = runModule(
    parseTsx(read("frontend/src/lib/public-page-sequence.ts"), "public-page-sequence.ts"),
    {},
  );
  const { isDashboardRoute, PUBLIC_STANDALONE_ROUTES, ROUTES } = runModule(
    parseTsx(read("frontend/src/lib/routes.ts"), "routes.ts"),
    {},
  );
  const PublicRouteControl = runModule(
    parseTsx(read(PUBLIC_ROUTE_CONTROL_PATH), PUBLIC_ROUTE_CONTROL_PATH),
    {
      react: { useCallback: (callback: unknown) => callback, useEffect: () => undefined },
      "next/navigation": { usePathname: () => pathname, useRouter: () => ({ push: (href: string) => pushed.push(href) }) },
      "@/components/ui/button": { buttonVariants: () => "" },
      "@/lib/public-page-sequence": { publicPagePath },
      "@/lib/routes": { isDashboardRoute, PUBLIC_STANDALONE_ROUTES, ROUTES },
      "@/lib/utils": { cn: (...classes: unknown[]) => classes.filter(Boolean).join(" ") },
    },
    { URL, React: { createElement: (type: unknown, elementProps: Record<string, unknown>) => ({ type, props: elementProps }) } },
  ).PublicRouteControl as (props: Record<string, unknown>) => RenderedControl;
  const control = PublicRouteControl({ children: "x", variant: "bare", ...props });

  return (control.type as (elementProps: Record<string, unknown>) => RenderedControl)(control.props);
}

test("public destinations are links on the public site and buttons everywhere else", () => {
  for (const variant of ["bare", "textLink", "primaryLight"]) {
    for (const href of ["/", "/contacto", "/contacto#contact-form", "/profesionales/23", "/login", "/privacidad", "/verificar"]) {
      const link = renderRouteControl({ href, variant });
      assert.equal(link.type, "a", href);
      assert.equal(link.props.href, href);

      const inDashboard = renderRouteControl({ href, variant }, "/dashboard/informes");
      assert.equal(inDashboard.type, "button", href);
      assert.equal(inDashboard.props.type, "button");
      assert.equal(inDashboard.props.href, undefined);
    }
    for (const href of ["#contact-form", "/dashboard", "//attacker.example", "javascript:alert(1)"]) {
      assert.equal(renderRouteControl({ href, variant }).type, "button", href);
    }
    assert.equal(renderRouteControl({ href: "/contacto", variant, disabled: true }).type, "button");
  }
});

test("a plain click navigates in place and a modified click is left to the browser", () => {
  const click = (modifiers: Record<string, boolean>) => {
    const pushed: string[] = [];
    let prevented = false;
    const link = renderRouteControl({ href: "/contacto" }, "/", pushed);
    (link.props.onClick as (event: unknown) => void)({
      ...modifiers,
      defaultPrevented: false,
      preventDefault: () => {
        prevented = true;
      },
    });
    return { prevented, pushed };
  };

  assert.deepEqual(click({}), { prevented: true, pushed: ["/contacto"] });
  for (const key of ["metaKey", "ctrlKey", "shiftKey", "altKey"]) {
    assert.deepEqual(click({ [key]: true }), { prevented: false, pushed: [] }, key);
  }
});

test("a public page with a hash keeps the pre-hydration fallback", () => {
  const fallbackHref = (href: string) => renderRouteControl({ href }).props["data-public-route-href"];

  for (const href of ["/contacto", "/contacto#contact-form", "/dashboard"]) {
    assert.equal(fallbackHref(href), href);
  }
  for (const href of ["#contact-form", "/dashboard/admin#usuarios", "//attacker.example", "//attacker.example/#x"]) {
    assert.equal(fallbackHref(href), undefined, href);
  }
});
