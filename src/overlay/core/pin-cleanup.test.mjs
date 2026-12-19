import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  recordOriginalStyleProp,
  recordOriginalText,
  recordOriginalAttr,
  hasOriginalStateMutations,
  restoreOriginalElementState,
  createPinEffectTracker,
  selectBaselinesForRemovedPins,
} from "./baseline-diff-meta.js";
import { createStore } from "./store.js";
import { createLivePatch } from "./css-engine.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

function makeFakeElement({ styles = {}, attrs = {}, text = "Original" } = {}) {
  const styleMap = new Map();
  for (const [k, v] of Object.entries(styles)) {
    styleMap.set(k, typeof v === "string" ? { value: v, priority: "" } : { value: v.value || "", priority: v.priority || "" });
  }
  const attrMap = new Map(Object.entries(attrs));
  const textNode = { nodeType: 3, nodeValue: text };
  const el = {
    nodeType: 1,
    isConnected: true,
    childNodes: [textNode],
    style: {
      getPropertyValue(prop) {
        return styleMap.get(prop)?.value || "";
      },
      getPropertyPriority(prop) {
        return styleMap.get(prop)?.priority || "";
      },
      setProperty(prop, val, priority = "") {
        styleMap.set(prop, { value: String(val), priority: String(priority || "") });
      },
      removeProperty(prop) {
        const prev = styleMap.get(prop)?.value || "";
        styleMap.delete(prop);
        return prev;
      },
    },
    hasAttribute(name) {
      return attrMap.has(name);
    },
    getAttribute(name) {
      return attrMap.has(name) ? attrMap.get(name) : null;
    },
    setAttribute(name, val) {
      attrMap.set(name, String(val));
    },
    removeAttribute(name) {
      attrMap.delete(name);
    },
    _textNode: textNode,
  };
  return el;
}

test("restoreOriginalElementState restores inline styles (with priority), text, and attrs then clears tracking", () => {
  const el = makeFakeElement({
    styles: { color: { value: "rgb(10, 20, 30)", priority: "important" } },
    attrs: { "aria-label": "Save" },
    text: "Initial",
  });

  recordOriginalStyleProp(el, "color");
  recordOriginalStyleProp(el, "padding-top");
  recordOriginalText(el, el._textNode);
  recordOriginalAttr(el, "aria-label");
  recordOriginalAttr(el, "role");

  el.style.setProperty("color", "rgb(200, 20, 36)", "");
  el.style.setProperty("padding-top", "24px", "important");
  el._textNode.nodeValue = "Updated";
  el.setAttribute("aria-label", "Submit now");
  el.setAttribute("role", "button");

  assert.equal(hasOriginalStateMutations(el), true);
  assert.equal(restoreOriginalElementState(el), true);

  assert.equal(el.style.getPropertyValue("color"), "rgb(10, 20, 30)");
  assert.equal(el.style.getPropertyPriority("color"), "important");
  assert.equal(el.style.getPropertyValue("padding-top"), "");
  assert.equal(el._textNode.nodeValue, "Initial");
  assert.equal(el.getAttribute("aria-label"), "Save");
  assert.equal(el.hasAttribute("role"), false);
  assert.equal(hasOriginalStateMutations(el), false);
  assert.equal(restoreOriginalElementState(el), false);
});

test("createPinEffectTracker reverts single Style Workbench live patch on cancel/send", () => {
  const prevGetCS = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => ({
    getPropertyValue: (p) => (p === "background-color" ? "rgb(255, 255, 255)" : "8px"),
  });
  try {
    const el = makeFakeElement({ styles: { "padding-top": "8px" }, text: "Pay now" });
    const patch = createLivePatch(el);
    patch.set("background-color", "rgb(200, 20, 36)");
    patch.set("padding-top", "24px");
    patch.setText("Checkout");
    const snap = patch.snapshot();

    assert.equal(el.style.getPropertyValue("background-color"), "rgb(200, 20, 36)");
    assert.equal(el.style.getPropertyValue("padding-top"), "24px");
    assert.equal(el._textNode.nodeValue, "Checkout");

    const tracker = createPinEffectTracker();
    tracker.register("pin-1", {
      target: el,
      revert: () => patch.revert(),
      reapply: () => patch.applySnapshot(snap),
    });

    const res = tracker.remove(["pin-1"]);
    assert.equal(res.revertedCount, 1);
    assert.equal(tracker.size(), 0);
    assert.equal(el.style.getPropertyValue("background-color"), "");
    assert.equal(el.style.getPropertyValue("padding-top"), "8px");
    assert.equal(el._textNode.nodeValue, "Pay now");
    assert.equal(hasOriginalStateMutations(el), false);
  } finally {
    globalThis.getComputedStyle = prevGetCS;
  }
});

test("createPinEffectTracker handles stacked pins on same element: partial delete + later cancel leaves zero ghost styles", () => {
  const prevGetCS = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => ({
    getPropertyValue: () => "0px",
  });
  try {
    const el = makeFakeElement({ styles: { margin: "4px" } });

    const p1 = createLivePatch(el);
    p1.set("background-color", "rgb(10, 20, 30)");
    p1.set("padding-top", "12px");
    const s1 = p1.snapshot();

    const p2 = createLivePatch(el);
    p2.set("padding-top", "28px");
    p2.set("border-radius", "16px");
    const s2 = p2.snapshot();

    const tracker = createPinEffectTracker();
    tracker.register("pin-1", { target: el, revert: () => p1.revert(), reapply: () => p1.applySnapshot(s1) });
    tracker.register("pin-2", { target: el, revert: () => p2.revert(), reapply: () => p2.applySnapshot(s2) });

    // Remove only pin-1: pin-2 must stay applied cleanly, pin-1's exclusive property must be gone
    const r1 = tracker.remove(["pin-1"]);
    assert.equal(r1.revertedCount, 1);
    assert.equal(tracker.size(), 1);
    assert.equal(el.style.getPropertyValue("background-color"), "");
    assert.equal(el.style.getPropertyValue("padding-top"), "28px");
    assert.equal(el.style.getPropertyValue("border-radius"), "16px");

    // Later send/cancel pin-2: element must return completely to original pre-Redline state (0 ghost styles)
    const r2 = tracker.remove(["pin-2"]);
    assert.equal(r2.revertedCount, 1);
    assert.equal(tracker.size(), 0);
    assert.equal(el.style.getPropertyValue("background-color"), "");
    assert.equal(el.style.getPropertyValue("padding-top"), "");
    assert.equal(el.style.getPropertyValue("border-radius"), "");
    assert.equal(el.style.getPropertyValue("margin"), "4px");
    assert.equal(hasOriginalStateMutations(el), false);
  } finally {
    globalThis.getComputedStyle = prevGetCS;
  }
});

test("createPinEffectTracker partial removal across multiple elements only reverts removed pins and supports Undo restore", () => {
  const elA = makeFakeElement();
  const elB = makeFakeElement();
  recordOriginalStyleProp(elA, "color");
  recordOriginalStyleProp(elB, "opacity");

  const applyA = () => elA.style.setProperty("color", "red");
  const revertA = () => elA.style.removeProperty("color");
  const applyB = () => elB.style.setProperty("opacity", "0.5");
  const revertB = () => elB.style.removeProperty("opacity");

  applyA();
  applyB();

  const tracker = createPinEffectTracker();
  tracker.register("pin-a", { target: elA, revert: revertA, reapply: applyA });
  tracker.register("pin-b", { target: elB, revert: revertB, reapply: applyB });

  const { removed } = tracker.remove(["pin-a"]);
  assert.equal(removed.length, 1);
  assert.equal(elA.style.getPropertyValue("color"), "");
  assert.equal(elB.style.getPropertyValue("opacity"), "0.5");

  // Undo restores pin-a
  assert.equal(tracker.restore(removed[0]), true);
  assert.equal(elA.style.getPropertyValue("color"), "red");
  assert.equal(tracker.size(), 2);

  // Clear all (e.g. send/cancel entire card)
  tracker.clear();
  assert.equal(tracker.size(), 0);
  assert.equal(elA.style.getPropertyValue("color"), "");
  assert.equal(elB.style.getPropertyValue("opacity"), "");
});

test("selectBaselinesForRemovedPins removes owned baselines, rebinds shared selector to surviving pin, and keeps unrelated baselines", () => {
  const baselines = [
    { id: "b1", pinId: "pin-1", selector: "#card-a" },
    { id: "b2", pinId: "pin-2", selector: "#card-b" },
    { id: "b3", pinId: "pin-3", selector: "#card-c" },
    { id: "b4", pinId: "", selector: "#manual-other" },
  ];

  // Removing pin-1 (no survivor on #card-a) and pin-2 (pin-2b survives on #card-b)
  const { toRemove, toRebind } = selectBaselinesForRemovedPins(
    baselines,
    [
      { id: "pin-1", selector: "#card-a" },
      { id: "pin-2", selector: "#card-b" },
    ],
    [
      { id: "pin-2b", index: 4, selector: "#card-b" },
      { id: "pin-3", index: 3, selector: "#card-c" },
    ]
  );

  assert.deepEqual(
    toRemove.map((b) => b.id),
    ["b1"]
  );
  assert.deepEqual(
    toRebind.map((r) => ({ id: r.baseline.id, pinId: r.pinId, pinIndex: r.pinIndex })),
    [{ id: "b2", pinId: "pin-2b", pinIndex: 4 }]
  );
});

test("store.removeBaseline clears activeDiffId when removing by baseline.id OR by pinId", () => {
  const store = createStore();
  store.upsertBaseline({ id: "base-1", pinId: "pin-1", selector: "#hero", dataUrl: "data:image/png;base64,AA==" });
  store.upsertBaseline({ id: "base-2", pinId: "pin-2", selector: "#cta", dataUrl: "data:image/png;base64,BB==" });
  store.setState({ activeDiffId: "base-1" });

  // Remove by pinId instead of baseline id
  store.removeBaseline("pin-1");
  assert.equal(store.getState().baselines.length, 1);
  assert.equal(store.getState().baselines[0].id, "base-2");
  assert.equal(store.getState().activeDiffId, null);
});

test("built overlay and client include instant cancel/send cleanup wiring", () => {
  const overlaySrc = fs.readFileSync(path.join(ROOT, "lib/overlay.js"), "utf8");
  const clientSrc = fs.readFileSync(path.join(ROOT, "lib/client.js"), "utf8");

  assert.match(overlaySrc, /pins\.cleared/, "overlay handles pins.cleared message");
  assert.match(overlaySrc, /pins\.sync/, "overlay handles pins.sync message");
  assert.match(overlaySrc, /createPinEffectTracker/, "overlay bundles pin effect tracker");
  assert.match(overlaySrc, /selectBaselinesForRemovedPins/, "overlay bundles baseline reconciliation");
  assert.match(clientSrc, /notifyWebviewsPins/, "client notifies webviews on cancel/send/delete");
  assert.match(clientSrc, /pins\.cleared/, "client posts pins.cleared message");
  assert.match(clientSrc, /pins\.sync/, "client posts pins.sync message");
});
