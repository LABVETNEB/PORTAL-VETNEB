import assert from "node:assert/strict";
import test from "node:test";
import { readSourceFile as read } from "../../../helpers/tracked-source-files.ts";
import { parseTsx } from "../dashboard/dashboard-source-oracle.ts";
import { runModule } from "../admin/source-function-runner.ts";

const SEQUENCE_PATH = "frontend/src/lib/public-page-sequence.ts";
const INK_PATH = "frontend/src/components/public/SpecimenInkCanvas.tsx";
const ENGINE_INK_PATH = "frontend/src/lib/specimen-ink.ts";
const FOLLOW_PATH = "frontend/src/components/public/PublicFollow.tsx";
const TITLES_PATH = "frontend/src/lib/public-titles.ts";
const ENGINE_PATH = "frontend/src/lib/public-continuity.ts";
const CONTINUITY_CSS_PATH = "frontend/src/styles/public/continuity.css";
const PAGES_CSS_PATH = "frontend/src/styles/public/pages.css";
const PUBLIC_LAYOUT_PATH = "frontend/src/components/layout/PublicLayout.tsx";
const NAVBAR_PATH = "frontend/src/components/layout/Navbar.tsx";
const FOOTER_PATH = "frontend/src/components/layout/Footer.tsx";
const PRECIOS_CONTENT_PATH = "frontend/src/components/public/PreciosContent.tsx";
const CONTACTO_CONTENT_PATH = "frontend/src/components/public/ContactoContent.tsx";

const PROHIBITED_PUBLIC_STRINGS = [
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

const { nextPublicPage, PUBLIC_PAGES, publicPagePath, pullAfterWheel } = runModule(
  parseTsx(read(SEQUENCE_PATH), SEQUENCE_PATH),
  {},
) as {
  nextPublicPage: (pathname: string) => string;
  PUBLIC_PAGES: Record<string, { next: string }>;
  publicPagePath: (href: string) => string | null;
  pullAfterWheel: (pull: number, delta: number, notched: boolean) => number;
};

type Effect = () => void | (() => void);

function runComponent(
  source: string,
  path: string,
  name: string,
  imports: Record<string, unknown>,
  globals: Record<string, unknown>,
  element: unknown,
) {
  let effect: Effect | undefined;
  const jsx = () => null;
  const component = runModule(
    parseTsx(source, path),
    {
      react: {
        useEffect: (callback: Effect) => { effect = callback; },
        useRef: () => ({ current: element }),
      },
      "react/jsx-runtime": { jsx, jsxs: jsx },
      ...imports,
    },
    { React: { createElement: jsx }, ...globals },
  )[name] as (props: object) => unknown;

  component({ palette: {} });
  assert.ok(effect, `${name} must register its effect`);
  const cleanup = effect();
  if (typeof cleanup === "function") cleanup();
}

// ─── Reduced motion ──────────────────────────────────────────────────────────

test("TEST-GLOBAL-08 G06-P14 kills M-P03 when reduced motion registers stain listeners", () => {
  const source = read(INK_PATH);
  const registrations = (candidate: string, { accelerated = true, reduced = true } = {}) => {
    const listeners: string[] = [];
    class Observer {
      observe() {}
      disconnect() {}
    }

    runComponent(
      candidate,
      INK_PATH,
      "SpecimenInkCanvas",
      {
        "@/lib/specimen-ink": {
          canAnimateInk: () => accelerated,
          createInkPainter: () => () => undefined,
          INK_DROP_COUNT: 8,
          releaseInk: () => undefined,
        },
        "@/lib/utils": { cn: () => "" },
      },
      {
        ResizeObserver: Observer,
        IntersectionObserver: Observer,
        performance: { now: () => 0 },
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => undefined,
        window: {
          matchMedia: () => ({ matches: reduced }),
          addEventListener: (name: string) => listeners.push(name),
          removeEventListener: () => undefined,
        },
      },
      { clientWidth: 1280, clientHeight: 600 },
    );
    return listeners;
  };

  assert.deepEqual(registrations(source), []);
  assert.deepEqual(registrations(source, { reduced: false }), ["pointermove"]);
  assert.deepEqual(
    registrations(source, { accelerated: false, reduced: false }),
    [],
    "without a graphics card the stain stays still",
  );
  const mutant = source.replace(
    'if (!animated || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {',
    'if (!animated || (false && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) {',
  );
  assert.notEqual(mutant, source, "M-P03 must be applicable");
  assert.deepEqual(registrations(mutant), ["pointermove"], "M-P03 registers motion listeners");
});

test("the stain draws fewer pixels on a slow graphics card and all of them on a normal one", () => {
  const widthsAfter = (frameMs: number) => {
    const widths: number[] = [];
    let frame = (_now: number) => undefined as void;
    class Observer {
      observe() {}
      disconnect() {}
    }

    runComponent(
      read(INK_PATH),
      INK_PATH,
      "SpecimenInkCanvas",
      {
        "@/lib/specimen-ink": {
          canAnimateInk: () => true,
          createInkPainter: () => (width: number) => widths.push(Math.round(width)),
          INK_DROP_COUNT: 8,
          releaseInk: () => undefined,
        },
        "@/lib/utils": { cn: () => "" },
      },
      {
        IntersectionObserver: Observer,
        performance: { now: () => 0 },
        requestAnimationFrame: (callback: typeof frame) => { frame = callback; return 1; },
        cancelAnimationFrame: () => undefined,
        window: { matchMedia: () => ({ matches: false }), addEventListener: () => undefined, removeEventListener: () => undefined },
      },
      { clientWidth: 1000, clientHeight: 600 },
    );
    for (let count = 1; count <= 90; count += 1) frame(count * frameMs);
    return [...new Set(widths)];
  };

  assert.deepEqual(widthsAfter(100), [1000, 600, 360, 350]);
  assert.deepEqual(widthsAfter(16.7), [1000]);
  assert.deepEqual(widthsAfter(33.4), [1000], "a screen in low power mode is not a slow card");
});

test("the stain frees its graphics memory when its page is left", () => {
  const { releaseInk } = runModule(parseTsx(read(ENGINE_INK_PATH), ENGINE_INK_PATH), {}) as {
    releaseInk: (canvas: unknown) => void;
  };
  let lost = 0;

  releaseInk({ getContext: () => ({ getExtension: () => ({ loseContext: () => (lost += 1) }) }) });
  releaseInk({ getContext: () => null });
  assert.equal(lost, 1);

  // Both ways out of the effect, still and moving, go through the same check.
  const source = read(INK_PATH);
  assert.ok(source.includes("if (!canvas.isConnected) releaseInk(canvas);"));
  assert.match(source, /resize\.disconnect\(\);\s+release\(\);[\s\S]*removeEventListener\([^)]*\);\s+release\(\);/);
});

test("the stain moves only when a graphics card draws it", () => {
  const { canAnimateInk } = runModule(parseTsx(read(ENGINE_INK_PATH), ENGINE_INK_PATH), {}) as {
    canAnimateInk: (canvas: unknown) => boolean;
  };
  const canvas = (masked: string, engine = masked) => ({
    getContext: () => ({
      RENDERER: 1,
      getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 2 }),
      getParameter: (name: number) => (name === 1 ? masked : engine),
    }),
  });

  assert.equal(canAnimateInk(canvas("Apple GPU")), true);
  assert.equal(canAnimateInk(canvas("WebKit WebGL", "ANGLE (Intel, Intel(R) UHD Graphics)")), true);
  assert.equal(canAnimateInk(canvas("WebKit WebGL", "ANGLE (Google, Vulkan (SwiftShader Device))")), false);
  assert.equal(canAnimateInk(canvas("llvmpipe, or similar")), false);
  assert.equal(canAnimateInk({ getContext: () => null }), false);
});

test("reduced motion keeps the closing band but leaves scrolling to the browser", () => {
  const started = (reduced: boolean) => {
    const calls: string[] = [];
    const canvas = {};
    const band = { querySelector: () => canvas };

    runComponent(
      read(FOLLOW_PATH),
      FOLLOW_PATH,
      "PublicFollow",
      {
        "next/navigation": { usePathname: () => "/servicios", useRouter: () => ({}) },
        "@/components/public/PublicPill": { PublicPillArrow: null },
        "@/components/public/PublicRouteControl": { PublicRouteControl: null },
        "@/lib/public-page-sequence": { nextPublicPage, PUBLIC_PAGES },
        "@/lib/public-continuity": {
          liftCover: () => calls.push("lift"),
          paintBand: () => undefined,
          prefersReducedMotion: () => reduced,
          startPublicContinuity: () => {
            calls.push("start");
            return () => calls.push("stop");
          },
          watchPublicHeader: () => {
            calls.push("header");
            return () => calls.push("header off");
          },
        },
        "@/lib/public-titles": {
          startPublicTitles: () => {
            calls.push("titles");
            return () => calls.push("titles off");
          },
        },
      },
      { IntersectionObserver: class { observe() {} disconnect() {} } },
      { querySelector: () => band },
    );
    return calls;
  };

  assert.deepEqual(started(true), ["lift", "header", "header off"]);
  assert.deepEqual(started(false), ["lift", "header", "titles", "start", "stop", "titles off", "header off"]);
});

test("titles rise word by word and give their plain text back, on finish and on leaving", () => {
  class FakeNode {
    className = "";
    kids: Array<FakeNode | string> = [];
    parentNode: FakeNode | null = null;
    animation = { play: () => undefined, pause: () => undefined, cancel: () => undefined, onfinish: () => undefined };
    top: number;
    constructor(text = "", top = 0) { this.kids = text ? [text] : []; this.top = top; }
    get textContent(): string { return this.kids.map((kid) => (typeof kid === "string" ? kid : kid.textContent)).join(""); }
    set textContent(text: string) { this.replaceChildren(text); }
    get childElementCount() { return this.kids.filter((kid) => typeof kid !== "string").length; }
    get firstElementChild() { return this.kids.find((kid) => typeof kid !== "string"); }
    replaceChildren(...kids: Array<FakeNode | string>) {
      for (const kid of this.kids) if (typeof kid !== "string") kid.parentNode = null;
      this.kids = [];
      this.append(...kids);
    }
    append(...kids: Array<FakeNode | string>) {
      for (const kid of kids) if (typeof kid !== "string") kid.parentNode = this;
      this.kids.push(...kids);
    }
    getBoundingClientRect() { return { top: this.top }; }
    animate() { return this.animation; }
  }

  const run = (arriving: boolean) => {
    const hero = new FakeNode("Portal para clínicas", 100);
    const below = new FakeNode("Cómo opera tu clínica", 2000);
    let show = (_entries: object[]) => undefined as void;
    const { startPublicTitles } = runModule(parseTsx(read(TITLES_PATH), TITLES_PATH), {}, {
      window: { innerHeight: 900 },
      document: { querySelectorAll: () => [hero, below], createElement: () => new FakeNode() },
      IntersectionObserver: class {
        constructor(callback: typeof show) { show = callback; }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    }) as { startPublicTitles: (arriving: boolean) => () => void };

    return { hero, below, enter: (target: FakeNode) => show([{ isIntersecting: true, target }]), stop: startPublicTitles(arriving) };
  };

  const first = run(false);
  assert.equal(first.hero.childElementCount, 0, "a title already on screen stays still");
  assert.equal(first.below.childElementCount, 4);
  assert.equal(first.below.textContent, "Cómo opera tu clínica");
  first.enter(first.below);
  ((first.below.kids.at(-1) as FakeNode).firstElementChild as FakeNode).animation.onfinish();
  assert.deepEqual(first.below.kids, ["Cómo opera tu clínica"]);

  const second = run(true);
  assert.equal(second.hero.childElementCount, 3, "the page that arrives under a cover presents its title");
  second.below.textContent = "Título nuevo";
  second.stop();
  assert.deepEqual(second.hero.kids, ["Portal para clínicas"]);
  assert.deepEqual(second.below.kids, ["Título nuevo"], "a title rewritten meanwhile is kept");
});

// ─── Continuity ──────────────────────────────────────────────────────────────

test("every public page leads to another one and the main tour closes on the home page", () => {
  const visited = new Set<string>();
  let page = nextPublicPage("/");

  while (!visited.has(page)) {
    visited.add(page);
    page = nextPublicPage(page);
  }

  assert.equal(visited.has("/"), true);
  assert.deepEqual([...visited].sort(), [
    "/", "/clinicas", "/contacto", "/particulares", "/precios", "/profesionales", "/servicios",
  ]);
  for (const [path, { next }] of Object.entries(PUBLIC_PAGES)) {
    assert.ok(publicPagePath(next), `${path} leads to an unknown page`);
    assert.notEqual(next, path);
  }
});

test("only public pages take part in the tour", () => {
  assert.equal(publicPagePath("/profesionales/12"), "/profesionales");
  assert.equal(publicPagePath("/contacto?motivo=envio#contact-form"), "/contacto");
  assert.equal(nextPublicPage("/ruta-inexistente"), "/");
  for (const href of ["/login", "/dashboard", "/dashboard/admin", "//ejemplo.test", "toString"]) {
    assert.equal(publicPagePath(href), null, `${href} must stay out of the tour`);
  }
});

test("one wheel notch is not enough to change the page and three are", () => {
  const once = pullAfterWheel(0, 120, true);
  const twice = pullAfterWheel(once, 120, true);

  assert.ok(once > 0 && twice < 1);
  assert.equal(pullAfterWheel(twice, 120, true), 1);
  assert.equal(pullAfterWheel(0, 350, false), 0.5);
});

test("continuity releases every listener and yields to zoom, inner scrollers and the open menu", () => {
  const source = read(ENGINE_PATH);

  const added = source.match(/\.addEventListener\(/g) ?? [];
  const released = source.match(/addEventListener\([^;]*?(?:passive|signal: listening\.signal \})\);/g) ?? [];
  assert.equal(released.length, added.length);
  assert.ok(source.includes("listening.abort();"));
  assert.ok(source.includes("if (paused() || event.defaultPrevented) return halt();"));
  assert.ok(source.includes("event.ctrlKey || event.shiftKey || menuOpen()"));
  assert.ok(source.includes("scrollsOnItsOwn(event.target)"));
  assert.ok(source.includes("window.setTimeout(liftCover, ARRIVAL_LIMIT_MS)"));
  for (const event of ["visibilitychange", "beforeunload", "unload"]) {
    assert.equal(source.includes(`"${event}"`), false, `${event} must not be observed`);
  }
});

// ─── Styles and layout ───────────────────────────────────────────────────────

test("scroll effects are optional: only with support for them and without reduced motion", () => {
  for (const path of [PAGES_CSS_PATH, CONTINUITY_CSS_PATH]) {
    const css = read(path);
    const first = css.indexOf("animation-timeline:");
    const guard = css.lastIndexOf("@media (prefers-reduced-motion: no-preference)", first);

    assert.ok(guard !== -1 && guard < first, `${path} must guard its scroll timelines`);
    assert.ok(css.indexOf("@supports (animation-timeline: view())", guard) > guard, path);
    assert.ok(css.includes("@media (prefers-reduced-motion: reduce)"), path);
  }
});

test("public page styles stay scoped and leave the signed-in particular view alone", () => {
  for (const path of [PAGES_CSS_PATH, CONTINUITY_CSS_PATH]) {
    const css = read(path).replace(/\/\*[\s\S]*?\*\//g, "");

    for (const [, rule] of css.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
      const selector = rule.split(";").at(-1)!.trim();
      const isKeyframe = /^(from|to|\d+%)$/.test(selector);
      assert.ok(isKeyframe || selector.includes(".public-"), `${path}: ${selector} is not scoped`);
    }
  }
  assert.ok(
    read(CONTINUITY_CSS_PATH).includes(
      "html[data-particular-operational-viewport] .public-follow { display: none; }",
    ),
  );
});

test("the closing band comes after the footer, outside main, header and footer", () => {
  const source = read(PUBLIC_LAYOUT_PATH);

  assert.ok(source.indexOf("<Navbar") < source.indexOf("<main"));
  assert.ok(source.indexOf("</main>") < source.indexOf("<Footer />"));
  assert.ok(source.indexOf("<Footer />") < source.indexOf("<PublicFollow />"));
  for (const path of [NAVBAR_PATH, FOOTER_PATH]) {
    assert.equal(read(path).includes("PublicFollow"), false);
  }
});

test("contacto form and price rows carry no sample or motion of their own", () => {
  const contacto = read(CONTACTO_CONTENT_PATH);
  const precios = read(PRECIOS_CONTENT_PATH);
  const form = contacto.slice(contacto.indexOf("<form"), contacto.indexOf("</form>"));
  const rows = precios.slice(
    precios.indexOf("{category.items.map((item) => ("),
    precios.indexOf("Consultar este estudio"),
  );

  assert.ok(form.includes("Formulario de contacto"));
  assert.ok(rows.includes('className="public-price"'));
  for (const block of [form, rows]) {
    assert.equal(/Specimen|Reveal|animat/i.test(block), false);
  }
});

test("continuity introduces no prohibited public demo copy", () => {
  for (const path of [ENGINE_PATH, FOLLOW_PATH, INK_PATH, PAGES_CSS_PATH, CONTINUITY_CSS_PATH]) {
    const source = read(path);

    for (const prohibited of PROHIBITED_PUBLIC_STRINGS) {
      assert.equal(source.includes(prohibited), false, `${path} must not contain "${prohibited}"`);
    }
  }
});

test("precios pricing logic and contacto submit handler remain untouched", () => {
  const preciosSource = read(PRECIOS_CONTENT_PATH);
  const contactoSource = read(CONTACTO_CONTENT_PATH);

  assert.ok(preciosSource.includes("getPublicPricing("));
  assert.ok(preciosSource.includes("sortPricingCategories(pricingSnapshot.categories)"));
  assert.ok(preciosSource.includes('normalizePriceLabel(item.priceLabel)'));
  assert.ok(contactoSource.includes("submitContactMessage({"));
  assert.ok(contactoSource.includes("event.preventDefault();"));
  assert.ok(contactoSource.includes('aria-busy={isSubmitting}'));
});
