import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseColor, colorDistanceRgb, evaluateLiveContrast } from "./color-a11y.js";
import {
  classifyDesignToken,
  buildTokenCatalog,
  suggestTokensForProp,
  findAccessibleColorToken,
  parseComputedTrackSizes,
  computeGridTrackOverlay,
  computeFlexOverlay,
  extractVarTokenName,
  parseBackdropFilter,
  serializeBackdropFilter,
  parseShadowLayers,
  serializeShadowLayers,
  parseGridColumnTracks,
  serializeGridColumnTracks,
} from "./workbench-engine.js";
import {
  detectUtilityFramework,
  buildUtilityClassDiff,
  buildResponsiveStyleContext,
} from "./tailwind-diff.js";

describe("Style Workbench: Real Page Design Token Engine", () => {
  const sampleCatalog = buildTokenCatalog(
    [
      { name: "--color-primary", value: "#c81424", isRoot: true },
      { name: "--ink-primary", value: "#14161b", isRoot: true },
      { name: "--ink-muted", value: "#767d8b", isRoot: true },
      { name: "--surface-card", value: "#ffffff", isRoot: true },
      { name: "--line-hair", value: "rgba(20, 22, 27, 0.1)", isRoot: true },
      { name: "--space-2", value: "8px", isRoot: true },
      { name: "--space-4", value: "16px", isRoot: true },
      { name: "--space-6", value: "1.5rem", isRoot: true },
      { name: "--radius-sm", value: "8px", isRoot: true },
      { name: "--radius-md", value: "12px", isRoot: true },
      { name: "--font-display", value: '"Bricolage Grotesque", sans-serif', isRoot: true },
      { name: "--text-base", value: "15px", isRoot: true },
      { name: "--shadow-soft", value: "0 10px 30px -12px rgba(17, 20, 28, 0.1)", isRoot: true },
      { name: "--rl-internal", value: "#ff00ff", isRoot: true },
    ],
    { rootPx: 16 }
  );

  it("classifies colors, spacing, radii, font sizes, font families, shadows and skips --rl-* internal vars", () => {
    assert.equal(sampleCatalog.all.some((t) => t.name === "--rl-internal"), false);
    assert.equal(classifyDesignToken("--color-primary", "#c81424").category, "color");
    assert.equal(classifyDesignToken("--space-4", "16px").category, "spacing");
    assert.equal(classifyDesignToken("--space-6", "1.5rem", 16).pxValue, 24);
    assert.equal(classifyDesignToken("--radius-md", "12px").category, "radius");
    assert.equal(classifyDesignToken("--text-base", "15px").category, "fontSize");
    assert.equal(classifyDesignToken("--font-display", '"Bricolage Grotesque", sans-serif').category, "fontFamily");
    assert.equal(classifyDesignToken("--shadow-soft", "0 10px 30px -12px rgba(17, 20, 28, 0.1)").category, "shadow");
  });

  it("suggests semantic var(--space-4) for 16px padding and var(--color-primary) for #c81424", () => {
    const padMatch = suggestTokensForProp("padding-top", "16px", sampleCatalog);
    assert.equal(padMatch.activeToken, null);
    assert.ok(padMatch.suggestions.length >= 1);
    assert.equal(padMatch.suggestions[0].token.varRef, "var(--space-4)");
    assert.equal(padMatch.suggestions[0].exact, true);

    const remMatch = suggestTokensForProp("gap", "24px", sampleCatalog);
    assert.equal(remMatch.suggestions[0].token.varRef, "var(--space-6)");
    assert.equal(remMatch.suggestions[0].exact, true);

    const colorMatch = suggestTokensForProp("color", "#c81424", sampleCatalog);
    assert.equal(colorMatch.suggestions[0].token.varRef, "var(--color-primary)");
    assert.equal(colorMatch.suggestions[0].exact, true);

    const nearColor = suggestTokensForProp("color", "#cc1828", sampleCatalog);
    assert.equal(nearColor.suggestions[0].token.varRef, "var(--color-primary)");
    assert.equal(nearColor.suggestions[0].exact, false);
  });

  it("suggests radius tokens for border-radius and marks active var(--...) usage", () => {
    const radMatch = suggestTokensForProp("border-radius", "12px", sampleCatalog);
    assert.equal(radMatch.suggestions[0].token.varRef, "var(--radius-md)");

    const active = suggestTokensForProp("color", "var(--color-primary)", sampleCatalog);
    assert.equal(active.activeToken?.name, "--color-primary");
    assert.equal(active.suggestions.length, 0);
    assert.equal(extractVarTokenName("var(--space-4, 16px)"), "--space-4");
  });

  it("finds accessible semantic :root color tokens meeting WCAG AA", () => {
    const pick = findAccessibleColorToken("color", "#ffffff", sampleCatalog, {
      minRatio: 4.5,
      preferColor: "#c81424",
    });
    assert.ok(pick);
    assert.equal(pick.token.varRef, "var(--color-primary)");
    assert.ok(pick.ratio >= 4.5);
  });
});

describe("Style Workbench: Visual Flex & CSS Grid Track Geometry", () => {
  it("parses computed CSS Grid track sizes and computes columns, rows, and gap gutters", () => {
    assert.deepEqual(parseComputedTrackSizes("572.5px 412px"), [572.5, 412]);
    assert.deepEqual(parseComputedTrackSizes("none"), []);

    const grid = computeGridTrackOverlay(
      { left: 100, top: 200, width: 640, height: 320 },
      {
        gridTemplateColumns: "300px 300px",
        gridTemplateRows: "140px 140px",
        columnGap: "20px",
        rowGap: "20px",
        paddingLeft: "10px",
        paddingRight: "10px",
        paddingTop: "10px",
        paddingBottom: "10px",
      }
    );
    assert.equal(grid.kind, "grid");
    assert.equal(grid.columns.length, 2);
    assert.equal(grid.columns[0].left, 110);
    assert.equal(grid.columns[0].width, 300);
    assert.equal(grid.colGaps.length, 1);
    assert.equal(grid.colGaps[0].left, 410);
    assert.equal(grid.colGaps[0].width, 20);
    assert.equal(grid.rows.length, 2);
    assert.equal(grid.rowGaps.length, 1);
    assert.equal(grid.rowGaps[0].height, 20);
    assert.match(grid.summary, /GRID 2×2 · 20px gap/);
  });

  it("computes Flexbox main-axis direction, cross-axis guide, item bounds, and gap gutters", () => {
    const flex = computeFlexOverlay(
      { left: 40, top: 80, width: 320, height: 60 },
      [
        { left: 48, top: 90, width: 100, height: 40 },
        { left: 164, top: 90, width: 120, height: 40 },
      ],
      {
        flexDirection: "row",
        justifyContent: "flex-start",
        alignItems: "center",
        gap: "16px",
        paddingLeft: "8px",
        paddingRight: "8px",
        paddingTop: "8px",
        paddingBottom: "8px",
      }
    );
    assert.equal(flex.kind, "flex");
    assert.equal(flex.directionArrow, "→");
    assert.equal(flex.items.length, 2);
    assert.equal(flex.gaps.length, 1);
    assert.equal(flex.gaps[0].gapPx, 16);
    assert.equal(flex.crossLine.orientation, "h");
    assert.equal(flex.crossLine.top, 110);
  });
});

describe("Style Workbench: Real-Time WCAG Contrast Evaluation", () => {
  it("parses HSL/HSLA colors and computes perceptual RGB distance", () => {
    const red = parseColor("hsl(0, 100%, 50%)");
    assert.deepEqual(red, { r: 255, g: 0, b: 0, a: 1 });
    assert.equal(colorDistanceRgb("#14161b", "#14161b"), 0);
    assert.ok(colorDistanceRgb("#c81424", "#c91525") < 5);
  });

  it("evaluates AA, AAA, Large text thresholds, opacity reduction, and proposes AA fix", () => {
    const failLow = evaluateLiveContrast("#b5b8c2", "#ffffff", { fontSizePx: 14, fontWeight: 400 });
    assert.equal(failLow.aaPass, false);
    assert.equal(failLow.aaaPass, false);
    assert.equal(failLow.grade, "Fail");
    assert.ok(failLow.fixAA && failLow.fixAA.ratioAfter >= 4.5);

    // Same ~3.5:1 color fails normal text (4.5) but passes Large text (3.0)
    const midNormal = evaluateLiveContrast("#7d8594", "#ffffff", { fontSizePx: 14, fontWeight: 400 });
    const midLarge = evaluateLiveContrast("#7d8594", "#ffffff", { fontSizePx: 24, fontWeight: 700 });
    assert.equal(midNormal.aaPass, false);
    assert.equal(midLarge.isLargeText, true);
    assert.equal(midLarge.aaPass, true);
    assert.equal(midLarge.grade, "AA Large");

    const passAAA = evaluateLiveContrast("#14161b", "#ffffff", { fontSizePx: 15, fontWeight: 500 });
    assert.equal(passAAA.aaPass, true);
    assert.equal(passAAA.aaaPass, true);
    assert.equal(passAAA.grade, "AAA");

    // Reducing opacity degrades contrast in real time
    const faded = evaluateLiveContrast("#14161b", "#ffffff", { fontSizePx: 15, fontWeight: 500, opacity: 0.25 });
    assert.equal(faded.aaPass, false);
  });
});

describe("Style Workbench: Tailwind / UnoCSS Utility-First Diff & Responsive Context", () => {
  it("detects Tailwind and UnoCSS classes while ignoring plain semantic classes and internal redline classes", () => {
    const tw = detectUtilityFramework(["flex", "items-center", "px-3", "py-2", "gap-2", "rounded-md", "dsh-redline-foo"]);
    assert.equal(tw.detected, true);
    assert.equal(tw.framework, "tailwind");
    assert.equal(tw.matchedClasses.length, 6);

    const uno = detectUtilityFramework(["uno-card", "i-lucide:sparkles", "px-4"]);
    assert.equal(uno.detected, true);
    assert.equal(uno.framework, "unocss");

    const plain = detectUtilityFramework(["pricing-card", "featured", "dsh-redline-selected"]);
    assert.equal(plain.detected, false);
    assert.equal(plain.framework, null);
  });

  it("maps CSS changes into Tailwind utility replacements (px-3 -> px-5, gap-2 -> gap-4) and additions", () => {
    const diff = buildUtilityClassDiff(
      [
        { prop: "padding-left", before: "12px", after: "20px" },
        { prop: "padding-right", before: "12px", after: "20px" },
        { prop: "gap", before: "8px", after: "16px" },
        { prop: "border-radius", before: "6px", after: "12px" },
        { prop: "backdrop-filter", before: "none", after: "blur(12px) saturate(150%)" },
      ],
      ["flex", "items-center", "px-3", "gap-2", "rounded-md"]
    );
    assert.equal(diff.hasUtilities, true);
    assert.deepEqual(
      diff.replacements.map((r) => `${r.from} -> ${r.to}`),
      ["px-3 -> px-5", "gap-2 -> gap-4", "rounded-md -> rounded-xl"]
    );
    assert.deepEqual(diff.added, ["backdrop-blur-md", "backdrop-saturate-150"]);
  });

  it("scopes responsive edits with max-[<W>px]: variant and @media (max-width: <W>px) without overwriting desktop base classes", () => {
    const resp = buildResponsiveStyleContext(390);
    assert.equal(resp.mediaQuery, "@media (max-width: 390px)");
    assert.equal(resp.tailwindVariant, "max-[390px]:");

    const diff = buildUtilityClassDiff(
      [
        { prop: "padding-left", before: "20px", after: "12px" },
        { prop: "padding-right", before: "20px", after: "12px" },
        { prop: "grid-template-columns", before: "repeat(3, minmax(0, 1fr))", after: "1fr" },
      ],
      ["grid", "grid-cols-3", "px-5"],
      { viewportWidth: 390 }
    );
    assert.equal(diff.replacements.length, 0, "must preserve desktop base classes");
    assert.deepEqual(diff.added, ["max-[390px]:px-3", "max-[390px]:grid-cols-1"]);
  });
});

describe("Style Workbench: Glassmorphism, Multi-Layer Box-Shadow & Visual Grid Track Parsers", () => {
  it("parses and serializes backdrop-filter glassmorphism settings cleanly", () => {
    const parsed = parseBackdropFilter("blur(12px) saturate(160%) brightness(106%)");
    assert.deepEqual(parsed, { enabled: true, blur: 12, saturate: 160, brightness: 106 });
    assert.equal(serializeBackdropFilter(parsed), "blur(12px) saturate(160%) brightness(106%)");
    assert.equal(serializeBackdropFilter({ enabled: false, blur: 12, saturate: 160, brightness: 100 }), "none");
  });

  it("parses and serializes multi-layer box-shadow including inset and rgba alpha", () => {
    const raw =
      "0px 10px 28px -8px rgba(15, 23, 42, 0.18), inset 0px 1px 0px 0px rgba(255, 255, 255, 0.25)";
    const layers = parseShadowLayers(raw);
    assert.equal(layers.length, 2);
    assert.equal(layers[0].inset, false);
    assert.equal(layers[0].y, 10);
    assert.equal(layers[0].blur, 28);
    assert.equal(layers[0].spread, -8);
    assert.equal(layers[0].opacity, 0.18);
    assert.equal(layers[1].inset, true);
    assert.equal(layers[1].color, "#ffffff");
    assert.equal(layers[1].opacity, 0.25);

    const out = serializeShadowLayers(layers);
    assert.equal(
      out,
      "0px 10px 28px -8px rgba(15, 23, 42, 0.18), inset 0px 1px 0px 0px rgba(255, 255, 255, 0.25)"
    );
  });

  it("parses and serializes explicit tracks, repeat(N, minmax(0, 1fr)), and auto-fit fluid grids", () => {
    const rep = parseGridColumnTracks("repeat(3, minmax(0, 1fr))");
    assert.equal(rep.mode, "tracks");
    assert.equal(rep.tracks.length, 3);
    assert.equal(serializeGridColumnTracks(rep), "repeat(3, minmax(0, 1fr))");

    rep.tracks[0] = { value: 240, unit: "px" };
    assert.equal(serializeGridColumnTracks(rep), "240px 1fr 1fr");

    const fluid = parseGridColumnTracks("repeat(auto-fit, minmax(220px, 1fr))");
    assert.equal(fluid.mode, "auto-fit");
    assert.equal(fluid.minWidth, 220);
    fluid.minWidth = 260;
    assert.equal(serializeGridColumnTracks(fluid), "repeat(auto-fit, minmax(260px, 1fr))");
  });
});

