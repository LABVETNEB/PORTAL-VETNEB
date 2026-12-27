"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { SPECIMEN_IMAGES, type SpecimenImageName } from "@/lib/public-specimen-images";
import {
  photoEasings,
  revealGeometry,
  type RevealGeometry,
} from "@/lib/specimen-reveal-geometry";
import { cn } from "@/lib/utils";

const REVEAL_MEDIA = "(hover: hover) and (prefers-reduced-motion: no-preference)";

type Measured = RevealGeometry & { centerX: number; centerY: number };

type SpecimenRevealProps = {
  name: SpecimenImageName;
  children: ReactNode;
  className?: string;
};

/**
 * Card whose `SpecimenLens` opens until its photo covers the card. Without
 * hover, or with reduced motion, the card stays as rendered by the server and
 * the large photo is never requested.
 */
export function SpecimenReveal({ name, children, className }: SpecimenRevealProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [measured, setMeasured] = useState<Measured | null>(null);
  const [ready, setReady] = useState(false);
  const { image, focus, tone } = SPECIMEN_IMAGES[name];

  const measure = useCallback(() => {
    const card = cardRef.current;
    const lens = card?.querySelector<HTMLElement>("[data-specimen-lens]");

    if (!card || !lens) return;

    const cardBox = card.getBoundingClientRect();
    const lensBox = lens.getBoundingClientRect();
    const centerX = lensBox.left + lensBox.width / 2 - cardBox.left;
    const centerY = lensBox.top + lensBox.height / 2 - cardBox.top;
    const geometry = revealGeometry({
      photo: image,
      focus,
      card: { width: card.offsetWidth, height: card.offsetHeight },
      lens: { size: lens.offsetWidth, centerX, centerY },
    });

    setMeasured(geometry ? { ...geometry, centerX, centerY } : null);
    if (!geometry) setReady(false);
  }, [focus, image]);

  useEffect(() => {
    const card = cardRef.current;

    if (!card || !("IntersectionObserver" in window) || !window.matchMedia(REVEAL_MEDIA).matches) {
      return;
    }

    const resize = new ResizeObserver(measure);
    const near = new IntersectionObserver(
      (entries) => {
        if (entries.at(-1)?.isIntersecting) {
          resize.observe(card);
          return;
        }

        // An open photo takes about 15 MB: only the cards around the screen keep it.
        resize.unobserve(card);
        setMeasured(null);
        setReady(false);
      },
      { rootMargin: "300px 0px" },
    );

    near.observe(card);

    return () => {
      near.disconnect();
      resize.disconnect();
    };
  }, [measure]);

  return (
    <div
      ref={cardRef}
      className={cn("public-specimen-card", className)}
      data-specimen-ready={ready ? "true" : undefined}
    >
      {children}
      {measured ? (
        <span
          aria-hidden="true"
          className="public-specimen-flood"
          data-specimen-tone={tone}
          style={floodStyle(measured)}
        >
          <Image
            src={image}
            alt=""
            loading="eager"
            className="public-specimen-photo"
            style={measured.open}
            onLoad={() => setReady(true)}
          />
        </span>
      ) : null}
    </div>
  );
}

function floodStyle({ rest, open, restRadius, openRadius, lead, centerX, centerY }: Measured) {
  const easings = photoEasings(lead);

  return {
    "--specimen-x": `${centerX}px`,
    "--specimen-y": `${centerY}px`,
    "--specimen-rest-radius": `${restRadius}px`,
    "--specimen-open-radius": `${openRadius}px`,
    "--specimen-rest": `translate(${rest.left - open.left}px, ${rest.top - open.top}px) scale(${rest.width / open.width})`,
    "--specimen-ease-open": easings.open,
    "--specimen-ease-close": easings.close,
  } as CSSProperties;
}
