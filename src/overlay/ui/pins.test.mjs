import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createStore } from "../core/store.js";
import { createPinsLayer } from "./pins.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

class FakeClassList {
  constructor(owner) {
    this.owner = owner;
  }
  add(name) {
    const parts = new Set((this.owner.className || "").split(/\s+/).filter(Boolean));
    parts.add(name);
    this.owner.className = Array.from(parts).join(" ");
  }
  remove(name) {
    const parts = new Set((this.owner.className || "").split(/\s+/).filter(Boolean));
    parts.delete(name);
    this.owner.className = Array.from(parts).join(" ");
  }
  contains(name) {
    return (this.owner.className || "").split(/\s+/).includes(name);
  }
}

class FakeElement {
  constructor(tag, doc) {
    this.nodeType = 1;
    this.tagName = String(tag || "div").toUpperCase();
    this.ownerDocument = doc;
    this.style = {};
    this.dataset = {};
    this.attributes = new Map();
    this.children = [];
    this.parentNode = null;
    this.className = "";
    this.classList = new FakeClassList(this);
    this.textContent = "";
    this.isConnected = true;
    this._listeners = new Map();
  }
  setAttribute(name, value) {
    const str = String(value);
    this.attributes.set(name, str);
    if (name === "class") this.className = str;
  }
  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }
  appendChild(child) {
    if (!child) return child;
    if (child.nodeType === 11) {
      for (const grand of child.children) this.appendChild(grand);
      child.children = [];
      return child;
    }
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  remove() {
    if (!this.parentNode) return;
    const idx = this.parentNode.children.indexOf(this);
    if (idx >= 0) this.parentNode.children.splice(idx, 1);
    this.parentNode = null;
  }
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, new Set());
    this._listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) {
    this._listeners.get(type)?.delete(fn);
  }
  dispatch(type, ev = {}) {
    const set = this._listeners.get(type);
    if (!set) return;
    for (const fn of set) fn(ev);
  }
  get firstChild() {
    return this.children[0] || null;
  }
  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      child.parentNode = null;
    }
  }
}

function installFakeDom() {
  const prev = {
    window: globalThis.window,
    document: globalThis.document,
    ResizeObserver: globalThis.ResizeObserver,
    IntersectionObserver: globalThis.IntersectionObserver,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };

  const winListeners = new Map();
  const resizeInstances = [];
  const intersectionInstances = [];

  const doc = {
    documentElement: null,
    body: null,
    createElement(tag) {
      return new FakeElement(tag, doc);
    },
    createTextNode(text) {
      return { nodeType: 3, textContent: String(text), parentNode: null };
    },
    createDocumentFragment() {
      return {
        nodeType: 11,
        children: [],
        appendChild(c) {
          this.children.push(c);
          return c;
        },
      };
    },
    querySelector() {
      return null;
    },
  };
  doc.documentElement = new FakeElement("html", doc);
  doc.body = new FakeElement("body", doc);

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    scrollX: 0,
    scrollY: 0,
    document: doc,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
  };

  class FakeResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.observed = new Set();
      resizeInstances.push(this);
    }
    observe(node) {
      this.observed.add(node);
    }
    unobserve(node) {
      this.observed.delete(node);
    }
    disconnect() {
      this.observed.clear();
    }
    trigger(entries) {
      this.cb(entries);
    }
  }

  class FakeIntersectionObserver {
    constructor(cb) {
      this.cb = cb;
      this.observed = new Set();
      intersectionInstances.push(this);
    }
    observe(node) {
      this.observed.add(node);
    }
    unobserve(node) {
      this.observed.delete(node);
    }
    disconnect() {
      this.observed.clear();
    }
    trigger(entries) {
      this.cb(entries);
    }
  }

  globalThis.window = win;
  globalThis.document = doc;
  globalThis.ResizeObserver = FakeResizeObserver;
  globalThis.IntersectionObserver = FakeIntersectionObserver;
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);

  return {
    win,
    doc,
    resizeInstances,
    intersectionInstances,
    restore() {
      globalThis.window = prev.window;
      globalThis.document = prev.document;
      globalThis.ResizeObserver = prev.ResizeObserver;
      globalThis.IntersectionObserver = prev.IntersectionObserver;
      globalThis.requestAnimationFrame = prev.requestAnimationFrame;
      globalThis.cancelAnimationFrame = prev.cancelAnimationFrame;
    },
  };
}

function makeTarget(doc, rect) {
  let box = { ...rect };
  let reads = 0;
  const node = new FakeElement("button", doc);
  node.getBoundingClientRect = () => {
    reads += 1;
    return {
      left: box.left,
      top: box.top,
      right: box.left + box.width,
      bottom: box.top + box.height,
      width: box.width,
      height: box.height,
      x: box.left,
      y: box.top,
    };
  };
  node.setRect = (next) => {
    box = { ...box, ...next };
  };
  node.getReads = () => reads;
  node.resetReads = () => {
    reads = 0;
  };
  return node;
}

test("createPinsLayer ignores irrelevant store updates without invalidating layoutCache or forcing getBoundingClientRect", () => {
  const env = installFakeDom();
  try {
    const pin = { id: "p1", index: 1, kind: "comment", selector: "#cta", label: "CTA", comment: "Fix padding", relX: 0.5, relY: 0.5 };
    const store = createStore({ pins: [pin] });
    const root = env.doc.createElement("div");
    const target = makeTarget(env.doc, { left: 100, top: 140, width: 160, height: 44 });

    const layer = createPinsLayer(root, {
      store,
      actions: { selectPin() {}, jumpToPin() {}, reanchorPin() {} },
    });
    layer.registerTarget("p1", "#cta", target);
    layer.render();

    assert.equal(target.getReads(), 1, "initial render measures pin target once");
    target.resetReads();

    // Irrelevant high-frequency / UI-chrome mutations must do ZERO layout reads
    store.setState({ reproElapsedMs: 1200 });
    store.setState({ reproElapsedMs: 2400, reproCounts: { interactions: 3, errors: 0, failedNet: 0, hasTabClip: false } });
    store.setState({ replayBuffer: { eventCount: 42, issueCount: 1, windowMs: 10000, ready: true } });
    store.setState({ viewportMenuOpen: true });
    store.setState({ moreMenuOpen: true });
    store.setState({ altMeasure: true });
    store.setState({ rulerOn: true });
    store.setState({ mode: "comment" });
    store.setState({ ledgerOpen: true });
    store.setState({ auditProgress: 65, auditPhase: "a11y" });
    store.setState({ motionState: { paused: true, rate: 0.5, catchNext: false, activeCount: 2, isModified: true } });
    store.setState({ toasts: [{ id: "t1", text: "Saved" }] });

    assert.equal(target.getReads(), 0, "irrelevant store updates must never force getBoundingClientRect()");

    layer.destroy();
  } finally {
    env.restore();
  }
});

test("createPinsLayer handles visual-only keys (selectedPinId, spotlightPinId, settings) via cached geometry without forced reflow, and re-measures on layout keys", () => {
  const env = installFakeDom();
  try {
    const pin = { id: "p1", index: 1, kind: "comment", selector: "#cta", label: "CTA", comment: "Check contrast", relX: 0.5, relY: 0.5 };
    const store = createStore({ pins: [pin] });
    const root = env.doc.createElement("div");
    const target = makeTarget(env.doc, { left: 200, top: 180, width: 120, height: 40 });

    const layer = createPinsLayer(root, {
      store,
      actions: { selectPin() {}, jumpToPin() {}, reanchorPin() {} },
    });
    layer.registerTarget("p1", "#cta", target);
    layer.render();

    const pinsLayerEl = root.children[0];
    const spotlightEl = pinsLayerEl.children[0];
    const pinsWrap = pinsLayerEl.children[1];
    const pinBtn = pinsWrap.children[0];
    assert.ok(pinBtn, "pin button must be rendered");
    target.resetReads();

    // Visual-only: selecting pin updates .is-selected with ZERO getBoundingClientRect calls
    store.setState({ selectedPinId: "p1" });
    assert.equal(target.getReads(), 0, "selectedPinId change must reuse layoutCache without reflow");
    assert.equal(pinBtn.classList.contains("is-selected"), true);

    // Visual-only: spotlighting pin positions spotlight from cached rect with ZERO getBoundingClientRect calls
    store.setState({ spotlightPinId: "p1" });
    assert.equal(target.getReads(), 0, "spotlightPinId change must reuse layoutCache without reflow");
    assert.equal(spotlightEl.style.display, "block");
    assert.equal(spotlightEl.style.transform, "translate3d(194px, 174px, 0)");

    // Visual-only: settings update (e.g. lang change) causes ZERO reflows
    store.updateSettings({ lang: "pt-BR" });
    assert.equal(target.getReads(), 0, "settings update must reuse layoutCache without reflow");

    // Hiding pins hides DOM without measuring
    store.setState({ pinsHidden: true });
    assert.equal(target.getReads(), 0, "hiding pins must not call getBoundingClientRect()");
    assert.equal(pinBtn.style.display, "none");

    // Showing pins again re-measures fresh geometry
    target.setRect({ left: 240, top: 210, width: 120, height: 40 });
    store.setState({ pinsHidden: false });
    assert.equal(target.getReads(), 1, "un-hiding pins must re-measure fresh geometry");
    assert.equal(pinBtn.style.display, "");

    // Layout-affecting keys (viewportWidth, envSim, pins) invalidate cache and re-measure
    target.resetReads();
    store.setState({ viewportWidth: 768 });
    assert.equal(target.getReads(), 1, "viewportWidth change must invalidate cache and re-measure");

    target.resetReads();
    store.setState({ envSim: { ...store.getState().envSim, zoom: 1.5 } });
    assert.equal(target.getReads(), 1, "envSim change must invalidate cache and re-measure");

    target.resetReads();
    store.setState({ pins: [{ ...pin, comment: "Updated" }] });
    assert.equal(target.getReads(), 1, "pins change must invalidate cache and re-measure");

    layer.destroy();
  } finally {
    env.restore();
  }
});

test("overlay index filters syncIframePickListeners and motionStudio.setPicking store subscriptions on changed keys", () => {
  const indexSrc = fs.readFileSync(path.join(__dirname, "../index.js"), "utf8");
  assert.match(
    indexSrc,
    /const IFRAME_PICK_KEYS = new Set\(\[[^\]]*"mode"[^\]]*"rulerOn"[^\]]*\]\);/,
    "IFRAME_PICK_KEYS set must declare the keys that affect shouldTrackHover"
  );
  assert.match(
    indexSrc,
    /function syncIframePickListeners\(state, changed\)\s*\{\s*if \(Array\.isArray\(changed\) && !changed\.some\(\(k\) => IFRAME_PICK_KEYS\.has\(k\)\)\) return;/,
    "syncIframePickListeners must skip querySelectorAll('iframe') when changed keys are irrelevant"
  );
  assert.match(
    indexSrc,
    /store\.subscribe\(\(nextSt, changed\) => \{\s*if \(!Array\.isArray\(changed\) \|\| changed\.includes\("mode"\)\) \{\s*motionStudio\.setPicking\(nextSt\.mode === "motion-pick"\);/,
    "motionStudio.setPicking subscription must filter on mode changes"
  );
});
