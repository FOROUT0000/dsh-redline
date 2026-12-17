import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createLivePatch } from "./css-engine.js";
import { applyAuditFixLive } from "./color-a11y.js";
import {
  hasOriginalStateMutations,
  withOriginalElementState,
} from "./baseline-diff-meta.js";
import {
  BASELINE_STORE_NAME,
  BASELINE_DB_VERSION,
  pageKeyOf,
  dataUrlToBlob,
  serializeBaselineForIdb,
  clampSplitRatio,
  clampOnionOpacity,
  computeDiffStageRect,
  computePixelDelta,
  pruneBaselines,
  findBaselineForPin,
  createBaselineStore,
} from "./baseline-diff.js";

function makeBase64DataUrl(byteLength, mime = "image/webp", seed = 42) {
  const bytes = new Uint8Array(byteLength);
  for (let i = 0; i < byteLength; i += 1) {
    bytes[i] = (seed + i * 31) & 0xff;
  }
  return `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
}

function createMockIndexedDB(initialRows = []) {
  const rows = new Map();
  for (const r of initialRows) rows.set(r.id, r);
  const indexes = new Map();
  const stats = {
    openVersion: 0,
    clearCalls: 0,
    fullGetAllCalls: 0,
    putCalls: [],
    deleteCalls: [],
    indexGetAllCalls: [],
    indexGetAllKeysCalls: [],
    closed: false,
  };

  function makeReq(resultFn) {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null };
    queueMicrotask(() => {
      try {
        req.result = resultFn();
        if (typeof req.onsuccess === "function") req.onsuccess({ target: req });
      } catch (err) {
        req.error = err;
        if (typeof req.onerror === "function") req.onerror({ target: req });
      }
    });
    return req;
  }

  function makeStore() {
    return {
      indexNames: {
        contains: (name) => indexes.has(name),
      },
      createIndex(name, keyPath) {
        indexes.set(name, keyPath);
      },
      clear() {
        stats.clearCalls += 1;
        return makeReq(() => {
          rows.clear();
        });
      },
      get(key) {
        return makeReq(() => rows.get(key));
      },
      getAll() {
        stats.fullGetAllCalls += 1;
        return makeReq(() => Array.from(rows.values()));
      },
      put(value) {
        stats.putCalls.push(value.id);
        return makeReq(() => {
          rows.set(value.id, value);
          return value.id;
        });
      },
      delete(key) {
        stats.deleteCalls.push(key);
        return makeReq(() => {
          rows.delete(key);
        });
      },
      index(name) {
        const keyPath = indexes.get(name);
        if (!keyPath) throw new Error(`Missing index: ${name}`);
        return {
          getAll(queryKey) {
            stats.indexGetAllCalls.push({ name, queryKey });
            return makeReq(() => Array.from(rows.values()).filter((r) => r[keyPath] === queryKey));
          },
          getAllKeys(queryKey) {
            stats.indexGetAllKeysCalls.push({ name, queryKey });
            return makeReq(() => Array.from(rows.values()).filter((r) => r[keyPath] === queryKey).map((r) => r.id));
          },
        };
      },
    };
  }

  let hasStore = initialRows.length > 0;
  if (hasStore) {
    indexes.set("by_pageKey", "pageKey");
  }

  const db = {
    objectStoreNames: {
      contains: (name) => hasStore && name === BASELINE_STORE_NAME,
    },
    createObjectStore(name) {
      if (name === BASELINE_STORE_NAME) hasStore = true;
      return makeStore();
    },
    transaction() {
      const store = makeStore();
      const tx = {
        objectStore: () => store,
        oncomplete: null,
        onerror: null,
        onabort: null,
      };
      // Fire oncomplete after microtasks of requests inside the tx settle
      setTimeout(() => {
        if (typeof tx.oncomplete === "function") tx.oncomplete();
      }, 0);
      return tx;
    },
    close() {
      stats.closed = true;
    },
  };

  const indexedDB = {
    open(_name, version) {
      stats.openVersion = version;
      const req = {
        result: db,
        transaction: { objectStore: () => makeStore() },
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };
      queueMicrotask(() => {
        if (typeof req.onupgradeneeded === "function") req.onupgradeneeded({ target: req });
        if (typeof req.onsuccess === "function") req.onsuccess({ target: req });
      });
      return req;
    },
  };

  return { indexedDB, rows, indexes, stats };
}

function createMockUrlApi() {
  let seq = 0;
  const live = new Map();
  const revoked = [];
  return {
    live,
    revoked,
    urlApi: {
      createObjectURL(blob) {
        const url = `blob:mock/${++seq}`;
        live.set(url, blob);
        return url;
      },
      revokeObjectURL(url) {
        live.delete(url);
        revoked.push(url);
      },
    },
  };
}

describe("baseline-diff pure engine", () => {
  it("normalizes page keys by stripping query, hash, and trailing slashes", () => {
    assert.equal(pageKeyOf("http://localhost:3000/dashboard/?tab=1#top"), "http://localhost:3000/dashboard");
    assert.equal(pageKeyOf("http://localhost:3000/"), "http://localhost:3000/");
    assert.equal(pageKeyOf("http://localhost:3000"), "http://localhost:3000/");
    assert.equal(pageKeyOf(""), "/");
  });

  it("clamps split ratio and onion opacity cleanly", () => {
    assert.equal(clampSplitRatio(-0.5), 0);
    assert.equal(clampSplitRatio(1.4), 1);
    assert.equal(clampSplitRatio(0.35), 0.35);
    assert.equal(clampSplitRatio(Number.NaN), 0.5);

    assert.equal(clampOnionOpacity(-1), 0);
    assert.equal(clampOnionOpacity(2), 1);
    assert.equal(clampOnionOpacity(0.42), 0.42);
    assert.equal(clampOnionOpacity("bad"), 0.55);
  });

  it("computes pixel-aligned stage geometry, size deltas, and auto-flipped HUD placement", () => {
    const stage = computeDiffStageRect(
      { left: 200, top: 300, width: 220, height: 48 },
      { width: 260, height: 100, offsetX: 28, offsetY: 28, elWidth: 200, elHeight: 42 },
      { width: 1440, height: 900 }
    );
    assert.equal(stage.left, 172);
    assert.equal(stage.top, 272);
    assert.equal(stage.width, 260);
    assert.equal(stage.height, 100);
    assert.deepEqual(stage.sizeDelta, { dw: 20, dh: 6 });
    assert.equal(stage.hudPlacement, "top");

    // Near top edge of viewport should flip HUD below stage
    const topEdge = computeDiffStageRect(
      { left: 100, top: 32, width: 180, height: 40 },
      { width: 220, height: 80, offsetX: 20, offsetY: 20, elWidth: 180, elHeight: 40 },
      { width: 1440, height: 900 }
    );
    assert.equal(topEdge.hudPlacement, "bottom");
    assert.ok(topEdge.hudTop >= topEdge.top + topEdge.height);
  });

  it("computes perceptual pixel delta accurately and ignores sub-threshold compression noise", () => {
    // 4 pixels identical except 1 pixel with minor 5-unit JPEG jitter (below threshold 22)
    const before = new Uint8ClampedArray([
      200, 20, 36, 255,
      200, 20, 36, 255,
      255, 255, 255, 255,
      20, 22, 27, 255,
    ]);
    const nearIdentical = new Uint8ClampedArray([
      203, 21, 35, 255,
      200, 20, 36, 255,
      252, 252, 252, 255,
      20, 22, 27, 255,
    ]);
    const same = computePixelDelta(before, nearIdentical, { threshold: 22 });
    assert.equal(same.changedPixels, 0);
    assert.equal(same.changedPercent, 0);
    assert.equal(same.diffRgba.length, 16);

    // Change exactly 1 out of 4 pixels from vermilion to emerald green -> 25% delta
    const partial = new Uint8ClampedArray(before);
    partial[0] = 21;
    partial[1] = 128;
    partial[2] = 61;
    const partialRes = computePixelDelta(before, partial, { threshold: 22 });
    assert.equal(partialRes.changedPixels, 1);
    assert.equal(partialRes.totalPixels, 4);
    assert.equal(partialRes.changedPercent, 25);
    assert.ok(partialRes.diffRgba[0] >= 225, "changed pixel highlighted in vermilion/amber");
    assert.ok(partialRes.diffRgba[4] < 100, "unchanged pixel dimmed");
  });

  it("prunes expired baselines and enforces maxPerPage per URL", () => {
    const now = 1_700_000_000_000;
    const rows = [
      { id: "a1", pageKey: "http://localhost:3000/", dataUrl: "data:image/jpeg;base64,1", capturedAt: now - 100 },
      { id: "a2", pageKey: "http://localhost:3000/", dataUrl: "data:image/jpeg;base64,2", capturedAt: now - 200 },
      { id: "a3", pageKey: "http://localhost:3000/", dataUrl: "data:image/jpeg;base64,3", capturedAt: now - 300 },
      { id: "old", pageKey: "http://localhost:3000/", dataUrl: "data:image/jpeg;base64,4", capturedAt: now - 999_999 },
      { id: "b1", pageKey: "http://localhost:3000/other", dataUrl: "data:image/jpeg;base64,5", capturedAt: now - 150 },
    ];
    const kept = pruneBaselines(rows, { maxPerPage: 2, maxAgeMs: 10_000, now });
    assert.deepEqual(
      kept.map((r) => r.id),
      ["a1", "b1", "a2"]
    );
  });

  it("matches baseline to pin by pinId first and falls back to selector", () => {
    const list = [
      { id: "b1", pinId: "pin_1", selector: "#cta" },
      { id: "b2", pinId: "pin_2", selector: "#card" },
    ];
    assert.equal(findBaselineForPin(list, { id: "pin_2", selector: "#cta" })?.id, "b2");
    assert.equal(findBaselineForPin(list, { id: "pin_99", selector: "#cta" })?.id, "b1");
    assert.equal(findBaselineForPin(list, { id: "pin_99", selector: "#missing" }), null);
  });

  it("persists baselines across simulated page reloads and deduplicates per selector", async () => {
    let persisted = [];
    const adapter = {
      async getAll() {
        return JSON.parse(JSON.stringify(persisted));
      },
      async putAll(records) {
        persisted = JSON.parse(JSON.stringify(records));
      },
    };

    const storeBeforeReload = createBaselineStore({ adapter });
    const first = await storeBeforeReload.save({
      pinId: "pin_1",
      pageUrl: "http://localhost:3000/?foo=1",
      selector: "#hero-cta-btn",
      label: "button#hero-cta-btn",
      dataUrl: "data:image/jpeg;base64,AAA",
      width: 240,
      height: 98,
      offsetX: 28,
      offsetY: 28,
      elWidth: 184,
      elHeight: 42,
    });
    assert.ok(first?.id);

    // Updating the same selector replaces previous baseline instead of creating duplicates
    const second = await storeBeforeReload.save({
      pinId: "pin_2",
      pageUrl: "http://localhost:3000/#section",
      selector: "#hero-cta-btn",
      label: "button#hero-cta-btn",
      dataUrl: "data:image/jpeg;base64,BBB",
      width: 240,
      height: 98,
    });

    // Simulate reload: brand-new store instance reading from persisted storage
    const storeAfterReload = createBaselineStore({ adapter });
    const hydrated = await storeAfterReload.listForPage("http://localhost:3000/");
    assert.equal(hydrated.length, 1);
    assert.equal(hydrated[0].id, second.id);
    assert.equal(hydrated[0].dataUrl, "data:image/jpeg;base64,BBB");

    await storeAfterReload.remove(second.id);
    assert.equal((await storeAfterReload.listForPage("http://localhost:3000/")).length, 0);
  });

  it("converts base64 data URLs to binary Blobs (~25% smaller) and avoids duplicate thumbBlob", () => {
    const fullDataUrl = makeBase64DataUrl(3000, "image/webp", 7);
    const thumbDataUrl = makeBase64DataUrl(600, "image/webp", 19);

    const blob = dataUrlToBlob(fullDataUrl);
    assert.ok(blob instanceof Blob);
    assert.equal(blob.type, "image/webp");
    assert.equal(blob.size, 3000);
    assert.ok(blob.size < fullDataUrl.length * 0.76, "binary Blob removes ~33% Base64 overhead");

    // Identical thumbUrl should not duplicate Blob storage
    const sameThumbRow = serializeBaselineForIdb({
      id: "b1",
      pageKey: "http://localhost:3000/",
      dataUrl: fullDataUrl,
      thumbUrl: fullDataUrl,
      capturedAt: 1000,
    });
    assert.ok(sameThumbRow.imageBlob instanceof Blob);
    assert.equal(sameThumbRow.thumbBlob, undefined);
    assert.equal(sameThumbRow.dataUrl, undefined);
    assert.equal(sameThumbRow.thumbUrl, undefined);

    // Distinct thumbUrl stores separate compact thumbBlob
    const distinctThumbRow = serializeBaselineForIdb({
      id: "b2",
      pageKey: "http://localhost:3000/",
      dataUrl: fullDataUrl,
      thumbUrl: thumbDataUrl,
      capturedAt: 1000,
    });
    assert.ok(distinctThumbRow.imageBlob instanceof Blob);
    assert.ok(distinctThumbRow.thumbBlob instanceof Blob);
    assert.equal(distinctThumbRow.thumbBlob.size, 600);
    assert.equal(distinctThumbRow.dataUrl, undefined);
    assert.equal(distinctThumbRow.thumbUrl, undefined);
  });

  it("performs surgical IndexedDB by_pageKey put/delete without store.clear() or touching other pages", async () => {
    let now = 1_800_000_000_000;
    const mock = createMockIndexedDB();
    const urls = createMockUrlApi();

    const store = createBaselineStore({
      indexedDB: mock.indexedDB,
      urlApi: urls.urlApi,
      maxPerPage: 2,
      maxAgeMs: 60_000,
      now: () => now,
    });

    // Seed Page B first
    const pageB = await store.save({
      id: "page_b_1",
      pinId: "pin_b1",
      pageUrl: "http://localhost:3000/settings",
      selector: "#settings-panel",
      dataUrl: makeBase64DataUrl(1200, "image/webp", 1),
      capturedAt: now,
    });
    assert.equal(mock.stats.openVersion, BASELINE_DB_VERSION);
    assert.ok(mock.indexes.has("by_pageKey"));
    assert.ok(mock.indexes.has("by_pinId"));
    assert.ok(pageB.dataUrl.startsWith("blob:mock/"));
    assert.equal(pageB.thumbUrl, pageB.dataUrl);

    // Raw IDB record must store binary Blob, zero Base64 strings
    const rawPageB = mock.rows.get("page_b_1");
    assert.ok(rawPageB.imageBlob instanceof Blob);
    assert.equal(rawPageB.imageBlob.size, 1200);
    assert.equal(rawPageB.dataUrl, undefined);

    // Save 3 baselines on Page A (maxPerPage: 2) -> oldest on Page A evicted surgically; Page B untouched!
    now += 1000;
    const a1 = await store.save({
      id: "page_a_1",
      pinId: "pin_a1",
      pageUrl: "http://localhost:3000/",
      selector: "#card-1",
      dataUrl: makeBase64DataUrl(1500, "image/webp", 2),
      thumbUrl: makeBase64DataUrl(300, "image/webp", 3),
      capturedAt: now,
    });
    assert.notEqual(a1.thumbUrl, a1.dataUrl);

    now += 1000;
    const a2 = await store.save({
      id: "page_a_2",
      pinId: "pin_a2",
      pageUrl: "http://localhost:3000/",
      selector: "#card-2",
      dataUrl: makeBase64DataUrl(1600, "image/webp", 4),
      capturedAt: now,
    });

    now += 1000;
    const a3 = await store.save({
      id: "page_a_3",
      pinId: "pin_a3",
      pageUrl: "http://localhost:3000/",
      selector: "#card-3",
      dataUrl: makeBase64DataUrl(1700, "image/webp", 5),
      capturedAt: now,
    });

    // Zero clear() calls and zero full-table scans!
    assert.equal(mock.stats.clearCalls, 0);
    assert.equal(mock.stats.fullGetAllCalls, 0);
    assert.ok(mock.stats.indexGetAllCalls.every((c) => c.name === "by_pageKey"));

    // Page A evicted only page_a_1 and revoked both its full + thumb Object URLs
    assert.equal(mock.rows.has("page_a_1"), false);
    assert.equal(mock.rows.has("page_a_2"), true);
    assert.equal(mock.rows.has("page_a_3"), true);
    assert.equal(mock.rows.has("page_b_1"), true);
    assert.ok(urls.revoked.includes(a1.dataUrl));
    assert.ok(urls.revoked.includes(a1.thumbUrl));

    // Page B was written ONLY ONCE (never rewritten during Page A saves!)
    assert.deepEqual(
      mock.stats.putCalls.filter((id) => id === "page_b_1"),
      ["page_b_1"]
    );

    // Listing Page A reuses cached Object URLs (no duplicate leak)
    const liveBeforeList = urls.live.size;
    const pageAList = await store.listForPage("http://localhost:3000/");
    assert.deepEqual(
      pageAList.map((r) => r.id),
      [a3.id, a2.id]
    );
    assert.equal(pageAList[0].dataUrl, a3.dataUrl);
    assert.equal(urls.live.size, liveBeforeList);

    // Surgical remove by pinId deletes only that record and revokes its URL
    const removed = await store.remove("pin_a2");
    assert.equal(removed, true);
    assert.equal(mock.rows.has("page_a_2"), false);
    assert.ok(urls.revoked.includes(a2.dataUrl));
    assert.equal(mock.stats.clearCalls, 0);
    assert.equal(mock.stats.fullGetAllCalls, 0);

    // Surgical clearPage removes only Page A, leaving Page B untouched
    await store.clearPage("http://localhost:3000/");
    assert.equal(mock.rows.has("page_a_3"), false);
    assert.equal(mock.rows.has("page_b_1"), true);
    assert.ok(urls.revoked.includes(a3.dataUrl));
    assert.equal(mock.stats.clearCalls, 0);

    // dispose() revokes remaining Object URLs and closes IDB
    store.dispose();
    assert.equal(urls.live.size, 0);
    assert.ok(urls.revoked.includes(pageB.dataUrl));
    assert.equal(mock.stats.closed, true);
  });

  it("hydrates legacy Base64 IDB records transparently and lazily prunes expired page rows", async () => {
    const now = 1_800_000_000_000;
    const legacyFresh = {
      id: "legacy_fresh",
      pinId: "pin_legacy",
      pageKey: "http://localhost:3000/",
      selector: "#hero",
      dataUrl: "data:image/jpeg;base64,/9j/4AAQ",
      capturedAt: now - 5_000,
    };
    const legacyExpired = {
      id: "legacy_expired",
      pinId: "pin_old",
      pageKey: "http://localhost:3000/",
      selector: "#old",
      dataUrl: "data:image/jpeg;base64,/9j/4AAQ",
      capturedAt: now - 120_000,
    };
    const otherPageRow = {
      id: "other_page",
      pinId: "pin_other",
      pageKey: "http://localhost:3000/other",
      selector: "#other",
      dataUrl: "data:image/jpeg;base64,/9j/4AAQ",
      capturedAt: now - 120_000,
    };

    const mock = createMockIndexedDB([legacyFresh, legacyExpired, otherPageRow]);
    const urls = createMockUrlApi();
    const store = createBaselineStore({
      indexedDB: mock.indexedDB,
      urlApi: urls.urlApi,
      maxAgeMs: 60_000,
      now: () => now,
    });

    const list = await store.listForPage("http://localhost:3000/");
    assert.equal(list.length, 1);
    assert.equal(list[0].id, "legacy_fresh");
    assert.equal(list[0].dataUrl, "data:image/jpeg;base64,/9j/4AAQ");
    assert.equal(list[0].thumbUrl, "data:image/jpeg;base64,/9j/4AAQ");

    // Expired row on current page was deleted surgically; other page was never touched
    assert.equal(mock.rows.has("legacy_expired"), false);
    assert.equal(mock.rows.has("other_page"), true);
    assert.equal(mock.stats.clearCalls, 0);
    assert.equal(mock.stats.fullGetAllCalls, 0);
  });
});

describe("before/after capture integrity", () => {
  it("createLivePatch cleanly reverts to initial styles + text for Before capture and restores After edits", () => {
    const inlineProps = new Map([["color", { value: "rgb(255, 255, 255)", priority: "" }]]);
    const textNode = { nodeType: 3, nodeValue: "Upgrade Workspace" };
    const fakeEl = {
      nodeType: 1,
      tagName: "BUTTON",
      childNodes: [textNode],
      style: {
        getPropertyValue: (p) => inlineProps.get(p)?.value || "",
        getPropertyPriority: (p) => inlineProps.get(p)?.priority || "",
        setProperty: (p, v, pri = "") => inlineProps.set(p, { value: String(v), priority: String(pri) }),
        removeProperty: (p) => inlineProps.delete(p),
      },
      ownerDocument: {
        defaultView: {
          getComputedStyle: () => ({
            getPropertyValue: (p) => {
              if (inlineProps.has(p)) return inlineProps.get(p).value;
              if (p === "background-color") return "rgb(200, 20, 36)";
              return "";
            },
          }),
        },
      },
    };

    const patch = createLivePatch(fakeEl);
    patch.set("background-color", "rgb(16, 185, 129)");
    patch.set("color", "rgb(17, 24, 39)");
    patch.setText("Start Studio Plan");

    const afterSnap = patch.snapshot();
    const initText = patch.getInitialText();
    assert.equal(inlineProps.get("background-color")?.value, "rgb(16, 185, 129)");
    assert.equal(textNode.nodeValue, "Start Studio Plan");

    // Step 1: Revert for true Before capture
    patch.applySnapshot({ styles: {}, text: initText });
    assert.equal(inlineProps.has("background-color"), false, "added inline style removed for Before capture");
    assert.equal(inlineProps.get("color")?.value, "rgb(255, 255, 255)", "pre-existing inline style restored for Before capture");
    assert.equal(textNode.nodeValue, "Upgrade Workspace", "original text restored for Before capture");

    // Step 2: Restore After edits
    patch.applySnapshot(afterSnap);
    assert.equal(inlineProps.get("background-color")?.value, "rgb(16, 185, 129)");
    assert.equal(inlineProps.get("color")?.value, "rgb(17, 24, 39)");
    assert.equal(textNode.nodeValue, "Start Studio Plan");
  });

  it("enforces true Before capture across style workbench, pin inspector, audit drawer, and visual diff", () => {
    const styleSrc = readFileSync(new URL("../ui/style-inspector.js", import.meta.url), "utf8");
    const indexSrc = readFileSync(new URL("../index.js", import.meta.url), "utf8");
    const pinInspSrc = readFileSync(new URL("../ui/pin-inspector.js", import.meta.url), "utf8");
    const auditSrc = readFileSync(new URL("../ui/audit-drawer.js", import.meta.url), "utf8");
    const diffSrc = readFileSync(new URL("../ui/visual-diff.js", import.meta.url), "utf8");

    assert.ok(styleSrc.includes("captureBefore"), "style-inspector must supply deterministic captureBefore hook");
    assert.ok(styleSrc.includes('setProperty("transition", "none", "important")'), "captureBefore must suspend CSS transitions");
    assert.ok(indexSrc.includes("styleBase.d = true"), "index must discard tainted speculative pre-edit capture");
    assert.ok(indexSrc.includes("matchBaseline: draft.baselineShot"), "After capture must align crop box with Before baseline");
    assert.ok(indexSrc.includes("draft.changes?.length ? null : capturedShot"), "edited pins must never save After shot as Before baseline");
    assert.ok(/revertPreview\(\);\s*await actions\.commitAuditFix\(target, f\);/.test(pinInspSrc), "pin-inspector must revert live preview before committing audit fix");
    assert.ok(auditSrc.includes("const preFixShot =") && auditSrc.includes("baselineShot: primary === firstTarget ? preFixShot : null"), "audit-drawer batch fix must capture pre-fix baseline");
    assert.ok(diffSrc.includes("preserveBaseline: true") && diffSrc.includes("convertBlobUrlToDataUrl"), "visual-diff must preserve baseline on follow-up note and fall back from blob URLs");
  });

  it("preserves true original source-code state across sequential edits and audit fixes on the same element", async () => {
    const inlineProps = new Map();
    const attrs = new Map();
    const textNode = { nodeType: 3, nodeValue: "Deploy Now" };
    const fakeEl = {
      nodeType: 1,
      isConnected: true,
      tagName: "BUTTON",
      childNodes: [textNode],
      offsetWidth: 120,
      hasAttribute: (name) => attrs.has(name),
      getAttribute: (name) => (attrs.has(name) ? attrs.get(name) : null),
      setAttribute: (name, val) => attrs.set(name, String(val)),
      removeAttribute: (name) => attrs.delete(name),
      style: {
        getPropertyValue: (p) => inlineProps.get(p)?.value || "",
        getPropertyPriority: (p) => inlineProps.get(p)?.priority || "",
        setProperty: (p, v, pri = "") => inlineProps.set(p, { value: String(v), priority: String(pri) }),
        removeProperty: (p) => inlineProps.delete(p),
      },
      ownerDocument: {
        defaultView: {
          getComputedStyle: () => ({
            getPropertyValue: (p) => {
              if (inlineProps.has(p)) return inlineProps.get(p).value;
              if (p === "color") return "rgb(255, 255, 255)";
              if (p === "background-color") return "rgb(200, 20, 36)";
              return "";
            },
          }),
        },
      },
    };

    assert.equal(hasOriginalStateMutations(fakeEl), false);

    // Edit #1: change button text color and confirm (left applied on DOM)
    const patch1 = createLivePatch(fakeEl);
    patch1.set("color", "rgb(0, 255, 0)");
    assert.equal(hasOriginalStateMutations(fakeEl), true);

    // Edit #2 (new session on SAME button): change background-color and text
    const patch2 = createLivePatch(fakeEl);
    patch2.set("background-color", "rgb(29, 78, 216)");
    patch2.setText("Ship Today");

    // Edit #3: A11y live fix adds an attribute & overrides min-height
    applyAuditFixLive(fakeEl, {
      prop: "min-height",
      before: "32px",
      after: "40px",
      attrs: { "aria-label": "Deploy project" },
      css: { "min-height": "40px" },
    });

    let observedDuringCapture = null;
    await withOriginalElementState(
      fakeEl,
      async () => {
        observedDuringCapture = {
          color: inlineProps.get("color")?.value || "",
          bg: inlineProps.get("background-color")?.value || "",
          minHeight: inlineProps.get("min-height")?.value || "",
          text: textNode.nodeValue,
          ariaLabel: fakeEl.getAttribute("aria-label"),
          transition: inlineProps.get("transition")?.value || "",
        };
        return "before-frame";
      },
      { waitPaint: () => Promise.resolve() }
    );

    // During Before capture, EVERY edit (#1, #2, #3) must be reverted to true original source state
    assert.deepEqual(observedDuringCapture, {
      color: "",
      bg: "",
      minHeight: "",
      text: "Deploy Now",
      ariaLabel: null,
      transition: "none",
    });

    // After capture finishes, ALL edits (#1, #2, #3) must be restored intact
    assert.equal(inlineProps.get("color")?.value, "rgb(0, 255, 0)");
    assert.equal(inlineProps.get("background-color")?.value, "rgb(29, 78, 216)");
    assert.equal(inlineProps.get("min-height")?.value, "40px");
    assert.equal(textNode.nodeValue, "Ship Today");
    assert.equal(fakeEl.getAttribute("aria-label"), "Deploy project");
    assert.equal(inlineProps.has("transition"), false, "temporary transition:none must be cleaned up");
  });

  it("clears original mutation flag when a single edit is cancelled and reverted", () => {
    const inlineProps = new Map();
    const fakeEl = {
      nodeType: 1,
      tagName: "BUTTON",
      childNodes: [],
      style: {
        getPropertyValue: (p) => inlineProps.get(p)?.value || "",
        getPropertyPriority: (p) => inlineProps.get(p)?.priority || "",
        setProperty: (p, v, pri = "") => inlineProps.set(p, { value: String(v), priority: String(pri) }),
        removeProperty: (p) => inlineProps.delete(p),
      },
      ownerDocument: {
        defaultView: {
          getComputedStyle: () => ({ getPropertyValue: () => "" }),
        },
      },
    };
    const patch = createLivePatch(fakeEl);
    patch.set("color", "#22c55e");
    assert.equal(hasOriginalStateMutations(fakeEl), true);
    patch.revert();
    assert.equal(hasOriginalStateMutations(fakeEl), false);
  });

  it("attaches non-enumerable _imageBlob on hydrated IDB records and keeps built bundles & DeepSeek Harness client in sync", async () => {
    const mock = createMockIndexedDB();
    const urls = createMockUrlApi();
    const store = createBaselineStore({
      indexedDB: mock.indexedDB,
      urlApi: urls.urlApi,
      now: () => 1_750_000_000_000,
    });
    const saved = await store.save({
      id: "csp_1",
      pinId: "pin_csp",
      pageUrl: "http://localhost:3000/",
      selector: "#csp-btn",
      dataUrl: makeBase64DataUrl(512, "image/webp", 9),
    });
    assert.ok(saved._imageBlob instanceof Blob, "hydrated baseline must retain non-enumerable _imageBlob for CSP fallback");
    assert.equal(Object.keys(saved).includes("_imageBlob"), false, "_imageBlob must remain non-enumerable");

    const builtOverlay = readFileSync(new URL("../../../lib/overlay.js", import.meta.url), "utf8");
    const builtStyleChunk = readFileSync(new URL("../../../lib/chunks/style.js", import.meta.url), "utf8");
    const builtDiffChunk = readFileSync(new URL("../../../lib/chunks/diff.js", import.meta.url), "utf8");
    const clientSrc = readFileSync(new URL("../../../lib/client.js", import.meta.url), "utf8");

    assert.ok(builtOverlay.includes("withOriginalElementState"), "built lib/overlay.js must include original-state tracker");
    assert.ok(builtOverlay.includes("flushPaint"), "built lib/overlay.js must forward flushPaint for Electron compositor sync");
    assert.ok(builtStyleChunk.includes("captureBefore") && builtStyleChunk.includes("withOriginalElementState"), "built lib/chunks/style.js must include original-state captureBefore");
    assert.ok(builtDiffChunk.includes("preserveBaseline") && builtDiffChunk.includes("blobToDataUrl"), "built lib/chunks/diff.js must include preserveBaseline and CSP-safe blobToDataUrl");
    assert.ok(clientSrc.includes("rl-diff-layer") && clientSrc.includes("options.flushPaint"), "lib/client.js must hide rl-diff-layer and honor options.flushPaint");
  });
});
