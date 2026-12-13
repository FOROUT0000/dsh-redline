// SPDX-License-Identifier: MIT
import test from "node:test";
import assert from "node:assert/strict";
import {
  PROMO_FPS,
  PROMO_WIDTH,
  PROMO_HEIGHT,
  PROMO_CHAPTERS,
  PROMO_TOTAL_FRAMES,
  EASING,
  interpolate,
  spring,
  sampleCursorArc,
  resolvePromoChapter,
  resolveTransitionState,
  resolveSpotlightState,
  resolveCameraTransform,
  formatPromoTimecode,
} from "./promo-timeline.js";

test("promo-timeline: chapters are contiguous, 30 FPS, and cover all 10 real-UI scenes", () => {
  assert.equal(PROMO_FPS, 30);
  assert.equal(PROMO_WIDTH, 1280);
  assert.equal(PROMO_HEIGHT, 720);
  assert.equal(PROMO_CHAPTERS.length, 10);
  assert.equal(PROMO_TOTAL_FRAMES, 1200);

  let cursor = 0;
  for (let i = 0; i < PROMO_CHAPTERS.length; i += 1) {
    const ch = PROMO_CHAPTERS[i];
    assert.equal(ch.index, i);
    assert.equal(ch.from, cursor, `Chapter ${ch.id} starts at ${cursor}`);
    assert.ok(ch.duration >= 60, `Chapter ${ch.id} has enough breathing room`);
    cursor += ch.duration;
  }
  assert.equal(cursor, PROMO_TOTAL_FRAMES);
});

test("promo-timeline: Bezier cursor arcs start/end accurately and curve smoothly", () => {
  const start = sampleCursorArc(0, { x: 100, y: 200 }, { x: 500, y: 400 }, 0.2);
  const mid = sampleCursorArc(0.5, { x: 100, y: 200 }, { x: 500, y: 400 }, 0.2);
  const end = sampleCursorArc(1, { x: 100, y: 200 }, { x: 500, y: 400 }, 0.2);

  assert.equal(start.x, 100);
  assert.equal(start.y, 200);
  assert.equal(end.x, 500);
  assert.equal(end.y, 400);
  assert.notEqual(mid.x, 300);
  assert.ok(Math.abs(mid.tiltDeg) <= 10);
});

test("promo-timeline: camera rig stays within overscan bounds across every frame", () => {
  for (let f = 0; f < PROMO_TOTAL_FRAMES; f += 7) {
    const cam = resolveCameraTransform(f);
    assert.ok(cam.scale >= 1 && cam.scale <= 1.2, `Frame ${f} scale ${cam.scale}`);
    const maxTx = ((cam.scale - 1) * PROMO_WIDTH) * 0.5 + 0.05;
    const maxTy = ((cam.scale - 1) * PROMO_HEIGHT) * 0.5 + 0.05;
    assert.ok(Math.abs(cam.tx) <= maxTx, `Frame ${f} tx ${cam.tx} exceeds overscan ${maxTx}`);
    assert.ok(Math.abs(cam.ty) <= maxTy, `Frame ${f} ty ${cam.ty} exceeds overscan ${maxTy}`);
  }
});

test("promo-timeline: commercial transitions and focus spotlights fire cleanly on beats", () => {
  // Cut at chapter 03 (frame 225) triggers active curtain wipe
  const trCut = resolveTransitionState(225);
  assert.equal(trCut.active, true);
  assert.equal(trCut.num, "03");
  assert.equal(trCut.xPct, 0);

  // Mid-chapter frame has no curtain wipe
  assert.equal(resolveTransitionState(295).active, false);

  // Spotlight activates softly during A11y contrast fix climax
  const spot = resolveSpotlightState(615 + 90);
  assert.equal(spot.active, true);
  assert.ok(spot.dim > 0.1 && spot.dim <= 0.35);

  // Intro has no spotlight overlay
  assert.equal(resolveSpotlightState(45).active, false);
});

test("promo-timeline: interpolation, springs, chapter resolution, and timecode formatting", () => {
  assert.equal(interpolate(0, [0, 30], [10, 40]), 10);
  assert.equal(interpolate(15, [0, 30], [10, 40]), 25);
  assert.ok(interpolate(15, [0, 30], [0, 100], EASING.easeOutCubic) > 80);

  assert.equal(spring({ frame: 0 }), 0);
  assert.equal(spring({ frame: 60 }), 1);

  assert.equal(resolvePromoChapter(0).chapter.id, "intro");
  assert.equal(resolvePromoChapter(90).chapter.id, "pin");
  assert.equal(resolvePromoChapter(1199).chapter.id, "outro");
  assert.equal(resolvePromoChapter(1199).exit, 1);

  assert.equal(formatPromoTimecode(0), "00:00.0");
  assert.equal(formatPromoTimecode(1200), "00:40.0");
});
