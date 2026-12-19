import test from "node:test";
import assert from "node:assert/strict";
import {
  toTranslate3d,
  applyTransformPos,
  applyTransformBox,
  createReadWriteBatcher,
  createLayoutCache,
} from "./layout-cache.js";

function makeFakeElement(initialRect, { connected = true } = {}) {
  let rect = { ...initialRect };
  let readCount = 0;
  return {
    isConnected: connected,
    getBoundingClientRect() {
      readCount += 1;
      return {
        left: rect.left,
        top: rect.top,
        right: rect.left + rect.width,
        bottom: rect.top + rect.height,
        width: rect.width,
        height: rect.height,
        x: rect.left,
        y: rect.top,
      };
    },
    setRect(next) {
      rect = { ...rect, ...next };
    },
    getReadCount() {
      return readCount;
    },
    resetReadCount() {
      readCount = 0;
    },
  };
}

function makeObserverHarness() {
  const resizeInstances = [];
  const intersectionInstances = [];

  class FakeResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.observed = new Set();
      this.disconnected = false;
      resizeInstances.push(this);
    }
    observe(el) {
      this.observed.add(el);
    }
    unobserve(el) {
      this.observed.delete(el);
    }
    disconnect() {
      this.disconnected = true;
      this.observed.clear();
    }
    trigger(entries) {
      this.cb(entries);
    }
  }

  class FakeIntersectionObserver {
    constructor(cb, options) {
      this.cb = cb;
      this.options = options;
      this.observed = new Set();
      this.disconnected = false;
      intersectionInstances.push(this);
    }
    observe(el) {
      this.observed.add(el);
    }
    unobserve(el) {
      this.observed.delete(el);
    }
    disconnect() {
      this.disconnected = true;
      this.observed.clear();
    }
    trigger(entries) {
      this.cb(entries);
    }
  }

  return {
    FakeResizeObserver,
    FakeIntersectionObserver,
    resizeInstances,
    intersectionInstances,
  };
}

test("toTranslate3d, applyTransformPos, and applyTransformBox write only translate3d and skip redundant writes", () => {
  assert.equal(toTranslate3d(12.6, -4.2), "translate3d(13px, -4px, 0)");

  let transformWrites = 0;
  let widthWrites = 0;
  let heightWrites = 0;
  const style = {};
  Object.defineProperties(style, {
    transform: {
      get() { return this._t || ""; },
      set(v) { transformWrites += 1; this._t = v; },
    },
    width: {
      get() { return this._w || ""; },
      set(v) { widthWrites += 1; this._w = v; },
    },
    height: {
      get() { return this._h || ""; },
      set(v) { heightWrites += 1; this._h = v; },
    },
  });
  const node = { style };
  const posState = { x: NaN, y: NaN };

  assert.equal(applyTransformPos(node, 100.4, 200.6, posState), true);
  assert.equal(node.style.transform, "translate3d(100px, 201px, 0)");
  assert.equal("left" in node.style, false);
  assert.equal("top" in node.style, false);
  assert.equal(transformWrites, 1);

  // Identical rounded coordinates must NOT write again
  assert.equal(applyTransformPos(node, 100.1, 200.8, posState), false);
  assert.equal(transformWrites, 1);

  // Box helper updates transform on move without rewriting unchanged width/height
  const boxState = { x: NaN, y: NaN, w: NaN, h: NaN };
  applyTransformBox(node, 10, 20, 300, 120, boxState);
  assert.equal(widthWrites, 1);
  assert.equal(heightWrites, 1);
  applyTransformBox(node, 45, 80, 300, 120, boxState);
  assert.equal(node.style.transform, "translate3d(45px, 80px, 0)");
  assert.equal(widthWrites, 1);
  assert.equal(heightWrites, 1);
});

test("createReadWriteBatcher executes ALL reads strictly before ANY writes and coalesces keyed tasks", () => {
  const frames = [];
  const batcher = createReadWriteBatcher({
    requestAnimationFrame: (cb) => {
      frames.push(cb);
      return frames.length;
    },
    cancelAnimationFrame: () => {},
  });

  const log = [];
  // Schedule duplicate key "pins" twice — only the latest should run
  batcher.schedule(
    "pins",
    () => { log.push("stale-read"); return 0; },
    () => { log.push("stale-write"); }
  );
  batcher.schedule(
    "pins",
    () => { log.push("read:pins"); return { x: 10 }; },
    (v) => { log.push(`write:pins:${v.x}`); }
  );
  batcher.schedule(
    "reticle",
    () => { log.push("read:reticle"); return { x: 20 }; },
    (v) => { log.push(`write:reticle:${v.x}`); }
  );

  assert.equal(frames.length, 1, "multiple tasks must coalesce into a single rAF");
  frames[0](16.6);

  assert.deepEqual(log, [
    "read:pins",
    "read:reticle",
    "write:pins:10",
    "write:reticle:20",
  ]);
  assert.equal(batcher.isPending(), false);
});

test("createLayoutCache culls offscreen elements via IntersectionObserver without calling getBoundingClientRect on scroll", () => {
  const { FakeResizeObserver, FakeIntersectionObserver, intersectionInstances } = makeObserverHarness();
  const win = { innerWidth: 1280, innerHeight: 800, scrollX: 0, scrollY: 0 };
  const invalidations = [];

  const cache = createLayoutCache({
    window: win,
    ResizeObserver: FakeResizeObserver,
    IntersectionObserver: FakeIntersectionObserver,
    onInvalidate: (reason) => invalidations.push(reason),
  });

  const visibleEl = makeFakeElement({ left: 120, top: 200, width: 200, height: 40 });
  const farOffscreenEl = makeFakeElement({ left: 120, top: 2400, width: 200, height: 40 });

  cache.syncTracked([visibleEl, farOffscreenEl]);
  const io = intersectionInstances[0];
  assert.equal(io.observed.size, 2);

  // Initial measurement reads both once
  const first = cache.measureBatch([visibleEl, farOffscreenEl]);
  assert.equal(visibleEl.getReadCount(), 1);
  assert.equal(farOffscreenEl.getReadCount(), 1);
  assert.equal(first.rects.get(farOffscreenEl).rect.top, 2400);

  // IntersectionObserver reports visibleEl onscreen and farOffscreenEl offscreen
  io.trigger([
    { target: visibleEl, isIntersecting: true, boundingClientRect: visibleEl.getBoundingClientRect() },
    { target: farOffscreenEl, isIntersecting: false, boundingClientRect: farOffscreenEl.getBoundingClientRect() },
  ]);
  visibleEl.resetReadCount();
  farOffscreenEl.resetReadCount();

  // Simulate scrolling down 400px: visibleEl moves to top=-200? Wait: still in margin;
  // farOffscreenEl is still offscreen — MUST NOT call getBoundingClientRect()!
  win.scrollY = 400;
  visibleEl.setRect({ left: 120, top: -200, width: 200, height: 40 });
  farOffscreenEl.setRect({ left: 120, top: 2000, width: 200, height: 40 });

  const afterScroll = cache.measureBatch([visibleEl, farOffscreenEl]);
  assert.equal(visibleEl.getReadCount(), 1, "onscreen element should be measured");
  assert.equal(farOffscreenEl.getReadCount(), 0, "offscreen element must NOT call getBoundingClientRect on scroll");
  assert.equal(afterScroll.rects.get(farOffscreenEl).offscreen, true);
  assert.equal(afterScroll.rects.get(farOffscreenEl).cached, true);
  assert.equal(afterScroll.rects.get(farOffscreenEl).rect.top, 2000, "offscreen position shifts mathematically by -scrollY");

  const stats = cache.getStats();
  assert.equal(stats.culledOffscreen, 1);

  // When IntersectionObserver reports farOffscreenEl entering viewport, it updates directly
  win.scrollY = 2100;
  farOffscreenEl.setRect({ left: 120, top: 300, width: 200, height: 40 });
  io.trigger([
    { target: farOffscreenEl, isIntersecting: true, boundingClientRect: { left: 120, top: 300, width: 200, height: 40 } },
  ]);
  assert.equal(cache.isOffscreen(farOffscreenEl), false);
  assert.ok(invalidations.includes("intersection"));

  cache.destroy();
  assert.equal(io.disconnected, true);
});

test("createLayoutCache invalidates resized elements via ResizeObserver and scopes nested scroll via invalidateWithin", () => {
  const { FakeResizeObserver, FakeIntersectionObserver, resizeInstances, intersectionInstances } = makeObserverHarness();
  const win = { innerWidth: 1280, innerHeight: 800, scrollX: 0, scrollY: 0 };
  const reasons = [];

  const cache = createLayoutCache({
    window: win,
    ResizeObserver: FakeResizeObserver,
    IntersectionObserver: FakeIntersectionObserver,
    onInvalidate: (reason) => reasons.push(reason),
  });

  const elA = makeFakeElement({ left: 50, top: 1800, width: 100, height: 40 });
  const elB = makeFakeElement({ left: 50, top: 2600, width: 100, height: 40 });

  cache.syncTracked([elA, elB]);
  const ro = resizeInstances[0];
  const io = intersectionInstances[0];

  // Mark both offscreen with cached rects
  io.trigger([
    { target: elA, isIntersecting: false, boundingClientRect: { left: 50, top: 1800, width: 100, height: 40 } },
    { target: elB, isIntersecting: false, boundingClientRect: { left: 50, top: 2600, width: 100, height: 40 } },
  ]);

  // Resize elA -> marks ONLY elA dirty and notifies consumer
  elA.setRect({ left: 50, top: 1800, width: 240, height: 90 });
  ro.trigger([{ target: elA }]);
  assert.equal(reasons.at(-1), "resize");

  const afterResize = cache.measureBatch([elA, elB]);
  assert.equal(elA.getReadCount(), 1, "resized element must re-read its fresh rect");
  assert.equal(elB.getReadCount(), 0, "untouched offscreen element stays culled");
  assert.equal(afterResize.rects.get(elA).rect.width, 240);
  assert.equal(afterResize.rects.get(elA).rect.height, 90);

  // Nested scroll container containing ONLY elB
  elA.resetReadCount();
  elB.resetReadCount();
  const fakeScroller = { contains: (node) => node === elB };
  elB.setRect({ left: 50, top: 2450, width: 100, height: 40 });
  cache.invalidateWithin(fakeScroller);

  const afterNestedScroll = cache.measureBatch([elA, elB]);
  assert.equal(elA.getReadCount(), 0, "outside-container offscreen element stays culled");
  assert.equal(elB.getReadCount(), 1, "element inside scrolled container must re-read");
  assert.equal(afterNestedScroll.rects.get(elB).rect.top, 2450);

  // Syncing out elB unobserves it cleanly
  cache.syncTracked([elA]);
  assert.equal(ro.observed.has(elB), false);
  assert.equal(io.observed.has(elB), false);

  cache.destroy();
  assert.equal(ro.disconnected, true);
  assert.equal(io.disconnected, true);
});

test("createLayoutCache measureBatch with preferCached reuses clean onscreen rects without calling getBoundingClientRect", () => {
  const { FakeResizeObserver, FakeIntersectionObserver, resizeInstances, intersectionInstances } = makeObserverHarness();
  const win = { innerWidth: 1280, innerHeight: 800, scrollX: 0, scrollY: 0 };

  const cache = createLayoutCache({
    window: win,
    ResizeObserver: FakeResizeObserver,
    IntersectionObserver: FakeIntersectionObserver,
  });

  const elA = makeFakeElement({ left: 100, top: 150, width: 160, height: 40 });
  const elB = makeFakeElement({ left: 320, top: 220, width: 140, height: 36 });

  cache.syncTracked([elA, elB]);
  const ro = resizeInstances[0];
  const io = intersectionInstances[0];
  io.trigger([
    { target: elA, isIntersecting: true, boundingClientRect: elA.getBoundingClientRect() },
    { target: elB, isIntersecting: true, boundingClientRect: elB.getBoundingClientRect() },
  ]);
  elA.resetReadCount();
  elB.resetReadCount();

  // Visual-only render (preferCached: true) must NOT touch getBoundingClientRect on clean onscreen elements
  const visual = cache.measureBatch([elA, elB], { preferCached: true });
  assert.equal(elA.getReadCount(), 0);
  assert.equal(elB.getReadCount(), 0);
  assert.equal(visual.rects.get(elA).cached, true);
  assert.equal(visual.rects.get(elA).offscreen, false);
  assert.equal(visual.rects.get(elA).rect.left, 100);

  // If ResizeObserver marks elA dirty, preferCached still re-reads ONLY elA
  elA.setRect({ left: 100, top: 150, width: 220, height: 48 });
  ro.trigger([{ target: elA }]);
  const afterResize = cache.measureBatch([elA, elB], { preferCached: true });
  assert.equal(elA.getReadCount(), 1);
  assert.equal(elB.getReadCount(), 0);
  assert.equal(afterResize.rects.get(elA).rect.width, 220);

  cache.destroy();
});

