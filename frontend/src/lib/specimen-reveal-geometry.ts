// Geometry of the specimen reveal: a round lens that opens until its photo
// covers the card. Pure functions, no DOM: the component only measures.

/** The lens shows the central 1/ZOOM of the photo; the open card, most of it. */
export const SPECIMEN_ZOOM = 2;

export type Focus = { x: number; y: number };
export type Rect = { left: number; top: number; width: number; height: number };

export type RevealInput = {
  photo: { width: number; height: number };
  focus: Focus;
  card: { width: number; height: number };
  lens: { size: number; centerX: number; centerY: number };
};

export type RevealGeometry = {
  rest: Rect;
  open: Rect;
  restRadius: number;
  openRadius: number;
  /** Exponent by which the photo leads the clip so the clip never shows a gap. */
  lead: number;
};

/** Percent box that centres the focus of a photo inside its round lens. */
export function lensPhotoBox(photo: { width: number; height: number }, focus: Focus): Rect {
  const visible = Math.min(photo.width, photo.height) / SPECIMEN_ZOOM;
  const width = (photo.width / visible) * 100;
  const height = (photo.height / visible) * 100;

  return { left: 50 - focus.x * width, top: 50 - focus.y * height, width, height };
}

export function mixRect(from: Rect, to: Rect, amount: number): Rect {
  const mix = (a: number, b: number) => a + (b - a) * amount;

  return {
    left: mix(from.left, to.left),
    top: mix(from.top, to.top),
    width: mix(from.width, to.width),
    height: mix(from.height, to.height),
  };
}

const TOLERANCE = 0.01;
const COVER_STEPS = 400;

/** True when the photo fills every point of the card that the clip exposes. */
export function coversClip(photo: Rect, radius: number, { card, lens }: RevealInput): boolean {
  return (
    photo.left <= Math.max(0, lens.centerX - radius) + TOLERANCE &&
    photo.top <= Math.max(0, lens.centerY - radius) + TOLERANCE &&
    photo.left + photo.width >= Math.min(card.width, lens.centerX + radius) - TOLERANCE &&
    photo.top + photo.height >= Math.min(card.height, lens.centerY + radius) - TOLERANCE
  );
}

export function photoProgress(clipProgress: number, lead: number): number {
  return 1 - (1 - clipProgress) ** lead;
}

function openRect({ photo, focus, card }: RevealInput, margin: number): Rect {
  const scale = Math.max(
    (card.width * (1 + 2 * margin)) / photo.width,
    (card.height * (1 + 2 * margin)) / photo.height,
  );
  const width = photo.width * scale;
  const height = photo.height * scale;
  const place = (length: number, side: number, point: number) =>
    Math.min(-margin * side, Math.max(side * (1 + margin) - length, side / 2 - point * length));

  return {
    left: place(width, card.width, focus.x),
    top: place(height, card.height, focus.y),
    width,
    height,
  };
}

const MAX_MARGIN = 0.5;
const MAX_LEAD = 3.6;

/**
 * Smallest overscan and lead for which the photo covers the clip during the
 * whole opening. Null when no combination does: the card then keeps its lens.
 */
export function revealGeometry(input: RevealInput): RevealGeometry | null {
  const { photo, focus, card, lens } = input;
  const restRadius = lens.size / 2;

  if (!(restRadius > 0 && card.width > 0 && card.height > 0 && photo.width > 0 && photo.height > 0)) {
    return null;
  }

  const restScale = (SPECIMEN_ZOOM * lens.size) / Math.min(photo.width, photo.height);
  const rest: Rect = {
    left: lens.centerX - focus.x * photo.width * restScale,
    top: lens.centerY - focus.y * photo.height * restScale,
    width: photo.width * restScale,
    height: photo.height * restScale,
  };
  const openRadius =
    Math.hypot(
      Math.max(lens.centerX, card.width - lens.centerX),
      Math.max(lens.centerY, card.height - lens.centerY),
    ) + 2;

  for (let margin = 0.03; margin <= MAX_MARGIN; margin += 0.02) {
    const open = openRect(input, margin);

    for (let lead = 1; lead < MAX_LEAD; lead += 0.1) {
      let covered = true;

      for (let step = 0; step <= COVER_STEPS && covered; step += 1) {
        const progress = step / COVER_STEPS;
        covered = coversClip(
          mixRect(rest, open, photoProgress(progress, lead)),
          restRadius + progress * (openRadius - restRadius),
          input,
        );
      }

      if (covered) {
        return { rest, open, restRadius, openRadius, lead };
      }
    }
  }

  return null;
}

type Bezier = readonly [number, number, number, number];

export const OPEN_EASING: Bezier = [0.5, 0, 0.15, 1];
export const CLOSE_EASING: Bezier = [0.45, 0, 0.2, 1];

export function easeAt([x1, y1, x2, y2]: Bezier, time: number): number {
  let low = 0;
  let high = 1;

  for (let step = 0; step < 22; step += 1) {
    const middle = (low + high) / 2;
    const x =
      3 * x1 * middle * (1 - middle) ** 2 + 3 * x2 * middle ** 2 * (1 - middle) + middle ** 3;

    if (x < time) low = middle;
    else high = middle;
  }

  const at = (low + high) / 2;

  return 3 * y1 * at * (1 - at) ** 2 + 3 * y2 * at ** 2 * (1 - at) + at ** 3;
}

function linearEasing(value: (time: number) => number): string {
  const points = Array.from({ length: 41 }, (_, index) => Number(value(index / 40).toFixed(4)));

  return `linear(${points.join(",")})`;
}

/** Photo timing that keeps the lead over the clip in both directions. */
export function photoEasings(lead: number): { open: string; close: string } {
  return {
    open: linearEasing((time) => photoProgress(easeAt(OPEN_EASING, time), lead)),
    close: linearEasing((time) => easeAt(CLOSE_EASING, time) ** lead),
  };
}
