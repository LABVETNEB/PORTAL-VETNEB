"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import { PublicPillArrow } from "@/components/public/PublicPill";
import { PublicRouteControl } from "@/components/public/PublicRouteControl";
import {
  liftCover,
  paintBand,
  prefersReducedMotion,
  startPublicContinuity,
  watchPublicHeader,
} from "@/lib/public-continuity";
import { nextPublicPage, PUBLIC_PAGES } from "@/lib/public-page-sequence";
import { startPublicTitles } from "@/lib/public-titles";

/** Closing band: it announces the next page, and scrolling on opens it. */
export function PublicFollow() {
  const router = useRouter();
  const next = nextPublicPage(usePathname());
  const navRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const band = navRef.current?.querySelector<HTMLElement>("[data-public-follow]");
    const canvas = band?.querySelector("canvas");

    const arriving = liftCover();
    if (!band || !canvas) return;

    const stopHeader = watchPublicHeader();
    const stopTitles = prefersReducedMotion() ? null : startPublicTitles(arriving);

    const near = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        near.disconnect();
        paintBand(canvas, next);
        router.prefetch(next);
      },
      { rootMargin: "600px 0px" },
    );
    near.observe(band);

    const stop = prefersReducedMotion()
      ? null
      : startPublicContinuity({
          band,
          navigate: (href) => router.push(href),
          prefetch: (href) => router.prefetch(href),
        });

    return () => {
      near.disconnect();
      stop?.();
      stopTitles?.();
      stopHeader();
    };
  }, [next, router]);

  return (
    <nav ref={navRef} className="public-follow" aria-label="Página siguiente">
      <PublicRouteControl href={next} variant="bare" className="public-follow-band" data-public-follow={next}>
        <canvas aria-hidden="true" />
        <span className="public-follow-text">
          <small className="public-follow-hint">Siga bajando para continuar en</small>
          <small className="public-follow-plain">Continuar en</small>
          <strong>{PUBLIC_PAGES[next].label}</strong>
        </span>
        <PublicPillArrow />
      </PublicRouteControl>
    </nav>
  );
}
