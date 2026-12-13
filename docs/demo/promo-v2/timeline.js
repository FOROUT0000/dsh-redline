// SPDX-License-Identifier: MIT
// Single source of truth for the dsh-redline 1920x1080 @ 60fps (24.0s / 1440f) motion-design reel.
// Zero-crop full-frame UI presentation (1.00x-1.12x max) paired with 3D kinetic stage impulses,
// whip-settle beat transitions, critically damped springs, and 128 BPM synced sound cues.

export const PROMO_FPS = 60;
export const PROMO_WIDTH = 1920;
export const PROMO_HEIGHT = 1080;
export const PROMO_TOTAL_FRAMES = 1440; // 24.0 seconds @ 60fps

// Exact integer StudioStage geometry — larger full-frame browser so UI stays huge & 100% uncropped!
// Browser outer window: 1632 x 954 (88.3% of 1080px height).
// Chrome bar: 36px -> inner viewport aperture: 1632 x 918 (exact 16:9, baseScale 1.275 exact).
// Top Caption Rail sits cleanly in y = 0..92px outside the browser window.
export const STAGE_GEOMETRY = Object.freeze({
  stageWidth: 1920,
  stageHeight: 1080,
  captionRailHeight: 92,
  windowLeft: 144,
  windowTop: 92,
  windowWidth: 1632,
  windowHeight: 954,
  chromeHeight: 36,
  viewportWidth: 1632,
  viewportHeight: 918,
  iframeWidth: 1280,
  iframeHeight: 720,
  baseScale: 1632 / 1280, // 1.275 exact
});

// High-velocity 24.0s narrative storyboard (Problem -> Mastery -> Payoff -> CTA)
export const PROMO_BEATS = Object.freeze([
  {
    id: "act1-hook",
    act: 1,
    pill: "",
    kicker: "",
    headline: "Stop describing UI bugs in prose.",
    shortLabel: "00 Hook",
    from: 0,
    duration: 84, // 0:00.0 - 0:01.4
    showStage: false,
    urlPath: "localhost:3000/workspace",
    metricBadge: null,
  },
  {
    id: "act1-promise",
    act: 1,
    pill: "",
    kicker: "",
    headline: "Point at any element. Your agent fixes the code.",
    shortLabel: "00 Promise",
    from: 84,
    duration: 72, // 0:01.4 - 0:02.6
    showStage: false,
    urlPath: "localhost:3000/workspace",
    metricBadge: null,
  },
  {
    id: "act1-reveal",
    act: 1,
    pill: "",
    kicker: "",
    headline: "",
    shortLabel: "00 Reveal",
    from: 156,
    duration: 12, // 0:02.6 - 0:02.8
    showStage: true,
    urlPath: "localhost:3000/workspace",
    metricBadge: null,
  },
  {
    id: "beat-01-source",
    act: 2,
    pill: "01",
    kicker: "SOURCE MAP",
    headline: "Pin DOM nodes straight to source",
    shortLabel: "01 Source Map",
    from: 168,
    duration: 192, // 0:02.8 - 0:06.0 (3.2s)
    showStage: true,
    urlPath: "localhost:3000/billing",
    metricBadge: {
      from: 42,
      to: 184,
      label: "React · Vue · Svelte",
      accent: "crimson",
    },
  },
  {
    id: "beat-02-css-ruler",
    act: 2,
    pill: "02",
    kicker: "LIVE CSS & RULER",
    headline: "Scrub box models & measure exact pixels",
    shortLabel: "02 CSS & Ruler",
    from: 360,
    duration: 216, // 0:06.0 - 0:09.6 (3.6s)
    showStage: true,
    urlPath: "localhost:3000/billing#box-model",
    metricBadge: {
      from: 36,
      to: 208,
      phases: [
        { from: 36, to: 112, label: "padding-top: 24px → 40px", accent: "crimson" },
        { from: 113, to: 208, label: "Optical Ruler · 46px gap", accent: "crimson" },
      ],
    },
  },
  {
    id: "beat-03-repro-a11y",
    act: 2,
    pill: "03",
    kicker: "REPRO & A11Y",
    headline: "Capture traces & fix WCAG in one click",
    shortLabel: "03 Repro & A11y",
    from: 576,
    duration: 216, // 0:09.6 - 0:13.2 (3.6s)
    showStage: true,
    urlPath: "localhost:3000/qa-lab",
    metricBadge: {
      from: 30,
      to: 208,
      phases: [
        { from: 30, to: 106, label: "HTTP 422 · Trace + Frames", accent: "crimson" },
        { from: 107, to: 147, label: "Contrast 1.9:1 · Fails AA", accent: "amber" },
        { from: 148, to: 208, label: "4.54:1 AA ✓ Fixed & Pinned", accent: "emerald" },
      ],
    },
  },
  {
    id: "beat-04-markup-spec",
    act: 2,
    pill: "04",
    kicker: "MARKUP & SPEC WIPE",
    headline: "Annotate, redact secrets & diff Figma live",
    shortLabel: "04 Spec & States",
    from: 792,
    duration: 216, // 0:13.2 - 0:16.8 (3.6s)
    showStage: true,
    urlPath: "localhost:3000/billing#spec",
    metricBadge: {
      from: 20,
      to: 208,
      phases: [
        { from: 20, to: 78, label: "Arrow + Mosaic Redact", accent: "crimson" },
        { from: 79, to: 152, label: "figma-billing-spec.svg", accent: "crimson" },
        { from: 153, to: 208, label: "Dark Mode · 200% Reflow", accent: "sky" },
      ],
    },
  },
  {
    id: "beat-05-handoff",
    act: 3,
    pill: "05",
    kicker: "AGENT HANDOFF",
    headline: "Structured diffs, ready for your agent",
    shortLabel: "05 Handoff",
    from: 1008,
    duration: 228, // 0:16.8 - 0:20.6 (3.8s)
    showStage: true,
    urlPath: "localhost:3000/workspace?handoff=ready",
    metricBadge: {
      from: 50,
      to: 220,
      phases: [
        { from: 50, to: 173, label: "3 Structured Diffs Queued", accent: "crimson" },
        { from: 174, to: 220, label: "Handoff Copied · Patch Applied ✓", accent: "emerald" },
      ],
    },
  },
  {
    id: "act4-outro",
    act: 4,
    pill: "",
    kicker: "",
    headline: "Ship pixel-accurate fixes on the first turn.",
    shortLabel: "06 CTA",
    from: 1236,
    duration: 204, // 0:20.6 - 0:24.0 (3.4s hold)
    showStage: false,
    urlPath: "localhost:3000",
    metricBadge: null,
  },
]);

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function createCubicBezier(x1, y1, x2, y2) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;

  const sampleX = (t) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t) => ((ay * t + by) * t + cy) * t;
  const sampleDX = (t) => (3 * ax * t + 2 * bx) * t + cx;

  return function bezier(x) {
    const clamped = clamp(x, 0, 1);
    if (clamped <= 0) return 0;
    if (clamped >= 1) return 1;

    let t = clamped;
    for (let i = 0; i < 6; i += 1) {
      const err = sampleX(t) - clamped;
      if (Math.abs(err) < 1e-6) return sampleY(t);
      const dx = sampleDX(t);
      if (Math.abs(dx) < 1e-6) break;
      t = clamp(t - err / dx, 0, 1);
    }

    let lo = 0;
    let hi = 1;
    t = clamped;
    for (let i = 0; i < 12; i += 1) {
      const xEst = sampleX(t);
      if (Math.abs(xEst - clamped) < 1e-6) break;
      if (clamped > xEst) lo = t;
      else hi = t;
      t = (lo + hi) * 0.5;
    }
    return sampleY(t);
  };
}

export const EASING = Object.freeze({
  // Signature Linear / Vercel fast deceleration curve: cubic-bezier(0.22, 1, 0.36, 1)
  studioOut: createCubicBezier(0.22, 1, 0.36, 1),
  // Snappy motion-design S-curve for whip-pans & transitions
  studioInOut: createCubicBezier(0.45, 0, 0.15, 1),
  // Crisp exit acceleration
  studioIn: createCubicBezier(0.55, 0, 1, 0.45),
  // Subtle micro-overshoot for badges & ripples
  subtleBack: createCubicBezier(0.22, 1.15, 0.36, 1),
});

/**
 * Critically damped spring physics (snappier motion-design default: stiffness 240, damping 24).
 */
export function spring({
  frame,
  fps = PROMO_FPS,
  delay = 0,
  stiffness = 240,
  damping = 24,
  mass = 1,
}) {
  const lf = (Number(frame) || 0) - (Number(delay) || 0);
  if (lf <= 0) return 0;

  const t = lf / Math.max(1, Number(fps) || PROMO_FPS);
  const k = Math.max(1, stiffness);
  const m = Math.max(0.05, mass);
  const c = Math.max(0.1, damping);
  const w0 = Math.sqrt(k / m);
  const zeta = c / (2 * Math.sqrt(k * m));

  let val;
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    const env = Math.exp(-zeta * w0 * t);
    val = 1 - env * (Math.cos(wd * t) + ((zeta * w0) / wd) * Math.sin(wd * t));
  } else if (Math.abs(zeta - 1) < 1e-4) {
    val = 1 - Math.exp(-w0 * t) * (1 + w0 * t);
  } else {
    const r1 = -w0 * (zeta - Math.sqrt(zeta * zeta - 1));
    const r2 = -w0 * (zeta + Math.sqrt(zeta * zeta - 1));
    val = 1 - (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r2 - r1);
  }

  if (Math.abs(1 - val) < 0.0005 && t > 0.35) return 1;
  return Number(val.toFixed(5));
}

export function interpolate(frame, inputRange, outputRange, easing = EASING.studioOut) {
  if (!Array.isArray(inputRange) || !Array.isArray(outputRange) || inputRange.length < 2) {
    return Number(outputRange?.[0]) || 0;
  }
  const n = Math.min(inputRange.length, outputRange.length);
  const f = Number(frame) || 0;
  if (f <= inputRange[0]) return outputRange[0];
  if (f >= inputRange[n - 1]) return outputRange[n - 1];

  const easeFn = typeof easing === "function" ? easing : EASING.studioOut;
  for (let i = 0; i < n - 1; i += 1) {
    const start = inputRange[i];
    const end = inputRange[i + 1];
    if (f >= start && f <= end) {
      const span = end - start;
      const rawT = span === 0 ? 1 : (f - start) / span;
      const eased = easeFn(clamp(rawT, 0, 1));
      return outputRange[i] + eased * (outputRange[i + 1] - outputRange[i]);
    }
  }
  return outputRange[n - 1];
}

export function sampleCursorArc(rawT, p0, p1, bend = 0.14) {
  const t = EASING.studioInOut(clamp(rawT, 0, 1));
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dist = Math.hypot(dx, dy);
  const nx = dist > 0.001 ? -dy / dist : 0;
  const ny = dist > 0.001 ? dx / dist : 0;
  const offset = dist * bend;
  const cx = (p0.x + p1.x) * 0.5 + nx * offset;
  const cy = (p0.y + p1.y) * 0.5 + ny * offset;

  const inv = 1 - t;
  const x = inv * inv * p0.x + 2 * inv * t * cx + t * t * p1.x;
  const y = inv * inv * p0.y + 2 * inv * t * cy + t * t * p1.y;

  const vx = 2 * inv * (cx - p0.x) + 2 * t * (p1.x - cx);
  const vy = 2 * inv * (cy - p0.y) + 2 * t * (p1.y - cy);
  const tiltDeg = clamp(vx * 0.012, -8, 8);

  return {
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    vx: Number(vx.toFixed(2)),
    vy: Number(vy.toFixed(2)),
    tiltDeg: Number(tiltDeg.toFixed(2)),
  };
}

export function resolveBeat(frame) {
  const f = clamp(Math.round(Number(frame) || 0), 0, PROMO_TOTAL_FRAMES - 1);
  let idx = PROMO_BEATS.length - 1;
  for (let i = 0; i < PROMO_BEATS.length; i += 1) {
    const b = PROMO_BEATS[i];
    if (f >= b.from && f < b.from + b.duration) {
      idx = i;
      break;
    }
  }
  const beat = PROMO_BEATS[idx];
  const localFrame = clamp(f - beat.from, 0, Math.max(0, beat.duration - 1));
  const progress = beat.duration > 1 ? localFrame / (beat.duration - 1) : 1;

  return {
    index: idx,
    beat,
    frame: f,
    localFrame,
    progress: Number(progress.toFixed(5)),
  };
}

/**
 * Kinetic 3D whip-settle stage impulses on beat transitions so the browser window
 * itself conveys crisp motion-design energy without EVER cropping the UI inside!
 */
const STAGE_IMPULSES = Object.freeze([
  { f: 168, dx: 0, dy: 16, ry: -1.6, rx: 1.2, dip: 0.024 },   // Beat 01 enter
  { f: 360, dx: 24, dy: 0, ry: -2.1, rx: 0.7, dip: 0.028 },   // Beat 02 CSS enter
  { f: 472, dx: 0, dy: 18, ry: 1.4, rx: -1.1, dip: 0.022 },   // Beat 02 -> Optical Ruler
  { f: 576, dx: -24, dy: 0, ry: 2.1, rx: 0.7, dip: 0.028 },   // Beat 03 Repro enter
  { f: 684, dx: 0, dy: 18, ry: -1.5, rx: 1.0, dip: 0.022 },   // Beat 03 -> A11y Fix
  { f: 792, dx: 24, dy: 0, ry: -2.0, rx: 0.7, dip: 0.028 },   // Beat 04 Draw enter
  { f: 874, dx: -18, dy: 0, ry: 1.5, rx: -0.6, dip: 0.02 },   // Beat 04 -> Figma Wipe
  { f: 946, dx: 0, dy: -16, ry: -1.3, rx: 1.0, dip: 0.022 },  // Beat 04 -> Dark Mode
  { f: 1008, dx: -22, dy: 0, ry: 1.9, rx: 0.8, dip: 0.028 },  // Beat 05 Handoff enter
  { f: 1062, dx: 14, dy: 0, ry: -1.2, rx: 0.5, dip: 0.018 },  // Beat 05 Drawer reveal
]);

export function resolveStageMotion(frame) {
  const f = clamp(Math.round(Number(frame) || 0), 0, PROMO_TOTAL_FRAMES - 1);
  let tx = 0;
  let ty = 0;
  let rx = 0;
  let ry = 0;
  let scale = 1;
  let rimPulse = 0;

  for (const imp of STAGE_IMPULSES) {
    const dt = f - imp.f;
    if (dt >= 0 && dt <= 24) {
      const s = spring({ frame: dt, stiffness: 250, damping: 23 });
      const env = Math.max(0, 1 - s);
      tx += imp.dx * env;
      ty += imp.dy * env;
      rx += imp.rx * env;
      ry += imp.ry * env;
      // Brief tactile compression dip peaking right after transition, springing back to 1.0
      const dipCurve = Math.sin(clamp(dt / 14, 0, 1) * Math.PI);
      scale -= imp.dip * dipCurve;
      rimPulse = Math.max(rimPulse, env);
    }
  }

  return {
    tx: Number(tx.toFixed(2)),
    ty: Number(ty.toFixed(2)),
    rotateX: Number(clamp(rx, -2.5, 2.5).toFixed(3)),
    rotateY: Number(clamp(ry, -2.5, 2.5).toFixed(3)),
    scale: Number(clamp(scale, 0.94, 1.02).toFixed(4)),
    rimPulse: Number(clamp(rimPulse, 0, 1).toFixed(4)),
  };
}

export function resolveBackdropState(frame) {
  const f = clamp(Math.round(Number(frame) || 0), 0, PROMO_TOTAL_FRAMES - 1);
  // Subtle slow-breathing radial crimson ambient glow (6%..10% opacity)
  const breath = 0.08 + Math.sin((f / PROMO_FPS) * 0.95) * 0.02;

  let stageOpacity = 0;
  let stageScale = 0.93;
  let stageClipInsetPct = 4;

  if (f >= 156 && f < 168) {
    // 0:02.6 - 0:02.8: Crisp elastic zoom-in reveal into full-frame StudioStage
    const s = spring({ frame: f - 156, stiffness: 280, damping: 24 });
    stageOpacity = clamp(interpolate(f, [156, 163], [0, 1], EASING.studioOut), 0, 1);
    stageScale = 0.93 + s * 0.07;
    stageClipInsetPct = Math.max(0, (1 - s) * 3.5);
  } else if (f >= 168 && f < 1236) {
    stageOpacity = 1;
    stageScale = 1;
    stageClipInsetPct = 0;
  } else if (f >= 1236 && f < 1256) {
    // Snappy 3D collapse back to dark obsidian canvas for Act 4 End Card
    const out = interpolate(f, [1236, 1254], [0, 1], EASING.studioInOut);
    stageOpacity = 1 - out;
    stageScale = 1 - out * 0.07;
    stageClipInsetPct = out * 4;
  }

  return {
    glowOpacity: Number(clamp(breath, 0.06, 0.1).toFixed(4)),
    stageOpacity: Number(clamp(stageOpacity, 0, 1).toFixed(4)),
    stageScale: Number(stageScale.toFixed(4)),
    stageClipInsetPct: Number(stageClipInsetPct.toFixed(2)),
  };
}

export function resolveCaptionState(frame) {
  const { beat, localFrame, progress } = resolveBeat(frame);
  if (!beat.pill) {
    return {
      visible: false,
      opacity: 0,
      translateY: 8,
      blurPx: 4,
      pill: "",
      kicker: "",
      headline: "",
      progress: 0,
      badge: null,
    };
  }

  const enterT = spring({ frame: localFrame, delay: 1, stiffness: 250, damping: 24 });
  const exitFrames = 9;
  const rem = beat.duration - 1 - localFrame;
  const exitT = interpolate(rem, [0, exitFrames], [0, 1], EASING.studioOut);

  const opacity = clamp(Math.min(enterT, exitT), 0, 1);
  const translateY = (1 - clamp(enterT, 0, 1)) * 8;
  const blurPx = (1 - clamp(enterT, 0, 1)) * 4;

  let badge = null;
  const mb = beat.metricBadge;
  if (mb && localFrame >= mb.from && localFrame <= mb.to) {
    if (Array.isArray(mb.phases)) {
      const phase = mb.phases.find((p) => localFrame >= p.from && localFrame <= p.to);
      if (phase) {
        const pAge = localFrame - phase.from;
        const pRem = phase.to - localFrame;
        const pIn = spring({ frame: pAge, stiffness: 260, damping: 24 });
        const pOut = pRem < 6 ? interpolate(pRem, [0, 6], [0, 1], EASING.studioOut) : 1;
        badge = {
          label: phase.label,
          accent: phase.accent || "crimson",
          opacity: Number(clamp(Math.min(pIn, pOut, exitT), 0, 1).toFixed(4)),
          translateY: Number(((1 - clamp(pIn, 0, 1)) * 6).toFixed(2)),
        };
      }
    } else {
      const age = localFrame - mb.from;
      const bRem = mb.to - localFrame;
      const bIn = spring({ frame: age, stiffness: 260, damping: 24 });
      const bOut = bRem < 7 ? interpolate(bRem, [0, 7], [0, 1], EASING.studioOut) : 1;
      badge = {
        label: mb.label,
        accent: mb.accent || "crimson",
        opacity: Number(clamp(Math.min(bIn, bOut, exitT), 0, 1).toFixed(4)),
        translateY: Number(((1 - clamp(bIn, 0, 1)) * 6).toFixed(2)),
      };
    }
  }

  return {
    visible: opacity > 0.01,
    opacity: Number(opacity.toFixed(4)),
    translateY: Number(translateY.toFixed(2)),
    blurPx: Number(blurPx.toFixed(2)),
    pill: beat.pill,
    kicker: beat.kicker,
    headline: beat.headline,
    progress: Number(clamp(progress, 0, 1).toFixed(4)),
    badge,
  };
}

// PURE ZERO-CROP full-frame camera choreography!
// The enlarged 1632x954 StudioStage (88.3% height, baseScale 1.275) makes every card,
// popover, workbench, ruler, toolbar, and drawer crisp at 1.00x with literally 0% UI cropping,
// while resolveStageMotion() drives tactile 3D kinetic whip-settle motion on every beat transition.
const CAMERA_KEYFRAMES = [
  // Reveal -> Beat 01 (Source Map): pure 1.00x full-frame UpgradeButton.tsx:42 + popover (0% crop)
  { f: 156, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0 },
  { f: 204, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0 },
  { f: 224, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0.05 },
  { f: 344, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0.05 },
  { f: 359, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0 },

  // Beat 02 (Live CSS & Ruler): pure 1.00x full-frame PlanCard + Style Workbench & full 3-tile 46px Optical Ruler
  { f: 388, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0.04 },
  { f: 468, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0.04 },
  { f: 492, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0 },
  { f: 514, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0.06 },
  { f: 564, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0.06 },
  { f: 575, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0 },

  // Beat 03 (Repro 422 & A11y): pure 1.00x full-frame HTTP 422 trace card & Low-Contrast + Audit drawer
  { f: 604, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0.05 },
  { f: 678, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0.05 },
  { f: 702, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0 },
  { f: 724, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0.05 },
  { f: 782, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0.05 },
  { f: 791, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0 },

  // Beat 04 (Draw + Redact, Figma Split-Wipe, Dark Mode + 200%): pure 1.00x full-frame (toolbar & step notes 100% intact)
  { f: 816, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0.05 },
  { f: 868, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0.05 },
  { f: 888, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0.04 },
  { f: 942, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0.04 },
  { f: 958, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0 },
  { f: 1007, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0 },

  // Act 3 Climax / Beat 05 (Agent Handoff): pure 1.00x full-frame hero + full Agent Handoff Stream drawer (0% crop)
  { f: 1052, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0 },
  { f: 1080, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0.06 },
  { f: 1220, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0.06 },
  { f: 1235, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0.03 },
  { f: 1439, scale: 1.0, fx: 640, fy: 360, rx: 0, ry: 0, spot: 0 },
];

export function resolveCameraState(frame) {
  const f = clamp(Math.round(Number(frame) || 0), 0, PROMO_TOTAL_FRAMES - 1);

  let prev = CAMERA_KEYFRAMES[0];
  let next = CAMERA_KEYFRAMES[CAMERA_KEYFRAMES.length - 1];
  for (let i = 0; i < CAMERA_KEYFRAMES.length - 1; i += 1) {
    if (f >= CAMERA_KEYFRAMES[i].f && f <= CAMERA_KEYFRAMES[i + 1].f) {
      prev = CAMERA_KEYFRAMES[i];
      next = CAMERA_KEYFRAMES[i + 1];
      break;
    }
  }

  const span = Math.max(1, next.f - prev.f);
  const rawT = f <= prev.f ? 0 : f >= next.f ? 1 : (f - prev.f) / span;
  const t = EASING.studioInOut(rawT);

  const scale = prev.scale + (next.scale - prev.scale) * t;
  const fx = prev.fx + (next.fx - prev.fx) * t;
  const fy = prev.fy + (next.fy - prev.fy) * t;
  const rotateX = clamp(prev.rx + (next.rx - prev.rx) * t, -2.5, 2.5);
  const rotateY = clamp(prev.ry + (next.ry - prev.ry) * t, -2.5, 2.5);
  const spotlightDim = clamp(prev.spot + (next.spot - prev.spot) * t, 0, 0.14);

  const rawTxIframe = (STAGE_GEOMETRY.iframeWidth * 0.5 - fx) * scale;
  const rawTyIframe = (STAGE_GEOMETRY.iframeHeight * 0.5 - fy) * scale;

  const maxTxIframe = Math.max(0, (scale - 1) * STAGE_GEOMETRY.iframeWidth * 0.5);
  const maxTyIframe = Math.max(0, (scale - 1) * STAGE_GEOMETRY.iframeHeight * 0.5);

  const txIframe = clamp(rawTxIframe, -maxTxIframe, maxTxIframe);
  const tyIframe = clamp(rawTyIframe, -maxTyIframe, maxTyIframe);

  const txPx = txIframe * STAGE_GEOMETRY.baseScale;
  const tyPx = tyIframe * STAGE_GEOMETRY.baseScale;

  const spotXPct = clamp(50 + ((fx - 640) * scale + txIframe) / STAGE_GEOMETRY.iframeWidth * 100, 12, 88);
  const spotYPct = clamp(50 + ((fy - 360) * scale + tyIframe) / STAGE_GEOMETRY.iframeHeight * 100, 14, 86);

  return {
    scale: Number(scale.toFixed(4)),
    tx: Number(txPx.toFixed(2)),
    ty: Number(tyPx.toFixed(2)),
    txIframe: Number(txIframe.toFixed(2)),
    tyIframe: Number(tyIframe.toFixed(2)),
    fx: Number(fx.toFixed(1)),
    fy: Number(fy.toFixed(1)),
    rotateX: Number(rotateX.toFixed(3)),
    rotateY: Number(rotateY.toFixed(3)),
    spotlightDim: Number(spotlightDim.toFixed(4)),
    spotXPct: Number(spotXPct.toFixed(1)),
    spotYPct: Number(spotYPct.toFixed(1)),
  };
}

/**
 * Tight, kinetic 128 BPM sound cues locked to every 24.0s motion beat.
 */
export const SOUND_CUES = Object.freeze([
  // Act 1 -> Stage reveal
  { frame: 84, type: "whoosh", gain: 0.42 },
  { frame: 156, type: "whoosh", gain: 0.62 },

  // Beat 01: Source Map
  { frame: 182, type: "click", gain: 0.72 },
  { frame: 202, type: "click", gain: 0.9 },
  { frame: 320, type: "click", gain: 0.8 },

  // Beat 02: Style Workbench scrub ticks + Optical Ruler whip
  { frame: 360, type: "whoosh", gain: 0.5 },
  { frame: 374, type: "click", gain: 0.72 },
  { frame: 390, type: "click", gain: 0.78 },
  { frame: 404, type: "scrubTick", gain: 0.48 },
  { frame: 412, type: "scrubTick", gain: 0.52 },
  { frame: 420, type: "scrubTick", gain: 0.56 },
  { frame: 428, type: "scrubTick", gain: 0.6 },
  { frame: 436, type: "scrubTick", gain: 0.64 },
  { frame: 444, type: "scrubTick", gain: 0.68 },
  { frame: 468, type: "click", gain: 0.76 },
  { frame: 472, type: "whoosh", gain: 0.52 },
  { frame: 504, type: "click", gain: 0.78 },

  // Beat 03: Repro 422 + A11y Fix chime
  { frame: 576, type: "whoosh", gain: 0.5 },
  { frame: 590, type: "click", gain: 0.72 },
  { frame: 606, type: "click", gain: 0.88 },
  { frame: 626, type: "click", gain: 0.78 },
  { frame: 684, type: "whoosh", gain: 0.48 },
  { frame: 702, type: "click", gain: 0.75 },
  { frame: 726, type: "click", gain: 0.88 },
  { frame: 729, type: "chime", gain: 0.88 },

  // Beat 04: Vector arrow + redact, Figma split-wipe, Dark Mode
  { frame: 792, type: "whoosh", gain: 0.5 },
  { frame: 804, type: "click", gain: 0.74 },
  { frame: 816, type: "click", gain: 0.78 },
  { frame: 840, type: "click", gain: 0.78 },
  { frame: 874, type: "whoosh", gain: 0.56 },
  { frame: 912, type: "whoosh", gain: 0.42 },
  { frame: 946, type: "whoosh", gain: 0.46 },
  { frame: 970, type: "click", gain: 0.8 },

  // Beat 05: Magnetic dock snap + Agent Handoff climax
  { frame: 1008, type: "whoosh", gain: 0.55 },
  { frame: 1046, type: "click", gain: 0.74 },
  { frame: 1062, type: "whoosh", gain: 0.58 },
  { frame: 1182, type: "click", gain: 0.92 },
  { frame: 1186, type: "sendChime", gain: 0.96 },

  // Act 4: End Card collapse + CLI copy checkmark
  { frame: 1236, type: "whoosh", gain: 0.52 },
  { frame: 1344, type: "chime", gain: 0.7 },
]);

export function formatTimecode(frame, fps = PROMO_FPS) {
  const safeFps = Math.max(1, Number(fps) || PROMO_FPS);
  const totalSecs = Math.max(0, (Number(frame) || 0) / safeFps);
  const mins = Math.floor(totalSecs / 60);
  const secs = totalSecs - mins * 60;
  return `${String(mins).padStart(2, "0")}:${secs.toFixed(1).padStart(4, "0")}`;
}
