"use client";

import { type ReactNode, useEffect, useRef } from "react";

export type PublicScrollRevealVariant = "section" | "cards" | "minimal";

/** rise: pixels it climbs. enter: how far above the bottom edge it starts. */
const REVEAL_PRESETS: Record<PublicScrollRevealVariant, { rise: number; duration: number; enter: string }> = {
  section: { rise: 34, duration: 1000, enter: "-14%" },
  cards: { rise: 46, duration: 1050, enter: "-16%" },
  minimal: { rise: 24, duration: 800, enter: "-12%" },
};
const REVEAL_ITEMS = "[data-scroll-reveal-item]";
const ITEM_STEP_MS = 90;
const EASING = "cubic-bezier(0.33, 1, 0.68, 1)";

export type PublicScrollRevealProps = {
  children: ReactNode;
  className?: string;
  variant?: PublicScrollRevealVariant;
  staggerChildren?: boolean;
};

/**
 * Raises a block, or its marked items one after another, the first time it
 * comes into view. The browser runs the animation and nothing listens to the
 * scroll. Until it is close, and without script, the content is just there.
 */
export function PublicScrollReveal({
  children,
  className,
  staggerChildren = false,
  variant = staggerChildren ? "cards" : "section",
}: PublicScrollRevealProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const root = rootRef.current;

    if (!root || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const { rise, duration, enter } = REVEAL_PRESETS[variant];
    let animations: Animation[] = [];

    const entered = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        entered.disconnect();
        animations.forEach((animation) => animation.play());
      },
      { rootMargin: `0px 0px ${enter} 0px` },
    );

    const near = new IntersectionObserver(
      (entries) => {
        const entry = entries.find(({ isIntersecting }) => isIntersecting);
        if (!entry) return;
        near.disconnect();
        // Already on screen: hiding it now to bring it back would be a blink.
        if (entry.boundingClientRect.top < window.innerHeight) return;

        const items = staggerChildren ? [...root.querySelectorAll(REVEAL_ITEMS)] : [];
        animations = (items.length ? items : [root]).map((element, index) => {
          const animation = element.animate(
            [{ opacity: 0, transform: `translateY(${rise}px)` }, { opacity: 1, transform: "none" }],
            { duration, delay: index * ITEM_STEP_MS, easing: EASING, fill: "backwards" },
          );
          animation.pause();
          return animation;
        });
        entered.observe(root);
      },
      { rootMargin: "900px 0px" },
    );

    near.observe(root);

    return () => {
      near.disconnect();
      entered.disconnect();
      animations.forEach((animation) => animation.cancel());
    };
  }, [staggerChildren, variant]);

  return (
    <div ref={rootRef} className={className}>
      {children}
    </div>
  );
}
