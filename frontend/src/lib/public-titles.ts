const TITLES =
  ".public-ink-hero h1, .public-gate-title, .public-title, .public-subtitle, .public-faq h2, .public-footer h2";
const EASING = "cubic-bezier(0.16, 1, 0.3, 1)";
const RISE_MS = 1100;
const WORD_STEP_MS = 38;
/** Time the cover takes to clear the title of the page that arrives. */
const ARRIVAL_DELAY_MS = 320;

type Title = { rise: () => void; restore: () => void };

/** Splits a plain-text title into words that wait below their own line. */
function prepare(title: HTMLElement, wait: number, onDone: () => void): Title | null {
  const text = title.textContent ?? "";
  if (title.childElementCount || !text.trim()) return null;

  const words = text.trim().split(/\s+/).map((word) => {
    const frame = document.createElement("span");
    const inner = document.createElement("span");

    frame.className = "public-word";
    inner.textContent = word;
    frame.append(inner);
    return frame;
  });

  title.replaceChildren(...words.flatMap((word, index) => (index ? [" ", word] : [word])));

  const animations = words.map((word, index) => {
    const animation = (word.firstElementChild as HTMLElement).animate(
      [{ transform: "translateY(115%)" }, { transform: "none" }],
      { duration: RISE_MS, delay: wait + index * WORD_STEP_MS, easing: EASING, fill: "both" },
    );
    animation.pause();
    return animation;
  });

  const restore = () => {
    animations.forEach((animation) => animation.cancel());
    // React may have written a new title meanwhile; that one stays.
    if (words[0].parentNode === title) title.textContent = text;
  };

  return {
    rise: () => {
      const last = animations[animations.length - 1];

      last.onfinish = () => {
        restore();
        onDone();
      };
      animations.forEach((animation) => animation.play());
    },
    restore,
  };
}

/**
 * Titles rise word by word as they come into view. Those already on screen are
 * left alone, unless a cover has just hidden them while the page arrived.
 */
export function startPublicTitles(arriving: boolean) {
  const waiting = new Map<Element, Title>();
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        observer.unobserve(target);
        waiting.get(target)?.rise();
      }
    },
    { rootMargin: "0px 0px -7% 0px" },
  );

  for (const title of document.querySelectorAll<HTMLElement>(TITLES)) {
    if (!arriving && title.getBoundingClientRect().top < window.innerHeight) continue;

    const wait = title.getBoundingClientRect().top < window.innerHeight ? ARRIVAL_DELAY_MS : 0;
    const prepared = prepare(title, wait, () => waiting.delete(title));
    if (!prepared) continue;
    waiting.set(title, prepared);
    observer.observe(title);
  }

  return () => {
    observer.disconnect();
    waiting.forEach(({ restore }) => restore());
  };
}
