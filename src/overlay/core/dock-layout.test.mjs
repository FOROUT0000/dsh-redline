import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveDockLayout,
  estimateTextUnits,
  nextCompactTier,
  resolveEffectiveViewportWidth,
  getOverflowActivity,
  computeAnchoredPopoverPosition,
} from "./dock-layout.js";

test("dock-layout: selects full desktop, compact-desktop, tablet, and mobile tiers smoothly", () => {
  const desktop = resolveDockLayout({
    viewportWidth: 1440,
    primaryLabels: ["Comment", "Style", "Draw", "Repro"],
  });
  assert.equal(desktop.tier, "full");
  assert.equal(desktop.showGrip, true);
  assert.equal(desktop.showPrimaryLabels, true);
  assert.equal(desktop.showKbd, true);
  assert.equal(desktop.useOverflowMenu, false);

  const compact = resolveDockLayout({
    viewportWidth: 920,
    primaryLabels: ["Comment", "Style", "Draw", "Repro"],
  });
  assert.equal(compact.tier, "compact-desktop");
  assert.equal(compact.showPrimaryLabels, true);
  assert.equal(compact.showKbd, false);
  assert.equal(compact.useOverflowMenu, false);

  // Typical iPad / tablet portrait width (768px) in Portuguese
  const tabletPt = resolveDockLayout({
    viewportWidth: 768,
    primaryLabels: ["Comentar", "Ajustar", "Desenhar", "Repro"],
  });
  assert.equal(tabletPt.tier, "tablet");
  assert.equal(tabletPt.showPrimaryLabels, false);
  assert.equal(tabletPt.showGrip, false);
  assert.equal(tabletPt.useOverflowMenu, false);

  // Narrow split-pane width (590px) steps down to mobile so 564px tablet dock never clips
  const narrowPane = resolveDockLayout({
    viewportWidth: 590,
    primaryLabels: ["Comentar", "Ajustar", "Desenhar", "Repro"],
  });
  assert.equal(narrowPane.tier, "mobile");
  assert.equal(narrowPane.useOverflowMenu, true);

  // Phone portrait width (390px)
  const mobile = resolveDockLayout({
    viewportWidth: 390,
    primaryLabels: ["Comentar", "Ajustar", "Desenhar", "Repro"],
  });
  assert.equal(mobile.tier, "mobile");
  assert.equal(mobile.useOverflowMenu, true);
  assert.equal(mobile.centerHorizontalDock, true);
  assert.equal(mobile.showVpTagText, false);

  // Ultra-narrow phone (360px) enables compactMobile spacing
  const smallPhone = resolveDockLayout({ viewportWidth: 360 });
  assert.equal(smallPhone.tier, "mobile");
  assert.equal(smallPhone.compactMobile, true);
});

test("dock-layout: locale-aware width budgets step down earlier for verbose locales and extra badges", () => {
  const enAt1020 = resolveDockLayout({
    viewportWidth: 1020,
    primaryLabels: ["Comment", "Style", "Draw", "Repro"],
  });
  const ptWithBadgesAt1020 = resolveDockLayout({
    viewportWidth: 1020,
    primaryLabels: ["Comentar", "Ajustar", "Desenhar", "Repro"],
    hasDiff: true,
    vpTag: "200%",
  });
  assert.equal(enAt1020.tier, "full");
  assert.notEqual(ptWithBadgesAt1020.tier, "full");
  assert.ok(estimateTextUnits("评论") > estimateTextUnits("ab"));
});

test("dock-layout: supports conservative viewport width resolution and forced tier step-down", () => {
  assert.equal(nextCompactTier("full"), "compact-desktop");
  assert.equal(nextCompactTier("compact-desktop"), "tablet");
  assert.equal(nextCompactTier("tablet"), "mobile");
  assert.equal(nextCompactTier("mobile"), null);

  // Picks smallest valid positive width across window, documentElement, visualViewport, and overlay root
  assert.equal(
    resolveEffectiveViewportWidth({
      innerWidth: 980,
      clientWidth: 723,
      visualViewportWidth: 980,
      rootWidth: 723,
    }),
    723
  );
  // Ignores 0 / NaN / detached (<200) measurements
  assert.equal(
    resolveEffectiveViewportWidth({
      innerWidth: 820,
      clientWidth: 0,
      visualViewportWidth: Number.NaN,
      rootWidth: 0,
    }),
    820
  );

  // Forced step-down overrides budget tier cleanly
  const stepped = resolveDockLayout({
    viewportWidth: 1200,
    primaryLabels: ["Comentar", "Ajustar", "Desenhar", "Repro"],
    forcedTier: "compact-desktop",
  });
  assert.equal(stepped.tier, "compact-desktop");
  assert.equal(stepped.showKbd, false);
  assert.equal(stepped.showPrimaryLabels, true);
});

test("dock-layout: overflow activity tracks active tools and pending visual diffs", () => {
  assert.deepEqual(getOverflowActivity({}), { hasActiveTool: false, hasPendingDiff: false });
  assert.deepEqual(getOverflowActivity({ rulerOn: true }), { hasActiveTool: true, hasPendingDiff: false });
  assert.deepEqual(getOverflowActivity({ mode: "audit", baselineCount: 2 }), {
    hasActiveTool: true,
    hasPendingDiff: true,
  });
  assert.deepEqual(getOverflowActivity({ pinsHidden: true }), {
    hasActiveTool: true,
    hasPendingDiff: false,
  });
  assert.deepEqual(getOverflowActivity({ motionActive: true }), {
    hasActiveTool: true,
    hasPendingDiff: false,
  });
});

test("dock-layout: clamps anchored popovers cleanly within narrow viewports", () => {
  const posRightEdge = computeAnchoredPopoverPosition({
    anchorRect: { left: 340, width: 32, top: 780, bottom: 814 },
    menuWidth: 320,
    viewportWidth: 390,
    viewportHeight: 844,
    isTop: false,
  });
  assert.equal(posRightEdge.width, 320);
  assert.ok(posRightEdge.left >= 10);
  assert.ok(posRightEdge.left + posRightEdge.width <= 380);
  assert.equal(posRightEdge.bottom, 72);

  const posTopNarrow = computeAnchoredPopoverPosition({
    anchorRect: { left: 20, width: 32, top: 16, bottom: 50 },
    menuWidth: 360,
    viewportWidth: 320,
    viewportHeight: 640,
    isTop: true,
  });
  assert.equal(posTopNarrow.width, 300);
  assert.equal(posTopNarrow.left, 10);
  assert.equal(posTopNarrow.top, 58);
});
