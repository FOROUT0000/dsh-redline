import test from "node:test";
import assert from "node:assert/strict";
import { createReticle } from "./reticle.js";

class FakeClassList {
  constructor(owner) {
    this.owner = owner;
  }
  add(name) {
    const set = new Set((this.owner.className || "").split(/\s+/).filter(Boolean));
    set.add(name);
    this.owner.className = Array.from(set).join(" ");
  }
  remove(name) {
    const set = new Set((this.owner.className || "").split(/\s+/).filter(Boolean));
    set.delete(name);
    this.owner.className = Array.from(set).join(" ");
  }
  toggle(name, force) {
    if (force) this.add(name);
    else this.remove(name);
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
  }
  setAttribute(k, v) {
    const s = String(v);
    this.attributes.set(k, s);
    if (k === "class") this.className = s;
  }
  getAttribute(k) {
    return this.attributes.has(k) ? this.attributes.get(k) : null;
  }
  appendChild(child) {
    if (!child) return child;
    if (child.nodeType === 11) {
      for (const c of child.children) this.appendChild(c);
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

  let createdElements = 0;
  let computedStyleCalls = 0;
  const rafQueue = new Map();
  let nextRafId = 1;
  const winListeners = new Map();

  const doc = {
    nodeType: 9,
    documentElement: null,
    body: null,
    createElement(tag) {
      createdElements += 1;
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
    querySelector: () => null,
    getElementById: () => null,
  };
  doc.documentElement = new FakeElement("html", doc);
  doc.body = new FakeElement("body", doc);

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    scrollX: 0,
    scrollY: 0,
    document: doc,
    getComputedStyle(target) {
      computedStyleCalls += 1;
      return { fontSize: target._fontSize || "14px" };
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
  };
  doc.defaultView = win;

  globalThis.window = win;
  globalThis.document = doc;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  globalThis.requestAnimationFrame = (cb) => {
    const id = nextRafId++;
    rafQueue.set(id, cb);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    rafQueue.delete(id);
  };

  return {
    win,
    doc,
    flushRaf() {
      const pending = Array.from(rafQueue.values());
      rafQueue.clear();
      for (const cb of pending) cb(16.6);
    },
    pendingRafCount: () => rafQueue.size,
    getCreatedElements: () => createdElements,
    resetCounters() {
      createdElements = 0;
      computedStyleCalls = 0;
    },
    getComputedStyleCalls: () => computedStyleCalls,
    triggerScroll() {
      for (const fn of winListeners.get("scroll") || []) fn({ target: doc });
    },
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

function makeTarget(doc, { id, rect, fontSize = "14px", comp = "" }) {
  let box = { ...rect };
  let rectReads = 0;
  const node = new FakeElement("button", doc);
  node.id = id;
  node._fontSize = fontSize;
  node.setAttribute("id", id);
  if (comp) {
    node.__reactFiber$t = { type: "button", return: { type: { displayName: comp }, return: null } };
  }
  node.getBoundingClientRect = () => {
    rectReads += 1;
    return { left: box.left, top: box.top, right: box.left + box.width, bottom: box.top + box.height, width: box.width, height: box.height, x: box.left, y: box.top };
  };
  node.setRect = (next) => {
    box = { ...box, ...next };
  };
  node.getRectReads = () => rectReads;
  node.resetRectReads = () => {
    rectReads = 0;
  };
  return node;
}

test("createReticle schedules showHover via rAF batcher, reuses persistent Loupe DOM nodes, and caches same-target metadata on scroll", () => {
  const env = installFakeDom();
  try {
    const root = env.doc.createElement("div");
    const reticle = createReticle(root);
    const layer = root.children[0];
    const loupe = layer.children[5];
    const row1 = loupe.children[0];
    const row2 = loupe.children[1];
    const [labelSpan, compSpan] = row1.children;
    const [srcSpan, rscSpan, dimsSpan, fontSpan] = row2.children;

    const btnA = makeTarget(env.doc, { id: "save-btn", rect: { left: 100, top: 120, width: 140, height: 40 }, fontSize: "14px", comp: "SaveButton" });
    const btnB = makeTarget(env.doc, { id: "cancel-btn", rect: { left: 260, top: 120, width: 110, height: 36 }, fontSize: "12px" });

    env.resetCounters();

    // Multiple showHover() calls in the same frame coalesce into ONE rAF with ZERO synchronous layout reads
    reticle.showHover(btnA, { mode: "comment" });
    reticle.showHover(btnA, { mode: "comment" });
    assert.equal(btnA.getRectReads(), 0, "showHover must defer reads to rAF batcher instead of forcing synchronous reflow");
    assert.equal(env.pendingRafCount(), 1, "multiple showHover calls must coalesce into one rAF");

    env.flushRaf();
    assert.equal(btnA.getRectReads(), 1, "batched rAF measures target once");
    assert.equal(env.getCreatedElements(), 0, "hover update must create ZERO new DOM nodes inside loupe");
    assert.equal(env.getComputedStyleCalls(), 1);
    assert.equal(labelSpan.textContent, "button#save-btn");
    assert.equal(compSpan.textContent, "· <SaveButton>");
    assert.equal(compSpan.style.display, "");
    assert.equal(dimsSpan.textContent, "140 × 40 px");
    assert.equal(fontSpan.textContent, "· 14px");
    assert.equal(srcSpan.style.display, "none");
    assert.equal(rscSpan.style.display, "none");

    // Scrolling with same target must NOT recreate loupe nodes or re-call getComputedStyle
    env.resetCounters();
    btnA.setRect({ left: 100, top: 80, width: 140, height: 40 });
    env.triggerScroll();
    env.flushRaf();
    assert.equal(env.getCreatedElements(), 0, "scroll refresh must create ZERO DOM nodes");
    assert.equal(env.getComputedStyleCalls(), 0, "scroll on same target must reuse cached target metadata");
    assert.strictEqual(loupe.children[0], row1, "loupe row1 node identity must be preserved");
    assert.strictEqual(row1.children[0], labelSpan, "loupe label span identity must be preserved");

    // Hovering a different target updates textContent & display in-place with ZERO DOM creation
    env.resetCounters();
    reticle.showHover(btnB, { mode: "comment" });
    env.flushRaf();
    assert.equal(env.getCreatedElements(), 0, "switching hover target must reuse persistent loupe spans");
    assert.equal(labelSpan.textContent, "button#cancel-btn");
    assert.equal(compSpan.style.display, "none");
    assert.equal(dimsSpan.textContent, "110 × 36 px");
    assert.equal(fontSpan.textContent, "· 12px");

    // Calling hide() before rAF flushes cancels pending hover frame cleanly
    btnA.resetRectReads();
    reticle.showHover(btnA, { mode: "comment" });
    reticle.hide();
    env.flushRaf();
    assert.equal(btnA.getRectReads(), 0, "hide() must cancel pending rAF hover measurement");
    assert.equal(loupe.style.display, "none");

    reticle.destroy();
  } finally {
    env.restore();
  }
});
