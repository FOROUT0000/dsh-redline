import test from "node:test";
import assert from "node:assert/strict";
import {
  getCssomIndex,
  queryMatchingVarTokens,
  invalidateCssomIndex,
  disposeCssomIndex,
} from "./cssom-index.js";
import { extractRelevantClassesAndTokens } from "./handoff-context.js";
import { collectCustomProps, buildForceRules } from "./css-engine.js";

function makeStyleDecl(props = {}, cssTextOverride = null) {
  const entries = Object.entries(props);
  const style = {
    length: entries.length,
    cssText: cssTextOverride ?? entries.map(([k, v]) => `${k}: ${v};`).join(" "),
    getPropertyValue: (name) => (name in props ? String(props[name]) : ""),
  };
  for (let i = 0; i < entries.length; i += 1) {
    style[i] = entries[i][0];
  }
  return style;
}

function makeStyleRule(selectorText, props = {}, cssTextOverride = null) {
  return {
    type: 1,
    selectorText,
    style: makeStyleDecl(props, cssTextOverride),
  };
}

function makeLayerRule(name, cssRules) {
  // Real browser CSSLayerBlockRule has type === 0, name string, and cssRules list
  class CSSLayerBlockRule {
    constructor() {
      this.type = 0;
      this.name = name;
      this.cssRules = cssRules;
    }
  }
  return new CSSLayerBlockRule();
}

function makeMediaRule(conditionText, cssRules) {
  return {
    type: 4,
    conditionText,
    media: { mediaText: conditionText },
    cssRules,
  };
}

function makeSupportsRule(conditionText, cssRules) {
  return {
    type: 12,
    conditionText,
    cssRules,
  };
}

function makeMockElement({ id = "", tag = "button", classes = [], matchesFn = null, ownerDocument = null }) {
  const classSet = new Set(classes);
  let matchCalls = 0;
  const el = {
    nodeType: 1,
    id,
    tagName: tag.toUpperCase(),
    classList: classes,
    ownerDocument,
    getAttribute: () => "",
    matches(sel) {
      matchCalls += 1;
      if (matchesFn) return matchesFn(sel);
      if (sel.startsWith("#")) return sel.slice(1) === id;
      if (sel.startsWith(".")) {
        const clean = sel.slice(1).replace(/\\([^0-9a-fA-F\s])/g, "$1");
        return classSet.has(clean);
      }
      return sel.toLowerCase() === tag.toLowerCase();
    },
    getMatchCalls: () => matchCalls,
    resetMatchCalls: () => { matchCalls = 0; },
  };
  return el;
}

test("cssom-index recursively indexes Tailwind v4 @layer, @media, @supports, and @import rules and buckets selectors for O(1) pin lookup", () => {
  const tailwindRules = [];
  // Generate 1,000 unrelated Tailwind utility rules referencing var(--...)
  for (let i = 0; i < 1000; i += 1) {
    tailwindRules.push(makeStyleRule(`.tw-unused-${i}`, { color: `var(--unused-color-${i})` }));
  }
  // Target utilities inside @layer utilities (including escaped Tailwind v4 class name!)
  tailwindRules.push(makeStyleRule(".p-2\\.5", { padding: "var(--spacing-compact)" }));
  tailwindRules.push(makeStyleRule(".bg-brand", { "background-color": "var(--color-brand-600)" }));
  tailwindRules.push(makeStyleRule(".bg-brand:hover", { "background-color": "var(--color-brand-700)" }));

  const importedSheet = {
    cssRules: [
      makeLayerRule("theme", [
        makeStyleRule(":root", {
          "--color-brand-600": "#c81424",
          "--color-brand-700": "#a60e1c",
          "--spacing-compact": "0.625rem",
          "--rl-internal-ignore": "#000",
        }),
      ]),
    ],
  };

  const doc = {
    head: { nodeType: 1, tagName: "HEAD" },
    documentElement: { nodeType: 1, tagName: "HTML" },
    defaultView: {
      matchMedia: (q) => ({ matches: q.includes("min-width: 768px") }),
      getComputedStyle: () => makeStyleDecl({
        "--color-brand-600": "#c81424",
        "--color-brand-700": "#a60e1c",
        "--spacing-compact": "0.625rem",
        "--desktop-gap": "24px",
        "--mobile-only": "8px",
      }),
    },
    styleSheets: [
      {
        cssRules: [
          { type: 3, styleSheet: importedSheet },
          makeLayerRule("utilities", tailwindRules),
          makeMediaRule("(min-width: 768px)", [
            makeSupportsRule("(display: grid)", [
              makeStyleRule(".bg-brand", { gap: "var(--desktop-gap)" }),
              makeStyleRule(".bg-brand:focus", { outline: "2px solid var(--color-brand-600)" }),
            ]),
          ]),
          makeMediaRule("(max-width: 480px)", [
            makeStyleRule(".bg-brand", { gap: "var(--mobile-only)" }),
            makeStyleRule(".bg-brand:hover", { opacity: "0.5" }),
          ]),
        ],
      },
      // Internal Redline force stylesheet must be ignored
      {
        ownerNode: { dataset: { rlForce: "1" } },
        cssRules: [makeStyleRule(".bg-brand", { "--rl-force-leak": "1", color: "var(--should-skip)" })],
      },
    ],
  };

  const el = makeMockElement({
    tag: "button",
    classes: ["bg-brand", "p-2.5"],
    ownerDocument: doc,
  });

  // 1) extractRelevantClassesAndTokens finds @layer + active @media tokens while calling el.matches() on < 10 candidates (not 1,000+!)
  const res = extractRelevantClassesAndTokens(el, { maxTokens: 10 });
  assert.ok(res.tokens.some((t) => t.startsWith("--color-brand-600")), "finds token inside @layer utilities");
  assert.ok(res.tokens.some((t) => t.startsWith("--spacing-compact")), "unescapes Tailwind v4 .p-2\\.5 class");
  assert.ok(res.tokens.some((t) => t.startsWith("--desktop-gap")), "descends into active @media + @supports");
  assert.equal(res.tokens.some((t) => t.includes("--mobile-only")), false, "skips inactive @media query");
  assert.equal(res.tokens.some((t) => t.includes("--should-skip")), false, "skips internal data-rl-force sheet");
  assert.ok(el.getMatchCalls() <= 10, `expected <= 10 el.matches() calls via inverted index, got ${el.getMatchCalls()}`);

  // 2) collectCustomProps finds @layer theme :root tokens via the exact same cached index (buildCount stays 1!)
  const props = collectCustomProps(el, doc);
  const propNames = props.tokens.map((t) => t.name);
  assert.ok(propNames.includes("--color-brand-600"));
  assert.ok(propNames.includes("--spacing-compact"));
  assert.equal(propNames.includes("--rl-internal-ignore"), false);
  assert.equal(getCssomIndex(doc).stats.buildCount, 1, "index built only once per session");

  // 3) buildForceRules discovers :hover and :focus inside @layer utilities & active @media, skipping inactive @media
  const forcedCss = buildForceRules(el, ["hover", "focus"], doc);
  assert.ok(forcedCss.includes("--color-brand-700"), "extracts :hover from @layer utilities");
  assert.ok(forcedCss.includes("2px solid var(--color-brand-600)"), "extracts :focus from nested @media/@supports");
  assert.equal(forcedCss.includes("opacity: 0.5"), false, "excludes inactive @media :hover rule");

  disposeCssomIndex(doc);
});

test("cssom-index caches across repeated queries and invalidates via MutationObserver on <head> (ignoring internal force styles)", () => {
  const callbacks = [];
  let disconnected = false;
  const origMO = globalThis.MutationObserver;
  globalThis.MutationObserver = class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      callbacks.push(cb);
    }
    observe() {}
    disconnect() {
      disconnected = true;
    }
  };

  try {
    const dynamicRules = [makeStyleRule(":root", { "--token-v1": "#111111" })];
    const doc = {
      head: { nodeType: 1, tagName: "HEAD" },
      documentElement: { nodeType: 1, tagName: "HTML" },
      styleSheets: [{ cssRules: dynamicRules }],
    };

    const idx1 = getCssomIndex(doc);
    assert.equal(idx1.stats.buildCount, 1);
    assert.equal(idx1.customProps.get("--token-v1"), "#111111");

    // Repeated call reuses cache without rebuilding
    const idx2 = getCssomIndex(doc);
    assert.equal(idx2, idx1);
    assert.equal(idx2.stats.buildCount, 1);

    // Mutation from Redline's own forced-state style node must NOT invalidate the cache
    callbacks[0]([
      {
        type: "childList",
        target: doc.head,
        addedNodes: [{ nodeType: 1, tagName: "STYLE", dataset: { rlForce: "1" } }],
        removedNodes: [],
      },
    ]);
    assert.equal(getCssomIndex(doc), idx1, "internal force style mutation must not invalidate cache");

    // Real <style> node mutation in <head> marks cache dirty and triggers rebuild on next access
    dynamicRules.push(makeStyleRule(":root", { "--token-v2": "#222222" }));
    callbacks[0]([
      {
        type: "childList",
        target: doc.head,
        addedNodes: [{ nodeType: 1, tagName: "STYLE", dataset: {} }],
        removedNodes: [],
      },
    ]);
    const idx3 = getCssomIndex(doc);
    assert.equal(idx3.stats.buildCount, 2);
    assert.equal(idx3.customProps.get("--token-v2"), "#222222");

    // Explicit invalidateCssomIndex forces clean rebuild
    invalidateCssomIndex(doc);
    assert.equal(getCssomIndex(doc).stats.buildCount, 3);

    // disposeCssomIndex disconnects MutationObserver
    disposeCssomIndex(doc);
    assert.equal(disconnected, true);
  } finally {
    globalThis.MutationObserver = origMO;
  }
});

test("cssom-index skips per-call cssRules metadata scans while tick-fresh or within MutationObserver cooldown, yet detects adoptedStyleSheets and silent insertRule", async () => {
  const origMO = globalThis.MutationObserver;
  const origPerfNow = globalThis.performance?.now;
  let now = 1000;
  globalThis.MutationObserver = class MockMutationObserver {
    observe() {}
    disconnect() {}
  };
  if (globalThis.performance) {
    globalThis.performance.now = () => now;
  }

  try {
    let cssRulesReads = 0;
    let crossOriginThrows = 0;
    const baseRules = [makeStyleRule(":root", { "--brand-a": "#111" })];
    const trackedSheet = {
      get cssRules() {
        cssRulesReads += 1;
        return baseRules;
      },
    };
    const crossOriginSheet = {
      get cssRules() {
        crossOriginThrows += 1;
        throw new Error("SecurityError: cross-origin stylesheet");
      },
    };
    const adopted = [];
    const doc = {
      head: { nodeType: 1, tagName: "HEAD" },
      documentElement: { nodeType: 1, tagName: "HTML" },
      styleSheets: [trackedSheet, crossOriginSheet],
      adoptedStyleSheets: adopted,
    };

    // Initial build reads cssRules during walk + captureMeta
    const idx1 = getCssomIndex(doc);
    assert.equal(idx1.stats.buildCount, 1);
    const readsAfterBuild = cssRulesReads;
    const throwsAfterBuild = crossOriginThrows;

    // 1) 50 same-tick calls must return immediately in O(1) with ZERO cssRules reads
    for (let i = 0; i < 50; i += 1) {
      assert.strictEqual(getCssomIndex(doc), idx1);
    }
    assert.equal(cssRulesReads, readsAfterBuild, "same-tick cache hits must not read sheet.cssRules");
    assert.equal(crossOriginThrows, throwsAfterBuild, "same-tick cache hits must not re-throw on cross-origin sheets");

    // 2) Next microtask tick within observer cooldown (< 250ms): still ZERO cssRules reads
    await Promise.resolve();
    now += 50;
    assert.strictEqual(getCssomIndex(doc), idx1);
    assert.equal(cssRulesReads, readsAfterBuild, "observed doc within cooldown window must skip cssRules metadata scan");
    assert.equal(crossOriginThrows, throwsAfterBuild);

    // 3) Adding an adoptedStyleSheet is detected immediately on the next tick without waiting for cooldown
    await Promise.resolve();
    now += 10;
    adopted.push({ cssRules: [makeStyleRule(":root", { "--adopted-token": "#22c55e" })] });
    const idx2 = getCssomIndex(doc);
    assert.equal(idx2.stats.buildCount, 2, "adoptedStyleSheets push must trigger rebuild on next tick");
    assert.equal(idx2.customProps.get("--adopted-token"), "#22c55e");

    // 4) Adding an internal Redline <style data-rl-force="1"> does NOT trigger a rebuild
    await Promise.resolve();
    now += 10;
    doc.styleSheets.push({ ownerNode: { dataset: { rlForce: "1" } }, cssRules: [makeStyleRule(".x", { color: "red" })] });
    assert.strictEqual(getCssomIndex(doc), idx2, "internal force stylesheet addition must not rebuild CSSOM index");
    assert.equal(idx2.stats.buildCount, 2);

    // 5) Once cooldown elapses (>= 250ms), silent CSSOM insertRule() is detected AND unchanged cross-origin sheet does not re-throw
    const throwsBeforeCooldown = crossOriginThrows;
    await Promise.resolve();
    now += 300;
    // First check with no rule changes: verifies cross-origin sheet is skipped (0 new throws)
    assert.strictEqual(getCssomIndex(doc), idx2);
    assert.equal(crossOriginThrows, throwsBeforeCooldown, "unchanged cross-origin stylesheet must not re-throw SecurityError on recheck");

    // Now simulate silent CSS-in-JS insertRule() and advance cooldown again
    await Promise.resolve();
    now += 300;
    baseRules.push(makeStyleRule(":root", { "--css-in-js": "#38bdf8" }));
    const idx3 = getCssomIndex(doc);
    assert.equal(idx3.stats.buildCount, 3, "silent insertRule must be picked up after observer cooldown");
    assert.equal(idx3.customProps.get("--css-in-js"), "#38bdf8");

    disposeCssomIndex(doc);
  } finally {
    globalThis.MutationObserver = origMO;
    if (globalThis.performance && origPerfNow) {
      globalThis.performance.now = origPerfNow;
    }
  }
});

