// SPDX-License-Identifier: MIT
// Design System Consistency / Token Drift Auditor:
// Scans colors, border-radii, spacing, and typography, clusters near-duplicate off-standard values
// using OKLab perceptual distance & numeric tolerance, aligns them to existing :root CSS tokens,
// and builds a single unified refactoring plan for the coding agent.

import { parseColor, hexOf } from "./color-a11y.js";
import {
  getCssomIndex,
  matchesMediaConds,
  splitTopLevel,
  createSelectorBuckets,
  addSelectorToBuckets,
  matchSelectorBuckets,
} from "./cssom-index.js";
import { recordOriginalStyleProp } from "./baseline-diff-meta.js";

const COLOR_CLUSTER_THRESHOLD = 0.048; // OKLab ΔE_OK (~3-5% perceptual difference: groups #6b7280, #6d7280, #717684)
const COLOR_TOKEN_MATCH_MAX = 0.095;   // Max OKLab distance to recommend an existing :root color token
const COLOR_ALPHA_TOLERANCE = 0.14;
const RADIUS_CLUSTER_PX = 2.1;
const RADIUS_TOKEN_MAX_PX = 4.5;
const SPACING_CLUSTER_PX = 2.1;
const SPACING_TOKEN_MAX_PX = 4.5;
const FONT_SIZE_CLUSTER_PX = 1.5;
const FONT_SIZE_TOKEN_MAX_PX = 3.0;

const GENERIC_FONT_FAMILIES = new Set([
  "sans-serif",
  "serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "-apple-system",
  "blinkmacsystemfont",
  "ui-sans-serif",
  "ui-serif",
  "ui-monospace",
  "ui-rounded",
  "emoji",
  "math",
  "fangsong",
]);

const TRACKED_VAR_PROPS = new Set([
  "color",
  "background",
  "background-color",
  "border",
  "border-color",
  "border-top",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "border-radius",
  "border-top-left-radius",
  "gap",
  "row-gap",
  "column-gap",
  "grid-gap",
  "padding",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "padding-inline",
  "padding-block",
  "margin",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "margin-inline",
  "margin-block",
  "font",
  "font-family",
  "font-size",
]);

function srgbChannelToLinear(c) {
  const s = Math.max(0, Math.min(1, c / 255));
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function linearChannelToSrgb(c) {
  const clamped = Math.max(0, Math.min(1, c));
  const v = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(v * 255)));
}

/**
 * Parses standard CSS colors (#hex, rgb/rgba, hsl/hsla) plus CSS Color 4 oklch()/oklab().
 */
export function parseAnyColor(value) {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const std = parseColor(trimmed);
  if (std) return std;

  const lower = trimmed.toLowerCase();
  const oklch = /^oklch\(\s*([\d.]+%?)\s+([\d.]+)\s+(-?[\d.]+)(?:deg)?(?:\s*\/\s*([\d.]+%?))?\s*\)$/.exec(lower);
  if (oklch) {
    const L = oklch[1].endsWith("%") ? parseFloat(oklch[1]) / 100 : parseFloat(oklch[1]);
    const C = parseFloat(oklch[2]);
    const Hdeg = parseFloat(oklch[3]);
    let alpha = 1;
    if (oklch[4] !== undefined) {
      alpha = oklch[4].endsWith("%") ? parseFloat(oklch[4]) / 100 : parseFloat(oklch[4]);
    }
    if (![L, C, Hdeg, alpha].every(Number.isFinite)) return null;
    const hRad = (Hdeg * Math.PI) / 180;
    return oklabToRgb({ L, a: C * Math.cos(hRad), b: C * Math.sin(hRad) }, Math.max(0, Math.min(1, alpha)));
  }

  const oklab = /^oklab\(\s*([\d.]+%?)\s+(-?[\d.]+)\s+(-?[\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/.exec(lower);
  if (oklab) {
    const L = oklab[1].endsWith("%") ? parseFloat(oklab[1]) / 100 : parseFloat(oklab[1]);
    const a = parseFloat(oklab[2]);
    const b = parseFloat(oklab[3]);
    let alpha = 1;
    if (oklab[4] !== undefined) {
      alpha = oklab[4].endsWith("%") ? parseFloat(oklab[4]) / 100 : parseFloat(oklab[4]);
    }
    if (![L, a, b, alpha].every(Number.isFinite)) return null;
    return oklabToRgb({ L, a, b }, Math.max(0, Math.min(1, alpha)));
  }

  return null;
}

function oklabToRgb(lab, alpha = 1) {
  const l_ = lab.L + 0.3963377774 * lab.a + 0.2158037573 * lab.b;
  const m_ = lab.L - 0.1055613458 * lab.a - 0.0638541728 * lab.b;
  const s_ = lab.L - 0.0894841775 * lab.a - 1.2914855480 * lab.b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const rLin = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const gLin = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bLin = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;
  return {
    r: linearChannelToSrgb(rLin),
    g: linearChannelToSrgb(gLin),
    b: linearChannelToSrgb(bLin),
    a: alpha,
  };
}

/**
 * Converts sRGB { r, g, b } (0..255) into perceptual OKLab { L, a, b }.
 */
export function rgbToOklab(input) {
  const rgb = typeof input === "string" ? parseAnyColor(input) : input;
  if (!rgb) return null;
  const r = srgbChannelToLinear(rgb.r);
  const g = srgbChannelToLinear(rgb.g);
  const b = srgbChannelToLinear(rgb.b);
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);
  return {
    L: 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
    a: 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
    b: 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_,
    alpha: rgb.a ?? 1,
  };
}

/**
 * Perceptual OKLab distance (ΔE_OK) between two colors, including weighted alpha difference.
 */
export function oklabDistance(a, b) {
  const lab1 = a && typeof a.L === "number" ? a : rgbToOklab(a);
  const lab2 = b && typeof b.L === "number" ? b : rgbToOklab(b);
  if (!lab1 || !lab2) return Infinity;
  const dL = lab1.L - lab2.L;
  const da = lab1.a - lab2.a;
  const db = lab1.b - lab2.b;
  const dAlpha = (lab1.alpha ?? 1) - (lab2.alpha ?? 1);
  return Math.round(Math.sqrt(dL * dL + da * da + db * db + dAlpha * dAlpha * 0.65) * 10000) / 10000;
}

export function formatColorKey(rgb) {
  if (!rgb) return "";
  const alpha = rgb.a ?? 1;
  if (alpha >= 0.995) return hexOf(rgb).toLowerCase();
  const aStr = Number(alpha.toFixed(2));
  return `rgba(${Math.round(rgb.r)}, ${Math.round(rgb.g)}, ${Math.round(rgb.b)}, ${aStr})`;
}

export function parseCssLengthPx(raw, rootFontSizePx = 16) {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed === "auto" || trimmed === "none" || trimmed === "normal") return null;
  if (trimmed === "0") return 0;
  const m = /^(-?[\d.]+)(px|rem|em)$/.exec(trimmed);
  if (!m) return null;
  const num = parseFloat(m[1]);
  if (!Number.isFinite(num)) return null;
  if (m[2] === "px") return Math.round(num * 100) / 100;
  return Math.round(num * rootFontSizePx * 100) / 100;
}

export function formatPx(px) {
  if (!Number.isFinite(px)) return "0px";
  const rounded = Math.round(px * 2) / 2;
  return Number.isInteger(rounded) ? `${rounded}px` : `${rounded.toFixed(1)}px`;
}

export function normalizeFontFamily(raw) {
  if (typeof raw !== "string") return { primary: "", normalized: "", generic: "" };
  const parts = raw
    .split(",")
    .map((p) => p.trim().replace(/^["']+|["']+$/g, "").trim())
    .filter(Boolean);
  if (!parts.length) return { primary: "", normalized: "", generic: "" };
  const nonGeneric = parts.find((p) => !GENERIC_FONT_FAMILIES.has(p.toLowerCase()));
  const generic = [...parts].reverse().find((p) => GENERIC_FONT_FAMILIES.has(p.toLowerCase())) || "";
  const primary = nonGeneric || parts[0];
  return {
    primary,
    normalized: primary.toLowerCase(),
    generic: generic.toLowerCase(),
    stack: parts.join(", "),
  };
}

function inferColorRole(tokenName) {
  const n = String(tokenName || "").toLowerCase();
  if (/(?:ink|text|fg|foreground|body|heading|title|label|muted|caption|copy)/.test(n)) return "text";
  if (/(?:bg|background|surface|canvas|card|panel|sheet|topbar|subtle|elevated|fill)/.test(n)) return "surface";
  if (/(?:border|line|stroke|divider|hair|outline|ring|separator)/.test(n)) return "border";
  if (/(?:brand|accent|primary|secondary|cta|vermilion|emerald|amber|sky|danger|error|warn|success|info)/.test(n)) return "brand";
  return "any";
}

function propToColorRole(prop) {
  if (prop === "color") return "text";
  if (prop === "background-color") return "surface";
  if (prop === "border-color") return "border";
  return "any";
}

/**
 * Classifies a single :root custom property into design system token categories.
 */
export function classifyRootToken(name, rawValue, rootFontSizePx = 16) {
  if (typeof name !== "string" || !name.startsWith("--")) return null;
  if (name.startsWith("--rl-") || name.startsWith("--lr-")) return null;
  const val = String(rawValue || "").trim();
  if (!val || /^(?:initial|inherit|unset|none|auto|transparent)$/i.test(val)) return null;
  const lowerName = name.toLowerCase();

  // Skip shadow/gradient/z-index/motion/easing tokens
  if (/(?:shadow|gradient|blur|z-index|zindex|ease|duration|delay|transition|dot-color|opacity)/.test(lowerName)) {
    return null;
  }

  // 1. Color token
  const color = parseAnyColor(val);
  if (color && (color.a ?? 1) > 0.01) {
    return {
      category: "color",
      name,
      cssVar: `var(${name})`,
      rawValue: val,
      displayValue: formatColorKey(color),
      hex: hexOf(color).toLowerCase(),
      rgba: color,
      oklab: rgbToOklab(color),
      role: inferColorRole(lowerName),
    };
  }

  // 2. Numeric px/rem tokens (radius, spacing, font-size)
  const px = parseCssLengthPx(val, rootFontSizePx);
  if (px !== null && px > 0) {
    if (/(?:radius|rad|round|corner)/.test(lowerName)) {
      return {
        category: "radius",
        name,
        cssVar: `var(${name})`,
        rawValue: val,
        displayValue: formatPx(px),
        px,
      };
    }
    if (/(?:space|spacing|gap|pad|padding|margin|gutter|inset|step)/.test(lowerName)) {
      return {
        category: "spacing",
        name,
        cssVar: `var(${name})`,
        rawValue: val,
        displayValue: formatPx(px),
        px,
      };
    }
    if (/(?:^--text-|^--font-size|^--fs-|^--type-size|^--size-text|font-size|fontsize)/.test(lowerName)) {
      return {
        category: "fontSize",
        name,
        cssVar: `var(${name})`,
        rawValue: val,
        displayValue: formatPx(px),
        px,
      };
    }
  }

  // 3. Font-family token
  if (/(?:font|family|typeface)/.test(lowerName) && !/(?:weight|size|line|height|tracking|spacing|style)/.test(lowerName)) {
    if (!/\d/.test(val) && !val.includes("(")) {
      const info = normalizeFontFamily(val);
      if (info.primary) {
        return {
          category: "fontFamily",
          name,
          cssVar: `var(${name})`,
          rawValue: val,
          displayValue: info.primary,
          primary: info.primary,
          normalized: info.normalized,
          generic: info.generic,
          stack: info.stack,
        };
      }
    }
  }

  return null;
}

/**
 * Collects all active :root design tokens from document stylesheets + computed :root styles.
 */
export function collectRootDesignTokens(doc, win = typeof window !== "undefined" ? window : null) {
  const tokens = {
    color: [],
    radius: [],
    spacing: [],
    fontFamily: [],
    fontSize: [],
    total: 0,
    rootFontSizePx: 16,
  };
  if (!doc) return tokens;

  const docEl = doc.documentElement;
  const getCS = win && typeof win.getComputedStyle === "function"
    ? win.getComputedStyle.bind(win)
    : typeof getComputedStyle === "function"
      ? getComputedStyle
      : null;
  const rootCs = docEl && getCS ? getCS(docEl) : null;
  const rootFontSizePx = rootCs ? parseFloat(rootCs.fontSize) || 16 : 16;
  tokens.rootFontSizePx = rootFontSizePx;

  const cssom = getCssomIndex(doc);
  const candidateNames = new Set();
  for (const name of cssom.rootPropNames || []) {
    candidateNames.add(name);
  }
  // Fallback if customProps exist on html/body without :root selector
  if (candidateNames.size === 0 && cssom.customProps) {
    for (const name of cssom.customProps.keys()) {
      candidateNames.add(name);
    }
  }
  // Also include inline custom props set directly on documentElement
  if (docEl && docEl.style) {
    for (let i = 0; i < docEl.style.length; i += 1) {
      const n = docEl.style[i];
      if (n && n.startsWith("--") && !n.startsWith("--rl-") && !n.startsWith("--lr-")) {
        candidateNames.add(n);
      }
    }
  }

  const seenNames = new Set();
  for (const name of candidateNames) {
    if (seenNames.has(name)) continue;
    seenNames.add(name);
    const liveVal = rootCs ? String(rootCs.getPropertyValue(name) || "").trim() : "";
    const fallbackVal = cssom.customProps ? String(cssom.customProps.get(name) || "").trim() : "";
    const resolvedVal = liveVal || fallbackVal;
    const classified = classifyRootToken(name, resolvedVal, rootFontSizePx);
    if (!classified) continue;
    tokens[classified.category].push(classified);
    tokens.total += 1;
  }

  tokens.radius.sort((a, b) => a.px - b.px);
  tokens.spacing.sort((a, b) => a.px - b.px);
  tokens.fontSize.sort((a, b) => a.px - b.px);
  return tokens;
}

function canonicalPropFamily(propName) {
  const p = String(propName || "").toLowerCase();
  if (p === "color") return "color";
  if (p === "background" || p === "background-color") return "background-color";
  if (p.startsWith("border") && p.includes("radius")) return "border-radius";
  if (p.startsWith("border")) return "border-color";
  if (p === "gap" || p === "row-gap" || p === "column-gap" || p === "grid-gap") return "gap";
  if (p.startsWith("padding")) return "padding";
  if (p.startsWith("margin")) return "margin";
  if (p === "font" || p === "font-family") return "font-family";
  if (p === "font-size") return "font-size";
  return "";
}

const DYNAMIC_PSEUDO_RE = /:(?:hover|active|focus|focus-visible|focus-within|before|after|placeholder|selection)/i;

function normalizeTokenizedPropIndex(rawIndex) {
  if (!rawIndex || typeof rawIndex.entries !== "function") return null;
  const normalized = new Map();
  for (const [fam, val] of rawIndex.entries()) {
    if (!val) continue;
    if (val.byId && val.byClass && val.byTag && val.universal) {
      normalized.set(fam, val);
    } else if (Array.isArray(val) && val.length > 0) {
      const buckets = createSelectorBuckets();
      const seen = new Set();
      for (let i = 0; i < val.length; i += 1) {
        for (const sel of splitTopLevel(String(val[i] || ""), ",")) {
          if (!sel || seen.has(sel)) continue;
          seen.add(sel);
          addSelectorToBuckets(buckets, sel);
        }
      }
      if (buckets.all.length > 0) normalized.set(fam, buckets);
    }
  }
  return normalized;
}

/**
 * Builds a bucketed index of CSS rules that declare var(--...) per canonical property family,
 * reusing cssom-index.js so we never re-walk document.styleSheets and match in O(1) subject buckets.
 */
export function buildTokenizedPropIndex(doc, win = typeof window !== "undefined" ? window : null) {
  const byProp = new Map();
  if (!doc) return byProp;

  const cssom = getCssomIndex(doc);
  const varRuleList = cssom.varRuleList || [];
  const seenPerProp = new Map();

  for (let r = 0; r < varRuleList.length; r += 1) {
    const { rule, mediaConds } = varRuleList[r];
    if (!matchesMediaConds(mediaConds, win)) continue;
    const st = rule.style;
    const selText = String(rule.selectorText || "").trim();
    if (!st || !selText || selText.includes(":root")) continue;

    const matchedFamilies = new Set();
    for (let i = 0; i < st.length; i += 1) {
      const prop = st[i];
      if (!TRACKED_VAR_PROPS.has(prop)) continue;
      const val = st.getPropertyValue(prop);
      if (!val || !val.includes("var(--")) continue;
      if (val.includes("--rl-") || val.includes("--lr-")) continue;
      const fam = canonicalPropFamily(prop);
      if (fam) matchedFamilies.add(fam);
    }

    if (matchedFamilies.size === 0) continue;
    const cleanSelectors = splitTopLevel(selText, ",").filter((s) => s && !DYNAMIC_PSEUDO_RE.test(s));
    if (!cleanSelectors.length) continue;

    for (const fam of matchedFamilies) {
      let buckets = byProp.get(fam);
      let seen = seenPerProp.get(fam);
      if (!buckets) {
        buckets = createSelectorBuckets();
        seen = new Set();
        byProp.set(fam, buckets);
        seenPerProp.set(fam, seen);
      }
      for (let j = 0; j < cleanSelectors.length; j += 1) {
        const sel = cleanSelectors[j];
        if (seen.has(sel)) continue;
        seen.add(sel);
        addSelectorToBuckets(buckets, sel);
      }
    }
  }

  return byProp;
}

function cacheGet(weakMap, el, key) {
  const m = weakMap ? weakMap.get(el) : null;
  return m && m.has(key) ? m.get(key) : undefined;
}

function cacheSet(weakMap, el, key, value) {
  if (!weakMap || !el) return;
  let m = weakMap.get(el);
  if (!m) {
    m = new Map();
    weakMap.set(el, m);
  }
  m.set(key, value);
}

function isElementPropTokenized(el, propFamily, tokenizedPropIndex, directCache = null) {
  if (!el || !propFamily) return false;
  const cached = cacheGet(directCache, el, propFamily);
  if (cached !== undefined) return cached;

  let hit = false;
  if (el.style && typeof el.style.getPropertyValue === "function") {
    const inlineVal = el.style.getPropertyValue(propFamily);
    if (inlineVal && inlineVal.includes("var(--") && !inlineVal.includes("--rl-")) {
      hit = true;
    }
  }
  if (!hit && tokenizedPropIndex && typeof el.matches === "function") {
    const entry = tokenizedPropIndex.get(propFamily);
    if (entry) {
      if (entry.byId) {
        hit = matchSelectorBuckets(el, entry);
      } else if (Array.isArray(entry)) {
        for (let i = 0; i < entry.length; i += 1) {
          try { if (el.matches(entry[i])) { hit = true; break; } } catch {}
        }
      }
    }
  }
  cacheSet(directCache, el, propFamily, hit);
  return hit;
}

function isInheritedPropTokenized(el, propFamily, styleKey, computedVal, tokenizedPropIndex, getStyle, directCache = null, inheritedCache = null) {
  if (!el) return false;
  const cachedSelf = cacheGet(inheritedCache, el, propFamily);
  if (cachedSelf !== undefined) return cachedSelf;

  if (isElementPropTokenized(el, propFamily, tokenizedPropIndex, directCache)) {
    cacheSet(inheritedCache, el, propFamily, true);
    return true;
  }
  if (!getStyle) {
    cacheSet(inheritedCache, el, propFamily, false);
    return false;
  }

  const chain = [el];
  let cur = el.parentElement;
  let result = false;
  let hitDepthCap = false;

  for (let depth = 0; depth < 18 && cur; depth += 1) {
    const pcs = getStyle(cur);
    if (!pcs || pcs[styleKey] !== computedVal) break;

    const cachedAnc = cacheGet(inheritedCache, cur, propFamily);
    if (cachedAnc !== undefined) {
      result = cachedAnc;
      break;
    }
    if (isElementPropTokenized(cur, propFamily, tokenizedPropIndex, directCache)) {
      cacheSet(inheritedCache, cur, propFamily, true);
      result = true;
      break;
    }
    chain.push(cur);
    cur = cur.parentElement;
    if (depth === 17 && cur) hitDepthCap = true;
  }

  if (result || !hitDepthCap) {
    for (let i = 0; i < chain.length; i += 1) {
      cacheSet(inheritedCache, chain[i], propFamily, result);
    }
  } else {
    cacheSet(inheritedCache, el, propFamily, false);
  }
  return result;
}

function hasDirectVisibleText(node) {
  const children = node?.childNodes;
  if (!children) return false;
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    if (child && child.nodeType === 3 && String(child.textContent || "").trim().length > 0) {
      return true;
    }
  }
  return false;
}

function createBucket(category, key, meta) {
  return {
    category,
    key,
    displayValue: meta.displayValue || key,
    ...meta,
    count: 0,
    tokenizedCount: 0,
    hardcodedCount: 0,
    props: Object.create(null),
    selectors: [],
    selectorSet: new Set(),
    elements: [],
    elementSet: new Set(),
    hardcodedElements: [],
    hardcodedElementSet: new Set(),
    hardcodedPropsByEl: new Map(),
  };
}

/**
 * Creates a lightweight single-pass collector to run inside audit-drawer.js's time-sliced DOM loop
 * using already-computed CSSStyleDeclaration (`cs`) and DOMRect (`rect`) with zero extra layout reads.
 */
export function createTokenDriftCollector(rootTokens, tokenizedPropIndex = null, options = {}) {
  const rawGetSelector = options.cssPath || ((el) => el?.tagName?.toLowerCase() || "");
  const selectorCache = typeof WeakMap === "function" ? new WeakMap() : null;
  const getSelector = (el) => {
    if (!selectorCache || !el || typeof el !== "object") return rawGetSelector(el);
    let cached = selectorCache.get(el);
    if (cached === undefined) {
      cached = rawGetSelector(el) || "";
      selectorCache.set(el, cached);
    }
    return cached;
  };
  const normalizedTokIndex = normalizeTokenizedPropIndex(tokenizedPropIndex);
  const directTokCache = typeof WeakMap === "function" ? new WeakMap() : null;
  const inheritedTokCache = typeof WeakMap === "function" ? new WeakMap() : null;
  const buckets = {
    color: new Map(),
    radius: new Map(),
    spacing: new Map(),
    fontFamily: new Map(),
    fontSize: new Map(),
  };

  let totalDeclarations = 0;
  let tokenizedDeclarations = 0;
  let elementsScanned = 0;

  // Cache font-family inheritance check by element
  const tokenColorHexSet = new Set((rootTokens?.color || []).map((t) => t.displayValue));
  const tokenRadiusPxSet = new Set((rootTokens?.radius || []).map((t) => Math.round(t.px * 2) / 2));
  const tokenSpacingPxSet = new Set((rootTokens?.spacing || []).map((t) => Math.round(t.px * 2) / 2));
  const tokenFontNormSet = new Set((rootTokens?.fontFamily || []).map((t) => t.normalized));
  const tokenFontSizePxSet = new Set((rootTokens?.fontSize || []).map((t) => Math.round(t.px * 2) / 2));

  function record(category, key, meta, { el, prop, tokenized, exactTokenMatch }) {
    totalDeclarations += 1;
    if (tokenized) tokenizedDeclarations += 1;

    const map = buckets[category];
    let bucket = map.get(key);
    if (!bucket) {
      bucket = createBucket(category, key, { ...meta, exactTokenMatch: Boolean(exactTokenMatch) });
      map.set(key, bucket);
    }
    bucket.count += 1;
    if (tokenized) {
      bucket.tokenizedCount += 1;
    } else {
      bucket.hardcodedCount += 1;
      bucket.props[prop] = (bucket.props[prop] || 0) + 1;
      if (el) {
        if (!bucket.hardcodedElementSet.has(el)) {
          bucket.hardcodedElementSet.add(el);
          if (bucket.hardcodedElements.length < 48) {
            bucket.hardcodedElements.push(el);
          }
          if (bucket.selectors.length < 10) {
            const sel = getSelector(el);
            if (sel && !bucket.selectorSet.has(sel)) {
              bucket.selectorSet.add(sel);
              bucket.selectors.push(sel);
            }
          }
        }
        let propSet = bucket.hardcodedPropsByEl.get(el);
        if (!propSet) {
          propSet = new Set();
          bucket.hardcodedPropsByEl.set(el, propSet);
        }
        propSet.add(prop);
      }
    }
    if (el && !bucket.elementSet.has(el)) {
      bucket.elementSet.add(el);
      if (bucket.elements.length < 48) bucket.elements.push(el);
    }
  }

  function sampleElement(el, cs, rect, getStyle) {
    if (!el || !cs) return;
    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) === 0) return;
    const tag = (el.tagName || "").toLowerCase();
    if (tag === "html" || tag === "body" || tag === "svg" || tag === "path" || tag === "circle" || tag === "rect" || tag === "line" || tag === "polyline" || tag === "polygon") {
      return;
    }
    elementsScanned += 1;
    const directText = hasDirectVisibleText(el);

    // 1. Colors: text color, background-color, border-color
    if (directText) {
      const fg = parseAnyColor(cs.color);
      if (fg && (fg.a ?? 1) > 0.05) {
        const key = formatColorKey(fg);
        // Check tokenized directly or inherited along equal-value ancestor chain (memoized per element)
        const tokenized = isInheritedPropTokenized(el, "color", "color", cs.color, normalizedTokIndex, getStyle, directTokCache, inheritedTokCache);
        record(
          "color",
          key,
          { displayValue: key, hex: hexOf(fg).toLowerCase(), rgba: fg, oklab: rgbToOklab(fg) },
          { el, prop: "color", tokenized, exactTokenMatch: tokenColorHexSet.has(key) }
        );
      }
    }

    const bg = parseAnyColor(cs.backgroundColor);
    if (bg && (bg.a ?? 1) > 0.04) {
      const key = formatColorKey(bg);
      const tokenized = isElementPropTokenized(el, "background-color", normalizedTokIndex, directTokCache);
      record(
        "color",
        key,
        { displayValue: key, hex: hexOf(bg).toLowerCase(), rgba: bg, oklab: rgbToOklab(bg) },
        { el, prop: "background-color", tokenized, exactTokenMatch: tokenColorHexSet.has(key) }
      );
    }

    const borderWidth = parseFloat(cs.borderTopWidth) || 0;
    if (borderWidth > 0 && cs.borderTopStyle && cs.borderTopStyle !== "none") {
      const bc = parseAnyColor(cs.borderTopColor);
      if (bc && (bc.a ?? 1) > 0.04) {
        const key = formatColorKey(bc);
        const tokenized = isElementPropTokenized(el, "border-color", normalizedTokIndex, directTokCache);
        record(
          "color",
          key,
          { displayValue: key, hex: hexOf(bc).toLowerCase(), rgba: bc, oklab: rgbToOklab(bc) },
          { el, prop: "border-color", tokenized, exactTokenMatch: tokenColorHexSet.has(key) }
        );
      }
    }

    // 2. Border Radius (ignore 0px and exact circular avatars/dots where r >= min(w,h)/2 on squares)
    const rawRadius = parseFloat(cs.borderTopLeftRadius) || 0;
    if (rawRadius >= 1) {
      const w = rect ? rect.width : 0;
      const h = rect ? rect.height : 0;
      const isCircle = w > 0 && h > 0 && Math.abs(w - h) <= 2 && rawRadius >= Math.min(w, h) / 2 - 0.5;
      const isPill = rawRadius >= 900 || (h > 0 && w > h * 1.3 && rawRadius >= h / 2 - 0.5);
      if (!isCircle && !isPill) {
        const px = Math.round(rawRadius * 2) / 2;
        const key = formatPx(px);
        const tokenized = isElementPropTokenized(el, "border-radius", normalizedTokIndex, directTokCache);
        record(
          "radius",
          key,
          { displayValue: key, px },
          { el, prop: "border-radius", tokenized, exactTokenMatch: tokenRadiusPxSet.has(px) }
        );
      }
    }

    // 3. Spacing: gap (flex/grid) + non-zero padding
    const display = cs.display || "";
    if (display.includes("flex") || display.includes("grid")) {
      const rowGap = parseFloat(cs.rowGap);
      const colGap = parseFloat(cs.columnGap);
      const gapPx = Number.isFinite(rowGap) && rowGap > 0
        ? rowGap
        : Number.isFinite(colGap) && colGap > 0
          ? colGap
          : 0;
      if (gapPx >= 2 && gapPx <= 96) {
        const px = Math.round(gapPx * 2) / 2;
        const key = formatPx(px);
        const tokenized = isElementPropTokenized(el, "gap", normalizedTokIndex, directTokCache);
        record(
          "spacing",
          key,
          { displayValue: key, px },
          { el, prop: "gap", tokenized, exactTokenMatch: tokenSpacingPxSet.has(px) }
        );
      }
    }

    const pt = parseFloat(cs.paddingTop) || 0;
    const pr = parseFloat(cs.paddingRight) || 0;
    const pb = parseFloat(cs.paddingBottom) || 0;
    const pl = parseFloat(cs.paddingLeft) || 0;
    const padCandidates = new Set();
    for (const v of [pt, pr, pb, pl]) {
      if (v >= 2 && v <= 96) padCandidates.add(Math.round(v * 2) / 2);
    }
    if (padCandidates.size > 0) {
      const tokenized = isElementPropTokenized(el, "padding", normalizedTokIndex, directTokCache);
      for (const px of padCandidates) {
        const key = formatPx(px);
        record(
          "spacing",
          key,
          { displayValue: key, px },
          { el, prop: "padding", tokenized, exactTokenMatch: tokenSpacingPxSet.has(px) }
        );
      }
    }

    // 4. Typography: font-family & font-size (on elements with direct text)
    if (directText) {
      const fInfo = normalizeFontFamily(cs.fontFamily);
      if (fInfo.primary) {
        const tokenized = isInheritedPropTokenized(el, "font-family", "fontFamily", cs.fontFamily, normalizedTokIndex, getStyle, directTokCache, inheritedTokCache);
        record(
          "fontFamily",
          fInfo.normalized,
          { displayValue: fInfo.primary, primary: fInfo.primary, normalized: fInfo.normalized, generic: fInfo.generic, stack: fInfo.stack },
          { el, prop: "font-family", tokenized, exactTokenMatch: tokenFontNormSet.has(fInfo.normalized) }
        );
      }

      const fsPx = parseFloat(cs.fontSize);
      if (Number.isFinite(fsPx) && fsPx >= 8 && fsPx <= 96) {
        const px = Math.round(fsPx * 2) / 2;
        const key = formatPx(px);
        const tokenized = isInheritedPropTokenized(el, "font-size", "fontSize", cs.fontSize, normalizedTokIndex, getStyle, directTokCache, inheritedTokCache);
        record(
          "fontSize",
          key,
          { displayValue: key, px },
          { el, prop: "font-size", tokenized, exactTokenMatch: tokenFontSizePxSet.has(px) }
        );
      }
    }
  }

  function snapshot() {
    return {
      buckets,
      totalDeclarations,
      tokenizedDeclarations,
      elementsScanned,
    };
  }

  return {
    sampleElement,
    snapshot,
  };
}

/**
 * Agglomerative complete-linkage clustering using a precomputed symmetric distance matrix
 * and Lance-Williams max-distance updates with nearest-neighbor caching (O(K^2) typical vs O(K^4)).
 */
function clusterCompleteLinkage(items, distanceFn, threshold) {
  const k = items.length;
  if (k === 0) return [];
  if (k === 1) return [[items[0]]];

  const dist = new Float64Array(k * k);
  const clusters = new Array(k);
  const alive = new Uint8Array(k);
  const nnIdx = new Int32Array(k);
  const nnDist = new Float64Array(k);

  for (let i = 0; i < k; i += 1) {
    clusters[i] = [items[i]];
    alive[i] = 1;
    nnIdx[i] = -1;
    nnDist[i] = Infinity;
  }

  for (let i = 0; i < k; i += 1) {
    const rowI = i * k;
    for (let j = i + 1; j < k; j += 1) {
      const d = distanceFn(items[i], items[j]);
      dist[rowI + j] = d;
      dist[j * k + i] = d;
      if (d < nnDist[i]) {
        nnDist[i] = d;
        nnIdx[i] = j;
      }
      if (d < nnDist[j]) {
        nnDist[j] = d;
        nnIdx[j] = i;
      }
    }
  }

  const refreshNearest = (idx) => {
    let bestJ = -1;
    let bestD = Infinity;
    const row = idx * k;
    for (let j = 0; j < k; j += 1) {
      if (j === idx || !alive[j]) continue;
      const d = dist[row + j];
      if (d < bestD) {
        bestD = d;
        bestJ = j;
      }
    }
    nnIdx[idx] = bestJ;
    nnDist[idx] = bestD;
  };

  for (let merges = 0; merges < k - 1; merges += 1) {
    let bestA = -1;
    let bestB = -1;
    let bestD = Infinity;
    for (let i = 0; i < k; i += 1) {
      if (!alive[i]) continue;
      const d = nnDist[i];
      if (d <= threshold && d < bestD) {
        bestD = d;
        const j = nnIdx[i];
        bestA = i < j ? i : j;
        bestB = i < j ? j : i;
      }
    }
    if (bestA < 0) break;

    const merged = clusters[bestA];
    const donor = clusters[bestB];
    for (let m = 0; m < donor.length; m += 1) merged.push(donor[m]);
    clusters[bestB] = null;
    alive[bestB] = 0;

    const rowA = bestA * k;
    const rowB = bestB * k;
    let bestANeighbor = -1;
    let bestADist = Infinity;

    for (let c = 0; c < k; c += 1) {
      if (!alive[c] || c === bestA) continue;
      const dA = dist[rowA + c];
      const dB = dist[rowB + c];
      const nextD = dA >= dB ? dA : dB;
      dist[rowA + c] = nextD;
      dist[c * k + bestA] = nextD;
      if (nextD < bestADist) {
        bestADist = nextD;
        bestANeighbor = c;
      }
      if (nnIdx[c] === bestA || nnIdx[c] === bestB) {
        refreshNearest(c);
      } else if (nextD < nnDist[c]) {
        nnDist[c] = nextD;
        nnIdx[c] = bestA;
      }
    }
    nnIdx[bestA] = bestANeighbor;
    nnDist[bestA] = bestADist;
  }

  const out = [];
  for (let i = 0; i < k; i += 1) {
    if (clusters[i]) out.push(clusters[i]);
  }
  return out;
}

function dominantPropFromMap(propsObj) {
  let best = "";
  let max = -1;
  for (const [k, v] of Object.entries(propsObj || {})) {
    if (v > max) {
      max = v;
      best = k;
    }
  }
  return best;
}

function mergeClusterProps(variants) {
  const merged = Object.create(null);
  for (const v of variants) {
    for (const [k, c] of Object.entries(v.props || {})) {
      merged[k] = (merged[k] || 0) + c;
    }
  }
  return merged;
}

function mergeClusterSelectorsAndElements(variants) {
  const selectors = [];
  const selSet = new Set();
  const elements = [];
  const elSet = new Set();
  const propsByEl = new Map();

  for (const v of variants) {
    for (const s of v.selectors || []) {
      if (!selSet.has(s) && selectors.length < 12) {
        selSet.add(s);
        selectors.push(s);
      }
    }
    for (const el of v.hardcodedElements || []) {
      if (!elSet.has(el)) {
        elSet.add(el);
        elements.push(el);
      }
      const pSet = v.hardcodedPropsByEl?.get(el);
      if (pSet) {
        let targetSet = propsByEl.get(el);
        if (!targetSet) {
          targetSet = new Set();
          propsByEl.set(el, targetSet);
        }
        for (const p of pSet) targetSet.add(p);
      }
    }
  }
  return { selectors, elements, propsByEl };
}

function matchColorTokens(centroidLab, primaryRole, rootColorTokens) {
  if (!centroidLab || !Array.isArray(rootColorTokens) || !rootColorTokens.length) return [];
  const scored = [];
  for (const tok of rootColorTokens) {
    if (!tok.oklab) continue;
    if (Math.abs((centroidLab.alpha ?? 1) - (tok.oklab.alpha ?? 1)) > COLOR_ALPHA_TOLERANCE) continue;
    const rawDist = oklabDistance(centroidLab, tok.oklab);
    const roleBonus =
      primaryRole !== "any" && tok.role === primaryRole
        ? 0.012
        : primaryRole !== "any" && tok.role !== "any" && tok.role !== primaryRole
          ? -0.008
          : 0;
    scored.push({
      token: tok,
      delta: rawDist,
      score: Math.max(0, rawDist - roleBonus),
    });
  }
  scored.sort((a, b) => a.score - b.score || a.delta - b.delta);
  return scored.slice(0, 4);
}

function matchNumericTokens(centerPx, rootTokensList, maxDeltaPx) {
  if (!Number.isFinite(centerPx) || !Array.isArray(rootTokensList) || !rootTokensList.length) return [];
  const scored = rootTokensList
    .map((tok) => ({
      token: tok,
      delta: Math.round(Math.abs(centerPx - tok.px) * 100) / 100,
    }))
    .sort((a, b) => a.delta - b.delta);
  return scored.filter((s) => s.delta <= Math.max(maxDeltaPx, centerPx * 0.35)).slice(0, 4);
}

function matchFontFamilyTokens(variant, rootFontTokens) {
  if (!variant || !Array.isArray(rootFontTokens) || !rootFontTokens.length) return [];
  const exact = rootFontTokens.filter((t) => t.normalized === variant.normalized);
  if (exact.length) {
    return exact.map((t) => ({ token: t, delta: 0 }));
  }
  // Match by generic family (monospace -> --font-mono, serif -> --font-serif, sans-serif -> --font-sans/display)
  const scored = rootFontTokens.map((t) => {
    const sameGeneric = variant.generic && t.generic && variant.generic === t.generic;
    const isMonoName = t.name.toLowerCase().includes("mono");
    const isDisplayName = t.name.toLowerCase().includes("display");
    const wantsMono = variant.generic === "monospace" || /mono|code|consolas|menlo|courier/i.test(variant.primary);
    let score = 0.6;
    if (wantsMono && isMonoName) score = 0.1;
    else if (!wantsMono && !isMonoName && sameGeneric) score = isDisplayName ? 0.25 : 0.15;
    else if (sameGeneric) score = 0.3;
    return { token: t, delta: score };
  });
  scored.sort((a, b) => a.delta - b.delta);
  return scored.slice(0, 3);
}

/**
 * Analyzes collected samples against :root design tokens, returning grouped near-duplicate drift clusters,
 * suggested :root token alignments, and a Design System Consistency score.
 */
export function analyzeTokenDrift(collected, rootTokens, options = {}) {
  const snap = typeof collected?.snapshot === "function" ? collected.snapshot() : collected;
  const buckets = snap?.buckets || {
    color: new Map(),
    radius: new Map(),
    spacing: new Map(),
    fontFamily: new Map(),
    fontSize: new Map(),
  };
  const rt = rootTokens || { color: [], radius: [], spacing: [], fontFamily: [], fontSize: [], total: 0 };

  const clusters = [];
  let seq = 1;

  // 1. COLOR CLUSTERING (OKLab)
  const colorItems = Array.from(buckets.color.values()).filter((b) => b.hardcodedCount > 0 && b.oklab);
  const opaqueColors = colorItems.filter((b) => (b.rgba?.a ?? 1) >= 0.92);
  const alphaColors = colorItems.filter((b) => (b.rgba?.a ?? 1) < 0.92);

  const colorDist = (a, b) => {
    if (Math.abs((a.rgba?.a ?? 1) - (b.rgba?.a ?? 1)) > COLOR_ALPHA_TOLERANCE) return Infinity;
    return oklabDistance(a.oklab, b.oklab);
  };

  const colorGroups = [
    ...clusterCompleteLinkage(opaqueColors, colorDist, options.colorThreshold ?? COLOR_CLUSTER_THRESHOLD),
    ...clusterCompleteLinkage(alphaColors, colorDist, options.colorThreshold ?? COLOR_CLUSTER_THRESHOLD),
  ];

  for (const group of colorGroups) {
    group.sort((a, b) => b.hardcodedCount - a.hardcodedCount || a.displayValue.localeCompare(b.displayValue));
    const totalWeight = group.reduce((sum, g) => sum + g.hardcodedCount, 0);
    let wL = 0;
    let wa = 0;
    let wb = 0;
    let wAlpha = 0;
    for (const g of group) {
      wL += g.oklab.L * g.hardcodedCount;
      wa += g.oklab.a * g.hardcodedCount;
      wb += g.oklab.b * g.hardcodedCount;
      wAlpha += (g.oklab.alpha ?? 1) * g.hardcodedCount;
    }
    const centroid = { L: wL / totalWeight, a: wa / totalWeight, b: wb / totalWeight, alpha: wAlpha / totalWeight };
    const mergedProps = mergeClusterProps(group);
    const primaryProp = dominantPropFromMap(mergedProps) || "color";
    const primaryRole = propToColorRole(primaryProp);
    const matches = matchColorTokens(centroid, primaryRole, rt.color);
    const best = matches[0] && matches[0].delta <= (options.colorTokenMatchMax ?? COLOR_TOKEN_MATCH_MAX) ? matches[0] : null;
    const hasMultipleVariants = group.length >= 2;
    const exactHardcoded = !hasMultipleVariants && best && best.delta < 0.004;

    // Only include meaningful findings:
    // - 2+ near-duplicate variants grouped together (even if no :root token matches, suggest consolidating!)
    // - 1 off-standard value within match range of an existing :root token
    // - 1 hardcoded exact token duplicate used on >= 2 elements
    if (!hasMultipleVariants && !best) continue;
    if (exactHardcoded && totalWeight < 2) continue;

    const { selectors, elements, propsByEl } = mergeClusterSelectorsAndElements(group);
    const dominant = group[0];
    const target = best
      ? {
          kind: "root-token",
          name: best.token.name,
          cssValue: best.token.cssVar,
          resolvedValue: best.token.displayValue,
          hex: best.token.hex,
          delta: best.delta,
          deltaLabel: best.delta < 0.004 ? "exact" : `ΔE ${best.delta.toFixed(3)}`,
        }
      : {
          kind: "consolidate",
          name: null,
          cssValue: dominant.displayValue,
          resolvedValue: dominant.displayValue,
          hex: dominant.hex,
          delta: 0,
          deltaLabel: "consolidate",
        };

    clusters.push({
      id: `drift_color_${seq++}`,
      category: "color",
      subCategory: primaryProp,
      kind: hasMultipleVariants ? "near-duplicate" : exactHardcoded ? "hardcoded-token" : "off-token",
      props: Object.keys(mergedProps),
      primaryProp,
      variants: group.map((g) => ({
        value: g.displayValue,
        hex: g.hex,
        count: g.hardcodedCount,
        props: Object.keys(g.props),
      })),
      totalOccurrences: totalWeight,
      elementCount: elements.length || totalWeight,
      selectors,
      elements,
      propsByEl,
      target,
      alternatives: matches.slice(0, 4).map((m) => ({
        name: m.token.name,
        cssValue: m.token.cssVar,
        resolvedValue: m.token.displayValue,
        hex: m.token.hex,
        delta: m.delta,
        deltaLabel: m.delta < 0.004 ? "exact" : `ΔE ${m.delta.toFixed(3)}`,
      })),
    });
  }

  // 2. BORDER RADIUS CLUSTERING
  const radiusItems = Array.from(buckets.radius.values()).filter((b) => b.hardcodedCount > 0 && Number.isFinite(b.px));
  const radiusGroups = clusterCompleteLinkage(
    radiusItems,
    (a, b) => Math.abs(a.px - b.px),
    options.radiusClusterPx ?? RADIUS_CLUSTER_PX
  );

  for (const group of radiusGroups) {
    group.sort((a, b) => b.hardcodedCount - a.hardcodedCount || a.px - b.px);
    const totalWeight = group.reduce((sum, g) => sum + g.hardcodedCount, 0);
    const centerPx = group.reduce((sum, g) => sum + g.px * g.hardcodedCount, 0) / totalWeight;
    const matches = matchNumericTokens(centerPx, rt.radius, RADIUS_TOKEN_MAX_PX);
    const best = matches[0] || null;
    const hasMultipleVariants = group.length >= 2;
    const exactHardcoded = !hasMultipleVariants && best && best.delta < 0.25;

    if (!hasMultipleVariants && !best) continue;
    if (exactHardcoded && totalWeight < 2) continue;

    const mergedProps = mergeClusterProps(group);
    const { selectors, elements, propsByEl } = mergeClusterSelectorsAndElements(group);
    const dominant = group[0];

    clusters.push({
      id: `drift_radius_${seq++}`,
      category: "radius",
      subCategory: "border-radius",
      kind: hasMultipleVariants ? "near-duplicate" : exactHardcoded ? "hardcoded-token" : "off-token",
      props: Object.keys(mergedProps),
      primaryProp: "border-radius",
      variants: group.map((g) => ({
        value: g.displayValue,
        px: g.px,
        count: g.hardcodedCount,
        props: Object.keys(g.props),
      })),
      totalOccurrences: totalWeight,
      elementCount: elements.length || totalWeight,
      selectors,
      elements,
      propsByEl,
      target: best
        ? {
            kind: "root-token",
            name: best.token.name,
            cssValue: best.token.cssVar,
            resolvedValue: best.token.displayValue,
            px: best.token.px,
            delta: best.delta,
            deltaLabel: best.delta < 0.25 ? "exact" : `±${formatPx(best.delta)}`,
          }
        : {
            kind: "consolidate",
            name: null,
            cssValue: dominant.displayValue,
            resolvedValue: dominant.displayValue,
            px: dominant.px,
            delta: 0,
            deltaLabel: "consolidate",
          },
      alternatives: matches.map((m) => ({
        name: m.token.name,
        cssValue: m.token.cssVar,
        resolvedValue: m.token.displayValue,
        px: m.token.px,
        delta: m.delta,
        deltaLabel: m.delta < 0.25 ? "exact" : `±${formatPx(m.delta)}`,
      })),
    });
  }

  // 3. SPACING CLUSTERING (gap & padding)
  const spacingItems = Array.from(buckets.spacing.values()).filter((b) => b.hardcodedCount > 0 && Number.isFinite(b.px));
  // Split into off-token values vs exact token values so exact --space-4 (16px) doesn't merge with 14px unless both hardcoded
  const spacingGroups = clusterCompleteLinkage(
    spacingItems,
    (a, b) => Math.abs(a.px - b.px),
    options.spacingClusterPx ?? SPACING_CLUSTER_PX
  );

  for (const group of spacingGroups) {
    group.sort((a, b) => b.hardcodedCount - a.hardcodedCount || a.px - b.px);
    const totalWeight = group.reduce((sum, g) => sum + g.hardcodedCount, 0);
    const centerPx = group.reduce((sum, g) => sum + g.px * g.hardcodedCount, 0) / totalWeight;
    const matches = matchNumericTokens(centerPx, rt.spacing, SPACING_TOKEN_MAX_PX);
    const best = matches[0] || null;
    const hasMultipleVariants = group.length >= 2;
    const exactHardcoded = !hasMultipleVariants && best && best.delta < 0.25;

    if (!hasMultipleVariants && !best) continue;
    // Skip single exact spacing matches unless heavily repeated (>= 4) to keep signal high
    if (exactHardcoded && totalWeight < 4) continue;
    // Skip single off-token spacing with only 1 occurrence if it's already on the 4px grid and has no close token
    if (!hasMultipleVariants && best && best.delta > 3 && totalWeight < 2) continue;

    const mergedProps = mergeClusterProps(group);
    const primaryProp = dominantPropFromMap(mergedProps) || "padding";
    const { selectors, elements, propsByEl } = mergeClusterSelectorsAndElements(group);
    const dominant = group[0];

    clusters.push({
      id: `drift_spacing_${seq++}`,
      category: "spacing",
      subCategory: primaryProp,
      kind: hasMultipleVariants ? "near-duplicate" : exactHardcoded ? "hardcoded-token" : "off-token",
      props: Object.keys(mergedProps),
      primaryProp,
      variants: group.map((g) => ({
        value: g.displayValue,
        px: g.px,
        count: g.hardcodedCount,
        props: Object.keys(g.props),
      })),
      totalOccurrences: totalWeight,
      elementCount: elements.length || totalWeight,
      selectors,
      elements,
      propsByEl,
      target: best
        ? {
            kind: "root-token",
            name: best.token.name,
            cssValue: best.token.cssVar,
            resolvedValue: best.token.displayValue,
            px: best.token.px,
            delta: best.delta,
            deltaLabel: best.delta < 0.25 ? "exact" : `±${formatPx(best.delta)}`,
          }
        : {
            kind: "consolidate",
            name: null,
            cssValue: dominant.displayValue,
            resolvedValue: dominant.displayValue,
            px: dominant.px,
            delta: 0,
            deltaLabel: "consolidate",
          },
      alternatives: matches.map((m) => ({
        name: m.token.name,
        cssValue: m.token.cssVar,
        resolvedValue: m.token.displayValue,
        px: m.token.px,
        delta: m.delta,
        deltaLabel: m.delta < 0.25 ? "exact" : `±${formatPx(m.delta)}`,
      })),
    });
  }

  // 4. TYPOGRAPHY: Font Family & Font Size
  const fontFamItems = Array.from(buckets.fontFamily.values()).filter((b) => b.hardcodedCount > 0);
  for (const item of fontFamItems) {
    const matches = matchFontFamilyTokens(item, rt.fontFamily);
    const best = matches[0] || null;
    if (!best) continue;
    const isExact = best.delta === 0;
    if (isExact && item.hardcodedCount < 2) continue;

    const { selectors, elements, propsByEl } = mergeClusterSelectorsAndElements([item]);
    clusters.push({
      id: `drift_font_${seq++}`,
      category: "font",
      subCategory: "font-family",
      kind: isExact ? "hardcoded-token" : "off-token",
      props: ["font-family"],
      primaryProp: "font-family",
      variants: [{ value: item.displayValue, count: item.hardcodedCount, props: ["font-family"] }],
      totalOccurrences: item.hardcodedCount,
      elementCount: elements.length || item.hardcodedCount,
      selectors,
      elements,
      propsByEl,
      target: {
        kind: "root-token",
        name: best.token.name,
        cssValue: best.token.cssVar,
        resolvedValue: best.token.displayValue,
        delta: best.delta,
        deltaLabel: isExact ? "exact" : "off-stack",
      },
      alternatives: matches.map((m) => ({
        name: m.token.name,
        cssValue: m.token.cssVar,
        resolvedValue: m.token.displayValue,
        delta: m.delta,
        deltaLabel: m.delta === 0 ? "exact" : "off-stack",
      })),
    });
  }

  const fontSizeItems = Array.from(buckets.fontSize.values()).filter((b) => b.hardcodedCount > 0 && Number.isFinite(b.px));
  const fontSizeGroups = clusterCompleteLinkage(
    fontSizeItems,
    (a, b) => Math.abs(a.px - b.px),
    options.fontSizeClusterPx ?? FONT_SIZE_CLUSTER_PX
  );

  for (const group of fontSizeGroups) {
    group.sort((a, b) => b.hardcodedCount - a.hardcodedCount || a.px - b.px);
    const totalWeight = group.reduce((sum, g) => sum + g.hardcodedCount, 0);
    const centerPx = group.reduce((sum, g) => sum + g.px * g.hardcodedCount, 0) / totalWeight;
    const matches = matchNumericTokens(centerPx, rt.fontSize, FONT_SIZE_TOKEN_MAX_PX);
    const best = matches[0] || null;
    const hasMultipleVariants = group.length >= 2;
    const exactHardcoded = !hasMultipleVariants && best && best.delta < 0.25;

    if (!hasMultipleVariants && !best) continue;
    if (exactHardcoded && totalWeight < 3) continue;

    const { selectors, elements, propsByEl } = mergeClusterSelectorsAndElements(group);
    const dominant = group[0];
    clusters.push({
      id: `drift_fontsize_${seq++}`,
      category: "font",
      subCategory: "font-size",
      kind: hasMultipleVariants ? "near-duplicate" : exactHardcoded ? "hardcoded-token" : "off-token",
      props: ["font-size"],
      primaryProp: "font-size",
      variants: group.map((g) => ({
        value: g.displayValue,
        px: g.px,
        count: g.hardcodedCount,
        props: ["font-size"],
      })),
      totalOccurrences: totalWeight,
      elementCount: elements.length || totalWeight,
      selectors,
      elements,
      propsByEl,
      target: best
        ? {
            kind: "root-token",
            name: best.token.name,
            cssValue: best.token.cssVar,
            resolvedValue: best.token.displayValue,
            px: best.token.px,
            delta: best.delta,
            deltaLabel: best.delta < 0.25 ? "exact" : `±${formatPx(best.delta)}`,
          }
        : {
            kind: "consolidate",
            name: null,
            cssValue: dominant.displayValue,
            resolvedValue: dominant.displayValue,
            px: dominant.px,
            delta: 0,
            deltaLabel: "consolidate",
          },
      alternatives: matches.map((m) => ({
        name: m.token.name,
        cssValue: m.token.cssVar,
        resolvedValue: m.token.displayValue,
        px: m.token.px,
        delta: m.delta,
        deltaLabel: m.delta < 0.25 ? "exact" : `±${formatPx(m.delta)}`,
      })),
    });
  }

  // Rank clusters: multi-variant near-duplicates first, then off-token, then hardcoded exact duplicates;
  // balance distinct drifted variants, category signal (color/radius near-dups), and occurrence count
  const kindRank = { "near-duplicate": 0, "off-token": 1, "hardcoded-token": 2 };
  const catBoost = { color: 18, radius: 10, spacing: 4, font: 2 };
  clusters.sort((a, b) => {
    const kr = (kindRank[a.kind] ?? 3) - (kindRank[b.kind] ?? 3);
    if (kr !== 0) return kr;
    const impactA = a.variants.length * 14 + (catBoost[a.category] || 0) + Math.min(20, a.totalOccurrences);
    const impactB = b.variants.length * 14 + (catBoost[b.category] || 0) + Math.min(20, b.totalOccurrences);
    return impactB - impactA;
  });

  const countsByCategory = { all: clusters.length, color: 0, radius: 0, spacing: 0, font: 0 };
  let driftedVariantCount = 0;
  let driftedDeclarationCount = 0;
  const affectedElSet = new Set();
  for (const c of clusters) {
    if (countsByCategory[c.category] !== undefined) countsByCategory[c.category] += 1;
    driftedVariantCount += c.variants.length;
    driftedDeclarationCount += c.totalOccurrences;
    for (const el of c.elements || []) affectedElSet.add(el);
  }

  const totalDecls = Math.max(1, snap?.totalDeclarations || driftedDeclarationCount || 1);
  const driftRatio = Math.min(1, driftedDeclarationCount / totalDecls);
  const consistencyScore = Math.max(0, Math.min(100, Math.round((1 - driftRatio * 0.85) * 100)));

  return {
    consistencyScore,
    rootTokens: {
      total: rt.total || 0,
      color: rt.color.length,
      radius: rt.radius.length,
      spacing: rt.spacing.length,
      font: rt.fontFamily.length + rt.fontSize.length,
    },
    counts: countsByCategory,
    driftedVariants: driftedVariantCount,
    affectedElements: affectedElSet.size || driftedDeclarationCount,
    totalDeclarations: snap?.totalDeclarations || 0,
    tokenizedDeclarations: snap?.tokenizedDeclarations || 0,
    elementsScanned: snap?.elementsScanned || 0,
    clusters,
  };
}

/**
 * Applies a Token Drift cluster alignment live onto affected connected DOM elements
 * using `var(--token)` (or consolidated value) and returns a clean `revert()` closure.
 */
export function applyTokenDriftClusterLive(cluster, targetOverride = null) {
  if (!cluster || !Array.isArray(cluster.elements) || !cluster.elements.length) {
    return { appliedCount: 0, revert: () => {} };
  }
  const targetCss = targetOverride?.cssValue || cluster.target?.cssValue;
  if (!targetCss) return { appliedCount: 0, revert: () => {} };

  const undoSteps = [];
  let appliedCount = 0;
  const propsByEl = cluster.propsByEl;

  for (const el of cluster.elements) {
    if (!el || el.isConnected === false || !el.style) continue;
    const props = propsByEl?.get(el) ? Array.from(propsByEl.get(el)) : [cluster.primaryProp];
    for (const prop of props) {
      if (!prop) continue;
      // Avoid blindly overwriting asymmetric multi-value padding with a single scalar if element has different x/y padding
      if (prop === "padding") continue;
      recordOriginalStyleProp(el, prop);
      const prevVal = el.style.getPropertyValue(prop);
      const prevPrio = el.style.getPropertyPriority(prop);
      el.style.setProperty(prop, targetCss, "important");
      appliedCount += 1;
      undoSteps.push(() => {
        if (prevVal) el.style.setProperty(prop, prevVal, prevPrio);
        else el.style.removeProperty(prop);
      });
    }
  }

  return {
    appliedCount,
    revert() {
      for (let i = undoSteps.length - 1; i >= 0; i -= 1) {
        try {
          undoSteps[i]();
        } catch {
          // ignore
        }
      }
    },
  };
}

/**
 * Builds ONE single unified refactoring plan payload ready for agent handoff from selected drift clusters.
 */
export function buildTokenDriftRefactorPlan(report, selectedClusterIds = null, targetOverrides = null) {
  const allClusters = Array.isArray(report?.clusters) ? report.clusters : [];
  const idSet = Array.isArray(selectedClusterIds) ? new Set(selectedClusterIds) : null;
  const overrides = targetOverrides && typeof targetOverrides === "object" ? targetOverrides : {};
  const chosen = idSet ? allClusters.filter((c) => idSet.has(c.id)) : allClusters;

  const planClusters = [];
  const changes = [];
  const allSelectors = [];
  const selSet = new Set();

  for (const c of chosen.slice(0, 24)) {
    const effectiveTarget = overrides[c.id] || c.target;
    const targetExpr = effectiveTarget?.cssValue || "";
    const resolvedVal = effectiveTarget?.resolvedValue || "";
    const variantsList = c.variants.map((v) => ({
      value: v.value,
      count: v.count,
    }));
    const fromLabel = variantsList.map((v) => v.value).join(", ");
    const toLabel = effectiveTarget?.name ? `${targetExpr} (${resolvedVal})` : targetExpr;

    planClusters.push({
      category: c.category,
      subCategory: c.subCategory,
      kind: c.kind,
      props: c.props.slice(0, 4),
      variants: variantsList.slice(0, 8),
      targetToken: effectiveTarget?.name || "",
      targetCss: targetExpr,
      targetValue: resolvedVal,
      deltaLabel: effectiveTarget?.deltaLabel || "",
      elementCount: c.elementCount,
      selectors: (c.selectors || []).slice(0, 6),
    });

    changes.push({
      prop: `${c.primaryProp} (${c.elementCount}×)`,
      before: fromLabel,
      after: toLabel,
    });

    for (const s of c.selectors || []) {
      if (!selSet.has(s) && allSelectors.length < 24) {
        selSet.add(s);
        allSelectors.push(s);
      }
    }
  }

  const totalVariants = planClusters.reduce((sum, c) => sum + c.variants.length, 0);
  const categoriesUsed = Array.from(new Set(planClusters.map((c) => c.category)));

  const tokenDriftPlan = {
    consistencyScore: Number.isFinite(report?.consistencyScore) ? report.consistencyScore : 100,
    rootTokenCount: Number.isFinite(report?.rootTokens?.total) ? report.rootTokens.total : 0,
    clusterCount: planClusters.length,
    driftedVariantCount: totalVariants,
    affectedElements: Number.isFinite(report?.affectedElements) ? report.affectedElements : 0,
    categories: categoriesUsed,
    clusters: planClusters,
  };

  const comment =
    `Design System Token Drift Refactoring Plan (${planClusters.length} cluster(s), ${totalVariants} off-standard value(s) across ${categoriesUsed.join("/") || "tokens"}, consistency ${tokenDriftPlan.consistencyScore}%). ` +
    "Align all listed hardcoded/near-duplicate values to existing :root CSS custom properties in a single unified refactoring pass.";

  return {
    tokenDriftPlan,
    changes: changes.slice(0, 24),
    selectors: allSelectors,
    comment,
  };
}
