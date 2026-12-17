import { pageKeyOf } from "./baseline-diff-meta.js";

export const REF_BLEND_MODES = Object.freeze(["normal", "difference", "multiply", "heatmap"]);
export const MIN_REF_SCALE = 0.1;
export const MAX_REF_SCALE = 3;
export const DEFAULT_REF_OPACITY = 0.5;
export const DEFAULT_REF_SCALE = 1;

export const REF_DB_NAME = "dsh-redline-references";
export const REF_DB_VERSION = 2;
export const REF_STORE_NAME = "references";
export const REF_CALIBRATION_STORE = "calibrations";

const clamp = (v, lo, hi, k, fb) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n * k) / k)) : fb;
};

export const clampRefOpacity = (v) => clamp(v, 0, 1, 100, DEFAULT_REF_OPACITY);
export const clampRefScale = (v) => clamp(v, MIN_REF_SCALE, MAX_REF_SCALE, 1000, DEFAULT_REF_SCALE);
export const normalizeBlendMode = (m) => (REF_BLEND_MODES.includes(m) ? m : "normal");

const posInt = (v) => Math.max(1, Math.round(Number(v) || 1));
const round0 = (v) => Math.round(Number(v) || 0);

export function serializeReferenceForTransport(m) {
  if (!m || typeof m !== "object") return null;
  const out = {
    name: String(m.name || "reference-mockup.png").slice(0, 120),
    naturalWidth: posInt(m.naturalWidth),
    naturalHeight: posInt(m.naturalHeight),
    displayWidth: posInt(m.displayWidth),
    displayHeight: posInt(m.displayHeight),
    x: round0(m.x),
    y: round0(m.y),
    scale: clampRefScale(m.scale),
    opacity: clampRefOpacity(m.opacity),
    blendMode: normalizeBlendMode(m.blendMode),
    scrollAnchored: m.scrollAnchored !== false,
  };
  const d = m.delta;
  if (d && typeof d === "object") {
    out.delta = { dx: round0(d.dx), dy: round0(d.dy), dw: round0(d.dw), dh: round0(d.dh) };
  }
  const f = m.fidelity;
  if (f && typeof f === "object" && Number.isFinite(Number(f.matchPercent))) {
    const mp = clamp(f.matchPercent, 0, 100, 10, 0);
    out.fidelity = {
      matchPercent: mp,
      changedPercent: clamp(f.changedPercent, 0, 100, 10, Math.round((100 - mp) * 10) / 10),
      threshold: Number.isFinite(Number(f.threshold)) ? posInt(f.threshold) : 22,
    };
  }
  return out;
}

export function formatReferenceDeltaSummary(m) {
  if (!m) return "";
  const pct = Math.round(clampRefScale(m.scale) * 100);
  const op = Math.round(clampRefOpacity(m.opacity) * 100);
  const parts = [`${m.name} (${m.displayWidth}×${m.displayHeight} @ ${pct}%, ${op}% ${m.blendMode})`];
  if (m.fidelity && Number.isFinite(Number(m.fidelity.matchPercent))) {
    parts.push(`${Number(m.fidelity.matchPercent).toFixed(1)}% match`);
  }
  if (m.delta) {
    const fmt = (n) => (n > 0 ? `+${n}` : `${n}`);
    parts.push(`Δpos ${fmt(m.delta.dx)}px, ${fmt(m.delta.dy)}px · Δsize ${fmt(m.delta.dw)}px, ${fmt(m.delta.dh)}px`);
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
        for (const s of [REF_STORE_NAME, REF_CALIBRATION_STORE]) {
          if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: "pageKey" });
        }
      };
      req.onsuccess = () => {
        try {
          const getReq = req.result.transaction(REF_STORE_NAME, "readonly").objectStore(REF_STORE_NAME).get(key);
          getReq.onsuccess = () => resolve(Boolean(getReq.result && (getReq.result.dataUrl || getReq.result.imageBlob)));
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
