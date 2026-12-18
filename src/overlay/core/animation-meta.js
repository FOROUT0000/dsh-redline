/**
 * Lightweight core metadata helpers for the Web Animations Inspector & Slow-Motion Studio.
 * Shipped in CORE_MODULES so the dock ribbon, composer, and pin serializer stay tiny
 * while the full Web Animations controller and floating studio UI lazy-load in the `motion` chunk.
 */

export const ANIMATION_SPEED_PRESETS = Object.freeze([1, 0.5, 0.25, 0.1]);
export const FRAME_STEP_MS = 1000 / 60;

const VALID_KINDS = new Set(["css-animation", "css-transition", "waapi", "timeline"]);

function clipStr(value, maxLen) {
  if (typeof value !== "string") return "";
  const cleaned = value.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
  return cleaned.length > maxLen ? `${cleaned.slice(0, Math.max(0, maxLen - 1))}…` : cleaned;
}

function finiteNum(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function formatPlaybackRate(rate) {
  const n = Number(rate);
  if (!Number.isFinite(n) || n <= 0) return "1×";
  if (Math.abs(n - 1) < 0.005) return "1×";
  if (Math.abs(n - 0.5) < 0.005) return "0.5×";
  if (Math.abs(n - 0.25) < 0.005) return "0.25×";
  if (Math.abs(n - 0.1) < 0.005) return "0.1×";
  return `${Number(n.toFixed(2))}×`;
}

export function formatTimeMs(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return "0ms";
  if (n >= 10000) return `${(n / 1000).toFixed(1)}s`;
  return `${Math.round(n)}ms`;
}

export function sanitizeAnimationFrame(raw) {
  if (!raw || typeof raw !== "object") return null;
  const kind = VALID_KINDS.has(raw.kind) ? raw.kind : "timeline";
  const name = clipStr(raw.name, 120);
  const selector = clipStr(raw.selector, 400);
  const label = clipStr(raw.label, 120);
  const playState = clipStr(raw.playState, 24) || (raw.frozen ? "paused" : "running");
  const playbackRate = Math.max(0.01, Math.min(10, Number(finiteNum(raw.playbackRate, 1).toFixed(3))));
  const currentTimeMs = Math.max(0, Math.round(finiteNum(raw.currentTimeMs, 0) * 10) / 10);
  const durationMs = Math.max(0, Math.round(finiteNum(raw.durationMs, 0) * 10) / 10);
  const delayMs = Math.round(finiteNum(raw.delayMs, 0) * 10) / 10;
  const progressPct = Math.max(0, Math.min(100, Math.round(finiteNum(raw.progressPct, 0))));
  const iterations =
    raw.iterations === "infinite" || raw.iterations === Infinity
      ? "infinite"
      : Math.max(0, Math.round(finiteNum(raw.iterations, 1) * 100) / 100);
  const easing = clipStr(raw.easing, 96);
  const properties = Array.isArray(raw.properties)
    ? raw.properties.map((p) => clipStr(p, 48)).filter(Boolean).slice(0, 12)
    : [];
  const keyframes = Array.isArray(raw.keyframes)
    ? raw.keyframes.map((k) => clipStr(k, 160)).filter(Boolean).slice(0, 6)
    : [];
  const frozen = raw.frozen === true || playState === "paused";
  const trackedCount = Math.max(0, Math.round(finiteNum(raw.trackedCount, 0)));

  let computedAtFrame = null;
  if (raw.computedAtFrame && typeof raw.computedAtFrame === "object") {
    const c = raw.computedAtFrame;
    const snap = {};
    if (typeof c.transform === "string" && c.transform && c.transform !== "none") {
      snap.transform = clipStr(c.transform, 160);
    }
    if (typeof c.opacity === "string" && c.opacity) {
      snap.opacity = clipStr(c.opacity, 24);
    }
    if (typeof c.visibility === "string" && c.visibility && c.visibility !== "visible") {
      snap.visibility = clipStr(c.visibility, 24);
    }
    if (typeof c.clipPath === "string" && c.clipPath && c.clipPath !== "none") {
      snap.clipPath = clipStr(c.clipPath, 120);
    }
    if (typeof c.filter === "string" && c.filter && c.filter !== "none") {
      snap.filter = clipStr(c.filter, 120);
    }
    if (c.rect && typeof c.rect === "object") {
      const w = Math.round(finiteNum(c.rect.width, 0));
      const h = Math.round(finiteNum(c.rect.height, 0));
      if (w > 0 || h > 0) {
        snap.rect = {
          x: Math.round(finiteNum(c.rect.x, 0)),
          y: Math.round(finiteNum(c.rect.y, 0)),
          width: w,
          height: h,
        };
      }
    }
    if (Object.keys(snap).length > 0) computedAtFrame = snap;
  }

  if (!name && !selector && !frozen && playbackRate === 1 && trackedCount === 0) return null;

  const out = {
    name: name || (kind === "timeline" ? "document.getAnimations()" : "animation"),
    kind,
    playState,
    playbackRate,
    currentTimeMs,
    durationMs,
    progressPct,
    frozen,
  };
  if (delayMs !== 0) out.delayMs = delayMs;
  if (iterations !== 1) out.iterations = iterations;
  if (easing) out.easing = easing;
  if (selector) out.selector = selector;
  if (label) out.label = label;
  if (properties.length > 0) out.properties = properties;
  if (keyframes.length > 0) out.keyframes = keyframes;
  if (computedAtFrame) out.computedAtFrame = computedAtFrame;
  if (trackedCount > 0) out.trackedCount = trackedCount;
  return out;
}

export function serializeAnimationFrameForTransport(ctx) {
  return sanitizeAnimationFrame(ctx);
}

export function formatAnimationFrameSummary(ctx) {
  const clean = sanitizeAnimationFrame(ctx);
  if (!clean) return "";
  const parts = [];
  parts.push(clean.name);
  if (clean.durationMs > 0) {
    parts.push(`${formatTimeMs(clean.currentTimeMs)} / ${formatTimeMs(clean.durationMs)} (${clean.progressPct}%)`);
  } else if (clean.currentTimeMs > 0) {
    parts.push(formatTimeMs(clean.currentTimeMs));
  }
  parts.push(formatPlaybackRate(clean.playbackRate));
  parts.push(clean.frozen ? "paused" : clean.playState);
  return parts.join(" · ");
}
