import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BATCH_VIEWPORTS,
  NON_VISUAL_AUDIT_TAGS,
  auditFocusOrderDescriptor,
  analyzeCssRuleFocusEffect,
  buildFocusStyleIndex,
  auditFocusVisibleElement,
  auditHeadingHierarchy,
  extractHeadingEntry,
  auditImageClsDescriptor,
  auditFormLabelDescriptor,
  auditEmptyLinkDescriptor,
  auditDuplicateIds,
  auditAriaDescriptor,
  SAFE_AUTO_FIX_CHECKS,
  selectSafeAutoFixFindings,
  computeTabOrderGraph,
  evaluateMediaQueryForWidth,
  buildBatchMediaOverrideCss,
  isOverflowContainedByAncestor,
  pruneCascadeOverflowFindings,
  mergeBatchAuditFindings,
  reconcileAuditFindingsAfterFix,
} from "./audit-engine.js";
import { getCssomIndex, disposeCssomIndex } from "./cssom-index.js";
import { overflowWidth, applyAuditFixLive, auditElement, effectiveBackgroundColor, groupAuditFindings } from "./color-a11y.js";

test("auditFocusOrderDescriptor flags positive tabindex on native and custom elements", () => {
  const nativeHit = auditFocusOrderDescriptor({
    tag: "button",
    hasTabIndex: true,
    tabIndexAttr: "5",
  });
  assert.equal(nativeHit.check, "focusOrder");
  assert.equal(nativeHit.status, "fail");
  assert.equal(nativeHit.fix.removeAttr, "tabindex");

  const customHit = auditFocusOrderDescriptor({
    tag: "div",
    hasTabIndex: true,
    tabIndexAttr: "2",
  });
  assert.equal(customHit.check, "focusOrder");
  assert.equal(customHit.fix.attr.name, "tabindex");
  assert.equal(customHit.fix.attr.value, "0");

  assert.equal(auditFocusOrderDescriptor({ tag: "button", hasTabIndex: true, tabIndexAttr: "0" }), null);
  assert.equal(auditFocusOrderDescriptor({ tag: "div", hasTabIndex: true, tabIndexAttr: "-1" }), null);
});

test("analyzeCssRuleFocusEffect distinguishes suppressed outlines from visible :focus-visible rules", () => {
  const suppressed = analyzeCssRuleFocusEffect(".btn:focus, .btn:focus-visible", {
    outline: "none",
  });
  assert.deepEqual(suppressed.suppressedFocus, [".btn", ".btn"]);
  assert.deepEqual(suppressed.visibleFocus, []);

  const visibleRing = analyzeCssRuleFocusEffect(".btn:focus-visible", {
    outline: "none",
    "box-shadow": "0 0 0 2px #2563eb",
  });
  assert.deepEqual(visibleRing.visibleFocus, [".btn"]);
  assert.deepEqual(visibleRing.suppressedFocus, []);

  const baseReset = analyzeCssRuleFocusEffect(".flat-btn", {
    outline: "0",
  });
  assert.deepEqual(baseReset.suppressedBase, [".flat-btn"]);
});

test("auditFocusVisibleElement flags outline:none buttons lacking a visible :focus-visible rule", () => {
  const mkBtn = (matchesSet, inlineOutline = "") => ({
    nodeType: 1,
    tagName: "BUTTON",
    style: { outline: inlineOutline, outlineStyle: "" },
    hasAttribute: () => false,
    getAttribute: () => null,
    matches: (sel) => matchesSet.has(sel),
  });

  const index = {
    visibleFocusSelectors: [".good-btn"],
    suppressedFocusSelectors: [".bad-btn"],
    suppressedBaseSelectors: [],
  };

  const bad = auditFocusVisibleElement(mkBtn(new Set([".bad-btn"])), index, { outlineStyle: "none" });
  assert.equal(bad.check, "focusVisible");
  assert.equal(bad.status, "fail");
  assert.equal(bad.fix.css.outline, "2px solid #2563eb");

  const good = auditFocusVisibleElement(mkBtn(new Set([".bad-btn", ".good-btn"])), index, { outlineStyle: "none" });
  assert.equal(good, null);

  const inlineBad = auditFocusVisibleElement(mkBtn(new Set(), "none"), index, { outlineStyle: "none" });
  assert.equal(inlineBad.check, "focusVisible");
});

test("auditHeadingHierarchy catches skipped heading levels (h1 -> h4, h3 -> h5) and duplicate h1", () => {
  const findings = auditHeadingHierarchy([
    { tag: "h1", level: 1, selector: "h1#title", label: "h1#title" },
    { tag: "h4", level: 4, selector: "h4#deep", label: "h4#deep" },
    { tag: "h1", level: 1, selector: "h1#dup", label: "h1#dup" },
  ]);

  assert.equal(findings.length, 2);
  assert.equal(findings[0].check, "headingOrder");
  assert.equal(findings[0].status, "fail");
  assert.equal(findings[0].value, "h1 → h4");
  assert.deepEqual(findings[0].skippedLevels, ["h2", "h3"]);
  assert.equal(findings[0].fix.attrs["aria-level"], "2");

  assert.equal(findings[1].status, "warn");
  assert.equal(findings[1].value, "Duplicate h1");
});

test("auditImageClsDescriptor flags images lacking width/height attrs and aspect-ratio", () => {
  const hit = auditImageClsDescriptor({
    hasWidthAttr: false,
    hasHeightAttr: false,
    cssAspectRatio: "auto",
    naturalWidth: 400,
    naturalHeight: 120,
    renderedWidth: 320,
    renderedHeight: 96,
  });
  assert.equal(hit.check, "imageCls");
  assert.equal(hit.status, "fail");
  assert.deepEqual(hit.fix.attrs, { width: "400", height: "120" });

  // Passes when explicit width & height attributes exist
  assert.equal(
    auditImageClsDescriptor({
      hasWidthAttr: true,
      hasHeightAttr: true,
      widthAttr: "400",
      heightAttr: "120",
      cssAspectRatio: "auto",
      naturalWidth: 400,
      naturalHeight: 120,
      renderedWidth: 320,
      renderedHeight: 96,
    }),
    null
  );

  // Passes when CSS aspect-ratio is explicitly declared
  assert.equal(
    auditImageClsDescriptor({
      hasWidthAttr: false,
      hasHeightAttr: false,
      cssAspectRatio: "16 / 9",
      naturalWidth: 800,
      naturalHeight: 450,
      renderedWidth: 320,
      renderedHeight: 180,
    }),
    null
  );
});

test("overflowWidth supports constrained 390px viewport bounds and auditElement catches unlabeled icon button", () => {
  assert.equal(overflowWidth({ left: 525, right: 980, width: 455 }, { left: 525, right: 915, width: 390 }), 65);
  assert.equal(overflowWidth({ left: 540, right: 880, width: 340 }, { left: 525, right: 915, width: 390 }), null);

  const iconBtn = {
    nodeType: 1,
    tagName: "BUTTON",
    id: "qa-unlabeled-icon-btn",
    innerText: "",
    textContent: "",
    childNodes: [],
    getBoundingClientRect: () => ({ left: 10, right: 50, top: 10, bottom: 50, width: 40, height: 40 }),
    hasAttribute: () => false,
    getAttribute: (name) => (name === "data-testid" ? "share-report-btn" : null),
    querySelector: () => null,
  };
  const rows = auditElement(iconBtn, {
    viewportWidth: 1440,
    getStyle: () => ({ color: "#111", backgroundColor: "#fff", fontSize: "14px", fontWeight: "400", display: "grid", overflowX: "visible", overflowY: "visible" }),
  });
  const nameRow = rows.find((r) => r.check === "name");
  assert.equal(nameRow.status, "fail");
  assert.equal(nameRow.fix.attr.name, "aria-label");
  assert.equal(nameRow.fix.attr.value, "Share report btn");
});

test("applyAuditFixLive supports multi-attr CLS fixes and removeAttr tabindex fixes with full revert", () => {
  const attrs = new Map([["tabindex", "5"]]);
  const el = {
    hasAttribute: (k) => attrs.has(k),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    setAttribute: (k, v) => attrs.set(k, String(v)),
    removeAttribute: (k) => attrs.delete(k),
  };

  const removed = applyAuditFixLive(el, { check: "focusOrder", prop: "tabindex", removeAttr: "tabindex", before: 'tabindex="5"' });
  assert.equal(attrs.has("tabindex"), false);
  assert.equal(removed.changes[0].after, "(removed)");
  removed.revert();
  assert.equal(attrs.get("tabindex"), "5");

  const clsApplied = applyAuditFixLive(el, {
    check: "imageCls",
    prop: "width / height",
    attrs: { width: "400", height: "120" },
  });
  assert.equal(attrs.get("width"), "400");
  assert.equal(attrs.get("height"), "120");
  clsApplied.revert();
  assert.equal(attrs.has("width"), false);
  assert.equal(attrs.has("height"), false);
});

test("evaluateMediaQueryForWidth handles max-width, min-width, and Level 4 range queries", () => {
  assert.equal(evaluateMediaQueryForWidth("(max-width: 900px)", 390), true);
  assert.equal(evaluateMediaQueryForWidth("(max-width: 900px)", 1440), false);
  assert.equal(evaluateMediaQueryForWidth("(min-width: 768px) and (max-width: 1200px)", 390), false);
  assert.equal(evaluateMediaQueryForWidth("(width <= 640px)", 390), true);
  assert.equal(evaluateMediaQueryForWidth("(prefers-color-scheme: dark)", 390), null);
});

test("mergeBatchAuditFindings groups Mobile 390px, Desktop 1440px, and Both cleanly", () => {
  assert.equal(BATCH_VIEWPORTS[0].width, 390);
  assert.equal(BATCH_VIEWPORTS[1].width, 1440);

  const merged = mergeBatchAuditFindings(
    [
      { selector: "#ribbon", check: "overflow", status: "fail", value: "+65px" },
      { selector: "#caption", check: "contrast", status: "fail", value: "1.9:1" },
    ],
    [
      { selector: "#caption", check: "contrast", status: "fail", value: "1.9:1" },
      { selector: "#desktop-nav", check: "targetSize", status: "warn", value: "32×32" },
    ]
  );

  assert.equal(merged.counts.total, 3);
  assert.equal(merged.counts.mobileOnly, 1);
  assert.equal(merged.counts.desktopOnly, 1);
  assert.equal(merged.counts.both, 1);
  assert.equal(merged.counts.mobileTotal, 2);
  assert.equal(merged.counts.desktopTotal, 2);
  assert.equal(merged.groups.mobile[0].selector, "#ribbon");
  assert.equal(merged.groups.desktop[0].selector, "#desktop-nav");
  assert.equal(merged.groups.both[0].selector, "#caption");

  const grouped = groupAuditFindings(merged.findings);
  assert.ok(grouped.some((g) => g.check === "overflow"));
  assert.ok(grouped.some((g) => g.check === "contrast"));
});

test("pruneCascadeOverflowFindings isolates root-cause 390px overflow culprit from stretched grid siblings", () => {
  const grid = { id: "grid", parentElement: null, children: [] };
  const victimCard = { id: "victimCard", parentElement: grid, children: [] };
  const victimP = { id: "victimP", parentElement: victimCard, children: [] };
  const culpritCard = { id: "culpritCard", parentElement: grid, children: [] };
  const ribbon = { id: "ribbon", parentElement: culpritCard, children: [] };
  const ribbonChild = { id: "ribbonChild", parentElement: ribbon, children: [] };
  grid.children = [victimCard, culpritCard];
  victimCard.children = [victimP];
  culpritCard.children = [ribbon];
  ribbon.children = [ribbonChild];

  const attachContains = (node) => {
    node.contains = (target) => {
      if (target === node) return true;
      return node.children.some((c) => c.contains(target));
    };
    node.children.forEach(attachContains);
  };
  attachContains(grid);

  const raw = [
    { element: grid, selector: ".qa-grid", check: "overflow", value: "+95px", _overflowMeta: { minWidthPx: 0, explicitWidthPx: 0, nowrap: false, replacedMedia: false, rectWidth: 485, scrollWidth: 485, clientWidth: 485 } },
    { element: victimCard, selector: ".qa-card:nth-child(1)", check: "overflow", value: "+95px", _overflowMeta: { minWidthPx: 0, explicitWidthPx: 0, nowrap: false, replacedMedia: false, rectWidth: 485, scrollWidth: 485, clientWidth: 485 } },
    { element: victimP, selector: "p#qa-contrast-target", check: "overflow", value: "+75px", _overflowMeta: { minWidthPx: 0, explicitWidthPx: 0, nowrap: false, replacedMedia: false, rectWidth: 445, scrollWidth: 445, clientWidth: 445 } },
    { element: culpritCard, selector: ".qa-card:nth-child(6)", check: "overflow", value: "+95px", _overflowMeta: { minWidthPx: 0, explicitWidthPx: 0, nowrap: false, replacedMedia: false, rectWidth: 485, scrollWidth: 485, clientWidth: 485 } },
    { element: ribbon, selector: "div#qa-mobile-overflow-ribbon", check: "overflow", value: "+95px", _overflowMeta: { minWidthPx: 440, explicitWidthPx: 0, nowrap: true, replacedMedia: false, rectWidth: 440, scrollWidth: 440, clientWidth: 440 } },
    { element: ribbonChild, selector: "div#qa-mobile-overflow-ribbon > span", check: "overflow", value: "+95px", _overflowMeta: { minWidthPx: 0, explicitWidthPx: 0, nowrap: true, replacedMedia: false, rectWidth: 92, scrollWidth: 92, clientWidth: 92 } },
  ];

  const pruned = pruneCascadeOverflowFindings(raw, 390);
  assert.equal(pruned.length, 1);
  assert.equal(pruned[0].selector, "div#qa-mobile-overflow-ribbon");
});

test("memoized isOverflowContainedByAncestor and effectiveBackgroundColor avoid redundant ancestor walks while preserving clipping-parent accuracy", () => {
  assert.equal(NON_VISUAL_AUDIT_TAGS.has("script"), true);
  assert.equal(NON_VISUAL_AUDIT_TAGS.has("div"), false);

  const body = { nodeType: 1, tagName: "BODY", parentElement: null };
  const wrapper = { nodeType: 1, tagName: "DIV", parentElement: body };
  const clipper = { nodeType: 1, tagName: "DIV", parentElement: wrapper };
  const child = { nodeType: 1, tagName: "SPAN", parentElement: clipper };
  const grandchild = { nodeType: 1, tagName: "STRONG", parentElement: child };

  const styles = new Map([
    [body, { overflowX: "visible", backgroundColor: "rgb(255, 255, 255)" }],
    [wrapper, { overflowX: "visible", backgroundColor: "rgba(0, 0, 0, 0)" }],
    [clipper, { overflowX: "hidden", backgroundColor: "rgb(20, 22, 27)" }],
    [child, { overflowX: "visible", backgroundColor: "rgba(0, 0, 0, 0)" }],
    [grandchild, { overflowX: "visible", backgroundColor: "rgba(0, 0, 0, 0)" }],
  ]);

  let styleReads = 0;
  const getStyle = (el) => {
    styleReads += 1;
    return styles.get(el);
  };
  const getRect = () => ({ left: 0, right: 360, width: 360, height: 100 });
  const bounds = { left: 0, right: 390, width: 390 };
  const containCache = new WeakMap();

  // Document-order scan: parent visited before children!
  // clipper itself has no clipping ancestor -> false, yet its child MUST still detect clipper as clipping!
  assert.equal(isOverflowContainedByAncestor(wrapper, bounds, getStyle, { getRect, cache: containCache }), false);
  assert.equal(isOverflowContainedByAncestor(clipper, bounds, getStyle, { getRect, cache: containCache }), false);
  assert.equal(isOverflowContainedByAncestor(child, bounds, getStyle, { getRect, cache: containCache }), true);
  assert.equal(isOverflowContainedByAncestor(grandchild, bounds, getStyle, { getRect, cache: containCache }), true);
  // Wrapper & clipper were only read once each thanks to WeakMap memoization
  assert.ok(styleReads <= 4, `expected <= 4 style reads with WeakMap cache, got ${styleReads}`);

  // effectiveBackgroundColor with bgCache returns exact opaque parent bg with minimal walks
  let bgReads = 0;
  const bgGetStyle = (el) => {
    bgReads += 1;
    return styles.get(el);
  };
  const bgCache = new WeakMap();
  const c1 = effectiveBackgroundColor(clipper, bgGetStyle, bgCache);
  const c2 = effectiveBackgroundColor(child, bgGetStyle, bgCache);
  const c3 = effectiveBackgroundColor(grandchild, bgGetStyle, bgCache);
  assert.deepEqual(c1, { r: 20, g: 22, b: 27, a: 1 });
  assert.deepEqual(c2, { r: 20, g: 22, b: 27, a: 1 });
  assert.deepEqual(c3, { r: 20, g: 22, b: 27, a: 1 });
  assert.equal(bgReads, 3, "each element in chain should be queried at most once when bgCache is warm");

  // Single-node extractHeadingEntry handles h1..h6 and role="heading"
  const h3 = {
    nodeType: 1,
    tagName: "H3",
    textContent: "Section Title",
    getAttribute: () => null,
  };
  const entry = extractHeadingEntry(h3, { rect: { width: 200, height: 28 }, quickLabel: () => "h3", cssPath: () => "h3" });
  assert.equal(entry.level, 3);
  assert.equal(entry.selector, "h3");
});

test("auditFormLabelDescriptor catches unlabeled inputs/selects/textareas and passes labeled or non-labeled types", () => {
  const placeholderOnly = auditFormLabelDescriptor({
    tag: "input",
    inputType: "email",
    placeholder: "Work email",
    hasWrappingLabel: false,
    hasForLabel: false,
  });
  assert.equal(placeholderOnly.check, "inputLabel");
  assert.equal(placeholderOnly.status, "fail");
  assert.equal(placeholderOnly.value, "placeholder only");
  assert.equal(placeholderOnly.fix.attr.name, "aria-label");
  assert.equal(placeholderOnly.fix.attr.value, "Work email");

  const bareSelect = auditFormLabelDescriptor({ tag: "select", id: "country-select" });
  assert.equal(bareSelect.check, "inputLabel");
  assert.equal(bareSelect.value, "no <label>");
  assert.match(bareSelect.fix.summary, /<label for="country-select">/);

  assert.equal(auditFormLabelDescriptor({ tag: "input", inputType: "hidden" }), null);
  assert.equal(auditFormLabelDescriptor({ tag: "input", inputType: "submit" }), null);
  assert.equal(auditFormLabelDescriptor({ tag: "input", inputType: "text", hasForLabel: true }), null);
  assert.equal(auditFormLabelDescriptor({ tag: "textarea", hasWrappingLabel: true }), null);
  assert.equal(auditFormLabelDescriptor({ tag: "input", ariaLabel: "Search docs" }), null);
});

test("auditEmptyLinkDescriptor catches empty <a> links and derives suggested aria-label", () => {
  const empty = auditEmptyLinkDescriptor({
    tag: "a",
    href: "/billing/invoices?tab=paid",
    text: "   ",
  });
  assert.equal(empty.check, "emptyLink");
  assert.equal(empty.status, "fail");
  assert.equal(empty.fix.attr.name, "aria-label");
  assert.equal(empty.fix.attr.value, "Open invoices");

  assert.equal(auditEmptyLinkDescriptor({ tag: "a", text: "Pricing" }), null);
  assert.equal(auditEmptyLinkDescriptor({ tag: "a", imgAlt: "Company logo" }), null);
  assert.equal(auditEmptyLinkDescriptor({ tag: "a", ariaLabel: "GitHub repository" }), null);
});

test("auditDuplicateIds flags secondary occurrences and proposes collision-free replacement IDs", () => {
  const findings = auditDuplicateIds([
    { id: "modal-title", selector: "h2#modal-title", label: "h2#modal-title" },
    { id: "modal-title", selector: "div.card > h2#modal-title", label: "h2#modal-title" },
    { id: "modal-title-2", selector: "h3#modal-title-2", label: "h3#modal-title-2" },
    { id: "modal-title", selector: "footer #modal-title", label: "h2#modal-title" },
    { id: "unique-id", selector: "#unique-id", label: "#unique-id" },
  ]);

  assert.equal(findings.length, 2);
  assert.equal(findings[0].check, "duplicateId");
  assert.equal(findings[0].value, "#modal-title (×3)");
  // modal-title-2 is already taken, so suggestion skips to modal-title-3 then modal-title-4
  assert.equal(findings[0].fix.attr.value, "modal-title-3");
  assert.equal(findings[1].fix.attr.value, "modal-title-4");
});

test("auditAriaDescriptor catches invalid/abstract roles, typo aria-* attrs, and invalid enum values with atomic live fix", () => {
  const badRole = auditAriaDescriptor({ role: "clickable" });
  assert.equal(badRole.check, "ariaInvalid");
  assert.equal(badRole.fix.removeAttr, "role");

  const abstractRole = auditAriaDescriptor({ role: "widget" });
  assert.equal(abstractRole.check, "ariaInvalid");
  assert.match(abstractRole.fix.summary, /Abstract ARIA role/);

  const typoAttr = auditAriaDescriptor({
    role: "button",
    ariaAttrs: [{ name: "aria-labeledby", value: "hdr-1" }],
  });
  assert.equal(typoAttr.check, "ariaInvalid");
  assert.equal(typoAttr.fix.removeAttr, "aria-labeledby");
  assert.deepEqual(typoAttr.fix.attr, { name: "aria-labelledby", value: "hdr-1" });

  // Verify applyAuditFixLive removes typo AND sets corrected attr, then reverts cleanly
  const attrs = new Map([["aria-labeledby", "hdr-1"]]);
  const mockEl = {
    hasAttribute: (k) => attrs.has(k),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    setAttribute: (k, v) => attrs.set(k, String(v)),
    removeAttribute: (k) => attrs.delete(k),
  };
  const applied = applyAuditFixLive(mockEl, typoAttr.fix);
  assert.equal(attrs.has("aria-labeledby"), false);
  assert.equal(attrs.get("aria-labelledby"), "hdr-1");
  applied.revert();
  assert.equal(attrs.get("aria-labeledby"), "hdr-1");
  assert.equal(attrs.has("aria-labelledby"), false);

  const badEnum = auditAriaDescriptor({
    ariaAttrs: [{ name: "aria-hidden", value: "yes" }],
  });
  assert.equal(badEnum.check, "ariaInvalid");
  assert.equal(badEnum.fix.attr.value, "false");

  // Valid ARIA passes
  assert.equal(
    auditAriaDescriptor({
      role: "dialog",
      ariaAttrs: [
        { name: "aria-modal", value: "true" },
        { name: "aria-labelledby", value: "dlg-title" },
      ],
    }),
    null
  );
});

test("selectSafeAutoFixFindings picks only deduplicated safe contrast and imageCls fixes", () => {
  assert.deepEqual(SAFE_AUTO_FIX_CHECKS, ["contrast", "imageCls"]);
  const el1 = { isConnected: true };
  const el2 = { isConnected: true };
  const detached = { isConnected: false };
  const picked = selectSafeAutoFixFindings([
    { check: "contrast", element: el1, fix: { prop: "color", after: "#111" } },
    { check: "contrast", element: el1, fix: { prop: "color", after: "#111" } }, // duplicate
    { check: "imageCls", element: el2, fix: { prop: "width / height", attrs: { width: "320", height: "180" } } },
    { check: "contrast", element: detached, fix: { prop: "color", after: "#000" } }, // disconnected
    { check: "inputLabel", element: el1, fix: { prop: "aria-label", after: "Email" } }, // not in safe batch set
    { check: "overflow", element: el2, fix: { prop: "max-width", after: "100%" } }, // not in safe batch set
  ]);
  assert.equal(picked.length, 2);
  assert.deepEqual(
    picked.map((f) => f.check),
    ["contrast", "imageCls"]
  );
});

test("computeTabOrderGraph follows HTML tabindex order and flags positive tabindex, back-jumps, and modal escapes", () => {
  const graph = computeTabOrderGraph([
    { label: "btn-top", tabIndex: 0, domIndex: 0, inModal: false, rect: { left: 40, top: 80, width: 100, height: 32 } },
    { label: "btn-bottom", tabIndex: 0, domIndex: 1, inModal: false, rect: { left: 40, top: 460, width: 100, height: 32 } },
    { label: "btn-back-top", tabIndex: 0, domIndex: 2, inModal: false, rect: { left: 200, top: 120, width: 100, height: 32 } },
    { label: "btn-pos-5", tabIndex: 5, domIndex: 3, inModal: false, rect: { left: 360, top: 320, width: 100, height: 32 } },
    { label: "btn-modal", tabIndex: 0, domIndex: 4, inModal: true, rect: { left: 400, top: 200, width: 100, height: 32 } },
    { label: "btn-neg", tabIndex: -1, domIndex: 5, inModal: false, rect: { left: 10, top: 10, width: 50, height: 20 } },
  ]);

  // Negative tabindex excluded; positive tabindex=5 jumps to order #1
  assert.equal(graph.nodes.length, 5);
  assert.deepEqual(
    graph.nodes.map((n) => n.label),
    ["btn-pos-5", "btn-top", "btn-bottom", "btn-back-top", "btn-modal"]
  );
  assert.equal(graph.nodes[0].anomaly, "positive-tabindex");
  assert.equal(graph.edges[0].kind, "positive-tabindex");
  assert.equal(graph.edges[2].kind, "backjump");
  assert.equal(graph.edges[3].kind, "focus-trap");
  assert.equal(graph.summary.positiveTabCount, 1);
  assert.equal(graph.summary.backJumpCount, 1);
  assert.equal(graph.summary.modalEscapeCount, 1);
  assert.equal(graph.summary.anomalies, 3);
});

test("reconcileAuditFindingsAfterFix surgically removes fixed items and updates batch counts in place", () => {
  const elA = { id: "a" };
  const elB = { id: "b" };
  const elC = { id: "c" };
  const f1 = { element: elA, selector: "button#a", check: "contrast", bpScope: "both", fix: { prop: "color", after: "#111" } };
  const f2 = { element: elA, selector: "button#a", check: "targetSize", bpScope: "mobile", fix: { prop: "min-height", after: "40px" } };
  const f3 = { element: elB, selector: "img#b", check: "imageCls", bpScope: "desktop", fix: { prop: "width / height", after: "300x200" } };
  const f4 = { element: elC, selector: "a#c", check: "contrast", bpScope: "both", fix: { prop: "color", after: "#000" } };

  const single = reconcileAuditFindingsAfterFix([f1, f2, f3, f4], [f1], { isBatch: false });
  assert.equal(single.removedCount, 1);
  assert.deepEqual(single.findings, [f2, f3, f4]);
  assert.equal(single.batchCounts, null);

  const batch = reconcileAuditFindingsAfterFix([f1, f2, f3, f4], [f1, f3], { isBatch: true });
  assert.equal(batch.removedCount, 2);
  assert.deepEqual(batch.findings, [f2, f4]);
  assert.deepEqual(batch.batchCounts, {
    total: 2,
    mobileOnly: 1,
    desktopOnly: 0,
    both: 1,
    mobileTotal: 2,
    desktopTotal: 1,
  });
});

test("audit-drawer Fix & Pin awaits commitAuditFix, reconciles in place without rescan flash, and preserves scroll position", () => {
  const drawerSrc = readFileSync(new URL("../ui/audit-drawer.js", import.meta.url), "utf8");
  const indexSrc = readFileSync(new URL("../index.js", import.meta.url), "utf8");

  assert.ok(
    drawerSrc.includes("await actions.commitAuditFix(item.element, item)") &&
      drawerSrc.includes("reconcileResolvedFindings([item])"),
    "Fix & Pin must await commitAuditFix and reconcile the fixed finding in place"
  );
  assert.equal(
    drawerSrc.includes("triggerActiveRescan"),
    false,
    "Fix & Pin must never trigger a destructive full-DOM / batch viewport rescan"
  );
  assert.ok(
    drawerSrc.includes("savedScrollTop") && drawerSrc.includes("body.scrollTop = savedScrollTop"),
    "audit-drawer render() must preserve scroll position across finding updates"
  );
  assert.ok(
    drawerSrc.includes("async function runScan({ quiet = false } = {})"),
    "runScan must support quiet background refresh for Undo without flashing Scanning DOM"
  );
  assert.ok(
    indexSrc.includes("auditDrawer.runScan({ quiet: true })"),
    "Undo / pin-delete live-fix revert must refresh audit drawer quietly"
  );
  const commitStart = indexSrc.indexOf("async function commitAuditFix(");
  const commitEnd = indexSrc.indexOf("async function commitBatchSafeAuditFixes(", commitStart);
  assert.ok(commitStart > 0 && commitEnd > commitStart, "commitAuditFix must exist in overlay/index.js");
  const commitBody = indexSrc.slice(commitStart, commitEnd);
  assert.ok(
    !commitBody.includes('behavior: "smooth"'),
    "commitAuditFix must not fire smooth scroll mid-capture"
  );
});

test("buildFocusStyleIndex and buildBatchMediaOverrideCss reuse cssom-index once and bucket focus selectors", () => {
  const mkDecl = (props) => {
    const entries = Object.entries(props);
    const st = {
      length: entries.length,
      cssText: entries.map(([k, v]) => `${k}: ${v};`).join(" "),
      getPropertyValue: (p) => (p in props ? String(props[p]) : ""),
      outline: props.outline || "",
      outlineStyle: props["outline-style"] || "",
      outlineWidth: props["outline-width"] || "",
    };
    entries.forEach(([k], i) => { st[i] = k; });
    return st;
  };
  const rules = [];
  for (let i = 0; i < 400; i += 1) {
    rules.push({ type: 1, selectorText: `.noise-${i}:focus`, style: mkDecl({ outline: "none" }) });
  }
  rules.push({ type: 1, selectorText: ".bad-focus:focus", style: mkDecl({ outline: "none" }) });
  rules.push({
    type: 4,
    conditionText: "(max-width: 600px)",
    media: { mediaText: "(max-width: 600px)" },
    cssRules: [{ type: 1, cssText: ".grid { grid-template-columns: 1fr; }", selectorText: ".grid", style: mkDecl({}) }],
  });

  const doc = {
    head: { nodeType: 1, tagName: "HEAD" },
    styleSheets: [
      { cssRules: rules },
      {
        ownerNode: { dataset: { rlBatchVp: "1" }, getAttribute: (k) => (k === "data-rl-batch-vp" ? "1" : null) },
        cssRules: [{ type: 4, conditionText: "(max-width: 600px)", cssRules: [{ cssText: ".leak { color: red; }" }] }],
      },
    ],
  };

  const focusIdx1 = buildFocusStyleIndex(doc);
  const focusIdx2 = buildFocusStyleIndex(doc);
  assert.equal(focusIdx1, focusIdx2, "buildFocusStyleIndex must reuse cached result on cssom index");

  const mediaCss390 = buildBatchMediaOverrideCss(doc, 390);
  const mediaCss390Again = buildBatchMediaOverrideCss(doc, 390);
  const mediaCss1440 = buildBatchMediaOverrideCss(doc, 1440);
  assert.equal(mediaCss390, mediaCss390Again);
  assert.ok(mediaCss390.includes(".grid { grid-template-columns: 1fr; }"));
  assert.equal(mediaCss390.includes(".leak"), false, "must ignore internal data-rl-batch-vp sheets");
  assert.equal(mediaCss1440, "");

  // Single CSSOM traversal shared across both buildFocusStyleIndex and buildBatchMediaOverrideCss
  assert.equal(getCssomIndex(doc).stats.buildCount, 1);

  let matchCalls = 0;
  const targetBtn = {
    nodeType: 1,
    tagName: "BUTTON",
    id: "btn-1",
    classList: ["bad-focus"],
    style: { outline: "", outlineStyle: "" },
    hasAttribute: () => false,
    getAttribute: () => null,
    matches: (sel) => { matchCalls += 1; return sel === ".bad-focus"; },
  };
  const finding = auditFocusVisibleElement(targetBtn, focusIdx1, { outlineStyle: "none" });
  assert.equal(finding.check, "focusVisible");
  assert.ok(matchCalls <= 2, `expected <= 2 matches() calls via buckets against 400 rules, got ${matchCalls}`);

  disposeCssomIndex(doc);
});

test("pruneCascadeOverflowFindings works in O(N*D) via parentElement without calling node.contains()", () => {
  const root = { id: "root", parentElement: null, contains: () => { throw new Error("contains() must not be called"); } };
  const branchA = { id: "branchA", parentElement: root, contains: root.contains };
  const culprit = { id: "culprit", parentElement: branchA, contains: root.contains };
  const leaf = { id: "leaf", parentElement: culprit, contains: root.contains };

  const raw = [
    { element: root, selector: "#root", check: "overflow", _overflowMeta: { minWidthPx: 0, explicitWidthPx: 0, nowrap: false, replacedMedia: false, rectWidth: 500, scrollWidth: 500, clientWidth: 500 } },
    { element: branchA, selector: "#branchA", check: "overflow", _overflowMeta: { minWidthPx: 0, explicitWidthPx: 0, nowrap: false, replacedMedia: false, rectWidth: 500, scrollWidth: 500, clientWidth: 500 } },
    { element: culprit, selector: "#culprit", check: "overflow", _overflowMeta: { minWidthPx: 460, explicitWidthPx: 0, nowrap: true, replacedMedia: false, rectWidth: 460, scrollWidth: 460, clientWidth: 460 } },
    { element: leaf, selector: "#leaf", check: "overflow", _overflowMeta: { minWidthPx: 0, explicitWidthPx: 0, nowrap: false, replacedMedia: false, rectWidth: 80, scrollWidth: 80, clientWidth: 80 } },
  ];
  const pruned = pruneCascadeOverflowFindings(raw, 390);
  assert.equal(pruned.length, 1);
  assert.equal(pruned[0].selector, "#culprit");
});

test("selectSafeAutoFixFindings deduplicates large finding lists in O(N) via Map<Element, Set<string>>", () => {
  const elements = Array.from({ length: 500 }, (_, i) => ({ id: `el-${i}`, isConnected: true }));
  const findings = [];
  for (let round = 0; round < 4; round += 1) {
    for (const el of elements) {
      findings.push({ check: "contrast", element: el, fix: { prop: "color", after: "#111" } });
      findings.push({ check: "imageCls", element: el, fix: { prop: "width / height", attrs: { width: "100", height: "100" } } });
    }
  }
  const t0 = performance.now();
  const picked = selectSafeAutoFixFindings(findings);
  const elapsedMs = performance.now() - t0;
  assert.equal(picked.length, 1000);
  assert.ok(elapsedMs < 50, `expected O(N) dedup on 4000 findings < 50ms, took ${elapsedMs.toFixed(1)}ms`);
});



