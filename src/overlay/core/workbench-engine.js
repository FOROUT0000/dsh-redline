import { parseColor, hexOf, colorDistanceRgb, contrastRatio } from "./color-a11y.js";
import { parseNumeric, formatNumeric, remToPx, rootFontSizePx, splitCssList } from "./css-engine.js";

export const GRID_COLUMN_PRESETS = Object.freeze([
  { id: "1col", label: "1 col", value: "1fr" },
  { id: "2col", label: "2 col", value: "repeat(2, minmax(0, 1fr))" },
  { id: "3col", label: "3 col", value: "repeat(3, minmax(0, 1fr))" },
  { id: "split", label: "1.25 / 0.9", value: "1.25fr 0.9fr" },
  { id: "autofit", label: "auto-fit", value: "repeat(auto-fit, minmax(220px, 1fr))" },
]);

const COLOR_PROP_SET = new Set(["color", "background-color", "border-color"]);
const SPACING_PROP_SET = new Set([
  "gap",
  "row-gap",
  "column-gap",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "width",
  "height",
  "min-width",
  "max-width",
  "min-height",
  "max-height",
]);
const RADIUS_PROP_SET = new Set([
  "border-radius",
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius",
]);

function isRootLikeSelector(selectorText) {
  if (!selectorText || typeof selectorText !== "string") return false;
  return /(^|[\s,])(:root|html)([.:\[\s,]|$)/i.test(selectorText);
}

export function toPxValue(raw, rootPx = 16) {
  const parsed = parseNumeric(raw);
  if (!parsed) return null;
  if (parsed.unit === "px" || parsed.unit === "") return parsed.num;
  if (parsed.unit === "rem" || parsed.unit === "em") return remToPx(parsed.num, rootPx);
  return null;
}

export function classifyDesignToken(name, resolvedValue, rootPx = 16) {
  const n = String(name || "").toLowerCase();
  const val = String(resolvedValue || "").trim();
  const parsedColor = parseColor(val);

  if (parsedColor || /^(color-mix|oklch|oklab|lch|lab|color)\(/i.test(val)) {
    return {
      category: "color",
      rgb: parsedColor,
      hex: parsedColor ? hexOf(parsedColor) : null,
      pxValue: null,
    };
  }

  if (/(shadow|elev|glow)/i.test(n) || (/^\s*(inset\s+)?-?\d+(?:\.\d+)?px\s+-?\d+(?:\.\d+)?px\s+\d+/i.test(val) && /(rgb|hsl|#)/i.test(val))) {
    return { category: "shadow", rgb: null, hex: null, pxValue: null };
  }

  if (
    (/(^|[-_])(font|ff)([-_]|$)/i.test(n) && !/(size|weight|leading|height|tracking)/i.test(n)) ||
    (/,/.test(val) && /(sans-serif|serif|monospace|system-ui|grotesque|mono|inter|sans)/i.test(val))
  ) {
    return { category: "fontFamily", rgb: null, hex: null, pxValue: null };
  }

  const pxValue = toPxValue(val, rootPx);
  if (pxValue !== null) {
    if (/(radius|round|corner|pill)/i.test(n)) {
      return { category: "radius", rgb: null, hex: null, pxValue };
    }
    if (/(font-size|fontsize|text-size|text-(xs|sm|md|base|lg|xl|2xl|3xl|4xl)|^--fs-|^--type-)/i.test(n)) {
      return { category: "fontSize", rgb: null, hex: null, pxValue };
    }
    if (/(space|spacing|gap|gutter|pad|margin|inset|step|grid|size|width|height|topbar)/i.test(n)) {
      return { category: "spacing", rgb: null, hex: null, pxValue };
    }
    return { category: "spacing", rgb: null, hex: null, pxValue };
  }

  return { category: "other", rgb: null, hex: null, pxValue: null };
}

export function buildTokenCatalog(entries = [], { rootPx = 16 } = {}) {
  const byCategory = {
    color: [],
    spacing: [],
    radius: [],
    fontSize: [],
    fontFamily: [],
    shadow: [],
    other: [],
  };
  const all = [];
  const dedup = new Map();

  for (const entry of entries) {
    if (!entry || !entry.name || !entry.name.startsWith("--") || entry.name.startsWith("--rl-")) continue;
    const value = String(entry.value || entry.rawValue || "").trim();
    if (!value) continue;
    const prev = dedup.get(entry.name);
    if (prev && prev.isRoot && !entry.isRoot) continue;
    const meta = classifyDesignToken(entry.name, value, rootPx);
    const item = {
      name: entry.name,
      value,
      rawValue: String(entry.rawValue || value).trim(),
      varRef: `var(${entry.name})`,
      isRoot: Boolean(entry.isRoot),
      category: meta.category,
      rgb: meta.rgb,
      hex: meta.hex,
      pxValue: meta.pxValue,
    };
    dedup.set(entry.name, item);
  }

  const ordered = Array.from(dedup.values()).sort((a, b) => {
    if (a.isRoot !== b.isRoot) return a.isRoot ? -1 : 1;
    if (a.pxValue !== null && b.pxValue !== null && a.category === b.category) {
      return a.pxValue - b.pxValue;
    }
    return a.name.localeCompare(b.name);
  });

  for (const item of ordered) {
    all.push(item);
    const bucket = byCategory[item.category] || byCategory.other;
    bucket.push(item);
    if (all.length >= 240) break;
  }

  return {
    all,
    tokens: all,
    byCategory,
    colorTokens: byCategory.color,
    spacingTokens: byCategory.spacing,
    radiusTokens: byCategory.radius,
    fontSizeTokens: byCategory.fontSize,
    fontFamilyTokens: byCategory.fontFamily,
    shadowTokens: byCategory.shadow,
    rootPx,
  };
}

function collectRuleCustomProps(rules, seen, view, depth = 0) {
  if (!rules || depth > 5) return;
  for (const rule of Array.from(rules)) {
    if (!rule) continue;
    if (rule.style && typeof rule.style.length === "number") {
      const rootLike = isRootLikeSelector(rule.selectorText || "");
      for (let i = 0; i < rule.style.length; i += 1) {
        const name = rule.style[i];
        if (!name || !name.startsWith("--") || name.startsWith("--rl-")) continue;
        const rawValue = rule.style.getPropertyValue(name).trim();
        if (!rawValue) continue;
        const existing = seen.get(name);
        if (!existing || (rootLike && !existing.isRoot)) {
          seen.set(name, { name, rawValue, isRoot: rootLike });
        }
      }
    }
    if (rule.cssRules && rule.cssRules.length > 0) {
      if (rule.media && typeof rule.media.mediaText === "string" && view && typeof view.matchMedia === "function") {
        try {
          if (rule.media.mediaText && !view.matchMedia(rule.media.mediaText).matches) {
            // Still collect names if not seen yet, since getComputedStyle will resolve live value
          }
        } catch {
          // Ignore malformed media queries
        }
      }
      collectRuleCustomProps(rule.cssRules, seen, view, depth + 1);
    }
  }
}

export function collectPageTokenCatalog(el, doc = globalThis.document) {
  const rootPx = rootFontSizePx(doc);
  if (!doc) return buildTokenCatalog([], { rootPx });
  const view = doc.defaultView || globalThis.window;
  const seen = new Map();

  // 1. Collect inline custom properties on :root / html and target element
  const readInlineVars = (node, isRoot) => {
    if (!node || !node.style) return;
    for (let i = 0; i < node.style.length; i += 1) {
      const name = node.style[i];
      if (name && name.startsWith("--") && !name.startsWith("--rl-")) {
        const rawValue = node.style.getPropertyValue(name).trim();
        if (rawValue) seen.set(name, { name, rawValue, isRoot });
      }
    }
  };
  readInlineVars(doc.documentElement, true);
  if (el && el !== doc.documentElement) readInlineVars(el, false);

  // 2. Walk all accessible stylesheets including nested @media / @layer / @supports
  try {
    for (const sheet of Array.from(doc.styleSheets || [])) {
      let rules;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      collectRuleCustomProps(rules, seen, view, 0);
    }
  } catch {
    // Cross-origin stylesheets safely skipped
  }

  const target = el || doc.documentElement;
  const cs = target && view && typeof view.getComputedStyle === "function" ? view.getComputedStyle(target) : null;
  const rootCs =
    doc.documentElement && view && typeof view.getComputedStyle === "function"
      ? view.getComputedStyle(doc.documentElement)
      : null;

  const entries = [];
  for (const item of seen.values()) {
    const resolved =
      (cs ? cs.getPropertyValue(item.name).trim() : "") ||
      (rootCs ? rootCs.getPropertyValue(item.name).trim() : "") ||
      item.rawValue;
    entries.push({
      name: item.name,
      rawValue: item.rawValue,
      value: resolved,
      isRoot: item.isRoot,
    });
  }

  return buildTokenCatalog(entries, { rootPx });
}

function semanticAffinityBonus(prop, tokenName) {
  const n = tokenName.toLowerCase();
  if (prop === "color") {
    if (/(ink|text|fg|foreground|brand|primary|accent|danger|success)/i.test(n)) return 14;
    if (/(canvas|surface|bg|backdrop|topbar)/i.test(n)) return -8;
  } else if (prop === "background-color") {
    if (/(bg|surface|canvas|card|subtle|fill|brand|primary|accent)/i.test(n)) return 14;
    if (/(ink|text|line|border)/i.test(n)) return -6;
  } else if (prop === "border-color") {
    if (/(line|border|stroke|hair|divider|ring)/i.test(n)) return 16;
  } else if (prop === "gap" || prop === "row-gap" || prop === "column-gap") {
    if (/(gap|space|spacing|gutter)/i.test(n)) return 14;
  } else if (prop.startsWith("padding") || prop.startsWith("margin")) {
    if (/(space|spacing|pad|margin|inset)/i.test(n)) return 14;
  } else if (RADIUS_PROP_SET.has(prop)) {
    if (/(radius|round|corner|pill)/i.test(n)) return 18;
  } else if (prop === "font-size") {
    if (/(text|font-size|fs|type)/i.test(n)) return 16;
  } else if (prop === "font-family") {
    if (/(font|ff)/i.test(n)) return 16;
  } else if (prop === "box-shadow") {
    if (/(shadow|elev)/i.test(n)) return 16;
  }
  return 0;
}

export function extractVarTokenName(rawValue) {
  const m = /^var\(\s*(--[a-z0-9_-]+)/i.exec(String(rawValue || "").trim());
  return m ? m[1] : null;
}

export function suggestTokensForProp(prop, rawValue, catalog, { rootPx = 16, limit = 3 } = {}) {
  if (!catalog || !Array.isArray(catalog.all) || !catalog.all.length) {
    return { activeToken: null, suggestions: [] };
  }

  const trimmed = String(rawValue || "").trim();
  const varName = extractVarTokenName(trimmed);
  if (varName) {
    const activeToken = catalog.all.find((tok) => tok.name === varName) || {
      name: varName,
      varRef: `var(${varName})`,
      value: "",
    };
    return { activeToken, suggestions: [] };
  }

  const candidates = [];

  if (COLOR_PROP_SET.has(prop)) {
    const inputRgb = parseColor(trimmed);
    if (!inputRgb || inputRgb.a === 0) return { activeToken: null, suggestions: [] };
    const pool = catalog.byCategory?.color || [];
    for (const tok of pool) {
      if (!tok.rgb || tok.rgb.a === 0) continue;
      const dist = colorDistanceRgb(inputRgb, tok.rgb);
      if (dist > 82) continue;
      const exact = dist <= 2;
      const baseScore = exact ? 100 : Math.max(20, 92 - dist);
      const score = baseScore + semanticAffinityBonus(prop, tok.name) + (tok.isRoot ? 6 : 0);
      candidates.push({
        token: tok,
        exact,
        score,
        deltaLabel: exact ? "=" : "≈",
      });
    }
  } else if (RADIUS_PROP_SET.has(prop)) {
    const inputPx = toPxValue(trimmed, rootPx);
    if (inputPx === null || inputPx <= 0) return { activeToken: null, suggestions: [] };
    const pool = catalog.byCategory?.radius || [];
    for (const tok of pool) {
      if (tok.pxValue === null) continue;
      const diff = Math.abs(inputPx - tok.pxValue);
      const maxTol = Math.max(4, inputPx * 0.28);
      if (diff > maxTol) continue;
      const exact = diff <= 0.5;
      const score = (exact ? 100 : Math.max(25, 88 - diff * 6)) + semanticAffinityBonus(prop, tok.name) + (tok.isRoot ? 6 : 0);
      candidates.push({
        token: tok,
        exact,
        score,
        deltaLabel: exact ? "=" : "≈",
      });
    }
  } else if (SPACING_PROP_SET.has(prop)) {
    const inputPx = toPxValue(trimmed, rootPx);
    if (inputPx === null || inputPx <= 0) return { activeToken: null, suggestions: [] };
    const pool = catalog.byCategory?.spacing || [];
    for (const tok of pool) {
      if (tok.pxValue === null) continue;
      const diff = Math.abs(inputPx - tok.pxValue);
      const maxTol = Math.max(3, inputPx * 0.2);
      if (diff > maxTol) continue;
      const exact = diff <= 0.5;
      const score = (exact ? 100 : Math.max(25, 88 - diff * 8)) + semanticAffinityBonus(prop, tok.name) + (tok.isRoot ? 6 : 0);
      candidates.push({
        token: tok,
        exact,
        score,
        deltaLabel: exact ? "=" : "≈",
      });
    }
  } else if (prop === "font-size") {
    const inputPx = toPxValue(trimmed, rootPx);
    if (inputPx === null || inputPx <= 0) return { activeToken: null, suggestions: [] };
    const pool = catalog.byCategory?.fontSize || [];
    for (const tok of pool) {
      if (tok.pxValue === null) continue;
      const diff = Math.abs(inputPx - tok.pxValue);
      if (diff > 2.5) continue;
      const exact = diff <= 0.5;
      const score = (exact ? 100 : 84 - diff * 10) + semanticAffinityBonus(prop, tok.name) + (tok.isRoot ? 6 : 0);
      candidates.push({
        token: tok,
        exact,
        score,
        deltaLabel: exact ? "=" : "≈",
      });
    }
  } else if (prop === "font-family") {
    const first = trimmed.toLowerCase().split(",")[0].replace(/['"]/g, "").trim();
    if (!first) return { activeToken: null, suggestions: [] };
    const pool = catalog.byCategory?.fontFamily || [];
    for (const tok of pool) {
      const tokFirst = tok.value.toLowerCase().split(",")[0].replace(/['"]/g, "").trim();
      if (!tokFirst) continue;
      const exact = tokFirst === first;
      const partial = !exact && (tokFirst.includes(first) || first.includes(tokFirst));
      if (!exact && !partial) continue;
      candidates.push({
        token: tok,
        exact,
        score: (exact ? 100 : 75) + semanticAffinityBonus(prop, tok.name) + (tok.isRoot ? 6 : 0),
        deltaLabel: exact ? "=" : "≈",
      });
    }
  } else if (prop === "box-shadow") {
    if (!trimmed || trimmed === "none") return { activeToken: null, suggestions: [] };
    const pool = catalog.byCategory?.shadow || [];
    for (const tok of pool) {
      const exact = tok.value.replace(/\s+/g, " ") === trimmed.replace(/\s+/g, " ");
      candidates.push({
        token: tok,
        exact,
        score: (exact ? 100 : 68) + semanticAffinityBonus(prop, tok.name) + (tok.isRoot ? 6 : 0),
        deltaLabel: exact ? "=" : "≈",
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return {
    activeToken: null,
    suggestions: candidates.slice(0, Math.max(1, limit)),
  };
}

export function findAccessibleColorToken(prop, otherColorInput, catalog, { minRatio = 4.5, preferColor = null } = {}) {
  if (!catalog || !Array.isArray(catalog.colorTokens) || !catalog.colorTokens.length) return null;
  const otherRgb = typeof otherColorInput === "string" ? parseColor(otherColorInput) : otherColorInput;
  if (!otherRgb) return null;
  const preferRgb = preferColor ? (typeof preferColor === "string" ? parseColor(preferColor) : preferColor) : null;

  let best = null;
  for (const tok of catalog.colorTokens) {
    if (!tok.rgb || tok.rgb.a < 0.85) continue;
    const ratio = prop === "color" ? contrastRatio(tok.rgb, otherRgb) : contrastRatio(otherRgb, tok.rgb);
    if (ratio === null || ratio < minRatio) continue;
    const affinity = semanticAffinityBonus(prop, tok.name);
    if (affinity < 0) continue;
    const dist = preferRgb ? colorDistanceRgb(tok.rgb, preferRgb) : 0;
    const rank = affinity * 4 - dist * 0.25 + (tok.isRoot ? 10 : 0);
    if (!best || rank > best.rank) {
      best = { token: tok, ratio, rank };
    }
  }
  return best ? { token: best.token, ratio: best.ratio } : null;
}

export function parseComputedTrackSizes(computedStr) {
  const s = String(computedStr || "").trim();
  if (!s || s === "none" || s === "auto") return [];
  const matches = s.match(/-?\d+(?:\.\d+)?px/gi);
  if (!matches) return [];
  return matches
    .map((m) => parseFloat(m))
    .filter((n) => Number.isFinite(n) && n >= 0);
}

function numPx(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

function innerContentBox(rect, styles = {}) {
  const padL = numPx(styles.paddingLeft);
  const padR = numPx(styles.paddingRight);
  const padT = numPx(styles.paddingTop);
  const padB = numPx(styles.paddingBottom);
  const bdL = numPx(styles.borderLeftWidth);
  const bdR = numPx(styles.borderRightWidth);
  const bdT = numPx(styles.borderTopWidth);
  const bdB = numPx(styles.borderBottomWidth);

  const left = rect.left + bdL + padL;
  const top = rect.top + bdT + padT;
  const width = Math.max(0, rect.width - bdL - bdR - padL - padR);
  const height = Math.max(0, rect.height - bdT - bdB - padT - padB);
  return { left, top, width, height, right: left + width, bottom: top + height };
}

export function computeGridTrackOverlay(containerRect, styles = {}) {
  if (!containerRect || containerRect.width <= 0 || containerRect.height <= 0) return null;
  const contentBox = innerContentBox(containerRect, styles);
  const colSizes = parseComputedTrackSizes(styles.gridTemplateColumns);
  const rowSizes = parseComputedTrackSizes(styles.gridTemplateRows);
  const columnGapPx = Math.max(0, numPx(styles.columnGap ?? styles.gap));
  const rowGapPx = Math.max(0, numPx(styles.rowGap ?? styles.gap));

  const columns = [];
  const colGaps = [];
  let cx = contentBox.left;
  for (let i = 0; i < colSizes.length; i += 1) {
    const w = colSizes[i];
    columns.push({
      index: i + 1,
      left: Math.round(cx),
      top: Math.round(contentBox.top),
      width: Math.round(w),
      height: Math.round(contentBox.height),
      sizePx: Math.round(w),
    });
    cx += w;
    if (i < colSizes.length - 1 && columnGapPx > 0.5) {
      colGaps.push({
        left: Math.round(cx),
        top: Math.round(contentBox.top),
        width: Math.round(columnGapPx),
        height: Math.round(contentBox.height),
        gapPx: Math.round(columnGapPx),
      });
    }
    cx += columnGapPx;
  }

  const rows = [];
  const rowGaps = [];
  let cy = contentBox.top;
  for (let i = 0; i < rowSizes.length; i += 1) {
    const h = rowSizes[i];
    rows.push({
      index: i + 1,
      left: Math.round(contentBox.left),
      top: Math.round(cy),
      width: Math.round(contentBox.width),
      height: Math.round(h),
      sizePx: Math.round(h),
    });
    cy += h;
    if (i < rowSizes.length - 1 && rowGapPx > 0.5) {
      rowGaps.push({
        left: Math.round(contentBox.left),
        top: Math.round(cy),
        width: Math.round(contentBox.width),
        height: Math.round(rowGapPx),
        gapPx: Math.round(rowGapPx),
      });
    }
    cy += rowGapPx;
  }

  const colCount = columns.length || 1;
  const rowCount = rows.length || 1;
  const gapSummary =
    columnGapPx === rowGapPx
      ? `${Math.round(columnGapPx)}px gap`
      : `${Math.round(columnGapPx)}×${Math.round(rowGapPx)}px gap`;

  return {
    kind: "grid",
    containerRect,
    contentBox,
    columns,
    rows,
    colGaps,
    rowGaps,
    columnGapPx: Math.round(columnGapPx),
    rowGapPx: Math.round(rowGapPx),
    justifyContent: styles.justifyContent || "normal",
    alignItems: styles.alignItems || "normal",
    summary: `GRID ${colCount}×${rowCount} · ${gapSummary}`,
  };
}

export function computeFlexOverlay(containerRect, childRects = [], styles = {}) {
  if (!containerRect || containerRect.width <= 0 || containerRect.height <= 0) return null;
  const contentBox = innerContentBox(containerRect, styles);
  const flexDirection = String(styles.flexDirection || "row").toLowerCase();
  const flexWrap = String(styles.flexWrap || "nowrap").toLowerCase();
  const justifyContent = String(styles.justifyContent || "flex-start").toLowerCase();
  const alignItems = String(styles.alignItems || "stretch").toLowerCase();
  const isColumn = flexDirection.startsWith("column");
  const isReverse = flexDirection.endsWith("reverse");
  const columnGapPx = Math.max(0, numPx(styles.columnGap ?? styles.gap));
  const rowGapPx = Math.max(0, numPx(styles.rowGap ?? styles.gap));
  const mainGapPx = isColumn ? rowGapPx : columnGapPx;
  const directionArrow = isColumn ? (isReverse ? "↑" : "↓") : isReverse ? "←" : "→";

  const items = (childRects || [])
    .filter((r) => r && r.width > 0 && r.height > 0)
    .slice(0, 32)
    .map((r, i) => ({
      index: i + 1,
      left: Math.round(r.left),
      top: Math.round(r.top),
      width: Math.round(r.width),
      height: Math.round(r.height),
      right: r.left + r.width,
      bottom: r.top + r.height,
    }));

  const gaps = [];
  if (items.length >= 2) {
    if (!isColumn) {
      const sorted = [...items].sort((a, b) => (Math.abs(a.top - b.top) > 10 ? a.top - b.top : a.left - b.left));
      for (let i = 0; i < sorted.length - 1; i += 1) {
        const a = sorted[i];
        const b = sorted[i + 1];
        const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        const dx = Math.round(b.left - a.right);
        if (overlapY > 4 && dx >= 2) {
          gaps.push({
            axis: "x",
            left: Math.round(a.right),
            top: Math.round(Math.max(a.top, b.top)),
            width: dx,
            height: Math.round(overlapY),
            gapPx: dx,
          });
        }
      }
    } else {
      const sorted = [...items].sort((a, b) => (Math.abs(a.left - b.left) > 10 ? a.left - b.left : a.top - b.top));
      for (let i = 0; i < sorted.length - 1; i += 1) {
        const a = sorted[i];
        const b = sorted[i + 1];
        const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const dy = Math.round(b.top - a.bottom);
        if (overlapX > 4 && dy >= 2) {
          gaps.push({
            axis: "y",
            left: Math.round(Math.max(a.left, b.left)),
            top: Math.round(a.bottom),
            width: Math.round(overlapX),
            height: dy,
            gapPx: dy,
          });
        }
      }
    }
  }

  // Cross-axis alignment guide line inside content box
  let crossLine = null;
  if (!isColumn) {
    let y = contentBox.top;
    if (alignItems === "center") y = contentBox.top + contentBox.height / 2;
    else if (alignItems === "flex-end" || alignItems === "end") y = contentBox.bottom;
    else if (alignItems === "stretch") y = contentBox.top + contentBox.height / 2;
    crossLine = {
      orientation: "h",
      left: Math.round(contentBox.left),
      top: Math.round(y),
      width: Math.round(contentBox.width),
      height: 1,
    };
  } else {
    let x = contentBox.left;
    if (alignItems === "center") x = contentBox.left + contentBox.width / 2;
    else if (alignItems === "flex-end" || alignItems === "end") x = contentBox.right;
    else if (alignItems === "stretch") x = contentBox.left + contentBox.width / 2;
    crossLine = {
      orientation: "v",
      left: Math.round(x),
      top: Math.round(contentBox.top),
      width: 1,
      height: Math.round(contentBox.height),
    };
  }

  return {
    kind: "flex",
    containerRect,
    contentBox,
    flexDirection,
    flexWrap,
    justifyContent,
    alignItems,
    isColumn,
    isReverse,
    directionArrow,
    crossLine,
    items,
    gaps,
    gapPx: Math.round(mainGapPx),
    summary: `FLEX ${directionArrow} ${flexDirection} · ${Math.round(mainGapPx)}px gap`,
  };
}

// ─── Glassmorphism (backdrop-filter) Builder ───
export const GLASSMORPHISM_PRESETS = Object.freeze([
  { id: "off", label: "Off", value: "none" },
  { id: "subtle", label: "Subtle", value: "blur(6px) saturate(120%)" },
  { id: "frosted", label: "Frosted", value: "blur(12px) saturate(160%)" },
  { id: "liquid", label: "Liquid", value: "blur(20px) saturate(180%) brightness(106%)" },
  { id: "smoked", label: "Smoked", value: "blur(16px) saturate(135%) brightness(88%)" },
]);

export function parseBackdropFilter(raw) {
  const s = String(raw || "").trim();
  const base = { enabled: false, blur: 0, saturate: 100, brightness: 100 };
  if (!s || s === "none") return base;

  const blurM = /blur\(\s*(-?\d+(?:\.\d+)?)\s*(px|rem)?\s*\)/i.exec(s);
  const satM = /saturate\(\s*(-?\d+(?:\.\d+)?)\s*(%)?\s*\)/i.exec(s);
  const brM = /brightness\(\s*(-?\d+(?:\.\d+)?)\s*(%)?\s*\)/i.exec(s);

  let blur = 0;
  if (blurM) {
    const n = Number(blurM[1]);
    blur = Number.isFinite(n) ? Math.max(0, Math.round(blurM[2] === "rem" ? n * 16 : n)) : 0;
  }
  let saturate = 100;
  if (satM) {
    const n = Number(satM[1]);
    if (Number.isFinite(n)) {
      saturate = Math.max(0, Math.min(300, Math.round(satM[2] === "%" ? n : n * 100)));
    }
  }
  let brightness = 100;
  if (brM) {
    const n = Number(brM[1]);
    if (Number.isFinite(n)) {
      brightness = Math.max(20, Math.min(200, Math.round(brM[2] === "%" ? n : n * 100)));
    }
  }

  const enabled = blur > 0 || saturate !== 100 || brightness !== 100;
  return { enabled, blur, saturate, brightness };
}

export function serializeBackdropFilter(cfg) {
  if (!cfg || cfg.enabled === false) return "none";
  const blur = Math.max(0, Math.round(Number(cfg.blur) || 0));
  const saturate = Number.isFinite(Number(cfg.saturate)) ? Math.max(0, Math.min(300, Math.round(Number(cfg.saturate)))) : 100;
  const brightness = Number.isFinite(Number(cfg.brightness)) ? Math.max(20, Math.min(200, Math.round(Number(cfg.brightness)))) : 100;
  const parts = [];
  if (blur > 0) parts.push(`blur(${blur}px)`);
  if (saturate !== 100) parts.push(`saturate(${saturate}%)`);
  if (brightness !== 100) parts.push(`brightness(${brightness}%)`);
  return parts.length ? parts.join(" ") : "none";
}

// ─── Multi-Layer Box-Shadow Builder ───
export const SHADOW_LAYER_PRESETS = Object.freeze([
  { id: "none", label: "None", value: "none" },
  {
    id: "soft",
    label: "Soft",
    value: "0px 4px 12px -2px rgba(15, 23, 42, 0.12), 0px 2px 4px -2px rgba(15, 23, 42, 0.08)",
  },
  {
    id: "card",
    label: "Card",
    value: "0px 10px 28px -8px rgba(15, 23, 42, 0.18), 0px 2px 6px -2px rgba(15, 23, 42, 0.08)",
  },
  {
    id: "floating",
    label: "Floating",
    value:
      "0px 24px 48px -12px rgba(15, 23, 42, 0.28), 0px 8px 18px -6px rgba(15, 23, 42, 0.14), 0px 0px 0px 1px rgba(15, 23, 42, 0.06)",
  },
  {
    id: "ring",
    label: "Crisp Ring",
    value: "0px 0px 0px 1px rgba(15, 23, 42, 0.12), 0px 4px 10px -2px rgba(15, 23, 42, 0.08)",
  },
  {
    id: "glow",
    label: "Glass Glow",
    value: "0px 12px 32px -6px rgba(200, 20, 36, 0.26), inset 0px 1px 0px 0px rgba(255, 255, 255, 0.24)",
  },
]);

export function parseShadowLayers(raw) {
  const s = String(raw || "").trim();
  if (!s || s === "none") return [];
  const items = splitCssList(s, ",");
  const layers = [];
  for (const item of items) {
    const tokens = splitCssList(item, " ");
    if (!tokens.length) continue;
    let inset = false;
    let colorToken = "rgba(15, 23, 42, 0.2)";
    const nums = [];
    for (const tok of tokens) {
      if (tok.toLowerCase() === "inset") {
        inset = true;
      } else if (/^-?(?:\d+|\.\d)/.test(tok)) {
        const p = parseNumeric(tok);
        nums.push(p ? p.num : 0);
      } else {
        colorToken = tok;
      }
    }
    const parsedColor = parseColor(colorToken);
    const hex = parsedColor ? hexOf(parsedColor) : "#0f172a";
    const opacity = parsedColor ? Math.round(parsedColor.a * 100) / 100 : 0.2;
    layers.push({
      enabled: true,
      inset,
      x: Math.round((nums[0] ?? 0) * 100) / 100,
      y: Math.round((nums[1] ?? 0) * 100) / 100,
      blur: Math.max(0, Math.round((nums[2] ?? 0) * 100) / 100),
      spread: Math.round((nums[3] ?? 0) * 100) / 100,
      color: hex,
      opacity,
    });
  }
  return layers;
}

export function serializeShadowLayers(layers) {
  if (!Array.isArray(layers) || layers.length === 0) return "none";
  const parts = [];
  for (const layer of layers) {
    if (!layer || layer.enabled === false) continue;
    const parsed = parseColor(layer.color || "#0f172a") || { r: 15, g: 23, b: 42, a: 1 };
    const alpha = Number.isFinite(Number(layer.opacity))
      ? Math.max(0, Math.min(1, Math.round(Number(layer.opacity) * 100) / 100))
      : parsed.a;
    const colorOut =
      alpha >= 0.995
        ? hexOf({ r: parsed.r, g: parsed.g, b: parsed.b, a: 1 })
        : `rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, ${alpha})`;
    const segs = [];
    if (layer.inset) segs.push("inset");
    segs.push(formatNumeric(Number(layer.x) || 0, "px"));
    segs.push(formatNumeric(Number(layer.y) || 0, "px"));
    segs.push(formatNumeric(Math.max(0, Number(layer.blur) || 0), "px"));
    segs.push(formatNumeric(Number(layer.spread) || 0, "px"));
    segs.push(colorOut);
    parts.push(segs.join(" "));
  }
  return parts.length ? parts.join(", ") : "none";
}

// ─── Visual grid-template-columns Track Builder ───
function parseSingleTrackToken(tok) {
  const s = String(tok || "").trim();
  if (!s) return null;
  if (s === "auto" || s === "min-content" || s === "max-content") {
    return { value: 1, unit: "auto" };
  }
  const mm = /^minmax\(\s*0(?:px)?\s*,\s*(-?\d+(?:\.\d+)?)(fr|px|%)\s*\)$/i.exec(s);
  if (mm) {
    return { value: Number(mm[1]) || 1, unit: mm[2].toLowerCase() };
  }
  const p = parseNumeric(s);
  if (p && (p.unit === "fr" || p.unit === "px" || p.unit === "%")) {
    return { value: p.num, unit: p.unit };
  }
  return null;
}

export function parseGridColumnTracks(raw) {
  const s = String(raw || "").trim();
  if (!s || s === "none") {
    return {
      mode: "tracks",
      tracks: [
        { value: 1, unit: "fr" },
        { value: 1, unit: "fr" },
      ],
      minWidth: 220,
      raw: s,
    };
  }

  // Fluid responsive repeat(auto-fit|auto-fill, minmax(220px, 1fr))
  const autoRepeat = /^repeat\(\s*(auto-fit|auto-fill)\s*,\s*minmax\(\s*(\d+(?:\.\d+)?)\s*px\s*,\s*1fr\s*\)\s*\)$/i.exec(s);
  if (autoRepeat) {
    return {
      mode: autoRepeat[1].toLowerCase(),
      tracks: [],
      minWidth: Math.max(60, Math.round(Number(autoRepeat[2]) || 220)),
      raw: s,
    };
  }

  // Fixed repeat(N, minmax(0, 1fr)) or repeat(N, 1fr) or repeat(N, 200px)
  const fixedRepeat = /^repeat\(\s*(\d+)\s*,\s*([^)]+\)?)\s*\)$/i.exec(s);
  if (fixedRepeat) {
    const count = Math.max(1, Math.min(12, parseInt(fixedRepeat[1], 10) || 1));
    const single = parseSingleTrackToken(fixedRepeat[2]);
    if (single) {
      const tracks = [];
      for (let i = 0; i < count; i += 1) tracks.push({ ...single });
      return { mode: "tracks", tracks, minWidth: 220, raw: s };
    }
  }

  // Explicit space-separated track list
  const tokens = splitCssList(s, " ");
  if (tokens.length > 0 && tokens.length <= 12) {
    const parsed = tokens.map(parseSingleTrackToken);
    if (parsed.every(Boolean)) {
      return { mode: "tracks", tracks: parsed, minWidth: 220, raw: s };
    }
  }

  return { mode: "custom", tracks: [], minWidth: 220, raw: s };
}

export function serializeGridColumnTracks(model) {
  if (!model || typeof model !== "object") return "none";
  if (model.mode === "auto-fit" || model.mode === "auto-fill") {
    const minW = Math.max(60, Math.min(800, Math.round(Number(model.minWidth) || 220)));
    return `repeat(${model.mode}, minmax(${minW}px, 1fr))`;
  }
  if (model.mode === "custom") {
    return String(model.raw || "").trim() || "none";
  }
  const tracks = Array.isArray(model.tracks) ? model.tracks.filter(Boolean) : [];
  if (!tracks.length) return "none";
  const allEqual1Fr = tracks.length >= 2 && tracks.every((t) => t.unit === "fr" && Math.abs((Number(t.value) || 0) - 1) < 0.001);
  if (allEqual1Fr) {
    return `repeat(${tracks.length}, minmax(0, 1fr))`;
  }
  return tracks
    .map((t) => {
      if (t.unit === "auto") return "auto";
      const val = Number(t.value);
      const safeVal = Number.isFinite(val) && val > 0 ? Math.round(val * 100) / 100 : 1;
      const unit = t.unit === "px" || t.unit === "%" ? t.unit : "fr";
      return `${safeVal}${unit}`;
    })
    .join(" ");
}

