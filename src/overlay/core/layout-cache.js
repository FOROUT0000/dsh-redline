// SPDX-License-Identifier: MIT
// Layout geometry cache, ResizeObserver + IntersectionObserver tracking,
// strict read-then-write frame batching, and compositor-only translate3d helpers.

import { getViewportRect } from "./dom.js";

const roundPx = (v) => (Number.isFinite(v) ? Math.round(v) : 0);

export function toTranslate3d(x, y) {
  return `translate3d(${roundPx(x)}px, ${roundPx(y)}px, 0)`;
}

export function applyTransformPos(node, x, y, state = null) {
  if (!node?.style) return false;
  const rx = roundPx(x);
  const ry = roundPx(y);
  if (state && state.x === rx && state.y === ry) return false;
  node.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
  if (state) {
    state.x = rx;
    state.y = ry;
  }
  return true;
}

export function applyTransformBox(node, x, y, w, h, state = null) {
  if (!node?.style) return false;
  let changed = applyTransformPos(node, x, y, state);
  const rw = Math.max(0, roundPx(w));
  const rh = Math.max(0, roundPx(h));
  if (!state || state.w !== rw) {
    node.style.width = `${rw}px`;
    if (state) state.w = rw;
    changed = true;
  }
  if (!state || state.h !== rh) {
    node.style.height = `${rh}px`;
    if (state) state.h = rh;
    changed = true;
  }
  return changed;
}

function makeRect(left, top, width, height, right = left + width, bottom = top + height) {
  return { left, top, right, bottom, width, height, x: left, y: top };
}

export function normalizeRect(raw) {
  if (!raw || typeof raw !== "object") return null;
  const left = Number.isFinite(raw.left) ? raw.left : Number.isFinite(raw.x) ? raw.x : 0;
  const top = Number.isFinite(raw.top) ? raw.top : Number.isFinite(raw.y) ? raw.y : 0;
  const width = Number.isFinite(raw.width) ? raw.width : 0;
  const height = Number.isFinite(raw.height) ? raw.height : 0;
  return makeRect(left, top, width, height, Number.isFinite(raw.right) ? raw.right : left + width, Number.isFinite(raw.bottom) ? raw.bottom : top + height);
}

/**
 * Strict read-then-write frame batcher.
 * Coalesces keyed (read, write) pairs into a single animation frame where ALL
 * DOM/layout reads execute strictly before ANY DOM/style writes.
 */
export function createReadWriteBatcher(deps = {}) {
  const requestFrame =
    deps.requestAnimationFrame ||
    ((cb) => (typeof requestAnimationFrame === "function" ? requestAnimationFrame(cb) : setTimeout(() => cb(Date.now()), 16)));
  const cancelFrame =
    deps.cancelAnimationFrame ||
    ((id) => (typeof cancelAnimationFrame === "function" ? cancelAnimationFrame(id) : clearTimeout(id)));

  const tasks = new Map();
  let rafId = 0;
  let scheduled = false;
  let anonymousSeq = 0;

  function runBatch(ts) {
    rafId = 0;
    scheduled = false;
    if (tasks.size === 0) return;

    const batch = Array.from(tasks.values());
    tasks.clear();

    // Phase 1: ALL geometry/style reads (zero DOM writes)
    const results = new Array(batch.length);
    for (let i = 0; i < batch.length; i += 1) {
      const task = batch[i];
      try {
        results[i] = typeof task.read === "function" ? task.read(ts) : undefined;
      } catch {
        results[i] = undefined;
      }
    }

    // Phase 2: ALL DOM/transform writes (zero layout reads)
    for (let i = 0; i < batch.length; i += 1) {
      const task = batch[i];
      if (typeof task.write !== "function") continue;
      try {
        task.write(results[i], ts);
      } catch {}
    }
  }

  function ensureScheduled() {
    if (scheduled) return;
    scheduled = true;
    rafId = requestFrame(runBatch);
  }

  function schedule(key, readFn, writeFn) {
    const taskKey = key != null ? key : `__anon_${++anonymousSeq}`;
    tasks.set(taskKey, { read: readFn, write: writeFn });
    ensureScheduled();
  }

  function flush(ts = 0) {
    if (rafId) {
      cancelFrame(rafId);
      rafId = 0;
    }
    scheduled = false;
    runBatch(ts);
  }

  function cancel(key) {
    if (key != null) {
      tasks.delete(key);
      if (tasks.size === 0 && rafId) {
        cancelFrame(rafId);
        rafId = 0;
        scheduled = false;
      }
      return;
    }
    tasks.clear();
    if (rafId) {
      cancelFrame(rafId);
      rafId = 0;
    }
    scheduled = false;
  }

  return {
    schedule,
    flush,
    cancel,
    isPending() {
      return scheduled || tasks.size > 0;
    },
    size() {
      return tasks.size;
    },
  };
}

/**
 * Element layout geometry cache backed by ResizeObserver and IntersectionObserver.
 * - Tracks element visibility via IntersectionObserver so offscreen elements do NOT
 *   trigger getBoundingClientRect() during scroll.
 * - Tracks element size changes via ResizeObserver so dynamic layout changes invalidate
 *   cached rects and notify consumers automatically.
 * - Measures batches in a single read pass before any DOM mutations occur.
 */
export function createLayoutCache(options = {}) {
  const win = options.window || (typeof window !== "undefined" ? window : null);
  const ResizeObsCtor = options.ResizeObserver !== undefined ? options.ResizeObserver : typeof ResizeObserver === "function" ? ResizeObserver : null;
  const IntersectionObsCtor =
    options.IntersectionObserver !== undefined ? options.IntersectionObserver : typeof IntersectionObserver === "function" ? IntersectionObserver : null;
  const rootMargin = typeof options.rootMargin === "string" ? options.rootMargin : "140px 140px 140px 140px";
  const onInvalidate = typeof options.onInvalidate === "function" ? options.onInvalidate : null;

  const entries = new Map();
  const stats = { reads: 0, cacheHits: 0, culledOffscreen: 0, resizes: 0, intersections: 0 };
  let destroyed = false;
  const num = (v, fb) => (Number.isFinite(v) ? v : fb);
  const readViewport = () => ({
    width: num(win?.innerWidth, 1280),
    height: num(win?.innerHeight, 720),
    scrollX: num(win?.scrollX, 0),
    scrollY: num(win?.scrollY, 0),
  });

  function storeMeasuredRect(entry, rawRect, vp) {
    const r = normalizeRect(rawRect);
    if (!r) return null;
    entry.rect = r;
    entry.docLeft = r.left + vp.scrollX;
    entry.docTop = r.top + vp.scrollY;
    entry.width = r.width;
    entry.height = r.height;
    entry.dirty = false;
    return r;
  }

  function projectCachedRect(entry, vp) {
    if (!entry || entry.docLeft === null || entry.docTop === null) return null;
    return makeRect(entry.docLeft - vp.scrollX, entry.docTop - vp.scrollY, entry.width, entry.height);
  }

  let resizeObserver = null;
  if (ResizeObsCtor) {
    try {
      resizeObserver = new ResizeObsCtor((obsEntries) => {
        if (destroyed || !Array.isArray(obsEntries)) return;
        let invalidated = false;
        for (const obsEntry of obsEntries) {
          const target = obsEntry?.target;
          const rec = target ? entries.get(target) : null;
          if (!rec) continue;
          rec.dirty = true;
          stats.resizes += 1;
          invalidated = true;
        }
        if (invalidated && onInvalidate) onInvalidate("resize");
      });
    } catch {
      resizeObserver = null;
    }
  }

  let intersectionObserver = null;
  if (IntersectionObsCtor) {
    try {
      intersectionObserver = new IntersectionObsCtor(
        (obsEntries) => {
          if (destroyed || !Array.isArray(obsEntries)) return;
          const vp = readViewport();
          let changed = false;
          for (const obsEntry of obsEntries) {
            const target = obsEntry?.target;
            const rec = target ? entries.get(target) : null;
            if (!rec) continue;
            const nextIntersecting = Boolean(obsEntry.isIntersecting);
            const prevIntersecting = rec.intersecting;
            rec.intersecting = nextIntersecting;
            stats.intersections += 1;
            if (obsEntry.boundingClientRect) {
              storeMeasuredRect(rec, obsEntry.boundingClientRect, vp);
            } else {
              rec.dirty = true;
            }
            if (prevIntersecting !== nextIntersecting || nextIntersecting) {
              changed = true;
            }
          }
          if (changed && onInvalidate) onInvalidate("intersection");
        },
        { root: null, rootMargin, threshold: 0 }
      );
    } catch {
      intersectionObserver = null;
    }
  }

  function obsOp(method, el) {
    try { resizeObserver?.[method](el); } catch {}
    try { intersectionObserver?.[method](el); } catch {}
  }

  function track(element) {
    if (destroyed || !element || typeof element !== "object") return false;
    if (entries.has(element)) return true;
    entries.set(element, { rect: null, docLeft: null, docTop: null, width: 0, height: 0, intersecting: null, dirty: true });
    obsOp("observe", element);
    return true;
  }

  function untrack(element) {
    if (!element || !entries.has(element)) return false;
    entries.delete(element);
    obsOp("unobserve", element);
    return true;
  }

  function syncTracked(elements) {
    if (destroyed) return;
    const nextSet = new Set();
    if (elements) {
      for (const el of elements) {
        if (el && el.isConnected !== false) nextSet.add(el);
      }
    }
    for (const existing of Array.from(entries.keys())) {
      if (!nextSet.has(existing) || existing.isConnected === false) {
        untrack(existing);
      }
    }
    for (const el of nextSet) {
      if (!entries.has(el)) track(el);
    }
  }

  function invalidateAll() {
    for (const rec of entries.values()) {
      rec.dirty = true;
    }
  }

  function invalidateElement(element) {
    const rec = entries.get(element);
    if (rec) rec.dirty = true;
  }

  function invalidateWithin(container) {
    if (!container || typeof container.contains !== "function") {
      invalidateAll();
      return;
    }
    for (const [el, rec] of entries.entries()) {
      try {
        if (el === container || container.contains(el)) {
          rec.dirty = true;
        }
      } catch {
        rec.dirty = true;
      }
    }
  }

  function isOffscreen(element) {
    const rec = entries.get(element);
    return Boolean(rec && rec.intersecting === false);
  }

  /**
   * Reads geometry for a list of elements in ONE single read pass.
   * Offscreen elements (known via IntersectionObserver) with a valid cached
   * document-space rect do NOT call getBoundingClientRect() on scroll.
   */
  function measureBatch(elements, opts = {}) {
    const forceAll = Boolean(opts.forceAll);
    const preferCached = Boolean(opts.preferCached);
    const vp = readViewport();
    const rectMap = new Map();
    if (!elements) return { viewport: vp, rects: rectMap };

    for (const el of elements) {
      if (!el || el.isConnected === false || typeof el.getBoundingClientRect !== "function") {
        continue;
      }
      if (rectMap.has(el)) continue;

      let rec = entries.get(el);
      if (!rec) {
        track(el);
        rec = entries.get(el);
      }

      const inChildDoc = Boolean(el.ownerDocument && win?.document && el.ownerDocument !== win.document);

      // Fast path: reuse cached doc-space rect when element is offscreen or visual-only render
      if (
        !forceAll &&
        !inChildDoc &&
        rec &&
        !rec.dirty &&
        rec.docLeft !== null &&
        (preferCached || rec.intersecting === false)
      ) {
        const projected = projectCachedRect(rec, vp);
        if (projected) {
          const isOff = rec.intersecting === false;
          if (isOff) stats.culledOffscreen += 1;
          stats.cacheHits += 1;
          rectMap.set(el, { rect: projected, offscreen: isOff, cached: true });
          continue;
        }
      }

      // Live read path (onscreen, newly tracked, resized, or inside same-origin iframe)
      stats.reads += 1;
      const raw = inChildDoc ? getViewportRect(el, win) : el.getBoundingClientRect();
      const measured = storeMeasuredRect(rec, raw, vp);
      if (measured) {
        const off = !inChildDoc && rec ? rec.intersecting === false : false;
        rectMap.set(el, { rect: measured, offscreen: off, cached: false });
      }
    }

    return { viewport: vp, rects: rectMap };
  }

  function measureOne(element, opts = {}) {
    if (!element) return null;
    const { viewport, rects } = measureBatch([element], opts);
    const hit = rects.get(element);
    return hit ? { ...hit, viewport } : null;
  }

  function getStats() {
    return { ...stats, tracked: entries.size };
  }

  function resetStats() {
    for (const k in stats) stats[k] = 0;
  }

  function destroy() {
    destroyed = true;
    obsOp("disconnect");
    resizeObserver = intersectionObserver = null;
    entries.clear();
  }

  return {
    track,
    untrack,
    syncTracked,
    invalidateAll,
    invalidateElement,
    invalidateWithin,
    isOffscreen,
    measureBatch,
    measureOne,
    readViewport,
    getStats,
    resetStats,
    destroy,
  };
}
