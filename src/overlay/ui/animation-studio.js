/**
 * Floating Animation Inspector & Slow-Motion Studio UI.
 * Built for the lazy-loaded `motion` chunk: provides global playbackRate slow-motion
 * (1× / 0.5× / 0.25× / 0.1×), Pause/Freeze, Auto-Catch Next Transition, precision
 * timeline scrubbing, ±1-frame stepping, live track inspection, and 1-click "Pin Frozen Frame".
 */

import { el, clear, svgIcon, makeDraggable } from "./dom-builder.js";
import {
  ANIMATION_SPEED_PRESETS,
  formatPlaybackRate,
  formatTimeMs,
} from "../core/animation-meta.js";
import { createAnimationController } from "../core/animation-inspector.js";
import { cssPath, quickLabel, isOverlayNode } from "../core/dom.js";

export function createAnimationStudio(root, { t, actions, onStateChange }) {
  let card = null;
  let unbindDrag = null;
  let isScrubbing = false;
  let lastTrackSignature = "";
  let lastPausedIcon = null;
  let lastTelemetryKey = "";
  let telemetryChipEls = [];
  let rowNodes = new Map();

  // Cached DOM refs for zero-flicker live sync
  let countBadge = null;
  let pauseBtn = null;
  let pauseIconWrap = null;
  let pauseLabel = null;
  let catchBtn = null;
  let speedBtns = new Map();
  let scopeChip = null;
  let scopeLabel = null;
  let scopeClearBtn = null;
  let rangeInput = null;
  let timeReadout = null;
  let frameTelemetry = null;
  let listHost = null;
  let pickPinBtn = null;
  let pickPinLabel = null;
  let resetBtn = null;
  let isPicking = false;

  const controller = createAnimationController({
    doc: document,
    win: window,
    isOverlayNode,
    cssPath,
    quickLabel,
    onUpdate: (snap) => {
      emitExternalState(snap);
      if (card && snap.open) syncView(snap);
    },
    onCaught: (track) => {
      actions.showToast?.(
        t("motionCaughtToast", "Frozen mid-frame: {name} ({pct}%)", {
          name: track.name,
          pct: track.progressPct,
        })
      );
    },
  });

  function emitExternalState(snap) {
    if (typeof onStateChange !== "function") return;
    onStateChange({
      open: snap.open,
      paused: snap.paused,
      rate: snap.rate,
      catchNext: snap.catchNext,
      activeCount: snap.metrics.activeCount,
      currentTimeMs: snap.metrics.currentTimeMs,
      maxDurationMs: snap.metrics.maxDurationMs,
      progressPct: snap.metrics.progressPct,
      isModified: snap.isModified,
    });
  }

  function buildCard() {
    if (card) return card;

    countBadge = el("span", { class: "rl-motion-count", text: "0" });

    const refreshBtn = el(
      "button",
      {
        type: "button",
        class: "rl-icon-btn rl-motion-hdr-btn",
        "aria-label": t("motionRefresh"),
        title: t("motionRefresh"),
        onclick: () => controller.refresh(),
      },
      [svgIcon("refresh", 14)]
    );

    const closeBtn = el(
      "button",
      {
        type: "button",
        class: "rl-icon-btn rl-motion-hdr-btn",
        "aria-label": t("close"),
        title: t("close"),
        onclick: () => close(),
      },
      [svgIcon("close", 14)]
    );

    const header = el("div", { class: "rl-motion-hdr" }, [
      el("div", { class: "rl-motion-title-wrap" }, [
        svgIcon("motion", 15),
        el("span", { class: "rl-motion-title", text: t("motionTitle") }),
        countBadge,
      ]),
      el("div", { class: "rl-motion-hdr-actions" }, [refreshBtn, closeBtn]),
    ]);

    pauseIconWrap = el("span", { class: "rl-motion-icon-wrap" }, [svgIcon("pause", 13)]);
    lastPausedIcon = false;
    pauseLabel = el("span", { text: t("motionFreeze") });
    pauseBtn = el(
      "button",
      {
        type: "button",
        class: "rl-motion-play-btn",
        "data-rl-action": "motion-toggle-pause",
        title: t("motionFreezeTip"),
        onclick: () => controller.togglePaused(),
      },
      [pauseIconWrap, pauseLabel]
    );

    const stepBackBtn = el(
      "button",
      {
        type: "button",
        class: "rl-motion-step-btn",
        "data-rl-action": "motion-step-back",
        "aria-label": t("motionStepBack"),
        title: t("motionStepBack"),
        onclick: (ev) => controller.stepFrames(ev.shiftKey ? -5 : -1),
      },
      [svgIcon("stepBack", 12), el("span", { text: "-1f" })]
    );

    const stepFwdBtn = el(
      "button",
      {
        type: "button",
        class: "rl-motion-step-btn",
        "data-rl-action": "motion-step-fwd",
        "aria-label": t("motionStepFwd"),
        title: t("motionStepFwd"),
        onclick: (ev) => controller.stepFrames(ev.shiftKey ? 5 : 1),
      },
      [el("span", { text: "+1f" }), svgIcon("stepFwd", 12)]
    );

    const speedGroup = el("div", {
      class: "rl-motion-speeds",
      role: "group",
      "aria-label": t("motionSpeedLabel"),
    });
    speedBtns.clear();
    for (const preset of ANIMATION_SPEED_PRESETS) {
      const btn = el("button", {
        type: "button",
        class: "rl-motion-speed-btn",
        "data-rl-speed": String(preset),
        text: formatPlaybackRate(preset),
        onclick: () => controller.setRate(preset),
      });
      speedBtns.set(preset, btn);
      speedGroup.appendChild(btn);
    }

    catchBtn = el(
      "button",
      {
        type: "button",
        class: "rl-motion-catch-btn",
        "data-rl-action": "motion-catch-next",
        title: t("motionCatchNextTip"),
        onclick: () => {
          const snap = controller.getSnapshot();
          const next = !snap.catchNext;
          controller.setCatchNext(next);
          if (next) actions.showToast?.(t("motionCatchArmedToast"));
        },
      },
      [svgIcon("focus", 13), el("span", { text: t("motionCatchNext") })]
    );

    const transport = el("div", { class: "rl-motion-transport" }, [
      el("div", { class: "rl-motion-transport-row" }, [
        pauseBtn,
        el("div", { class: "rl-motion-steps" }, [stepBackBtn, stepFwdBtn]),
        catchBtn,
      ]),
      el("div", { class: "rl-motion-speed-row" }, [
        el("span", { class: "rl-motion-speed-lbl", text: t("motionSpeedLabel") }),
        speedGroup,
      ]),
    ]);

    scopeLabel = el("span", { class: "rl-motion-scope-txt", text: t("motionAllTracks") });
    scopeClearBtn = el(
      "button",
      {
        type: "button",
        class: "rl-motion-scope-clear",
        "aria-label": t("motionAllTracks"),
        title: t("motionAllTracks"),
        onclick: () => controller.focusTrack(null),
      },
      [svgIcon("close", 10)]
    );
    scopeChip = el("span", { class: "rl-motion-scope-chip" }, [scopeLabel, scopeClearBtn]);
    timeReadout = el("span", { class: "rl-motion-time", text: "0ms / 1000ms · 0%" });

    rangeInput = el("input", {
      type: "range",
      class: "rl-motion-range",
      min: "0",
      max: "1000",
      step: "1",
      value: "0",
      "aria-label": t("motionScrubberLabel"),
      onpointerdown: () => {
        isScrubbing = true;
      },
      onpointerup: () => {
        isScrubbing = false;
      },
      oninput: (ev) => {
        controller.scrubTo(Number(ev.target.value));
      },
      onchange: (ev) => {
        isScrubbing = false;
        controller.scrubTo(Number(ev.target.value));
      },
    });

    frameTelemetry = el("div", { class: "rl-motion-telemetry" });

    const scrubber = el("div", { class: "rl-motion-scrubber" }, [
      el("div", { class: "rl-motion-scrubber-meta" }, [scopeChip, timeReadout]),
      rangeInput,
      frameTelemetry,
    ]);

    listHost = el("div", { class: "rl-motion-list", role: "list" });

    pickPinLabel = el("span", { text: t("motionFreezeAndPick", "Freeze & Pick Element") });
    pickPinBtn = el(
      "button",
      {
        type: "button",
        class: "rl-btn rl-btn-primary rl-motion-pick-btn",
        "data-rl-action": "motion-freeze-pick",
        "aria-pressed": "false",
        onclick: (ev) => {
          ev.stopPropagation();
          if (!isPicking) controller.setPaused(true);
          actions.freezeAndPick?.();
        },
      },
      [svgIcon("focus", 14), pickPinLabel]
    );

    resetBtn = el(
      "button",
      {
        type: "button",
        class: "rl-btn rl-btn-ghost rl-motion-reset-btn",
        "data-rl-action": "motion-reset",
        onclick: (ev) => {
          ev.stopPropagation();
          actions.resetMotionInspector ? actions.resetMotionInspector() : controller.reset();
        },
      },
      [svgIcon("refresh", 13), el("span", { text: t("motionReset", "Resume 1×") })]
    );

    const footer = el("div", { class: "rl-motion-ftr" }, [pickPinBtn, resetBtn]);

    card = el(
      "section",
      {
        class: "rl-motion-studio",
        role: "dialog",
        "aria-label": t("motionTitle", "Animation Inspector"),
        tabindex: "-1",
      },
      [header, transport, scrubber, listHost, footer]
    );

    card.addEventListener("click", (ev) => {
      ev.stopPropagation();
    });

    card.addEventListener("keydown", (ev) => {
      if (ev.key === " " && ev.target?.tagName !== "BUTTON") {
        ev.preventDefault();
        controller.togglePaused();
      } else if (ev.key === "ArrowLeft" && ev.target !== rangeInput) {
        ev.preventDefault();
        controller.stepFrames(ev.shiftKey ? -5 : -1);
      } else if (ev.key === "ArrowRight" && ev.target !== rangeInput) {
        ev.preventDefault();
        controller.stepFrames(ev.shiftKey ? 5 : 1);
      }
    });

    unbindDrag = makeDraggable(card, header);
    root.appendChild(card);
    return card;
  }

  function kindTagText(kind) {
    if (kind === "css-transition") return "TRANS";
    if (kind === "css-animation") return "ANIM";
    return "WAAPI";
  }

  function formatTrackTime(track) {
    const dur = track.durationMs || track.totalDurationMs || 0;
    const displayMs =
      track.isInfinite && track.durationMs > 0
        ? Math.max(0, track.currentTimeMs - (track.delayMs || 0)) % track.durationMs
        : track.currentTimeMs;
    return `${formatTimeMs(displayMs)} / ${formatTimeMs(dur)}`;
  }

  function buildTrackRow(track, focusedId) {
    const isFocused = focusedId === track.id;
    const progressFill = el("span", {
      class: "rl-motion-bar-fill",
      style: { width: `${track.progressPct}%` },
    });
    const timeEl = el("span", {
      class: "rl-motion-track-time",
      text: formatTrackTime(track),
    });
    const stateEl = el("span", {
      class: `rl-motion-track-state is-${track.playState}`,
      text: track.playState === "paused" ? t("motionPausedBadge") : `${track.progressPct}%`,
    });

    const pinBtn = el(
      "button",
      {
        type: "button",
        class: "rl-motion-pin-btn",
        "data-rl-action": "motion-pin-track",
        title: t("motionPinTrackTip"),
        onclick: (ev) => {
          ev.stopPropagation();
          actions.clearHighlight?.();
          const payload = controller.freezeTrackForPin(track.id);
          if (payload && payload.target) {
            actions.pinFrozenAnimation?.(payload);
          }
        },
      },
      [svgIcon("comment", 12), el("span", { text: t("motionPinFrame") })]
    );

    const row = el(
      "div",
      {
        class: `rl-motion-track${isFocused ? " is-focused" : ""}`,
        role: "listitem",
        dataset: { trackId: track.id, kind: track.kind },
        onmouseenter: () => {
          if (track.target) actions.highlightElement?.(track.target);
        },
        onmouseleave: () => {
          actions.clearHighlight?.();
        },
        onclick: () => {
          const cur = controller.getSnapshot().focusedId;
          controller.focusTrack(cur === track.id ? null : track.id);
        },
      },
      [
        el("div", { class: "rl-motion-track-top" }, [
          el("span", { class: `rl-motion-kind is-${track.kind}`, text: kindTagText(track.kind) }),
          el("span", { class: "rl-motion-track-name", text: track.name, title: track.name }),
          stateEl,
          pinBtn,
        ]),
        el("div", { class: "rl-motion-track-sub" }, [
          el("span", {
            class: "rl-motion-track-sel",
            text: track.selector || track.label || "element",
            title: track.selector || track.label || "",
          }),
          timeEl,
        ]),
        el("div", { class: "rl-motion-bar" }, [progressFill]),
      ]
    );

    rowNodes.set(track.id, { row, progressFill, timeEl, stateEl });
    return row;
  }

  function syncView(snap) {
    if (!card) return;
    const { metrics, tracks, paused, rate, catchNext, focusedId, isModified } = snap;

    countBadge.textContent = String(metrics.activeCount);
    countBadge.classList.toggle("has-items", metrics.activeCount > 0);

    pauseBtn.classList.toggle("is-frozen", paused);
    if (lastPausedIcon !== paused) {
      lastPausedIcon = paused;
      clear(pauseIconWrap);
      pauseIconWrap.appendChild(svgIcon(paused ? "play" : "pause", 13));
    }
    pauseLabel.textContent = paused ? t("motionResume") : t("motionFreeze");

    catchBtn.classList.toggle("is-armed", catchNext);
    catchBtn.setAttribute("aria-pressed", catchNext ? "true" : "false");

    for (const [preset, btn] of speedBtns.entries()) {
      const active = Math.abs(rate - preset) < 0.005;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    }

    const focusedTrack = metrics.focusedTrack;
    scopeChip.classList.toggle("is-scoped", Boolean(focusedTrack));
    scopeLabel.textContent = focusedTrack ? focusedTrack.name : t("motionAllTracks");
    scopeClearBtn.style.display = focusedTrack ? "" : "none";

    const maxMs = Math.max(100, metrics.maxDurationMs);
    rangeInput.max = String(maxMs);
    rangeInput.disabled = metrics.activeCount === 0;
    if (!isScrubbing) {
      rangeInput.value = String(Math.min(maxMs, Math.max(0, metrics.currentTimeMs)));
    }
    timeReadout.textContent = `${formatTimeMs(metrics.currentTimeMs)} / ${formatTimeMs(maxMs)} · ${metrics.progressPct}%`;

    // Live mid-frame computed telemetry strip (reuse chip nodes in-place for zero DOM churn)
    const inspectTrack = focusedTrack || tracks[0] || null;
    const chips = [];
    if (inspectTrack) {
      if (inspectTrack.easing && inspectTrack.easing !== "linear") {
        chips.push(inspectTrack.easing);
      }
      const cf = inspectTrack.computedAtFrame;
      if (cf?.opacity != null) chips.push(`opacity: ${cf.opacity}`);
      if (cf?.transform) {
        const shortTf = cf.transform.length > 34 ? `${cf.transform.slice(0, 33)}…` : cf.transform;
        chips.push(`transform: ${shortTf}`);
      }
    }
    const visibleChips = chips.slice(0, 3);
    const telemetryKey = visibleChips.join("\u001f");
    if (telemetryKey !== lastTelemetryKey) {
      lastTelemetryKey = telemetryKey;
      if (visibleChips.length === 0) {
        frameTelemetry.style.display = "none";
      } else {
        frameTelemetry.style.display = "flex";
        for (let i = 0; i < visibleChips.length; i += 1) {
          let chipEl = telemetryChipEls[i];
          if (!chipEl) {
            chipEl = el("span", { class: "rl-motion-chip" });
            telemetryChipEls.push(chipEl);
            frameTelemetry.appendChild(chipEl);
          }
          chipEl.textContent = visibleChips[i];
          chipEl.title = visibleChips[i];
          chipEl.style.display = "";
        }
        for (let i = visibleChips.length; i < telemetryChipEls.length; i += 1) {
          telemetryChipEls[i].style.display = "none";
        }
      }
    }

    resetBtn.disabled = !isModified && !focusedId;

    // Track list reconciliation without disrupting focus/hover on pause or track focus changes
    const sig =
      tracks.length === 0
        ? "empty"
        : tracks.map((tr) => `${tr.id}:${tr.name}:${tr.selector}`).join("|");

    if (sig !== lastTrackSignature) {
      lastTrackSignature = sig;
      rowNodes.clear();
      clear(listHost);
      if (tracks.length === 0) {
        listHost.appendChild(
          el("div", { class: "rl-motion-empty" }, [
            el("p", { class: "rl-motion-empty-title", text: t("motionEmptyTitle") }),
            el("p", { class: "rl-motion-empty-hint", text: t("motionEmptyHint") }),
          ])
        );
      } else {
        for (const track of tracks) {
          listHost.appendChild(buildTrackRow(track, focusedId));
        }
      }
    } else if (tracks.length > 0) {
      for (const track of tracks) {
        const refs = rowNodes.get(track.id);
        if (!refs) continue;
        refs.row.classList.toggle("is-focused", focusedId === track.id);
        refs.progressFill.style.width = `${track.progressPct}%`;
        refs.timeEl.textContent = formatTrackTime(track);
        refs.stateEl.className = `rl-motion-track-state is-${track.playState}`;
        refs.stateEl.textContent = track.playState === "paused" ? t("motionPausedBadge") : `${track.progressPct}%`;
      }
    }
  }

  function syncPickingUi() {
    if (!pickPinBtn || !pickPinLabel) return;
    pickPinBtn.classList.toggle("is-picking", isPicking);
    pickPinBtn.setAttribute("aria-pressed", isPicking ? "true" : "false");
    pickPinLabel.textContent = isPicking
      ? t("motionPickingActive", "Click element… (Esc)")
      : t("motionFreezeAndPick", "Freeze & Pick Element");
  }

  function setPicking(nextPicking) {
    isPicking = Boolean(nextPicking);
    syncPickingUi();
  }

  function open() {
    buildCard();
    card.classList.add("is-open");
    syncPickingUi();
    const snap = controller.setOpen(true);
    syncView(snap);
  }

  function close() {
    actions.clearHighlight?.();
    if (card) card.classList.remove("is-open");
    controller.setOpen(false);
  }

  function toggle() {
    if (isOpen()) close();
    else open();
  }

  function isOpen() {
    return Boolean(card && card.classList.contains("is-open"));
  }

  function destroy() {
    actions.clearHighlight?.();
    controller.destroy();
    if (unbindDrag) unbindDrag();
    unbindDrag = null;
    if (card) card.remove();
    card = null;
    rowNodes.clear();
    telemetryChipEls = [];
    lastPausedIcon = null;
    lastTelemetryKey = "";
    lastTrackSignature = "";
  }

  return {
    open,
    close,
    toggle,
    isOpen,
    refresh: () => controller.refresh(),
    setRate: (rate) => controller.setRate(rate),
    setPaused: (paused) => controller.setPaused(paused),
    togglePaused: () => controller.togglePaused(),
    setCatchNext: (armed) => controller.setCatchNext(armed),
    scrubTo: (ms) => controller.scrubTo(ms),
    stepFrames: (n) => controller.stepFrames(n),
    reset: () => controller.reset(),
    freezeTrackForPin: (id) => controller.freezeTrackForPin(id),
    pickElement: (targetEl) => controller.pickElement(targetEl),
    setPicking,
    getActiveFrameForElement: (elTarget) => controller.getActiveFrameForElement(elTarget),
    getSnapshot: () => controller.getSnapshot(),
    destroy,
  };
}
