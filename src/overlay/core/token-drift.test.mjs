import test from "node:test";
import assert from "node:assert/strict";
import {
  parseAnyColor,
  rgbToOklab,
  oklabDistance,
  parseCssLengthPx,
  normalizeFontFamily,
  classifyRootToken,
  buildTokenizedPropIndex,
  createTokenDriftCollector,
  analyzeTokenDrift,
  applyTokenDriftClusterLive,
  buildTokenDriftRefactorPlan,
} from "./token-drift.js";
import { getCssomIndex, disposeCssomIndex } from "./cssom-index.js";

function makeFakeElement(tag, id, classes = [], text = "", styleMap = {}) {
  const inline = new Map(Object.entries(styleMap));
  const el = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    id,
    isConnected: true,
    classList: classes,
    childNodes: text ? [{ nodeType: 3, textContent: text }] : [],
    parentElement: null,
    style: {
      getPropertyValue: (p) => inline.get(p) || "",
      getPropertyPriority: () => "",
      setProperty: (p, v) => inline.set(p, String(v)),
      removeProperty: (p) => inline.delete(p),
    },
    matches(sel) {
      return sel.split(",").some((part) => {
        const clean = part.trim();
        if (clean.startsWith("#")) return clean.slice(1) === id;
        if (clean.startsWith(".")) return classes.includes(clean.slice(1));
        return clean.toLowerCase() === tag.toLowerCase();
      });
    },
  };
  return el;
}

test("OKLab perceptual distance groups near-identical slates (#6b7280, #6d7280, #717684) and separates distinct hues", () => {
  const d1 = oklabDistance("#6b7280", "#6d7280");
  const d2 = oklabDistance("#6b7280", "#717684");
  const d3 = oklabDistance("#6b7280", "#767d8b");
  const dFar = oklabDistance("#6b7280", "#c81424");

  assert.ok(d1 > 0 && d1 < 0.015, `expected tiny ΔE_OK between #6b7280 and #6d7280, got ${d1}`);
  assert.ok(d2 < 0.03, `expected small ΔE_OK between #6b7280 and #717684, got ${d2}`);
  assert.ok(d3 < 0.048, `expected close ΔE_OK to --ink-muted #767d8b, got ${d3}`);
  assert.ok(dFar > 0.18, `expected large ΔE_OK to brand red #c81424, got ${dFar}`);

  // CSS Color 4 oklch() support
  const parsedOklch = parseAnyColor("oklch(55% 0.025 264)");
  assert.ok(parsedOklch);
  assert.ok(oklabDistance(parsedOklch, "#6b7280") < 0.05);
  assert.ok(rgbToOklab("#ffffff").L > 0.99);
});

test("analyzeTokenDrift consolidates near-duplicate off-palette colors even when no :root token is close", () => {
  const rootTokens = {
    color: [classifyRootToken("--ink-primary", "#14161b")],
    radius: [],
    spacing: [],
    fontFamily: [],
    fontSize: [],
    total: 1,
  };
  const collector = createTokenDriftCollector(rootTokens, null, { cssPath: (el) => `#${el.id}` });
  const a = makeFakeElement("div", "badge-a", [], "A");
  const b = makeFakeElement("div", "badge-b", [], "B");
  const base = {
    display: "block",
    visibility: "visible",
    opacity: "1",
    color: "rgb(20, 22, 27)",
    borderTopWidth: "0px",
    borderTopStyle: "none",
    borderTopColor: "rgba(0,0,0,0)",
    borderTopLeftRadius: "0px",
    rowGap: "normal",
    columnGap: "normal",
    paddingTop: "0px",
    paddingRight: "0px",
    paddingBottom: "0px",
    paddingLeft: "0px",
    fontFamily: "sans-serif",
    fontSize: "14px",
  };
  collector.sampleElement(a, { ...base, backgroundColor: "rgb(124, 58, 237)" }, { width: 80, height: 24 });
  collector.sampleElement(b, { ...base, backgroundColor: "rgb(131, 64, 240)" }, { width: 80, height: 24 });

  const report = analyzeTokenDrift(collector, rootTokens);
  const purpleCluster = report.clusters.find((c) => c.category === "color");
  assert.ok(purpleCluster, "expected purple near-duplicate consolidation cluster");
  assert.equal(purpleCluster.target.kind, "consolidate");
  assert.equal(purpleCluster.variants.length, 2);
});

test("classifyRootToken categorizes colors, radii, spacing, font-family, and font-size tokens while ignoring internal vars", () => {
  assert.equal(classifyRootToken("--rl-ink", "#e11d2e"), null);
  assert.equal(classifyRootToken("--lr-bg", "#000000"), null);
  assert.equal(classifyRootToken("--shadow-soft", "0 10px 30px rgba(0,0,0,0.1)"), null);

  const inkMuted = classifyRootToken("--ink-muted", "#767d8b");
  assert.equal(inkMuted.category, "color");
  assert.equal(inkMuted.role, "text");
  assert.equal(inkMuted.cssVar, "var(--ink-muted)");

  const radSm = classifyRootToken("--radius-sm", "8px");
  assert.equal(radSm.category, "radius");
  assert.equal(radSm.px, 8);

  const space4 = classifyRootToken("--space-4", "1rem", 16);
  assert.equal(space4.category, "spacing");
  assert.equal(space4.px, 16);

  const fontSans = classifyRootToken("--font-sans", '"DM Sans", system-ui, sans-serif');
  assert.equal(fontSans.category, "fontFamily");
  assert.equal(fontSans.primary, "DM Sans");

  const textSm = classifyRootToken("--text-sm", "14px");
  assert.equal(textSm.category, "fontSize");
  assert.equal(textSm.px, 14);

  assert.equal(parseCssLengthPx("1.5rem", 16), 24);
  assert.equal(normalizeFontFamily('"Inter", -apple-system, sans-serif').primary, "Inter");
});

test("analyzeTokenDrift groups #6b7280, #6d7280, #717684 into one cluster aligned to :root --ink-muted and skips already-tokenized elements", () => {
  const rootTokens = {
    color: [
      classifyRootToken("--ink-primary", "#14161b"),
      classifyRootToken("--ink-muted", "#767d8b"),
      classifyRootToken("--brand-vermilion", "#c81424"),
      classifyRootToken("--surface-card", "#ffffff"),
    ],
    radius: [
      classifyRootToken("--radius-sm", "8px"),
      classifyRootToken("--radius-md", "12px"),
      classifyRootToken("--radius-lg", "16px"),
    ],
    spacing: [
      classifyRootToken("--space-2", "8px"),
      classifyRootToken("--space-3", "12px"),
      classifyRootToken("--space-4", "16px"),
    ],
    fontFamily: [
      classifyRootToken("--font-sans", '"DM Sans", system-ui, sans-serif'),
      classifyRootToken("--font-mono", '"JetBrains Mono", monospace'),
    ],
    fontSize: [
      classifyRootToken("--text-xs", "12px"),
      classifyRootToken("--text-sm", "14px"),
      classifyRootToken("--text-base", "15px"),
    ],
    total: 15,
  };

  // Mark `.tokenized` as already using var(--...) for color & border-radius
  const tokenizedIndex = new Map([
    ["color", [".tokenized"]],
    ["border-radius", [".tokenized"]],
    ["font-family", [".tokenized"]],
    ["font-size", [".tokenized"]],
  ]);

  const collector = createTokenDriftCollector(rootTokens, tokenizedIndex, {
    cssPath: (el) => `#${el.id}`,
  });

  const e1 = makeFakeElement("span", "chip-1", ["drift-chip"], "Meta A");
  const e2 = makeFakeElement("span", "chip-2", ["drift-chip"], "Meta B");
  const e3 = makeFakeElement("span", "chip-3", ["drift-chip"], "Meta C");
  const eTok = makeFakeElement("span", "chip-ok", ["tokenized"], "Clean");

  const baseCs = {
    display: "inline-flex",
    visibility: "visible",
    opacity: "1",
    backgroundColor: "rgba(0, 0, 0, 0)",
    borderTopWidth: "0px",
    borderTopStyle: "none",
    borderTopColor: "rgba(0, 0, 0, 0)",
    rowGap: "normal",
    columnGap: "normal",
    paddingTop: "0px",
    paddingRight: "0px",
    paddingBottom: "0px",
    paddingLeft: "0px",
    fontFamily: '"DM Sans", sans-serif',
    fontSize: "14px",
  };
  const rect = { width: 120, height: 30 };

  // Three near-duplicate grays + near-duplicate radii (9px, 10px, 11px) + off-scale spacing (14px) + off-token font
  collector.sampleElement(e1, { ...baseCs, color: "rgb(107, 114, 128)", borderTopLeftRadius: "9px", paddingTop: "14px", paddingBottom: "14px", fontFamily: '"Inter", sans-serif', fontSize: "13px" }, rect);
  collector.sampleElement(e2, { ...baseCs, color: "rgb(109, 114, 128)", borderTopLeftRadius: "10px", paddingTop: "13px", paddingBottom: "13px", fontFamily: '"Inter", sans-serif', fontSize: "13.5px" }, rect);
  collector.sampleElement(e3, { ...baseCs, color: "rgb(113, 118, 132)", borderTopLeftRadius: "11px", rowGap: "14px", fontFamily: '"DM Sans", sans-serif', fontSize: "13px" }, rect);
  // Already tokenized element must NOT appear in drift clusters
  collector.sampleElement(eTok, { ...baseCs, color: "rgb(118, 125, 139)", borderTopLeftRadius: "8px" }, rect);

  const report = analyzeTokenDrift(collector, rootTokens);

  assert.ok(report.consistencyScore > 0 && report.consistencyScore < 100);
  assert.equal(report.rootTokens.total, 15);

  // Verify color cluster grouped all 3 near-duplicate slates and mapped to --ink-muted
  const colorCluster = report.clusters.find((c) => c.category === "color");
  assert.ok(colorCluster, "expected color drift cluster");
  assert.equal(colorCluster.kind, "near-duplicate");
  assert.deepEqual(
    colorCluster.variants.map((v) => v.value).sort(),
    ["#6b7280", "#6d7280", "#717684"]
  );
  assert.equal(colorCluster.target.name, "--ink-muted");
  assert.equal(colorCluster.target.cssValue, "var(--ink-muted)");
  assert.equal(colorCluster.selectors.includes("#chip-ok"), false);

  // Verify radius cluster grouped 9px, 10px, 11px and matched --radius-md (12px) or --radius-sm (8px)
  const radiusCluster = report.clusters.find((c) => c.category === "radius");
  assert.ok(radiusCluster, "expected radius drift cluster");
  assert.equal(radiusCluster.variants.length, 3);
  assert.ok(["--radius-sm", "--radius-md"].includes(radiusCluster.target.name));

  // Verify spacing cluster grouped 13px & 14px
  const spacingCluster = report.clusters.find((c) => c.category === "spacing");
  assert.ok(spacingCluster, "expected spacing drift cluster");
  assert.ok(["--space-3", "--space-4"].includes(spacingCluster.target.name));

  // Verify typography clusters (off-token Inter -> --font-sans, 13px/13.5px -> --text-sm)
  const fontFamCluster = report.clusters.find((c) => c.category === "font" && c.subCategory === "font-family");
  assert.ok(fontFamCluster, "expected font-family drift cluster");
  assert.equal(fontFamCluster.target.name, "--font-sans");

  const fontSizeCluster = report.clusters.find((c) => c.category === "font" && c.subCategory === "font-size");
  assert.ok(fontSizeCluster, "expected font-size drift cluster");
  assert.equal(fontSizeCluster.target.name, "--text-sm");

  // Live preview apply + clean revert
  const applied = applyTokenDriftClusterLive(colorCluster);
  assert.equal(applied.appliedCount, 3);
  assert.equal(e1.style.getPropertyValue("color"), "var(--ink-muted)");
  assert.equal(e2.style.getPropertyValue("color"), "var(--ink-muted)");
  assert.equal(e3.style.getPropertyValue("color"), "var(--ink-muted)");
  applied.revert();
  assert.equal(e1.style.getPropertyValue("color"), "");

  // Single unified refactoring plan builder
  const plan = buildTokenDriftRefactorPlan(report, [colorCluster.id, radiusCluster.id]);
  assert.equal(plan.tokenDriftPlan.clusterCount, 2);
  assert.equal(plan.tokenDriftPlan.driftedVariantCount, 6);
  assert.equal(plan.changes.length, 2);
  assert.ok(plan.comment.includes("Design System Token Drift Refactoring Plan"));
  assert.equal(plan.tokenDriftPlan.clusters[0].targetToken, "--ink-muted");
});

test("token-drift reuses cssom-index buckets, memoizes inherited ancestors, and skips cssPath after 10 selectors", () => {
  const mkDecl = (props) => {
    const entries = Object.entries(props);
    const st = {
      length: entries.length,
      cssText: entries.map(([k, v]) => `${k}: ${v};`).join(" "),
      getPropertyValue: (p) => (p in props ? String(props[p]) : ""),
    };
    entries.forEach(([k], i) => { st[i] = k; });
    return st;
  };
  const rules = [];
  for (let i = 0; i < 400; i += 1) {
    rules.push({ type: 1, selectorText: `.unrelated-${i}`, style: mkDecl({ color: "var(--unused)" }) });
  }
  rules.push({ type: 1, selectorText: ".tok-root", style: mkDecl({ color: "var(--ink-primary)", "font-family": "var(--font-sans)" }) });

  const doc = {
    head: { nodeType: 1, tagName: "HEAD" },
    styleSheets: [{ cssRules: rules }],
  };

  // Warm cssom-index once, then buildTokenizedPropIndex must reuse the same build without re-walking
  const idx = getCssomIndex(doc);
  assert.equal(idx.stats.buildCount, 1);
  const tokIndex = buildTokenizedPropIndex(doc, null);
  assert.equal(getCssomIndex(doc).stats.buildCount, 1);

  const rootTokens = {
    color: [classifyRootToken("--ink-primary", "#14161b")],
    radius: [],
    spacing: [],
    fontFamily: [classifyRootToken("--font-sans", '"DM Sans", sans-serif')],
    fontSize: [],
    total: 2,
  };

  let cssPathCalls = 0;
  let parentMatchCalls = 0;
  const parent = makeFakeElement("section", "tok-parent", ["tok-root"]);
  const origParentMatches = parent.matches.bind(parent);
  parent.matches = (sel) => { parentMatchCalls += 1; return origParentMatches(sel); };

  const mid = makeFakeElement("div", "mid-wrap", ["plain-wrap"]);
  mid.parentElement = parent;

  const baseCs = {
    display: "block",
    visibility: "visible",
    opacity: "1",
    color: "rgb(20, 22, 27)",
    backgroundColor: "rgb(180, 30, 60)", // untokenized hardcoded bg
    borderTopWidth: "0px",
    borderTopStyle: "none",
    borderTopColor: "rgba(0,0,0,0)",
    borderTopLeftRadius: "0px",
    rowGap: "normal",
    columnGap: "normal",
    paddingTop: "0px",
    paddingRight: "0px",
    paddingBottom: "0px",
    paddingLeft: "0px",
    fontFamily: '"DM Sans", sans-serif',
    fontSize: "14px",
  };

  const getStyle = () => baseCs;
  const collector = createTokenDriftCollector(rootTokens, tokIndex, {
    cssPath: (el) => { cssPathCalls += 1; return `#${el.id}`; },
  });

  let childMatchCalls = 0;
  for (let i = 0; i < 40; i += 1) {
    const child = makeFakeElement("span", `leaf-${i}`, ["leaf"], `Item ${i}`);
    child.parentElement = mid;
    const origChildMatches = child.matches.bind(child);
    child.matches = (sel) => { childMatchCalls += 1; return origChildMatches(sel); };
    collector.sampleElement(child, baseCs, { width: 80, height: 20 }, getStyle);
  }

  // Subject bucketing skips all 400 `.unrelated-*` rules completely
  assert.equal(childMatchCalls, 0, `expected 0 matches() calls for non-matching class, got ${childMatchCalls}`);
  // WeakMap ancestor memoization evaluates parent only once per inherited prop (color + font-family), NOT 40x!
  assert.ok(parentMatchCalls >= 2 && parentMatchCalls <= 4, `expected 2..4 parent matches() calls with WeakMap memoization, got ${parentMatchCalls}`);
  // Lazy getSelector() + per-element WeakMap cache calls cssPath at most 10 times across 40 elements
  assert.equal(cssPathCalls, 10, `expected exactly 10 cssPath() calls for capped buckets, got ${cssPathCalls}`);

  const snap = collector.snapshot();
  // All 40 children inherited tokenized color & font-family from .tok-root
  assert.equal(snap.buckets.color.get("#14161b").tokenizedCount, 40);
  assert.equal(snap.buckets.color.get("#b41e3c").selectors.length, 10);
  assert.equal(snap.buckets.color.get("#b41e3c").count, 40);

  disposeCssomIndex(doc);
});

test("clusterCompleteLinkage handles 75 distinct colors via distance matrix quickly and respects complete-linkage diameter", () => {
  const rootTokens = { color: [], radius: [], spacing: [], fontFamily: [], fontSize: [], total: 0 };
  const collector = createTokenDriftCollector(rootTokens, null, { cssPath: (el) => `#${el.id}` });
  const baseCs = {
    display: "block",
    visibility: "visible",
    opacity: "1",
    color: "rgb(20, 22, 27)",
    borderTopWidth: "0px",
    borderTopStyle: "none",
    borderTopColor: "rgba(0,0,0,0)",
    borderTopLeftRadius: "0px",
    rowGap: "normal",
    columnGap: "normal",
    paddingTop: "0px",
    paddingRight: "0px",
    paddingBottom: "0px",
    paddingLeft: "0px",
    fontFamily: "sans-serif",
    fontSize: "14px",
  };
  // Create 25 well-separated hue groups x 3 tight variants = 75 distinct off-palette colors
  let idx = 0;
  for (let g = 0; g < 25; g += 1) {
    const r = (g * 53) % 220 + 16;
    const gr = (g * 97 + 40) % 220 + 16;
    const b = (g * 131 + 80) % 220 + 16;
    for (let v = 0; v < 3; v += 1) {
      const el = makeFakeElement("div", `c-${idx++}`, [], "x");
      collector.sampleElement(el, { ...baseCs, backgroundColor: `rgb(${r + v}, ${gr + v}, ${b})` }, { width: 40, height: 20 });
    }
  }

  const t0 = performance.now();
  const report = analyzeTokenDrift(collector, rootTokens);
  const elapsedMs = performance.now() - t0;

  assert.ok(elapsedMs < 200, `expected matrix clustering for 75 colors < 200ms, took ${elapsedMs.toFixed(1)}ms`);
  const colorClusters = report.clusters.filter((c) => c.category === "color");
  assert.ok(colorClusters.length >= 10, `expected multiple separated color clusters, got ${colorClusters.length}`);
  // Every cluster must satisfy complete-linkage threshold (max pairwise OKLab distance <= 0.055)
  for (const cl of colorClusters) {
    for (let i = 0; i < cl.variants.length; i += 1) {
      for (let j = i + 1; j < cl.variants.length; j += 1) {
        assert.ok(
          oklabDistance(cl.variants[i].value, cl.variants[j].value) <= 0.055 + 1e-9,
          `complete-linkage violated between ${cl.variants[i].value} and ${cl.variants[j].value}`
        );
      }
    }
  }
});
