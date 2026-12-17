import test from "node:test";
import assert from "node:assert/strict";

import {
  REF_DB_NAME,
  REF_DB_VERSION,
  REF_STORE_NAME,
  REF_CALIBRATION_STORE,
  clampRefOpacity,
  clampRefScale,
  clampSplitPos,
  normalizeBlendMode,
  createReferenceState,
  createReferenceCalibration,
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
  serializeReferenceForTransport,
  formatReferenceDeltaSummary,
  createReferenceStore,
} from "./reference-overlay.js";

function createFakeIndexedDB() {
  const dbs = new Map();
  return {
    _dbs: dbs,
    open(name, version = 1) {
      const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
      queueMicrotask(() => {
        let state = dbs.get(name);
        const isUpgrade = !state || version > state.version;
        if (!state) {
          state = { version, stores: new Map() };
          dbs.set(name, state);
        }
        const db = {
          version,
          objectStoreNames: {
            contains: (storeName) => state.stores.has(storeName),
          },
          createObjectStore: (storeName, opts = {}) => {
            if (!state.stores.has(storeName)) {
              state.stores.set(storeName, { keyPath: opts.keyPath || "pageKey", rows: new Map() });
            }
          },
          transaction(storeNames) {
            const names = Array.isArray(storeNames) ? storeNames : [storeNames];
            const tx = {
              oncomplete: null,
              onerror: null,
              objectStore(storeName) {
                if (!names.includes(storeName)) throw new Error(`Store ${storeName} not in transaction`);
                const bucket = state.stores.get(storeName);
                if (!bucket) throw new Error(`Missing store ${storeName}`);
                return {
                  put(val) {
                    bucket.rows.set(val[bucket.keyPath], val);
                  },
                  get(key) {
                    const getReq = { result: undefined, onsuccess: null, onerror: null };
                    queueMicrotask(() => {
                      getReq.result = bucket.rows.get(key);
                      getReq.onsuccess?.();
                    });
                    return getReq;
                  },
                  delete(key) {
                    bucket.rows.delete(key);
                  },
                };
              },
            };
            queueMicrotask(() => tx.oncomplete?.());
            return tx;
          },
          close() {},
        };
        req.result = db;
        if (isUpgrade) {
          state.version = version;
          req.onupgradeneeded?.();
        }
        req.onsuccess?.();
      });
      return req;
    },
  };
}

function createFakeUrlApi() {
  let seq = 0;
  const active = new Map();
  const revoked = [];
  return {
    active,
    revoked,
    createObjectURL(blob) {
      seq += 1;
      const url = `blob:ref-test/${seq}`;
      active.set(url, blob);
      return url;
    },
    revokeObjectURL(url) {
      active.delete(url);
      revoked.push(url);
    },
  };
}

test("reference-overlay: clamps opacity, scale, splitPos, and blend modes safely", () => {
  assert.equal(clampRefOpacity(-0.4), 0);
  assert.equal(clampRefOpacity(1.7), 1);
  assert.equal(clampRefOpacity(0.556), 0.56);
  assert.equal(clampRefOpacity("bad"), 0.5);

  assert.equal(clampRefScale(0.01), 0.1);
  assert.equal(clampRefScale(5.5), 3);
  assert.equal(clampRefScale(0.5), 0.5);
  assert.equal(clampRefScale(NaN), 1);

  assert.equal(clampSplitPos(-10), 2);
  assert.equal(clampSplitPos(120), 98);
  assert.equal(clampSplitPos(42.34), 42.3);

  assert.equal(normalizeBlendMode("difference"), "difference");
  assert.equal(normalizeBlendMode("multiply"), "multiply");
  assert.equal(normalizeBlendMode("heatmap"), "heatmap");
  assert.equal(normalizeBlendMode("unknown"), "normal");
});

test("reference-overlay: computes display size, scroll-anchored viewport rect, and anchor conversions", () => {
  const ref = createReferenceState({
    name: "billing-card@2x.png",
    dataUrl: "data:image/png;base64,AAAA",
    naturalWidth: 1200,
    naturalHeight: 600,
    x: 160,
    y: 900,
    scale: 0.5,
    scrollAnchored: true,
  });

  assert.deepEqual(referenceDisplaySize(ref), { width: 600, height: 300 });

  const vpRect = referenceViewportRect(ref, { x: 0, y: 400 });
  assert.deepEqual(vpRect, {
    left: 160,
    top: 500,
    width: 600,
    height: 300,
    right: 760,
    bottom: 800,
  });

  const asFixed = convertAnchorMode(ref, false, { x: 20, y: 400 });
  assert.equal(asFixed.scrollAnchored, false);
  assert.equal(asFixed.x, 140);
  assert.equal(asFixed.y, 500);

  const backDoc = convertAnchorMode(asFixed, true, { x: 20, y: 400 });
  assert.equal(backDoc.scrollAnchored, true);
  assert.equal(backDoc.x, 160);
  assert.equal(backDoc.y, 900);

  const nudged = nudgeReference(backDoc, 10, -1);
  assert.equal(nudged.x, 170);
  assert.equal(nudged.y, 899);
});

test("reference-overlay: aligns cleanly to target element rect and serializes fidelity + pixel deltas", () => {
  const ref = createReferenceState({
    name: "figma-billing.png",
    dataUrl: "data:image/png;base64,BBBB",
    naturalWidth: 1200,
    naturalHeight: 800,
    scale: 1,
    blendMode: "heatmap",
    scrollAnchored: true,
  });

  const targetRect = { left: 120, top: 240, width: 600, height: 380 };
  const aligned = alignReferenceToRect(ref, targetRect, {
    mode: "match-width",
    scroll: { x: 0, y: 500 },
    selector: "article#billing-card",
  });

  assert.equal(aligned.x, 120);
  assert.equal(aligned.y, 740);
  assert.equal(aligned.scale, 0.5);
  assert.equal(aligned.targetSelector, "article#billing-card");

  const driftedRect = { left: 128, top: 252, width: 600, height: 380 };
  const delta = computeAlignmentDelta(aligned, driftedRect, { x: 0, y: 500 });
  assert.equal(delta.dx, 8);
  assert.equal(delta.dy, 12);
  assert.equal(delta.dw, 0);
  assert.equal(delta.dh, -20);

  const meta = buildReferenceAnnotationMeta(
    aligned,
    driftedRect,
    { x: 0, y: 500 },
    { matchPercent: 94.2, changedPercent: 5.8, threshold: 22 }
  );
  const wire = serializeReferenceForTransport(meta);
  assert.equal(wire.name, "figma-billing.png");
  assert.equal(wire.blendMode, "heatmap");
  assert.equal(wire.displayWidth, 600);
  assert.equal(wire.displayHeight, 400);
  assert.deepEqual(wire.delta, { dx: 8, dy: 12, dw: 0, dh: -20 });
  assert.deepEqual(wire.fidelity, { matchPercent: 94.2, changedPercent: 5.8, threshold: 22 });
  assert.equal("dataUrl" in wire, false);

  const summary = formatReferenceDeltaSummary(wire);
  assert.match(summary, /figma-billing\.png/);
  assert.match(summary, /94\.2% match/);
  assert.match(summary, /600×400 @ 50%/);
  assert.match(summary, /Δpos \+8px, \+12px/);
  assert.match(summary, /Δsize 0px, -20px/);
});

test("reference-overlay: computeReferenceFidelity reuses computePixelDelta with alpha-masked heatmap", () => {
  // 10 pixels total: 8 opaque, 2 transparent Figma corner pixels
  const refRgba = new Uint8ClampedArray(10 * 4);
  const liveRgba = new Uint8ClampedArray(10 * 4);
  for (let i = 0; i < 10; i += 1) {
    const o = i * 4;
    if (i < 2) {
      // Transparent reference margin: live page differs wildly, must NOT penalize match %
      refRgba[o] = 0;
      refRgba[o + 1] = 0;
      refRgba[o + 2] = 0;
      refRgba[o + 3] = 0;
      liveRgba[o] = 250;
      liveRgba[o + 1] = 240;
      liveRgba[o + 2] = 230;
      liveRgba[o + 3] = 255;
    } else if (i < 8) {
      // Matching opaque pixels (6/8)
      refRgba[o] = 100;
      refRgba[o + 1] = 120;
      refRgba[o + 2] = 140;
      refRgba[o + 3] = 255;
      liveRgba[o] = 102;
      liveRgba[o + 1] = 119;
      liveRgba[o + 2] = 141;
      liveRgba[o + 3] = 255;
    } else {
      // Divergent opaque pixels (2/8 -> 75.0% match)
      refRgba[o] = 225;
      refRgba[o + 1] = 29;
      refRgba[o + 2] = 46;
      refRgba[o + 3] = 255;
      liveRgba[o] = 20;
      liveRgba[o + 1] = 20;
      liveRgba[o + 2] = 20;
      liveRgba[o + 3] = 255;
    }
  }

  const res = computeReferenceFidelity(refRgba, liveRgba, { threshold: 22 });
  assert.equal(res.comparedPixels, 8);
  assert.equal(res.changedPixels, 2);
  assert.equal(res.matchPercent, 75);
  assert.equal(res.changedPercent, 25);
  assert.equal(res.tier, "low");
  // Transparent pixels must stay fully transparent in heatmap output
  assert.equal(res.diffRgba[3], 0);
  assert.equal(res.diffRgba[7], 0);
  // Divergent opaque pixels must glow warm vermilion/amber in heatmap output
  assert.ok(res.diffRgba[8 * 4] >= 225);
  assert.ok(res.diffRgba[8 * 4 + 3] >= 215);

  // Exact match
  const exact = computeReferenceFidelity(liveRgba, liveRgba, { threshold: 22 });
  assert.equal(exact.matchPercent, 100);
  assert.equal(exact.changedPixels, 0);
  assert.equal(exact.tier, "high");
});

test("reference-overlay: estimateVisualOffsetDelta recovers synthetic x/y shift", () => {
  const w = 64;
  const h = 48;
  const refRgba = new Uint8ClampedArray(w * h * 4);
  const liveRgba = new Uint8ClampedArray(w * h * 4);

  const paintBox = (buf, bx, by, bw, bh) => {
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const i = (y * w + x) * 4;
        const inside = x >= bx && x < bx + bw && y >= by && y < by + bh;
        const v = inside ? 240 : 20;
        buf[i] = v;
        buf[i + 1] = v;
        buf[i + 2] = v;
        buf[i + 3] = 255;
      }
    }
  };

  paintBox(refRgba, 16, 12, 24, 18);
  paintBox(liveRgba, 19, 10, 24, 18); // shifted +3px X, -2px Y

  const est = estimateVisualOffsetDelta(refRgba, liveRgba, w, h, w, h, 10);
  assert.equal(est.dx, 3);
  assert.equal(est.dy, -2);
  assert.ok(est.confidence >= 0.8);
});

test("reference-overlay: computeRefToViewportCrop handles partial and offscreen geometry", () => {
  const partial = computeRefToViewportCrop(
    { left: -50, top: 100, width: 400, height: 200 },
    { width: 1280, height: 800 }
  );
  assert.ok(partial);
  assert.deepEqual(partial.viewportClip, { left: 0, top: 100, width: 350, height: 200 });
  assert.equal(partial.refNorm.x, 50 / 400);
  assert.equal(partial.refNorm.w, 350 / 400);

  const offscreen = computeRefToViewportCrop(
    { left: 0, top: 1200, width: 400, height: 200 },
    { width: 1280, height: 800 }
  );
  assert.equal(offscreen, null);
});

test("reference-overlay: formatFidelitySummary renders localized metric + geometric deltas", () => {
  assert.equal(
    formatFidelitySummary(
      { matchPercent: 94.2 },
      { dx: 2, dy: 0, dw: -4, dh: 0 },
      { alignedTemplate: "{pct}% alinhado" }
    ),
    "94.2% alinhado · Δx +2px, Δw -4px"
  );
  assert.equal(
    formatFidelitySummary({ matchPercent: 100 }, { dx: 0, dy: 0, dw: 0, dh: 0 }),
    "100.0% aligned · Δ 0px"
  );
  assert.equal(
    formatFidelitySummary({ matchPercent: 88.5 }, null, { alignedTemplate: "{pct}% aligned" }),
    "88.5% aligned"
  );
});

test("reference-overlay: extractClipboardImageSource handles PNG items, files fallback, and Figma SVG text", () => {
  const pngFile = { name: "image.png", type: "image/png" };
  const fromItems = extractClipboardImageSource({
    items: [{ type: "image/png", getAsFile: () => pngFile }],
  });
  assert.equal(fromItems.kind, "blob");
  assert.equal(fromItems.blob, pngFile);

  const fromFiles = extractClipboardImageSource({
    items: [],
    files: [{ name: "Frame 1.png", type: "" }],
  });
  assert.equal(fromFiles.kind, "blob");
  assert.equal(fromFiles.name, "Frame 1.png");

  const fromSvg = extractClipboardImageSource({
    items: [],
    files: [],
    getData: (mime) => (mime === "text/plain" ? '<svg width="40" height="40"><rect width="40" height="40"/></svg>' : ""),
  });
  assert.equal(fromSvg.kind, "dataUrl");
  assert.equal(fromSvg.mime, "image/svg+xml");
  assert.match(fromSvg.dataUrl, /^data:image\/svg\+xml;charset=utf-8,/);

  const plainText = extractClipboardImageSource({
    items: [],
    files: [],
    getData: () => "hello world",
  });
  assert.equal(plainText, null);
});

test("reference-overlay: IndexedDB v2 store persists binary blobs and per-route (x, y, scale) calibration", async () => {
  const fakeIdb = createFakeIndexedDB();
  const fakeUrl = createFakeUrlApi();
  const tinyPng =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

  const store = createReferenceStore({ indexedDB: fakeIdb, urlApi: fakeUrl });

  await store.save("http://localhost:3000/dashboard?tab=1", {
    name: "figma-dash.png",
    dataUrl: tinyPng,
    naturalWidth: 1440,
    naturalHeight: 900,
    x: 124,
    y: 88,
    scale: 0.75,
    opacity: 0.6,
    blendMode: "heatmap",
    targetSelector: "main.dash",
  });

  await store.save("http://localhost:3000/settings", {
    name: "figma-settings.png",
    dataUrl: tinyPng,
    naturalWidth: 800,
    naturalHeight: 600,
    x: 32,
    y: 44,
    scale: 1.25,
    blendMode: "difference",
  });

  // Verify IndexedDB v2 stored binary Blob (not raw Base64) and separate calibration records
  const dbState = fakeIdb._dbs.get(REF_DB_NAME);
  assert.equal(dbState.version, REF_DB_VERSION);
  const rawDashRow = dbState.stores.get(REF_STORE_NAME).rows.get("http://localhost:3000/dashboard");
  assert.ok(rawDashRow.imageBlob instanceof Blob, "reference image must be stored as binary Blob in IDB v2");
  assert.equal("dataUrl" in rawDashRow, false);
  const rawDashCal = dbState.stores.get(REF_CALIBRATION_STORE).rows.get("http://localhost:3000/dashboard");
  assert.equal(rawDashCal.x, 124);
  assert.equal(rawDashCal.y, 88);
  assert.equal(rawDashCal.scale, 0.75);

  // Simulate full reload with a fresh store instance backed by the same IndexedDB
  const reloadedStore = createReferenceStore({ indexedDB: fakeIdb, urlApi: fakeUrl });
  const loadedDash = await reloadedStore.load("http://localhost:3000/dashboard#section");
  const loadedSettings = await reloadedStore.load("http://localhost:3000/settings");
  assert.equal(loadedDash.x, 124);
  assert.equal(loadedDash.y, 88);
  assert.equal(loadedDash.scale, 0.75);
  assert.equal(loadedDash.blendMode, "heatmap");
  assert.match(loadedDash.dataUrl, /^blob:ref-test\//);
  assert.equal(loadedSettings.x, 32);
  assert.equal(loadedSettings.scale, 1.25);

  // Removing image with default keepCalibration: true preserves route calibration for next Ctrl+V paste
  await reloadedStore.remove("http://localhost:3000/dashboard");
  assert.equal(await reloadedStore.load("http://localhost:3000/dashboard"), null);
  assert.ok(fakeUrl.revoked.length >= 1, "ObjectURL must be revoked on remove");

  const savedCal = await reloadedStore.loadCalibration("http://localhost:3000/dashboard");
  assert.ok(savedCal);
  assert.equal(savedCal.x, 124);
  assert.equal(savedCal.y, 88);
  assert.equal(savedCal.scale, 0.75);

  const pastedNewFrame = createReferenceState({
    name: "figma-dash-v2.png",
    dataUrl: tinyPng,
    naturalWidth: 1440,
    naturalHeight: 900,
    x: 0,
    y: 0,
    scale: 1,
  });
  const calibrated = applySavedCalibration(pastedNewFrame, savedCal);
  assert.equal(calibrated.x, 124);
  assert.equal(calibrated.y, 88);
  assert.equal(calibrated.scale, 0.75);
  assert.equal(calibrated.blendMode, "heatmap");
  assert.equal(calibrated.targetSelector, "main.dash");

  // Legacy v1 Base64 record still hydrates cleanly
  dbState.stores.get(REF_STORE_NAME).rows.set("http://localhost:3000/legacy", {
    pageKey: "http://localhost:3000/legacy",
    name: "legacy.png",
    dataUrl: tinyPng,
    naturalWidth: 400,
    naturalHeight: 300,
    x: 15,
    y: 25,
    scale: 1,
  });
  const legacy = await reloadedStore.load("http://localhost:3000/legacy");
  assert.ok(legacy);
  assert.equal(legacy.dataUrl, tinyPng);
  assert.equal(legacy.x, 15);

  reloadedStore.dispose();
  assert.equal(fakeUrl.active.size, 0, "dispose() must revoke all remaining ObjectURLs");
});

test("reference-overlay: memory persistence store saves, loads, and removes per-page reference", async () => {
  const store = createReferenceStore({ memoryOnly: true });
  const saved = await store.save("http://localhost:3000/#workspace", {
    name: "spec.png",
    dataUrl: "data:image/png;base64,CCCC",
    naturalWidth: 800,
    naturalHeight: 500,
    x: 40,
    y: 120,
    scale: 0.75,
    opacity: 0.6,
    locked: true,
    blendMode: "difference",
  });
  assert.equal(saved.locked, true);

  const loaded = await store.load("http://localhost:3000/?foo=1");
  assert.ok(loaded);
  assert.equal(loaded.name, "spec.png");
  assert.equal(loaded.scale, 0.75);
  assert.equal(loaded.blendMode, "difference");
  assert.equal(loaded.locked, true);

  const cal = createReferenceCalibration(loaded, "http://localhost:3000/");
  assert.equal(cal.x, 40);
  assert.equal(cal.y, 120);
  assert.equal(cal.scale, 0.75);

  await store.remove("http://localhost:3000/");
  const afterRemove = await store.load("http://localhost:3000/");
  assert.equal(afterRemove, null);
});
