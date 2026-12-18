/**
 * Pure responsive layout engine for the floating Redline Atelier dock bar.
 * Computes locale-aware width budgets and selects the optimal density tier
 * (`full` | `compact-desktop` | `tablet` | `mobile`) so the dock never clips
 * or overflows horizontally across desktop, tablet, webview panes, and phones.
 */

export const DOCK_TIERS = Object.freeze(["full", "compact-desktop", "tablet", "mobile"]);

/**
 * Counts effective visual character units for a label (CJK glyphs count ~1.7x Latin).
 */
export function estimateTextUnits(text) {
  const s = String(text || "");
  let units = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0) || 0;
    units += cp > 0x2e80 ? 1.7 : 1;
  }
  return units;
}

/**
 * Returns the next more-compact tier, or null if already at the most compact tier (`mobile`).
 */
export function nextCompactTier(tier) {
  const idx = DOCK_TIERS.indexOf(tier);
  if (idx < 0 || idx >= DOCK_TIERS.length - 1) return null;
  return DOCK_TIERS[idx + 1];
}

/**
 * Resolves the most conservative true visible viewport width across window, visualViewport,
 * documentElement, and fixed overlay root so Electron webviews, scrollbars, and sites with
 * horizontal overflow never overestimate usable width.
 */
export function resolveEffectiveViewportWidth({
  innerWidth = 0,
  clientWidth = 0,
  visualViewportWidth = 0,
  rootWidth = 0,
} = {}) {
  const candidates = [innerWidth, clientWidth, visualViewportWidth, rootWidth]
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n) && n >= 200);
  if (candidates.length === 0) return 1280;
  return Math.max(240, Math.floor(Math.min(...candidates)));
}

/**
 * Resolves the responsive tier and layout capabilities for the dock bar.
 * Accepts an optional `forcedTier` (used by the DOM-measured overflow self-correction guard).
 */
export function resolveDockLayout({
  viewportWidth = 1280,
  primaryLabels = ["Comment", "Style", "Draw", "Repro"],
  hasDiff = false,
  vpTag = "",
  isRecording = false,
  edgeMargin = 20,
  forcedTier = null,
} = {}) {
  const vw = Math.max(240, Math.floor(Number(viewportWidth) || 1280));
  const available = Math.max(220, vw - edgeMargin * 2);

  const labelUnits = Array.isArray(primaryLabels)
    ? primaryLabels.reduce((acc, lbl) => acc + estimateTextUnits(lbl), 0)
    : 22;
  const vpTagUnits = vpTag ? estimateTextUnits(vpTag) : 0;

  const diffExtra = hasDiff ? 56 : 0;
  const vpTagExtra = vpTagUnits > 0 ? Math.round(vpTagUnits * 8 + 20) : 0;
  const recExtra = isRecording ? 32 : 0;

  // Tier 1: Full desktop (grip + brand + labels + kbd chips + all tools), calibrated for fallback system fonts
  const fullRequired = Math.round(770 + labelUnits * 8.8 + diffExtra + vpTagExtra + recExtra);

  // Tier 2: Compact desktop / large tablet landscape (hides kbd chips, tighter padding, keeps full text labels)
  const compactRequired = Math.round(625 + labelUnits * 8.4 + diffExtra + vpTagExtra + recExtra);

  // Tier 3: Tablet (icon-only primary track ~564px measured, drag via brand mark, all tools remain directly on dock)
  const tabletRequired = Math.round(
    584 + (hasDiff ? 48 : 0) + (vpTagUnits > 0 ? Math.round(vpTagUnits * 7.5 + 16) : 0) + recExtra
  );

  let tier = "mobile";
  if (forcedTier && DOCK_TIERS.includes(forcedTier)) {
    tier = forcedTier;
  } else if (available >= fullRequired) {
    tier = "full";
  } else if (available >= compactRequired) {
    tier = "compact-desktop";
  } else if (available >= tabletRequired) {
    tier = "tablet";
  } else {
    tier = "mobile";
  }

  return {
    tier,
    availableWidth: available,
    showGrip: tier === "full" || tier === "compact-desktop",
    showPrimaryLabels: tier === "full" || tier === "compact-desktop",
    showKbd: tier === "full",
    showVpTagText: tier !== "mobile" && Boolean(vpTag),
    useOverflowMenu: tier === "mobile",
    centerHorizontalDock: tier === "mobile" || vw <= 680,
    compactMobile: vw <= 380,
    budgets: {
      full: fullRequired,
      compactDesktop: compactRequired,
      tablet: tabletRequired,
    },
  };
}

/**
 * Returns whether any tool currently placed inside the mobile "More" overflow menu is active,
 * plus an optional numeric badge count (e.g., pending visual diff baselines).
 */
export function getOverflowActivity({
  mode = "idle",
  rulerOn = false,
  referenceOpen = false,
  referenceActive = false,
  motionOpen = false,
  motionActive = false,
  pinsHidden = false,
  activeDiffId = null,
  baselineCount = 0,
} = {}) {
  const active = Boolean(
    mode === "group" ||
      mode === "audit" ||
      mode === "reference-snap" ||
      rulerOn ||
      referenceOpen ||
      referenceActive ||
      motionOpen ||
      motionActive ||
      pinsHidden ||
      activeDiffId
  );
  return {
    hasActiveTool: active,
    hasPendingDiff: Number(baselineCount) > 0,
  };
}

/**
 * Computes horizontally clamped fixed positioning for a dock-anchored popover menu.
 */
export function computeAnchoredPopoverPosition({
  anchorRect,
  menuWidth,
  viewportWidth,
  viewportHeight,
  isTop = false,
  margin = 10,
  gap = 8,
}) {
  const vw = Math.max(240, Number(viewportWidth) || 1280);
  const vh = Math.max(240, Number(viewportHeight) || 800);
  const clampedWidth = Math.min(Math.max(180, Number(menuWidth) || 280), vw - margin * 2);
  const anchorCenterX = anchorRect
    ? (Number(anchorRect.left) || 0) + (Number(anchorRect.width) || 0) / 2
    : vw / 2;
  const left = Math.max(margin, Math.min(vw - clampedWidth - margin, anchorCenterX - clampedWidth / 2));

  const pos = {
    width: Math.round(clampedWidth),
    left: Math.round(left),
  };
  if (isTop) {
    pos.top = Math.round(Math.max(margin, (Number(anchorRect?.bottom) || 56) + gap));
  } else {
    pos.bottom = Math.round(Math.max(margin, vh - (Number(anchorRect?.top) || vh - 56) + gap));
  }
  return pos;
}
