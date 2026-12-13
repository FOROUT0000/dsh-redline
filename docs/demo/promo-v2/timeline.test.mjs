// SPDX-License-Identifier: MIT
import test from "node:test";
import assert from "node:assert/strict";
import {
  PROMO_FPS,
  PROMO_WIDTH,
  PROMO_HEIGHT,
  PROMO_TOTAL_FRAMES,
  STAGE_GEOMETRY,
  PROMO_BEATS,
  SOUND_CUES,
  EASING,
  spring,
  interpolate,
  sampleCursorArc,
  resolveBeat,
  resolveBackdropState,
  resolveStageMotion,
  resolveCaptionState,
  resolveCameraState,
  formatTimecode,
} from "./timeline.js";

test("promo-v2 timeline: exact 1920x1080 @ 60fps, 24.0s (1440f), contiguous beats", () => {
  assert.equal(PROMO_FPS, 60);
  assert.equal(PROMO_WIDTH, 1920);
  assert.equal(PROMO_HEIGHT, 1080);
  assert.equal(PROMO_TOTAL_FRAMES, 1440);

  let cursor = 0;
  for (const beat of PROMO_BEATS) {
    assert.equal(beat.from, cursor, `Beat ${beat.id} must start contiguously at ${cursor}`);
    assert.ok(beat.duration > 0);
    cursor += beat.duration;
  }
  assert.equal(cursor, PROMO_TOTAL_FRAMES);

  assert.equal(resolveBeat(0).beat.id, "act1-hook");
  assert.equal(resolveBeat(84).beat.id, "act1-promise");
  assert.equal(resolveBeat(156).beat.id, "act1-reveal");
  assert.equal(resolveBeat(168).beat.id, "beat-01-source");
  assert.equal(resolveBeat(360).beat.id, "beat-02-css-ruler");
  assert.equal(resolveBeat(576).beat.id, "beat-03-repro-a11y");
  assert.equal(resolveBeat(792).beat.id, "beat-04-markup-spec");
  assert.equal(resolveBeat(1008).beat.id, "beat-05-handoff");
  assert.equal(resolveBeat(1236).beat.id, "act4-outro");
  assert.equal(resolveBeat(1439).beat.id, "act4-outro");
});

test("promo-v2 StudioStage geometry: exact integers, larger full-frame window, zero overlap with Caption Rail", () => {
  assert.ok(Number.isInteger(STAGE_GEOMETRY.windowLeft));
  assert.ok(Number.isInteger(STAGE_GEOMETRY.windowTop));
  assert.ok(Number.isInteger(STAGE_GEOMETRY.windowWidth));
  assert.ok(Number.isInteger(STAGE_GEOMETRY.windowHeight));
  assert.ok(Number.isInteger(STAGE_GEOMETRY.viewportWidth));
  assert.ok(Number.isInteger(STAGE_GEOMETRY.viewportHeight));

  const heightRatio = STAGE_GEOMETRY.windowHeight / STAGE_GEOMETRY.stageHeight;
  assert.ok(heightRatio >= 0.85 && heightRatio <= 0.9, `Window height ratio ${heightRatio}`);

  assert.ok(STAGE_GEOMETRY.captionRailHeight <= STAGE_GEOMETRY.windowTop);
  assert.equal(STAGE_GEOMETRY.viewportWidth * 9, STAGE_GEOMETRY.viewportHeight * 16);
  assert.equal(STAGE_GEOMETRY.windowLeft * 2 + STAGE_GEOMETRY.windowWidth, STAGE_GEOMETRY.stageWidth);
});

test("promo-v2 CameraRig & StageMotion: zero-crop 1.00x-1.15x range, tilt <= 2.5deg, zero edge bleed", () => {
  for (let f = 0; f < PROMO_TOTAL_FRAMES; f += 4) {
    const cam = resolveCameraState(f);
    assert.ok(cam.scale >= 1 && cam.scale <= 1.15, `Frame ${f} scale ${cam.scale} must stay uncropped <= 1.15x`);
    assert.ok(Math.abs(cam.rotateX) <= 2.5, `Frame ${f} rotateX ${cam.rotateX}`);
    assert.ok(Math.abs(cam.rotateY) <= 2.5, `Frame ${f} rotateY ${cam.rotateY}`);
    assert.ok(cam.spotlightDim >= 0 && cam.spotlightDim <= 0.14);

    const maxTxIframe = (cam.scale - 1) * STAGE_GEOMETRY.iframeWidth * 0.5 + 0.05;
    const maxTyIframe = (cam.scale - 1) * STAGE_GEOMETRY.iframeHeight * 0.5 + 0.05;
    assert.ok(Math.abs(cam.txIframe) <= maxTxIframe, `Frame ${f} txIframe ${cam.txIframe} > ${maxTxIframe}`);
    assert.ok(Math.abs(cam.tyIframe) <= maxTyIframe, `Frame ${f} tyIframe ${cam.tyIframe} > ${maxTyIframe}`);

    const sm = resolveStageMotion(f);
    assert.ok(Math.abs(sm.rotateX) <= 2.5);
    assert.ok(Math.abs(sm.rotateY) <= 2.5);
    assert.ok(sm.scale >= 0.94 && sm.scale <= 1.02);
  }

  // Verify 3D kinetic whip impulse fires right on Beat 02 transition and settles flat cleanly
  const imp = resolveStageMotion(362);
  assert.ok(Math.abs(imp.rotateY) > 0.5, "Beat 02 whip transition tilts stage in 3D");
  const settled = resolveStageMotion(400);
  assert.equal(settled.rotateY, 0, "Stage settles completely flat during hero hold");
});

test("promo-v2 physics, Bezier cursor, CaptionRail, backdrop breathing, and sound cues", () => {
  assert.equal(spring({ frame: 0 }), 0);
  const mid = spring({ frame: 10, stiffness: 240, damping: 24 });
  assert.ok(mid > 0.45 && mid < 1.1, `Spring mid value ${mid}`);
  assert.equal(spring({ frame: 90, stiffness: 240, damping: 24 }), 1);

  assert.ok(EASING.studioOut(0.25) > 0.6);
  assert.equal(EASING.studioOut(0), 0);
  assert.equal(EASING.studioOut(1), 1);

  const c0 = sampleCursorArc(0, { x: 100, y: 100 }, { x: 600, y: 300 }, 0.16);
  const cMid = sampleCursorArc(0.5, { x: 100, y: 100 }, { x: 600, y: 300 }, 0.16);
  const c1 = sampleCursorArc(1, { x: 100, y: 100 }, { x: 600, y: 300 }, 0.16);
  assert.equal(c0.x, 100);
  assert.equal(c1.x, 600);
  assert.notEqual(cMid.y, 200);

  assert.equal(resolveCaptionState(42).visible, false);
  assert.equal(resolveCaptionState(1350).visible, false);
  const cap01 = resolveCaptionState(260);
  assert.equal(cap01.visible, true);
  assert.equal(cap01.pill, "01");
  assert.equal(cap01.badge?.label, "React · Vue · Svelte");

  for (let f = 0; f < PROMO_TOTAL_FRAMES; f += 20) {
    const bg = resolveBackdropState(f);
    assert.ok(bg.glowOpacity >= 0.06 && bg.glowOpacity <= 0.1);
  }

  assert.ok(SOUND_CUES.length >= 25);
  for (let i = 0; i < SOUND_CUES.length; i += 1) {
    assert.ok(SOUND_CUES[i].frame >= 0 && SOUND_CUES[i].frame < PROMO_TOTAL_FRAMES);
    if (i > 0) assert.ok(SOUND_CUES[i].frame >= SOUND_CUES[i - 1].frame);
  }

  assert.equal(formatTimecode(0), "00:00.0");
  assert.equal(formatTimecode(1440), "00:24.0");
  assert.equal(interpolate(30, [0, 60], [0, 100], EASING.studioOut) > 85, true);
});
