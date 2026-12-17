import { parseColor, hexOf } from "./color-a11y.js";
import { parseNumeric, splitCssList } from "./css-engine.js";
import { parseBackdropFilter, parseGridColumnTracks } from "./workbench-engine.js";

const INTERNAL_CLASS_RE = /^(?:dsh-redline-|lr-)/;

const TAILWIND_EXACT_UTILITIES = new Set([
  "flex",
  "inline-flex",
  "grid",
  "inline-grid",
  "block",
  "inline-block",
  "inline",
  "hidden",
  "contents",
  "static",
  "fixed",
  "absolute",
  "relative",
  "sticky",
  "visible",
  "invisible",
  "collapse",
  "truncate",
  "uppercase",
  "lowercase",
  "capitalize",
  "normal-case",
  "underline",
  "overline",
  "line-through",
  "no-underline",
  "italic",
  "not-italic",
  "antialiased",
  "subpixel-antialiased",
  "sr-only",
  "not-sr-only",
  "container",
  "mx-auto",
  "my-auto",
  "border",
  "rounded",
  "shadow",
  "ring",
  "outline",
  "transition",
  "transform",
  "filter",
  "backdrop-filter",
  "backdrop-blur",
  "grow",
  "shrink",
  "flex-1",
  "flex-auto",
  "flex-initial",
  "flex-none",
  "flex-row",
  "flex-col",
  "flex-row-reverse",
  "flex-col-reverse",
  "flex-wrap",
  "flex-nowrap",
  "flex-wrap-reverse",
]);

const TAILWIND_PREFIX_RE =
  /^-?(?:p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y|w|h|size|min-w|max-w|min-h|max-h|inset|top|right|bottom|left|z|order|col-span|col-start|col-end|row-span|grid-cols|grid-rows|auto-cols|auto-rows|justify|justify-items|justify-self|items|self|content|place-items|place-content|place-self|text|font|leading|tracking|align|whitespace|break|bg|from|via|to|border|border-t|border-r|border-b|border-l|border-x|border-y|divide|outline|ring|rounded|rounded-t|rounded-r|rounded-b|rounded-l|rounded-tl|rounded-tr|rounded-bl|rounded-br|shadow|opacity|mix-blend|bg-blend|blur|brightness|contrast|grayscale|hue-rotate|invert|saturate|sepia|drop-shadow|backdrop-blur|backdrop-brightness|backdrop-contrast|backdrop-saturate|backdrop-opacity|transition|duration|ease|delay|animate|scale|rotate|translate-x|translate-y|skew-x|skew-y|origin|cursor|select|resize|scroll|snap|touch|will-change|overflow|overflow-x|overflow-y|overscroll|aspect|columns|basis|grow|shrink)-(?:[a-z0-9./%-]+|\[[^\]]+\])$/i;

const UNOCSS_HINT_RE = /^(?:uno-|i-[a-z0-9-]+:[a-z0-9-]+|lt-(?:sm|md|lg|xl|2xl):|at-(?:sm|md|lg|xl):|op-\d+|fw-\d+|b-\d+|rd-[a-z0-9[\].-]+|pos-(?:rel|abs|fix|sticky))/i;

const VARIANT_PREFIX_RE = /^(?:(?:[a-z0-9-]+|max-\[[^\]]+\]|min-\[[^\]]+\]|\[[^\]]+\]):)+/i;

function stripVariants(cls) {
  const s = String(cls || "").trim();
  const m = VARIANT_PREFIX_RE.exec(s);
  if (!m) return { variant: "", base: s };
  return { variant: m[0], base: s.slice(m[0].length) };
}

function isUtilityClassName(cls) {
  if (!cls || typeof cls !== "string") return false;
  const trimmed = cls.trim();
  if (!trimmed || INTERNAL_CLASS_RE.test(trimmed)) return false;
  if (UNOCSS_HINT_RE.test(trimmed)) return true;
  const { base } = stripVariants(trimmed);
  const cleanBase = base.startsWith("!") ? base.slice(1) : base;
  if (TAILWIND_EXACT_UTILITIES.has(cleanBase)) return true;
  return TAILWIND_PREFIX_RE.test(cleanBase);
}

export function buildResponsiveStyleContext(viewportWidth) {
  const w = Number(viewportWidth);
  if (!Number.isFinite(w) || w <= 0) return null;
  const px = Math.round(w);
  let breakpointLabel = `${px}px`;
  let standardVariant = "";
  if (px <= 480) {
    breakpointLabel = `mobile (${px}px)`;
    standardVariant = "max-sm:";
  } else if (px <= 639) {
    breakpointLabel = `small (${px}px)`;
    standardVariant = "max-sm:";
  } else if (px <= 768) {
    breakpointLabel = `tablet (${px}px)`;
    standardVariant = px < 768 ? "max-md:" : "max-lg:";
  } else if (px <= 1024) {
    breakpointLabel = `laptop (${px}px)`;
    standardVariant = px < 1024 ? "max-lg:" : "max-xl:";
  } else {
    breakpointLabel = `desktop (${px}px)`;
  }
  return {
    viewportWidth: px,
    mediaQuery: `@media (max-width: ${px}px)`,
    tailwindVariant: `max-[${px}px]:`,
    standardVariant,
    breakpointLabel,
  };
}

export function detectUtilityFramework(classes, el = null) {
  const list = Array.isArray(classes)
    ? classes
    : el && el.classList
      ? Array.from(el.classList)
      : [];
  const filtered = list
    .map((c) => String(c || "").trim())
    .filter((c) => c && !INTERNAL_CLASS_RE.test(c));

  const matchedClasses = [];
  let unoHits = 0;
  let strongTwHits = 0;

  for (const cls of filtered) {
    if (UNOCSS_HINT_RE.test(cls)) {
      unoHits += 1;
      matchedClasses.push(cls);
      continue;
    }
    if (isUtilityClassName(cls)) {
      matchedClasses.push(cls);
      const { variant, base } = stripVariants(cls);
      if (variant || base.includes("[") || /^(?:p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap|bg|text|rounded|grid-cols|backdrop-blur|items|justify|w|h|min-w|max-w)-/.test(base)) {
        strongTwHits += 1;
      }
    }
  }

  // Also check UnoCSS attributify hints on element attributes if available
  if (el && typeof el.hasAttribute === "function") {
    const attrHints = ["uno-p", "uno-px", "uno-bg", "uno-text", "uno-flex", "uno-grid"];
    for (const attr of attrHints) {
      if (el.hasAttribute(attr)) unoHits += 2;
    }
  }

  const totalClasses = filtered.length;
  const ratio = totalClasses > 0 ? matchedClasses.length / totalClasses : 0;
  const detected =
    unoHits >= 1 ||
    strongTwHits >= 2 ||
    (matchedClasses.length >= 2 && ratio >= 0.4) ||
    (matchedClasses.length >= 1 && strongTwHits >= 1 && totalClasses <= 2);

  const framework = !detected ? null : unoHits > 0 ? "unocss" : "tailwind";
  return {
    detected,
    framework,
    matchedClasses,
    totalClasses,
    confidence: totalClasses > 0 ? Math.round(ratio * 100) / 100 : 0,
  };
}

const TW_SPACING_PX_TO_TOKEN = new Map([
  [0, "0"],
  [1, "px"],
  [2, "0.5"],
  [4, "1"],
  [6, "1.5"],
  [8, "2"],
  [10, "2.5"],
  [12, "3"],
  [14, "3.5"],
  [16, "4"],
  [20, "5"],
  [24, "6"],
  [28, "7"],
  [32, "8"],
  [36, "9"],
  [40, "10"],
  [44, "11"],
  [48, "12"],
  [56, "14"],
  [64, "16"],
  [80, "20"],
  [96, "24"],
  [112, "28"],
  [128, "32"],
  [144, "36"],
  [160, "40"],
  [176, "44"],
  [192, "48"],
  [208, "52"],
  [224, "56"],
  [240, "60"],
  [256, "64"],
  [288, "72"],
  [320, "80"],
  [384, "96"],
]);

function normalizeArbitrary(val) {
  return String(val || "")
    .trim()
    .replace(/\s+/g, "_");
}

function toPxValue(raw, rootPx = 16) {
  const parsed = parseNumeric(raw);
  if (!parsed) return null;
  if (parsed.unit === "px" || parsed.unit === "") return parsed.num;
  if (parsed.unit === "rem") return parsed.num * (rootPx || 16);
  return null;
}

function spacingToken(raw, rootPx = 16, { allowNegative = false, allowAuto = false } = {}) {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (allowAuto && s === "auto") return { neg: false, token: "auto" };
  if (s.startsWith("var(")) {
    return { neg: false, token: `[${normalizeArbitrary(s)}]` };
  }
  const px = toPxValue(s, rootPx);
  if (px === null) {
    return { neg: false, token: `[${normalizeArbitrary(s)}]` };
  }
  const neg = allowNegative && px < 0;
  const absPx = Math.round(Math.abs(px) * 100) / 100;
  if (TW_SPACING_PX_TO_TOKEN.has(absPx)) {
    return { neg, token: TW_SPACING_PX_TO_TOKEN.get(absPx) };
  }
  // Tailwind v4 supports arbitrary 4px multiples cleanly (e.g. 52px -> 13)
  if (absPx > 0 && absPx <= 384 && Math.abs((absPx / 4) - Math.round(absPx / 4)) < 0.01) {
    return { neg, token: String(Math.round(absPx / 4)) };
  }
  const cleanPx = Math.abs(absPx - Math.round(absPx)) < 0.01 ? `${Math.round(absPx)}px` : `${absPx}px`;
  return { neg, token: `[${cleanPx}]` };
}

function formatSpacingUtility(prefix, raw, rootPx, opts = {}) {
  const sp = spacingToken(raw, rootPx, opts);
  if (!sp) return null;
  return `${sp.neg ? "-" : ""}${prefix}-${sp.token}`;
}

function radiusUtility(raw, rootPx = 16) {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (s.startsWith("var(")) return `rounded-[${normalizeArbitrary(s)}]`;
  const px = toPxValue(s, rootPx);
  if (px === null) return `rounded-[${normalizeArbitrary(s)}]`;
  const rounded = Math.round(px);
  if (rounded <= 0) return "rounded-none";
  if (rounded === 2) return "rounded-xs";
  if (rounded === 4) return "rounded-sm";
  if (rounded === 6) return "rounded-md";
  if (rounded === 8) return "rounded-lg";
  if (rounded === 12) return "rounded-xl";
  if (rounded === 16) return "rounded-2xl";
  if (rounded === 24) return "rounded-3xl";
  if (rounded >= 999) return "rounded-full";
  return `rounded-[${rounded}px]`;
}

function colorUtility(prefix, raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (s === "transparent") return `${prefix}-transparent`;
  if (s.startsWith("var(")) return `${prefix}-[${normalizeArbitrary(s)}]`;
  const parsed = parseColor(s);
  if (!parsed) return `${prefix}-[${normalizeArbitrary(s)}]`;
  if (parsed.a <= 0.001) return `${prefix}-transparent`;
  const hex = hexOf(parsed).toLowerCase();
  if (parsed.a >= 0.995) {
    if (hex === "#ffffff") return `${prefix}-white`;
    if (hex === "#000000") return `${prefix}-black`;
    return `${prefix}-[${hex}]`;
  }
  const pct = Math.round(parsed.a * 100);
  if (hex === "#ffffff") return `${prefix}-white/${pct}`;
  if (hex === "#000000") return `${prefix}-black/${pct}`;
  return `${prefix}-[${hex}]/${pct}`;
}

function fontSizeUtility(raw, rootPx = 16) {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (s.startsWith("var(")) return `text-[${normalizeArbitrary(s)}]`;
  const px = toPxValue(s, rootPx);
  if (px === null) return `text-[${normalizeArbitrary(s)}]`;
  const r = Math.round(px);
  const map = {
    12: "text-xs",
    14: "text-sm",
    16: "text-base",
    18: "text-lg",
    20: "text-xl",
    24: "text-2xl",
    30: "text-3xl",
    36: "text-4xl",
    48: "text-5xl",
    60: "text-6xl",
  };
  return map[r] || `text-[${r}px]`;
}

function fontWeightUtility(raw) {
  const w = String(raw || "").trim();
  const map = {
    "100": "font-thin",
    "200": "font-extralight",
    "300": "font-light",
    "400": "font-normal",
    "500": "font-medium",
    "600": "font-semibold",
    "700": "font-bold",
    "800": "font-extrabold",
    "900": "font-black",
  };
  return map[w] || (w ? `font-[${normalizeArbitrary(w)}]` : null);
}

function lineHeightUtility(raw, rootPx = 16) {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (s === "1") return "leading-none";
  if (s === "1.25") return "leading-tight";
  if (s === "1.375") return "leading-snug";
  if (s === "1.5") return "leading-normal";
  if (s === "1.625") return "leading-relaxed";
  if (s === "2") return "leading-loose";
  const px = toPxValue(s, rootPx);
  if (px !== null && TW_SPACING_PX_TO_TOKEN.has(Math.round(px))) {
    return `leading-${TW_SPACING_PX_TO_TOKEN.get(Math.round(px))}`;
  }
  return `leading-[${normalizeArbitrary(s)}]`;
}

function letterSpacingUtility(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  const map = {
    "-0.05em": "tracking-tighter",
    "-0.025em": "tracking-tight",
    "0px": "tracking-normal",
    "0em": "tracking-normal",
    "0": "tracking-normal",
    "0.025em": "tracking-wide",
    "0.05em": "tracking-wider",
    "0.1em": "tracking-widest",
  };
  return map[s] || `tracking-[${normalizeArbitrary(s)}]`;
}

function opacityUtility(raw) {
  const n = parseFloat(String(raw || "").trim());
  if (!Number.isFinite(n)) return null;
  const pct = Math.max(0, Math.min(100, Math.round(n <= 1 ? n * 100 : n)));
  if (pct % 5 === 0) return `opacity-${pct}`;
  return `opacity-[${pct}%]`;
}

function borderWidthUtility(raw, rootPx = 16) {
  const px = toPxValue(raw, rootPx);
  if (px === null) return `border-[${normalizeArbitrary(raw)}]`;
  const r = Math.round(px);
  if (r === 0) return "border-0";
  if (r === 1) return "border";
  if (r === 2 || r === 4 || r === 8) return `border-${r}`;
  return `border-[${r}px]`;
}

function gridColsUtility(raw) {
  const s = String(raw || "").trim();
  if (!s || s === "none") return "grid-cols-none";
  const parsed = parseGridColumnTracks(s);
  if (parsed.mode === "tracks" && parsed.tracks.length >= 1 && parsed.tracks.length <= 12) {
    const allEqualFr = parsed.tracks.every((tr) => tr.unit === "fr" && Number(tr.value) === 1);
    if (allEqualFr) return `grid-cols-${parsed.tracks.length}`;
  }
  return `grid-cols-[${normalizeArbitrary(s)}]`;
}

function backdropFilterUtilities(raw) {
  const s = String(raw || "").trim();
  if (!s || s === "none") return [{ family: "backdrop-blur", cls: "backdrop-blur-none" }];
  const cfg = parseBackdropFilter(s);
  if (!cfg.enabled) return [{ family: "backdrop-blur", cls: "backdrop-blur-none" }];
  const out = [];
  if (cfg.blur > 0) {
    const blurMap = {
      4: "backdrop-blur-xs",
      8: "backdrop-blur-sm",
      12: "backdrop-blur-md",
      16: "backdrop-blur-lg",
      24: "backdrop-blur-xl",
      40: "backdrop-blur-2xl",
      64: "backdrop-blur-3xl",
    };
    const r = Math.round(cfg.blur);
    out.push({
      family: "backdrop-blur",
      cls: blurMap[r] || `backdrop-blur-[${r}px]`,
    });
  }
  if (cfg.saturate !== 100) {
    const satMap = { 0: "backdrop-saturate-0", 50: "backdrop-saturate-50", 100: "backdrop-saturate-100", 150: "backdrop-saturate-150", 200: "backdrop-saturate-200" };
    const r = Math.round(cfg.saturate);
    out.push({
      family: "backdrop-saturate",
      cls: satMap[r] || `backdrop-saturate-[${r}%]`,
    });
  }
  if (cfg.brightness !== 100) {
    const brMap = { 50: "backdrop-brightness-50", 75: "backdrop-brightness-75", 90: "backdrop-brightness-90", 95: "backdrop-brightness-95", 100: "backdrop-brightness-100", 105: "backdrop-brightness-105", 110: "backdrop-brightness-110", 125: "backdrop-brightness-125" };
    const r = Math.round(cfg.brightness);
    out.push({
      family: "backdrop-brightness",
      cls: brMap[r] || `backdrop-brightness-[${r}%]`,
    });
  }
  return out;
}

function boxShadowUtility(raw) {
  const s = String(raw || "").trim();
  if (!s || s === "none") return "shadow-none";
  if (s.startsWith("var(")) return `shadow-[${normalizeArbitrary(s)}]`;
  return `shadow-[${normalizeArbitrary(s)}]`;
}

// Family matchers used to find existing utility classes on the element that a new utility should replace.
const FAMILY_MATCHERS = {
  p: (b) => /^p-(?:\d|px|\[)/.test(b),
  px: (b) => /^px-(?:\d|px|\[)/.test(b),
  py: (b) => /^py-(?:\d|px|\[)/.test(b),
  pt: (b) => /^pt-(?:\d|px|\[)/.test(b),
  pr: (b) => /^pr-(?:\d|px|\[)/.test(b),
  pb: (b) => /^pb-(?:\d|px|\[)/.test(b),
  pl: (b) => /^pl-(?:\d|px|\[)/.test(b),
  m: (b) => /^-?m-(?:\d|px|auto|\[)/.test(b),
  mx: (b) => /^-?mx-(?:\d|px|auto|\[)/.test(b),
  my: (b) => /^-?my-(?:\d|px|auto|\[)/.test(b),
  mt: (b) => /^-?mt-(?:\d|px|auto|\[)/.test(b),
  mr: (b) => /^-?mr-(?:\d|px|auto|\[)/.test(b),
  mb: (b) => /^-?mb-(?:\d|px|auto|\[)/.test(b),
  ml: (b) => /^-?ml-(?:\d|px|auto|\[)/.test(b),
  gap: (b) => /^gap-(?:\d|px|\[)/.test(b),
  "gap-x": (b) => /^gap-x-(?:\d|px|\[)/.test(b),
  "gap-y": (b) => /^gap-y-(?:\d|px|\[)/.test(b),
  rounded: (b) => /^rounded(?:$|-(?:none|xs|sm|md|lg|xl|2xl|3xl|full|\[))/.test(b),
  "text-color": (b) =>
    /^text-(?:transparent|current|inherit|white|black|\[(?:#|rgb|hsl|oklch|var\()|[a-z]+-\d{2,3}(?:\/\d+)?)/.test(b),
  "bg-color": (b) =>
    /^bg-(?:transparent|current|inherit|white|black|\[(?:#|rgb|hsl|oklch|var\()|[a-z]+-\d{2,3}(?:\/\d+)?)/.test(b),
  "border-color": (b) =>
    /^border-(?:transparent|current|inherit|white|black|\[(?:#|rgb|hsl|oklch|var\()|[a-z]+-\d{2,3}(?:\/\d+)?)/.test(b),
  "border-width": (b) => /^border(?:$|-(?:0|2|4|8|\[\d))/.test(b),
  "border-style": (b) => /^border-(?:solid|dashed|dotted|double|hidden|none)$/.test(b),
  "font-size": (b) => /^text-(?:xs|sm|base|lg|xl|[2-9]xl|\[\d)/.test(b),
  "font-weight": (b) => /^font-(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black|\[\d)/.test(b),
  leading: (b) => /^leading-/.test(b),
  tracking: (b) => /^tracking-/.test(b),
  "text-align": (b) => /^text-(?:left|center|right|justify|start|end)$/.test(b),
  "text-transform": (b) => /^(?:uppercase|lowercase|capitalize|normal-case)$/.test(b),
  opacity: (b) => /^opacity-/.test(b),
  display: (b) => /^(?:block|inline-block|inline|flex|inline-flex|grid|inline-grid|hidden|contents|table)$/.test(b),
  "flex-direction": (b) => /^flex-(?:row|col|row-reverse|col-reverse)$/.test(b),
  "flex-wrap": (b) => /^flex-(?:wrap|nowrap|wrap-reverse)$/.test(b),
  "justify-content": (b) => /^justify-(?:start|end|center|between|around|evenly|stretch|normal)$/.test(b),
  "align-items": (b) => /^items-(?:start|end|center|baseline|stretch)$/.test(b),
  "justify-items": (b) => /^justify-items-(?:start|end|center|stretch)$/.test(b),
  "grid-cols": (b) => /^grid-cols-/.test(b),
  overflow: (b) => /^overflow-(?:auto|hidden|clip|visible|scroll)$/.test(b),
  position: (b) => /^(?:static|fixed|absolute|relative|sticky)$/.test(b),
  "z-index": (b) => /^-?z-(?:\d+|auto|\[)/.test(b),
  width: (b) => /^w-/.test(b),
  height: (b) => /^h-/.test(b),
  "min-width": (b) => /^min-w-/.test(b),
  "max-width": (b) => /^max-w-/.test(b),
  "backdrop-blur": (b) => /^backdrop-blur(?:$|-)/.test(b),
  "backdrop-saturate": (b) => /^backdrop-saturate-/.test(b),
  "backdrop-brightness": (b) => /^backdrop-brightness-/.test(b),
  "box-shadow": (b) => /^shadow(?:$|-(?:none|2xs|xs|sm|md|lg|xl|2xl|inner|\[))/.test(b),
};

function findExistingClassForFamily(existingClasses, family, variantPrefix) {
  const matcher = FAMILY_MATCHERS[family];
  if (!matcher || !Array.isArray(existingClasses)) return null;
  for (const rawCls of existingClasses) {
    const cls = String(rawCls || "").trim();
    if (!cls || INTERNAL_CLASS_RE.test(cls)) continue;
    const { variant, base } = stripVariants(cls);
    if (variant !== variantPrefix) continue;
    if (matcher(base)) return cls;
  }
  return null;
}

function collapseFourSideChanges(changeMap, prefix, rootPx) {
  const sides = ["top", "right", "bottom", "left"];
  const present = sides.filter((s) => changeMap.has(`${prefix}-${s}`));
  if (!present.length) return [];

  const allowNegative = prefix === "margin";
  const allowAuto = prefix === "margin";
  const pCode = prefix === "padding" ? "p" : "m";
  const valOf = (s) => changeMap.get(`${prefix}-${s}`)?.after ?? null;
  const beforeOf = (s) => changeMap.get(`${prefix}-${s}`)?.before ?? null;

  const out = [];
  const consumed = new Set();

  // Check if all 4 sides changed to the exact same value
  if (present.length === 4 && valOf("top") === valOf("right") && valOf("top") === valOf("bottom") && valOf("top") === valOf("left")) {
    const cls = formatSpacingUtility(pCode, valOf("top"), rootPx, { allowNegative, allowAuto });
    const beforeCls =
      beforeOf("top") === beforeOf("right") && beforeOf("top") === beforeOf("bottom") && beforeOf("top") === beforeOf("left")
        ? formatSpacingUtility(pCode, beforeOf("top"), rootPx, { allowNegative, allowAuto })
        : null;
    if (cls) out.push({ prop: prefix, family: pCode, cls, inferredBeforeCls: beforeCls });
    for (const s of sides) consumed.add(`${prefix}-${s}`);
    return { items: out, consumed };
  }

  // Check horizontal pair (left + right)
  if (changeMap.has(`${prefix}-left`) && changeMap.has(`${prefix}-right`) && valOf("left") === valOf("right")) {
    const cls = formatSpacingUtility(`${pCode}x`, valOf("left"), rootPx, { allowNegative, allowAuto });
    const beforeCls =
      beforeOf("left") === beforeOf("right")
        ? formatSpacingUtility(`${pCode}x`, beforeOf("left"), rootPx, { allowNegative, allowAuto })
        : null;
    if (cls) out.push({ prop: `${prefix}-inline`, family: `${pCode}x`, cls, inferredBeforeCls: beforeCls });
    consumed.add(`${prefix}-left`);
    consumed.add(`${prefix}-right`);
  }

  // Check vertical pair (top + bottom)
  if (changeMap.has(`${prefix}-top`) && changeMap.has(`${prefix}-bottom`) && valOf("top") === valOf("bottom")) {
    const cls = formatSpacingUtility(`${pCode}y`, valOf("top"), rootPx, { allowNegative, allowAuto });
    const beforeCls =
      beforeOf("top") === beforeOf("bottom")
        ? formatSpacingUtility(`${pCode}y`, beforeOf("top"), rootPx, { allowNegative, allowAuto })
        : null;
    if (cls) out.push({ prop: `${prefix}-block`, family: `${pCode}y`, cls, inferredBeforeCls: beforeCls });
    consumed.add(`${prefix}-top`);
    consumed.add(`${prefix}-bottom`);
  }

  // Remaining individual sides
  const sideLetter = { top: "t", right: "r", bottom: "b", left: "l" };
  for (const s of present) {
    const key = `${prefix}-${s}`;
    if (consumed.has(key)) continue;
    const fam = `${pCode}${sideLetter[s]}`;
    const cls = formatSpacingUtility(fam, valOf(s), rootPx, { allowNegative, allowAuto });
    const beforeCls = formatSpacingUtility(fam, beforeOf(s), rootPx, { allowNegative, allowAuto });
    if (cls) out.push({ prop: key, family: fam, cls, inferredBeforeCls: beforeCls });
    consumed.add(key);
  }

  return { items: out, consumed };
}

function mapSingleCssChangeToUtilities(prop, before, after, rootPx) {
  switch (prop) {
    case "gap": {
      const cls = formatSpacingUtility("gap", after, rootPx);
      const beforeCls = formatSpacingUtility("gap", before, rootPx);
      return cls ? [{ prop, family: "gap", cls, inferredBeforeCls: beforeCls }] : [];
    }
    case "column-gap": {
      const cls = formatSpacingUtility("gap-x", after, rootPx);
      const beforeCls = formatSpacingUtility("gap-x", before, rootPx);
      return cls ? [{ prop, family: "gap-x", cls, inferredBeforeCls: beforeCls }] : [];
    }
    case "row-gap": {
      const cls = formatSpacingUtility("gap-y", after, rootPx);
      const beforeCls = formatSpacingUtility("gap-y", before, rootPx);
      return cls ? [{ prop, family: "gap-y", cls, inferredBeforeCls: beforeCls }] : [];
    }
    case "border-radius": {
      const cls = radiusUtility(after, rootPx);
      const beforeCls = radiusUtility(before, rootPx);
      return cls ? [{ prop, family: "rounded", cls, inferredBeforeCls: beforeCls }] : [];
    }
    case "color": {
      const cls = colorUtility("text", after);
      return cls ? [{ prop, family: "text-color", cls }] : [];
    }
    case "background-color": {
      const cls = colorUtility("bg", after);
      return cls ? [{ prop, family: "bg-color", cls }] : [];
    }
    case "border-color": {
      const cls = colorUtility("border", after);
      return cls ? [{ prop, family: "border-color", cls }] : [];
    }
    case "border-width": {
      const cls = borderWidthUtility(after, rootPx);
      const beforeCls = borderWidthUtility(before, rootPx);
      return cls ? [{ prop, family: "border-width", cls, inferredBeforeCls: beforeCls }] : [];
    }
    case "border-style": {
      const s = String(after || "").trim().toLowerCase();
      return s ? [{ prop, family: "border-style", cls: `border-${s}` }] : [];
    }
    case "font-size": {
      const cls = fontSizeUtility(after, rootPx);
      const beforeCls = fontSizeUtility(before, rootPx);
      return cls ? [{ prop, family: "font-size", cls, inferredBeforeCls: beforeCls }] : [];
    }
    case "font-weight": {
      const cls = fontWeightUtility(after);
      const beforeCls = fontWeightUtility(before);
      return cls ? [{ prop, family: "font-weight", cls, inferredBeforeCls: beforeCls }] : [];
    }
    case "line-height": {
      const cls = lineHeightUtility(after, rootPx);
      return cls ? [{ prop, family: "leading", cls }] : [];
    }
    case "letter-spacing": {
      const cls = letterSpacingUtility(after);
      return cls ? [{ prop, family: "tracking", cls }] : [];
    }
    case "text-align": {
      const s = String(after || "").trim().toLowerCase();
      return ["left", "center", "right", "justify"].includes(s)
        ? [{ prop, family: "text-align", cls: `text-${s}` }]
        : [];
    }
    case "text-transform": {
      const s = String(after || "").trim().toLowerCase();
      const map = { uppercase: "uppercase", lowercase: "lowercase", capitalize: "capitalize", none: "normal-case" };
      return map[s] ? [{ prop, family: "text-transform", cls: map[s] }] : [];
    }
    case "opacity": {
      const cls = opacityUtility(after);
      return cls ? [{ prop, family: "opacity", cls }] : [];
    }
    case "display": {
      const s = String(after || "").trim().toLowerCase();
      const map = {
        block: "block",
        "inline-block": "inline-block",
        inline: "inline",
        flex: "flex",
        "inline-flex": "inline-flex",
        grid: "grid",
        "inline-grid": "inline-grid",
        none: "hidden",
      };
      return map[s] ? [{ prop, family: "display", cls: map[s] }] : [];
    }
    case "flex-direction": {
      const s = String(after || "").trim().toLowerCase();
      const map = { row: "flex-row", column: "flex-col", "row-reverse": "flex-row-reverse", "column-reverse": "flex-col-reverse" };
      return map[s] ? [{ prop, family: "flex-direction", cls: map[s] }] : [];
    }
    case "flex-wrap": {
      const s = String(after || "").trim().toLowerCase();
      const map = { wrap: "flex-wrap", nowrap: "flex-nowrap", "wrap-reverse": "flex-wrap-reverse" };
      return map[s] ? [{ prop, family: "flex-wrap", cls: map[s] }] : [];
    }
    case "justify-content": {
      const s = String(after || "").trim().toLowerCase();
      const map = {
        "flex-start": "justify-start",
        start: "justify-start",
        center: "justify-center",
        "flex-end": "justify-end",
        end: "justify-end",
        "space-between": "justify-between",
        "space-around": "justify-around",
        "space-evenly": "justify-evenly",
      };
      return map[s] ? [{ prop, family: "justify-content", cls: map[s] }] : [];
    }
    case "align-items": {
      const s = String(after || "").trim().toLowerCase();
      const map = {
        "flex-start": "items-start",
        start: "items-start",
        center: "items-center",
        "flex-end": "items-end",
        end: "items-end",
        stretch: "items-stretch",
        baseline: "items-baseline",
      };
      return map[s] ? [{ prop, family: "align-items", cls: map[s] }] : [];
    }
    case "justify-items": {
      const s = String(after || "").trim().toLowerCase();
      const map = { start: "justify-items-start", center: "justify-items-center", end: "justify-items-end", stretch: "justify-items-stretch" };
      return map[s] ? [{ prop, family: "justify-items", cls: map[s] }] : [];
    }
    case "grid-template-columns": {
      const cls = gridColsUtility(after);
      return cls ? [{ prop, family: "grid-cols", cls }] : [];
    }
    case "overflow": {
      const s = String(after || "").trim().toLowerCase();
      return ["visible", "hidden", "auto", "clip", "scroll"].includes(s)
        ? [{ prop, family: "overflow", cls: `overflow-${s}` }]
        : [];
    }
    case "position": {
      const s = String(after || "").trim().toLowerCase();
      return ["static", "relative", "absolute", "fixed", "sticky"].includes(s)
        ? [{ prop, family: "position", cls: s }]
        : [];
    }
    case "z-index": {
      const s = String(after || "").trim();
      if (!s) return [];
      if (s === "auto" || ["0", "10", "20", "30", "40", "50"].includes(s)) {
        return [{ prop, family: "z-index", cls: `z-${s}` }];
      }
      return [{ prop, family: "z-index", cls: `z-[${normalizeArbitrary(s)}]` }];
    }
    case "width":
    case "height":
    case "min-width":
    case "max-width": {
      const prefMap = { width: "w", height: "h", "min-width": "min-w", "max-width": "max-w" };
      const cls = formatSpacingUtility(prefMap[prop], after, rootPx, { allowAuto: true });
      return cls ? [{ prop, family: prop, cls }] : [];
    }
    case "backdrop-filter": {
      return backdropFilterUtilities(after).map((item) => ({ prop, family: item.family, cls: item.cls }));
    }
    case "box-shadow": {
      const cls = boxShadowUtility(after);
      return cls ? [{ prop, family: "box-shadow", cls }] : [];
    }
    default:
      return [];
  }
}

export function buildUtilityClassDiff(changes, existingClasses = [], opts = {}) {
  const list = Array.isArray(changes) ? changes : [];
  const rootPx = Number.isFinite(Number(opts.rootPx)) && Number(opts.rootPx) > 0 ? Number(opts.rootPx) : 16;
  const responsive = buildResponsiveStyleContext(opts.viewportWidth);
  const pseudo = typeof opts.pseudo === "string" && /^:[a-z-]+$/i.test(opts.pseudo.trim())
    ? `${opts.pseudo.trim().slice(1)}:`
    : "";
  const variantPrefix = `${responsive ? responsive.tailwindVariant : ""}${pseudo}`;
  const framework = opts.framework || detectUtilityFramework(existingClasses).framework || "tailwind";

  const changeMap = new Map();
  for (const ch of list) {
    if (!ch || typeof ch.prop !== "string" || ch.prop === "text-content") continue;
    changeMap.set(ch.prop, ch);
  }

  const mappedCandidates = [];
  const consumed = new Set();

  for (const boxPrefix of ["padding", "margin"]) {
    const collapsed = collapseFourSideChanges(changeMap, boxPrefix, rootPx);
    if (collapsed && collapsed.items) {
      for (const item of collapsed.items) mappedCandidates.push(item);
      for (const key of collapsed.consumed) consumed.add(key);
    }
  }

  const unmapped = [];
  for (const ch of list) {
    if (!ch || typeof ch.prop !== "string" || ch.prop === "text-content") continue;
    if (consumed.has(ch.prop)) continue;
    const mapped = mapSingleCssChangeToUtilities(ch.prop, ch.before, ch.after, rootPx);
    if (mapped.length > 0) {
      mappedCandidates.push(...mapped);
    } else {
      unmapped.push({ prop: ch.prop, before: String(ch.before || ""), after: String(ch.after || "") });
    }
  }

  const replacements = [];
  const added = [];
  const seenTargets = new Set();

  for (const cand of mappedCandidates) {
    const targetCls = `${variantPrefix}${cand.cls}`;
    if (seenTargets.has(targetCls)) continue;
    seenTargets.add(targetCls);

    const existing = findExistingClassForFamily(existingClasses, cand.family, variantPrefix);
    if (existing) {
      if (existing !== targetCls) {
        replacements.push({ from: existing, to: targetCls, prop: cand.prop });
      }
      continue;
    }

    // If no responsive/state variant is active and we have a clean inferred before-class that actually exists in existingClasses
    if (!variantPrefix && cand.inferredBeforeCls && existingClasses.includes(cand.inferredBeforeCls) && cand.inferredBeforeCls !== targetCls) {
      replacements.push({ from: cand.inferredBeforeCls, to: targetCls, prop: cand.prop });
      continue;
    }

    added.push(targetCls);
  }

  const summaryParts = [
    ...replacements.map((r) => `${r.from} → ${r.to}`),
    ...added.map((c) => `+${c}`),
  ];

  return {
    framework,
    variantPrefix,
    responsive,
    replacements,
    added,
    removed: [],
    unmapped,
    hasUtilities: replacements.length > 0 || added.length > 0,
    summary: summaryParts.join(", "),
  };
}
