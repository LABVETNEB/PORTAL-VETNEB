import { HERO_INK } from "@/lib/public-ink-palettes";
import { PUBLIC_PAGES, publicPagePath, pullAfterWheel, type PublicPagePath } from "@/lib/public-page-sequence";
import { drawInkStill } from "@/lib/specimen-ink";

const END_PAUSE_MS = 280;
const PULL_IDLE_MS = 900;
const TOUCH_PULL_PX = 150;
const COVER_MS = 720;
const CURTAIN_MS = 480;
const FLIGHT_MS = 860;
/** A navigation that never lands must not leave the page covered. */
const ARRIVAL_LIMIT_MS = 6000;
const SELF_SCROLLING = /auto|scroll/;
const CURTAIN_EASING = "cubic-bezier(0.65, 0, 0.2, 1)";

type Cover = { node: HTMLElement; faded: Animation[]; limit: number };
type ContinuityOptions = { band: HTMLElement; navigate: (href: string) => void; prefetch: (href: string) => void };

// Outlives the page that raised it: the next page mounts and lifts it.
let cover: Cover | null = null;

const root = () => document.documentElement;
const scrollEnd = () => root().scrollHeight - window.innerHeight;
const atEnd = () => window.scrollY >= scrollEnd() - 4;
const menuOpen = () => document.querySelector("[data-public-menu][open]") !== null;
/** The signed-in particular view is a fixed work surface; it keeps native scrolling. */
const paused = () => root().hasAttribute("data-particular-operational-viewport");

export function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Paints the band with the stain of the page it announces. */
export function paintBand(canvas: HTMLCanvasElement, page: PublicPagePath) {
  drawInkStill(canvas, HERO_INK[PUBLIC_PAGES[page].ink], 960, 400);
}

/** Uncovers the page that arrived. Tells whether there was a cover to lift. */
export function liftCover() {
  if (!cover) return false;

  const { node, faded, limit } = cover;
  cover = null;
  window.clearTimeout(limit);
  faded.forEach((animation) => animation.cancel());
  const isCurtain = node.matches(".public-cover-curtain");
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      node
        .animate(
          isCurtain
            ? [{ transform: "none" }, { transform: "translateY(-101%)" }]
            : [{ opacity: 1 }, { opacity: 0 }],
          isCurtain
            ? { duration: 620, delay: 120, easing: CURTAIN_EASING, fill: "both" }
            : { duration: 560, easing: "ease-in-out", fill: "forwards" },
        )
        .finished.finally(() => node.remove());
    }),
  );
  return true;
}

function raiseCover(node: HTMLElement, faded: Animation[] = []) {
  node.setAttribute("aria-hidden", "true");
  node.inert = true;
  document.body.append(node);
  cover = { node, faded, limit: window.setTimeout(liftCover, ARRIVAL_LIMIT_MS) };
}

function isNotch(event: WheelEvent) {
  const { wheelDeltaY } = event as WheelEvent & { wheelDeltaY?: number };

  return event.deltaMode === 1 || (!!wheelDeltaY && wheelDeltaY % 120 === 0);
}

function scrollsOnItsOwn(target: EventTarget | null) {
  for (let node = target instanceof Element ? target : null; node && node !== document.body; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight + 1 && SELF_SCROLLING.test(getComputedStyle(node).overflowY)) return true;
  }

  return false;
}

/** The sample grows from its circle, or from its open card, into the next hero. */
function flyFrom(control: HTMLElement, href: string, page: PublicPagePath, land: () => void) {
  const card = control.closest<HTMLElement>(".public-specimen-card");
  const lens = card?.querySelector<HTMLElement>("[data-specimen-lens]");
  const flood = card?.querySelector<HTMLElement>(".public-specimen-flood");
  const isOpen = !!flood && !!card && card.matches('[data-specimen-ready="true"]:is(:hover, :has(:focus-visible))');
  const source = isOpen ? flood : lens;
  const photo = source?.querySelector("img");

  if (!card || !source || !photo?.complete || !photo.naturalWidth) return false;

  const from = source.getBoundingClientRect();
  const { innerWidth: width, innerHeight: height } = window;
  const node = document.createElement("div");
  const stain = document.createElement("canvas");
  const picture = photo.cloneNode() as HTMLImageElement;
  const reach = Math.max(width / photo.offsetWidth, height / photo.offsetHeight);
  const wide = photo.offsetWidth * reach;
  const tall = photo.offsetHeight * reach;
  const timing = { duration: FLIGHT_MS, easing: "cubic-bezier(0.6, 0, 0.12, 1)", fill: "forwards" } as const;

  node.className = "public-cover public-cover-flight";
  node.dataset.specimenTone = source.dataset.specimenTone;
  if (isOpen) node.dataset.open = "true";
  drawInkStill(stain, HERO_INK[PUBLIC_PAGES[page].ink], Math.min(width, 1100), Math.min(width, 1100) * (height / width));
  node.append(stain, picture);

  const faded = [...document.querySelectorAll(".public-shell > :is(main, footer, nav)")].map((part) =>
    part.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 480, easing: "ease-out", fill: "forwards" }),
  );
  raiseCover(node, faded);
  picture.animate(
    [
      {
        left: `${photo.offsetLeft}px`,
        top: `${photo.offsetTop}px`,
        width: `${photo.offsetWidth}px`,
        height: `${photo.offsetHeight}px`,
        transform: getComputedStyle(photo).transform,
      },
      { left: `${(width - wide) / 2}px`, top: `${(height - tall) / 2}px`, width: `${wide}px`, height: `${tall}px`, transform: "none" },
    ],
    timing,
  );
  picture.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FLIGHT_MS * 0.7, easing: "ease-in-out", fill: "forwards" });
  node.animate(
    [
      {
        left: `${from.left}px`,
        top: `${from.top}px`,
        width: `${from.width}px`,
        height: `${from.height}px`,
        borderRadius: isOpen ? getComputedStyle(source).borderTopLeftRadius : `${from.width / 2}px`,
      },
      { left: "0px", top: "0px", width: `${width}px`, height: `${height}px`, borderRadius: "0px" },
    ],
    timing,
  ).onfinish = land;

  return true;
}

/** Closes over the page with the name of the next one. */
function dropCurtain(page: PublicPagePath, land: () => void) {
  const node = document.createElement("div");

  node.className = "public-shell public-cover public-cover-curtain";
  node.textContent = PUBLIC_PAGES[page].label;
  raiseCover(node);
  node.animate([{ transform: "translateY(101%)" }, { transform: "none" }], {
    duration: CURTAIN_MS,
    easing: CURTAIN_EASING,
    fill: "forwards",
  }).onfinish = land;
}

let isFading = false;

/** Light and dark dissolve into each other; without support the change is plain. */
function fadeTheme(toggle: HTMLElement) {
  if (isFading || !document.startViewTransition) return false;
  root().toggleAttribute("data-theme-fade", true);
  const done = () => root().removeAttribute("data-theme-fade");

  document
    .startViewTransition(() => {
      isFading = true;
      toggle.click();
      isFading = false;
    })
    .finished.then(done, done);

  return true;
}

/** Tells the header where the page is: at rest, over the hero or past it. */
export function watchPublicHeader() {
  const header = document.querySelector<HTMLElement>(".public-header");
  const hero = document.querySelector<HTMLElement>(".public-shell > main :is(.public-ink-hero, .public-gate)");
  const listening = new AbortController();
  const update = () => {
    header?.toggleAttribute("data-moved", window.scrollY > 24);
    header?.toggleAttribute("data-past", !hero || window.scrollY >= hero.offsetHeight - 80);
  };

  window.addEventListener("scroll", update, { passive: true, signal: listening.signal });
  window.addEventListener("resize", update, { passive: true, signal: listening.signal });
  update();

  return () => listening.abort();
}

/** Header, soft wheel and page-to-page continuity. Returns its full cleanup. */
export function startPublicContinuity({ band, navigate, prefetch }: ContinuityOptions) {
  const header = document.querySelector<HTMLElement>(".public-header");
  const canHover = window.matchMedia("(hover: hover)").matches;
  const listening = new AbortController();
  const passive = { passive: true, signal: listening.signal };
  const href = band.dataset.publicFollow as PublicPagePath;

  let goal: number | null = null;
  let position = 0;
  let lastFrame = 0;
  let seen = window.scrollY;
  let endedAt = 0;
  let pull = 0;
  let shown = 0;
  let stretching = 0;
  let queued = 0;
  let idle = 0;
  let touchStart: number | null = null;

  const halt = () => {
    goal = null;
  };

  const release = () => {
    if (!pull) return;
    pull = 0;
    stretch();
  };

  function continueToNext() {
    if (cover) return;
    halt();
    window.clearTimeout(idle);

    const box = band.getBoundingClientRect();
    const node = document.createElement("div");
    const copy = band.cloneNode(true) as HTMLElement;
    const painted = band.querySelector("canvas");
    const canvas = copy.querySelector("canvas");

    if (painted && canvas && painted.width) canvas.getContext("2d")?.drawImage(painted, 0, 0);
    copy.style.setProperty("--k", "1");
    node.className = "public-shell public-cover";
    node.append(copy);
    raiseCover(node);
    node.animate(
      [
        { top: `${box.top}px`, height: `${box.height}px` },
        { top: "0px", height: `${window.innerHeight}px` },
      ],
      { duration: COVER_MS, easing: "cubic-bezier(0.5, 0, 0.15, 1)", fill: "forwards" },
    ).onfinish = () => navigate(href);
  }

  function stretch() {
    if (stretching) return;
    let last = performance.now();
    const step = (now: number) => {
      stretching = 0;
      if (cover) return;
      shown += (pull - shown) * (1 - Math.exp(-Math.min(50, Math.max(0, now - last)) / 95));
      last = now;
      if (Math.abs(pull - shown) < 0.004) shown = pull;
      band.style.setProperty("--q", shown.toFixed(4));
      if (pull >= 1 && shown > 0.96) return continueToNext();
      if (shown !== pull) stretching = requestAnimationFrame(step);
    };
    stretching = requestAnimationFrame(step);
  }

  /** At the very end, scrolling on feeds the band instead of the page. */
  const pushBand = (event: WheelEvent) => {
    if (event.ctrlKey || event.shiftKey || menuOpen()) return false;
    if (event.deltaY < 0) {
      if (!pull) return false;
      release();
      return true;
    }
    // Momentum that merely reaches the end must not change the page.
    if (!event.deltaY || !atEnd() || !endedAt || performance.now() - endedAt < END_PAUSE_MS) return false;

    pull = pullAfterWheel(pull, event.deltaY, isNotch(event));
    stretch();
    window.clearTimeout(idle);
    if (pull < 1) idle = window.setTimeout(release, PULL_IDLE_MS);
    return true;
  };

  const glide = (now: number) => {
    if (goal === null) return;
    if (Math.abs(window.scrollY - position) > 3) return halt();
    position += (goal - position) * (1 - Math.exp(-Math.min(50, Math.max(0, now - lastFrame)) / 125));
    lastFrame = now;
    if (Math.abs(goal - position) < 0.4) {
      position = goal;
      goal = null;
    }
    window.scrollTo({ top: position, behavior: "instant" });
    if (goal !== null) requestAnimationFrame(glide);
  };

  const onWheel = (event: WheelEvent) => {
    if (paused() || event.defaultPrevented) return halt();
    if (cover || pushBand(event)) return event.preventDefault();
    // Only a notched wheel is softened; touchpads already scroll smoothly.
    if (!isNotch(event) || event.ctrlKey || event.shiftKey || !event.deltaY || menuOpen() || scrollsOnItsOwn(event.target)) {
      return halt();
    }

    event.preventDefault();
    const idleGlide = goal === null;
    if (goal === null) {
      position = window.scrollY;
      lastFrame = performance.now();
    }
    goal = Math.min(scrollEnd(), Math.max(0, (goal ?? position) + event.deltaY * (event.deltaMode === 1 ? 34 : 1)));
    if (idleGlide) requestAnimationFrame(glide);
  };

  const updateHeader = () => {
    if (!header) return;
    const y = Math.min(scrollEnd(), Math.max(0, window.scrollY));
    const moved = y - seen;
    const stays = y < 120 || menuOpen() || (canHover && header.matches(":hover")) || header.querySelector(":focus-visible");

    if (stays) {
      seen = y;
      header.removeAttribute("data-away");
    } else if (Math.abs(moved) >= 8) {
      seen = y;
      header.toggleAttribute("data-away", moved > 0);
    }
  };

  const update = () => {
    queued = 0;
    if (paused()) return header?.removeAttribute("data-away");
    updateHeader();
    if (!atEnd()) endedAt = 0;
    else endedAt ||= performance.now();

    const top = band.getBoundingClientRect().top;
    if (top < window.innerHeight * 1.1) {
      const reach = Math.min(window.innerHeight * 0.62, band.offsetHeight);
      band.style.setProperty("--k", Math.min(1, Math.max(0, (window.innerHeight - top) / reach)).toFixed(4));
    }
  };
  const queue = () => {
    queued ||= requestAnimationFrame(update);
  };

  const onClick = (event: MouseEvent) => {
    const toggle = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-theme-toggle]") : null;
    if (toggle && !paused() && fadeTheme(toggle)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }

    // A modified click opens another tab: leave it to the browser.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    const control = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-public-route-href]") : null;
    const target = control?.dataset.publicRouteHref;
    const page = target ? publicPagePath(target) : null;

    if (!control || !target || !page || event.defaultPrevented || paused()) return;
    if (cover) return event.preventDefault();
    if (control === band) {
      event.preventDefault();
      continueToNext();
      return;
    }
    if (target.split(/[?#]/)[0] === window.location.pathname) return;
    halt();
    event.preventDefault();
    prefetch(target);
    if (!flyFrom(control, target, page, () => navigate(target))) dropCurtain(page, () => navigate(target));
  };

  const onTouchMove = (event: TouchEvent) => {
    if (cover || event.touches.length > 1 || menuOpen() || paused()) return;
    if (!atEnd()) {
      touchStart = null;
      release();
      return;
    }
    const y = event.touches[0].clientY;
    touchStart ??= y;
    pull = Math.min(1, Math.max(0, (touchStart - y) / TOUCH_PULL_PX));
    stretch();
  };
  const onTouchEnd = () => {
    touchStart = null;
    if (pull < 1) release();
  };

  window.addEventListener("wheel", onWheel, { passive: false, signal: listening.signal });
  window.addEventListener("scroll", queue, passive);
  window.addEventListener("resize", queue, passive);
  window.addEventListener("keydown", halt, passive);
  window.addEventListener("pointerdown", halt, passive);
  window.addEventListener("touchstart", onTouchEnd, passive);
  window.addEventListener("touchmove", onTouchMove, passive);
  window.addEventListener("touchend", onTouchEnd, passive);
  window.addEventListener("touchcancel", onTouchEnd, passive);
  // Capture on window runs before React, whose control then sees it as handled.
  window.addEventListener("click", onClick, { capture: true, signal: listening.signal });
  header?.addEventListener("focusin", () => header.removeAttribute("data-away"), passive);
  queue();

  return () => {
    listening.abort();
    halt();
    window.clearTimeout(idle);
    cancelAnimationFrame(queued);
    cancelAnimationFrame(stretching);
  };
}
