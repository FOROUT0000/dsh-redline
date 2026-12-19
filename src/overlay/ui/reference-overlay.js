import { el, clear, svgIcon, makeDraggable } from "./dom-builder.js";
import { pageKeyOf } from "../core/baseline-diff-meta.js";
import { captureViewportShot, loadImageElement } from "../core/capture.js";
import {
  REF_LAYER_ID,
  REF_SCALE_PRESETS,
  REF_FIDELITY_SAMPLE_MAX_EDGE,
  clampRefOpacity,
  clampRefScale,
  clampSplitPos,
  normalizeBlendMode,
  createReferenceState,
  applySavedCalibration,
  referenceDisplaySize,
  referenceViewportRect,
  convertAnchorMode,
  nudgeReference,
  alignReferenceToRect,
  computeAlignmentDelta,
  computeRefToViewportCrop,
  computeReferenceFidelity,
  estimateVisualOffsetDelta,
  formatFidelitySummary,
  extractClipboardImageSource,
  buildReferenceAnnotationMeta,
  decodeReferenceImageBlob,
  decodeReferenceDataUrl,
  createReferenceStore,
} from "../core/reference-overlay.js";
import { isEditableEventTarget } from "../core/hotkeys.js";

const REF_CHROME_ID = `${REF_LAYER_ID}-chrome`;
const LIVE_CACHE_TTL_MS = 30000;

const LIGHT_LAYER_CSS = `
#${REF_LAYER_ID} {
  position: fixed;
  top: 0;
  left: 0;
  z-index: 2147483638;
  transform-origin: 0 0;
  will-change: transform;
  pointer-events: none;
  overflow: hidden;
  user-select: none;
  box-sizing: border-box;
}
#${REF_LAYER_ID} .dsh-ref-img {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: fill;
  pointer-events: none;
  user-select: none;
  -webkit-user-drag: none;
  will-change: opacity, clip-path;
}
#${REF_LAYER_ID} .dsh-ref-heatmap {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: none;
  pointer-events: none;
  user-select: none;
  will-change: opacity, clip-path;
}
#${REF_CHROME_ID} {
  position: fixed;
  top: 0;
  left: 0;
  z-index: 2147483639;
  transform-origin: 0 0;
  will-change: transform;
  box-sizing: border-box;
  pointer-events: none;
  overflow: visible;
  user-select: none;
}
#${REF_CHROME_ID}.is-unlocked {
  pointer-events: auto;
  cursor: grab;
  outline: 1.5px dashed rgba(225, 29, 46, 0.9);
  outline-offset: 1px;
  box-shadow: 0 0 0 1px rgba(15, 17, 23, 0.45);
}
#${REF_CHROME_ID}.is-unlocked.is-dragging {
  cursor: grabbing;
}
#${REF_CHROME_ID} .dsh-ref-coord {
  position: absolute;
  top: -26px;
  left: 0;
  padding: 2px 8px;
  border-radius: 6px;
  background: rgba(15, 17, 23, 0.92);
  border: 1px solid rgba(255, 255, 255, 0.16);
  color: #f4f6fb;
  font: 600 11px/1.4 ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  pointer-events: none;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.28);
}
#${REF_CHROME_ID} .dsh-ref-handle {
  position: absolute;
  width: 12px;
  height: 12px;
  border-radius: 3px;
  background: #ffffff;
  border: 2px solid #e11d2e;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
  pointer-events: auto;
  touch-action: none;
}
#${REF_CHROME_ID} .dsh-ref-handle[data-corner="nw"] { top: -6px; left: -6px; cursor: nwse-resize; }
#${REF_CHROME_ID} .dsh-ref-handle[data-corner="ne"] { top: -6px; right: -6px; cursor: nesw-resize; }
#${REF_CHROME_ID} .dsh-ref-handle[data-corner="sw"] { bottom: -6px; left: -6px; cursor: nesw-resize; }
#${REF_CHROME_ID} .dsh-ref-handle[data-corner="se"] { bottom: -6px; right: -6px; cursor: nwse-resize; }
#${REF_CHROME_ID} .dsh-ref-split-line {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  margin-left: -1px;
  background: #e11d2e;
  box-shadow: 0 0 0 1px rgba(15, 17, 23, 0.45);
  pointer-events: auto;
  cursor: ew-resize;
  touch-action: none;
}
#${REF_CHROME_ID} .dsh-ref-split-knob {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 24px;
  height: 36px;
  border-radius: 8px;
  background: #13151b;
  border: 1.5px solid #e11d2e;
  color: #ffffff;
  display: grid;
  place-items: center;
  font: 700 10px/1 ui-monospace, monospace;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.38);
}
`;

function currentScroll() {
  return {
    x: window.scrollX || window.pageXOffset || 0,
    y: window.scrollY || window.pageYOffset || 0,
  };
}

function nextAnimationFrame() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 16);
    }
  });
}

function rectIoU(a, b) {
  const x1 = Math.max(a.left, b.left);
  const y1 = Math.max(a.top, b.top);
  const x2 = Math.min(a.left + a.width, b.left + b.width);
  const y2 = Math.min(a.top + a.height, b.top + b.height);
  if (x2 <= x1 || y2 <= y1) return 0;
  const inter = (x2 - x1) * (y2 - y1);
  const union = a.width * a.height + b.width * b.height - inter;
  return union > 0 ? inter / union : 0;
}

function findBestOverlappingPageElement(refRect) {
  if (typeof document === "undefined" || typeof document.elementsFromPoint !== "function") return null;
  const cx = Math.max(1, Math.min(window.innerWidth - 2, Math.round(refRect.left + refRect.width / 2)));
  const cy = Math.max(1, Math.min(window.innerHeight - 2, Math.round(refRect.top + refRect.height / 2)));
  let stack = [];
  try {
    stack = document.elementsFromPoint(cx, cy) || [];
  } catch {
    return null;
  }
  let best = null;
  let bestScore = 0.45;
  for (const node of stack) {
    if (!node || node === document.documentElement || node === document.body) continue;
    if (node.id === "dsh-redline-host" || node.id === REF_LAYER_ID || node.id === REF_CHROME_ID) continue;
    if (node.dataset?.dshRedlineIgnore === "1") continue;
    if (typeof node.closest === "function" && node.closest("[data-dsh-redline-ignore='1']")) continue;
    const r = node.getBoundingClientRect();
    if (r.width < 12 || r.height < 12) continue;
    const score = rectIoU(refRect, r);
    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }
  return best;
}

export function createReferenceOverlay(root, { store, t, actions, toasts, apiBase = "", pageUrl }) {
  const persistence = createReferenceStore();
  let ref = null;
  let panel = null;
  let dropBanner = null;
  let cleanupDrag = null;
  let fileInput = null;
  let panelRefs = null;
  let lastPanelHasRef = null;
  let lastPanelLang = "";
  let persistTimer = null;
  let rafScrollId = 0;
  let lastRouteKey = pageKeyOf(pageUrl());

  // Live pixel-fidelity scoring & heatmap state
  let liveShotCache = null; // { img, vw, vh, scrollX, scrollY, capturedAt }
  let liveShotInFlight = null; // { promise, vw, vh, scrollX, scrollY }
  let captureHideDepth = 0;
  let refDecodedCache = null; // { src, img }
  let fidelityRunSeq = 0;
  let fidelityTimer = null;
  let scrollSettleTimer = null;
  let heatmapReady = false;
  let fidelityState = {
    status: "idle", // "idle" | "loading" | "ready" | "offscreen" | "error"
    fidelity: null,
    delta: null,
    summary: "",
  };

  // Dual Light-DOM layers directly under <html>:
  // 1) layerEl holds the mockup image + heatmap canvas + CSS mix-blend-mode against real page pixels
  // 2) frameEl (chrome) holds the outline, coordinate/fidelity badge, resize handles, and split wipe knob
  let layerStyleEl = null;
  let layerEl = null;
  let frameEl = null;
  let imgEl = null;
  let heatmapCanvas = null;
  let coordEl = null;
  let splitLineEl = null;
  let handleEls = [];
  let activeDrag = null;

  function ensureLightLayer() {
    if (!layerStyleEl && typeof document !== "undefined") {
      layerStyleEl = document.createElement("style");
      layerStyleEl.id = `${REF_LAYER_ID}-style`;
      layerStyleEl.dataset.dshRedlineIgnore = "1";
      layerStyleEl.textContent = LIGHT_LAYER_CSS;
      (document.head || document.documentElement).appendChild(layerStyleEl);
    }
    if (!layerEl && typeof document !== "undefined") {
      layerEl = document.createElement("div");
      layerEl.id = REF_LAYER_ID;
      layerEl.dataset.dshRedlineIgnore = "1";
      layerEl.setAttribute("aria-hidden", "true");
      document.documentElement.appendChild(layerEl);
    }
    if (!frameEl && typeof document !== "undefined") {
      frameEl = document.createElement("div");
      frameEl.id = REF_CHROME_ID;
      frameEl.dataset.dshRedlineIgnore = "1";
      frameEl.setAttribute("aria-hidden", "true");
      frameEl.addEventListener("pointerdown", startMoveDrag);
      document.documentElement.appendChild(frameEl);
    }
  }

  function removeLightLayer() {
    if (layerEl) {
      layerEl.remove();
      layerEl = null;
    }
    if (frameEl) {
      frameEl.remove();
      frameEl = null;
    }
    if (layerStyleEl) {
      layerStyleEl.remove();
      layerStyleEl = null;
    }
    imgEl = null;
    heatmapCanvas = null;
    heatmapReady = false;
    coordEl = null;
    splitLineEl = null;
    handleEls = [];
  }

  function resetFidelityState({ clearLiveCache = false } = {}) {
    fidelityRunSeq += 1;
    if (fidelityTimer) {
      clearTimeout(fidelityTimer);
      fidelityTimer = null;
    }
    if (clearLiveCache) liveShotCache = null;
    heatmapReady = false;
    fidelityState = { status: "idle", fidelity: null, delta: null, summary: "" };
    if (heatmapCanvas) {
      const ctx = heatmapCanvas.getContext("2d");
      if (ctx) ctx.clearRect(0, 0, heatmapCanvas.width, heatmapCanvas.height);
      heatmapCanvas.style.display = "none";
    }
    syncFidelityUi();
  }

  function syncStoreMeta() {
    store.setState({
      referenceActive: Boolean(ref),
      referenceLocked: Boolean(ref && ref.locked),
      referenceVisible: Boolean(ref ? ref.visible : true),
      referenceMeta: ref
        ? {
            name: ref.name,
            naturalWidth: ref.naturalWidth,
            naturalHeight: ref.naturalHeight,
            scale: ref.scale,
            opacity: ref.opacity,
            blendMode: ref.blendMode,
            locked: ref.locked,
            visible: ref.visible,
            fidelity: fidelityState.fidelity
              ? {
                  matchPercent: fidelityState.fidelity.matchPercent,
                  changedPercent: fidelityState.fidelity.changedPercent,
                  threshold: fidelityState.fidelity.threshold,
                }
              : null,
          }
        : null,
    });
  }

  function schedulePersist() {
    if (persistTimer) clearTimeout(persistTimer);
    if (!ref) return;
    const url = pageUrl();
    const snapshot = { ...ref };
    persistTimer = setTimeout(() => {
      persistTimer = null;
      void persistence.save(url, snapshot);
    }, 180);
  }

  function syncFidelityUi() {
    if (!panelRefs || !panelRefs.fidelityStrip) return;
    const { fidelityText, fidelityFill, fidelityStrip, rescanBtn } = panelRefs;
    const status = fidelityState.status;

    if (status === "ready" && fidelityState.fidelity) {
      const tier = fidelityState.fidelity.tier || "medium";
      fidelityStrip.dataset.tier = tier;
      const text =
        fidelityState.summary ||
        formatFidelitySummary(fidelityState.fidelity, fidelityState.delta, {
          alignedTemplate: t("refAlignedPct", "{pct}% aligned"),
        });
      fidelityText.textContent = text;
      fidelityText.title = text;
      fidelityFill.style.width = `${Math.max(0, Math.min(100, fidelityState.fidelity.matchPercent))}%`;
      if (rescanBtn) rescanBtn.disabled = false;
    } else if (status === "loading") {
      fidelityStrip.dataset.tier = "loading";
      fidelityText.textContent = fidelityState.summary || t("refAnalyzing", "Analyzing pixel match…");
      fidelityText.title = fidelityText.textContent;
      if (!fidelityState.fidelity) fidelityFill.style.width = "18%";
      if (rescanBtn) rescanBtn.disabled = true;
    } else if (status === "offscreen") {
      fidelityStrip.dataset.tier = "idle";
      fidelityText.textContent = "—";
      fidelityText.title = "";
      fidelityFill.style.width = "0%";
      if (rescanBtn) rescanBtn.disabled = false;
    } else {
      fidelityStrip.dataset.tier = "idle";
      fidelityText.textContent = t("refAnalyzing", "Analyzing pixel match…");
      fidelityText.title = fidelityText.textContent;
      fidelityFill.style.width = "0%";
      if (rescanBtn) rescanBtn.disabled = false;
    }
  }

  function updateStageTransform() {
    if (!ref || !layerEl || !frameEl || !imgEl) return;
    const scroll = currentScroll();
    const rect = referenceViewportRect(ref, scroll);
    const display = ref.visible ? "block" : "none";
    const xform = `translate3d(${rect.left}px, ${rect.top}px, 0)`;
    const blend = normalizeBlendMode(ref.blendMode);
    const isHeatmap = blend === "heatmap";
    const clipPath = ref.splitEnabled
      ? `inset(0 ${Math.max(0, 100 - clampSplitPos(ref.splitPos))}% 0 0)`
      : "";
    const opacityStr = String(clampRefOpacity(ref.opacity));

    layerEl.style.display = display;
    layerEl.style.visibility = captureHideDepth > 0 ? "hidden" : "";
    layerEl.style.transform = xform;
    layerEl.style.width = `${rect.width}px`;
    layerEl.style.height = `${rect.height}px`;
    layerEl.style.mixBlendMode = isHeatmap ? "normal" : blend;

    frameEl.style.display = display;
    frameEl.style.visibility = captureHideDepth > 0 ? "hidden" : "";
    frameEl.style.transform = xform;
    frameEl.style.width = `${rect.width}px`;
    frameEl.style.height = `${rect.height}px`;
    frameEl.classList.toggle("is-unlocked", !ref.locked && ref.visible);

    if (isHeatmap && heatmapCanvas && heatmapReady) {
      imgEl.style.display = "none";
      heatmapCanvas.style.display = "block";
      heatmapCanvas.style.opacity = opacityStr;
      heatmapCanvas.style.clipPath = clipPath;
    } else {
      imgEl.style.display = "block";
      imgEl.style.opacity = opacityStr;
      imgEl.style.filter = ref.invert ? "invert(1)" : "";
      imgEl.style.clipPath = clipPath;
      if (heatmapCanvas) heatmapCanvas.style.display = "none";
    }

    if (coordEl) {
      coordEl.style.display = !ref.locked && ref.visible ? "block" : "none";
      const pctPrefix =
        fidelityState.status === "ready" && fidelityState.fidelity
          ? `${fidelityState.fidelity.matchPercent.toFixed(1)}% · `
          : "";
      coordEl.textContent = `${pctPrefix}X ${Math.round(ref.x)} · Y ${Math.round(ref.y)} · ${Math.round(ref.scale * 100)}%`;
    }

    for (const h of handleEls) {
      h.style.display = !ref.locked && ref.visible ? "block" : "none";
    }

    if (splitLineEl) {
      splitLineEl.style.display = ref.splitEnabled && ref.visible ? "block" : "none";
      splitLineEl.style.left = `${clampSplitPos(ref.splitPos)}%`;
    }
  }

  function mountStage() {
    if (!ref) {
      if (layerEl) {
        layerEl.innerHTML = "";
        layerEl.style.display = "none";
      }
      if (frameEl) {
        frameEl.innerHTML = "";
        frameEl.style.display = "none";
        frameEl.classList.remove("is-unlocked", "is-dragging");
      }
      imgEl = null;
      heatmapCanvas = null;
      heatmapReady = false;
      coordEl = null;
      splitLineEl = null;
      handleEls = [];
      return;
    }
    ensureLightLayer();
    if (!imgEl || imgEl.dataset.srcKey !== ref.dataUrl) {
      layerEl.innerHTML = "";
      frameEl.innerHTML = "";
      heatmapReady = false;

      imgEl = document.createElement("img");
      imgEl.className = "dsh-ref-img";
      imgEl.alt = ref.name || "Reference mockup";
      imgEl.draggable = false;
      imgEl.dataset.srcKey = ref.dataUrl;
      imgEl.src = ref.dataUrl;
      layerEl.appendChild(imgEl);

      heatmapCanvas = document.createElement("canvas");
      heatmapCanvas.className = "dsh-ref-heatmap";
      layerEl.appendChild(heatmapCanvas);

      coordEl = document.createElement("div");
      coordEl.className = "dsh-ref-coord";
      frameEl.appendChild(coordEl);

      handleEls = ["nw", "ne", "sw", "se"].map((corner) => {
        const h = document.createElement("div");
        h.className = "dsh-ref-handle";
        h.dataset.corner = corner;
        h.addEventListener("pointerdown", (ev) => startCornerResize(ev, corner));
        frameEl.appendChild(h);
        return h;
      });

      splitLineEl = document.createElement("div");
      splitLineEl.className = "dsh-ref-split-line";
      const knob = document.createElement("div");
      knob.className = "dsh-ref-split-knob";
      knob.textContent = "⇄";
      splitLineEl.appendChild(knob);
      splitLineEl.addEventListener("pointerdown", startSplitDrag);
      frameEl.appendChild(splitLineEl);
    }
    updateStageTransform();
  }

  async function ensureRefDecodedImage(src) {
    if (!src) return null;
    if (refDecodedCache && refDecodedCache.src === src && refDecodedCache.img) {
      return refDecodedCache.img;
    }
    const img = await loadImageElement(src);
    refDecodedCache = { src, img };
    return img;
  }

  async function captureLiveViewportForFidelity(forceFresh = false) {
    const scroll = currentScroll();
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    if (
      !forceFresh &&
      liveShotCache &&
      Date.now() - liveShotCache.capturedAt < LIVE_CACHE_TTL_MS &&
      liveShotCache.vw === vw &&
      liveShotCache.vh === vh &&
      Math.abs(liveShotCache.scrollX - scroll.x) <= 2 &&
      Math.abs(liveShotCache.scrollY - scroll.y) <= 2
    ) {
      return liveShotCache;
    }
    if (
      liveShotInFlight &&
      liveShotInFlight.vw === vw &&
      liveShotInFlight.vh === vh &&
      Math.abs(liveShotInFlight.scrollX - scroll.x) <= 2 &&
      Math.abs(liveShotInFlight.scrollY - scroll.y) <= 2
    ) {
      return liveShotInFlight.promise;
    }

    const run = (async () => {
      captureHideDepth += 1;
      if (layerEl) layerEl.style.visibility = "hidden";
      if (frameEl) frameEl.style.visibility = "hidden";
      try {
        await nextAnimationFrame();
        const shot = await captureViewportShot({
          apiBase,
          preset: "fast",
          timeoutMs: 6000,
        });
        if (!shot || !shot.dataUrl) return null;
        const img = await loadImageElement(shot.dataUrl);
        liveShotCache = {
          img,
          vw,
          vh,
          scrollX: scroll.x,
          scrollY: scroll.y,
          capturedAt: Date.now(),
        };
        return liveShotCache;
      } catch {
        return null;
      } finally {
        captureHideDepth = Math.max(0, captureHideDepth - 1);
        if (captureHideDepth === 0) {
          if (layerEl) layerEl.style.visibility = "";
          if (frameEl) frameEl.style.visibility = "";
        }
      }
    })();

    const entry = { promise: run, vw, vh, scrollX: scroll.x, scrollY: scroll.y };
    liveShotInFlight = entry;
    try {
      return await run;
    } finally {
      if (liveShotInFlight === entry) liveShotInFlight = null;
    }
  }

  function resolveGeometricDelta(refState, refRect, scroll, refData, liveData, sampleW, sampleH, crop) {
    if (refState.targetSelector && typeof document !== "undefined") {
      try {
        const elTarget = document.querySelector(refState.targetSelector);
        if (elTarget && elTarget.isConnected) {
          const r = elTarget.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            return computeAlignmentDelta(refState, r, scroll);
          }
        }
      } catch {
      }
    }
    const overlapRect = findBestOverlappingPageElement(refRect);
    if (overlapRect) {
      return computeAlignmentDelta(refState, overlapRect, scroll);
    }
    const est = estimateVisualOffsetDelta(
      refData,
      liveData,
      sampleW,
      sampleH,
      crop.viewportClip.width,
      crop.viewportClip.height,
      20
    );
    return { dx: est.dx, dy: est.dy };
  }

  function paintHeatmapOverlay(diffRgba, sampleW, sampleH, crop) {
    if (!heatmapCanvas || typeof document === "undefined") return false;
    try {
      const patchCanvas = document.createElement("canvas");
      patchCanvas.width = sampleW;
      patchCanvas.height = sampleH;
      const pCtx = patchCanvas.getContext("2d");
      if (!pCtx) return false;
      const imgData =
        typeof ImageData === "function"
          ? new ImageData(new Uint8ClampedArray(diffRgba), sampleW, sampleH)
          : (() => {
              const d = pCtx.createImageData(sampleW, sampleH);
              d.data.set(diffRgba);
              return d;
            })();
      pCtx.putImageData(imgData, 0, 0);

      const maxFull = 960;
      const rawFullW = Math.max(sampleW, Math.round(sampleW / Math.max(0.05, crop.refNorm.w)));
      const rawFullH = Math.max(sampleH, Math.round(sampleH / Math.max(0.05, crop.refNorm.h)));
      const down = Math.min(1, maxFull / Math.max(rawFullW, rawFullH, 1));
      const fullW = Math.max(4, Math.round(rawFullW * down));
      const fullH = Math.max(4, Math.round(rawFullH * down));

      heatmapCanvas.width = fullW;
      heatmapCanvas.height = fullH;
      const hCtx = heatmapCanvas.getContext("2d");
      if (!hCtx) return false;
      hCtx.clearRect(0, 0, fullW, fullH);
      hCtx.drawImage(
        patchCanvas,
        Math.round(crop.refNorm.x * fullW),
        Math.round(crop.refNorm.y * fullH),
        Math.max(1, Math.round(crop.refNorm.w * fullW)),
        Math.max(1, Math.round(crop.refNorm.h * fullH))
      );
      return true;
    } catch {
      return false;
    }
  }

  async function computeLiveFidelity({ forceCapture = false } = {}) {
    if (!ref || !ref.visible || typeof document === "undefined") return null;
    const runId = ++fidelityRunSeq;
    const snapRef = ref;
    const scroll = currentScroll();
    const viewport = { width: window.innerWidth || 1280, height: window.innerHeight || 800 };
    const refRect = referenceViewportRect(snapRef, scroll);
    const crop = computeRefToViewportCrop(refRect, viewport);

    if (!crop) {
      fidelityState = { status: "offscreen", fidelity: null, delta: null, summary: "" };
      heatmapReady = false;
      syncFidelityUi();
      updateStageTransform();
      return null;
    }

    if (forceCapture || !fidelityState.fidelity) {
      fidelityState = { ...fidelityState, status: "loading" };
      syncFidelityUi();
    }

    const [liveShot, refImg] = await Promise.all([
      captureLiveViewportForFidelity(forceCapture),
      ensureRefDecodedImage(snapRef.dataUrl).catch(() => null),
    ]);

    if (runId !== fidelityRunSeq || !ref || ref.id !== snapRef.id) return null;
    if (!liveShot || !liveShot.img || !refImg) {
      fidelityState = { ...fidelityState, status: "error" };
      syncFidelityUi();
      return null;
    }

    const clipW = crop.viewportClip.width;
    const clipH = crop.viewportClip.height;
    const sampleScale = Math.min(1, REF_FIDELITY_SAMPLE_MAX_EDGE / Math.max(clipW, clipH, 1));
    const sampleW = Math.max(4, Math.round(clipW * sampleScale));
    const sampleH = Math.max(4, Math.round(clipH * sampleScale));

    try {
      const refCanvas = document.createElement("canvas");
      refCanvas.width = sampleW;
      refCanvas.height = sampleH;
      const refCtx = refCanvas.getContext("2d", { willReadFrequently: true });

      const liveCanvas = document.createElement("canvas");
      liveCanvas.width = sampleW;
      liveCanvas.height = sampleH;
      const liveCtx = liveCanvas.getContext("2d", { willReadFrequently: true });

      if (!refCtx || !liveCtx) return null;

      const rNatW = refImg.naturalWidth || refImg.width || snapRef.naturalWidth || 1;
      const rNatH = refImg.naturalHeight || refImg.height || snapRef.naturalHeight || 1;
      refCtx.clearRect(0, 0, sampleW, sampleH);
      refCtx.drawImage(
        refImg,
        crop.refNorm.x * rNatW,
        crop.refNorm.y * rNatH,
        Math.max(1, crop.refNorm.w * rNatW),
        Math.max(1, crop.refNorm.h * rNatH),
        0,
        0,
        sampleW,
        sampleH
      );

      const lNatW = liveShot.img.naturalWidth || liveShot.img.width || 1;
      const lNatH = liveShot.img.naturalHeight || liveShot.img.height || 1;
      liveCtx.clearRect(0, 0, sampleW, sampleH);
      liveCtx.drawImage(
        liveShot.img,
        crop.vpNorm.x * lNatW,
        crop.vpNorm.y * lNatH,
        Math.max(1, crop.vpNorm.w * lNatW),
        Math.max(1, crop.vpNorm.h * lNatH),
        0,
        0,
        sampleW,
        sampleH
      );

      const refData = refCtx.getImageData(0, 0, sampleW, sampleH).data;
      const liveData = liveCtx.getImageData(0, 0, sampleW, sampleH).data;
      const result = computeReferenceFidelity(refData, liveData, { threshold: 22 });

      if (runId !== fidelityRunSeq || !ref || ref.id !== snapRef.id) return null;

      const geomDelta = resolveGeometricDelta(snapRef, refRect, scroll, refData, liveData, sampleW, sampleH, crop);
      const summary = formatFidelitySummary(result, geomDelta, {
        alignedTemplate: t("refAlignedPct", "{pct}% aligned"),
      });

      heatmapReady = paintHeatmapOverlay(result.diffRgba, sampleW, sampleH, crop);
      fidelityState = {
        status: "ready",
        fidelity: result,
        delta: geomDelta,
        summary,
      };
      syncFidelityUi();
      updateStageTransform();
      syncStoreMeta();
      return fidelityState;
    } catch {
      fidelityState = { ...fidelityState, status: "error" };
      syncFidelityUi();
      return null;
    }
  }

  function scheduleFidelityCompute({ forceCapture = false, immediate = false } = {}) {
    if (!ref || !ref.visible) return;
    if (fidelityTimer) {
      clearTimeout(fidelityTimer);
      fidelityTimer = null;
    }
    if (immediate) {
      void computeLiveFidelity({ forceCapture });
      return;
    }
    fidelityTimer = setTimeout(() => {
      fidelityTimer = null;
      void computeLiveFidelity({ forceCapture });
    }, forceCapture ? 180 : 80);
  }

  function startMoveDrag(ev) {
    if (!ref || ref.locked || !ref.visible) return;
    if (ev.button !== 0) return;
    if (ev.target.classList.contains("dsh-ref-handle") || ev.target.closest(".dsh-ref-split-line")) return;
    ev.preventDefault();
    ev.stopPropagation();
    activeDrag = {
      type: "move",
      startX: ev.clientX,
      startY: ev.clientY,
      origX: ref.x,
      origY: ref.y,
    };
    frameEl?.classList.add("is-dragging");
    window.addEventListener("pointermove", onStagePointerMove, true);
    window.addEventListener("pointerup", onStagePointerUp, true);
  }

  function startCornerResize(ev, corner) {
    if (!ref || ref.locked || !ref.visible) return;
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const disp = referenceDisplaySize(ref);
    activeDrag = {
      type: "resize",
      corner,
      startX: ev.clientX,
      startY: ev.clientY,
      origX: ref.x,
      origY: ref.y,
      origW: disp.width,
      origH: disp.height,
      natW: ref.naturalWidth,
      natH: ref.naturalHeight,
    };
    window.addEventListener("pointermove", onStagePointerMove, true);
    window.addEventListener("pointerup", onStagePointerUp, true);
  }

  function startSplitDrag(ev) {
    if (!ref || !ref.splitEnabled || !ref.visible) return;
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    activeDrag = { type: "split" };
    window.addEventListener("pointermove", onStagePointerMove, true);
    window.addEventListener("pointerup", onStagePointerUp, true);
  }

  function onStagePointerMove(ev) {
    if (!activeDrag || !ref) return;
    if (activeDrag.type === "move") {
      const dx = ev.clientX - activeDrag.startX;
      const dy = ev.clientY - activeDrag.startY;
      ref = {
        ...ref,
        x: Math.round(activeDrag.origX + dx),
        y: Math.round(activeDrag.origY + dy),
      };
      updateStageTransform();
      syncPanelInPlace();
    } else if (activeDrag.type === "resize") {
      const dx = ev.clientX - activeDrag.startX;
      const isLeft = activeDrag.corner === "nw" || activeDrag.corner === "sw";
      const isTop = activeDrag.corner === "nw" || activeDrag.corner === "ne";
      const nextW = Math.max(40, activeDrag.origW + (isLeft ? -dx : dx));
      const nextScale = clampRefScale(nextW / activeDrag.natW);
      const actualW = Math.round(activeDrag.natW * nextScale);
      const actualH = Math.round(activeDrag.natH * nextScale);
      ref = {
        ...ref,
        scale: nextScale,
        x: isLeft ? Math.round(activeDrag.origX + (activeDrag.origW - actualW)) : activeDrag.origX,
        y: isTop ? Math.round(activeDrag.origY + (activeDrag.origH - actualH)) : activeDrag.origY,
      };
      updateStageTransform();
      syncPanelInPlace();
    } else if (activeDrag.type === "split") {
      const vp = referenceViewportRect(ref, currentScroll());
      if (vp.width > 0) {
        const pct = ((ev.clientX - vp.left) / vp.width) * 100;
        ref = { ...ref, splitPos: clampSplitPos(pct) };
        updateStageTransform();
        syncPanelInPlace();
      }
    }
  }

  function onStagePointerUp() {
    if (!activeDrag) return;
    const finishedType = activeDrag.type;
    activeDrag = null;
    frameEl?.classList.remove("is-dragging");
    window.removeEventListener("pointermove", onStagePointerMove, true);
    window.removeEventListener("pointerup", onStagePointerUp, true);
    syncStoreMeta();
    schedulePersist();
    if (finishedType === "move" || finishedType === "resize") {
      scheduleFidelityCompute({ forceCapture: false });
    }
  }

  function applyPatch(patch, { rebuildPanel = false } = {}) {
    if (!ref) return;
    const prev = ref;
    ref = createReferenceState({ ...ref, ...patch });
    mountStage();
    syncStoreMeta();
    schedulePersist();
    if (rebuildPanel) {
      renderPanel();
    } else {
      syncPanelInPlace();
    }
    const geometryChanged =
      prev.x !== ref.x ||
      prev.y !== ref.y ||
      prev.scale !== ref.scale ||
      prev.scrollAnchored !== ref.scrollAnchored ||
      prev.targetSelector !== ref.targetSelector;
    const switchedToHeatmap = prev.blendMode !== "heatmap" && ref.blendMode === "heatmap";
    const becameVisible = !prev.visible && ref.visible;
    if (geometryChanged) {
      scheduleFidelityCompute({ forceCapture: false });
    } else if ((switchedToHeatmap && !heatmapReady) || becameVisible) {
      scheduleFidelityCompute({ forceCapture: !liveShotCache, immediate: switchedToHeatmap });
    }
  }

  async function loadImageObject(
    decoded,
    { alignTarget = null, alignMode = "match-width", selector = "", preserveCalibration = true } = {}
  ) {
    if (!decoded || !decoded.dataUrl) {
      toasts?.show(t("refInvalidImage", "Could not read image — paste or drop a PNG, JPEG, WebP, or SVG"));
      return null;
    }
    const url = pageUrl();
    lastRouteKey = pageKeyOf(url);
    const scroll = currentScroll();
    let initialScale = 1;
    if (!alignTarget && decoded.naturalWidth > window.innerWidth * 0.92) {
      initialScale = clampRefScale((window.innerWidth * 0.85) / decoded.naturalWidth);
    }
    const dispW = Math.round(decoded.naturalWidth * initialScale);
    const defaultX = Math.max(0, Math.round((window.innerWidth - dispW) / 2) + scroll.x);
    const defaultY = Math.round(scroll.y + 72);

    let nextRef = createReferenceState({
      name: decoded.name,
      dataUrl: decoded.dataUrl,
      thumbUrl: decoded.thumbUrl || decoded.dataUrl,
      naturalWidth: decoded.naturalWidth,
      naturalHeight: decoded.naturalHeight,
      x: defaultX,
      y: defaultY,
      scale: initialScale,
      opacity: 0.52,
      locked: false,
      visible: true,
      scrollAnchored: true,
      blendMode: "normal",
      splitEnabled: false,
      splitPos: 50,
    });

    let restoredCal = false;
    if (alignTarget && typeof alignTarget.getBoundingClientRect === "function") {
      const rect = alignTarget.getBoundingClientRect();
      nextRef = alignReferenceToRect(nextRef, rect, {
        mode: alignMode,
        scroll,
        selector,
      });
    } else if (preserveCalibration) {
      const savedCal = ref || (await persistence.loadCalibration(url));
      if (savedCal) {
        nextRef = applySavedCalibration(nextRef, savedCal);
        restoredCal = true;
      }
    }

    refDecodedCache = null;
    resetFidelityState({ clearLiveCache: false });
    ref = nextRef;
    mountStage();
    syncStoreMeta();
    void persistence.save(url, ref);
    store.setState({ referenceOpen: true });
    renderPanel();
    scheduleFidelityCompute({ forceCapture: !liveShotCache, immediate: true });
    toasts?.show(
      restoredCal
        ? t("refPasteCalibrated", "Frame loaded ({w}×{h}) · route calibration restored", {
            w: ref.naturalWidth,
            h: ref.naturalHeight,
          })
        : t("refLoaded", "Reference loaded ({w}×{h}) · Drag or nudge with arrows", {
            w: ref.naturalWidth,
            h: ref.naturalHeight,
          })
    );
    return ref;
  }

  async function loadFromFile(file, opts = {}) {
    if (!file) return null;
    const decoded = await decodeReferenceImageBlob(file, file.name || "reference-mockup.png");
    return loadImageObject(decoded, opts);
  }

  async function loadFromDataUrl(
    dataUrl,
    { name = "figma-spec.svg", targetSelector = "", alignMode = "match-width", preserveCalibration = false } = {}
  ) {
    const decoded = await decodeReferenceDataUrl(dataUrl, name);
    let alignTarget = null;
    if (targetSelector && typeof document !== "undefined") {
      try {
        alignTarget = document.querySelector(targetSelector);
      } catch {
      }
    }
    if (alignTarget && typeof alignTarget.scrollIntoView === "function") {
      const r = alignTarget.getBoundingClientRect();
      if (r.top < 60 || r.bottom > window.innerHeight - 80) {
        alignTarget.scrollIntoView({ behavior: "instant", block: "center" });
      }
    }
    return loadImageObject(decoded, {
      alignTarget,
      alignMode,
      selector: targetSelector,
      preserveCalibration: preserveCalibration && !alignTarget,
    });
  }

  async function pasteFromClipboardApi() {
    if (typeof navigator === "undefined" || !navigator.clipboard || typeof navigator.clipboard.read !== "function") {
      toasts?.show(t("refDropTitle", "Paste (Ctrl+V), drop, or choose mockup"));
      return null;
    }
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = (item.types || []).find((mime) => mime.startsWith("image/"));
        if (imgType) {
          const blob = await item.getType(imgType);
          if (blob) {
            return await loadFromFile(blob, { preserveCalibration: true });
          }
        }
        if (Array.isArray(item.types) && item.types.includes("text/plain")) {
          const textBlob = await item.getType("text/plain");
          const text = (await textBlob.text()).trim();
          if (/^<svg[\s>]/i.test(text) && /<\/svg>\s*$/i.test(text)) {
            return await loadFromDataUrl(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`, {
              name: "figma-frame.svg",
              preserveCalibration: true,
            });
          }
        }
      }
      toasts?.show(t("refInvalidImage", "Could not read image — paste or drop a PNG, JPEG, WebP, or SVG"));
      return null;
    } catch {
      toasts?.show(t("refDropTitle", "Paste (Ctrl+V), drop, or choose mockup"));
      return null;
    }
  }

  function alignToElement(targetEl, selector = "", mode = "match-width") {
    if (!ref || !targetEl || typeof targetEl.getBoundingClientRect !== "function") return;
    const rect = targetEl.getBoundingClientRect();
    ref = alignReferenceToRect(ref, rect, {
      mode,
      scroll: currentScroll(),
      selector,
    });
    mountStage();
    syncStoreMeta();
    schedulePersist();
    syncPanelInPlace();
    scheduleFidelityCompute({ forceCapture: false });
    toasts?.show(t("refAligned", "Mockup aligned to element"));
  }

  function clearReference() {
    ref = null;
    refDecodedCache = null;
    resetFidelityState({ clearLiveCache: false });
    mountStage();
    syncStoreMeta();
    void persistence.remove(pageUrl(), { keepCalibration: true });
    renderPanel();
    toasts?.show(t("refRemoved", "Reference overlay cleared"));
  }

  function syncPanelInPlace() {
    if (!panelRefs || !ref) return;
    const pctOpacity = Math.round(clampRefOpacity(ref.opacity) * 100);
    const pctScale = Math.round(clampRefScale(ref.scale) * 100);
    const disp = referenceDisplaySize(ref);

    panelRefs.opacityVal.textContent = `${pctOpacity}%`;
    panelRefs.opacityRange.value = String(pctOpacity);
    panelRefs.scaleVal.textContent = `${pctScale}%`;
    panelRefs.scaleRange.value = String(pctScale);
    panelRefs.sizeReadout.textContent = `${disp.width}×${disp.height}`;

    if (document.activeElement !== panelRefs.xInput) {
      panelRefs.xInput.value = String(Math.round(ref.x));
    }
    if (document.activeElement !== panelRefs.yInput) {
      panelRefs.yInput.value = String(Math.round(ref.y));
    }

    panelRefs.lockBtn.classList.toggle("is-locked", ref.locked);
    panelRefs.lockBtn.setAttribute("aria-pressed", String(Boolean(ref.locked)));
    clear(panelRefs.lockIconSlot);
    panelRefs.lockIconSlot.appendChild(svgIcon(ref.locked ? "lock" : "unlock", 13));
    panelRefs.lockText.textContent = ref.locked
      ? t("refLocked", "Locked (Click-Through)")
      : t("refUnlocked", "Unlocked (Move / Scale)");

    panelRefs.visBtn.setAttribute("aria-pressed", String(Boolean(ref.visible)));
    clear(panelRefs.visBtn);
    panelRefs.visBtn.appendChild(svgIcon(ref.visible ? "eye" : "eyeOff", 14));

    for (const item of panelRefs.blendBtns) {
      const active = ref.blendMode === item.mode;
      item.btn.classList.toggle("is-active", active);
      item.btn.setAttribute("aria-pressed", String(active));
    }

    panelRefs.splitToggle.classList.toggle("is-active", ref.splitEnabled);
    panelRefs.splitToggle.setAttribute("aria-pressed", String(Boolean(ref.splitEnabled)));
    panelRefs.splitRow.style.display = ref.splitEnabled ? "flex" : "none";
    panelRefs.splitVal.textContent = `${Math.round(ref.splitPos)}%`;
    panelRefs.splitRange.value = String(Math.round(ref.splitPos));

    panelRefs.anchorBtn.classList.toggle("is-active", !ref.scrollAnchored);
    panelRefs.anchorBtn.textContent = ref.scrollAnchored
      ? t("refAnchorScroll", "Scroll-Anchored")
      : t("refAnchorFixed", "Viewport-Fixed");

    syncFidelityUi();
  }

  function closePanel() {
    if (cleanupDrag) {
      cleanupDrag();
      cleanupDrag = null;
    }
    if (panel) {
      panel.remove();
      panel = null;
    }
    panelRefs = null;
    lastPanelHasRef = null;
    lastPanelLang = "";
  }

  function ensureFileInput() {
    if (!fileInput) {
      fileInput = el("input", {
        type: "file",
        accept: "image/png,image/jpeg,image/webp,image/svg+xml,image/gif",
        style: { display: "none" },
      });
      fileInput.addEventListener("change", () => {
        const file = fileInput.files?.[0];
        fileInput.value = "";
        if (file) void loadFromFile(file, { preserveCalibration: true });
      });
      root.appendChild(fileInput);
    }
    return fileInput;
  }

  function renderPanel() {
    const state = store.getState();
    if (!state.referenceOpen || state.minimized) {
      closePanel();
      return;
    }

    const reusing = Boolean(panel && panel.isConnected);
    const prevLeft = reusing ? panel.style.left : "";
    const prevTop = reusing ? panel.style.top : "";
    const prevBody = reusing ? panel.querySelector(".rl-ref-body") : null;
    const prevScrollTop = prevBody ? prevBody.scrollTop : 0;
    const hadSameRefState = reusing && lastPanelHasRef === Boolean(ref);

    if (cleanupDrag) {
      cleanupDrag();
      cleanupDrag = null;
    }
    panelRefs = null;

    if (reusing) {
      clear(panel);
      panel.setAttribute("aria-label", t("refTitle", "Reference Overlay"));
    } else {
      if (panel) panel.remove();
      panel = el("section", {
        class: "rl-card rl-ref-panel",
        role: "dialog",
        "aria-label": t("refTitle", "Reference Overlay"),
      });
    }

    const head = el("div", { class: "rl-pop-head" }, [
      el("div", { class: "rl-pop-title-wrap" }, [
        el("div", { class: "rl-pop-title", text: t("refTitle", "Reference Overlay") }),
        el("div", {
          class: "rl-pop-sub",
          text: ref
            ? `${ref.name} · ${ref.naturalWidth}×${ref.naturalHeight}`
            : t("refSubtitle", "Onion-Skin · Figma / Design Mockup"),
        }),
      ]),
      el("div", { class: "rl-pop-actions" }, [
        el(
          "button",
          {
            class: "rl-icon-btn",
            type: "button",
            title: t("close", "Close"),
            "aria-label": t("close", "Close"),
            onClick: () => store.setState({ referenceOpen: false }),
          },
          [svgIcon("close", 15)]
        ),
      ]),
    ]);

    const body = el("div", { class: "rl-pop-body rl-ref-body" });

    if (!ref) {
      const dropZone = el(
        "button",
        {
          class: "rl-ref-dropzone",
          type: "button",
          onClick: () => ensureFileInput().click(),
        },
        [
          el("span", { class: "rl-ref-drop-icon" }, [svgIcon("upload", 20)]),
          el("strong", { text: t("refDropTitle", "Paste (Ctrl+V), drop, or choose mockup") }),
          el("span", {
            class: "rl-ref-drop-hint",
            text: t("refDropHint", "PNG, WebP, JPEG or SVG · Align pixel-by-pixel over the live page"),
          }),
        ]
      );
      body.appendChild(dropZone);

      const pasteActionBtn = el(
        "button",
        {
          class: "rl-btn is-sm rl-ref-paste-btn",
          type: "button",
          onClick: () => void pasteFromClipboardApi(),
        },
        [svgIcon("copy", 13), el("span", { text: t("refPasteBtn", "Paste PNG (Ctrl+V)") })]
      );
      body.appendChild(pasteActionBtn);

      const hostSamples = Array.isArray(window.__LR_REFERENCE_SAMPLES__) ? window.__LR_REFERENCE_SAMPLES__ : [];
      if (hostSamples.length > 0) {
        const samplesWrap = el("div", { class: "rl-ref-samples" }, [
          el("div", { class: "rl-ref-samples-label", text: t("refSamplesLabel", "Quick demo Figma specs") }),
          el(
            "div",
            { class: "rl-ref-samples-list" },
            hostSamples.slice(0, 3).map((sample) =>
              el(
                "button",
                {
                  class: "rl-btn is-sm rl-ref-sample-btn",
                  type: "button",
                  onClick: () =>
                    void loadFromDataUrl(sample.dataUrl, {
                      name: sample.name || "figma-spec.svg",
                      targetSelector: sample.targetSelector || "",
                      alignMode: sample.alignMode || "match-width",
                    }),
                },
                [svgIcon("layers", 13), el("span", { text: sample.label || sample.name })]
              )
            )
          ),
        ]);
        body.appendChild(samplesWrap);
      }
    } else {
      // Active Reference Controls
      const visBtn = el(
        "button",
        {
          class: "rl-icon-btn",
          type: "button",
          title: t("refToggleVis", "Show / hide mockup"),
          "aria-label": t("refToggleVis", "Show / hide mockup"),
          onClick: () => applyPatch({ visible: !ref.visible }),
        },
        [svgIcon(ref.visible ? "eye" : "eyeOff", 14)]
      );

      const pasteIconBtn = el(
        "button",
        {
          class: "rl-icon-btn",
          type: "button",
          title: t("refPasteBtn", "Paste PNG (Ctrl+V)"),
          "aria-label": t("refPasteBtn", "Paste PNG (Ctrl+V)"),
          onClick: () => void pasteFromClipboardApi(),
        },
        [svgIcon("copy", 13)]
      );

      const replaceBtn = el(
        "button",
        {
          class: "rl-icon-btn",
          type: "button",
          title: t("refReplace", "Replace image"),
          "aria-label": t("refReplace", "Replace image"),
          onClick: () => ensureFileInput().click(),
        },
        [svgIcon("upload", 14)]
      );

      const removeBtn = el(
        "button",
        {
          class: "rl-icon-btn",
          type: "button",
          title: t("refRemove", "Remove mockup"),
          "aria-label": t("refRemove", "Remove mockup"),
          style: { color: "var(--rl-danger)" },
          onClick: clearReference,
        },
        [svgIcon("trash", 14)]
      );

      const sizeReadout = el("span", { class: "rl-mono rl-ref-size-readout" });

      const assetBar = el("div", { class: "rl-ref-asset-bar" }, [
        el("img", {
          class: "rl-ref-thumb",
          src: ref.thumbUrl || ref.dataUrl,
          alt: ref.name,
        }),
        el("div", { class: "rl-ref-asset-info" }, [
          el("div", { class: "rl-ref-asset-name", title: ref.name, text: ref.name }),
          sizeReadout,
        ]),
        el("div", { class: "rl-ref-asset-actions" }, [visBtn, pasteIconBtn, replaceBtn, removeBtn]),
      ]);

      // Quantitative Pixel-Match Fidelity Strip (unboxed tabular numerals + precision hairline meter)
      const fidelityText = el("span", { class: "rl-mono rl-ref-fidelity-text" });
      const rescanBtn = el(
        "button",
        {
          class: "rl-icon-btn rl-ref-rescan-btn",
          type: "button",
          title: t("refRescan", "Recalculate pixel match"),
          "aria-label": t("refRescan", "Recalculate pixel match"),
          onClick: () => scheduleFidelityCompute({ forceCapture: true, immediate: true }),
        },
        [svgIcon("refresh", 12)]
      );
      const fidelityFill = el("div", { class: "rl-ref-fidelity-fill" });
      const fidelityStrip = el("div", { class: "rl-ref-fidelity-strip", "data-tier": "idle" }, [
        el("div", { class: "rl-ref-fidelity-head" }, [fidelityText, rescanBtn]),
        el("div", { class: "rl-ref-fidelity-bar" }, [fidelityFill]),
      ]);

      const lockIconSlot = el("span", { class: "rl-ref-btn-icon" });
      const lockText = el("span");
      const lockBtn = el(
        "button",
        {
          class: "rl-btn is-sm rl-ref-lock-btn",
          type: "button",
          onClick: () => applyPatch({ locked: !ref.locked }),
        },
        [lockIconSlot, lockText]
      );

      const annotateBtn = el(
        "button",
        {
          class: "rl-btn is-primary is-sm rl-ref-annotate-btn",
          type: "button",
          onClick: () => {
            if (!ref.locked) applyPatch({ locked: true });
            actions.startReferenceDivergencePin();
          },
        },
        [svgIcon("comment", 13), el("span", { text: t("refAnnotate", "Annotate Divergence") })]
      );

      const primaryActions = el("div", { class: "rl-ref-primary-row" }, [lockBtn, annotateBtn]);

      // Opacity row
      const opacityVal = el("span", { class: "rl-mono rl-ref-val" });
      const opacityRange = el("input", {
        class: "rl-range rl-ref-range",
        type: "range",
        min: "0",
        max: "100",
        step: "1",
        "aria-label": t("refOpacity", "Opacity"),
      });
      opacityRange.addEventListener("input", () => {
        applyPatch({ opacity: Number(opacityRange.value) / 100 });
      });

      const opacityBlock = el("div", { class: "rl-ref-ctrl" }, [
        el("div", { class: "rl-ref-ctrl-head" }, [
          el("span", { text: t("refOpacity", "Opacity") }),
          el("div", { class: "rl-ref-quick-chips" }, [
            ...[25, 50, 75, 100].map((v) =>
              el("button", {
                class: "rl-ref-mini-btn",
                type: "button",
                text: `${v}%`,
                onClick: () => applyPatch({ opacity: v / 100 }),
              })
            ),
            opacityVal,
          ]),
        ]),
        opacityRange,
      ]);

      // Scale row
      const scaleVal = el("span", { class: "rl-mono rl-ref-val" });
      const scaleRange = el("input", {
        class: "rl-range rl-ref-range",
        type: "range",
        min: "10",
        max: "250",
        step: "1",
        "aria-label": t("refScale", "Scale"),
      });
      scaleRange.addEventListener("input", () => {
        applyPatch({ scale: Number(scaleRange.value) / 100 });
      });

      const scaleBlock = el("div", { class: "rl-ref-ctrl" }, [
        el("div", { class: "rl-ref-ctrl-head" }, [
          el("span", { text: t("refScale", "Scale") }),
          el("div", { class: "rl-ref-quick-chips" }, [
            ...REF_SCALE_PRESETS.map((preset) =>
              el("button", {
                class: "rl-ref-mini-btn",
                type: "button",
                text: preset.label,
                onClick: () => applyPatch({ scale: preset.scale }),
              })
            ),
            el("button", {
              class: "rl-ref-mini-btn",
              type: "button",
              text: t("refFitWidth", "Fit"),
              onClick: () => {
                const s = clampRefScale(window.innerWidth / Math.max(1, ref.naturalWidth));
                const scroll = currentScroll();
                applyPatch({ scale: s, x: ref.scrollAnchored ? scroll.x : 0 });
              },
            }),
            scaleVal,
          ]),
        ]),
        scaleRange,
      ]);

      // Compare Blend Mode (Onion | Diff | Multiply | Heatmap) & Split Curtain
      const blendDefs = [
        { mode: "normal", label: t("refModeOnion", "Onion") },
        { mode: "difference", label: t("refModeDiff", "Diff") },
        { mode: "multiply", label: t("refModeMultiply", "Multiply") },
        { mode: "heatmap", label: t("refModeHeatmap", "Heatmap") },
      ];
      const blendBtns = blendDefs.map((def) => {
        const btn = el("button", {
          class: "rl-seg-btn",
          type: "button",
          text: def.label,
          onClick: () => applyPatch({ blendMode: def.mode }),
        });
        return { mode: def.mode, btn };
      });

      const splitToggle = el(
        "button",
        {
          class: "rl-btn is-sm rl-ref-split-btn",
          type: "button",
          onClick: () => applyPatch({ splitEnabled: !ref.splitEnabled }),
        },
        [svgIcon("compare", 12), el("span", { text: t("refSplit", "Split") })]
      );

      const splitVal = el("span", { class: "rl-mono rl-ref-val" });
      const splitRange = el("input", {
        class: "rl-range rl-ref-range",
        type: "range",
        min: "2",
        max: "98",
        step: "1",
        "aria-label": t("refSplitPos", "Split position"),
      });
      splitRange.addEventListener("input", () => {
        applyPatch({ splitPos: Number(splitRange.value) });
      });
      const splitRow = el("div", { class: "rl-ref-split-row" }, [
        el("span", { class: "rl-ref-split-label", text: t("refSplitCurtain", "Curtain") }),
        splitRange,
        splitVal,
      ]);

      const compareBlock = el("div", { class: "rl-ref-ctrl" }, [
        el("div", { class: "rl-ref-compare-row" }, [
          el(
            "div",
            { class: "rl-seg-sm rl-ref-blend-seg", role: "group", "aria-label": t("refBlendAria", "Comparison blend mode") },
            blendBtns.map((b) => b.btn)
          ),
          splitToggle,
        ]),
        splitRow,
      ]);

      // Position X / Y + Anchor + Snap to Element
      const xInput = el("input", {
        class: "rl-ref-num-input",
        type: "number",
        step: "1",
        "aria-label": "X",
      });
      const yInput = el("input", {
        class: "rl-ref-num-input",
        type: "number",
        step: "1",
        "aria-label": "Y",
      });
      xInput.addEventListener("change", () => {
        const val = Number(xInput.value);
        if (Number.isFinite(val)) applyPatch({ x: Math.round(val) });
      });
      yInput.addEventListener("change", () => {
        const val = Number(yInput.value);
        if (Number.isFinite(val)) applyPatch({ y: Math.round(val) });
      });

      const anchorBtn = el("button", {
        class: "rl-btn is-sm rl-ref-anchor-btn",
        type: "button",
        onClick: () => {
          ref = convertAnchorMode(ref, !ref.scrollAnchored, currentScroll());
          mountStage();
          syncStoreMeta();
          schedulePersist();
          syncPanelInPlace();
          scheduleFidelityCompute({ forceCapture: false });
        },
      });

      const snapBtn = el(
        "button",
        {
          class: "rl-btn is-sm",
          type: "button",
          title: t("refSnapTitle", "Click any page element to align the mockup over it"),
          onClick: () => actions.startReferenceSnapPick(),
        },
        [svgIcon("focus", 13), el("span", { text: t("refSnapElement", "Snap to Element") })]
      );

      const resetBtn = el("button", {
        class: "rl-btn is-ghost is-sm",
        type: "button",
        text: t("reset", "Reset"),
        onClick: () => {
          const scroll = currentScroll();
          applyPatch({
            x: scroll.x,
            y: scroll.y + 72,
            scale: 1,
            opacity: 0.52,
            blendMode: "normal",
            splitEnabled: false,
            splitPos: 50,
            locked: false,
            visible: true,
            targetSelector: "",
          });
        },
      });

      const posBlock = el("div", { class: "rl-ref-pos-block" }, [
        el("div", { class: "rl-ref-xy-row" }, [
          el("label", { class: "rl-ref-xy-field" }, [el("span", { text: "X" }), xInput]),
          el("label", { class: "rl-ref-xy-field" }, [el("span", { text: "Y" }), yInput]),
          anchorBtn,
        ]),
        el("div", { class: "rl-ref-util-row" }, [snapBtn, resetBtn]),
        el("div", {
          class: "rl-ref-nudge-hint",
          text: t("refNudgeHint", "Arrows nudge 1px · Shift+Arrows 10px when unlocked"),
        }),
      ]);

      body.appendChild(assetBar);
      body.appendChild(fidelityStrip);
      body.appendChild(primaryActions);
      body.appendChild(opacityBlock);
      body.appendChild(scaleBlock);
      body.appendChild(compareBlock);
      body.appendChild(posBlock);

      panelRefs = {
        sizeReadout,
        fidelityStrip,
        fidelityText,
        fidelityFill,
        rescanBtn,
        opacityVal,
        opacityRange,
        scaleVal,
        scaleRange,
        xInput,
        yInput,
        lockBtn,
        lockIconSlot,
        lockText,
        visBtn,
        blendBtns,
        splitToggle,
        splitRow,
        splitVal,
        splitRange,
        anchorBtn,
      };
    }

    panel.appendChild(head);
    panel.appendChild(body);
    if (!reusing) {
      root.appendChild(panel);
    }

    const panelW = Math.min(352, Math.max(280, window.innerWidth - 24));
    const defaultTop = window.innerWidth <= 520 ? 14 : 72;
    const maxH = Math.min(620, Math.max(280, window.innerHeight - defaultTop - 92));
    panel.style.maxHeight = `${Math.round(maxH)}px`;
    if (prevLeft && prevTop) {
      panel.style.left = prevLeft;
      panel.style.top = prevTop;
    } else if (!reusing) {
      panel.style.left = `${Math.max(12, window.innerWidth - panelW - 16)}px`;
      panel.style.top = `${defaultTop}px`;
    }

    if (hadSameRefState) {
      body.scrollTop = prevScrollTop;
    }

    lastPanelHasRef = Boolean(ref);
    lastPanelLang = typeof t.getLang === "function" ? t.getLang() : "";
    cleanupDrag = makeDraggable(panel, head);
    if (ref) syncPanelInPlace();
  }

  function showDropBanner(show) {
    if (show) {
      if (!dropBanner) {
        dropBanner = el("div", { class: "rl-ref-drop-overlay" }, [
          el("div", { class: "rl-ref-drop-callout" }, [
            svgIcon("upload", 22),
            el("span", { text: t("refDropActive", "Drop design mockup to mount Onion-Skin overlay") }),
          ]),
        ]);
        root.appendChild(dropBanner);
      }
    } else if (dropBanner) {
      dropBanner.remove();
      dropBanner = null;
    }
  }

  function onScrollOrResize() {
    if (!ref || !ref.visible) return;
    if (!rafScrollId) {
      rafScrollId = requestAnimationFrame(() => {
        rafScrollId = 0;
        updateStageTransform();
      });
    }
    if (scrollSettleTimer) clearTimeout(scrollSettleTimer);
    scrollSettleTimer = setTimeout(() => {
      scrollSettleTimer = null;
      if (ref && ref.visible) {
        scheduleFidelityCompute({ forceCapture: true });
      }
    }, 240);
  }

  function onPaste(ev) {
    const state = store.getState();
    if (!state.referenceOpen || state.minimized) return;
    const source = extractClipboardImageSource(ev.clipboardData);
    if (!source) return;
    const insidePanel = Boolean(panel && typeof ev.composedPath === "function" && ev.composedPath().includes(panel));
    if (!insidePanel && isEditableEventTarget(ev)) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (source.kind === "blob") {
      void loadFromFile(source.blob, { preserveCalibration: true });
    } else if (source.kind === "dataUrl") {
      void loadFromDataUrl(source.dataUrl, {
        name: source.name || "figma-frame.svg",
        preserveCalibration: true,
      });
    }
  }

  let dragDepth = 0;
  function hasImageFileDrag(ev) {
    const types = ev.dataTransfer?.types;
    return Boolean(types && Array.from(types).includes("Files"));
  }

  function onDragEnter(ev) {
    const state = store.getState();
    if (!state.referenceOpen || state.minimized || !hasImageFileDrag(ev)) return;
    dragDepth += 1;
    showDropBanner(true);
  }

  function onDragOver(ev) {
    const state = store.getState();
    if (!state.referenceOpen || state.minimized || !hasImageFileDrag(ev)) return;
    ev.preventDefault();
  }

  function onDragLeave(ev) {
    const state = store.getState();
    if (!state.referenceOpen || !hasImageFileDrag(ev)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) showDropBanner(false);
  }

  function onDrop(ev) {
    const state = store.getState();
    dragDepth = 0;
    showDropBanner(false);
    if (!state.referenceOpen || state.minimized) return;
    const files = ev.dataTransfer?.files;
    if (!files || !files.length) return;
    const imageFile = Array.from(files).find((f) => f.type && f.type.startsWith("image/"));
    if (!imageFile) return;
    ev.preventDefault();
    void loadFromFile(imageFile, { preserveCalibration: true });
  }

  function onKeyDown(ev) {
    const state = store.getState();
    if (!ref || !ref.visible || ref.locked || state.minimized) return;
    if (isEditableEventTarget(ev)) return;
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const step = ev.shiftKey ? 10 : 1;
    let dx = 0;
    let dy = 0;
    if (ev.key === "ArrowLeft") dx = -step;
    else if (ev.key === "ArrowRight") dx = step;
    else if (ev.key === "ArrowUp") dy = -step;
    else if (ev.key === "ArrowDown") dy = step;
    else return;
    ev.preventDefault();
    ref = nudgeReference(ref, dx, dy);
    updateStageTransform();
    syncPanelInPlace();
    schedulePersist();
    scheduleFidelityCompute({ forceCapture: false });
  }

  async function syncRouteIfChanged() {
    const nextKey = pageKeyOf(pageUrl());
    if (nextKey === lastRouteKey) return;
    lastRouteKey = nextKey;
    ref = null;
    refDecodedCache = null;
    resetFidelityState({ clearLiveCache: true });
    await hydrate();
    if (!ref) {
      mountStage();
      syncStoreMeta();
      if (store.getState().referenceOpen) renderPanel();
    }
  }

  function onPopState() {
    void syncRouteIfChanged();
  }

  async function hydrate() {
    const url = pageUrl();
    lastRouteKey = pageKeyOf(url);
    const saved = await persistence.load(url);
    if (saved && saved.dataUrl) {
      ref = saved;
      mountStage();
      syncStoreMeta();
      if (store.getState().referenceOpen) renderPanel();
      scheduleFidelityCompute({ forceCapture: true });
    }
  }

  const unsub = store.subscribe((state, changed) => {
    if (changed.includes("referenceOpen") || changed.includes("minimized")) {
      if (state.minimized && layerEl) {
        layerEl.style.display = "none";
      } else if (layerEl) {
        layerEl.style.display = "";
      }
      if (state.referenceOpen && !state.minimized) {
        void syncRouteIfChanged();
        if (ref && ref.visible && fidelityState.status === "idle") {
          scheduleFidelityCompute({ forceCapture: !liveShotCache });
        }
        const curLang = typeof t.getLang === "function" ? t.getLang() : "";
        if (panel && panel.isConnected && Boolean(ref) === lastPanelHasRef && curLang === lastPanelLang) {
          if (ref) syncPanelInPlace();
          return;
        }
      }
      renderPanel();
    }
  });

  window.addEventListener("scroll", onScrollOrResize, { passive: true });
  window.addEventListener("resize", onScrollOrResize, { passive: true });
  window.addEventListener("popstate", onPopState);
  window.addEventListener("paste", onPaste, true);
  window.addEventListener("dragenter", onDragEnter);
  window.addEventListener("dragover", onDragOver);
  window.addEventListener("dragleave", onDragLeave);
  window.addEventListener("drop", onDrop);
  window.addEventListener("keydown", onKeyDown, true);

  if (store.getState().referenceOpen && !store.getState().minimized) {
    renderPanel();
  }

  return {
    hydrate,
    open: () => {
      void syncRouteIfChanged();
      if (store.getState().referenceOpen) {
        if (!panel && !store.getState().minimized) renderPanel();
      } else {
        store.setState({ referenceOpen: true });
      }
    },
    close: () => store.setState({ referenceOpen: false }),
    toggle: () => store.setState({ referenceOpen: !store.getState().referenceOpen }),
    isOpen: () => Boolean(panel),
    hasReference: () => Boolean(ref),
    getReference: () => ref,
    getFidelity: () => fidelityState,
    recomputeFidelity: (opts = {}) => computeLiveFidelity({ forceCapture: Boolean(opts.forceCapture) }),
    getAnnotationMetaForElement: (targetEl) => {
      if (!ref || !ref.visible) return null;
      const rect = targetEl && typeof targetEl.getBoundingClientRect === "function"
        ? targetEl.getBoundingClientRect()
        : null;
      return buildReferenceAnnotationMeta(ref, rect, currentScroll(), fidelityState.fidelity);
    },
    loadFromFile,
    loadFromDataUrl,
    pasteFromClipboard: pasteFromClipboardApi,
    alignToElement,
    setLocked: (locked) => applyPatch({ locked: Boolean(locked) }),
    setOpacity: (opacity) => applyPatch({ opacity }),
    setScale: (scale) => applyPatch({ scale }),
    setBlendMode: (blendMode) => applyPatch({ blendMode }),
    setSplit: (enabled, splitPos) =>
      applyPatch({
        splitEnabled: Boolean(enabled),
        ...(splitPos !== undefined ? { splitPos } : {}),
      }),
    clear: clearReference,
    refresh: () => {
      mountStage();
      if (panel && panel.isConnected) {
        const curLang = typeof t.getLang === "function" ? t.getLang() : "";
        if (Boolean(ref) === lastPanelHasRef && curLang === lastPanelLang) {
          if (ref) syncPanelInPlace();
        } else {
          renderPanel();
        }
      }
    },
    destroy() {
      unsub();
      if (persistTimer) clearTimeout(persistTimer);
      if (fidelityTimer) clearTimeout(fidelityTimer);
      if (scrollSettleTimer) clearTimeout(scrollSettleTimer);
      if (rafScrollId) cancelAnimationFrame(rafScrollId);
      onStagePointerUp();
      closePanel();
      showDropBanner(false);
      if (fileInput) {
        fileInput.remove();
        fileInput = null;
      }
      removeLightLayer();
      persistence.dispose();
      window.removeEventListener("scroll", onScrollOrResize);
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("paste", onPaste, true);
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("keydown", onKeyDown, true);
    },
  };
}
