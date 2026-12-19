import { el, clear, svgIcon } from "./dom-builder.js";
import { locate } from "../core/dom.js";
import { captureElementCrop, loadImageElement } from "../core/capture.js";
import { createFrameScheduler } from "../core/raf.js";
import {
  clampSplitRatio,
  clampOnionOpacity,
  computeDiffStageRect,
  computePixelDelta,
} from "../core/baseline-diff.js";
import { blobToDataUrl } from "../core/baseline-diff-meta.js";

const DIFF_SAMPLE_MAX_EDGE = 420;

async function convertBlobUrlToDataUrl(url, imageBlob = null) {
  if (imageBlob) {
    const direct = await blobToDataUrl(imageBlob);
    if (direct) return direct;
  }
  if (typeof url !== "string" || !url.startsWith("blob:") || typeof fetch !== "function" || typeof FileReader !== "function") {
    return "";
  }
  try {
    const res = await fetch(url);
    if (!res.ok) return "";
    const blob = await res.blob();
    return await blobToDataUrl(blob);
  } catch {
    return "";
  }
}

export function createVisualDiff(root, { store, t, actions, apiBase = "" }) {
  let layer = null;
  let stageEl = null;
  let beforeImg = null;
  let elBox = null;
  let diffCanvas = null;
  let dividerEl = null;
  let beforeCorner = null;
  let afterCorner = null;
  let hudEl = null;
  let hudTitleEl = null;
  let hudSizeDeltaEl = null;
  let readoutEl = null;
  let deltaBadgeEl = null;
  let onionRangeEl = null;
  let rescanBtnEl = null;
  let blinkBtnEl = null;
  let acceptBtnEl = null;
  let acceptLabelEl = null;
  let followUpBtnEl = null;
  let followUpLabelEl = null;
  let closeBtnEl = null;
  let segEl = null;
  let modeBtns = {};
  let hudBuilt = false;

  let activeBaseline = null;
  let activeTarget = null;
  let compareMode = "split"; // split | onion | diff
  let splitRatio = 0.5;
  let onionOpacity = 0.55;
  let blinkActive = false;
  let lastStageRect = null;
  let dragPointerId = null;
  let pendingClientX = 0;
  let dragRafId = 0;
  let pixelDeltaInfo = null; // { changedPercent, changedPixels, totalPixels, diffRgba, width, height }
  let computingDelta = false;
  let computeToken = 0;
  let resizeObserver = null;

  const positionScheduler = createFrameScheduler(syncStageGeometry, 60);

  function isOpen() {
    return Boolean(layer && activeBaseline);
  }

  function applyVisualState() {
    if (!stageEl || !beforeImg || !dividerEl) return;
    const width = lastStageRect?.width || stageEl.offsetWidth || 200;

    stageEl.dataset.diffMode = compareMode;

    if (compareMode === "split") {
      const ratio = blinkActive ? 1 : splitRatio;
      const rightInsetPct = (1 - ratio) * 100;
      const dividerX = Math.round(ratio * width);
      beforeImg.style.display = "block";
      beforeImg.style.opacity = "1";
      beforeImg.style.clipPath = `inset(0 ${rightInsetPct.toFixed(3)}% 0 0)`;
      dividerEl.style.display = "block";
      dividerEl.style.transform = `translate3d(${dividerX}px, 0, 0)`;
      if (diffCanvas) diffCanvas.style.display = "none";
      if (beforeCorner) beforeCorner.style.opacity = ratio < 0.14 ? "0" : "1";
      if (afterCorner) afterCorner.style.opacity = ratio > 0.86 ? "0" : "1";
      if (readoutEl) readoutEl.textContent = `${Math.round(ratio * 100)}%`;
    } else if (compareMode === "onion") {
      const alpha = blinkActive ? 1 : onionOpacity;
      beforeImg.style.display = "block";
      beforeImg.style.clipPath = "none";
      beforeImg.style.opacity = alpha.toFixed(3);
      dividerEl.style.display = "none";
      if (diffCanvas) diffCanvas.style.display = "none";
      if (beforeCorner) beforeCorner.style.opacity = alpha > 0.08 ? "1" : "0.35";
      if (afterCorner) afterCorner.style.opacity = alpha < 0.92 ? "1" : "0.35";
      if (readoutEl) readoutEl.textContent = `${Math.round(alpha * 100)}%`;
      if (onionRangeEl) onionRangeEl.value = String(Math.round(onionOpacity * 100));
    } else {
      // Pixel Diff heatmap mode
      beforeImg.style.display = pixelDeltaInfo ? "none" : "block";
      beforeImg.style.clipPath = "none";
      beforeImg.style.opacity = pixelDeltaInfo ? "0" : "0.45";
      dividerEl.style.display = "none";
      if (diffCanvas) diffCanvas.style.display = pixelDeltaInfo ? "block" : "none";
      if (beforeCorner) beforeCorner.style.opacity = "0";
      if (afterCorner) afterCorner.style.opacity = "0";
      if (readoutEl) {
        readoutEl.textContent = computingDelta
          ? t("diffComputing", "Analyzing…")
          : pixelDeltaInfo
            ? `Δ ${pixelDeltaInfo.changedPercent.toFixed(1)}%`
            : "—";
      }
    }

    if (blinkBtnEl) {
      blinkBtnEl.classList.toggle("is-active", blinkActive);
      blinkBtnEl.setAttribute("aria-pressed", String(blinkActive));
    }
    if (deltaBadgeEl) {
      if (computingDelta) {
        deltaBadgeEl.textContent = "Δ …";
        deltaBadgeEl.dataset.state = "loading";
      } else if (pixelDeltaInfo) {
        const pct = pixelDeltaInfo.changedPercent;
        deltaBadgeEl.textContent = pct === 0 ? t("diffExactMatch", "0.0% match") : `Δ ${pct.toFixed(1)}%`;
        deltaBadgeEl.dataset.state = pct === 0 ? "match" : "changed";
      } else {
        deltaBadgeEl.textContent = "";
        deltaBadgeEl.dataset.state = "idle";
      }
    }
  }

  function syncStageGeometry() {
    if (!isOpen() || !stageEl || !hudEl) return;
    const liveEl = activeTarget && activeTarget.isConnected ? activeTarget : locate(activeBaseline.selector);
    if (!liveEl) return;
    activeTarget = liveEl;

    const liveRect = liveEl.getBoundingClientRect();
    const stageRect = computeDiffStageRect(liveRect, activeBaseline, {
      width: window.innerWidth,
      height: window.innerHeight,
    });
    lastStageRect = stageRect;

    stageEl.style.transform = `translate3d(${stageRect.left}px, ${stageRect.top}px, 0)`;
    stageEl.style.width = `${stageRect.width}px`;
    stageEl.style.height = `${stageRect.height}px`;

    if (elBox) {
      elBox.style.transform = `translate3d(${stageRect.offsetX}px, ${stageRect.offsetY}px, 0)`;
      elBox.style.width = `${stageRect.elWidth}px`;
      elBox.style.height = `${stageRect.elHeight}px`;
    }

    // Align floating HUD cleanly with stage left edge while staying inside viewport
    const hudW = hudEl.offsetWidth || 440;
    const preferredLeft = stageRect.width >= hudW ? Math.round(stageRect.hudCenterX - hudW / 2) : stageRect.left;
    const hudLeft = Math.max(12, Math.min(window.innerWidth - hudW - 12, preferredLeft));
    hudEl.style.transform = `translate3d(${hudLeft}px, ${Math.round(stageRect.hudTop)}px, 0)`;

    applyVisualState();
  }

  async function computeLivePixelDelta() {
    if (!isOpen() || !activeBaseline?.dataUrl) return null;
    const liveEl = activeTarget && activeTarget.isConnected ? activeTarget : locate(activeBaseline.selector);
    if (!liveEl) return null;

    const token = ++computeToken;
    computingDelta = true;
    applyVisualState();

    try {
      const afterShot = await captureElementCrop(liveEl, {
        apiBase,
        preset: store.getState().settings.capturePreset,
        matchBaseline: activeBaseline,
        timeoutMs: 4500,
      });
      if (token !== computeToken || !isOpen() || !afterShot?.dataUrl) {
        return null;
      }

      const loadBefore = async () => {
        try {
          return await loadImageElement(activeBaseline.dataUrl);
        } catch (err) {
          const fallbackUrl = await convertBlobUrlToDataUrl(activeBaseline.dataUrl, activeBaseline._imageBlob || activeBaseline.imageBlob || null);
          if (!fallbackUrl) throw err;
          activeBaseline = { ...activeBaseline, dataUrl: fallbackUrl };
          if (beforeImg) beforeImg.src = fallbackUrl;
          return await loadImageElement(fallbackUrl);
        }
      };
      const [imgBefore, imgAfter] = await Promise.all([
        loadBefore(),
        loadImageElement(afterShot.dataUrl),
      ]);
      if (token !== computeToken || !isOpen()) return null;

      const natW = Math.max(1, imgBefore.naturalWidth || activeBaseline.width || 120);
      const natH = Math.max(1, imgBefore.naturalHeight || activeBaseline.height || 60);
      const longest = Math.max(natW, natH);
      const scale = longest > DIFF_SAMPLE_MAX_EDGE ? DIFF_SAMPLE_MAX_EDGE / longest : 1;
      const w = Math.max(8, Math.round(natW * scale));
      const h = Math.max(8, Math.round(natH * scale));

      const cBefore = document.createElement("canvas");
      cBefore.width = w;
      cBefore.height = h;
      const ctxB = cBefore.getContext("2d", { willReadFrequently: true });
      ctxB.drawImage(imgBefore, 0, 0, w, h);
      const dataB = ctxB.getImageData(0, 0, w, h).data;

      const cAfter = document.createElement("canvas");
      cAfter.width = w;
      cAfter.height = h;
      const ctxA = cAfter.getContext("2d", { willReadFrequently: true });
      ctxA.drawImage(imgAfter, 0, 0, w, h);
      const dataA = ctxA.getImageData(0, 0, w, h).data;

      const result = computePixelDelta(dataB, dataA, { threshold: 22 });
      if (token !== computeToken || !isOpen()) return null;

      pixelDeltaInfo = { ...result, width: w, height: h };
      if (diffCanvas) {
        diffCanvas.width = w;
        diffCanvas.height = h;
        const dctx = diffCanvas.getContext("2d");
        if (dctx && result.diffRgba.length === w * h * 4) {
          const imgData = new ImageData(result.diffRgba, w, h);
          dctx.putImageData(imgData, 0, 0);
        }
      }
      return pixelDeltaInfo;
    } catch {
      return null;
    } finally {
      if (token === computeToken) {
        computingDelta = false;
        applyVisualState();
      }
    }
  }

  function setMode(nextMode) {
    if (nextMode !== "split" && nextMode !== "onion" && nextMode !== "diff") return;
    compareMode = nextMode;
    blinkActive = false;
    rebuildHudControls();
    applyVisualState();
    if (nextMode === "diff" && !pixelDeltaInfo && !computingDelta) {
      void computeLivePixelDelta();
    }
  }

  function updateSplitFromClientX(clientX) {
    if (!lastStageRect || lastStageRect.width <= 0) return;
    const raw = (clientX - lastStageRect.left) / lastStageRect.width;
    splitRatio = clampSplitRatio(raw);
    blinkActive = false;
    applyVisualState();
  }

  function onStagePointerDown(ev) {
    if (compareMode !== "split" || ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    dragPointerId = ev.pointerId;
    pendingClientX = ev.clientX;
    if (stageEl && typeof stageEl.setPointerCapture === "function") {
      try {
        stageEl.setPointerCapture(ev.pointerId);
      } catch {
      }
    }
    stageEl.classList.add("is-scrubbing");
    updateSplitFromClientX(ev.clientX);
  }

  function onStagePointerMove(ev) {
    if (dragPointerId === null || ev.pointerId !== dragPointerId) return;
    pendingClientX = ev.clientX;
    if (!dragRafId) {
      dragRafId = window.requestAnimationFrame(() => {
        dragRafId = 0;
        if (dragPointerId !== null) {
          updateSplitFromClientX(pendingClientX);
        }
      });
    }
  }

  function onStagePointerUp(ev) {
    if (dragPointerId === null || ev.pointerId !== dragPointerId) return;
    if (dragRafId) {
      window.cancelAnimationFrame(dragRafId);
      dragRafId = 0;
    }
    updateSplitFromClientX(ev.clientX);
    dragPointerId = null;
    if (stageEl) {
      stageEl.classList.remove("is-scrubbing");
      if (typeof stageEl.releasePointerCapture === "function") {
        try {
          stageEl.releasePointerCapture(ev.pointerId);
        } catch {
        }
      }
    }
  }

  function onKeyDown(ev) {
    if (!isOpen()) return;
    const tag = ev.target?.tagName;
    if (tag === "TEXTAREA" || (tag === "INPUT" && ev.target?.type !== "range")) return;

    if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      actions.closeVisualDiff();
      return;
    }
    if (ev.key === "1") {
      ev.preventDefault();
      setMode("split");
    } else if (ev.key === "2") {
      ev.preventDefault();
      setMode("onion");
    } else if (ev.key === "3") {
      ev.preventDefault();
      setMode("diff");
    } else if (ev.key === " ") {
      ev.preventDefault();
      blinkActive = !blinkActive;
      applyVisualState();
    } else if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") {
      ev.preventDefault();
      const step = ev.shiftKey ? 0.1 : 0.02;
      const dir = ev.key === "ArrowRight" ? 1 : -1;
      blinkActive = false;
      if (compareMode === "split") {
        splitRatio = clampSplitRatio(splitRatio + dir * step);
      } else if (compareMode === "onion") {
        onionOpacity = clampOnionOpacity(onionOpacity + dir * step);
      }
      applyVisualState();
    }
  }

  const onViewportChange = () => positionScheduler.schedule();

  function rebuildHudControls() {
    if (!hudEl || !activeBaseline) return;
    const titleText = activeBaseline.label || activeBaseline.selector || t("diffTitle", "Visual Diff");
    const sizeDelta = lastStageRect?.sizeDelta;
    const hasSizeDelta = sizeDelta && (sizeDelta.dw !== 0 || sizeDelta.dh !== 0);
    const sizeText = hasSizeDelta
      ? `${sizeDelta.dw >= 0 ? "+" : ""}${sizeDelta.dw}×${sizeDelta.dh >= 0 ? "+" : ""}${sizeDelta.dh}px`
      : "";

    const modes = [
      { id: "split", label: t("diffModeSplit", "Split") },
      { id: "onion", label: t("diffModeOnion", "Onion") },
      { id: "diff", label: t("diffModePixel", "Diff") },
    ];

    if (!hudBuilt) {
      clear(hudEl);
      modeBtns = {};

      segEl = el("div", { class: "rl-seg-sm", role: "tablist", "aria-label": t("diffModesAria", "Comparison modes") });
      for (const m of modes) {
        const btn = el("button", {
          class: "rl-seg-btn",
          type: "button",
          role: "tab",
          text: m.label,
          onClick: () => setMode(m.id),
        });
        modeBtns[m.id] = btn;
        segEl.appendChild(btn);
      }

      readoutEl = el("span", { class: "rl-diff-readout", text: "" });
      deltaBadgeEl = el("span", { class: "rl-diff-delta", text: "" });

      onionRangeEl = el("input", {
        class: "rl-diff-range",
        type: "range",
        min: "0",
        max: "100",
        step: "1",
        value: String(Math.round(onionOpacity * 100)),
        "aria-label": t("diffOpacityAria", "Baseline opacity"),
        onInput: (ev) => {
          onionOpacity = clampOnionOpacity(Number(ev.target.value) / 100);
          blinkActive = false;
          applyVisualState();
        },
      });

      rescanBtnEl = el(
        "button",
        {
          class: "rl-icon-btn",
          type: "button",
          title: t("diffRescan", "Recalculate pixel diff"),
          onClick: () => {
            pixelDeltaInfo = null;
            void computeLivePixelDelta();
          },
        },
        [svgIcon("refresh", 13)]
      );

      blinkBtnEl = el("button", {
        class: "rl-btn is-sm",
        type: "button",
        title: t("diffBlinkHint", "Toggle full Before snapshot (Space)"),
        text: t("diffBlink", "Before"),
        onClick: () => {
          blinkActive = !blinkActive;
          applyVisualState();
        },
      });

      const controlCluster = el("div", { class: "rl-diff-controls" }, [
        onionRangeEl,
        readoutEl,
        rescanBtnEl,
        blinkBtnEl,
      ]);

      hudTitleEl = el("span", { class: "rl-diff-title" });
      hudSizeDeltaEl = el("span", { class: "rl-diff-size-delta" });
      const metaWrap = el("div", { class: "rl-diff-meta" }, [
        hudTitleEl,
        hudSizeDeltaEl,
        deltaBadgeEl,
      ]);

      acceptLabelEl = el("span");
      acceptBtnEl = el(
        "button",
        {
          class: "rl-btn is-sm rl-diff-accept",
          type: "button",
          onClick: () => {
            if (activeBaseline) actions.acceptBaseline(activeBaseline.id);
          },
        },
        [svgIcon("check", 13), acceptLabelEl]
      );

      followUpLabelEl = el("span");
      followUpBtnEl = el(
        "button",
        {
          class: "rl-btn is-sm",
          type: "button",
          onClick: () => {
            if (!activeBaseline) return;
            const targetEl = activeTarget && activeTarget.isConnected ? activeTarget : locate(activeBaseline.selector);
            actions.closeVisualDiff();
            if (targetEl) actions.openComposerForTarget(targetEl, { preserveBaseline: true });
          },
        },
        [svgIcon("comment", 13), followUpLabelEl]
      );

      closeBtnEl = el(
        "button",
        {
          class: "rl-icon-btn",
          type: "button",
          onClick: () => actions.closeVisualDiff(),
        },
        [svgIcon("close", 14)]
      );

      const actionsWrap = el("div", { class: "rl-diff-actions" }, [
        acceptBtnEl,
        followUpBtnEl,
        closeBtnEl,
      ]);

      hudEl.appendChild(metaWrap);
      hudEl.appendChild(segEl);
      hudEl.appendChild(controlCluster);
      hudEl.appendChild(actionsWrap);
      hudBuilt = true;
    }

    hudTitleEl.title = titleText;
    hudTitleEl.textContent = titleText;
    hudSizeDeltaEl.textContent = sizeText;
    hudSizeDeltaEl.style.display = sizeText ? "" : "none";
    deltaBadgeEl.style.display = compareMode !== "diff" ? "" : "none";

    segEl.setAttribute("aria-label", t("diffModesAria", "Comparison modes"));
    for (const m of modes) {
      const btn = modeBtns[m.id];
      if (!btn) continue;
      const active = compareMode === m.id;
      btn.textContent = m.label;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    }

    onionRangeEl.style.display = compareMode === "onion" ? "" : "none";
    onionRangeEl.value = String(Math.round(onionOpacity * 100));
    onionRangeEl.setAttribute("aria-label", t("diffOpacityAria", "Baseline opacity"));

    rescanBtnEl.style.display = compareMode === "diff" ? "" : "none";
    rescanBtnEl.title = t("diffRescan", "Recalculate pixel diff");

    blinkBtnEl.style.display = compareMode !== "diff" ? "" : "none";
    blinkBtnEl.title = t("diffBlinkHint", "Toggle full Before snapshot (Space)");
    blinkBtnEl.textContent = t("diffBlink", "Before");
    blinkBtnEl.classList.toggle("is-active", blinkActive);

    acceptBtnEl.title = t("diffAcceptTitle", "Mark fix verified and clear baseline");
    acceptLabelEl.textContent = t("diffAccept", "Accept");
    followUpBtnEl.title = t("diffFollowUpTitle", "Add follow-up note on this element");
    followUpLabelEl.textContent = t("diffFollowUp", "Note");
    closeBtnEl.title = `${t("close", "Close")} (Esc)`;

    if (lastStageRect) {
      const hudW = hudEl.offsetWidth || 440;
      const preferredLeft = lastStageRect.width >= hudW ? Math.round(lastStageRect.hudCenterX - hudW / 2) : lastStageRect.left;
      const hudLeft = Math.max(12, Math.min(window.innerWidth - hudW - 12, preferredLeft));
      hudEl.style.transform = `translate3d(${hudLeft}px, ${Math.round(lastStageRect.hudTop)}px, 0)`;
    }
  }

  function close() {
    computeToken += 1;
    computingDelta = false;
    pixelDeltaInfo = null;
    dragPointerId = null;
    if (dragRafId) {
      window.cancelAnimationFrame(dragRafId);
      dragRafId = 0;
    }
    positionScheduler.cancel();
    window.removeEventListener("scroll", onViewportChange, true);
    window.removeEventListener("resize", onViewportChange);
    window.removeEventListener("keydown", onKeyDown, true);
    if (resizeObserver) {
      try {
        resizeObserver.disconnect();
      } catch {
      }
      resizeObserver = null;
    }
    if (layer) {
      layer.remove();
      layer = null;
    }
    stageEl = null;
    beforeImg = null;
    elBox = null;
    diffCanvas = null;
    dividerEl = null;
    beforeCorner = null;
    afterCorner = null;
    hudEl = null;
    hudTitleEl = null;
    hudSizeDeltaEl = null;
    readoutEl = null;
    deltaBadgeEl = null;
    onionRangeEl = null;
    rescanBtnEl = null;
    blinkBtnEl = null;
    acceptBtnEl = null;
    acceptLabelEl = null;
    followUpBtnEl = null;
    followUpLabelEl = null;
    closeBtnEl = null;
    segEl = null;
    modeBtns = {};
    hudBuilt = false;
    activeBaseline = null;
    activeTarget = null;
    lastStageRect = null;
    blinkActive = false;
  }

  function open(baseline, options = {}) {
    close();
    if (!baseline || !baseline.dataUrl) return false;
    const targetEl = baseline.selector ? locate(baseline.selector) : null;
    if (!targetEl) {
      actions.toast(t("diffTargetMissing", "Element not found on this page"));
      return false;
    }

    activeBaseline = baseline;
    activeTarget = targetEl;
    compareMode = options.mode === "onion" || options.mode === "diff" ? options.mode : "split";
    splitRatio = clampSplitRatio(options.splitRatio ?? 0.5);
    onionOpacity = clampOnionOpacity(options.onionOpacity ?? 0.55);
    blinkActive = false;

    if (typeof targetEl.scrollIntoView === "function") {
      const r = targetEl.getBoundingClientRect();
      if (r.top < 72 || r.bottom > window.innerHeight - 96) {
        targetEl.scrollIntoView({ behavior: "instant", block: "center" });
      }
    }

    layer = el("div", {
      class: "rl-diff-layer",
      role: "dialog",
      "aria-label": t("diffTitle", "Before / After Visual Diff"),
    });

    stageEl = el("div", {
      class: "rl-diff-stage",
      "data-diff-mode": compareMode,
    });
    stageEl.addEventListener("pointerdown", onStagePointerDown);
    stageEl.addEventListener("pointermove", onStagePointerMove);
    stageEl.addEventListener("pointerup", onStagePointerUp);
    stageEl.addEventListener("pointercancel", onStagePointerUp);

    beforeImg = el("img", {
      class: "rl-diff-before-img",
      src: baseline.dataUrl,
      alt: t("diffBeforeAlt", "Before baseline snapshot"),
      draggable: "false",
    });
    let beforeFallbackTried = false;
    beforeImg.addEventListener("error", () => {
      if (beforeFallbackTried || !activeBaseline?.dataUrl?.startsWith("blob:")) return;
      beforeFallbackTried = true;
      const failedUrl = activeBaseline.dataUrl;
      void convertBlobUrlToDataUrl(failedUrl, activeBaseline._imageBlob || activeBaseline.imageBlob || null).then((dataUrl) => {
        if (dataUrl && isOpen() && activeBaseline && activeBaseline.dataUrl === failedUrl) {
          activeBaseline = { ...activeBaseline, dataUrl };
          if (beforeImg) beforeImg.src = dataUrl;
        }
      });
    });

    diffCanvas = el("canvas", {
      class: "rl-diff-canvas",
      style: { display: "none" },
    });

    elBox = el("div", { class: "rl-diff-el-box" });

    beforeCorner = el("span", {
      class: "rl-diff-corner is-before",
      text: t("diffBeforeLabel", "Before"),
    });
    afterCorner = el("span", {
      class: "rl-diff-corner is-after",
      text: t("diffAfterLabel", "After · Live"),
    });

    dividerEl = el("div", { class: "rl-diff-divider" }, [
      el("div", { class: "rl-diff-handle", "aria-hidden": "true" }, [svgIcon("compare", 14)]),
    ]);

    stageEl.appendChild(beforeImg);
    stageEl.appendChild(diffCanvas);
    stageEl.appendChild(elBox);
    stageEl.appendChild(beforeCorner);
    stageEl.appendChild(afterCorner);
    stageEl.appendChild(dividerEl);

    hudEl = el("div", { class: "rl-diff-hud" });

    layer.appendChild(stageEl);
    layer.appendChild(hudEl);
    root.appendChild(layer);

    rebuildHudControls();
    syncStageGeometry();
    rebuildHudControls();
    syncStageGeometry();

    window.addEventListener("scroll", onViewportChange, { passive: true, capture: true });
    window.addEventListener("resize", onViewportChange, { passive: true });
    window.addEventListener("keydown", onKeyDown, true);

    if (typeof ResizeObserver === "function") {
      try {
        resizeObserver = new ResizeObserver(() => positionScheduler.schedule());
        resizeObserver.observe(targetEl);
      } catch {
      }
    }

    // Compute real pixel delta asynchronously so both the badge and Diff tab are ready seamlessly
    void computeLivePixelDelta();
    return true;
  }

  return {
    open,
    close,
    isOpen,
    setMode,
    setSplitRatio(val) {
      splitRatio = clampSplitRatio(val);
      blinkActive = false;
      applyVisualState();
    },
    setOnionOpacity(val) {
      onionOpacity = clampOnionOpacity(val);
      blinkActive = false;
      applyVisualState();
    },
    getState: () => ({
      open: isOpen(),
      mode: compareMode,
      splitRatio,
      onionOpacity,
      blinkActive,
      baselineId: activeBaseline?.id || null,
      pixelDelta: pixelDeltaInfo
        ? {
            changedPercent: pixelDeltaInfo.changedPercent,
            changedPixels: pixelDeltaInfo.changedPixels,
            totalPixels: pixelDeltaInfo.totalPixels,
          }
        : null,
    }),
    refresh() {
      if (isOpen()) {
        rebuildHudControls();
        syncStageGeometry();
      }
    },
    destroy() {
      close();
    },
  };
}
