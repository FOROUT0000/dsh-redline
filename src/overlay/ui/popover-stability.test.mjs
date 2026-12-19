import test from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../core/store.js";
import { createDock } from "./dock.js";
import { createComposer } from "./composer.js";
import { createPinInspector } from "./pin-inspector.js";
import { createPinLedger } from "./pin-ledger.js";
import { createAuditDrawer } from "./audit-drawer.js";
import { createDrawStudio } from "./draw-studio.js";
import { createReferenceOverlay } from "./reference-overlay.js";
import { createStyleInspector } from "./style-inspector.js";

class FakeClassList {
  constructor(owner) {
    this.owner = owner;
  }
  _set() {
    return new Set((this.owner.className || "").split(/\s+/).filter(Boolean));
  }
  _save(set) {
    this.owner.className = Array.from(set).join(" ");
  }
  add(...names) {
    const s = this._set();
    for (const n of names) if (n) s.add(n);
    this._save(s);
  }
  remove(...names) {
    const s = this._set();
    for (const n of names) s.delete(n);
    this._save(s);
  }
  toggle(name, force) {
    const s = this._set();
    const shouldAdd = force === undefined ? !s.has(name) : Boolean(force);
    if (shouldAdd) s.add(name);
    else s.delete(name);
    this._save(s);
    return shouldAdd;
  }
  contains(name) {
    return this._set().has(name);
  }
  [Symbol.iterator]() {
    return this._set().values();
  }
}

class FakeElement {
  constructor(tag, doc) {
    this.nodeType = 1;
    this.tagName = String(tag || "div").toUpperCase();
    this.ownerDocument = doc;
    this.style = {
      setProperty(k, v) {
        this[k] = String(v);
      },
      removeProperty(k) {
        delete this[k];
      },
      getPropertyValue(k) {
        return this[k] || "";
      },
      getPropertyPriority() {
        return "";
      },
    };
    this.dataset = {};
    this.attributes = new Map();
    this.children = [];
    this.parentNode = null;
    this.className = "";
    this.classList = new FakeClassList(this);
    this.textContent = "";
    this.value = "";
    this.checked = false;
    this.disabled = false;
    this.scrollTop = 0;
    this.scrollLeft = 0;
    this.scrollWidth = 0;
    this.scrollHeight = 0;
    this.clientWidth = 320;
    this.clientHeight = 400;
    this.offsetWidth = 320;
    this.offsetHeight = 400;
    this.focused = false;
    this._listeners = new Map();
    this._rect = { left: 100, top: 100, right: 220, bottom: 140, width: 120, height: 40 };
  }
  get isConnected() {
    let cur = this;
    while (cur) {
      if (cur._isRoot) return true;
      cur = cur.parentNode;
    }
    return false;
  }
  get childElementCount() {
    return this.children.filter((c) => c.nodeType === 1).length;
  }
  get firstChild() {
    return this.children[0] || null;
  }
  get childNodes() {
    return this.children;
  }
  get nextSibling() {
    if (!this.parentNode || !Array.isArray(this.parentNode.children)) return null;
    const idx = this.parentNode.children.indexOf(this);
    return idx >= 0 && idx + 1 < this.parentNode.children.length ? this.parentNode.children[idx + 1] : null;
  }
  getBoundingClientRect() {
    return { ...this._rect };
  }
  setAttribute(name, value) {
    const str = String(value);
    this.attributes.set(name, str);
    if (name === "class") this.className = str;
    if (name === "id") this.id = str;
    if (name === "title") this.title = str;
    if (name === "type") this.type = str;
    if (name.startsWith("data-")) {
      const camel = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      this.dataset[camel] = str;
    }
  }
  getAttribute(name) {
    if (name === "class") return this.className;
    if (name === "title" && this.title !== undefined) return this.title;
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }
  hasAttribute(name) {
    return this.attributes.has(name);
  }
  removeAttribute(name) {
    this.attributes.delete(name);
  }
  appendChild(child) {
    if (!child) return child;
    if (child.nodeType === 11) {
      for (const grand of child.children) this.appendChild(grand);
      child.children = [];
      return child;
    }
    if (child.parentNode && typeof child.parentNode.removeChild === "function") {
      child.parentNode.removeChild(child);
    }
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  append(...nodes) {
    for (const n of nodes) {
      if (n == null) continue;
      if (typeof n === "string") {
        this.appendChild(this.ownerDocument.createTextNode(n));
      } else {
        this.appendChild(n);
      }
    }
  }
  replaceChildren(...nodes) {
    for (const ch of this.children) ch.parentNode = null;
    this.children = [];
    this.append(...nodes);
  }
  insertBefore(child, ref) {
    if (!ref) return this.appendChild(child);
    const idx = this.children.indexOf(ref);
    if (idx < 0) return this.appendChild(child);
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.splice(idx, 0, child);
    return child;
  }
  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      child.parentNode = null;
    }
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
  focus() {
    this.focused = true;
    this.ownerDocument.activeElement = this;
  }
  select() {}
  blur() {
    this.focused = false;
    if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null;
  }
  scrollIntoView() {}
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, new Set());
    this._listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) {
    this._listeners.get(type)?.delete(fn);
  }
  dispatch(type, ev = {}) {
    const event = {
      type,
      target: this,
      currentTarget: this,
      preventDefault() {},
      stopPropagation() {},
      ...ev,
    };
    const set = this._listeners.get(type);
    if (set) {
      for (const fn of Array.from(set)) fn(event);
    }
  }
  click() {
    this.dispatch("click");
  }
  matches(selector) {
    const parts = selector.trim().split(/(?=[.#\[])/);
    for (const part of parts) {
      if (!part) continue;
      if (part.startsWith(".")) {
        if (!this.classList.contains(part.slice(1))) return false;
      } else if (part.startsWith("#")) {
        if (this.id !== part.slice(1)) return false;
      } else if (part.startsWith("[")) {
        const m = part.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (!m) return false;
        const val = this.getAttribute(m[1]);
        if (m[2] !== undefined ? val !== m[2] : val === null) return false;
      } else {
        if (this.tagName !== part.toUpperCase()) return false;
      }
    }
    return true;
  }
  closest(selector) {
    let cur = this;
    while (cur && cur.nodeType === 1) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }
  querySelectorAll(selector) {
    const out = [];
    const sels = selector.split(",").map((s) => s.trim()).filter(Boolean);
    const walk = (node) => {
      for (const ch of node.children || []) {
        if (ch.nodeType !== 1) continue;
        if (sels.some((sel) => ch.matches(sel))) out.push(ch);
        walk(ch);
      }
    };
    walk(this);
    return out;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
  getContext() {
    return {
      save() {},
      restore() {},
      clearRect() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      quadraticCurveTo() {},
      bezierCurveTo() {},
      stroke() {},
      fill() {},
      arc() {},
      ellipse() {},
      rect() {},
      strokeRect() {},
      fillRect() {},
      roundRect() {},
      closePath() {},
      scale() {},
      translate() {},
      rotate() {},
      setTransform() {},
      setLineDash() {},
      drawImage() {},
      fillText() {},
      strokeText() {},
      measureText: () => ({ width: 20 }),
    };
  }
}

function installEnv() {
  const prev = {
    window: globalThis.window,
    document: globalThis.document,
    Element: globalThis.Element,
    HTMLElement: globalThis.HTMLElement,
    SVGElement: globalThis.SVGElement,
    getComputedStyle: globalThis.getComputedStyle,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    ResizeObserver: globalThis.ResizeObserver,
  };

  const doc = {
    documentElement: null,
    head: null,
    body: null,
    activeElement: null,
    createElement(tag) {
      return new FakeElement(tag, doc);
    },
    createElementNS(_ns, tag) {
      return new FakeElement(tag, doc);
    },
    createTextNode(text) {
      return { nodeType: 3, textContent: String(text), parentNode: null };
    },
    createDocumentFragment() {
      return {
        nodeType: 11,
        children: [],
        appendChild(ch) {
          this.children.push(ch);
          return ch;
        },
      };
    },
    querySelector(sel) {
      return doc.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return doc.documentElement.querySelectorAll(sel);
    },
    getElementById(id) {
      return doc.documentElement.querySelector(`#${id}`);
    },
    addEventListener() {},
    removeEventListener() {},
  };

  doc.documentElement = new FakeElement("html", doc);
  doc.documentElement._isRoot = true;
  doc.head = new FakeElement("head", doc);
  doc.body = new FakeElement("body", doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const root = new FakeElement("div", doc);
  root._isRoot = true;
  doc.body.appendChild(root);

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    scrollX: 0,
    scrollY: 0,
    location: { href: "http://localhost:3000/", pathname: "/", search: "", hash: "" },
    getComputedStyle: () => ({
      position: "static",
      display: "block",
      visibility: "visible",
      opacity: "1",
      color: "rgb(20, 22, 27)",
      backgroundColor: "rgb(255, 255, 255)",
      fontSize: "14px",
      fontWeight: "400",
      marginTop: "0px",
      marginRight: "0px",
      marginBottom: "0px",
      marginLeft: "0px",
      paddingTop: "8px",
      paddingRight: "12px",
      paddingBottom: "8px",
      paddingLeft: "12px",
      borderTopWidth: "0px",
      borderRightWidth: "0px",
      borderBottomWidth: "0px",
      borderLeftWidth: "0px",
      content: "none",
      getPropertyValue: () => "",
    }),
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame: (fn) => setTimeout(() => fn(Date.now()), 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };

  globalThis.window = win;
  globalThis.document = doc;
  globalThis.Element = FakeElement;
  globalThis.HTMLElement = FakeElement;
  globalThis.SVGElement = FakeElement;
  globalThis.getComputedStyle = win.getComputedStyle;
  globalThis.requestAnimationFrame = win.requestAnimationFrame;
  globalThis.cancelAnimationFrame = win.cancelAnimationFrame;
  globalThis.ResizeObserver = undefined;

  let curLang = "en";
  const t = (key, fallback, vars) => {
    let out = fallback || key;
    if (vars && typeof vars === "object") {
      for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v));
    }
    return out;
  };
  t.getLang = () => curLang;
  t.setLang = (next) => {
    curLang = next;
  };
  t.hasLocale = () => true;

  return {
    root,
    doc,
    win,
    t,
    restore() {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete globalThis[k];
        else globalThis[k] = v;
      }
    },
  };
}

test("dock preserves vpMenu & ribbon DOM nodes across toggles, pin creation, and unrelated updates", () => {
  const env = installEnv();
  try {
    const store = createStore({ mode: "comment" });
    const dock = createDock(env.root, {
      store,
      t: env.t,
      actions: {
        toggleMode() {},
        toggleRuler() {},
        toggleLedger() {},
        toggleEnvMenu() {},
        toggleMoreMenu() {},
        togglePinsHidden() {},
        toggleReferenceOverlay() {},
        toggleMotionInspector() {},
        toggleVisualDiff() {},
        cycleTheme() {},
        setMinimized() {},
        setDock() {},
        exitMode() {},
        updateEnvSim: (patch) => store.setState({ envSim: { ...store.getState().envSim, ...patch } }),
        resetAllSimulations() {},
        setViewport: (w) => store.setState({ viewportWidth: w }),
        openMotionInspector() {},
        startReproRecording() {},
        stopReproRecording() {},
        cancelReproRecording() {},
        captureInstantReplay() {},
      },
    });

    const ribbonBefore = env.root.querySelector(".rl-ribbon");
    assert.ok(ribbonBefore, "comment mode should render ribbon");

    // Creating a pin must NOT tear down or replay animation on the ribbon
    store.upsertPin({ id: "p1", index: 1, kind: "comment", comment: "Hello", selector: "#btn" });
    assert.equal(env.root.querySelector(".rl-ribbon"), ribbonBefore, "ribbon DOM node stays identical on pin creation");

    // Open States popover (vpMenu)
    store.setState({ viewportMenuOpen: true });
    const vpMenuBefore = env.root.querySelector(".rl-vp-menu");
    assert.ok(vpMenuBefore, "vpMenu should be mounted");
    vpMenuBefore.scrollTop = 75;

    // Toggling envSim updates menu content in-place without remounting vpMenu or resetting scrollTop
    store.setState({ envSim: { ...store.getState().envSim, colorScheme: "dark" } });
    assert.equal(env.root.querySelector(".rl-vp-menu"), vpMenuBefore, "vpMenu DOM node stays identical on scheme change");
    assert.equal(vpMenuBefore.scrollTop, 75, "vpMenu scrollTop preserved across envSim update");

    // Pin creation while vpMenu is open must NOT remount vpMenu
    store.upsertPin({ id: "p2", index: 2, kind: "comment", comment: "Second", selector: "#btn2" });
    assert.equal(env.root.querySelector(".rl-vp-menu"), vpMenuBefore, "vpMenu DOM node stays identical on pin creation");
    assert.equal(vpMenuBefore.scrollTop, 75, "vpMenu scrollTop preserved on pin creation");

    // Unrelated store updates must not touch vpMenu
    store.setState({ selectedPinId: "p2", altMeasure: true, auditFindings: [{ id: "f1" }] });
    assert.equal(env.root.querySelector(".rl-vp-menu"), vpMenuBefore);

    dock.destroy();
  } finally {
    env.restore();
  }
});

test("composer preserves card DOM node and draft text when reopened on the same target", () => {
  const env = installEnv();
  try {
    const target = env.doc.createElement("button");
    target.id = "cta";
    target.textContent = "Buy now";
    env.doc.body.appendChild(target);

    const composer = createComposer(env.root, {
      t: env.t,
      lang: () => "en",
      onSubmit() {},
      onCancel() {},
    });

    composer.open({ target });
    const cardBefore = env.root.querySelector(".rl-card");
    const taBefore = env.root.querySelector("textarea");
    assert.ok(cardBefore && taBefore);
    taBefore.value = "Draft feedback that must not be lost";
    taBefore.blur();

    // Reopening on same target must NOT close/remount or wipe draft
    composer.open({ target });
    assert.equal(env.root.querySelector(".rl-card"), cardBefore, "composer card DOM node preserved");
    assert.equal(env.root.querySelector("textarea"), taBefore, "composer textarea DOM node preserved");
    assert.equal(taBefore.value, "Draft feedback that must not be lost", "draft text preserved");
    assert.equal(taBefore.focused, true, "textarea refocused");

    composer.close();
  } finally {
    env.restore();
  }
});

test("pin-inspector preserves card node, dragged position, and scrollTop across actions & refresh", () => {
  const env = installEnv();
  try {
    const target = env.doc.createElement("div");
    target.id = "card-a";
    env.doc.body.appendChild(target);

    const store = createStore({
      selectedPinId: "p1",
      pins: [{ id: "p1", index: 1, kind: "comment", selector: "#card-a", label: "div#card-a", comment: "Initial note", resolved: false }],
    });

    const inspector = createPinInspector(env.root, {
      store,
      t: env.t,
      actions: {
        toggleSpotlight: (id) => store.setState({ spotlightPinId: store.getState().spotlightPinId === id ? null : id }),
        toggleResolvePin: (id) => store.updatePin(id, { resolved: !store.getState().pins[0].resolved }),
        duplicatePin() {},
        deletePin() {},
        updatePinComment: (id, comment) => store.updatePin(id, { comment }),
        reanchorPin() {},
        highlightElement() {},
        clearHighlight() {},
        pulseElement() {},
        toast() {},
        openStyleWorkbench() {},
        startReproRecording() {},
      },
    });

    inspector.open("p1");
    const cardBefore = env.root.querySelector(".rl-card");
    const headBefore = env.root.querySelector(".rl-pop-head");
    const bodyBefore = env.root.querySelector(".rl-pop-body");
    const footBefore = env.root.querySelector(".rl-pop-foot");
    assert.ok(cardBefore && headBefore && bodyBefore && footBefore);

    // Simulate user dragging card & scrolling body
    cardBefore.style.left = "42px";
    cardBefore.style.top = "88px";
    bodyBefore.scrollTop = 120;

    // Click Spotlight button (first icon button in head)
    const spotBtn = headBefore.querySelector(".rl-icon-btn");
    spotBtn.click();
    assert.equal(env.root.querySelector(".rl-card"), cardBefore);
    assert.equal(env.root.querySelector(".rl-pop-head"), headBefore);
    assert.equal(spotBtn.classList.contains("is-active"), true);
    assert.equal(bodyBefore.scrollTop, 120);

    // Click Resolve button (first button in foot)
    const resolveBtn = footBefore.querySelector("button");
    resolveBtn.click();
    assert.equal(env.root.querySelector(".rl-card"), cardBefore);
    assert.equal(env.root.querySelector(".rl-pop-foot"), footBefore);
    assert.equal(cardBefore.style.left, "42px");
    assert.equal(cardBefore.style.top, "88px");
    assert.equal(bodyBefore.scrollTop, 120);

    // Calling refresh() or open("p1") again must keep exact card & dragged coords & scrollTop
    inspector.refresh();
    inspector.open("p1");
    assert.equal(env.root.querySelector(".rl-card"), cardBefore);
    assert.equal(env.root.querySelector(".rl-pop-head"), headBefore);
    assert.equal(env.root.querySelector(".rl-pop-body"), bodyBefore);
    assert.equal(cardBefore.style.left, "42px");
    assert.equal(cardBefore.style.top, "88px");
    assert.equal(bodyBefore.scrollTop, 120);

    inspector.close();
  } finally {
    env.restore();
  }
});

test("pin-ledger keeps shell & scroll positions and toggles selection in-place", () => {
  const env = installEnv();
  try {
    const store = createStore({
      ledgerOpen: true,
      pins: [
        { id: "p1", index: 1, kind: "comment", comment: "One", selector: "#a" },
        { id: "p2", index: 2, kind: "comment", comment: "Two", selector: "#b" },
      ],
    });

    const ledger = createPinLedger(env.root, {
      store,
      t: env.t,
      actions: {
        jumpToPin() {},
        toggleResolvePin() {},
        deletePin() {},
        highlightElement() {},
        clearHighlight() {},
        openVisualDiff() {},
        closeVisualDiff() {},
        acceptBaseline() {},
        deleteBaseline() {},
      },
    });

    const drawerBefore = env.root.querySelector(".rl-drawer");
    const headBefore = env.root.querySelector(".rl-drawer-head");
    const tabsBefore = env.root.querySelector(".rl-drawer-tabs");
    const bodyBefore = env.root.querySelector(".rl-drawer-body");
    const itemsBefore = env.root.querySelectorAll(".rl-list-item");
    assert.equal(itemsBefore.length, 2);

    bodyBefore.scrollTop = 90;
    tabsBefore.scrollLeft = 40;

    // Selecting a pin updates .is-selected in-place without rebuilding rows
    store.setState({ selectedPinId: "p2" });
    assert.equal(env.root.querySelector(".rl-drawer"), drawerBefore);
    assert.equal(env.root.querySelectorAll(".rl-list-item")[1], itemsBefore[1], "row node preserved on selection");
    assert.equal(itemsBefore[1].classList.contains("is-selected"), true);
    assert.equal(bodyBefore.scrollTop, 90);

    // Unrelated updates must not rebuild rows
    store.setState({ altMeasure: true, auditFindings: [{ id: "x" }] });
    assert.equal(env.root.querySelectorAll(".rl-list-item")[0], itemsBefore[0]);
    assert.equal(bodyBefore.scrollTop, 90);

    // Adding a new pin preserves shell & scrollTop & tabs.scrollLeft
    store.upsertPin({ id: "p3", index: 3, kind: "comment", comment: "Three", selector: "#c" });
    assert.equal(env.root.querySelector(".rl-drawer"), drawerBefore);
    assert.equal(env.root.querySelector(".rl-drawer-head"), headBefore);
    assert.equal(env.root.querySelector(".rl-drawer-tabs"), tabsBefore);
    assert.equal(env.root.querySelector(".rl-drawer-body"), bodyBefore);
    assert.equal(bodyBefore.scrollTop, 90);
    assert.equal(tabsBefore.scrollLeft, 40);
    assert.equal(env.root.querySelectorAll(".rl-list-item").length, 3);

    ledger.destroy();
  } finally {
    env.restore();
  }
});

test("audit-drawer keeps shell, scroll positions, and updates Tab Order toggle in-place", () => {
  const env = installEnv();
  try {
    const store = createStore({
      mode: "audit",
      auditFindings: [
        { id: "f1", check: "contrast", severity: "error", label: "button#cta", selector: "#cta", value: "2.1:1" },
        { id: "f2", check: "alt", severity: "warn", label: "img.hero", selector: ".hero", value: "missing" },
      ],
    });

    const audit = createAuditDrawer(env.root, {
      store,
      t: env.t,
      actions: {
        highlightElement() {},
        clearHighlight() {},
        pulseElement() {},
        previewAuditFix: () => () => {},
        commitAuditFix: async () => {},
        createPinFromAuditFinding: async () => {},
        toast() {},
      },
    });

    audit.render();
    const drawerBefore = env.root.querySelector(".rl-drawer");
    const headBefore = env.root.querySelector(".rl-drawer-head");
    const bodyBefore = env.root.querySelector(".rl-drawer-body");
    const tabsBefore = env.root.querySelector(".rl-drawer-tabs");
    const firstRowBefore = env.root.querySelector(".rl-list-item");
    assert.ok(drawerBefore && headBefore && bodyBefore && tabsBefore && firstRowBefore);

    bodyBefore.scrollTop = 80;
    tabsBefore.scrollLeft = 24;

    // Toggling Tab Order must NOT rebuild body or reset scrollTop
    const tabOrderBtn = drawerBefore.querySelector("button[aria-pressed]");
    assert.ok(tabOrderBtn, "Tab Order toggle button exists");
    tabOrderBtn.click();
    assert.equal(env.root.querySelector(".rl-drawer"), drawerBefore);
    assert.equal(env.root.querySelector(".rl-drawer-head"), headBefore);
    assert.equal(env.root.querySelector(".rl-list-item"), firstRowBefore, "finding row preserved on Tab Order toggle");
    assert.equal(bodyBefore.scrollTop, 80);

    // Unrelated store updates must not rebuild body
    store.setState({ selectedPinId: "p9", altMeasure: true });
    assert.equal(env.root.querySelector(".rl-list-item"), firstRowBefore);
    assert.equal(bodyBefore.scrollTop, 80);

    // Switching category filter preserves shell & tabs.scrollLeft
    store.setState({ auditFilter: "contrast" });
    assert.equal(env.root.querySelector(".rl-drawer"), drawerBefore);
    assert.equal(env.root.querySelector(".rl-drawer-head"), headBefore);
    assert.equal(env.root.querySelector(".rl-drawer-tabs").scrollLeft, 24);

    audit.destroy();
  } finally {
    env.restore();
  }
});

test("draw-studio preserves toolbar button nodes across tool & snap changes", () => {
  const env = installEnv();
  try {
    const store = createStore({ mode: "draw" });
    const studio = createDrawStudio(env.root, {
      store,
      t: env.t,
      actions: {
        setDrawDock() {},
        exitMode() {},
        onSendDraw() {},
        toast() {},
      },
    });

    studio.open();
    const barBefore = env.root.querySelector(".rl-draw-bar");
    const buttonsBefore = barBefore.querySelectorAll("button");
    assert.ok(barBefore && buttonsBefore.length >= 6);

    // Switch tools via button clicks — toolbar buttons must NOT be recreated
    buttonsBefore[2].click();
    buttonsBefore[3].click();
    const buttonsAfter = barBefore.querySelectorAll("button");
    assert.equal(buttonsAfter.length, buttonsBefore.length);
    for (let i = 0; i < buttonsBefore.length; i += 1) {
      assert.equal(buttonsAfter[i], buttonsBefore[i], `toolbar button #${i} DOM node preserved`);
    }

    // Unrelated settings update (same language) must not rebuild toolbar
    store.updateSettings({ theme: "light" });
    assert.equal(env.root.querySelector(".rl-draw-bar"), barBefore);
    assert.equal(barBefore.querySelectorAll("button")[0], buttonsBefore[0]);

    studio.destroy();
  } finally {
    env.restore();
  }
});

test("reference-overlay reuses panel DOM node and preserves dragged coords on refresh", () => {
  const env = installEnv();
  try {
    const store = createStore({ referenceOpen: true });
    const refOverlay = createReferenceOverlay(env.root, {
      store,
      t: env.t,
      pageUrl: () => "http://localhost:3000/",
      actions: {
        startReferenceSnapPick() {},
        startReferenceDivergencePin() {},
        toast() {},
      },
    });

    const panelBefore = env.root.querySelector(".rl-ref-panel");
    assert.ok(panelBefore, "reference panel mounted");
    panelBefore.style.left = "40px";
    panelBefore.style.top = "60px";

    // Refreshing with unchanged state & language must NOT remount panel or reset coordinates
    refOverlay.refresh();
    assert.equal(env.root.querySelector(".rl-ref-panel"), panelBefore, "panel DOM node preserved on refresh");
    assert.equal(panelBefore.style.left, "40px");
    assert.equal(panelBefore.style.top, "60px");

    // Language change updates panel content inside the SAME panel DOM node
    env.t.setLang("pt");
    refOverlay.refresh();
    assert.equal(env.root.querySelector(".rl-ref-panel"), panelBefore, "panel DOM node reused on language change");
    assert.equal(panelBefore.style.left, "40px");
    assert.equal(panelBefore.style.top, "60px");

    refOverlay.destroy();
  } finally {
    env.restore();
  }
});

test("style-inspector preserves card node & scrollTop on same-target reopen and in-place toggles", () => {
  const env = installEnv();
  try {
    const target = env.doc.createElement("div");
    target.id = "panel";
    env.doc.body.appendChild(target);

    const wb = createStyleInspector(env.root, {
      t: env.t,
      onConfirm() {},
      onCancel() {},
      onToast() {},
    });

    wb.open(target);
    const cardBefore = env.root.querySelector(".rl-card");
    const bodyBefore = env.root.querySelector(".rl-pop-body");
    assert.ok(cardBefore && bodyBefore);

    cardBefore.style.left = "77px";
    cardBefore.style.top = "55px";
    bodyBefore.scrollTop = 140;

    // Reopening the same target must NOT close/remount card or reset scroll/drag position
    wb.open(target);
    assert.equal(env.root.querySelector(".rl-card"), cardBefore, "card DOM node preserved on same-target open");
    assert.equal(cardBefore.style.left, "77px");
    assert.equal(cardBefore.style.top, "55px");
    assert.equal(bodyBefore.scrollTop, 140);

    // Switch to Layout tab (second tab) where Box Model lives, then scroll and toggle Link Margin
    const tabBtns = cardBefore.querySelectorAll('[role="tab"]');
    assert.ok(tabBtns.length >= 2, "style inspector tabs exist");
    tabBtns[1].click();
    assert.equal(bodyBefore.scrollTop, 0, "tab switch resets scrollTop");
    bodyBefore.scrollTop = 140;

    // Toggling link-all-sides button inside Box Model must NOT rebuild body or reset scrollTop
    const firstBoxChildBefore = bodyBefore.children[0];
    const linkBtn = bodyBefore.querySelector('[title="Link all margin sides"]');
    assert.ok(linkBtn, "box-model link button exists");
    linkBtn.click();
    assert.equal(env.root.querySelector(".rl-card"), cardBefore);
    assert.equal(bodyBefore.children[0], firstBoxChildBefore, "body children not torn down on link toggle");
    assert.equal(linkBtn.classList.contains("is-active"), true);
    assert.equal(bodyBefore.scrollTop, 140);

    wb.close(true);
  } finally {
    env.restore();
  }
});

test("dock preserves toolbar buttons, ribbon node, and vpMenu control nodes across pin creation, mode switches, and env toggles", () => {
  const env = installEnv();
  try {
    const store = createStore({ mode: "comment", viewportMenuOpen: false });
    const dock = createDock(env.root, {
      store,
      t: env.t,
      actions: {
        toggleMode: (m) => store.setState({ mode: store.getState().mode === m ? "idle" : m }),
        toggleRuler: () => store.setState({ rulerOn: !store.getState().rulerOn }),
        toggleLedger: () => store.setState({ ledgerOpen: !store.getState().ledgerOpen }),
        toggleEnvMenu: () => store.setState({ viewportMenuOpen: !store.getState().viewportMenuOpen }),
        toggleMoreMenu() {},
        togglePinsHidden: () => store.setState({ pinsHidden: !store.getState().pinsHidden }),
        toggleReferenceOverlay() {},
        toggleMotionInspector() {},
        toggleVisualDiff() {},
        cycleTheme: () => store.updateSettings({ theme: store.getState().settings.theme === "dark" ? "light" : "dark" }),
        setMinimized() {},
        setDock() {},
        exitMode: () => store.setState({ mode: "idle", rulerOn: false }),
        updateEnvSim: (patch) => store.setState({ envSim: { ...store.getState().envSim, ...patch } }),
        resetAllSimulations: () => store.setState({ viewportWidth: null, envSim: { colorScheme: "auto", zoom: 1, textSpacing: false, reducedMotion: false, vision: "none" } }),
        setViewport: (w) => store.setState({ viewportWidth: w }),
        openMotionInspector() {},
        startReproRecording() {},
        stopReproRecording() {},
        cancelReproRecording() {},
        captureInstantReplay() {},
      },
    });

    const dockEl = env.root.querySelector(".rl-dock");
    const dockBtnsBefore = dockEl.querySelectorAll("button");
    const ribbonBefore = env.root.querySelector(".rl-ribbon");
    assert.ok(dockBtnsBefore.length >= 8 && ribbonBefore);

    // Pin creation + baseline addition + mode switch must preserve ALL dock buttons and ribbon node
    store.upsertPin({ id: "p1", index: 1, kind: "comment", comment: "First", selector: "#a" });
    store.upsertBaseline({ id: "b1", selector: "#a", width: 100, height: 40 });
    store.setState({ mode: "adjust" });
    store.setState({ mode: "draw" });
    store.setState({ mode: "audit" });
    store.upsertPin({ id: "p2", index: 2, kind: "comment", comment: "Second", selector: "#b" });

    const dockBtnsAfter = dockEl.querySelectorAll("button");
    assert.equal(dockBtnsAfter.length, dockBtnsBefore.length, "dock button count unchanged");
    for (let i = 0; i < dockBtnsBefore.length; i += 1) {
      assert.equal(dockBtnsAfter[i], dockBtnsBefore[i], `dock button #${i} preserved across pin creation and mode switches`);
    }
    assert.equal(env.root.querySelector(".rl-ribbon"), ribbonBefore, "ribbon node preserved across mode switches");

    // Open States popover (vpMenu) and click Dark, Zoom, Text Spacing, Viewport — inner buttons must stay identical!
    store.setState({ viewportMenuOpen: true });
    const vpMenu = env.root.querySelector(".rl-vp-menu");
    assert.ok(vpMenu);
    const vpBtnsBefore = vpMenu.querySelectorAll("button");
    assert.ok(vpBtnsBefore.length >= 10);
    vpMenu.scrollTop = 64;

    // Click Dark button, then toggle Text Spacing, then async envReflow update
    const darkBtn = vpBtnsBefore.find((b) => b.textContent === "Dark");
    const zoom150Btn = vpBtnsBefore.find((b) => b.textContent === "150%");
    assert.ok(darkBtn && zoom150Btn);
    darkBtn.click();
    zoom150Btn.click();
    store.setState({ envReflow: { horizontalOverflowPx: 0, clippedCount: 0, clipped: [] } });

    const vpBtnsAfter = vpMenu.querySelectorAll("button");
    assert.equal(vpBtnsAfter.length, vpBtnsBefore.length);
    for (let i = 0; i < vpBtnsBefore.length; i += 1) {
      assert.equal(vpBtnsAfter[i], vpBtnsBefore[i], `vpMenu button #${i} DOM node preserved on envSim toggle`);
    }
    assert.equal(darkBtn.classList.contains("is-active"), true);
    assert.equal(zoom150Btn.classList.contains("is-active"), true);
    assert.equal(vpMenu.scrollTop, 64);

    dock.destroy();
  } finally {
    env.restore();
  }
});

test("composer preserves card on same group reopen and toggles Props strip in-place", () => {
  const env = installEnv();
  try {
    const elA = env.doc.createElement("button");
    elA.id = "a";
    elA.textContent = "A";
    const elB = env.doc.createElement("button");
    elB.id = "b";
    elB.textContent = "B";
    env.doc.body.appendChild(elA);
    env.doc.body.appendChild(elB);

    const composer = createComposer(env.root, {
      t: env.t,
      lang: () => "en",
      onSubmit() {},
      onCancel() {},
    });

    // Same group selection reopen preserves card & draft
    composer.open({ groupElements: [elA, elB] });
    const cardBefore = env.root.querySelector(".rl-card");
    const taBefore = env.root.querySelector("textarea");
    assert.ok(cardBefore && taBefore);
    taBefore.value = "Group note draft";
    composer.open({ groupElements: [elA, elB] });
    assert.equal(env.root.querySelector(".rl-card"), cardBefore, "group composer card preserved");
    assert.equal(env.root.querySelector("textarea"), taBefore, "group composer textarea preserved");
    assert.equal(taBefore.value, "Group note draft", "group draft preserved");

    composer.close();
  } finally {
    env.restore();
  }
});

test("pin-ledger reconciles rows by key so existing pin DOM nodes survive pin additions and updates", () => {
  const env = installEnv();
  try {
    const store = createStore({
      ledgerOpen: true,
      pins: [
        { id: "p1", index: 1, kind: "comment", comment: "Original 1", selector: "#a" },
        { id: "p2", index: 2, kind: "comment", comment: "Original 2", selector: "#b" },
      ],
    });

    const ledger = createPinLedger(env.root, {
      store,
      t: env.t,
      actions: {
        jumpToPin() {},
        toggleResolvePin() {},
        deletePin() {},
        highlightElement() {},
        clearHighlight() {},
        openVisualDiff() {},
        closeVisualDiff() {},
        acceptBaseline() {},
        deleteBaseline() {},
      },
    });

    const bodyEl = env.root.querySelector(".rl-drawer-body");
    const [row1Before, row2Before] = env.root.querySelectorAll(".rl-list-item");
    bodyEl.scrollTop = 110;

    // Add pin 3 and update pin 1 comment + resolved status
    store.upsertPin({ id: "p3", index: 3, kind: "comment", comment: "Third", selector: "#c" });
    store.updatePin("p1", { comment: "Edited 1", resolved: true });
    store.upsertBaseline({ id: "b1", pinId: "p1", selector: "#a", width: 80, height: 30 });

    const rowsAfter = env.root.querySelectorAll(".rl-list-item");
    assert.equal(rowsAfter.length, 3);
    assert.equal(rowsAfter[0], row1Before, "pin 1 row DOM node preserved across update & pin add");
    assert.equal(rowsAfter[1], row2Before, "pin 2 row DOM node preserved across pin add");
    assert.equal(row1Before.querySelector(".rl-list-text").textContent, "Edited 1");
    assert.equal(bodyEl.scrollTop, 110, "scrollTop preserved");

    ledger.destroy();
  } finally {
    env.restore();
  }
});

test("pin-inspector preserves active comment edit draft and DOM nodes across background refresh", () => {
  const env = installEnv();
  try {
    const target = env.doc.createElement("div");
    target.id = "card-b";
    env.doc.body.appendChild(target);

    const store = createStore({
      selectedPinId: "p1",
      pins: [{ id: "p1", index: 1, kind: "comment", selector: "#card-b", label: "div#card-b", comment: "Initial note", resolved: false }],
    });

    const inspector = createPinInspector(env.root, {
      store,
      t: env.t,
      actions: {
        toggleSpotlight: (id) => store.setState({ spotlightPinId: store.getState().spotlightPinId === id ? null : id }),
        toggleResolvePin: (id) => store.updatePin(id, { resolved: !store.getState().pins[0].resolved }),
        duplicatePin() {},
        deletePin() {},
        updatePinComment: (id, comment) => store.updatePin(id, { comment }),
        reanchorPin() {},
        highlightElement() {},
        clearHighlight() {},
        pulseElement() {},
        toast() {},
        openStyleWorkbench() {},
        startReproRecording() {},
      },
    });

    inspector.open("p1");
    const bodyEl = env.root.querySelector(".rl-pop-body");
    const editBtn = bodyEl.querySelector('[title="Edit comment"]');
    assert.ok(editBtn);
    editBtn.click();

    const taBefore = bodyEl.querySelector("textarea");
    assert.ok(taBefore);
    taBefore.value = "Unsaved draft in progress";
    bodyEl.scrollTop = 45;

    // Background pin update (e.g., async screenshot arrives or pin resolved) must NOT wipe textarea or draft!
    store.updatePin("p1", { thumb: "data:image/png;base64,AAA", resolved: true });
    inspector.refresh();

    const taAfter = bodyEl.querySelector("textarea");
    assert.equal(taAfter, taBefore, "textarea DOM node preserved during refresh");
    assert.equal(taAfter.value, "Unsaved draft in progress", "unsaved draft preserved during refresh");
    assert.equal(bodyEl.scrollTop, 45);

    inspector.close();
  } finally {
    env.restore();
  }
});

test("audit-drawer reconciles finding cards in-place so untouched cards keep DOM identity when another is resolved", () => {
  const env = installEnv();
  try {
    const f1 = { id: "f1", check: "contrast", severity: "error", label: "button#cta", selector: "#cta", value: "2.1:1" };
    const f2 = { id: "f2", check: "alt", severity: "warn", label: "img.hero", selector: ".hero", value: "missing" };
    const store = createStore({
      mode: "audit",
      auditFindings: [f1, f2],
    });

    const audit = createAuditDrawer(env.root, {
      store,
      t: env.t,
      actions: {
        highlightElement() {},
        clearHighlight() {},
        pulseElement() {},
        previewAuditFix: () => () => {},
        commitAuditFix: async () => {},
        createPinFromAuditFinding: async () => {},
        toast() {},
      },
    });

    audit.render();
    const drawer = env.root.querySelector(".rl-drawer");
    const bodyEl = drawer.querySelector(".rl-drawer-body");
    const tabsEl = drawer.querySelector(".rl-drawer-tabs");
    const rowsBefore = bodyEl.querySelectorAll(".rl-list-item");
    assert.equal(rowsBefore.length, 2);
    const secondCardBefore = rowsBefore[1];
    bodyEl.scrollTop = 65;

    // Resolve f1 -> only f2 remains; f2's exact DOM node, tabsEl, and scrollTop must stay untouched!
    store.setState({ auditFindings: [f2] });
    const rowsAfter = bodyEl.querySelectorAll(".rl-list-item");
    assert.equal(rowsAfter.length, 1);
    assert.equal(rowsAfter[0], secondCardBefore, "untouched audit finding card keeps exact DOM node");
    assert.equal(drawer.querySelector(".rl-drawer-tabs"), tabsEl, "tabs bar DOM node preserved");
    assert.equal(bodyEl.scrollTop, 65, "scrollTop preserved after resolving finding");

    audit.destroy();
  } finally {
    env.restore();
  }
});

test("style-inspector preserves body sections and scrollTop across pseudo-state, px/rem, box-shadow layer, and layout changes", () => {
  const env = installEnv();
  try {
    const target = env.doc.createElement("div");
    target.id = "hero-card";
    env.doc.body.appendChild(target);

    const wb = createStyleInspector(env.root, {
      t: env.t,
      onConfirm() {},
      onCancel() {},
      onToast() {},
    });

    wb.open(target);
    const card = env.root.querySelector(".rl-card");
    const body = card.querySelector(".rl-pop-body");
    const firstSectionBefore = body.children[0];
    assert.ok(firstSectionBefore);
    body.scrollTop = 125;

    // 1. Toggle :hover pseudo-state — must NOT rebuild body or reset scrollTop!
    const hoverBtn = card.querySelectorAll("button").find((b) => b.textContent === ":hover");
    assert.ok(hoverBtn, ":hover button exists");
    hoverBtn.click();
    assert.equal(body.children[0], firstSectionBefore, "body sections preserved on :hover toggle");
    assert.equal(body.scrollTop, 125, "scrollTop preserved on :hover toggle");

    // 2. Toggle px -> rem unit — must NOT rebuild body or reset scrollTop!
    const remBtn = card.querySelectorAll("button").find((b) => b.textContent === "rem");
    assert.ok(remBtn, "rem button exists");
    remBtn.click();
    assert.equal(body.children[0], firstSectionBefore, "body sections preserved on rem toggle");
    assert.equal(body.scrollTop, 125, "scrollTop preserved on rem toggle");

    // 3. Add a Box-Shadow layer — must NOT rebuild body or reset scrollTop!
    const addLayerBtn = body.querySelectorAll("button").find((b) => b.textContent === "+ Layer");
    assert.ok(addLayerBtn, "+ Layer button exists");
    addLayerBtn.click();
    assert.equal(body.children[0], firstSectionBefore, "body sections preserved on box-shadow + Layer");
    assert.equal(body.scrollTop, 125, "scrollTop preserved on box-shadow + Layer");

    // 4. Switch to Layout tab, toggle Flex -> Grid — must NOT tear down Box Model section or reset scrollTop!
    const tabBtns = card.querySelectorAll('[role="tab"]');
    tabBtns[1].click();
    const layoutSectionsBefore = Array.from(body.children);
    assert.ok(layoutSectionsBefore.length >= 2);
    body.scrollTop = 95;

    const gridBtn = body.querySelectorAll("button").find((b) => b.textContent === "Grid");
    assert.ok(gridBtn, "Grid display button exists");
    gridBtn.click();
    assert.equal(body.children[0], layoutSectionsBefore[0], "Layout section wrapper preserved on Grid toggle");
    assert.equal(body.children[1], layoutSectionsBefore[1], "Box Model section preserved on Grid toggle");
    assert.equal(body.scrollTop, 95, "scrollTop preserved on Grid toggle");

    wb.close(true);
  } finally {
    env.restore();
  }
});

