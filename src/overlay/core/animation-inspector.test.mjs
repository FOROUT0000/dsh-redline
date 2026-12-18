import test from "node:test";
import assert from "node:assert/strict";
import {
  ANIMATION_SPEED_PRESETS,
  FRAME_STEP_MS,
  formatPlaybackRate,
  formatTimeMs,
  sanitizeAnimationFrame,
  formatAnimationFrameSummary,
} from "./animation-meta.js";
import {
  computeIterationProgress,
  extractAnimationDescriptor,
  collectPageAnimations,
  computeTimelineMetrics,
  scrubAnimationsToTime,
  stepAnimationsByFrames,
  buildAnimationPinContext,
  createAnimationController,
} from "./animation-inspector.js";

function createFakeElement(tag, id = "", opts = {}) {
  return {
    tagName: tag.toUpperCase(),
    id,
    _isOverlay: Boolean(opts.isOverlay),
    _children: [],
    getBoundingClientRect: () => ({ x: 40, y: 80, width: 220, height: 64 }),
    contains(other) {
      return other === this || this._children.includes(other);
    },
    getRootNode() {
      return opts.shadowHost ? { host: opts.shadowHost } : null;
    },
  };
}

function createFakeAnimation({
  target,
  animationName = null,
  transitionProperty = null,
  id = "",
  duration = 600,
  delay = 0,
  iterations = 1,
  easing = "cubic-bezier(0.34, 1.56, 0.64, 1)",
  currentTime = 120,
  playbackRate = 1,
  playState = "running",
  keyframes = [
    { offset: 0, opacity: "0", transform: "translateY(12px) scale(0.94)" },
    { offset: 0.5, opacity: "0.75", transform: "translateY(-8px) scale(1.06)" },
    { offset: 1, opacity: "1", transform: "translateY(0px) scale(1)" },
  ],
} = {}) {
  const anim = {
    id,
    playState,
    playbackRate,
    currentTime,
    effect: {
      target,
      getTiming: () => ({ duration, delay, endDelay: 0, iterations, easing }),
      getComputedTiming: () => ({
        duration,
        delay,
        endDelay: 0,
        iterations,
        activeDuration: iterations === Infinity ? Infinity : duration * iterations,
        easing,
      }),
      getKeyframes: () => keyframes,
    },
    pause() {
      anim.playState = "paused";
    },
    play() {
      anim.playState = "running";
    },
  };
  if (animationName) anim.animationName = animationName;
  if (transitionProperty) anim.transitionProperty = transitionProperty;
  return anim;
}

function createFakeDoc(anims = []) {
  const listeners = new Map();
  return {
    _anims: anims,
    getAnimations() {
      return [...this._anims];
    },
    querySelectorAll() {
      return [];
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, ev = {}) {
      for (const fn of listeners.get(type) || []) fn(ev);
    },
  };
}

test("animation-meta: formats playback rates, durations, and sanitizes frame payloads", () => {
  assert.deepEqual(ANIMATION_SPEED_PRESETS, [1, 0.5, 0.25, 0.1]);
  assert.equal(formatPlaybackRate(1), "1×");
  assert.equal(formatPlaybackRate(0.25), "0.25×");
  assert.equal(formatPlaybackRate(0.1), "0.1×");
  assert.equal(formatTimeMs(240), "240ms");
  assert.equal(formatTimeMs(12500), "12.5s");

  const clean = sanitizeAnimationFrame({
    name: "tooltipPop",
    kind: "css-animation",
    playState: "paused",
    playbackRate: 0.1,
    currentTimeMs: 270.4,
    durationMs: 600,
    progressPct: 45,
    easing: "cubic-bezier(0.34, 1.56, 0.64, 1)",
    selector: "#glitch-tooltip",
    properties: ["transform", "opacity"],
    keyframes: ["0%: opacity=0", "50%: opacity=0.75"],
    computedAtFrame: {
      transform: "matrix(1.06, 0, 0, 1.06, 0, -8)",
      opacity: "0.75",
      rect: { x: 40, y: 80, width: 220, height: 64 },
    },
    frozen: true,
    trackedCount: 2,
  });

  assert.equal(clean.name, "tooltipPop");
  assert.equal(clean.playbackRate, 0.1);
  assert.equal(clean.progressPct, 45);
  assert.equal(clean.frozen, true);
  assert.equal(clean.computedAtFrame.opacity, "0.75");
  assert.equal(formatAnimationFrameSummary(clean), "tooltipPop · 270ms / 600ms (45%) · 0.1× · paused");
  assert.equal(sanitizeAnimationFrame(null), null);
});

test("animation-inspector: extracts descriptors for CSSAnimation, CSSTransition, and infinite loops", () => {
  const el = createFakeElement("div", "tooltip-card");
  const cssAnim = createFakeAnimation({
    target: el,
    animationName: "tooltipPop",
    duration: 600,
    currentTime: 270,
  });
  const desc = extractAnimationDescriptor(cssAnim, {
    cssPath: () => "#tooltip-card",
    quickLabel: () => "div#tooltip-card",
    getComputedStyle: () => ({ transform: "matrix(1.06, 0, 0, 1.06, 0, -8)", opacity: "0.75", visibility: "visible" }),
  });

  assert.equal(desc.kind, "css-animation");
  assert.equal(desc.name, "tooltipPop");
  assert.equal(desc.progressPct, 45);
  assert.equal(desc.selector, "#tooltip-card");
  assert.deepEqual(desc.properties, ["opacity", "transform"]);
  assert.equal(desc.keyframes.length, 3);
  assert.equal(desc.computedAtFrame.opacity, "0.75");

  const transAnim = createFakeAnimation({
    target: el,
    transitionProperty: "transform",
    duration: 400,
    currentTime: 200,
  });
  const transDesc = extractAnimationDescriptor(transAnim, { cssPath: () => "#tooltip-card" });
  assert.equal(transDesc.kind, "css-transition");
  assert.equal(transDesc.name, "transform");
  assert.equal(transDesc.progressPct, 50);

  assert.equal(computeIterationProgress(1500, 0, 1000, Infinity), 0.5);
  assert.equal(computeIterationProgress(250, 100, 300, 1), 0.5);
});

test("animation-inspector: strictly excludes Redline overlay host & Shadow DOM animations", () => {
  const pageEl = createFakeElement("div", "hero-badge");
  const overlayEl = createFakeElement("div", "rl-dock", { isOverlay: true });
  const hostEl = createFakeElement("div", "dsh-redline-host", { isOverlay: true });
  const shadowChild = createFakeElement("button", "rl-btn", { shadowHost: hostEl });

  const doc = createFakeDoc([
    createFakeAnimation({ target: pageEl, animationName: "floatPulse" }),
    createFakeAnimation({ target: overlayEl, transitionProperty: "opacity" }),
    createFakeAnimation({ target: shadowChild, transitionProperty: "transform" }),
  ]);

  const collected = collectPageAnimations({
    doc,
    isOverlayNode: (n) => Boolean(n && n._isOverlay),
  });
  assert.equal(collected.length, 1);
  assert.equal(collected[0].animationName, "floatPulse");
});

test("animation-inspector: scrubs finite transitions safely without auto-eviction and steps frames cleanly", () => {
  const el = createFakeElement("div", "modal-sheet");
  const trans = createFakeAnimation({
    target: el,
    transitionProperty: "transform",
    duration: 500,
    currentTime: 100,
  });
  const loop = createFakeAnimation({
    target: el,
    animationName: "pulseRing",
    duration: 1000,
    iterations: Infinity,
    currentTime: 200,
  });
  const tracks = [extractAnimationDescriptor(trans), extractAnimationDescriptor(loop)];

  const metrics = computeTimelineMetrics(tracks);
  assert.equal(metrics.activeCount, 2);
  assert.equal(metrics.maxDurationMs, 1000);

  // Scrubbing finite CSSTransition to >= duration clamps 0.5ms shy of end so browser keeps it alive
  scrubAnimationsToTime(tracks, 600);
  assert.equal(trans.playState, "paused");
  assert.equal(trans.currentTime, 499.5);
  assert.equal(loop.currentTime, 600);

  // Step forward by 3 frames (~50ms) on focused loop track only
  stepAnimationsByFrames(tracks, 3, { focusedId: tracks[1].id, frameMs: FRAME_STEP_MS });
  assert.equal(trans.currentTime, 499.5);
  assert.ok(Math.abs(loop.currentTime - (600 + 3 * FRAME_STEP_MS)) < 0.01);
});

test("animation-inspector controller: slow-mo, pause, auto-catch fleeting transition, pin context, and clean reset", () => {
  const badge = createFakeElement("span", "pulse-badge");
  const tooltip = createFakeElement("div", "glitch-tooltip");
  const badgeAnim = createFakeAnimation({
    target: badge,
    animationName: "pulseGlow",
    duration: 2000,
    iterations: Infinity,
    currentTime: 400,
    playbackRate: 1,
  });
  const doc = createFakeDoc([badgeAnim]);

  const caughtEvents = [];
  const ctrl = createAnimationController({
    doc,
    win: null,
    isOverlayNode: (n) => Boolean(n && n._isOverlay),
    cssPath: (el) => `#${el.id}`,
    quickLabel: (el) => `${el.tagName.toLowerCase()}#${el.id}`,
    onCaught: (track) => caughtEvents.push(track),
  });

  ctrl.setOpen(true);
  assert.equal(ctrl.getSnapshot().tracks.length, 1);

  // Switch to 0.1x slow-motion
  ctrl.setRate(0.1);
  assert.equal(badgeAnim.playbackRate, 0.1);
  assert.equal(ctrl.getSnapshot().rate, 0.1);

  // Arm Catch Next -> a micro 140ms hover background-color transition should NOT steal Catch Next
  ctrl.setCatchNext(true);
  const btnHover = createFakeAnimation({
    target: createFakeElement("button", "trigger-btn"),
    transitionProperty: "background-color",
    duration: 140,
    currentTime: 0,
    playbackRate: 1,
  });
  doc._anims.push(btnHover);
  doc.dispatch("transitionrun", { target: btnHover.effect.target });
  assert.equal(caughtEvents.length, 0);
  assert.equal(ctrl.getSnapshot().catchNext, true);
  assert.equal(btnHover.playbackRate, 0.1);

  // Now simulate the real 400ms tooltip transform transition
  const tooltipTrans = createFakeAnimation({
    target: tooltip,
    transitionProperty: "transform",
    duration: 400,
    currentTime: 0,
    playbackRate: 1,
  });
  doc._anims.push(tooltipTrans);
  doc.dispatch("transitionstart", { target: tooltip });

  assert.equal(caughtEvents.length, 1);
  assert.equal(caughtEvents[0].selector, "#glitch-tooltip");
  assert.equal(ctrl.getSnapshot().paused, true);
  assert.equal(ctrl.getSnapshot().catchNext, false);
  assert.equal(tooltipTrans.playState, "paused");
  assert.equal(tooltipTrans.currentTime, 180); // 45% of 400ms
  assert.equal(badgeAnim.playState, "paused");

  // Freeze & build pin evidence for the caught tooltip
  const pinned = ctrl.freezeTrackForPin(caughtEvents[0].id);
  assert.equal(pinned.target, tooltip);
  assert.equal(pinned.frame.name, "transform");
  assert.equal(pinned.frame.kind, "css-transition");
  assert.equal(pinned.frame.progressPct, 45);
  assert.equal(pinned.frame.frozen, true);

  // Also test getActiveFrameForElement while frozen
  const autoFrame = ctrl.getActiveFrameForElement(tooltip);
  assert.equal(autoFrame.selector, "#glitch-tooltip");
  assert.equal(autoFrame.currentTimeMs, 180);

  // Reset restores original playbackRate (1x) and resumes playback
  ctrl.reset();
  assert.equal(badgeAnim.playbackRate, 1);
  assert.equal(badgeAnim.playState, "running");
  assert.equal(tooltipTrans.playbackRate, 1);
  assert.equal(tooltipTrans.playState, "running");
  assert.equal(ctrl.getSnapshot().paused, false);
  assert.equal(ctrl.getSnapshot().rate, 1);

  ctrl.destroy();
});

test("buildAnimationPinContext: builds timeline-level fallback when paused without a track match", () => {
  const ctx = buildAnimationPinContext(null, {
    rate: 0.25,
    paused: true,
    activeCount: 3,
    currentTimeMs: 320,
    maxDurationMs: 800,
    progressPct: 40,
  });
  assert.equal(ctx.kind, "timeline");
  assert.equal(ctx.playbackRate, 0.25);
  assert.equal(ctx.frozen, true);
  assert.equal(ctx.trackedCount, 3);
  assert.equal(buildAnimationPinContext(null, { rate: 1, paused: false }), null);
});

test("createAnimationController.pickElement: freezes and focuses exact, descendant, ancestor, or reports no animation", () => {
  const wrapper = createFakeElement("div", "motion-stage");
  const orb = createFakeElement("span", "motion-pulse-orb");
  const childIcon = createFakeElement("svg", "orb-icon");
  const staticCard = createFakeElement("article", "static-card");
  wrapper.contains = (node) => node === orb || node === childIcon;
  orb.contains = (node) => node === childIcon;
  staticCard.contains = () => false;

  const orbAnim = createFakeAnimation({
    target: orb,
    animationName: "demoPulseOrb",
    duration: 1800,
    iterations: Infinity,
    currentTime: 450,
  });

  const doc = createFakeDoc([orbAnim]);
  const ctrl = createAnimationController({
    doc,
    win: { getComputedStyle: () => null },
    isOverlayNode: () => false,
    cssPath: (el) => `#${el.id}`,
    quickLabel: (el) => `${el.tagName.toLowerCase()}#${el.id}`,
  });

  ctrl.setOpen(true);

  // 1. Exact element match freezes animations and focuses track
  const exactRes = ctrl.pickElement(orb);
  assert.equal(exactRes.matched, true);
  assert.equal(exactRes.track.name, "demoPulseOrb");
  assert.equal(ctrl.getSnapshot().paused, true);
  assert.equal(ctrl.getSnapshot().focusedId, exactRes.track.id);

  // 2. Wrapper (ancestor of animated orb) matches descendant animation
  ctrl.focusTrack(null);
  const descRes = ctrl.pickElement(wrapper);
  assert.equal(descRes.matched, true);
  assert.equal(descRes.target, orb);
  assert.equal(ctrl.getSnapshot().focusedId, descRes.track.id);

  // 3. Child inside animated orb matches ancestor animation
  ctrl.focusTrack(null);
  const ancRes = ctrl.pickElement(childIcon);
  assert.equal(ancRes.matched, true);
  assert.equal(ancRes.target, orb);

  // 4. Static element with no active animation stays paused without matching a track
  const missRes = ctrl.pickElement(staticCard);
  assert.equal(missRes.matched, false);
  assert.equal(missRes.track, null);
  assert.equal(missRes.label, "article#static-card");
  assert.equal(ctrl.getSnapshot().paused, true);
  assert.equal(ctrl.getSnapshot().focusedId, null);

  ctrl.destroy();
});

test("animation-inspector: excludes externally pre-paused dormant WAAPI, finished, removed, detached, and zero-size tracks by default", () => {
  const liveOrb = createFakeElement("span", "live-orb");
  const dormantHost = createFakeElement("div", "dormant-waapi");
  const finishedHost = createFakeElement("div", "finished-waapi");
  const detachedHost = createFakeElement("div", "detached-waapi");
  detachedHost.isConnected = false;
  const zeroBoxHost = createFakeElement("div", "zero-box");
  zeroBoxHost.getBoundingClientRect = () => ({ x: 0, y: 0, width: 0, height: 0 });
  const hiddenHost = createFakeElement("div", "hidden-box");
  hiddenHost.ownerDocument = { defaultView: { getComputedStyle: () => ({ display: "none" }) } };

  const liveAnim = createFakeAnimation({
    target: liveOrb,
    animationName: "demoPulseOrb",
    duration: 1800,
    iterations: Infinity,
    currentTime: 300,
    playState: "running",
  });
  // Simulates Google/Material pre-paused 1000ms/1000ms dormant WAAPI animations
  const dormantWaapi1 = createFakeAnimation({
    target: dormantHost,
    duration: 1000,
    currentTime: 1000,
    playState: "paused",
  });
  const dormantWaapi2 = createFakeAnimation({
    target: dormantHost,
    duration: 1000,
    currentTime: 1000,
    playState: "paused",
  });
  const finishedWaapi = createFakeAnimation({
    target: finishedHost,
    duration: 1000,
    currentTime: 1000,
    playState: "finished",
  });
  const removedWaapi = createFakeAnimation({
    target: liveOrb,
    duration: 1000,
    currentTime: 500,
    playState: "running",
  });
  removedWaapi.replaceState = "removed";
  const detachedAnim = createFakeAnimation({
    target: detachedHost,
    animationName: "orphanSpin",
    duration: 800,
    currentTime: 200,
    playState: "running",
  });
  const zeroBoxAnim = createFakeAnimation({
    target: zeroBoxHost,
    duration: 1000,
    currentTime: 200,
    playState: "running",
  });
  const hiddenAnim = createFakeAnimation({
    target: hiddenHost,
    duration: 1000,
    currentTime: 200,
    playState: "running",
  });
  const zeroDurWaapi = createFakeAnimation({
    target: liveOrb,
    duration: 0,
    currentTime: 0,
    playState: "running",
  });

  const doc = createFakeDoc([
    liveAnim,
    dormantWaapi1,
    dormantWaapi2,
    finishedWaapi,
    removedWaapi,
    detachedAnim,
    zeroBoxAnim,
    hiddenAnim,
    zeroDurWaapi,
  ]);

  const ctrl = createAnimationController({
    doc,
    win: null,
    isOverlayNode: () => false,
    cssPath: (el) => `#${el.id}`,
    quickLabel: (el) => `${el.tagName.toLowerCase()}#${el.id}`,
  });

  // Opening inspector shows ONLY the genuinely running visible animation
  const openSnap = ctrl.setOpen(true);
  assert.equal(openSnap.tracks.length, 1);
  assert.equal(openSnap.tracks[0].name, "demoPulseOrb");

  // Pressing Freeze/Pause freezes the live animation and keeps it visible, without adopting dormant ghosts
  const pausedSnap = ctrl.setPaused(true);
  assert.equal(pausedSnap.tracks.length, 1);
  assert.equal(pausedSnap.tracks[0].name, "demoPulseOrb");
  assert.equal(pausedSnap.tracks[0].playState, "paused");

  // Reset resumes the live animation and still never surfaces dormant ghosts
  const resetSnap = ctrl.reset();
  assert.equal(resetSnap.tracks.length, 1);
  assert.equal(resetSnap.tracks[0].playState, "running");

  // If the only live animation finishes without Redline holding it, inspector becomes cleanly empty
  liveAnim.playState = "finished";
  const emptySnap = ctrl.refresh();
  assert.equal(emptySnap.tracks.length, 0);

  ctrl.destroy();
});


