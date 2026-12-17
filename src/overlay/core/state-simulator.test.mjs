import test from "node:test";
import assert from "node:assert/strict";
import {
  FORCE_STATE_CLASSES,
  rewriteSelectorForStates,
  buildForcedStateStyles,
  collectPrefersColorSchemeRules,
  buildPageEnvCss,
  buildVisionFilterRule,
  visionFilterIdFor,
  createPageEnvController,
  VISION_MODES,
  VISION_SVG_MATRICES,
  VISION_SVG_HOST_ID,
  buildPinSimState,
  serializeSimStateForTransport,
  formatSimStateSummary,
  normalizeEnvSim,
  isEnvSimActive,
} from "./state-simulator.js";

test("state-simulator: token-safe rewriting keeps :focus distinct from :focus-visible and handles compound states", () => {
  // :focus must NOT corrupt :focus-visible or :focus-within
  const focusOnly = rewriteSelectorForStates("button:focus-visible", ["focus"]);
  assert.equal(focusOnly, null);

  const focusWithin = rewriteSelectorForStates(".field:focus-within input", ["focus"]);
  assert.equal(focusWithin, null);

  // :focus-visible rewrites :focus-visible cleanly
  const fv = rewriteSelectorForStates("button.cta:focus-visible", ["focus-visible"]);
  assert.ok(fv);
  assert.equal(fv.rewritten, `button.cta.${FORCE_STATE_CLASSES["focus-visible"]}`);
  assert.equal(fv.base, "button.cta");
  assert.deepEqual(fv.hitStates, ["focus-visible"]);

  // Combined multi-state selector
  const combo = rewriteSelectorForStates("button.cta:hover:active", ["hover", "active"]);
  assert.ok(combo);
  assert.equal(combo.rewritten, `button.cta.${FORCE_STATE_CLASSES.hover}.${FORCE_STATE_CLASSES.active}`);
  assert.equal(combo.base, "button.cta");
  assert.deepEqual(combo.hitStates.sort(), ["active", "hover"]);

  // :disabled and [aria-disabled="true"]
  const disPseudo = rewriteSelectorForStates("button:disabled", ["disabled"]);
  assert.ok(disPseudo);
  assert.equal(disPseudo.rewritten, `button.${FORCE_STATE_CLASSES.disabled}`);

  const disAria = rewriteSelectorForStates('.btn[aria-disabled="true"]', ["disabled"]);
  assert.ok(disAria);
  assert.equal(disAria.rewritten, `.btn.${FORCE_STATE_CLASSES.disabled}`);
});

test("state-simulator: buildForcedStateStyles walks nested @media/@supports rules and counts matched states", () => {
  const fakeEl = {
    matches(sel) {
      return sel === ".btn" || sel === "button.btn" || sel === "*";
    },
  };
  const fakeDoc = {
    styleSheets: [
      {
        cssRules: [
          {
            type: 1,
            selectorText: ".btn:focus-visible",
            style: { cssText: "outline: 3px solid red; outline-offset: 2px;" },
          },
          {
            type: 4,
            conditionText: "(hover: hover)",
            cssRules: [
              {
                type: 1,
                selectorText: "button.btn:hover:active",
                style: { cssText: "transform: scale(0.98);" },
              },
            ],
          },
          {
            type: 1,
            selectorText: ".other:hover",
            style: { cssText: "color: blue;" },
          },
        ],
      },
    ],
  };

  const res = buildForcedStateStyles(fakeEl, ["hover", "focus-visible", "active"], fakeDoc);
  assert.equal(res.totalRules, 2);
  assert.equal(res.matchedByState["focus-visible"], 1);
  assert.equal(res.matchedByState.hover, 1);
  assert.equal(res.matchedByState.active, 1);
  assert.match(res.css, /\.btn\.lr-force-focus-visible/);
  assert.match(res.css, /@media \(hover: hover\) \{ button\.btn\.lr-force-hover\.lr-force-active/);
  assert.doesNotMatch(res.css, /\.other/);
});

test("state-simulator: extracts prefers-color-scheme rules and builds WCAG 1.4.12 / reduced-motion CSS", () => {
  const fakeDoc = {
    styleSheets: [
      {
        cssRules: [
          {
            type: 4,
            conditionText: "(prefers-color-scheme: dark)",
            cssRules: [
              { cssText: ":root { --bg: #0f1117; --ink: #f8fafc; }" },
              { cssText: "body { background: var(--bg); }" },
            ],
          },
          {
            type: 4,
            conditionText: "(prefers-color-scheme: light)",
            cssRules: [{ cssText: ":root { --bg: #ffffff; }" }],
          },
        ],
      },
    ],
  };

  const extracted = collectPrefersColorSchemeRules("dark", fakeDoc);
  assert.equal(extracted.count, 2);
  assert.match(extracted.css, /--bg: #0f1117/);
  assert.doesNotMatch(extracted.css, /#ffffff/);

  const envCss = buildPageEnvCss(
    { colorScheme: "dark", zoom: 2, textSpacing: true, reducedMotion: true },
    { schemeMediaCss: extracted.css }
  );
  assert.match(envCss, /color-scheme: dark !important/);
  assert.match(envCss, /line-height: 1\.5 !important/);
  assert.match(envCss, /letter-spacing: 0\.12em !important/);
  assert.match(envCss, /word-spacing: 0\.16em !important/);
  assert.match(envCss, /margin-bottom: 2em !important/);
  assert.match(envCss, /animation-duration: 0\.01ms !important/);
});

test("state-simulator: normalizes, serializes, and summarizes pin simulation context", () => {
  assert.equal(isEnvSimActive(normalizeEnvSim(null)), false);
  assert.equal(isEnvSimActive({ zoom: 2 }), true);

  const built = buildPinSimState({
    forcedStates: [":focus-visible", "active", "invalid-state"],
    envSim: { colorScheme: "dark", zoom: 2, textSpacing: true, reducedMotion: false },
    reflow: { clippedCount: 2, horizontalOverflowPx: 14 },
  });

  const transport = serializeSimStateForTransport(built);
  assert.deepEqual(transport, {
    forcedStates: ["focus-visible", "active"],
    colorScheme: "dark",
    zoom: 2,
    textSpacing: true,
    reflow: { clippedCount: 2, horizontalOverflowPx: 14 },
  });

  const summary = formatSimStateSummary(transport);
  assert.equal(summary, ":focus-visible :active · Dark · Zoom 200% · WCAG 1.4.12 Spacing");

  assert.equal(serializeSimStateForTransport({ forcedStates: [], colorScheme: "auto", zoom: 1 }), null);
});

test("state-simulator: color-blindness & low-vision SVG filters, CSS scoping, and transport serialization", () => {
  assert.deepEqual(VISION_MODES, ["none", "protanopia", "deuteranopia", "tritanopia", "achromatopsia", "blur"]);
  assert.ok(VISION_SVG_MATRICES.protanopia && VISION_SVG_MATRICES.deuteranopia && VISION_SVG_MATRICES.tritanopia && VISION_SVG_MATRICES.achromatopsia);

  assert.equal(isEnvSimActive({ vision: "deuteranopia" }), true);
  assert.equal(isEnvSimActive({ vision: "unknown-mode" }), false);
  assert.equal(normalizeEnvSim({ vision: "TRITANOPIA" }).vision, "tritanopia");

  // Filter targets body only so #dsh-redline-host stays unfiltered
  const deutRule = buildVisionFilterRule("deuteranopia");
  assert.match(deutRule, new RegExp(`body \\{ filter: url\\(#${visionFilterIdFor("deuteranopia")}\\) !important; \\}`));
  const blurRule = buildVisionFilterRule("blur");
  assert.match(blurRule, /body \{ filter: blur\(2\.2px\) !important; \}/);
  assert.equal(buildVisionFilterRule("none"), "");

  const envCss = buildPageEnvCss({ vision: "protanopia" });
  assert.match(envCss, /body \{ filter: url\(#dsh-rl-vision-protanopia\) !important; \}/);

  const built = buildPinSimState({
    envSim: { colorScheme: "auto", zoom: 1, textSpacing: false, reducedMotion: false, vision: "deuteranopia" },
  });
  const transport = serializeSimStateForTransport(built);
  assert.deepEqual(transport, { vision: "deuteranopia" });
  assert.equal(formatSimStateSummary(transport), "Deuteranopia");

  // Verify createPageEnvController mounts and cleans up hidden SVG filter definitions
  const attrs = new Map();
  const children = [];
  const makeNode = (tag) => {
    const nodeAttrs = new Map();
    const node = {
      tagName: tag,
      id: "",
      textContent: "",
      style: {},
      parentNode: null,
      children: [],
      setAttribute(k, v) {
        nodeAttrs.set(k, String(v));
        if (k === "id") this.id = String(v);
      },
      getAttribute(k) {
        return nodeAttrs.has(k) ? nodeAttrs.get(k) : null;
      },
      appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) this.children.splice(idx, 1);
        child.parentNode = null;
      },
      remove() {
        if (this.parentNode) this.parentNode.removeChild(this);
      },
    };
    return node;
  };
  const clsSet = new Set();
  const docEl = {
    style: { colorScheme: "", zoom: "", fontSize: "" },
    children,
    classList: {
      contains: (c) => clsSet.has(c),
      toggle: (c, f) => (f ? clsSet.add(c) : clsSet.delete(c)),
    },
    hasAttribute: (k) => attrs.has(k),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    setAttribute: (k, v) => attrs.set(k, String(v)),
    removeAttribute: (k) => attrs.delete(k),
    appendChild(child) {
      child.parentNode = this;
      children.push(child);
      return child;
    },
    removeChild(child) {
      const idx = children.indexOf(child);
      if (idx >= 0) children.splice(idx, 1);
      child.parentNode = null;
    },
  };
  const head = makeNode("HEAD");
  const fakeDoc = {
    documentElement: docEl,
    body: { style: { zoom: "" } },
    head,
    styleSheets: [],
    getElementById: (id) =>
      children.find((c) => c.id === id) || head.children.find((c) => c.id === id) || null,
    createElement: (tag) => makeNode(tag.toUpperCase()),
    createElementNS: (_ns, tag) => makeNode(tag),
  };

  const ctrl = createPageEnvController(fakeDoc);
  ctrl.apply({ vision: "deuteranopia" });
  assert.equal(attrs.get("data-lr-vision"), "deuteranopia");
  assert.ok(children.some((c) => c.id === VISION_SVG_HOST_ID), "SVG filter definitions should be mounted");

  // Reset removes SVG defs & attribute
  ctrl.reset();
  assert.equal(attrs.has("data-lr-vision"), false);
  assert.equal(children.some((c) => c.id === VISION_SVG_HOST_ID), false);
});

