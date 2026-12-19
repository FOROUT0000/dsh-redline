import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { parseHotkey, normalizeEventKey, hotkeyMatches, formatHotkey, isEditableEventTarget } from "./hotkeys.js";
import { SUPPORTED_LANGUAGES, resolveUiLanguage, dictateLocale, interpolate, createTranslator } from "./i18n.js";
import { escapeIdent, cssPath, OVERLAY_HOST_ID } from "./dom.js";
import {
  roundPx,
  placePopover,
  measureBetween,
  toSpacing,
  snapAngle,
  clusterEdgePins,
  computeDockRect,
  pickBestDock,
  stepDockTilt,
} from "./geometry.js";
import {
  parseColor,
  hexOf,
  contrastRatio,
  proposeContrastFix,
  proposeTargetSizeFix,
  proposeOverflowFix,
  applyAuditFixLive,
  deriveAltText,
  imageFormatHint,
  imageScaleNote,
  groupAuditFindings,
} from "./color-a11y.js";
import {
  parseNumeric,
  formatNumeric,
  pxToRem,
  remToPx,
  isSafeCssValue,
  cssPasteEntries,
  parseSimpleShadow,
  serializeSimpleShadow,
  parseSimpleTransform,
  serializeSimpleTransform,
  buildCssPatch,
  createHistoryStack,
} from "./css-engine.js";
import {
  SHAPE_DEFS,
  DRAW_COLORS,
  DRAW_WIDTHS,
  itemBBox,
  itemHandles,
  hitTestHandle,
  hitTestDraw,
  moveDrawItem,
  applyResize,
  createDrawDocument,
  shouldShowDrawCanvas,
  clientToPagePoint,
} from "./draw-engine.js";
import { capturePresetOf, shrinkScale, bufferToBase64, raceWithTimeout } from "./capture.js";
import {
  normalizeViewportPresets,
  normalizeToolbarDock,
  normalizeDrawDock,
  normalizeTheme,
  isOverlaySuspended,
  hasPreloadedSettings,
  normalizeSettingsPatch,
  settingsEqual,
  createStore,
} from "./store.js";
import {
  HYPERFRAMES_FPS,
  EASING,
  hfInterpolate,
  hfSpring,
  PROMO_SCENES,
  PROMO_DURATION_FRAMES,
  TOUR_CHAPTERS,
  resolveScene,
  formatTimecode,
} from "./hyperframes.js";
import { createFrameScheduler } from "./raf.js";

test("hotkeys: parse, match, format, and editable target detection", () => {
  const parsed = parseHotkey("Ctrl+Shift+K");
  assert.deepEqual(parsed.modifiers, ["ctrl", "shift"]);
  assert.equal(parsed.key, "k");

  assert.equal(normalizeEventKey({ key: "C", code: "KeyC" }, true), "c");
  assert.equal(hotkeyMatches({ key: "C", ctrlKey: false, shiftKey: false, altKey: false, metaKey: false }, "c"), true);
  assert.equal(hotkeyMatches({ key: "c", ctrlKey: true, shiftKey: false, altKey: false, metaKey: false }, "c"), false);
  assert.equal(formatHotkey("Ctrl+k"), "Ctrl+K");
  assert.equal(formatHotkey("Escape", "Esc"), "ESC");
  assert.equal(isEditableEventTarget({ target: { tagName: "TEXTAREA" } }), true);
  assert.equal(isEditableEventTarget({ target: { tagName: "DIV", isContentEditable: false } }), false);
});

test("i18n: 8-language resolution, interpolation, locale parity, and translator switching", () => {
  assert.deepEqual(SUPPORTED_LANGUAGES, ["en", "pt", "es", "fr", "de", "ja", "zh", "ru"]);
  assert.equal(resolveUiLanguage("pt-BR"), "pt");
  assert.equal(resolveUiLanguage("es-MX"), "es");
  assert.equal(resolveUiLanguage("fr-CA"), "fr");
  assert.equal(resolveUiLanguage("de-AT"), "de");
  assert.equal(resolveUiLanguage("ja-JP"), "ja");
  assert.equal(resolveUiLanguage("zh-CN"), "zh");
  assert.equal(resolveUiLanguage("auto", "ru-RU"), "ru");
  assert.equal(resolveUiLanguage("auto", "fr-FR"), "fr");
  assert.equal(resolveUiLanguage("auto", "ko-KR"), "en");
  assert.equal(dictateLocale("pt"), "pt-BR");
  assert.equal(dictateLocale("es"), "es-ES");
  assert.equal(dictateLocale("fr"), "fr-FR");
  assert.equal(dictateLocale("de"), "de-DE");
  assert.equal(dictateLocale("ja"), "ja-JP");
  assert.equal(interpolate("Found {n} issues in {area}", { n: 3, area: "header" }), "Found 3 issues in header");

  const t = createTranslator({ en: { hello: "Hello {name}" }, pt: { hello: "Olá {name}" }, ja: { hello: "こんにちは {name}" } }, "en");
  assert.equal(t("hello", { name: "Ada" }), "Hello Ada");
  t.setLang("pt");
  assert.equal(t.getLang(), "pt");
  assert.equal(t("hello", { name: "Ada" }), "Olá Ada");
  t.setLang("ja");
  assert.equal(t("hello", { name: "Ada" }), "こんにちは Ada");

  // Verify all 8 shipped locale JSON files have 100% key and placeholder parity with en.json
  const localeDir = path.resolve(import.meta.dirname, "../../../locale");
  const localeFiles = ["en.json", "pt-BR.json", "es.json", "fr.json", "de.json", "ja.json", "zh-CN.json", "ru.json"];
  const enBundle = JSON.parse(fs.readFileSync(path.join(localeDir, "en.json"), "utf8"));
  const enKeys = Object.keys(enBundle).sort();
  for (const file of localeFiles) {
    const bundle = JSON.parse(fs.readFileSync(path.join(localeDir, file), "utf8"));
    assert.deepEqual(Object.keys(bundle).sort(), enKeys, `Key mismatch in ${file}`);
    for (const key of enKeys) {
      if (typeof enBundle[key] !== "string") continue;
      const expectedPh = [...enBundle[key].matchAll(/\{[a-zA-Z0-9_]+\}/g)].map((m) => m[0]).sort();
      const actualPh = [...String(bundle[key]).matchAll(/\{[a-zA-Z0-9_]+\}/g)].map((m) => m[0]).sort();
      assert.deepEqual(actualPh, expectedPh, `Placeholder mismatch for ${file}:${key}`);
    }
  }
});

test("dom: identifier escaping and host constant", () => {
  assert.equal(OVERLAY_HOST_ID, "dsh-redline-host");
  assert.equal(escapeIdent("btn-primary"), "btn-primary");
  assert.ok(escapeIdent("123:weird").includes("\\"));
});

test("geometry: popover placement, spacing measurement, angle snap, edge clusters", () => {
  assert.equal(roundPx(12.6), 13);
  const pos = placePopover(
    { left: 100, top: 100, right: 200, bottom: 150, width: 100, height: 50 },
    { width: 300, height: 200 },
    { width: 1200, height: 800 }
  );
  assert.ok(pos.left >= 8 && pos.left + 300 <= 1200);
  assert.ok(pos.top >= 8 && pos.top + 200 <= 800);

  const segs = measureBetween(
    { left: 100, top: 100, right: 200, bottom: 160, width: 100, height: 60 },
    { left: 240, top: 100, right: 340, bottom: 160, width: 100, height: 60 }
  );
  assert.ok(segs.some((s) => s.axis === "h" && s.distance === 40));
  const sp = toSpacing(segs, { label: "card", selector: ".card" });
  assert.equal(sp.right, 40);

  const snapped = snapAngle({ x: 0, y: 0 }, { x: 100, y: 8 });
  assert.equal(Math.round(snapped.y), 0);

  const clusters = clusterEdgePins(
    [
      { pin: { id: "a" }, x: 200, y: -50 },
      { pin: { id: "b" }, x: 215, y: -80 },
      { pin: { id: "c" }, x: 1500, y: 300 },
    ],
    { width: 1200, height: 800 }
  );
  assert.equal(clusters.length, 2);

  const topRight = computeDockRect("top-right", { width: 520, height: 48 }, { width: 1440, height: 900 }, 16);
  assert.equal(topRight.top, 16);
  assert.equal(topRight.left, 1440 - 520 - 16);
  assert.equal(topRight.width, 520);

  const clampedNarrow = computeDockRect("bottom-center", { width: 640, height: 48 }, { width: 390, height: 844 }, 16);
  assert.equal(clampedNarrow.width, 358);
  assert.equal(clampedNarrow.left, 16);

  const snapTopLeft = pickBestDock({ x: 180, y: 50 }, { width: 500, height: 48 }, { width: 1440, height: 900 }, "bottom-center");
  assert.equal(snapTopLeft.dock, "top-left");
  assert.ok(snapTopLeft.magnetStrength > 0.5);

  const snapBottomRight = pickBestDock({ x: 1260, y: 850 }, { width: 500, height: 48 }, { width: 1440, height: 900 }, "top-center");
  assert.equal(snapBottomRight.dock, "bottom-right");
  assert.ok(snapBottomRight.magnetStrength > 0.5);

  // Hysteresis prevents flicker at exact midpoint between top-center and bottom-center
  const midSnap = pickBestDock({ x: 720, y: 450 }, { width: 500, height: 48 }, { width: 1440, height: 900 }, "top-center");
  assert.equal(midSnap.dock, "top-center");
});

test("color-a11y: color parsing, contrast ratio, WCAG auto-fix, image helpers", () => {
  const dark = parseColor("#111216");
  const white = parseColor("rgb(255, 255, 255)");
  assert.equal(hexOf(parseColor("rgb(240, 77, 58)")), "#f04d3a");
  assert.ok(contrastRatio(dark, white) > 15);

  const fix = proposeContrastFix("#b8bcc4", "#ffffff", 4.5);
  assert.ok(fix && fix.after);
  assert.ok(contrastRatio(fix.after, "#ffffff") >= 4.5);

  assert.equal(deriveAltText({ src: "https://example.com/assets/hero-checkout-banner.webp" }), "Hero checkout banner");
  assert.equal(imageFormatHint("https://example.com/photo.avif?w=800"), "AVIF");
  assert.equal(imageScaleNote({ w: 2400, h: 1200 }, { w: 400, h: 200 }).kind, "downscaled");

  const grouped = groupAuditFindings([
    { check: "contrast" },
    { check: "alt" },
    { check: "contrast" },
  ]);
  assert.equal(grouped[0].check, "contrast");
  assert.equal(grouped[0].count, 2);
  assert.equal(grouped[1].check, "alt");
  assert.equal(grouped[1].count, 1);

  const targetFix = proposeTargetSizeFix({ width: 24, height: 24 }, "inline");
  assert.equal(targetFix.css["min-width"], "40px");
  assert.equal(targetFix.css["min-height"], "40px");
  assert.equal(targetFix.css.display, "inline-flex");

  const overflowFix = proposeOverflowFix(42, 480, 390);
  assert.equal(overflowFix.css["max-width"], "100%");
  assert.equal(overflowFix.css["overflow-x"], "auto");

  // Live DOM apply + revert verification
  const styleStore = new Map();
  const attrStore = new Map();
  const mockEl = {
    style: {
      getPropertyValue: (p) => styleStore.get(p)?.val || "",
      getPropertyPriority: (p) => styleStore.get(p)?.prio || "",
      setProperty: (p, val, prio) => styleStore.set(p, { val, prio }),
      removeProperty: (p) => styleStore.delete(p),
    },
    hasAttribute: (k) => attrStore.has(k),
    getAttribute: (k) => (attrStore.has(k) ? attrStore.get(k) : null),
    setAttribute: (k, v) => attrStore.set(k, v),
    removeAttribute: (k) => attrStore.delete(k),
  };
  const liveCss = applyAuditFixLive(mockEl, targetFix, () => ({ getPropertyValue: () => "24px" }));
  assert.equal(styleStore.get("min-width").val, "40px");
  assert.equal(styleStore.get("min-width").prio, "important");
  assert.equal(liveCss.edits["min-height"], "40px");
  liveCss.revert();
  assert.equal(styleStore.has("min-width"), false);
  assert.equal(styleStore.has("min-height"), false);

  const liveAlt = applyAuditFixLive(mockEl, { prop: "alt", before: "(missing)", after: "Hero banner", attr: { name: "alt", value: "Hero banner" } });
  assert.equal(attrStore.get("alt"), "Hero banner");
  assert.equal(liveAlt.changes[0].prop, "[alt]");
  liveAlt.revert();
  assert.equal(attrStore.has("alt"), false);
});

test("css-engine: numeric units, safe paste expansion, shadow/transform, patches, history", () => {
  assert.deepEqual(parseNumeric("24px"), { num: 24, unit: "px" });
  assert.equal(formatNumeric(1.5, "rem"), "1.5rem");
  assert.equal(pxToRem(24, 16), 1.5);
  assert.equal(remToPx(1.5, 16), 24);

  assert.equal(isSafeCssValue("16px"), true);
  assert.equal(isSafeCssValue("url(javascript:alert(1))"), false);

  const pasted = cssPasteEntries("padding: 10px 20px; border-radius: 12px; color: #fff;");
  const map = Object.fromEntries(pasted.map((e) => [e.prop, e.value]));
  assert.equal(map["padding-top"], "10px");
  assert.equal(map["padding-right"], "20px");
  assert.equal(map["border-radius"], "12px");

  const sh = parseSimpleShadow("0px 12px 28px -4px rgba(0, 0, 0, 0.35)");
  assert.equal(sh.y, 12);
  assert.equal(sh.blur, 28);
  assert.ok(serializeSimpleShadow(sh).includes("28px"));

  const tr = parseSimpleTransform("translate(10px, -4px) rotate(15deg) scale(1.1)");
  assert.deepEqual(tr, { tx: 10, ty: -4, rotate: 15, scale: 1.1 });
  assert.ok(serializeSimpleTransform(tr).includes("rotate(15deg)"));

  const patchFromChanges = buildCssPatch({
    selector: "#cta",
    changes: [{ prop: "color", before: "#000", after: "#fff" }],
  });
  assert.ok(patchFromChanges.includes("#cta") && patchFromChanges.includes("color: #fff;"));

  const patchFromEdits = buildCssPatch({ selector: ".card", edits: { "border-radius": "16px" } });
  assert.ok(patchFromEdits.includes("border-radius: 16px;"));

  const hist = createHistoryStack({ a: 1 });
  hist.push({ a: 2 });
  hist.push({ a: 3 });
  assert.deepEqual(hist.undo(), { a: 2 });
  assert.deepEqual(hist.redo(), { a: 3 });
});

test("draw-engine: grouped shapes, 8-point rect handles, 3-point curved arrow handles, and undo/redo", () => {
  assert.deepEqual(
    SHAPE_DEFS.map((s) => s.id),
    ["line", "arrow", "stepArrow", "rect", "ellipse", "step"]
  );
  assert.equal(DRAW_COLORS.length, 6);
  assert.equal(DRAW_WIDTHS.length, 3);

  const doc = createDrawDocument();
  const rect = doc.add({ type: "rect", x: 10, y: 20, w: 100, h: 60, color: "#e11d2e", width: 3 });
  assert.deepEqual(itemBBox(rect), { x: 10, y: 20, w: 100, h: 60 });
  assert.deepEqual(
    itemHandles(rect).map((h) => h.id),
    ["nw", "ne", "se", "sw", "n", "s", "w", "e"]
  );
  assert.equal(hitTestHandle(rect, 110, 80), "se");
  assert.equal(hitTestHandle(rect, 60, 20), "n");
  assert.equal(hitTestDraw(doc.getItems(), 10, 40), 0);

  const moved = moveDrawItem(rect, 15, -5);
  assert.equal(moved.x, 25);
  assert.equal(moved.y, 15);

  const resized = applyResize(rect, "se", 160, 100);
  assert.equal(resized.w, 150);
  assert.equal(resized.h, 80);

  const edgeResized = applyResize(rect, "e", 140, 50);
  assert.equal(edgeResized.w, 130);
  assert.equal(edgeResized.h, 60);

  // 3-point adjustable curve on arrow (p1, mid, p2)
  const arrow = doc.add({ type: "arrow", x1: 100, y1: 200, x2: 300, y2: 200, color: "#e11d2e", width: 3 });
  const straightHandles = itemHandles(arrow);
  assert.deepEqual(
    straightHandles.map((h) => h.id),
    ["p1", "mid", "p2"]
  );
  assert.deepEqual(straightHandles[1], { id: "mid", x: 200, y: 200 });
  assert.equal(hitTestHandle(arrow, 200, 200), "mid");

  // Dragging mid bends the quadratic Bezier so the curve passes through (200, 120)
  const curved = applyResize(arrow, "mid", 200, 120);
  assert.equal(curved.curved, true);
  assert.equal(curved.cx, 200);
  assert.equal(curved.cy, 40);
  const curvedHandles = itemHandles(curved);
  assert.deepEqual(curvedHandles[1], { id: "mid", x: 200, y: 120 });
  assert.equal(hitTestDraw([curved], 200, 120), 0);

  const movedCurve = moveDrawItem(curved, 10, -15);
  assert.equal(movedCurve.cx, 210);
  assert.equal(movedCurve.cy, 25);

  // Direct on-canvas text item (top-left baseline, hit test, move handle)
  const label = doc.add({ type: "text", x: 120, y: 80, text: "Check CTA", color: "#e11d2e", width: 4 });
  const labelBox = itemBBox(label);
  assert.equal(labelBox.x, 120);
  assert.equal(labelBox.y, 80);
  assert.ok(labelBox.w >= 40 && labelBox.h >= 18);
  assert.equal(hitTestDraw([label], 135, 88), 0);
  assert.deepEqual(
    itemHandles(label).map((h) => h.id),
    ["move"]
  );

  assert.equal(doc.nextStepNumber(), 1);
  doc.add({ type: "step", x: 50, y: 50, step: 1 });
  assert.equal(doc.nextStepNumber(), 2);
  assert.equal(doc.undo(), true);
  assert.equal(doc.getItems().length, 3);
  assert.equal(doc.redo(), true);
  assert.equal(doc.getItems().length, 4);

  // Persistent canvas visibility after exiting Draw mode
  assert.equal(shouldShowDrawCanvas({ active: true, itemCount: 0, pinsHidden: false, minimized: false }), true);
  assert.equal(shouldShowDrawCanvas({ active: false, itemCount: 0, pinsHidden: false, minimized: false }), false);
  assert.equal(shouldShowDrawCanvas({ active: false, itemCount: 2, pinsHidden: false, minimized: false }), true);
  assert.equal(shouldShowDrawCanvas({ active: false, itemCount: 2, pinsHidden: true, minimized: false }), false);
  assert.equal(shouldShowDrawCanvas({ active: true, itemCount: 2, pinsHidden: true, minimized: false }), true);
  assert.equal(shouldShowDrawCanvas({ active: true, itemCount: 2, pinsHidden: false, minimized: true }), false);
  assert.equal(shouldShowDrawCanvas({ active: false, itemCount: 2, pinsHidden: false, minimized: true }), false);

  // Page-anchored scroll coordinate conversion
  assert.deepEqual(clientToPagePoint(120, 85, 0, 340), { x: 120, y: 425 });
  assert.deepEqual(clientToPagePoint(40, 60, 25, 0), { x: 65, y: 60 });
});

test("capture: presets, shrink scaling, base64, and timeout race", async () => {
  assert.equal(capturePresetOf("crisp").scale, 2);
  assert.equal(shrinkScale(2000, 1000, 1000), 0.5);
  assert.equal(bufferToBase64(new Uint8Array([72, 105])), "SGk=");

  const ok = await raceWithTimeout(Promise.resolve(42), 200);
  assert.deepEqual(ok, { status: "ok", value: 42 });

  const timedOut = await raceWithTimeout(new Promise(() => {}), 20);
  assert.equal(timedOut.status, "timeout");
});

test("store: normalization, magnetic docks, ledger state, and undoable pin operations", () => {
  assert.deepEqual(normalizeViewportPresets([1280, 390, 9999, 390]), [390, 1280]);
  assert.equal(normalizeToolbarDock("top-right"), "top-right");
  assert.equal(normalizeToolbarDock("dock-top-left"), "top-left");
  assert.equal(normalizeToolbarDock("invalid"), "bottom-center");
  assert.equal(normalizeDrawDock("dock-bottom-right"), "bottom-right");
  assert.equal(normalizeDrawDock("left"), "top-left");
  assert.equal(normalizeDrawDock("top"), "top-center");
  assert.equal(normalizeDrawDock("right"), "top-right");
  assert.equal(normalizeDrawDock("bottom"), "bottom-center");
  assert.equal(normalizeDrawDock("invalid"), "top-center");
  assert.equal(normalizeTheme("high-contrast"), "hc");
  assert.equal(isOverlaySuspended({ minimized: true }), true);

  const store = createStore();
  assert.equal(store.getState().ledgerOpen, false);
  store.upsertPin({ id: "p1", index: 1, comment: "Fix spacing" });
  assert.equal(store.getState().pins.length, 1);

  const removed = store.removePin("p1");
  assert.equal(store.getState().pins.length, 0);
  store.restorePin(removed.pin, removed.index);
  assert.equal(store.getState().pins.length, 1);

  // Preloaded settings detection, equality, and hideToolbar initial boot state
  assert.equal(hasPreloadedSettings(null), false);
  assert.equal(hasPreloadedSettings({}), false);
  assert.equal(hasPreloadedSettings({ settings: {} }), false);
  assert.equal(hasPreloadedSettings({ settings: { toolbarDock: "dock-top-right" } }), true);

  const preloadedStore = createStore({
    settings: { toolbarDock: "dock-top-right", drawDock: "dock-bottom-left", lang: "pt", hideToolbar: true },
  });
  assert.equal(preloadedStore.getState().settings.dock, "top-right");
  assert.equal(preloadedStore.getState().settings.drawDock, "bottom-left");
  assert.equal(preloadedStore.getState().settings.lang, "pt");
  assert.equal(preloadedStore.getState().settings.hideToolbar, true);
  assert.equal(preloadedStore.getState().minimized, true);

  const samePatch = normalizeSettingsPatch(preloadedStore.getState().settings, {
    toolbarDock: "dock-top-right",
    drawDock: "dock-bottom-left",
    lang: "pt",
    hideToolbar: true,
  });
  assert.equal(settingsEqual(preloadedStore.getState().settings, samePatch), true);
  const diffLang = normalizeSettingsPatch(preloadedStore.getState().settings, { lang: "ja" });
  assert.equal(settingsEqual(preloadedStore.getState().settings, diffLang), false);

  // updatePin patches existing pin in place and NEVER resurrects a removed pin as a partial ghost pin
  const updated = store.updatePin("p1", { screenshot: "data:image/jpeg;base64,AAA" });
  assert.ok(updated && updated.id === "p1" && updated.comment === "Fix spacing");
  assert.equal(updated.screenshot, "data:image/jpeg;base64,AAA");
  store.removePin("p1");
  const ghostAttempt = store.updatePin("p1", { screenshot: "data:image/jpeg;base64,BBB" });
  assert.equal(ghostAttempt, null);
  assert.equal(store.getState().pins.length, 0);
});

test("dom: cssPath produces a unique selector even in deep >7-level trees without IDs", () => {
  // Build a 10-level nested synthetic DOM tree with duplicate siblings at leaf
  const nodes = [];
  const makeNode = (tagName, parent = null) => {
    const node = {
      nodeType: 1,
      tagName: tagName.toUpperCase(),
      id: "",
      classList: [],
      parentElement: parent,
      children: [],
      getAttribute() { return null; },
    };
    if (parent) parent.children.push(node);
    nodes.push(node);
    return node;
  };

  const body = makeNode("body", null);
  let cur = body;
  for (let depth = 0; depth < 9; depth += 1) {
    makeNode("div", cur); // decoy sibling so simple tag path is ambiguous
    cur = makeNode("div", cur);
  }
  const decoyBtn = makeNode("button", cur);
  const targetBtn = makeNode("button", cur);

  const matchSelector = (sel) => {
    const parts = sel.split(" > ").map((p) => p.trim());
    return nodes.filter((el) => {
      let ptr = el;
      for (let i = parts.length - 1; i >= 0; i -= 1) {
        if (!ptr) return false;
        const m = /^([a-z0-9]+)(?::nth-(?:of-type|child)\((\d+)\))?$/i.exec(parts[i]);
        if (!m) return false;
        const wantTag = m[1].toUpperCase();
        if (ptr.tagName !== wantTag) return false;
        if (m[2]) {
          const wantIdx = Number(m[2]);
          const siblings = ptr.parentElement ? ptr.parentElement.children : [ptr];
          const isOfType = parts[i].includes(":nth-of-type(");
          const list = isOfType ? siblings.filter((s) => s.tagName === ptr.tagName) : siblings;
          if (list.indexOf(ptr) + 1 !== wantIdx) return false;
        }
        ptr = ptr.parentElement;
      }
      return true;
    });
  };

  const root = {
    body,
    querySelectorAll: (sel) => matchSelector(sel),
  };
  const prevDoc = globalThis.document;
  globalThis.document = root;
  try {
    const selector = cssPath(targetBtn, root);
    assert.ok(selector.length > 0);
    const hits = root.querySelectorAll(selector);
    assert.equal(hits.length, 1, `selector "${selector}" must uniquely match targetBtn`);
    assert.equal(hits[0], targetBtn);
    assert.notEqual(hits[0], decoyBtn);
  } finally {
    globalThis.document = prevDoc;
  }
});

test("dom: cssPath uses previousElementSibling/nextElementSibling without touching parent.children and gates querySelectorAll on plausible candidates", () => {
  // Build linked DOM nodes where accessing parent.children throws if sibling links are present
  const nodes = [];
  let childrenAccessCount = 0;
  const makeLinkedNode = (tagName, parent = null, { id = "", classes = [] } = {}) => {
    const childList = [];
    const node = {
      nodeType: 1,
      tagName: tagName.toUpperCase(),
      id,
      classList: classes,
      parentElement: parent,
      previousElementSibling: null,
      nextElementSibling: null,
      _childList: childList,
      get children() {
        childrenAccessCount += 1;
        throw new Error("cssPath must use previousElementSibling/nextElementSibling instead of parent.children");
      },
      getAttribute(name) {
        if (name === "id") return id || null;
        return null;
      },
    };
    if (parent) {
      const prev = parent._childList[parent._childList.length - 1] || null;
      if (prev) {
        prev.nextElementSibling = node;
        node.previousElementSibling = prev;
      }
      parent._childList.push(node);
    }
    nodes.push(node);
    return node;
  };

  const matchSelector = (sel) => {
    const parts = sel.split(" > ").map((p) => p.trim());
    return nodes.filter((el) => {
      let ptr = el;
      for (let i = parts.length - 1; i >= 0; i -= 1) {
        if (!ptr) return false;
        const part = parts[i];
        if (part.startsWith("#")) {
          if (ptr.id !== part.slice(1)) return false;
          ptr = ptr.parentElement;
          continue;
        }
        const m = /^([a-z0-9]+)((?:\.[a-z0-9_-]+)*)(?::nth-(?:of-type|child)\((\d+)\))?$/i.exec(part);
        if (!m) return false;
        if (ptr.tagName !== m[1].toUpperCase()) return false;
        if (m[2]) {
          const wantClasses = m[2].slice(1).split(".");
          for (const cls of wantClasses) {
            if (!ptr.classList.includes(cls)) return false;
          }
        }
        if (m[3]) {
          const wantIdx = Number(m[3]);
          const siblings = ptr.parentElement ? ptr.parentElement._childList : [ptr];
          const isOfType = part.includes(":nth-of-type(");
          const list = isOfType ? siblings.filter((s) => s.tagName === ptr.tagName) : siblings;
          if (list.indexOf(ptr) + 1 !== wantIdx) return false;
        }
        ptr = ptr.parentElement;
      }
      return true;
    });
  };

  const body = makeLinkedNode("body", null);

  // Branch A: #checkout > div > div > span (semantic #id ancestor 3 levels up)
  const checkout = makeLinkedNode("section", body, { id: "checkout" });
  const cWrap1 = makeLinkedNode("div", checkout);
  const cWrap2 = makeLinkedNode("div", cWrap1);
  const cSpan = makeLinkedNode("span", cWrap2);

  // Branch B: section.hero > div > button (semantic class ancestor 2 levels up)
  const hero = makeLinkedNode("section", body, { classes: ["hero"] });
  const hWrap = makeLinkedNode("div", hero);
  makeLinkedNode("button", hWrap);
  const heroBtn = makeLinkedNode("button", hWrap);

  // Branch C: 10-level deep classless div soup with duplicate siblings at every level
  let cur = body;
  for (let depth = 0; depth < 9; depth += 1) {
    makeLinkedNode("div", cur);
    cur = makeLinkedNode("div", cur);
  }
  makeLinkedNode("button", cur);
  const deepBtn = makeLinkedNode("button", cur);

  // Branch D: 18-level deep classless tree to exercise the :nth-child fallback with sibling links
  let deep2 = body;
  for (let depth = 0; depth < 17; depth += 1) {
    makeLinkedNode("div", deep2);
    deep2 = makeLinkedNode("div", deep2);
  }
  makeLinkedNode("span", deep2);
  const fallbackSpan = makeLinkedNode("span", deep2);

  const queries = [];
  const root = {
    body,
    querySelectorAll(sel) {
      queries.push(sel);
      return matchSelector(sel);
    },
  };

  // 1) Ancestor #id reached without querying bare "span" or "div > span"
  queries.length = 0;
  const selA = cssPath(cSpan, root);
  assert.equal(selA, "#checkout > div > div > span");
  assert.deepEqual(queries, ["#checkout > div > div > span"], "must not query implausible bare tags before reaching #id anchor");

  // 2) Semantic class ancestor reached without querying bare "button:nth-of-type(2)" or "div > button:nth-of-type(2)"
  queries.length = 0;
  const selB = cssPath(heroBtn, root);
  assert.equal(selB, "section.hero:nth-of-type(2) > div > button:nth-of-type(2)");
  assert.equal(queries.length, 1, `expected 1 querySelectorAll call when semantic class anchors path, got ${JSON.stringify(queries)}`);

  // 3) 10-level classless tree runs <= 4 queries instead of 10+ and remains unique
  queries.length = 0;
  const selC = cssPath(deepBtn, root);
  assert.ok(queries.length <= 4, `expected <= 4 querySelectorAll calls on 10-level classless tree, got ${queries.length}: ${JSON.stringify(queries)}`);
  const hitsC = matchSelector(selC);
  assert.equal(hitsC.length, 1);
  assert.strictEqual(hitsC[0], deepBtn);

  // 4) 18-level deep fallback path uses previousElementSibling and stays unique with minimal queries
  queries.length = 0;
  const selD = cssPath(fallbackSpan, root);
  const hitsD = matchSelector(selD);
  assert.equal(hitsD.length, 1);
  assert.strictEqual(hitsD[0], fallbackSpan);
  assert.ok(queries.length <= 10, `expected bounded querySelectorAll calls even in 18-level fallback, got ${queries.length}`);

  // Zero parent.children accesses across all 4 scenarios
  assert.equal(childrenAccessCount, 0, "must never access parent.children when sibling links are available");
});

test("hyperframes: deterministic interpolation, spring physics, scenes, and timecodes", () => {
  assert.equal(HYPERFRAMES_FPS, 30);
  assert.equal(hfInterpolate(0, [0, 10], [0, 100]), 0);
  assert.equal(hfInterpolate(5, [0, 10], [0, 100]), 50);
  assert.equal(hfInterpolate(15, [0, 10], [0, 100]), 100);
  assert.equal(hfInterpolate(-5, [0, 10], [0, 100], { extrapolateLeft: "clamp" }), 0);

  const easedMid = hfInterpolate(5, [0, 10], [0, 100], { easing: EASING.easeOutCubic });
  assert.ok(easedMid > 75 && easedMid < 95);

  assert.equal(hfSpring({ frame: 0 }), 0);
  assert.equal(hfSpring({ frame: 5, delay: 10 }), 0);
  const sMid = hfSpring({ frame: 10, fps: 30 });
  const sEnd = hfSpring({ frame: 60, fps: 30 });
  assert.ok(sMid > 0.4 && sMid < 1.3);
  assert.equal(sEnd, 1);

  assert.equal(PROMO_SCENES.length, 5);
  assert.equal(PROMO_DURATION_FRAMES, 720);
  assert.equal(TOUR_CHAPTERS.length, 4);

  const first = resolveScene(0);
  assert.equal(first.scene.id, "hero");
  assert.equal(first.index, 0);
  const last = resolveScene(9999);
  assert.equal(last.scene.id, "handoff");
  assert.equal(last.exit, 1);

  assert.equal(formatTimecode(0), "00:00.0");
  assert.equal(formatTimecode(75, 30), "00:02.5");
  assert.equal(formatTimecode(1800, 30), "01:00.0");
});

function createRafStub() {
  const queue = [];
  let nextId = 1;
  return {
    requestAnimationFrame(cb) {
      const id = nextId;
      nextId += 1;
      queue.push({ id, cb });
      return id;
    },
    cancelAnimationFrame(id) {
      const index = queue.findIndex((entry) => entry.id === id);
      if (index >= 0) queue.splice(index, 1);
    },
    step(ts) {
      const entry = queue.shift();
      if (!entry) return false;
      entry.cb(ts);
      return true;
    },
    get size() {
      return queue.length;
    },
  };
}

test("raf: caps commits at 60fps under 300Hz ticks", () => {
  const stub = createRafStub();
  const commits = [];
  const scheduler = createFrameScheduler((ts) => commits.push(ts), 60, stub);
  const tick = 1000 / 300;

  for (let k = 0; k < 300; k += 1) {
    scheduler.schedule();
    stub.step(k * tick);
  }
  assert.equal(commits.length, 60);

  scheduler.schedule();
  assert.equal(stub.step(300 * tick), true);
  assert.equal(commits.length, 61);
  assert.equal(stub.size, 0);
  assert.equal(scheduler.isPending(), false);
});

test("raf: preserves 60fps under 16.1ms vsync jitter", () => {
  const stub = createRafStub();
  const commits = [];
  const scheduler = createFrameScheduler((ts) => commits.push(ts), 60, stub);

  for (let k = 0; k < 6; k += 1) {
    scheduler.schedule();
    stub.step(k * 16.1);
  }
  assert.equal(commits.length, 6);
  assert.equal(stub.size, 0);
  assert.equal(scheduler.isPending(), false);
});

test("raf: trailing frame commits the last event and goes idle without a loop", () => {
  const stub = createRafStub();
  const commits = [];
  const scheduler = createFrameScheduler((ts, dt) => commits.push({ ts, dt }), 60, stub);

  scheduler.schedule();
  stub.step(0);
  assert.deepEqual(commits, [{ ts: 0, dt: 0 }]);

  scheduler.schedule();
  assert.equal(scheduler.isPending(), true);
  stub.step(5);
  assert.deepEqual(commits, [{ ts: 0, dt: 0 }]);
  assert.equal(scheduler.isPending(), true);

  stub.step(21.7);
  assert.deepEqual(commits, [
    { ts: 0, dt: 0 },
    { ts: 21.7, dt: 21.7 },
  ]);
  assert.equal(scheduler.isPending(), false);
  assert.equal(stub.size, 0);
  assert.equal(stub.step(50), false);
  assert.equal(commits.length, 2);
});

test("raf: caps at HYPERFRAMES_FPS (30fps) on a 60Hz display", () => {
  const stub = createRafStub();
  const commits = [];
  const scheduler = createFrameScheduler((ts) => commits.push(ts), HYPERFRAMES_FPS, stub);
  const vsync = 1000 / 60;

  for (let k = 0; k < 60; k += 1) {
    scheduler.schedule();
    stub.step(k * vsync);
  }
  assert.equal(commits.length, 30);
});

test("raf: first tick at ts=0 commits immediately instead of being throttled", () => {
  const stub = createRafStub();
  const commits = [];
  const scheduler = createFrameScheduler((ts) => commits.push(ts), 60, stub);

  scheduler.schedule();
  stub.step(0);
  assert.deepEqual(commits, [0]);
  assert.equal(scheduler.isPending(), false);
  assert.equal(stub.size, 0);
});

test("raf: flush() commits synchronously, handles timestamp skew, and cancel() clears pending frame", () => {
  const stub = createRafStub();
  const commits = [];
  const scheduler = createFrameScheduler((ts, dt) => commits.push({ ts, dt }), 60, stub);

  scheduler.schedule();
  stub.step(10);
  scheduler.schedule();
  scheduler.flush(22);
  assert.deepEqual(commits, [
    { ts: 10, dt: 0 },
    { ts: 22, dt: 12 },
  ]);
  assert.equal(scheduler.isPending(), false);
  assert.equal(stub.size, 0);

  scheduler.schedule();
  scheduler.flush();
  assert.deepEqual(commits[2], { ts: 22, dt: 0 });
  assert.equal(scheduler.isPending(), false);
  assert.equal(stub.size, 0);

  scheduler.flush();
  assert.equal(commits.length, 3);

  // Backward timestamp skew must not stall or produce negative dt
  scheduler.schedule();
  stub.step(5);
  assert.deepEqual(commits[3], { ts: 5, dt: 0 });

  scheduler.schedule();
  assert.equal(scheduler.isPending(), true);
  scheduler.cancel();
  assert.equal(scheduler.isPending(), false);
  assert.equal(stub.size, 0);
  assert.equal(stub.step(40), false);
  assert.equal(commits.length, 4);

  scheduler.schedule();
  stub.step(1);
  assert.deepEqual(commits[4], { ts: 1, dt: 0 });
});

test("raf: uncapped mode (fps=0) commits 1:1 on every native vsync and coalesces burst schedules", () => {
  for (const displayHz of [60, 144, 300]) {
    const stub = createRafStub();
    const commits = [];
    const scheduler = createFrameScheduler((ts, dt) => commits.push({ ts, dt }), 0, stub);
    const frameInterval = 1000 / displayHz;

    for (let k = 0; k < displayHz; k += 1) {
      // Simulate high-polling-rate pointer bursts between vsync ticks
      scheduler.schedule();
      scheduler.schedule();
      scheduler.schedule();
      assert.equal(stub.size, 1);
      stub.step(k * frameInterval);
    }

    assert.equal(commits.length, displayHz, `expected ${displayHz} commits at ${displayHz}Hz`);
    assert.equal(scheduler.isPending(), false);
    assert.equal(stub.size, 0);
    // Idle frame must not wake rAF
    assert.equal(stub.step(1000 + frameInterval), false);
    assert.equal(commits.length, displayHz);
  }
});

test("geometry: stepDockTilt matches the 60Hz tilt formula and stays frame-rate independent", () => {
  const REF_DT = 1000 / 60;
  const originalStep = (currentTilt, vx) => {
    const targetTilt = Math.max(-2.2, Math.min(2.2, vx * 0.14));
    const next = currentTilt * 0.72 + targetTilt * 0.28;
    return Math.abs(next) < 0.04 ? 0 : next;
  };

  for (const [currentTilt, dx] of [[0, 6], [1.5, 4], [2.1, -9], [0.37, 0.8], [-0.9, 3.3], [0.05, 0], [0, 30]]) {
    assert.equal(stepDockTilt(currentTilt, dx, REF_DT), originalStep(currentTilt, dx));
  }

  // One 60Hz step must cover the same pointer travel as five 300Hz steps
  for (const [currentTilt, dx] of [[0, 6], [1.5, 4], [2.1, -9]]) {
    const oneStep = stepDockTilt(currentTilt, dx, REF_DT);
    let fiveSteps = currentTilt;
    for (let i = 0; i < 5; i += 1) {
      fiveSteps = stepDockTilt(fiveSteps, dx / 5, 1000 / 300);
    }
    assert.ok(Math.abs(oneStep - fiveSteps) < 1e-6, `${oneStep} vs ${fiveSteps}`);
  }

  // flush() commits with dt=0 and must fall back to the 60Hz reference step
  assert.equal(stepDockTilt(1.2, 0, 0), originalStep(1.2, 0));

  assert.equal(stepDockTilt(1.5, 40, REF_DT, true), 0);
});

