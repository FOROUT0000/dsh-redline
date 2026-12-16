import { pageKeyOf } from "./baseline-diff-meta.js";
import {
  REF_BLEND_MODES,
  MIN_REF_SCALE,
  MAX_REF_SCALE,
  DEFAULT_REF_OPACITY,
  DEFAULT_REF_SCALE,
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

const DB_NAME = "dsh-redline-references";
const DB_VERSION = 1;
const STORE_NAME = "references";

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

export function buildReferenceAnnotationMeta(ref, elementRect, scroll = { x: 0, y: 0 }) {
  if (!ref) return null;
  const disp = referenceDisplaySize(ref);
  const delta = elementRect ? computeAlignmentDelta(ref, elementRect, scroll) : null;
  return {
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
}


export function decodeReferenceImageBlob(fileOrBlob, fallbackName = "pasted-mockup.png") {
  return new Promise((resolve) => {
    if (!fileOrBlob || typeof FileReader === "undefined") {
      resolve(null);
      return;
    }
    const name =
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
        // Normalize oversized bitmaps into crisp bounded PNG/WebP dataUrls while keeping SVG crisp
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

export function createReferenceStore({ memoryOnly = false } = {}) {
  const mem = new Map();
  let dbPromise = null;

  function openDb() {
    if (memoryOnly || typeof indexedDB === "undefined") return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: "pageKey" });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return dbPromise;
  }

  async function save(pageUrl, refState) {
    const key = pageKeyOf(pageUrl || "");
    if (!refState || !refState.dataUrl) return null;
    const record = createReferenceState({ ...refState, pageKey: key });
    mem.set(key, record);
    const db = await openDb();
    if (!db) return record;
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(record);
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
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => {
          const val = req.result ? createReferenceState(req.result) : mem.get(key) || null;
          if (val) mem.set(key, val);
          resolve(val);
        };
        req.onerror = () => resolve(mem.get(key) || null);
      } catch {
        resolve(mem.get(key) || null);
      }
    });
  }

  async function remove(pageUrl) {
    const key = pageKeyOf(pageUrl || "");
    mem.delete(key);
    const db = await openDb();
    if (!db) return true;
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  return { save, load, remove };
}
