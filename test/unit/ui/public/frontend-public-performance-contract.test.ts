import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { listTrackedFiles, readSourceFile as read } from "../../../helpers/tracked-source-files.ts";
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
const INK_PATH = "frontend/src/components/public/SpecimenInkCanvas.tsx";
const TITLES_PATH = "frontend/src/lib/public-titles.ts";
const CONTINUITY_PATH = "frontend/src/lib/public-continuity.ts";
const SPECIMEN_REVEAL_PATH = "frontend/src/components/public/SpecimenReveal.tsx";

test("public pages do not download the dashboard stylesheet", () => {
  const importsDashboardCss = /import\s+["'][^"']*styles\/dashboard\//;
  const owners = listTrackedFiles()
    .filter((path) => /^frontend\/src\/.*\.(?:tsx?|css)$/.test(path))
    .filter((path) => importsDashboardCss.test(read(path)));

  assert.deepEqual(owners, ["frontend/src/app/dashboard/layout.tsx"]);
});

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

type RevealProps = { children: unknown; staggerChildren?: boolean };

function mountReveal(source: string, { top = 1200, reduced = false, staggerChildren = false } = {}) {
  const effects: Array<() => void | (() => void)> = [];
  const observers: Observer[] = [];
  const log: string[] = [];
  const element = (name: string) => ({
    animate: () => ({
      pause: () => log.push(`${name} waits`),
      play: () => log.push(`${name} rises`),
      cancel: () => log.push(`${name} is restored`),
    }),
  });
  const root = { ...element("block"), querySelectorAll: () => [element("card 1"), element("card 2")] };
  class Observer {
    active = false;
    enter: () => void;
    constructor(callback: (entries: object[]) => void) {
      this.enter = () => {
        if (this.active) callback([{ isIntersecting: true, boundingClientRect: { top } }]);
      };
      observers.push(this);
    }
    observe() { this.active = true; }
    disconnect() { this.active = false; }
  }
  const { PublicScrollReveal } = runModule(
    parseTsx(source, SCROLL_REVEAL_PATH),
    { react: { useEffect: (callback: () => void) => effects.push(callback), useRef: () => ({ current: root }) } },
    {
      React: { createElement: () => null },
      window: { innerHeight: 900, matchMedia: () => ({ matches: reduced }) },
      IntersectionObserver: Observer,
    },
  ) as { PublicScrollReveal: (props: RevealProps) => unknown };

  PublicScrollReveal({ children: null, staggerChildren });
  const cleanup = effects[0]();

  return {
    log,
    scrollBy: () => observers.forEach((observer) => observer.enter()),
    pending: () => observers.filter((observer) => observer.active).length,
    leave: () => cleanup?.(),
  };
}

test("a public block waits below the screen, rises once and leaves nothing behind", () => {
  const source = read(SCROLL_REVEAL_PATH);
  const block = mountReveal(source);

  assert.equal(block.pending(), 1);
  assert.deepEqual(block.log, [], "a distant block is left as it is");
  // The order in which the observers were created puts the entrance first.
  block.scrollBy();
  assert.deepEqual(block.log, ["block waits"]);
  block.scrollBy();
  assert.deepEqual(block.log, ["block waits", "block rises"]);
  assert.equal(block.pending(), 0);

  const cards = mountReveal(source, { staggerChildren: true });
  cards.scrollBy();
  cards.scrollBy();
  assert.deepEqual(cards.log, ["card 1 waits", "card 2 waits", "card 1 rises", "card 2 rises"]);
});

test("a block already on screen and reduced motion keep the content visible", () => {
  const source = read(SCROLL_REVEAL_PATH);
  const onScreen = mountReveal(source, { top: 300 });

  onScreen.scrollBy();
  assert.deepEqual(onScreen.log, []);
  assert.equal(onScreen.pending(), 0);
  assert.equal(mountReveal(source, { reduced: true }).pending(), 0);
});

test("TEST-GLOBAL-08 G06-P13 kills M-P02 when unmount cleanup leaves a block hidden", () => {
  const source = read(SCROLL_REVEAL_PATH);
  const leave = (candidate: string) => {
    const block = mountReveal(candidate);
    block.scrollBy();
    block.leave();
    return [block.log.at(-1), block.pending()];
  };

  assert.deepEqual(leave(source), ["block is restored", 0]);
  const mutant = source.replace("animation.cancel()", "animation");
  assert.notEqual(mutant, source, "M-P02 must be applicable");
  assert.deepEqual(leave(mutant), ["block waits", 0], "M-P02 leaves the block hidden after unmount");
});

test("nothing decorative listens to the scroll or measures the page while it moves", () => {
  // One scroll listener that reads the page forces a style pass on every frame.
  const listeners = (path: string) => read(path).match(/addEventListener\(\s*"scroll"/g)?.length ?? 0;

  for (const path of [SCROLL_REVEAL_PATH, SPECIMEN_REVEAL_PATH, INK_PATH, TITLES_PATH]) {
    assert.equal(listeners(path), 0, `${path} must use an IntersectionObserver`);
  }
  assert.equal(listeners(CONTINUITY_PATH), 2, "header and continuity are the only ones");
  assert.equal(read(SCROLL_REVEAL_PATH).includes("getBoundingClientRect"), false);
});

test("no public style makes the browser revisit the whole page when one element changes", () => {
  const directory = "frontend/src/styles/public";

  for (const file of readdirSync(resolve(process.cwd(), directory))) {
    const css = read(`${directory}/${file}`).replace(/\/\*[\s\S]*?\*\//g, "");

    for (const [, selector] of css.matchAll(/([^{};]+)\{/g)) {
      assert.equal(/^\s*(?:html|:root|body)\S*:has\(.*\)\s.*\*/m.test(selector), false, `${file}: ${selector.trim()}`);
    }
  }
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
