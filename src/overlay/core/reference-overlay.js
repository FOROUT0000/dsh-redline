import { pageKeyOf, dataUrlToBlob, isBlobLike } from "./baseline-diff-meta.js";
import { computePixelDelta } from "./baseline-diff.js";
import {
  REF_BLEND_MODES,
  MIN_REF_SCALE,
  MAX_REF_SCALE,
  DEFAULT_REF_OPACITY,
  DEFAULT_REF_SCALE,
  REF_DB_NAME,
  REF_DB_VERSION,
  REF_STORE_NAME,
  REF_CALIBRATION_STORE,
  clampRefOpacity,
  clampRefScale,
  normalizeBlendMode,
  serializeReferenceForTransport,
  formatReferenceDeltaSummary,
} from "./reference-overlay-meta.js";

export {
  REF_BLEND_MODES,
  MIN_REF_SCALE,
  MAX_REF_SCALE,
  DEFAULT_REF_OPACITY,
  DEFAULT_REF_SCALE,
  REF_DB_NAME,
  REF_DB_VERSION,
  REF_STORE_NAME,
  REF_CALIBRATION_STORE,
  clampRefOpacity,
  clampRefScale,
  normalizeBlendMode,
  serializeReferenceForTransport,
  formatReferenceDeltaSummary,
};

export const REF_LAYER_ID = "dsh-redline-ref-layer";
export const REF_SCALE_PRESETS = Object.freeze([
  { id: "0.5", label: "@2x", scale: 0.5 },
  { id: "1", label: "1×", scale: 1 },
  { id: "1.5", label: "1.5×", scale: 1.5 },
]);

export const MAX_REF_IMAGE_DIM = 2400;
export const REF_FIDELITY_SAMPLE_MAX_EDGE = 480;
export const REF_FIDELITY_ALPHA_MIN = 16;

export function clampSplitPos(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 50;
  return Math.max(2, Math.min(98, Math.round(num * 10) / 10));
}

export function createReferenceState(input = {}) {
  const naturalWidth = Math.max(1, Math.round(Number(input.naturalWidth) || 1));
  const naturalHeight = Math.max(1, Math.round(Number(input.naturalHeight) || 1));
  return {
    id: typeof input.id === "string" && input.id ? input.id : `ref_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    pageKey: typeof input.pageKey === "string" ? input.pageKey : "",
    name: String(input.name || "reference-mockup.png").slice(0, 120),
    dataUrl: typeof input.dataUrl === "string" ? input.dataUrl : "",
    thumbUrl: typeof input.thumbUrl === "string" ? input.thumbUrl : "",
    naturalWidth,
    naturalHeight,
    x: Number.isFinite(Number(input.x)) ? Math.round(Number(input.x)) : 0,
    y: Number.isFinite(Number(input.y)) ? Math.round(Number(input.y)) : 0,
    scale: clampRefScale(input.scale ?? DEFAULT_REF_SCALE),
    opacity: clampRefOpacity(input.opacity ?? DEFAULT_REF_OPACITY),
    locked: Boolean(input.locked),
    visible: input.visible !== false,
    scrollAnchored: input.scrollAnchored !== false,
    blendMode: normalizeBlendMode(input.blendMode),
    splitEnabled: Boolean(input.splitEnabled),
    splitPos: clampSplitPos(input.splitPos ?? 50),
    invert: Boolean(input.invert),
    targetSelector: typeof input.targetSelector === "string" ? input.targetSelector.slice(0, 320) : "",
    createdAt: typeof input.createdAt === "string" ? input.createdAt : new Date().toISOString(),
  };
}

export function createReferenceCalibration(input = {}, pageKey = "") {
  return {
    pageKey: pageKey ? pageKeyOf(pageKey) : pageKeyOf(input.pageKey || ""),
    x: Number.isFinite(Number(input.x)) ? Math.round(Number(input.x)) : 0,
    y: Number.isFinite(Number(input.y)) ? Math.round(Number(input.y)) : 0,
    scale: clampRefScale(input.scale ?? DEFAULT_REF_SCALE),
    opacity: clampRefOpacity(input.opacity ?? DEFAULT_REF_OPACITY),
    scrollAnchored: input.scrollAnchored !== false,
    blendMode: normalizeBlendMode(input.blendMode),
    splitEnabled: Boolean(input.splitEnabled),
    splitPos: clampSplitPos(input.splitPos ?? 50),
    targetSelector: typeof input.targetSelector === "string" ? input.targetSelector.slice(0, 320) : "",
    naturalWidth: Math.max(1, Math.round(Number(input.naturalWidth) || 1)),
    naturalHeight: Math.max(1, Math.round(Number(input.naturalHeight) || 1)),
    updatedAt: Number.isFinite(Number(input.updatedAt)) ? Number(input.updatedAt) : Date.now(),
  };
}

export function applySavedCalibration(baseRef, savedCal) {
  if (!baseRef || !savedCal || typeof savedCal !== "object") return baseRef;
  return createReferenceState({
    ...baseRef,
    x: Number.isFinite(Number(savedCal.x)) ? Math.round(Number(savedCal.x)) : baseRef.x,
    y: Number.isFinite(Number(savedCal.y)) ? Math.round(Number(savedCal.y)) : baseRef.y,
    scale: clampRefScale(savedCal.scale ?? baseRef.scale),
    opacity: clampRefOpacity(savedCal.opacity ?? baseRef.opacity),
    scrollAnchored: savedCal.scrollAnchored !== false,
    blendMode: normalizeBlendMode(savedCal.blendMode ?? baseRef.blendMode),
    splitEnabled: Boolean(savedCal.splitEnabled),
    splitPos: clampSplitPos(savedCal.splitPos ?? baseRef.splitPos),
    targetSelector:
      typeof savedCal.targetSelector === "string" && savedCal.targetSelector
        ? savedCal.targetSelector
        : baseRef.targetSelector,
  });
}

export function referenceDisplaySize(ref) {
  if (!ref) return { width: 0, height: 0 };
  const s = clampRefScale(ref.scale);
  return {
    width: Math.max(1, Math.round((Number(ref.naturalWidth) || 1) * s)),
    height: Math.max(1, Math.round((Number(ref.naturalHeight) || 1) * s)),
  };
}

export function referenceViewportRect(ref, scroll = { x: 0, y: 0 }) {
  if (!ref) return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
  const { width, height } = referenceDisplaySize(ref);
  const sx = Number(scroll?.x) || 0;
  const sy = Number(scroll?.y) || 0;
  const left = ref.scrollAnchored !== false ? Math.round(ref.x - sx) : Math.round(ref.x);
  const top = ref.scrollAnchored !== false ? Math.round(ref.y - sy) : Math.round(ref.y);
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  };
}

export function convertAnchorMode(ref, nextScrollAnchored, scroll = { x: 0, y: 0 }) {
  if (!ref) return ref;
  const cur = ref.scrollAnchored !== false;
  const next = Boolean(nextScrollAnchored);
  if (cur === next) return ref;
  const sx = Number(scroll?.x) || 0;
  const sy = Number(scroll?.y) || 0;
  return {
    ...ref,
    scrollAnchored: next,
    x: next ? Math.round(ref.x + sx) : Math.round(ref.x - sx),
    y: next ? Math.round(ref.y + sy) : Math.round(ref.y - sy),
  };
}

export function nudgeReference(ref, dx, dy) {
  if (!ref) return ref;
  return {
    ...ref,
    x: Math.round((Number(ref.x) || 0) + (Number(dx) || 0)),
    y: Math.round((Number(ref.y) || 0) + (Number(dy) || 0)),
  };
}

export function alignReferenceToRect(ref, rect, { mode = "match-width", scroll = { x: 0, y: 0 }, selector = "" } = {}) {
  if (!ref || !rect) return ref;
  const sx = ref.scrollAnchored !== false ? Number(scroll?.x) || 0 : 0;
  const sy = ref.scrollAnchored !== false ? Number(scroll?.y) || 0 : 0;
  const targetLeft = Math.round((Number(rect.left) || 0) + sx);
  const targetTop = Math.round((Number(rect.top) || 0) + sy);
  const targetW = Math.max(1, Number(rect.width) || 1);
  const targetH = Math.max(1, Number(rect.height) || 1);
  const natW = Math.max(1, Number(ref.naturalWidth) || 1);
  const natH = Math.max(1, Number(ref.naturalHeight) || 1);

  let nextScale = clampRefScale(ref.scale);
  let nextX = targetLeft;
  let nextY = targetTop;

  if (mode === "match-width" || mode === "fit-width") {
    nextScale = clampRefScale(targetW / natW);
    nextX = targetLeft;
    nextY = targetTop;
  } else if (mode === "center") {
    const dispW = natW * nextScale;
    const dispH = natH * nextScale;
    nextX = Math.round(targetLeft + (targetW - dispW) / 2);
    nextY = Math.round(targetTop + (targetH - dispH) / 2);
  } else if (mode === "contain") {
    nextScale = clampRefScale(Math.min(targetW / natW, targetH / natH));
    const dispW = natW * nextScale;
    const dispH = natH * nextScale;
    nextX = Math.round(targetLeft + (targetW - dispW) / 2);
    nextY = Math.round(targetTop + (targetH - dispH) / 2);
  }

  return {
    ...ref,
    x: nextX,
    y: nextY,
    scale: nextScale,
    targetSelector: selector || ref.targetSelector || "",
  };
}

export function computeAlignmentDelta(ref, elementRect, scroll = { x: 0, y: 0 }) {
  if (!ref || !elementRect) return null;
  const refRect = referenceViewportRect(ref, scroll);
  const elLeft = Math.round(Number(elementRect.left) || 0);
  const elTop = Math.round(Number(elementRect.top) || 0);
  const elWidth = Math.round(Number(elementRect.width) || 0);
  const elHeight = Math.round(Number(elementRect.height) || 0);
  return {
    dx: Math.round(elLeft - refRect.left),
    dy: Math.round(elTop - refRect.top),
    dw: Math.round(elWidth - refRect.width),
    dh: Math.round(elHeight - refRect.height),
    refRect,
    elementRect: { left: elLeft, top: elTop, width: elWidth, height: elHeight },
  };
}

export function computeRefToViewportCrop(refRect, viewport = { width: 1280, height: 800 }) {
  if (!refRect || refRect.width <= 0 || refRect.height <= 0) return null;
  const vw = Math.max(1, Number(viewport?.width) || 1280);
  const vh = Math.max(1, Number(viewport?.height) || 800);
  const left = Math.max(0, Math.round(refRect.left));
  const top = Math.max(0, Math.round(refRect.top));
  const right = Math.min(vw, Math.round(refRect.left + refRect.width));
  const bottom = Math.min(vh, Math.round(refRect.top + refRect.height));
  const width = right - left;
  const height = bottom - top;
  if (width < 4 || height < 4) return null;

  const refRelX = (left - refRect.left) / refRect.width;
  const refRelY = (top - refRect.top) / refRect.height;
  const refRelW = width / refRect.width;
  const refRelH = height / refRect.height;

  const vpRelX = left / vw;
  const vpRelY = top / vh;
  const vpRelW = width / vw;
  const vpRelH = height / vh;

  return {
    viewportClip: { left, top, width, height },
    refNorm: { x: refRelX, y: refRelY, w: refRelW, h: refRelH },
    vpNorm: { x: vpRelX, y: vpRelY, w: vpRelW, h: vpRelH },
    coverageRatio: Math.round(((width * height) / (refRect.width * refRect.height)) * 1000) / 1000,
  };
}

export function computeReferenceFidelity(refRgba, liveRgba, options = {}) {
  const threshold = Number.isFinite(options.threshold) ? Math.max(1, Number(options.threshold)) : 22;
  const alphaMin = Number.isFinite(options.alphaMin) ? Math.max(0, Number(options.alphaMin)) : REF_FIDELITY_ALPHA_MIN;
  const len = Math.min(refRgba?.length || 0, liveRgba?.length || 0);
  const totalPixels = Math.floor(len / 4);
  if (totalPixels <= 0) {
    return {
      matchPercent: 0,
      changedPercent: 0,
      matchRatio: 0,
      changedRatio: 0,
      changedPixels: 0,
      comparedPixels: 0,
      totalPixels: 0,
      maxDelta: 0,
      threshold,
      tier: "low",
      diffRgba: new Uint8ClampedArray(0),
    };
  }

  // Mask transparent Figma frame margins/corners so only opaque reference pixels count toward fidelity
  const maskedRef = new Uint8ClampedArray(totalPixels * 4);
  let opaquePixels = 0;
  let hasTransparent = false;
  for (let p = 0; p < totalPixels; p += 1) {
    const i = p * 4;
    if (refRgba[i + 3] < alphaMin) {
      hasTransparent = true;
      maskedRef[i] = liveRgba[i];
      maskedRef[i + 1] = liveRgba[i + 1];
      maskedRef[i + 2] = liveRgba[i + 2];
      maskedRef[i + 3] = liveRgba[i + 3];
    } else {
      opaquePixels += 1;
      maskedRef[i] = refRgba[i];
      maskedRef[i + 1] = refRgba[i + 1];
      maskedRef[i + 2] = refRgba[i + 2];
      maskedRef[i + 3] = refRgba[i + 3];
    }
  }

  const delta = computePixelDelta(hasTransparent ? maskedRef : refRgba, liveRgba, { threshold });
  if (hasTransparent && delta.diffRgba.length === totalPixels * 4) {
    for (let p = 0; p < totalPixels; p += 1) {
      const i = p * 4;
      if (refRgba[i + 3] < alphaMin) {
        delta.diffRgba[i] = 0;
        delta.diffRgba[i + 1] = 0;
        delta.diffRgba[i + 2] = 0;
        delta.diffRgba[i + 3] = 0;
      }
    }
  }

  const comparedPixels = opaquePixels > 0 ? opaquePixels : delta.totalPixels;
  const changedRatio = comparedPixels > 0 ? Math.min(1, delta.changedPixels / comparedPixels) : 0;
  const matchRatio = Math.max(0, Math.min(1, 1 - changedRatio));
  const matchPercent = Math.round(matchRatio * 1000) / 10;
  const changedPercent = Math.round(changedRatio * 1000) / 10;
  const tier = matchPercent >= 95 ? "high" : matchPercent >= 85 ? "medium" : "low";

  return {
    matchPercent,
    changedPercent,
    matchRatio,
    changedRatio,
    changedPixels: delta.changedPixels,
    comparedPixels,
    totalPixels: delta.totalPixels,
    maxDelta: delta.maxDelta,
    threshold,
    tier,
    diffRgba: delta.diffRgba,
  };
}

// Fast O(W+H) 1D edge-projection cross-correlation fallback when no DOM element is snapped
export function estimateVisualOffsetDelta(refRgba, liveRgba, width, height, displayW = width, displayH = height, maxShiftPx = 16) {
  const w = Math.floor(Number(width) || 0);
  const h = Math.floor(Number(height) || 0);
  if (w < 8 || h < 8 || !refRgba || !liveRgba || refRgba.length < w * h * 4 || liveRgba.length < w * h * 4) {
    return { dx: 0, dy: 0, confidence: 0 };
  }

  const refCol = new Float32Array(w);
  const liveCol = new Float32Array(w);
  const refRow = new Float32Array(h);
  const liveRow = new Float32Array(h);

  for (let y = 0; y < h; y += 1) {
    let prevRefL = 0;
    let prevLiveL = 0;
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      const a = refRgba[i + 3];
      const rL = a < REF_FIDELITY_ALPHA_MIN ? 0 : 0.299 * refRgba[i] + 0.587 * refRgba[i + 1] + 0.114 * refRgba[i + 2];
      const lL = 0.299 * liveRgba[i] + 0.587 * liveRgba[i + 1] + 0.114 * liveRgba[i + 2];
      if (x > 0 && a >= REF_FIDELITY_ALPHA_MIN) {
        refCol[x] += Math.abs(rL - prevRefL);
        liveCol[x] += Math.abs(lL - prevLiveL);
      }
      if (a >= REF_FIDELITY_ALPHA_MIN) {
        refRow[y] += rL;
        liveRow[y] += lL;
      }
      prevRefL = rL;
      prevLiveL = lL;
    }
  }

  // Convert row sums to 1D vertical edge gradient
  const refRowGrad = new Float32Array(h);
  const liveRowGrad = new Float32Array(h);
  for (let y = 1; y < h; y += 1) {
    refRowGrad[y] = Math.abs(refRow[y] - refRow[y - 1]);
    liveRowGrad[y] = Math.abs(liveRow[y] - liveRow[y - 1]);
  }

  const findBestShift = (sigA, sigB, maxShift) => {
    const n = sigA.length;
    const lim = Math.min(Math.max(1, Math.floor(maxShift)), Math.floor(n / 4));
    let bestShift = 0;
    let bestScore = -1;
    let zeroScore = 0;
    for (let s = -lim; s <= lim; s += 1) {
      let dot = 0;
      let normA = 0;
      let normB = 0;
      const start = Math.max(1, -s);
      const end = Math.min(n - 1, n - 1 - s);
      for (let k = start; k < end; k += 1) {
        const va = sigA[k];
        const vb = sigB[k + s];
        dot += va * vb;
        normA += va * va;
        normB += vb * vb;
      }
      const denom = Math.sqrt(normA * normB);
      const score = denom > 1e-6 ? dot / denom : 0;
      if (s === 0) zeroScore = score;
      if (score > bestScore + 0.002 || (Math.abs(score - bestScore) <= 0.002 && Math.abs(s) < Math.abs(bestShift))) {
        bestScore = score;
        bestShift = s;
      }
    }
    const gain = bestScore - zeroScore;
    return {
      shift: bestScore >= 0.45 && (bestShift === 0 || gain >= 0.015) ? bestShift : 0,
      score: bestScore,
    };
  };

  const scaleX = Math.max(0.1, Number(displayW) || w) / w;
  const scaleY = Math.max(0.1, Number(displayH) || h) / h;
  const maxSampleX = Math.max(2, Math.round(maxShiftPx / scaleX));
  const maxSampleY = Math.max(2, Math.round(maxShiftPx / scaleY));

  const bx = findBestShift(refCol, liveCol, maxSampleX);
  const by = findBestShift(refRowGrad, liveRowGrad, maxSampleY);

  return {
    dx: Math.round(bx.shift * scaleX),
    dy: Math.round(by.shift * scaleY),
    confidence: Math.round(Math.min(bx.score, by.score) * 100) / 100,
  };
}

export function formatFidelitySummary(fidelity, delta = null, { alignedTemplate = "{pct}% aligned" } = {}) {
  if (!fidelity || !Number.isFinite(Number(fidelity.matchPercent))) return "";
  const pctStr = Number(fidelity.matchPercent).toFixed(1);
  const lead = String(alignedTemplate || "{pct}% aligned").replace("{pct}", pctStr);
  if (!delta || typeof delta !== "object") return lead;

  const fmt = (n) => {
    const r = Math.round(Number(n) || 0);
    return r > 0 ? `+${r}` : `${r}`;
  };
  const axes = [];
  if (Number.isFinite(Number(delta.dx)) && Math.round(Number(delta.dx)) !== 0) axes.push(`Δx ${fmt(delta.dx)}px`);
  if (Number.isFinite(Number(delta.dy)) && Math.round(Number(delta.dy)) !== 0) axes.push(`Δy ${fmt(delta.dy)}px`);
  if (Number.isFinite(Number(delta.dw)) && Math.round(Number(delta.dw)) !== 0) axes.push(`Δw ${fmt(delta.dw)}px`);
  if (Number.isFinite(Number(delta.dh)) && Math.round(Number(delta.dh)) !== 0) axes.push(`Δh ${fmt(delta.dh)}px`);

  if (axes.length === 0) {
    return `${lead} · Δ 0px`;
  }
  return `${lead} · ${axes.join(", ")}`;
}

export function extractClipboardImageSource(clipboardData) {
  if (!clipboardData) return null;

  // 1) Standard ClipboardDataItemList (Figma "Copy as PNG" / screenshots)
  const items = clipboardData.items ? Array.from(clipboardData.items) : [];
  for (const item of items) {
    if (item && typeof item.type === "string" && item.type.startsWith("image/")) {
      const file = typeof item.getAsFile === "function" ? item.getAsFile() : null;
      if (file) {
        return { kind: "blob", blob: file, mime: item.type, name: file.name || "" };
      }
    }
  }

  // 2) ClipboardData.files fallback (Electron / macOS / Chromium bridges where items type can be empty)
  const files = clipboardData.files ? Array.from(clipboardData.files) : [];
  for (const file of files) {
    if (!file) continue;
    const type = String(file.type || "");
    const name = String(file.name || "");
    if (type.startsWith("image/") || /\.(png|jpe?g|webp|svg|gif)$/i.test(name)) {
      return { kind: "blob", blob: file, mime: type || "image/png", name };
    }
  }

  // 3) Figma "Copy as SVG" text fallback
  if (typeof clipboardData.getData === "function") {
    const svgText = (clipboardData.getData("image/svg+xml") || clipboardData.getData("text/plain") || "").trim();
    if (/^<svg[\s>]/i.test(svgText) && /<\/svg>\s*$/i.test(svgText)) {
      return {
        kind: "dataUrl",
        dataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`,
        mime: "image/svg+xml",
        name: "figma-frame.svg",
      };
    }
  }

  return null;
}

export function buildReferenceAnnotationMeta(ref, elementRect, scroll = { x: 0, y: 0 }, fidelity = null) {
  if (!ref) return null;
  const disp = referenceDisplaySize(ref);
  const delta = elementRect ? computeAlignmentDelta(ref, elementRect, scroll) : null;
  const out = {
    name: String(ref.name || "reference-mockup.png").slice(0, 120),
    naturalWidth: ref.naturalWidth,
    naturalHeight: ref.naturalHeight,
    displayWidth: disp.width,
    displayHeight: disp.height,
    x: Math.round(ref.x || 0),
    y: Math.round(ref.y || 0),
    scale: clampRefScale(ref.scale),
    opacity: clampRefOpacity(ref.opacity),
    blendMode: normalizeBlendMode(ref.blendMode),
    scrollAnchored: ref.scrollAnchored !== false,
    delta: delta
      ? {
          dx: delta.dx,
          dy: delta.dy,
          dw: delta.dw,
          dh: delta.dh,
        }
      : null,
  };
  if (fidelity && Number.isFinite(Number(fidelity.matchPercent))) {
    out.fidelity = {
      matchPercent: Math.round(Number(fidelity.matchPercent) * 10) / 10,
      changedPercent: Number.isFinite(Number(fidelity.changedPercent))
        ? Math.round(Number(fidelity.changedPercent) * 10) / 10
        : Math.round((100 - Number(fidelity.matchPercent)) * 10) / 10,
      threshold: Number.isFinite(Number(fidelity.threshold)) ? Math.round(Number(fidelity.threshold)) : 22,
    };
  }
  return out;
}

function isGenericClipboardName(name) {
  return !name || /^(image|pasted-image|clipboard|blob|file)(\.[a-z0-9]+)?$/i.test(name.trim());
}

export function decodeReferenceImageBlob(fileOrBlob, fallbackName = "pasted-mockup.png") {
  return new Promise((resolve) => {
    if (!fileOrBlob || typeof FileReader === "undefined") {
      resolve(null);
      return;
    }
    const rawName =
      typeof fileOrBlob.name === "string" && fileOrBlob.name.trim()
        ? fileOrBlob.name.trim().slice(0, 120)
        : fallbackName;
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = typeof reader.result === "string" ? reader.result : "";
      if (!rawUrl.startsWith("data:image/")) {
        resolve(null);
        return;
      }
      const img = new Image();
      img.onload = () => {
        const naturalWidth = Math.max(1, img.naturalWidth || img.width || 800);
        const naturalHeight = Math.max(1, img.naturalHeight || img.height || 600);
        const name = isGenericClipboardName(rawName)
          ? `figma-frame-${naturalWidth}x${naturalHeight}.png`
          : rawName;
        // Normalize oversized bitmaps into crisp bounded PNG dataUrls while keeping SVG crisp
        let dataUrl = rawUrl;
        let thumbUrl = rawUrl;
        try {
          const isSvg = rawUrl.startsWith("data:image/svg+xml");
          const maxDim = Math.max(naturalWidth, naturalHeight);
          if (!isSvg && maxDim > MAX_REF_IMAGE_DIM) {
            const ratio = MAX_REF_IMAGE_DIM / maxDim;
            const cw = Math.max(1, Math.round(naturalWidth * ratio));
            const ch = Math.max(1, Math.round(naturalHeight * ratio));
            const canvas = document.createElement("canvas");
            canvas.width = cw;
            canvas.height = ch;
            const ctx = canvas.getContext("2d");
            if (ctx) {
              ctx.drawImage(img, 0, 0, cw, ch);
              dataUrl = canvas.toDataURL("image/png");
            }
          }
          // Generate compact thumbnail for Inspector/HUD preview
          const tRatio = Math.min(1, 240 / maxDim);
          const tw = Math.max(1, Math.round(naturalWidth * tRatio));
          const th = Math.max(1, Math.round(naturalHeight * tRatio));
          const tCanvas = document.createElement("canvas");
          tCanvas.width = tw;
          tCanvas.height = th;
          const tCtx = tCanvas.getContext("2d");
          if (tCtx) {
            tCtx.drawImage(img, 0, 0, tw, th);
            thumbUrl = tCanvas.toDataURL("image/jpeg", 0.72);
          }
        } catch {
          // Keep original dataUrl if canvas export is unavailable
        }
        resolve({
          name,
          dataUrl,
          thumbUrl,
          naturalWidth,
          naturalHeight,
        });
      };
      img.onerror = () => resolve(null);
      img.src = rawUrl;
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(fileOrBlob);
  });
}

export function decodeReferenceDataUrl(dataUrl, name = "figma-spec.svg") {
  return new Promise((resolve) => {
    if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.onload = () => {
      const naturalWidth = Math.max(1, img.naturalWidth || img.width || 600);
      const naturalHeight = Math.max(1, img.naturalHeight || img.height || 360);
      resolve({
        name: String(name || "figma-spec.png").slice(0, 120),
        dataUrl,
        thumbUrl: dataUrl,
        naturalWidth,
        naturalHeight,
      });
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function serializeReferenceForIdb(record, rawBlobs = null) {
  if (!record || typeof record !== "object") return null;
  const { dataUrl, thumbUrl, imageBlob: curBlob, thumbBlob: curThumb, ...meta } = record;
  const imageBlob = isBlobLike(rawBlobs?.imageBlob)
    ? rawBlobs.imageBlob
    : isBlobLike(curBlob)
      ? curBlob
      : dataUrlToBlob(dataUrl);
  if (!imageBlob) {
    return { ...meta, dataUrl: dataUrl || "", thumbUrl: thumbUrl || "" };
  }
  const row = { ...meta, imageBlob };
  const thumbBlob = isBlobLike(rawBlobs?.thumbBlob)
    ? rawBlobs.thumbBlob
    : isBlobLike(curThumb)
      ? curThumb
      : thumbUrl && thumbUrl !== dataUrl
        ? dataUrlToBlob(thumbUrl)
        : null;
  if (thumbBlob) {
    row.thumbBlob = thumbBlob;
  } else if (thumbUrl && thumbUrl !== dataUrl && !thumbUrl.startsWith("blob:")) {
    row.thumbUrl = thumbUrl;
  }
  return row;
}

export function createReferenceStore({ memoryOnly = false, indexedDB: idbOverride = null, urlApi: urlOverride = null } = {}) {
  const mem = new Map();
  const calMem = new Map();
  const blobCache = new Map();
  const objectUrls = new Map();
  const urlApi = urlOverride || (typeof globalThis.URL !== "undefined" ? globalThis.URL : null);
  let dbPromise = null;
  let dbInst = null;

  function revokeKeyUrls(key) {
    const prev = objectUrls.get(key);
    if (!prev) return;
    objectUrls.delete(key);
    if (typeof urlApi?.revokeObjectURL !== "function") return;
    try {
      if (prev.dataUrl) urlApi.revokeObjectURL(prev.dataUrl);
      if (prev.thumbOwned && prev.thumbUrl && prev.thumbUrl !== prev.dataUrl) {
        urlApi.revokeObjectURL(prev.thumbUrl);
      }
    } catch {
    }
  }

  function hydrateRow(key, row) {
    if (!row || typeof row !== "object") return null;
    if (!isBlobLike(row.imageBlob)) {
      const { imageBlob: _a, thumbBlob: _b, ...rest } = row;
      if (!rest.dataUrl) return null;
      return createReferenceState({ ...rest, pageKey: key });
    }
    const { imageBlob, thumbBlob, ...meta } = row;
    blobCache.set(key, { imageBlob, thumbBlob: isBlobLike(thumbBlob) ? thumbBlob : null });
    if (typeof urlApi?.createObjectURL !== "function") {
      return createReferenceState({ ...meta, pageKey: key, dataUrl: meta.dataUrl || "", thumbUrl: meta.thumbUrl || "" });
    }
    const sig = `${meta.id || ""}:${imageBlob.size}:${isBlobLike(thumbBlob) ? thumbBlob.size : 0}`;
    const prev = objectUrls.get(key);
    if (prev && prev.sig === sig) {
      return createReferenceState({ ...meta, pageKey: key, dataUrl: prev.dataUrl, thumbUrl: prev.thumbUrl });
    }
    if (prev) revokeKeyUrls(key);
    const dataUrl = urlApi.createObjectURL(imageBlob);
    const thumbOwned = isBlobLike(thumbBlob);
    const thumbUrl = thumbOwned ? urlApi.createObjectURL(thumbBlob) : meta.thumbUrl || dataUrl;
    objectUrls.set(key, { dataUrl, thumbUrl, thumbOwned, sig });
    return createReferenceState({ ...meta, pageKey: key, dataUrl, thumbUrl });
  }

  function openDb() {
    const idb = idbOverride || (typeof globalThis.indexedDB !== "undefined" ? globalThis.indexedDB : null);
    if (memoryOnly || !idb || typeof idb.open !== "function") return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        const req = idb.open(REF_DB_NAME, REF_DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(REF_STORE_NAME)) {
            db.createObjectStore(REF_STORE_NAME, { keyPath: "pageKey" });
          }
          if (!db.objectStoreNames.contains(REF_CALIBRATION_STORE)) {
            db.createObjectStore(REF_CALIBRATION_STORE, { keyPath: "pageKey" });
          }
        };
        req.onsuccess = () => {
          dbInst = req.result;
          resolve(dbInst);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return dbPromise;
  }

  async function saveCalibration(pageUrl, calInput) {
    const key = pageKeyOf(pageUrl || "");
    if (!calInput || typeof calInput !== "object") return null;
    const cal = createReferenceCalibration(calInput, key);
    calMem.set(key, cal);
    const db = await openDb();
    if (!db || !db.objectStoreNames.contains(REF_CALIBRATION_STORE)) return cal;
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(REF_CALIBRATION_STORE, "readwrite");
        tx.objectStore(REF_CALIBRATION_STORE).put(cal);
        tx.oncomplete = () => resolve(cal);
        tx.onerror = () => resolve(cal);
      } catch {
        resolve(cal);
      }
    });
  }

  async function loadCalibration(pageUrl) {
    const key = pageKeyOf(pageUrl || "");
    const db = await openDb();
    if (!db || !db.objectStoreNames.contains(REF_CALIBRATION_STORE)) {
      return calMem.get(key) || null;
    }
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(REF_CALIBRATION_STORE, "readonly");
        const req = tx.objectStore(REF_CALIBRATION_STORE).get(key);
        req.onsuccess = () => {
          const val = req.result ? createReferenceCalibration(req.result, key) : calMem.get(key) || null;
          if (val) calMem.set(key, val);
          resolve(val);
        };
        req.onerror = () => resolve(calMem.get(key) || null);
      } catch {
        resolve(calMem.get(key) || null);
      }
    });
  }

  async function removeCalibration(pageUrl) {
    const key = pageKeyOf(pageUrl || "");
    calMem.delete(key);
    const db = await openDb();
    if (!db || !db.objectStoreNames.contains(REF_CALIBRATION_STORE)) return true;
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(REF_CALIBRATION_STORE, "readwrite");
        tx.objectStore(REF_CALIBRATION_STORE).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async function save(pageUrl, refState) {
    const key = pageKeyOf(pageUrl || "");
    if (!refState || !refState.dataUrl) return null;
    const record = createReferenceState({ ...refState, pageKey: key });
    const cal = createReferenceCalibration(record, key);
    mem.set(key, record);
    calMem.set(key, cal);
    const db = await openDb();
    if (!db) return record;
    const cachedBlobs = record.dataUrl.startsWith("blob:") ? blobCache.get(key) : null;
    const row = serializeReferenceForIdb(record, cachedBlobs);
    if (row && isBlobLike(row.imageBlob)) {
      blobCache.set(key, { imageBlob: row.imageBlob, thumbBlob: isBlobLike(row.thumbBlob) ? row.thumbBlob : null });
    }
    const storeNames = db.objectStoreNames.contains(REF_CALIBRATION_STORE)
      ? [REF_STORE_NAME, REF_CALIBRATION_STORE]
      : [REF_STORE_NAME];
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(storeNames, "readwrite");
        tx.objectStore(REF_STORE_NAME).put(row);
        if (storeNames.length > 1) {
          tx.objectStore(REF_CALIBRATION_STORE).put(cal);
        }
        tx.oncomplete = () => resolve(record);
        tx.onerror = () => resolve(record);
      } catch {
        resolve(record);
      }
    });
  }

  async function load(pageUrl) {
    const key = pageKeyOf(pageUrl || "");
    const db = await openDb();
    if (!db) return mem.get(key) || null;
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(REF_STORE_NAME, "readonly");
        const req = tx.objectStore(REF_STORE_NAME).get(key);
        req.onsuccess = () => {
          const val = req.result ? hydrateRow(key, req.result) : mem.get(key) || null;
          if (val) mem.set(key, val);
          resolve(val);
        };
        req.onerror = () => resolve(mem.get(key) || null);
      } catch {
        resolve(mem.get(key) || null);
      }
    });
  }

  async function remove(pageUrl, { keepCalibration = true } = {}) {
    const key = pageKeyOf(pageUrl || "");
    mem.delete(key);
    blobCache.delete(key);
    revokeKeyUrls(key);
    if (!keepCalibration) calMem.delete(key);
    const db = await openDb();
    if (!db) return true;
    const storeNames =
      !keepCalibration && db.objectStoreNames.contains(REF_CALIBRATION_STORE)
        ? [REF_STORE_NAME, REF_CALIBRATION_STORE]
        : [REF_STORE_NAME];
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(storeNames, "readwrite");
        tx.objectStore(REF_STORE_NAME).delete(key);
        if (storeNames.length > 1) {
          tx.objectStore(REF_CALIBRATION_STORE).delete(key);
        }
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  function dispose() {
    for (const key of Array.from(objectUrls.keys())) revokeKeyUrls(key);
    blobCache.clear();
    try {
      dbInst?.close?.();
    } catch {
    }
    dbInst = null;
    dbPromise = null;
  }

  return {
    save,
    load,
    remove,
    saveCalibration,
    loadCalibration,
    removeCalibration,
    dispose,
  };
}
