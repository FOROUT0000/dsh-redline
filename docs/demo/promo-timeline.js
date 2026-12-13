// SPDX-License-Identifier: MIT
// Deterministic 30 FPS commercial motion timeline, camera choreography, radial spotlight focus,
// drafting curtain transitions, and Bezier pointer engine for the dsh-redline product launch reel.

export const PROMO_FPS = 30;
export const PROMO_WIDTH = 1280;
export const PROMO_HEIGHT = 720;

export const PROMO_CHAPTERS = [
  {
    id: "intro",
    index: 0,
    num: "01",
    shortLabel: "01 Intro",
    kicker: "REDLINE ATELIER · DEEPSEEK HARNESS",
    title: "Point at any element. Your agent fixes the code.",
    transitionWord: "",
    keycap: "",
    from: 0,
    duration: 90,
    callout: null,
  },
  {
    id: "pin",
    index: 1,
    num: "02",
    shortLabel: "02 Pin & Source",
    kicker: "DIRECT SOURCE MAP",
    title: "Pin any live DOM node. Map the exact React, Vue or Svelte file.",
    transitionWord: "DIRECT SOURCE MAP",
    keycap: "C",
    from: 90,
    duration: 135,
    callout: {
      from: 52,
      to: 108,
      tag: "REACT FIBER",
      text: "UpgradeButton.tsx:42 mapped live",
      pos: "top-right",
    },
  },
  {
    id: "style",
    index: 2,
    num: "03",
    shortLabel: "03 Style Studio",
    kicker: "LIVE STYLE WORKBENCH",
    title: "Scrub live padding, force :hover & capture exact CSS diffs.",
    transitionWord: "STYLE WORKBENCH",
    keycap: "V",
    from: 225,
    duration: 140,
    callout: {
      from: 58,
      to: 112,
      tag: "BOX-MODEL SCRUB",
      text: "Live CSS before → after diff",
      pos: "bottom-right",
    },
  },
  {
    id: "ruler-group",
    index: 3,
    num: "04",
    shortLabel: "04 Ruler & Group",
    kicker: "OPTICAL RULER & GROUPING",
    title: "Measure pixel gaps with Alt. Bundle targets into one note.",
    transitionWord: "OPTICAL RULER",
    keycap: "R · G",
    from: 365,
    duration: 115,
    callout: {
      from: 38,
      to: 70,
      tag: "ALT MEASURE",
      text: "Exact pixel distance guides",
      pos: "top-right",
    },
  },
  {
    id: "repro",
    index: 4,
    num: "05",
    shortLabel: "05 Bug Repro",
    kicker: "MICRO-REPRO RECORDER",
    title: "Record clicks, console errors & HTTP 422 races straight into a pin.",
    transitionWord: "MICRO-REPRO TRACE",
    keycap: "B",
    from: 480,
    duration: 135,
    callout: {
      from: 86,
      to: 126,
      tag: "TRACE ATTACHED",
      text: "Frames + HTTP 422 log bundled",
      pos: "top-right",
    },
  },
  {
    id: "audit",
    index: 5,
    num: "06",
    shortLabel: "06 A11y Audit",
    kicker: "LIVE A11Y & WCAG AUDIT",
    title: "Detect low contrast & overflow. Repair and pin in one click.",
    transitionWord: "LIVE A11Y FIX",
    keycap: "A",
    from: 615,
    duration: 120,
    callout: {
      from: 80,
      to: 116,
      tag: "WCAG AA REPAIRED",
      text: "1.9:1 → 4.54:1 fixed & pinned live",
      pos: "bottom-left",
    },
  },
  {
    id: "draw",
    index: 6,
    num: "07",
    shortLabel: "07 Draw Studio",
    kicker: "VECTOR DRAW & REDACT",
    title: "Bend 3-point callout arrows. Blur live secrets with Mosaic.",
    transitionWord: "DRAW & REDACT",
    keycap: "D",
    from: 735,
    duration: 135,
    callout: {
      from: 98,
      to: 129,
      tag: "PRIVACY REDACT",
      text: "API token pixelated on canvas",
      pos: "top-left-clear",
    },
  },
  {
    id: "spec-sim",
    index: 7,
    num: "08",
    shortLabel: "08 Spec & WCAG Sim",
    kicker: "FIGMA WIPE & STATES SIMULATOR",
    title: "Split-wipe Figma specs. Preview Dark Mode & WCAG 200% reflow.",
    transitionWord: "FIGMA & WCAG SIM",
    keycap: "O · S",
    from: 870,
    duration: 140,
    callout: {
      from: 108,
      to: 136,
      tag: "LIVE REFLOW CHECK",
      text: "Dark Mode + 150% Zoom overflow caught",
      pos: "top-right",
    },
  },
  {
    id: "dock-handoff",
    index: 8,
    num: "09",
    shortLabel: "09 Dock & Handoff",
    kicker: "MAGNETIC DOCK & AGENT HANDOFF",
    title: "Snap the dock to any edge. Ship patch-ready context to your agent.",
    transitionWord: "AGENT HANDOFF",
    keycap: "L",
    from: 1010,
    duration: 105,
    callout: {
      from: 24,
      to: 58,
      tag: "6-SLOT MAGNETIC",
      text: "Snap toolbar to any viewport anchor",
      pos: "bottom-right",
    },
  },
  {
    id: "outro",
    index: 9,
    num: "10",
    shortLabel: "10 Install",
    kicker: "ZERO DEPENDENCIES · OPEN SOURCE",
    title: "Ship pixel-accurate fixes on the first turn.",
    transitionWord: "",
    keycap: "",
    from: 1115,
    duration: 85,
    callout: null,
  },
];

export const PROMO_TOTAL_FRAMES = PROMO_CHAPTERS.reduce(
  (acc, ch) => Math.max(acc, ch.from + ch.duration),
  0
);

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export const EASING = {
  linear: (t) => clamp(t, 0, 1),
  easeOutCubic: (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3),
  easeOutQuart: (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 4),
  easeOutExpo: (t) => {
    const x = clamp(t, 0, 1);
    return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
  },
  easeInOutCubic: (t) => {
    const x = clamp(t, 0, 1);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  },
  easeInOutQuint: (t) => {
    const x = clamp(t, 0, 1);
    return x < 0.5 ? 16 * x * x * x * x * x : 1 - Math.pow(-2 * x + 2, 5) / 2;
  },
  easeOutBack: (t) => {
    const x = clamp(t, 0, 1);
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  },
};

export function interpolate(frame, inputRange, outputRange, easing = EASING.linear) {
  if (!Array.isArray(inputRange) || !Array.isArray(outputRange) || inputRange.length < 2) {
    return Number(outputRange?.[0]) || 0;
  }
  const n = Math.min(inputRange.length, outputRange.length);
  const f = Number(frame) || 0;
  if (f <= inputRange[0]) return outputRange[0];
  if (f >= inputRange[n - 1]) return outputRange[n - 1];

  const easeFn = typeof easing === "function" ? easing : EASING.linear;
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

export function spring({
  frame,
  fps = PROMO_FPS,
  delay = 0,
  damping = 16,
  stiffness = 175,
  mass = 1,
}) {
  const lf = (Number(frame) || 0) - (Number(delay) || 0);
  if (lf <= 0) return 0;

  const t = lf / Math.max(1, Number(fps) || PROMO_FPS);
  const w0 = Math.sqrt(Math.max(1, stiffness) / Math.max(0.05, mass));
  const zeta = Math.max(0.1, damping) / (2 * Math.sqrt(Math.max(1, stiffness) * Math.max(0.05, mass)));

  let val;
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    const env = Math.exp(-zeta * w0 * t);
    val = 1 - env * (Math.cos(wd * t) + ((zeta * w0) / wd) * Math.sin(wd * t));
  } else {
    val = 1 - Math.exp(-w0 * t) * (1 + w0 * t);
  }
  if (Math.abs(1 - val) < 0.001 && t > 0.35) return 1;
  return Number(val.toFixed(4));
}

/**
 * Sample a human-like curved quadratic Bezier pointer movement between p0 and p1.
 * Returns viewport coordinates plus motion velocity & subtle cursor bank angle.
 */
export function sampleCursorArc(rawT, p0, p1, bend = 0.16) {
  const t = EASING.easeInOutCubic(clamp(rawT, 0, 1));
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
  const tiltDeg = clamp(vx * 0.018, -10, 10);

  return {
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    vx: Number(vx.toFixed(2)),
    vy: Number(vy.toFixed(2)),
    tiltDeg: Number(tiltDeg.toFixed(2)),
  };
}

export function resolvePromoChapter(frame) {
  const f = clamp(Math.round(Number(frame) || 0), 0, PROMO_TOTAL_FRAMES - 1);
  let idx = PROMO_CHAPTERS.length - 1;
  for (let i = 0; i < PROMO_CHAPTERS.length; i += 1) {
    const ch = PROMO_CHAPTERS[i];
    if (f >= ch.from && f < ch.from + ch.duration) {
      idx = i;
      break;
    }
  }
  const chapter = PROMO_CHAPTERS[idx];
  const localFrame = clamp(f - chapter.from, 0, Math.max(0, chapter.duration - 1));
  const progress = chapter.duration > 1 ? localFrame / (chapter.duration - 1) : 1;
  const enter = interpolate(localFrame, [0, 14], [0, 1], EASING.easeOutCubic);
  const exit =
    idx === PROMO_CHAPTERS.length - 1
      ? 1
      : interpolate(localFrame, [Math.max(1, chapter.duration - 12), chapter.duration - 1], [1, 0], EASING.easeInOutCubic);

  return {
    index: idx,
    chapter,
    frame: f,
    localFrame,
    progress,
    enter,
    exit,
  };
}

/**
 * Commercial drafting-curtain transition between feature chapters (ch 02 → ch 09).
 * Sweeps cleanly across the 14 frames straddling each chapter cut (-5 .. +9),
 * masking scroll repositions while flashing a bold vermilion-edged chapter title beat.
 */
export function resolveTransitionState(frame) {
  const f = clamp(Math.round(Number(frame) || 0), 0, PROMO_TOTAL_FRAMES - 1);
  for (let i = 2; i <= PROMO_CHAPTERS.length - 2; i += 1) {
    const ch = PROMO_CHAPTERS[i];
    const rel = f - ch.from; // -5..+9
    if (rel >= -5 && rel <= 9) {
      const t = (rel + 5) / 14; // 0 -> 1
      // Wipe sweeps in from left (-100% -> 0%) then exits right (0% -> +100%)
      const xPct =
        rel <= 0
          ? interpolate(rel, [-5, 0], [-104, 0], EASING.easeOutExpo)
          : interpolate(rel, [0, 9], [0, 104], EASING.easeInOutCubic);
      const wordOpacity =
        rel <= 0
          ? interpolate(rel, [-4, -1], [0, 1], EASING.easeOutCubic)
          : interpolate(rel, [2, 7], [1, 0], EASING.easeOutCubic);
      return {
        active: true,
        progress: Number(clamp(t, 0, 1).toFixed(4)),
        xPct: Number(xPct.toFixed(2)),
        num: ch.num,
        word: ch.transitionWord || ch.kicker,
        wordOpacity: Number(clamp(wordOpacity, 0, 1).toFixed(3)),
      };
    }
  }
  return { active: false, progress: 0, xPct: -110, num: "", word: "", wordOpacity: 0 };
}

/**
 * Radial focus spotlight dimming the periphery softly around key product moments
 * so the viewer's eye locks instantaneously onto the active interaction.
 */
export function resolveSpotlightState(frame) {
  const { chapter, localFrame } = resolvePromoChapter(frame);
  let active = false;
  let xPct = 50;
  let yPct = 50;
  let radiusPx = 360;
  let dim = 0;

  if (chapter.id === "pin") {
    dim = interpolate(localFrame, [26, 40, 108, 124], [0, 0.24, 0.24, 0], EASING.easeInOutCubic);
    xPct = interpolate(localFrame, [26, 52], [28, 36], EASING.easeInOutCubic);
    yPct = interpolate(localFrame, [26, 52], [68, 56], EASING.easeInOutCubic);
    radiusPx = 330;
    active = dim > 0.01;
  } else if (chapter.id === "style") {
    dim = interpolate(localFrame, [44, 56, 98, 114], [0, 0.22, 0.22, 0], EASING.easeInOutCubic);
    xPct = 52;
    yPct = 46;
    radiusPx = 420;
    active = dim > 0.01;
  } else if (chapter.id === "ruler-group") {
    dim = interpolate(localFrame, [30, 42, 62, 74], [0, 0.22, 0.22, 0], EASING.easeInOutCubic);
    xPct = 48;
    yPct = 56;
    radiusPx = 360;
    active = dim > 0.01;
  } else if (chapter.id === "repro") {
    dim = interpolate(localFrame, [80, 92, 120, 132], [0, 0.22, 0.22, 0], EASING.easeInOutCubic);
    xPct = 42;
    yPct = 52;
    radiusPx = 380;
    active = dim > 0.01;
  } else if (chapter.id === "audit") {
    dim = interpolate(localFrame, [74, 84, 110, 119], [0, 0.24, 0.24, 0], EASING.easeInOutCubic);
    xPct = 34;
    yPct = 48;
    radiusPx = 340;
    active = dim > 0.01;
  } else if (chapter.id === "draw") {
    dim = interpolate(localFrame, [44, 58, 114, 126], [0, 0.22, 0.22, 0], EASING.easeInOutCubic);
    xPct = 28;
    yPct = 66;
    radiusPx = 340;
    active = dim > 0.01;
  } else if (chapter.id === "spec-sim") {
    dim = interpolate(localFrame, [38, 48, 74, 84], [0, 0.2, 0.2, 0], EASING.easeInOutCubic);
    xPct = 32;
    yPct = 54;
    radiusPx = 370;
    active = dim > 0.01;
  } else if (chapter.id === "dock-handoff") {
    dim = interpolate(localFrame, [20, 32, 52, 64], [0, 0.2, 0.2, 0], EASING.easeInOutCubic);
    xPct = 50;
    yPct = 14;
    radiusPx = 420;
    active = dim > 0.01;
  }

  return {
    active,
    xPct: Number(xPct.toFixed(1)),
    yPct: Number(yPct.toFixed(1)),
    radiusPx,
    dim: Number(clamp(dim, 0, 0.35).toFixed(3)),
  };
}

/**
 * Commercial camera rig keyframes for dynamic focus punch-ins while strictly keeping
 * all right-edge panels (Style Workbench, A11y Audit, Reference Panel, Handoff) unclipped.
 */
export function resolveCameraTransform(frame) {
  const { chapter, localFrame } = resolvePromoChapter(frame);
  let scale = 1;
  let tx = 0;
  let ty = 0;

  if (chapter.id === "intro") {
    scale = interpolate(localFrame, [66, 89], [1.1, 1], EASING.easeOutQuart);
  } else if (chapter.id === "pin") {
    scale = interpolate(localFrame, [0, 24, 46, 56, 114, 134], [1, 1.05, 1.12, 1.02, 1.02, 1.0], EASING.easeInOutCubic);
    tx = interpolate(localFrame, [0, 46, 56], [0, 68, 10], EASING.easeInOutCubic);
    ty = interpolate(localFrame, [0, 46, 56], [0, -28, -4], EASING.easeInOutCubic);
  } else if (chapter.id === "style") {
    scale = interpolate(localFrame, [0, 22, 32, 139], [1, 1.07, 1.0, 1.0], EASING.easeInOutCubic);
    tx = interpolate(localFrame, [0, 22, 32], [0, 36, 0], EASING.easeInOutCubic);
  } else if (chapter.id === "ruler-group") {
    scale = interpolate(localFrame, [0, 26, 60, 74, 114], [1, 1.09, 1.09, 1.03, 1.0], EASING.easeInOutCubic);
    ty = interpolate(localFrame, [0, 26, 60, 74], [0, -18, -18, 8], EASING.easeInOutCubic);
  } else if (chapter.id === "repro") {
    scale = interpolate(localFrame, [0, 22, 64, 82, 134], [1, 1.08, 1.08, 1.0, 1.0], EASING.easeInOutCubic);
    tx = interpolate(localFrame, [0, 22, 64, 82], [0, 44, 44, 0], EASING.easeInOutCubic);
  } else if (chapter.id === "audit") {
    scale = 1;
  } else if (chapter.id === "draw") {
    scale = interpolate(localFrame, [0, 28, 76, 114, 134], [1, 1.03, 1.04, 1.02, 1.0], EASING.easeInOutCubic);
    tx = interpolate(localFrame, [0, 28, 76, 114, 134], [0, 12, 16, 10, 0], EASING.easeInOutCubic);
    ty = interpolate(localFrame, [0, 28, 76, 114, 134], [0, -4, -6, -4, 0], EASING.easeInOutCubic);
  } else if (chapter.id === "spec-sim") {
    scale = 1;
  } else if (chapter.id === "dock-handoff") {
    scale = 1;
  } else if (chapter.id === "outro") {
    scale = interpolate(localFrame, [0, 24], [1, 1.06], EASING.easeInOutCubic);
  }

  const maxTx = ((scale - 1) * PROMO_WIDTH) * 0.48;
  const maxTy = ((scale - 1) * PROMO_HEIGHT) * 0.48;
  return {
    scale: Number(scale.toFixed(4)),
    tx: Number(clamp(tx, -maxTx, maxTx).toFixed(2)),
    ty: Number(clamp(ty, -maxTy, maxTy).toFixed(2)),
  };
}

export function formatPromoTimecode(frame, fps = PROMO_FPS) {
  const safeFps = Math.max(1, Number(fps) || PROMO_FPS);
  const totalSecs = Math.max(0, (Number(frame) || 0) / safeFps);
  const mins = Math.floor(totalSecs / 60);
  const secs = totalSecs - mins * 60;
  return `${String(mins).padStart(2, "0")}:${secs.toFixed(1).padStart(4, "0")}`;
}
