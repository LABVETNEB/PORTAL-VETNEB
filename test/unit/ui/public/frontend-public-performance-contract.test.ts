import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { readSourceFile as read } from "../../../helpers/tracked-source-files.ts";
import { parseTsx } from "../dashboard/dashboard-source-oracle.ts";
import { runModule } from "../admin/source-function-runner.ts";

const HOME_PAGE_PATH = "frontend/src/app/page.tsx";
const SCROLL_REVEAL_PATH =
  "frontend/src/components/public/PublicScrollReveal.tsx";
const HERO_IMAGE_PATH =
  "frontend/public/images/hero-microscope-vetneb.webp";
const SPECIMEN_IMAGES_DIR = "frontend/public/images/muestras";
const SPECIMEN_LENSES_DIR = "frontend/public/images/muestras-lente";
const SPECIMEN_IMAGES_PATH = "frontend/src/lib/public-specimen-images.ts";
const SPECIMEN_STYLES_PATH = "frontend/src/styles/public/specimen.css";
const SPECIMEN_REVEAL_PATH = "frontend/src/components/public/SpecimenReveal.tsx";

test("home hero uses optimized Next image as LCP candidate", () => {
  const source = read(HOME_PAGE_PATH);

  assert.ok(source.includes('import Image from "next/image";'));
  // The hero is a static import: the build publishes it under a URL that
  // carries a hash of its bytes, so the optimized image can be cached
  // long-term. A string path would be a stable URL whose optimized variants
  // stay fresh for days after the file changes.
  assert.ok(
    source.includes(
      'import heroImage from "../../public/images/hero-microscope-vetneb.webp";',
    ),
  );
  assert.ok(source.includes("src={heroImage}"));
  assert.equal(
    /src="\/(?:images|icons)\//.test(source),
    false,
    "the home page must not load a public image through a stable string path",
  );
  assert.ok(
    source.includes('alt="Microscopio en laboratorio patológico veterinario"'),
  );
  assert.ok(source.includes("fill"));
  assert.ok(source.includes("priority"));
  assert.ok(source.includes('sizes="100vw"'));
  assert.equal(source.includes("unoptimized"), false);
});

test("home hero keeps LCP image outside scroll reveal wrappers", () => {
  const source = read(HOME_PAGE_PATH);
  const heroMatch = source.match(
    /<section\s+className="public-ink-hero public-home-hero"[\s\S]*?<\/section>/,
  );

  assert.ok(heroMatch);
  assert.equal(heroMatch[0].includes("<PublicScrollReveal"), false);
  assert.equal(
    /<PublicScrollReveal[\s\S]*?src=\{heroImage\}/.test(
      source,
    ),
    false,
  );
});

test("public hero image stays within conservative LCP asset budget", () => {
  const heroImage = statSync(resolve(process.cwd(), HERO_IMAGE_PATH));

  assert.ok(
    heroImage.size <= 100_000,
    `hero image should stay <= 100 KB, received ${heroImage.size} bytes`,
  );
});

test("public scroll reveal defers animation work away from initial render", () => {
  const source = read(SCROLL_REVEAL_PATH);

  assert.ok(source.includes("IntersectionObserver"));
  assert.ok(source.includes('rootMargin: "900px 0px"'));
  assert.ok(source.includes("threshold: 0.01"));
  assert.ok(source.includes("requestIdleCallback"));
  assert.ok(source.includes("cancelIdleCallback"));
  assert.ok(source.includes("setTimeout"));
  assert.ok(source.includes("clearTimeout"));
  assert.ok(source.includes('import("gsap")'));
  assert.ok(source.includes('import("gsap/ScrollTrigger")'));
});

test("public scroll reveal keeps reduced motion and cleanup guarantees", () => {
  const source = read(SCROLL_REVEAL_PATH);

  assert.ok(source.includes("prefers-reduced-motion"));
  assert.ok(source.includes("matchMedia"));
  assert.ok(source.includes("observer?.disconnect()"));
  assert.ok(source.includes("cancelIdleInitialization?.()"));
  assert.ok(source.includes("ctx?.revert()"));
});

test("TEST-GLOBAL-08 G06-P13 kills M-P02 when unmount cleanup skips GSAP context reversion", async () => {
  const source = read(SCROLL_REVEAL_PATH);
  const run = async (candidate: string) => {
    let effect: (() => void | (() => void)) | undefined;
    let observe: ((entries: Array<{ isIntersecting: boolean }>) => void) | undefined;
    let idleCallback: (() => void) | undefined;
    let reverts = 0;
    const root = { getBoundingClientRect: () => ({ top: 1200 }) };
    class Observer {
      constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
        observe = callback;
      }
      observe() {}
      disconnect() {}
    }
    const PublicScrollReveal = runModule(
      parseTsx(candidate, SCROLL_REVEAL_PATH),
      {
        react: {
          useEffect: (callback: () => void | (() => void)) => { effect = callback; },
          useRef: () => ({ current: root }),
        },
        "@/lib/utils": { cn: (...classes: unknown[]) => classes.filter(Boolean).join(" ") },
        gsap: {
          gsap: {
            registerPlugin: () => undefined,
            context: (callback: () => void) => {
              callback();
              return { revert: () => { reverts += 1; } };
            },
            fromTo: () => undefined,
          },
        },
        "gsap/ScrollTrigger": { ScrollTrigger: {} },
      },
      {
        React: { createElement: () => null },
        window: {
          innerHeight: 900,
          matchMedia: () => ({ matches: false }),
          requestIdleCallback: (callback: () => void) => { idleCallback = callback; return 1; },
          cancelIdleCallback: () => undefined,
          setTimeout: () => 1,
          clearTimeout: () => undefined,
          IntersectionObserver: Observer,
        },
        IntersectionObserver: Observer,
      },
    ).PublicScrollReveal as (props: { children: unknown }) => unknown;

    PublicScrollReveal({ children: null });
    assert.ok(effect, "component must register its effect");
    const cleanup = effect();
    assert.ok(observe, "effect must observe the reveal root");
    observe([{ isIntersecting: true }]);
    assert.ok(idleCallback, "intersection must schedule initialization");
    idleCallback();
    await new Promise((resolve) => setImmediate(resolve));
    if (typeof cleanup !== "function") {
      throw new Error("effect must provide cleanup");
    }
    cleanup();
    return reverts;
  };

  assert.equal(await run(source), 1);
  const mutant = source.replace("ctx?.revert();", "if (false) ctx?.revert();");
  assert.notEqual(mutant, source, "M-P02 must be applicable");
  assert.equal(await run(mutant), 0, "M-P02 leaves GSAP context active after unmount");
});

test("every specimen file has one entry, a small copy of the same photo and a bounded weight", async () => {
  const source = read(SPECIMEN_IMAGES_PATH);
  const files = readdirSync(resolve(process.cwd(), SPECIMEN_IMAGES_DIR));
  const names = [...source.matchAll(/^ {2}"([a-z0-9-]+)": \{ image/gm)].map((match) => `${match[1]}.webp`);

  const { lensDifference } = await import("../../../../frontend/scripts/build-specimen-lenses.mjs");

  assert.deepEqual([...files].sort(), [...names].sort());
  assert.deepEqual(readdirSync(resolve(process.cwd(), SPECIMEN_LENSES_DIR)).sort(), [...files].sort());

  for (const file of files) {
    assert.ok(source.includes(`from "../../public/images/muestras/${file}"`), `${file} must be imported`);
    assert.ok(statSync(resolve(process.cwd(), SPECIMEN_IMAGES_DIR, file)).size <= 250_000, `${file} is too heavy`);
    assert.ok(source.includes(`from "../../public/images/muestras-lente/${file}"`), `${file} must import its small copy`);
    assert.ok(statSync(resolve(process.cwd(), SPECIMEN_LENSES_DIR, file)).size <= 80_000, `the small ${file} is too heavy`);
    assert.ok((await lensDifference(file)) < 4, `${file} changed: run frontend/scripts/build-specimen-lenses.mjs`);
  }
});

test("the veil keeps white text at 4.5:1 over a plain white photo for every tone", () => {
  const css = read(SPECIMEN_STYLES_PATH);
  const veil = Number(/rgb\(var\(--specimen-deep\) \/ ([\d.]+)\)/.exec(css)?.[1]);
  const tones = [...css.matchAll(/="(\w+)"\] \{ --specimen-mid: [\d ]+; --specimen-deep: (\d+) (\d+) (\d+);/g)];
  const channel = (value: number) => {
    const unit = value / 255;
    return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  };

  assert.deepEqual(tones.map((tone) => tone[1]), ["blue", "teal", "amber", "slate", "cyan"]);

  for (const tone of tones) {
    const [r, g, b] = tone.slice(2).map((value) => channel(Number(value) * veil + 255 * (1 - veil)));
    const contrast = 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
    assert.ok(contrast >= 4.5, `${tone[1]} gives ${contrast.toFixed(2)}:1`);
  }
});

test("the reveal asks for the large photo only with hover and full motion", () => {
  const source = read(SPECIMEN_REVEAL_PATH);

  assert.ok(source.includes('"(hover: hover) and (prefers-reduced-motion: no-preference)"'));
  assert.ok(source.includes("window.matchMedia(REVEAL_MEDIA).matches"));
  assert.ok(source.includes("resize.unobserve(card)"), "a card far from the screen must drop its large photo");
  assert.ok(source.includes("near.disconnect()"));
  assert.ok(source.includes("resize.disconnect()"));
});
