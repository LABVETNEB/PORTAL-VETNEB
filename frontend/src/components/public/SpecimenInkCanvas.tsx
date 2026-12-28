"use client";

import { useEffect, useRef } from "react";

import {
  canAnimateInk,
  createInkPainter,
  INK_DROP_COUNT,
  releaseInk,
  type SpecimenInkPalette,
} from "@/lib/specimen-ink";
import { cn } from "@/lib/utils";

type SpecimenInkCanvasProps = {
  palette: SpecimenInkPalette;
  /** Pattern scale; higher values draw finer stains. */
  scale?: number;
  /** Horizontal bias of the light colour. */
  spread?: number;
  seed?: number;
  className?: string;
};

const DROP_LIFE_SECONDS = 9;
const FRAME_INTERVAL_MS = 32;
const MAX_WIDTH = 1100;
/** A graphics card that takes this long per frame, this many times, gets fewer pixels. */
const SLOW_FRAME_MS = 48;
const SLOW_FRAMES = 12;
const MIN_DETAIL = 0.35;

/**
 * Decorative stain that spreads in water behind a hero; the pointer leaves
 * drops. Without WebGL the parent background stays visible.
 */
export function SpecimenInkCanvas({
  palette,
  scale = 1.2,
  spread = 0.3,
  seed = 0,
  className,
}: SpecimenInkCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    // Asked first: it decides which context the painter gets.
    const animated = canvas ? canAnimateInk(canvas) : false;
    const paint = canvas ? createInkPainter(canvas, palette, scale, spread) : null;

    if (!canvas || !paint) return;

    // The browser keeps the graphics memory of a page that was left. A canvas
    // still on the page is only restarting its effect and needs its context.
    const release = () => {
      if (!canvas.isConnected) releaseInk(canvas);
    };

    let detail = 1;

    const draw = (seconds: number, drops: Float32Array) => {
      const ratio = detail * Math.min(1, MAX_WIDTH / Math.max(1, canvas.clientWidth));
      paint(canvas.clientWidth * ratio, canvas.clientHeight * ratio, seconds, drops);
    };

    const still = new Float32Array(INK_DROP_COUNT * 3).fill(-1);

    if (!animated || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const resize = new ResizeObserver(() => draw(seed, still));
      resize.observe(canvas);

      return () => {
        resize.disconnect();
        release();
      };
    }

    let frame = 0;
    let visible = true;
    let previous = 0;
    let slowFrames = 0;
    let drops: Array<{ x: number; y: number; born: number }> = [];
    const started = performance.now();

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const elapsed = now - previous;
      if (elapsed < FRAME_INTERVAL_MS) return;
      // The first frame after a pause says nothing about the graphics card.
      if (previous) slowFrames = elapsed > SLOW_FRAME_MS ? slowFrames + 1 : Math.max(0, slowFrames - 1);
      previous = now;
      if (slowFrames >= SLOW_FRAMES) {
        slowFrames = 0;
        detail = Math.max(MIN_DETAIL, detail * 0.6);
      }

      const values = new Float32Array(still);
      drops = drops.filter((drop) => now / 1000 - drop.born < DROP_LIFE_SECONDS);
      drops.forEach((drop, index) => {
        values.set([drop.x, drop.y, Math.max(0, now / 1000 - drop.born)], index * 3);
      });
      draw(seed + (now - started) / 1000, values);
    };
    // A hidden tab needs no handling: the browser stops animation frames there.
    const update = () => {
      cancelAnimationFrame(frame);
      previous = 0;
      if (visible) frame = requestAnimationFrame(tick);
    };
    const addDrop = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      if (!visible || event.clientY < box.top || event.clientY > box.bottom) return;
      const x = (event.clientX - box.left) / box.height;
      const y = 1 - (event.clientY - box.top) / box.height;
      const last = drops.at(-1);
      if (last && Math.hypot(x - last.x, y - last.y) < 0.13) return;
      drops = [...drops, { x, y, born: performance.now() / 1000 }].slice(-INK_DROP_COUNT);
    };
    const observer = new IntersectionObserver((entries) => {
      visible = entries.some((entry) => entry.isIntersecting);
      update();
    });

    observer.observe(canvas);
    window.addEventListener("pointermove", addDrop, { passive: true });
    update();

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("pointermove", addDrop);
      release();
    };
  }, [palette, scale, seed, spread]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={cn("pointer-events-none absolute inset-0 h-full w-full", className)}
    />
  );
}
