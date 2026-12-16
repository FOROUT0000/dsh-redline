import {
  BASELINE_DB_NAME,
  BASELINE_STORE_NAME,
  BASELINE_DB_VERSION,
  BASELINE_LS_KEY,
  BASELINE_MAX_PER_PAGE,
  BASELINE_MAX_AGE_MS,
  pageKeyOf,
  dataUrlToBlob,
  serializeBaselineForIdb,
  createBaselineRecord,
  partitionPageBaselines,
  pruneBaselines,
  findBaselineForPin,
  createBaselineStore,
} from "./baseline-diff-meta.js";

export {
  BASELINE_DB_NAME,
  BASELINE_STORE_NAME,
  BASELINE_DB_VERSION,
  BASELINE_LS_KEY,
  BASELINE_MAX_PER_PAGE,
  BASELINE_MAX_AGE_MS,
  pageKeyOf,
  dataUrlToBlob,
  serializeBaselineForIdb,
  createBaselineRecord,
  partitionPageBaselines,
  pruneBaselines,
  findBaselineForPin,
  createBaselineStore,
};

export function clampSplitRatio(ratio) {
  const num = Number(ratio);
  if (!Number.isFinite(num)) return 0.5;
  return Math.max(0, Math.min(1, num));
}

export function clampOnionOpacity(opacity) {
  const num = Number(opacity);
  if (!Number.isFinite(num)) return 0.55;
  return Math.max(0, Math.min(1, num));
}

export function computeDiffStageRect(liveRect, baseline, viewport = { width: 1280, height: 800 }) {
  const vw = Math.max(320, Number(viewport?.width) || 1280);
  const vh = Math.max(240, Number(viewport?.height) || 800);
  const lr = liveRect || { left: 40, top: 80, width: 200, height: 80 };
  const baseW = Number(baseline?.width) > 0 ? Number(baseline.width) : Math.max(24, Math.ceil(lr.width));
  const baseH = Number(baseline?.height) > 0 ? Number(baseline.height) : Math.max(24, Math.ceil(lr.height));
  const offsetX = Number.isFinite(baseline?.offsetX) ? Number(baseline.offsetX) : Math.max(0, Math.round((baseW - lr.width) / 2));
  const offsetY = Number.isFinite(baseline?.offsetY) ? Number(baseline.offsetY) : Math.max(0, Math.round((baseH - lr.height) / 2));

  const left = Math.round(lr.left - offsetX);
  const top = Math.round(lr.top - offsetY);
  const width = Math.max(24, Math.round(baseW));
  const height = Math.max(24, Math.round(baseH));

  const prevElW = Number(baseline?.elWidth) > 0 ? Number(baseline.elWidth) : Math.round(lr.width);
  const prevElH = Number(baseline?.elHeight) > 0 ? Number(baseline.elHeight) : Math.round(lr.height);
  const dw = Math.round(lr.width - prevElW);
  const dh = Math.round(lr.height - prevElH);

  const hudHeight = 46;
  const dockClearance = 82;
  const roomAbove = top - 12;
  const roomBelow = vh - dockClearance - (top + height) - 12;
  let hudPlacement = "top";
  if (roomAbove >= hudHeight) {
    hudPlacement = "top";
  } else if (roomBelow >= hudHeight) {
    hudPlacement = "bottom";
  } else {
    hudPlacement = roomAbove >= roomBelow ? "top" : "bottom";
  }

  return {
    left,
    top,
    width,
    height,
    offsetX,
    offsetY,
    elWidth: Math.round(lr.width),
    elHeight: Math.round(lr.height),
    sizeDelta: { dw, dh },
    hudPlacement,
    hudTop:
      hudPlacement === "top"
        ? Math.max(10, top - hudHeight - 10)
        : Math.min(vh - dockClearance - hudHeight, top + height + 10),
    hudCenterX: Math.max(16, Math.min(vw - 16, left + width / 2)),
  };
}

export function computePixelDelta(rgbaBefore, rgbaAfter, options = {}) {
  const threshold = Number.isFinite(options.threshold) ? Math.max(1, Number(options.threshold)) : 22;
  const len = Math.min(rgbaBefore?.length || 0, rgbaAfter?.length || 0);
  const totalPixels = Math.floor(len / 4);
  if (totalPixels <= 0) {
    return {
      changedPixels: 0,
      totalPixels: 0,
      changedRatio: 0,
      changedPercent: 0,
      maxDelta: 0,
      diffRgba: new Uint8ClampedArray(0),
    };
  }

  const diffRgba = new Uint8ClampedArray(totalPixels * 4);
  const thresholdSq = threshold * threshold;
  let changedPixels = 0;
  let maxDelta = 0;

  for (let p = 0; p < totalPixels; p += 1) {
    const i = p * 4;
    const dr = rgbaAfter[i] - rgbaBefore[i];
    const dg = rgbaAfter[i + 1] - rgbaBefore[i + 1];
    const db = rgbaAfter[i + 2] - rgbaBefore[i + 2];
    const da = rgbaAfter[i + 3] - rgbaBefore[i + 3];

    // Perceptual luminance-weighted color distance squared + alpha sensitivity
    const distSq = 0.299 * dr * dr + 0.587 * dg * dg + 0.114 * db * db + 0.25 * da * da;
    if (distSq > thresholdSq) {
      changedPixels += 1;
      const dist = Math.sqrt(distSq);
      if (dist > maxDelta) maxDelta = dist;
      const intensity = Math.min(1, (dist - threshold) / 140);
      // Crisp vermilion -> warm amber heat highlight for changed pixels
      diffRgba[i] = Math.round(225 + 26 * intensity);
      diffRgba[i + 1] = Math.round(29 + 162 * intensity);
      diffRgba[i + 2] = Math.round(46 - 10 * intensity);
      diffRgba[i + 3] = Math.round(215 + 40 * intensity);
    } else {
      // Dimmed desaturated after-pixel silhouette so changed regions pop immediately
      const luma = Math.round(0.299 * rgbaAfter[i] + 0.587 * rgbaAfter[i + 1] + 0.114 * rgbaAfter[i + 2]);
      const muted = Math.round(14 + luma * 0.22);
      diffRgba[i] = muted;
      diffRgba[i + 1] = muted + 3;
      diffRgba[i + 2] = muted + 8;
      diffRgba[i + 3] = 228;
    }
  }

  const changedRatio = changedPixels / totalPixels;
  return {
    changedPixels,
    totalPixels,
    changedRatio,
    changedPercent: Math.round(changedRatio * 1000) / 10,
    maxDelta: Math.round(maxDelta * 10) / 10,
    diffRgba,
  };
}

