import { pageKeyOf } from "./baseline-diff-meta.js";

export const REF_BLEND_MODES = Object.freeze(["normal", "difference", "multiply"]);
export const MIN_REF_SCALE = 0.1;
export const MAX_REF_SCALE = 3;
export const DEFAULT_REF_OPACITY = 0.5;
export const DEFAULT_REF_SCALE = 1;

const REF_DB_NAME = "dsh-redline-references";
const REF_DB_VERSION = 1;
const REF_STORE_NAME = "references";

export function clampRefOpacity(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_REF_OPACITY;
  return Math.max(0, Math.min(1, Math.round(num * 100) / 100));
}

export function clampRefScale(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_REF_SCALE;
  return Math.max(MIN_REF_SCALE, Math.min(MAX_REF_SCALE, Math.round(num * 1000) / 1000));
}

export function normalizeBlendMode(mode) {
  return REF_BLEND_MODES.includes(mode) ? mode : "normal";
}

export function serializeReferenceForTransport(meta) {
  if (!meta || typeof meta !== "object") return null;
  const out = {
    name: String(meta.name || "reference-mockup.png").slice(0, 120),
    naturalWidth: Math.max(1, Math.round(Number(meta.naturalWidth) || 1)),
    naturalHeight: Math.max(1, Math.round(Number(meta.naturalHeight) || 1)),
    displayWidth: Math.max(1, Math.round(Number(meta.displayWidth) || 1)),
    displayHeight: Math.max(1, Math.round(Number(meta.displayHeight) || 1)),
    x: Math.round(Number(meta.x) || 0),
    y: Math.round(Number(meta.y) || 0),
    scale: clampRefScale(meta.scale),
    opacity: clampRefOpacity(meta.opacity),
    blendMode: normalizeBlendMode(meta.blendMode),
    scrollAnchored: meta.scrollAnchored !== false,
  };
  if (meta.delta && typeof meta.delta === "object") {
    out.delta = {
      dx: Math.round(Number(meta.delta.dx) || 0),
      dy: Math.round(Number(meta.delta.dy) || 0),
      dw: Math.round(Number(meta.delta.dw) || 0),
      dh: Math.round(Number(meta.delta.dh) || 0),
    };
  }
  return out;
}

export function formatReferenceDeltaSummary(meta) {
  if (!meta) return "";
  const pct = Math.round(clampRefScale(meta.scale) * 100);
  const op = Math.round(clampRefOpacity(meta.opacity) * 100);
  const parts = [`${meta.name} (${meta.displayWidth}×${meta.displayHeight} @ ${pct}%, ${op}% ${meta.blendMode})`];
  if (meta.delta) {
    const fmt = (n) => (n > 0 ? `+${n}` : `${n}`);
    parts.push(`Δpos ${fmt(meta.delta.dx)}px, ${fmt(meta.delta.dy)}px · Δsize ${fmt(meta.delta.dw)}px, ${fmt(meta.delta.dh)}px`);
  }
  return parts.join(" · ");
}

export function hasSavedReferenceForPage(pageUrl) {
  if (typeof indexedDB === "undefined") return Promise.resolve(false);
  const key = pageKeyOf(pageUrl || "");
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(REF_DB_NAME, REF_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(REF_STORE_NAME)) {
          db.createObjectStore(REF_STORE_NAME, { keyPath: "pageKey" });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction(REF_STORE_NAME, "readonly");
          const getReq = tx.objectStore(REF_STORE_NAME).get(key);
          getReq.onsuccess = () => resolve(Boolean(getReq.result && getReq.result.dataUrl));
          getReq.onerror = () => resolve(false);
        } catch {
          resolve(false);
        }
      };
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}
