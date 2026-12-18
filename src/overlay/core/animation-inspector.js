/**
 * Web Animations API (WAAPI) Inspector & Slow-Motion Controller.
 * Uses `document.getAnimations({ subtree: true })` to discover, slow down (0.5× / 0.25× / 0.1×),
 * freeze/pause, scrub (`currentTime`), frame-step (`±16.67ms`), auto-catch fleeting tooltips/modals,
 * and build structured frozen-frame evidence for Redline pins and Agent Handoff.
 *
 * Strictly excludes all animations belonging to Redline's own overlay host (`isOverlayNode`).
 */

import {
  ANIMATION_SPEED_PRESETS,
  FRAME_STEP_MS,
  sanitizeAnimationFrame,
} from "./animation-meta.js";

const KEYFRAME_META_KEYS = new Set(["offset", "computedOffset", "easing", "composite"]);

let nextSyntheticAnimId = 1;
const animIdMap = new WeakMap();

function getStableAnimId(anim) {
  if (!anim || typeof anim !== "object") return `anim_${nextSyntheticAnimId++}`;
  let id = animIdMap.get(anim);
  if (!id) {
    id = `anim_${nextSyntheticAnimId++}`;
    animIdMap.set(anim, id);
  }
  return id;
}

export function normalizeNumericMs(value, fallback = 0) {
  if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
  if (value && typeof value === "object" && typeof value.value === "number") {
    return Number.isFinite(value.value) ? value.value : fallback;
  }
  if (typeof value === "string" && value !== "auto") {
    const n = Number.parseFloat(value);
    if (Number.isFinite(n)) return value.endsWith("s") && !value.endsWith("ms") ? n * 1000 : n;
  }
  return fallback;
}

export function computeIterationProgress(currentTimeMs, delayMs, durationMs, iterations) {
  const ct = Number.isFinite(currentTimeMs) ? currentTimeMs : 0;
  const delay = Number.isFinite(delayMs) ? delayMs : 0;
  const dur = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0;
  if (dur <= 0) return 0;
  const activeTime = Math.max(0, ct - delay);
  const isInf = iterations === Infinity || iterations === "infinite";
  if (isInf) {
    const cycle = activeTime % dur;
    // When paused right on an exact multiple > 0, show 100% only if explicitly at end; otherwise cycle/dur
    if (activeTime > 0 && cycle === 0) return 0;
    return Math.max(0, Math.min(1, cycle / dur));
  }
  const iters = Number.isFinite(Number(iterations)) && Number(iterations) > 0 ? Number(iterations) : 1;
  const activeTotal = dur * iters;
  if (activeTime >= activeTotal) return 1;
  return Math.max(0, Math.min(1, (activeTime % dur) / dur));
}

export function summarizeKeyframes(effect) {
  if (!effect || typeof effect.getKeyframes !== "function") {
    return { properties: [], keyframes: [] };
  }
  let raw = [];
  try {
    raw = effect.getKeyframes() || [];
  } catch {
    return { properties: [], keyframes: [] };
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    return { properties: [], keyframes: [] };
  }
  const propSet = new Set();
  const summaries = [];
  const sampleIndices =
    raw.length <= 5
      ? raw.map((_, i) => i)
      : [0, Math.floor(raw.length * 0.25), Math.floor(raw.length * 0.5), Math.floor(raw.length * 0.75), raw.length - 1];
  const uniqueIndices = [...new Set(sampleIndices)];

  for (const kf of raw) {
    if (!kf || typeof kf !== "object") continue;
    for (const key of Object.keys(kf)) {
      if (!KEYFRAME_META_KEYS.has(key) && kf[key] != null && kf[key] !== "") {
        propSet.add(key);
      }
    }
  }

  for (const idx of uniqueIndices) {
    const kf = raw[idx];
    if (!kf || typeof kf !== "object") continue;
    const rawOffset =
      typeof kf.computedOffset === "number"
        ? kf.computedOffset
        : typeof kf.offset === "number"
          ? kf.offset
          : raw.length > 1
            ? idx / (raw.length - 1)
            : 0;
    const pct = `${Math.round(Math.max(0, Math.min(1, rawOffset)) * 100)}%`;
    const pairs = [];
    for (const key of Object.keys(kf)) {
      if (KEYFRAME_META_KEYS.has(key)) continue;
      const val = kf[key];
      if (val == null || val === "") continue;
      const strVal = String(val).trim();
      if (!strVal) continue;
      pairs.push(`${key}=${strVal.length > 44 ? `${strVal.slice(0, 43)}…` : strVal}`);
      if (pairs.length >= 3) break;
    }
    if (pairs.length > 0) {
      summaries.push(`${pct}: ${pairs.join(", ")}`);
    }
  }

  return {
    properties: [...propSet].slice(0, 12),
    keyframes: summaries.slice(0, 5),
  };
}

export function readComputedFrameSnapshot(target, getComputedStyleFn) {
  if (!target || typeof target !== "object") return null;
  const snap = {};
  try {
    const cs =
      typeof getComputedStyleFn === "function"
        ? getComputedStyleFn(target)
        : target.ownerDocument?.defaultView?.getComputedStyle?.(target);
    if (cs) {
      if (cs.transform && cs.transform !== "none") snap.transform = cs.transform;
      if (typeof cs.opacity === "string" && cs.opacity !== "") snap.opacity = cs.opacity;
      if (cs.visibility && cs.visibility !== "visible") snap.visibility = cs.visibility;
      if (cs.clipPath && cs.clipPath !== "none") snap.clipPath = cs.clipPath;
      if (cs.filter && cs.filter !== "none") snap.filter = cs.filter;
    }
  } catch {
    /* detached or inaccessible element */
  }
  try {
    if (typeof target.getBoundingClientRect === "function") {
      const r = target.getBoundingClientRect();
      if (r && (r.width > 0 || r.height > 0)) {
        snap.rect = {
          x: Math.round(r.x ?? r.left ?? 0),
          y: Math.round(r.y ?? r.top ?? 0),
          width: Math.round(r.width),
          height: Math.round(r.height),
        };
      }
    }
  } catch {
    /* ignore */
  }
  return Object.keys(snap).length > 0 ? snap : null;
}

export function extractAnimationDescriptor(anim, opts = {}) {
  if (!anim || typeof anim !== "object") return null;
  const effect = anim.effect || null;
  const target = effect?.target || null;
  const { cssPath, quickLabel, getComputedStyle } = opts;

  let kind = "waapi";
  let name = "";
  if (typeof anim.transitionProperty === "string" && anim.transitionProperty.trim()) {
    kind = "css-transition";
    name = anim.transitionProperty.trim();
  } else if (typeof anim.animationName === "string" && anim.animationName.trim()) {
    kind = "css-animation";
    name = anim.animationName.trim();
  } else {
    kind = "waapi";
    name = (typeof anim.id === "string" && anim.id.trim()) || "waapi-animation";
  }

  let timing = {};
  let computedTiming = {};
  try {
    timing = effect && typeof effect.getTiming === "function" ? effect.getTiming() || {} : {};
  } catch {
    timing = {};
  }
  try {
    computedTiming = effect && typeof effect.getComputedTiming === "function" ? effect.getComputedTiming() || {} : {};
  } catch {
    computedTiming = {};
  }

  const durationMs = normalizeNumericMs(computedTiming.duration ?? timing.duration, 0);
  const delayMs = normalizeNumericMs(computedTiming.delay ?? timing.delay, 0);
  const endDelayMs = normalizeNumericMs(computedTiming.endDelay ?? timing.endDelay, 0);
  const rawIterations = computedTiming.iterations ?? timing.iterations ?? 1;
  const isInfinite = rawIterations === Infinity || rawIterations === "infinite";
  const iterations = isInfinite ? Infinity : Math.max(0, Number(rawIterations) || 1);
  const activeDurationMs = isInfinite
    ? Infinity
    : normalizeNumericMs(computedTiming.activeDuration, durationMs * iterations);
  const totalDurationMs = isInfinite ? durationMs : Math.max(0, delayMs + activeDurationMs + endDelayMs);
  const currentTimeMs = Math.max(0, normalizeNumericMs(anim.currentTime, 0));

  let progress =
    typeof computedTiming.progress === "number" && Number.isFinite(computedTiming.progress)
      ? Math.max(0, Math.min(1, computedTiming.progress))
      : computeIterationProgress(currentTimeMs, delayMs, durationMs, iterations);

  // If paused and computedTiming.progress wasn't recomputed in a stubbed environment, compute deterministically
  if (durationMs > 0 && Number.isFinite(currentTimeMs)) {
    const computed = computeIterationProgress(currentTimeMs, delayMs, durationMs, iterations);
    if (typeof computedTiming.progress !== "number") progress = computed;
  }

  const easing = String(timing.easing || computedTiming.easing || "linear");
  const { properties, keyframes } = summarizeKeyframes(effect);
  if (kind === "css-transition" && name && !properties.includes(name)) {
    properties.unshift(name);
  }

  let selector = "";
  let label = "";
  if (target) {
    try {
      selector = typeof cssPath === "function" ? cssPath(target) : target.id ? `#${target.id}` : String(target.tagName || "").toLowerCase();
    } catch {
      selector = "";
    }
    try {
      label = typeof quickLabel === "function" ? quickLabel(target) : selector || String(target.tagName || "element").toLowerCase();
    } catch {
      label = selector;
    }
  }

  const playState = String(anim.playState || "running");
  const playbackRate = Number.isFinite(Number(anim.playbackRate)) ? Number(anim.playbackRate) : 1;

  return {
    id: getStableAnimId(anim),
    anim,
    target,
    kind,
    name,
    playState,
    playbackRate,
    currentTimeMs,
    durationMs,
    delayMs,
    endDelayMs,
    iterations: isInfinite ? "infinite" : iterations,
    isInfinite,
    totalDurationMs: isInfinite ? Math.max(durationMs, 1000) : totalDurationMs,
    progress,
    progressPct: Math.round(progress * 100),
    easing,
    properties,
    keyframes,
    selector,
    label,
    computedAtFrame: readComputedFrameSnapshot(target, getComputedStyle),
  };
}

function isHiddenOrDetachedTarget(target) {
  if (!target || typeof target !== "object") return true;
  if (target.isConnected === false) return true;
  try {
    const cs = target.ownerDocument?.defaultView?.getComputedStyle?.(target);
    if (cs && cs.display === "none") return true;
  } catch {
    /* ignore */
  }
  try {
    if (typeof target.getBoundingClientRect === "function") {
      const r = target.getBoundingClientRect();
      if (r && r.width <= 0 && r.height <= 0) return true;
    }
  } catch {
    /* ignore */
  }
  return false;
}

export function collectPageAnimations({
  doc,
  isOverlayNode,
  includeIframes = true,
  controlledSet = null,
  includeDormant = false,
} = {}) {
  const results = [];
  const seen = new Set();
  const excluded = typeof isOverlayNode === "function" ? isOverlayNode : () => false;

  function scanDoc(d) {
    if (!d || typeof d.getAnimations !== "function") return;
    let anims = [];
    try {
      anims = d.getAnimations({ subtree: true });
    } catch {
      try {
        anims = d.getAnimations();
      } catch {
        anims = [];
      }
    }
    if (!Array.isArray(anims)) return;
    for (const anim of anims) {
      if (!anim || seen.has(anim)) continue;
      const ps = anim.playState;
      if (ps === "idle") continue;
      if (anim.replaceState === "removed") continue;
      const isControlled = Boolean(controlledSet && controlledSet.has(anim));
      if (!includeDormant && !isControlled && (ps === "finished" || ps === "paused")) {
        continue;
      }
      const target = anim.effect?.target || null;
      if (!target || target.isConnected === false) continue;
      if (excluded(target)) continue;
      if (!isControlled && isHiddenOrDetachedTarget(target)) continue;
      if (!isControlled && !anim.animationName && !anim.transitionProperty) {
        try {
          const eff = anim.effect;
          const ct = eff && typeof eff.getComputedTiming === "function" ? eff.getComputedTiming() : null;
          const tm = eff && typeof eff.getTiming === "function" ? eff.getTiming() : null;
          const dur = normalizeNumericMs(ct?.duration ?? tm?.duration, 0);
          if (dur <= 0) continue;
        } catch {
          /* ignore */
        }
      }
      // Extra guard: if target lives inside a ShadowRoot whose host is an overlay node, exclude it
      try {
        const rootNode = typeof target.getRootNode === "function" ? target.getRootNode() : null;
        if (rootNode && rootNode.host && excluded(rootNode.host)) continue;
      } catch {
        /* ignore */
      }
      seen.add(anim);
      results.push(anim);
    }
  }

  scanDoc(doc);

  if (includeIframes && doc && typeof doc.querySelectorAll === "function") {
    try {
      const frames = doc.querySelectorAll("iframe");
      for (const frame of frames) {
        if (excluded(frame)) continue;
        try {
          if (frame.contentDocument) scanDoc(frame.contentDocument);
        } catch {
          /* cross-origin iframe */
        }
      }
    } catch {
      /* ignore */
    }
  }

  return results;
}

export function computeTimelineMetrics(tracks, focusedId = null) {
  const list = Array.isArray(tracks) ? tracks : [];
  const focusedTrack = focusedId ? list.find((t) => t.id === focusedId) || null : null;
  const scope = focusedTrack ? [focusedTrack] : list;

  if (scope.length === 0) {
    return {
      activeCount: 0,
      scopeCount: 0,
      focusedTrack: null,
      maxDurationMs: 1000,
      currentTimeMs: 0,
      progressPct: 0,
      allPaused: false,
      anyRunning: false,
    };
  }

  let maxDurationMs = 0;
  for (const t of scope) {
    const span = t.isInfinite ? t.durationMs || 1000 : t.totalDurationMs || t.durationMs || 1000;
    if (span > maxDurationMs) maxDurationMs = span;
  }
  maxDurationMs = Math.max(100, Math.min(12000, Math.round(maxDurationMs)));

  const lead = focusedTrack || scope[0];
  let currentTimeMs = 0;
  if (lead) {
    if (lead.isInfinite && lead.durationMs > 0) {
      const active = Math.max(0, lead.currentTimeMs - (lead.delayMs || 0));
      currentTimeMs = active % lead.durationMs;
    } else {
      currentTimeMs = Math.max(0, Math.min(maxDurationMs, lead.currentTimeMs));
    }
  }

  const allPaused = scope.every((t) => t.playState === "paused");
  const anyRunning = scope.some((t) => t.playState === "running");
  const progressPct = maxDurationMs > 0 ? Math.max(0, Math.min(100, Math.round((currentTimeMs / maxDurationMs) * 100))) : 0;

  return {
    activeCount: list.length,
    scopeCount: scope.length,
    focusedTrack,
    maxDurationMs,
    currentTimeMs: Math.round(currentTimeMs),
    progressPct,
    allPaused,
    anyRunning,
  };
}

export function scrubAnimationsToTime(tracks, targetMs, { focusedId = null } = {}) {
  const list = Array.isArray(tracks) ? tracks : [];
  const scope = focusedId ? list.filter((t) => t.id === focusedId) : list;
  const clampedTarget = Math.max(0, Number(targetMs) || 0);
  let touched = 0;

  for (const track of scope) {
    const anim = track?.anim;
    if (!anim) continue;
    try {
      if (typeof anim.pause === "function") anim.pause();
      const dur = track.durationMs > 0 ? track.durationMs : 1000;
      const delay = track.delayMs || 0;
      let nextTime;
      if (track.isInfinite) {
        nextTime = delay + (clampedTarget % dur);
      } else {
        // Keep CSSTransitions 0.5ms shy of totalDuration so browsers never auto-evict the finished transition while scrubbing
        const total = track.totalDurationMs > 0 ? track.totalDurationMs : delay + dur;
        const maxSafe = track.kind === "css-transition" ? Math.max(0, total - 0.5) : total;
        nextTime = Math.max(0, Math.min(maxSafe, clampedTarget));
      }
      anim.currentTime = nextTime;
      touched += 1;
    } catch {
      /* ignore immutable or detached animation */
    }
  }
  return touched;
}

export function stepAnimationsByFrames(tracks, deltaFrames, { focusedId = null, frameMs = FRAME_STEP_MS } = {}) {
  const list = Array.isArray(tracks) ? tracks : [];
  const scope = focusedId ? list.filter((t) => t.id === focusedId) : list;
  const deltaMs = (Number(deltaFrames) || 0) * (Number(frameMs) || FRAME_STEP_MS);
  if (scope.length === 0) return 0;

  let touched = 0;
  for (const track of scope) {
    const anim = track?.anim;
    if (!anim) continue;
    try {
      if (typeof anim.pause === "function") anim.pause();
      const current = normalizeNumericMs(anim.currentTime, track.currentTimeMs || 0);
      const dur = track.durationMs > 0 ? track.durationMs : 1000;
      const delay = track.delayMs || 0;
      let nextTime;
      if (track.isInfinite) {
        const local = (((current - delay + deltaMs) % dur) + dur) % dur;
        nextTime = delay + local;
      } else {
        const total = track.totalDurationMs > 0 ? track.totalDurationMs : delay + dur;
        const maxSafe = track.kind === "css-transition" ? Math.max(0, total - 0.5) : total;
        nextTime = Math.max(0, Math.min(maxSafe, current + deltaMs));
      }
      anim.currentTime = nextTime;
      touched += 1;
    } catch {
      /* ignore */
    }
  }
  return touched;
}

export function buildAnimationPinContext(track, controllerState = {}) {
  const rate = Number.isFinite(Number(controllerState.rate)) ? Number(controllerState.rate) : 1;
  const trackedCount = Math.max(0, Number(controllerState.activeCount || 0));
  if (!track) {
    if (!controllerState.paused && Math.abs(rate - 1) < 0.005) return null;
    return sanitizeAnimationFrame({
      name: "document.getAnimations()",
      kind: "timeline",
      playState: controllerState.paused ? "paused" : "running",
      playbackRate: rate,
      currentTimeMs: controllerState.currentTimeMs || 0,
      durationMs: controllerState.maxDurationMs || 0,
      progressPct: controllerState.progressPct || 0,
      frozen: Boolean(controllerState.paused),
      trackedCount,
    });
  }

  return sanitizeAnimationFrame({
    name: track.name,
    kind: track.kind,
    playState: track.playState,
    playbackRate: track.playbackRate ?? rate,
    currentTimeMs: track.currentTimeMs,
    durationMs: track.durationMs,
    delayMs: track.delayMs,
    iterations: track.iterations,
    progressPct: track.progressPct,
    easing: track.easing,
    selector: track.selector,
    label: track.label,
    properties: track.properties,
    keyframes: track.keyframes,
    computedAtFrame: track.computedAtFrame,
    frozen: track.playState === "paused" || Boolean(controllerState.paused),
    trackedCount,
  });
}

export function createAnimationController({
  doc = typeof document !== "undefined" ? document : null,
  win = typeof window !== "undefined" ? window : null,
  isOverlayNode = () => false,
  cssPath = null,
  quickLabel = null,
  onUpdate = null,
  onCaught = null,
} = {}) {
  const originals = new WeakMap();
  const controlled = new Set();
  const state = {
    open: false,
    rate: 1,
    paused: false,
    catchNext: false,
    catchFraction: 0.45,
    focusedId: null,
    tracks: [],
    metrics: computeTimelineMetrics([], null),
  };

  let rafId = 0;
  let lastRafEmit = 0;
  let listenersAttached = false;
  let destroyed = false;

  const getComputed = (el) => {
    try {
      return el?.ownerDocument?.defaultView?.getComputedStyle?.(el) || win?.getComputedStyle?.(el) || null;
    } catch {
      return null;
    }
  };

  function rememberOriginal(anim) {
    if (!anim || originals.has(anim)) return false;
    originals.set(anim, {
      playbackRate: Number.isFinite(Number(anim.playbackRate)) ? Number(anim.playbackRate) : 1,
      wasPaused: anim.playState === "paused",
    });
    controlled.add(anim);
    return true;
  }

  const MICRO_HOVER_PROPS = new Set([
    "color",
    "background-color",
    "border-color",
    "border-top-color",
    "border-right-color",
    "border-bottom-color",
    "border-left-color",
    "outline-color",
    "box-shadow",
    "fill",
    "stroke",
    "text-decoration-color",
  ]);

  function isMicroHoverTransition(desc) {
    if (!desc || desc.kind !== "css-transition") return false;
    if (!(desc.durationMs > 0 && desc.durationMs <= 200)) return false;
    const prop = String(desc.name || "").toLowerCase();
    return MICRO_HOVER_PROPS.has(prop);
  }

  function applyPolicyToAnimation(anim, { isNew = false } = {}) {
    if (!anim) return false;
    rememberOriginal(anim);

    if (state.catchNext && isNew) {
      // Auto-freeze newly spawned tooltip/modal transition or animation mid-frame!
      // Ignore tiny <=200ms button hover color transitions so hovering a trigger doesn't steal Catch Next.
      const desc = extractAnimationDescriptor(anim, { cssPath, quickLabel, getComputedStyle: getComputed });
      if (desc && !isMicroHoverTransition(desc)) {
        const dur = desc.durationMs > 0 ? desc.durationMs : 400;
        const targetMs = Math.max(1, (desc.delayMs || 0) + dur * state.catchFraction);
        try {
          anim.playbackRate = state.rate;
          if (typeof anim.pause === "function") anim.pause();
          const maxSafe = desc.kind === "css-transition" ? Math.max(0, desc.totalDurationMs - 0.5) : desc.totalDurationMs;
          anim.currentTime = desc.isInfinite ? targetMs : Math.min(maxSafe, targetMs);
        } catch {
          /* ignore */
        }
        state.paused = true;
        state.catchNext = false;
        state.focusedId = desc.id;
        return true;
      }
    }

    try {
      if (Math.abs((Number(anim.playbackRate) || 1) - state.rate) > 0.001) {
        anim.playbackRate = state.rate;
      }
      if (state.paused && anim.playState === "running" && typeof anim.pause === "function") {
        anim.pause();
      }
    } catch {
      /* ignore read-only playbackRate or finished animation */
    }
    return false;
  }

  function collectActive() {
    const rawAnims = collectPageAnimations({
      doc,
      isOverlayNode,
      includeIframes: true,
      controlledSet: controlled,
    });
    if (controlled.size > 0) {
      const liveSet = new Set(rawAnims);
      for (const anim of controlled) {
        if (!liveSet.has(anim)) controlled.delete(anim);
      }
    }
    return rawAnims;
  }

  function snapshot(emit = true) {
    const rawAnims = collectActive();
    let caughtTrack = null;

    for (const anim of rawAnims) {
      const isNew = !originals.has(anim);
      if (state.paused || Math.abs(state.rate - 1) > 0.001 || state.catchNext) {
        const caught = applyPolicyToAnimation(anim, { isNew });
        if (caught && !caughtTrack) {
          caughtTrack = extractAnimationDescriptor(anim, { cssPath, quickLabel, getComputedStyle: getComputed });
        }
      }
    }

    // Re-pause everything if catchNext just triggered pause
    if (caughtTrack) {
      for (const anim of rawAnims) {
        try {
          if (anim.playState === "running" && typeof anim.pause === "function") anim.pause();
        } catch {
          /* ignore */
        }
      }
    }

    const tracks = [];
    for (const anim of rawAnims) {
      const desc = extractAnimationDescriptor(anim, { cssPath, quickLabel, getComputedStyle: getComputed });
      if (desc) tracks.push(desc);
    }

    // Sort: CSS transitions first (transient glitches), then CSS animations, then WAAPI; focused stays visible
    const kindOrder = { "css-transition": 0, "css-animation": 1, waapi: 2 };
    tracks.sort((a, b) => {
      const ko = (kindOrder[a.kind] ?? 3) - (kindOrder[b.kind] ?? 3);
      if (ko !== 0) return ko;
      return a.name.localeCompare(b.name);
    });

    if (state.focusedId && !tracks.some((t) => t.id === state.focusedId)) {
      state.focusedId = null;
    }

    state.tracks = tracks;
    state.metrics = computeTimelineMetrics(tracks, state.focusedId);

    if (caughtTrack && typeof onCaught === "function") {
      try {
        onCaught(caughtTrack, getSnapshot());
      } catch {
        /* ignore */
      }
    }
    if (emit && typeof onUpdate === "function") {
      try {
        onUpdate(getSnapshot());
      } catch {
        /* ignore */
      }
    }
    return getSnapshot();
  }

  function getSnapshot() {
    return {
      open: state.open,
      rate: state.rate,
      paused: state.paused,
      catchNext: state.catchNext,
      focusedId: state.focusedId,
      tracks: state.tracks,
      metrics: state.metrics,
      isModified: state.paused || Math.abs(state.rate - 1) > 0.001 || state.catchNext,
    };
  }

  function handleAnimEvent(ev) {
    if (destroyed) return;
    if (ev?.target && isOverlayNode(ev.target)) return;
    snapshot(true);
    ensureLoop();
  }

  function attachListeners() {
    if (listenersAttached || !doc || typeof doc.addEventListener !== "function") return;
    listenersAttached = true;
    doc.addEventListener("animationstart", handleAnimEvent, true);
    doc.addEventListener("transitionrun", handleAnimEvent, true);
    doc.addEventListener("transitionstart", handleAnimEvent, true);
    doc.addEventListener("animationend", handleAnimEvent, true);
    doc.addEventListener("transitionend", handleAnimEvent, true);
  }

  function detachListeners() {
    if (!listenersAttached || !doc || typeof doc.removeEventListener !== "function") return;
    listenersAttached = false;
    doc.removeEventListener("animationstart", handleAnimEvent, true);
    doc.removeEventListener("transitionrun", handleAnimEvent, true);
    doc.removeEventListener("transitionstart", handleAnimEvent, true);
    doc.removeEventListener("animationend", handleAnimEvent, true);
    doc.removeEventListener("transitionend", handleAnimEvent, true);
  }

  function stopLoop() {
    if (rafId && win && typeof win.cancelAnimationFrame === "function") {
      win.cancelAnimationFrame(rafId);
    }
    rafId = 0;
  }

  function ensureLoop() {
    if (destroyed || !win || typeof win.requestAnimationFrame !== "function") return;
    const shouldTick = state.open && !state.paused && state.tracks.length > 0;
    if (!shouldTick) {
      stopLoop();
      return;
    }
    if (rafId) return;
    const tick = (ts) => {
      rafId = 0;
      if (destroyed || !state.open || state.paused) return;
      if (ts - lastRafEmit >= 60) {
        lastRafEmit = ts;
        snapshot(true);
      }
      if (state.open && !state.paused && state.tracks.length > 0) {
        rafId = win.requestAnimationFrame(tick);
      }
    };
    rafId = win.requestAnimationFrame(tick);
  }

  function syncListenerLifecycle() {
    const needListeners = state.open || state.paused || Math.abs(state.rate - 1) > 0.001 || state.catchNext;
    if (needListeners) attachListeners();
    else detachListeners();
    ensureLoop();
  }

  function setOpen(nextOpen) {
    state.open = Boolean(nextOpen);
    snapshot(true);
    syncListenerLifecycle();
    return getSnapshot();
  }

  function setRate(nextRate) {
    const n = Number(nextRate);
    const clamped = Number.isFinite(n) && n > 0 ? Math.max(0.05, Math.min(4, n)) : 1;
    state.rate = clamped;
    const rawAnims = collectActive();
    for (const anim of rawAnims) {
      rememberOriginal(anim);
      try {
        anim.playbackRate = clamped;
      } catch {
        /* ignore */
      }
    }
    const snap = snapshot(true);
    syncListenerLifecycle();
    return snap;
  }

  function setPaused(nextPaused) {
    state.paused = Boolean(nextPaused);
    const rawAnims = collectActive();
    for (const anim of rawAnims) {
      rememberOriginal(anim);
      try {
        if (state.paused) {
          if (typeof anim.pause === "function") anim.pause();
        } else {
          anim.playbackRate = state.rate;
          const orig = originals.get(anim);
          if ((!orig || !orig.wasPaused) && typeof anim.play === "function") {
            anim.play();
          }
        }
      } catch {
        /* ignore */
      }
    }
    const snap = snapshot(true);
    syncListenerLifecycle();
    return snap;
  }

  function togglePaused() {
    return setPaused(!state.paused);
  }

  function setCatchNext(nextCatch) {
    state.catchNext = Boolean(nextCatch);
    const snap = snapshot(true);
    syncListenerLifecycle();
    return snap;
  }

  function focusTrack(trackId) {
    state.focusedId = trackId && state.tracks.some((t) => t.id === trackId) ? trackId : null;
    state.metrics = computeTimelineMetrics(state.tracks, state.focusedId);
    if (typeof onUpdate === "function") onUpdate(getSnapshot());
    return getSnapshot();
  }

  function scrubTo(timeMs) {
    state.paused = true;
    // Refresh tracks right before scrubbing so all active animations are remembered
    const rawAnims = collectActive();
    for (const anim of rawAnims) rememberOriginal(anim);
    if (state.tracks.length === 0 && rawAnims.length > 0) {
      snapshot(false);
    }
    scrubAnimationsToTime(state.tracks, timeMs, { focusedId: state.focusedId });
    const snap = snapshot(true);
    syncListenerLifecycle();
    return snap;
  }

  function stepFrames(deltaFrames) {
    state.paused = true;
    const rawAnims = collectActive();
    for (const anim of rawAnims) rememberOriginal(anim);
    if (state.tracks.length === 0 && rawAnims.length > 0) {
      snapshot(false);
    }
    stepAnimationsByFrames(state.tracks, deltaFrames, { focusedId: state.focusedId, frameMs: FRAME_STEP_MS });
    const snap = snapshot(true);
    syncListenerLifecycle();
    return snap;
  }

  function reset() {
    state.rate = 1;
    state.paused = false;
    state.catchNext = false;
    state.focusedId = null;

    const rawAnims = collectActive();
    const allToRestore = new Set([...controlled, ...rawAnims]);
    for (const anim of allToRestore) {
      const orig = originals.get(anim);
      try {
        anim.playbackRate = orig ? orig.playbackRate : 1;
        if (orig && !orig.wasPaused && anim.playState === "paused" && typeof anim.play === "function") {
          anim.play();
        }
      } catch {
        /* ignore detached/finished */
      }
      originals.delete(anim);
    }
    controlled.clear();

    const snap = snapshot(true);
    syncListenerLifecycle();
    return snap;
  }

  function freezeTrackForPin(trackId) {
    setPaused(true);
    const track = trackId
      ? state.tracks.find((t) => t.id === trackId) || null
      : state.metrics.focusedTrack || state.tracks[0] || null;
    if (!track) return null;
    state.focusedId = track.id;
    snapshot(true);
    const freshTrack = state.tracks.find((t) => t.id === track.id) || track;
    return {
      target: freshTrack.target,
      track: freshTrack,
      frame: buildAnimationPinContext(freshTrack, {
        rate: state.rate,
        paused: state.paused,
        activeCount: state.tracks.length,
        currentTimeMs: state.metrics.currentTimeMs,
        maxDurationMs: state.metrics.maxDurationMs,
        progressPct: state.metrics.progressPct,
      }),
    };
  }

  function getActiveFrameForElement(targetEl) {
    if (!state.paused && Math.abs(state.rate - 1) < 0.001 && !state.open) return null;
    snapshot(false);
    let matched = null;
    if (targetEl) {
      matched = state.tracks.find((t) => t.target === targetEl) || null;
      if (!matched && typeof targetEl.contains === "function") {
        matched =
          state.tracks.find((t) => t.target && (t.target.contains?.(targetEl) || targetEl.contains(t.target))) ||
          null;
      }
    }
    if (!matched && state.focusedId) {
      matched = state.tracks.find((t) => t.id === state.focusedId) || null;
    }
    if (!matched && !state.paused && Math.abs(state.rate - 1) < 0.001) {
      return null;
    }
    return buildAnimationPinContext(matched, {
      rate: state.rate,
      paused: state.paused,
      activeCount: state.tracks.length,
      currentTimeMs: state.metrics.currentTimeMs,
      maxDurationMs: state.metrics.maxDurationMs,
      progressPct: state.metrics.progressPct,
    });
  }

  function pickElement(targetEl) {
    setPaused(true);
    if (!targetEl || typeof targetEl !== "object") {
      return { matched: false, track: null, target: null, label: "", selector: "" };
    }
    let matched = state.tracks.find((t) => t.target === targetEl) || null;
    if (!matched && typeof targetEl.contains === "function") {
      matched = state.tracks.find((t) => t.target && targetEl.contains(t.target)) || null;
    }
    if (!matched) {
      matched =
        state.tracks.find((t) => t.target && typeof t.target.contains === "function" && t.target.contains(targetEl)) ||
        null;
    }
    if (matched) {
      state.focusedId = matched.id;
      snapshot(true);
      const fresh = state.tracks.find((t) => t.id === matched.id) || matched;
      return {
        matched: true,
        track: fresh,
        target: fresh.target || targetEl,
        label: fresh.label || fresh.name,
        selector: fresh.selector || "",
      };
    }
    let selector = "";
    let label = "";
    try {
      selector = typeof cssPath === "function" ? cssPath(targetEl) : targetEl.id ? `#${targetEl.id}` : String(targetEl.tagName || "").toLowerCase();
    } catch {
      selector = "";
    }
    try {
      label = typeof quickLabel === "function" ? quickLabel(targetEl) : selector || String(targetEl.tagName || "element").toLowerCase();
    } catch {
      label = selector;
    }
    state.focusedId = null;
    snapshot(true);
    return {
      matched: false,
      track: null,
      target: targetEl,
      label,
      selector,
    };
  }

  function destroy() {
    destroyed = true;
    stopLoop();
    detachListeners();
    reset();
  }

  return {
    SPEED_PRESETS: ANIMATION_SPEED_PRESETS,
    getSnapshot,
    refresh: () => snapshot(true),
    setOpen,
    setRate,
    setPaused,
    togglePaused,
    setCatchNext,
    focusTrack,
    scrubTo,
    stepFrames,
    reset,
    freezeTrackForPin,
    pickElement,
    getActiveFrameForElement,
    destroy,
  };
}
