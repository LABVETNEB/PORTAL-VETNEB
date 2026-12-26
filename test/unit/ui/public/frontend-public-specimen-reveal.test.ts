import assert from "node:assert/strict";
import test from "node:test";
import {
  coversClip,
  lensPhotoBox,
  mixRect,
  photoEasings,
  photoProgress,
  revealGeometry,
  type RevealInput,
} from "../../../../frontend/src/lib/specimen-reveal-geometry.ts";

const photo = { width: 2400, height: 1600 };
const center = { x: 0.5, y: 0.5 };
const layouts: Record<string, RevealInput> = {
  card: { photo, focus: center, card: { width: 640, height: 500 }, lens: { size: 115, centerX: 550, centerY: 95 } },
  row: { photo, focus: center, card: { width: 1310, height: 180 }, lens: { size: 115, centerX: 58, centerY: 90 } },
  wide: { photo, focus: { x: 0.7, y: 0.35 }, card: { width: 1310, height: 530 }, lens: { size: 132, centerX: 1210, centerY: 100 } },
  portrait: { photo: { width: 1600, height: 2400 }, focus: center, card: { width: 420, height: 620 }, lens: { size: 80, centerX: 340, centerY: 70 } },
};

for (const [name, input] of Object.entries(layouts)) {
  test(`the opening photo never leaves a gap inside the clip: ${name}`, () => {
    const geometry = revealGeometry(input);
    assert.ok(geometry, "a geometry must exist");
    const { rest, open, restRadius, openRadius, lead } = geometry;

    for (let step = 0; step <= 997; step += 1) {
      const progress = step / 997;
      const radius = restRadius + progress * (openRadius - restRadius);
      const drawn = mixRect(rest, open, photoProgress(progress, lead));
      assert.ok(coversClip(drawn, radius - 0.5, input), `gap at ${progress}`);
    }

    assert.ok(open.width / photo.width <= 1, "the open photo must not be enlarged past its pixels");
  });
}

test("a photo that opens at the pace of the clip leaves a gap, so the lead is needed", () => {
  const input = layouts.card;
  const geometry = revealGeometry(input);
  assert.ok(geometry && geometry.lead > 1);
  const gap = Array.from({ length: 101 }, (_, step) => step / 100).some((progress) => {
    const radius = geometry.restRadius + progress * (geometry.openRadius - geometry.restRadius);
    return !coversClip(mixRect(geometry.rest, geometry.open, progress), radius, input);
  });

  assert.equal(gap, true);
});

test("the lens at rest and the closed flood draw the same part of the photo", () => {
  const { card, wide } = layouts;

  for (const input of [card, wide]) {
    const geometry = revealGeometry(input);
    assert.ok(geometry);
    const box = lensPhotoBox(input.photo, input.focus);
    const left = input.lens.centerX - input.lens.size / 2 + (box.left / 100) * input.lens.size;
    const width = (box.width / 100) * input.lens.size;

    assert.ok(Math.abs(left - geometry.rest.left) < 0.001);
    assert.ok(Math.abs(width - geometry.rest.width) < 0.001);
  }
});

test("an unmeasurable card keeps its lens", () => {
  assert.equal(revealGeometry({ ...layouts.card, card: { width: 0, height: 0 } }), null);
  assert.equal(revealGeometry({ ...layouts.card, lens: { size: 0, centerX: 0, centerY: 0 } }), null);
});

test("photo easings start at 0 and end at 1 in both directions", () => {
  for (const easing of Object.values(photoEasings(2.4))) {
    assert.match(easing, /^linear\(0,.*,1\)$/);
  }
});
