import { splitCssList } from "./css-engine.js";
import { isOverlayNode, quickLabel, cssPath } from "./dom.js";
import {
  INTERACTIVE_STATES,
  ZOOM_PRESETS,
  COLOR_SCHEMES,
  VISION_MODES,
  VISION_LABELS,
  DEFAULT_ENV_SIM,
  normalizeEnvSim,
  isEnvSimActive,
  normalizeForcedStates,
  buildPinSimState,
  serializeSimStateForTransport,
  formatSimStateSummary,
} from "./state-simulator-meta.js";

export {
  INTERACTIVE_STATES,
  ZOOM_PRESETS,
  COLOR_SCHEMES,
  VISION_MODES,
  VISION_LABELS,
  DEFAULT_ENV_SIM,
  normalizeEnvSim,
  isEnvSimActive,
  normalizeForcedStates,
  buildPinSimState,
  serializeSimStateForTransport,
  formatSimStateSummary,
};

export const VISION_SVG_HOST_ID = "dsh-redline-vision-svg";

// sRGB 5x4 color-vision deficiency matrices (Viénot / Brettel / Rec.709 luminance)
export const VISION_SVG_MATRICES = Object.freeze({
  protanopia: "0.567 0.433 0 0 0 0.558 0.442 0 0 0 0 0.242 0.758 0 0 0 0 0 1 0",
  deuteranopia: "0.625 0.375 0 0 0 0.700 0.300 0 0 0 0 0.300 0.700 0 0 0 0 0 1 0",
  tritanopia: "0.950 0.050 0 0 0 0 0.433 0.567 0 0 0 0.475 0.525 0 0 0 0 0 1 0",
  achromatopsia: "0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0",
});

export function visionFilterIdFor(mode) {
  return VISION_SVG_MATRICES[mode] ? `dsh-rl-vision-${mode}` : "";
}

export function buildVisionFilterRule(vision) {
  if (!vision || vision === "none") return "";
  if (vision === "blur") {
    return "/* Simulated Low-Vision Blur */\nbody { filter: blur(2.2px) !important; }";
  }
  const fid = visionFilterIdFor(vision);
  if (!fid) return "";
  return `/* Simulated Color Vision Deficiency: ${vision} */\nbody { filter: url(#${fid}) !important; }`;
}

export const FORCE_STATE_CLASSES = Object.freeze({
  hover: "lr-force-hover",
  focus: "lr-force-focus",
  "focus-visible": "lr-force-focus-visible",
  active: "lr-force-active",
  disabled: "lr-force-disabled",
});

export const WCAG_TEXT_SPACING_METRICS = Object.freeze({
  lineHeight: "1.5",
  letterSpacing: "0.12em",
  wordSpacing: "0.16em",
  paragraphSpacing: "2em",
});

const STATE_MATCHERS = Object.freeze({
  hover: {
    tokens: [/:hover(?![a-zA-Z0-9_-])/g],
    cls: `.${FORCE_STATE_CLASSES.hover}`,
  },
  focus: {
    tokens: [/:focus(?![a-zA-Z0-9_-])/g],
    cls: `.${FORCE_STATE_CLASSES.focus}`,
  },
  "focus-visible": {
    tokens: [/:focus-visible(?![a-zA-Z0-9_-])/g, /:focus(?![a-zA-Z0-9_-])/g],
    strictTokens: [/:focus-visible(?![a-zA-Z0-9_-])/g],
    cls: `.${FORCE_STATE_CLASSES["focus-visible"]}`,
  },
  active: {
    tokens: [/:active(?![a-zA-Z0-9_-])/g],
    cls: `.${FORCE_STATE_CLASSES.active}`,
  },
  disabled: {
    tokens: [
      /:disabled(?![a-zA-Z0-9_-])/g,
      /\[disabled(?:\s*=\s*(?:""|''|"disabled"|'disabled'|true|"true"|'true'))?\]/gi,
      /\[aria-disabled\s*=\s*(?:"true"|'true'|true)\]/gi,
    ],
    cls: `.${FORCE_STATE_CLASSES.disabled}`,
  },
});

const NATIVE_DISABLEABLE_TAGS = new Set([
  "BUTTON",
  "INPUT",
  "SELECT",
  "TEXTAREA",
  "FIELDSET",
  "OPTGROUP",
  "OPTION",
]);


function testAnyRegex(str, list) {
  for (const re of list) {
    re.lastIndex = 0;
    if (re.test(str)) return true;
  }
  return false;
}

function replaceAllRegex(str, list, replacement) {
  let out = str;
  for (const re of list) {
    re.lastIndex = 0;
    out = out.replace(re, replacement);
  }
  return out;
}

/**
 * Pure selector rewriter for single or combined interactive states.
 * Preserves token boundaries so :focus never corrupts :focus-visible or :focus-within.
 */
export function rewriteSelectorForStates(selector, activeStates) {
  const states = normalizeForcedStates(activeStates);
  if (!selector || !states.length) return null;

  const sel = String(selector).trim();
  if (!sel) return null;

  // Order focus-visible before focus so compound selectors never collide
  const ordered = [];
  for (const st of ["focus-visible", "hover", "focus", "active", "disabled"]) {
    if (states.includes(st)) ordered.push(st);
  }

  let rewritten = sel;
  let base = sel;
  const hitStates = [];

  for (const st of ordered) {
    const cfg = STATE_MATCHERS[st];
    if (!cfg) continue;
    // For focus-visible alone, rewrite :focus-visible AND plain :focus (since :focus also matches during keyboard focus-visible)
    const tokenList =
      st === "focus-visible" && states.includes("focus")
        ? cfg.strictTokens
        : cfg.tokens;
    if (!testAnyRegex(rewritten, tokenList)) continue;
    hitStates.push(st);
    rewritten = replaceAllRegex(rewritten, tokenList, cfg.cls);
    base = replaceAllRegex(base, tokenList, "");
  }

  if (!hitStates.length) return null;

  // Clean up bare universal/combinator artifacts if stripping pseudo-class left an empty compound segment
  const cleanBase = base
    .replace(/(^|[\s>+~])(?=$|[\s>+~])/g, "$1*")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleanBase || rewritten === sel) return null;
  return { rewritten, base: cleanBase, hitStates };
}

function walkCssRulesRecursive(ruleList, visit, wrappers = []) {
  if (!ruleList) return;
  const arr = Array.from(ruleList);
  for (const rule of arr) {
    if (!rule) continue;
    // StyleRule (type 1)
    if (rule.type === 1 && rule.selectorText) {
      visit(rule, wrappers);
      if (rule.cssRules && rule.cssRules.length) {
        // CSS Nesting children inherit parent selector context — skip raw relative nesting safely unless resolved
      }
      continue;
    }
    // MediaRule (type 4), SupportsRule (type 12), LayerBlockRule (name/condition)
    if (rule.cssRules && rule.cssRules.length) {
      let header = "";
      if (rule.type === 4 && rule.conditionText) {
        header = `@media ${rule.conditionText}`;
      } else if (rule.type === 12 && rule.conditionText) {
        header = `@supports ${rule.conditionText}`;
      } else if (typeof rule.name === "string" && rule.constructor?.name?.includes("Layer")) {
        header = rule.name ? `@layer ${rule.name}` : "@layer";
      }
      walkCssRulesRecursive(rule.cssRules, visit, header ? [...wrappers, header] : wrappers);
    }
  }
}

function wrapRuleText(bodyText, wrappers) {
  let out = bodyText;
  for (let i = wrappers.length - 1; i >= 0; i -= 1) {
    out = `${wrappers[i]} { ${out} }`;
  }
  return out;
}

/**
 * Inspects accessible stylesheets (including nested @media/@supports/@layer rules)
 * and synthesizes forced-state CSS rules matching `el` for all active states.
 */
export function buildForcedStateStyles(el, activeStates, doc = globalThis.document) {
  const states = normalizeForcedStates(activeStates);
  const matchedByState = Object.fromEntries(INTERACTIVE_STATES.map((s) => [s, 0]));
  if (!el || !doc || !states.length) {
    return { css: "", matchedByState, totalRules: 0, states };
  }

  const cssOut = [];
  let totalRules = 0;
  const sheets = Array.from(doc.styleSheets || []);

  for (const sheet of sheets) {
    // Ignore our own injected force style sheets
    if (sheet.ownerNode && sheet.ownerNode.dataset && sheet.ownerNode.dataset.rlForce === "1") {
      continue;
    }
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    if (!rules) continue;

    walkCssRulesRecursive(rules, (rule, wrappers) => {
      if (!rule.style?.cssText) return;
      const selectors = splitCssList(rule.selectorText, ",");
      const matchedSelectors = [];
      const statesForRule = new Set();

      for (const sel of selectors) {
        const res = rewriteSelectorForStates(sel, states);
        if (!res) continue;

        let isMatch = false;
        try {
          if (typeof el.matches === "function" && el.matches(res.base)) {
            isMatch = true;
          }
        } catch {
          // Ignore invalid/unsupported base selector
        }

        // Also support descendant rules like `.card:hover .btn` when forcing state on `.card`
        if (!isMatch && /[\s>+~]/.test(res.base)) {
          const forcedSeg = res.rewritten.split(/[\s>+~]+/).find((part) => part.includes(".lr-force-"));
          if (forcedSeg) {
            const segBase = forcedSeg.replace(/\.lr-force-[a-z-]+/g, "").trim() || "*";
            try {
              if (typeof el.matches === "function" && el.matches(segBase)) {
                isMatch = true;
              }
            } catch {
              // Ignore
            }
          }
        }

        if (isMatch) {
          matchedSelectors.push(res.rewritten);
          for (const st of res.hitStates) statesForRule.add(st);
        }
      }

      if (matchedSelectors.length) {
        totalRules += 1;
        for (const st of statesForRule) {
          matchedByState[st] = (matchedByState[st] || 0) + 1;
        }
        const rawBlock = `${matchedSelectors.join(", ")} { ${rule.style.cssText} }`;
        cssOut.push(wrapRuleText(rawBlock, wrappers));
      }
    });
  }

  return {
    css: cssOut.join("\n"),
    matchedByState,
    totalRules,
    states,
  };
}

/**
 * Evaluates whether a visible focus indicator is present on `el` (WCAG 2.4.7).
 */
export function inspectFocusIndicator(el, baselineStyle, doc = globalThis.document) {
  if (!el || !doc?.defaultView) {
    return { hasVisibleRing: false, reason: "unavailable" };
  }
  const cs = doc.defaultView.getComputedStyle(el);
  const outlineWidth = parseFloat(cs.outlineWidth) || 0;
  const outlineVisible =
    cs.outlineStyle && cs.outlineStyle !== "none" && cs.outlineStyle !== "hidden" && outlineWidth > 0;

  if (outlineVisible) {
    return {
      hasVisibleRing: true,
      reason: `outline ${cs.outlineWidth} ${cs.outlineStyle}`,
    };
  }

  if (baselineStyle) {
    if (cs.boxShadow && cs.boxShadow !== "none" && cs.boxShadow !== baselineStyle.boxShadow) {
      return { hasVisibleRing: true, reason: "box-shadow ring" };
    }
    if (cs.borderColor !== baselineStyle.borderColor || cs.backgroundColor !== baselineStyle.backgroundColor) {
      return { hasVisibleRing: true, reason: "surface/border shift" };
    }
  } else if (cs.boxShadow && cs.boxShadow !== "none") {
    return { hasVisibleRing: true, reason: "box-shadow" };
  }

  return { hasVisibleRing: false, reason: "missing-focus-ring" };
}

/**
 * Stateful controller for forcing multiple pseudo-states & native disabled attributes on a target element.
 */
export function createElementStateController(doc = globalThis.document) {
  let target = null;
  let forceStyleEl = null;
  let activeStates = new Set();
  let baselineSnapshot = null;
  let savedDisabledAttr = null;
  let savedAriaDisabled = null;
  let lastReport = {
    css: "",
    matchedByState: Object.fromEntries(INTERACTIVE_STATES.map((s) => [s, 0])),
    totalRules: 0,
    states: [],
    focusRing: null,
  };

  function captureBaseline(el) {
    if (!el || !doc?.defaultView) return null;
    const cs = doc.defaultView.getComputedStyle(el);
    return {
      outlineStyle: cs.outlineStyle,
      outlineWidth: cs.outlineWidth,
      boxShadow: cs.boxShadow,
      borderColor: cs.borderColor,
      backgroundColor: cs.backgroundColor,
    };
  }

  function restoreDisabledAttrs(el) {
    if (!el) return;
    if (savedDisabledAttr !== null) {
      if (savedDisabledAttr === false) {
        el.removeAttribute("disabled");
      } else {
        el.setAttribute("disabled", savedDisabledAttr);
      }
      savedDisabledAttr = null;
    }
    if (savedAriaDisabled !== null) {
      if (savedAriaDisabled === false) {
        el.removeAttribute("aria-disabled");
      } else {
        el.setAttribute("aria-disabled", savedAriaDisabled);
      }
      savedAriaDisabled = null;
    }
  }

  function applyDisabledAttrs(el, enabled) {
    if (!el) return;
    if (enabled) {
      if (savedDisabledAttr === null && NATIVE_DISABLEABLE_TAGS.has(el.tagName)) {
        savedDisabledAttr = el.hasAttribute("disabled") ? el.getAttribute("disabled") || "" : false;
        el.setAttribute("disabled", "");
      }
      if (savedAriaDisabled === null) {
        savedAriaDisabled = el.hasAttribute("aria-disabled") ? el.getAttribute("aria-disabled") || "" : false;
        el.setAttribute("aria-disabled", "true");
      }
    } else {
      restoreDisabledAttrs(el);
    }
  }

  function clear() {
    if (target) {
      for (const cls of Object.values(FORCE_STATE_CLASSES)) {
        target.classList.remove(cls);
      }
      target.removeAttribute("data-lr-force-states");
      restoreDisabledAttrs(target);
    }
    if (forceStyleEl) {
      forceStyleEl.remove();
      forceStyleEl = null;
    }
    activeStates.clear();
    baselineSnapshot = null;
    lastReport = {
      css: "",
      matchedByState: Object.fromEntries(INTERACTIVE_STATES.map((s) => [s, 0])),
      totalRules: 0,
      states: [],
      focusRing: null,
    };
  }

  function setTarget(el) {
    if (target === el) return;
    clear();
    target = el || null;
    if (target) {
      baselineSnapshot = captureBaseline(target);
    }
  }

  function sync() {
    if (!target) return lastReport;
    const states = normalizeForcedStates(Array.from(activeStates));

    for (const [key, cls] of Object.entries(FORCE_STATE_CLASSES)) {
      target.classList.toggle(cls, states.includes(key));
    }

    if (states.length) {
      target.setAttribute("data-lr-force-states", states.join(" "));
    } else {
      target.removeAttribute("data-lr-force-states");
    }

    applyDisabledAttrs(target, states.includes("disabled"));

    if (forceStyleEl) {
      forceStyleEl.remove();
      forceStyleEl = null;
    }

    const report = buildForcedStateStyles(target, states, doc);
    if (report.css && doc?.head) {
      forceStyleEl = doc.createElement("style");
      forceStyleEl.dataset.rlForce = "1";
      forceStyleEl.textContent = report.css;
      doc.head.appendChild(forceStyleEl);
    }

    const checkFocus = states.includes("focus-visible") || states.includes("focus");
    const focusRing = checkFocus ? inspectFocusIndicator(target, baselineSnapshot, doc) : null;

    lastReport = {
      ...report,
      focusRing,
    };
    return lastReport;
  }

  return {
    setTarget,
    toggle(st) {
      const clean = normalizeForcedStates([st])[0];
      if (!clean) return lastReport;
      if (activeStates.has(clean)) activeStates.delete(clean);
      else activeStates.add(clean);
      return sync();
    },
    setStates(list) {
      activeStates = new Set(normalizeForcedStates(list));
      return sync();
    },
    has: (st) => activeStates.has(st),
    getStates: () => normalizeForcedStates(Array.from(activeStates)),
    getReport: () => lastReport,
    clear,
  };
}

/**
 * Extracts CSS rules nested under `@media (prefers-color-scheme: dark|light)`
 * so the page simulator can activate native dark/light media queries without DevTools.
 */
export function collectPrefersColorSchemeRules(scheme, doc = globalThis.document) {
  if ((scheme !== "dark" && scheme !== "light") || !doc) {
    return { css: "", count: 0 };
  }
  const targetRe = new RegExp(`prefers-color-scheme\\s*:\\s*${scheme}\\b`, "i");
  const blocks = [];
  let count = 0;

  function walk(ruleList) {
    if (!ruleList) return;
    for (const rule of Array.from(ruleList)) {
      if (!rule) continue;
      if (rule.type === 4 && typeof rule.conditionText === "string" && targetRe.test(rule.conditionText)) {
        const inner = Array.from(rule.cssRules || [])
          .map((r) => r.cssText)
          .filter(Boolean);
        if (inner.length) {
          count += inner.length;
          blocks.push(inner.join("\n"));
        }
        continue;
      }
      if (rule.cssRules && rule.cssRules.length) {
        walk(rule.cssRules);
      }
    }
  }

  for (const sheet of Array.from(doc.styleSheets || [])) {
    if (sheet.ownerNode && sheet.ownerNode.id === "dsh-redline-env-style") continue;
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    walk(rules);
  }

  return { css: blocks.join("\n"), count };
}

/**
 * Generates the scoped stylesheet for Page Environment & WCAG 1.4.4 / 1.4.12 simulation.
 * Strictly scopes rules to `body` so `#dsh-redline-host` (sibling on `<html>`) is never distorted.
 */
export function buildPageEnvCss(envInput, options = {}) {
  const env = normalizeEnvSim(envInput);
  const parts = [];

  if (env.colorScheme === "dark" || env.colorScheme === "light") {
    parts.push(`:root { color-scheme: ${env.colorScheme} !important; }`);
    if (options.schemeMediaCss) {
      parts.push(`/* Extracted @media (prefers-color-scheme: ${env.colorScheme}) */\n${options.schemeMediaCss}`);
    }
  }

  if (env.textSpacing) {
    parts.push(
      [
        "/* WCAG 1.4.12 Text Spacing */",
        "body, body *:not(svg):not(svg *):not(script):not(style) {",
        `  line-height: ${WCAG_TEXT_SPACING_METRICS.lineHeight} !important;`,
        `  letter-spacing: ${WCAG_TEXT_SPACING_METRICS.letterSpacing} !important;`,
        `  word-spacing: ${WCAG_TEXT_SPACING_METRICS.wordSpacing} !important;`,
        "}",
        "body p, body li, body blockquote, body dd, body dt {",
        `  margin-bottom: ${WCAG_TEXT_SPACING_METRICS.paragraphSpacing} !important;`,
        "}",
      ].join("\n")
    );
  }

  if (env.reducedMotion) {
    parts.push(
      [
        "/* Simulated prefers-reduced-motion: reduce */",
        "body, body *, body *::before, body *::after {",
        "  animation-duration: 0.01ms !important;",
        "  animation-iteration-count: 1 !important;",
        "  transition-duration: 0.01ms !important;",
        "  scroll-behavior: auto !important;",
        "}",
      ].join("\n")
    );
  }

  const visionRule = buildVisionFilterRule(env.vision);
  if (visionRule) {
    parts.push(visionRule);
  }

  return parts.join("\n\n");
}

/**
 * Scans the live document for WCAG 1.4.4 (Reflow / Zoom 200%) & WCAG 1.4.12 (Text Spacing)
 * clipping or horizontal overflow issues.
 */
export function scanReflowAndClipping(doc = globalThis.document, maxItems = 12) {
  const win = doc?.defaultView || globalThis.window;
  if (!doc || !doc.body || !win) {
    return { horizontalOverflowPx: 0, clippedCount: 0, clipped: [] };
  }

  const vw = win.innerWidth || doc.documentElement.clientWidth || 0;
  const horizontalOverflowPx = Math.max(0, Math.round((doc.documentElement.scrollWidth || 0) - vw));
  const clipped = [];

  const nodes = doc.body.querySelectorAll("*");
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    if (!node || isOverlayNode(node)) continue;
    const tag = node.tagName;
    if (tag === "SCRIPT" || tag === "STYLE" || tag === "SVG" || tag === "PATH" || tag === "IFRAME") continue;

    const cs = win.getComputedStyle(node);
    if (!cs || cs.display === "none" || cs.visibility === "hidden") continue;

    const ovX = cs.overflowX || cs.overflow || "";
    const ovY = cs.overflowY || cs.overflow || "";
    const clipsX = ovX === "hidden" || ovX === "clip";
    const clipsY = ovY === "hidden" || ovY === "clip";
    if (!clipsX && !clipsY) continue;

    const text = (node.textContent || "").trim();
    if (!text) continue;

    const rect = node.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) continue;

    // Ignore intentional single-line ellipsis truncation on tiny labels unless vertical clipping occurs
    const overflowY = clipsY ? Math.round(node.scrollHeight - node.clientHeight) : 0;
    const overflowX = clipsX && cs.textOverflow !== "ellipsis" ? Math.round(node.scrollWidth - node.clientWidth) : 0;

    if (overflowY > 3 || overflowX > 4) {
      // Avoid double-reporting parent wrappers when an inner child is the actual clipped box
      const parentAlready = clipped.some((c) => c.element && node.contains(c.element));
      if (!parentAlready) {
        clipped.push({
          element: node,
          label: quickLabel(node),
          selector: cssPath(node),
          axis: overflowY > 3 && overflowX > 4 ? "both" : overflowY > 3 ? "vertical" : "horizontal",
          overflowX: Math.max(0, overflowX),
          overflowY: Math.max(0, overflowY),
          height: Math.round(rect.height),
        });
      }
      if (clipped.length >= maxItems) break;
    }
  }

  return {
    horizontalOverflowPx,
    clippedCount: clipped.length,
    clipped,
  };
}

/**
 * Manages page-level Dark/Light, Zoom 200%, WCAG 1.4.12 Text Spacing, and Reduced Motion
 * cleanly while preserving and restoring the host page's exact original DOM attributes/styles.
 */
export function createPageEnvController(doc = globalThis.document) {
  let styleEl = null;
  let visionSvgEl = null;
  let current = { ...DEFAULT_ENV_SIM };
  let schemeRulesMatched = 0;

  let capturedOriginals = false;
  let origHtmlColorScheme = "";
  let origDataTheme = null;
  let origHadDarkClass = false;
  let origHadLightClass = false;
  let origBodyZoom = "";

  function removeVisionSvg() {
    if (visionSvgEl) {
      visionSvgEl.remove();
      visionSvgEl = null;
    } else if (doc && typeof doc.getElementById === "function") {
      const stale = doc.getElementById(VISION_SVG_HOST_ID);
      if (stale) stale.remove();
    }
  }

  function ensureVisionSvg(visionMode) {
    const matrix = VISION_SVG_MATRICES[visionMode];
    if (!matrix || !doc?.documentElement || typeof doc.createElementNS !== "function") {
      removeVisionSvg();
      return;
    }
    const fid = visionFilterIdFor(visionMode);
    removeVisionSvg();
    const ns = "http://www.w3.org/2000/svg";
    const svg = doc.createElementNS(ns, "svg");
    svg.setAttribute("id", VISION_SVG_HOST_ID);
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("data-dsh-redline-ignore", "1");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.style.cssText = "position:fixed;width:0;height:0;pointer-events:none;overflow:hidden;";
    const defs = doc.createElementNS(ns, "defs");
    const filter = doc.createElementNS(ns, "filter");
    filter.setAttribute("id", fid);
    filter.setAttribute("color-interpolation-filters", "sRGB");
    const fe = doc.createElementNS(ns, "feColorMatrix");
    fe.setAttribute("type", "matrix");
    fe.setAttribute("values", matrix);
    filter.appendChild(fe);
    defs.appendChild(filter);
    svg.appendChild(defs);
    doc.documentElement.appendChild(svg);
    visionSvgEl = svg;
  }

  function captureOriginals() {
    if (capturedOriginals || !doc?.documentElement || !doc?.body) return;
    capturedOriginals = true;
    const html = doc.documentElement;
    origHtmlColorScheme = html.style.colorScheme || "";
    origDataTheme = html.hasAttribute("data-theme") ? html.getAttribute("data-theme") : null;
    origHadDarkClass = html.classList.contains("dark");
    origHadLightClass = html.classList.contains("light");
    origBodyZoom = doc.body.style.zoom || "";
  }

  function restoreOriginals() {
    removeVisionSvg();
    if (!capturedOriginals || !doc?.documentElement || !doc?.body) return;
    const html = doc.documentElement;
    html.style.colorScheme = origHtmlColorScheme;
    if (origDataTheme === null) html.removeAttribute("data-theme");
    else html.setAttribute("data-theme", origDataTheme);
    html.classList.toggle("dark", origHadDarkClass);
    html.classList.toggle("light", origHadLightClass);
    html.removeAttribute("data-lr-page-scheme");
    html.removeAttribute("data-lr-zoom");
    html.removeAttribute("data-lr-text-spacing");
    html.removeAttribute("data-lr-reduced-motion");
    html.removeAttribute("data-lr-vision");
    doc.body.style.zoom = origBodyZoom;
    capturedOriginals = false;
  }

  function apply(nextEnv) {
    current = normalizeEnvSim(nextEnv);
    const active = isEnvSimActive(current);

    if (styleEl) {
      styleEl.remove();
      styleEl = null;
    }
    schemeRulesMatched = 0;

    if (!active) {
      restoreOriginals();
      return { env: current, schemeRulesMatched: 0 };
    }

    if (!doc?.documentElement || !doc?.body) {
      return { env: current, schemeRulesMatched: 0 };
    }

    captureOriginals();
    const html = doc.documentElement;

    // 1. Color scheme simulation (native CSSOM @media extraction + color-scheme + root classes/attrs)
    let schemeMediaCss = "";
    if (current.colorScheme === "dark" || current.colorScheme === "light") {
      const extracted = collectPrefersColorSchemeRules(current.colorScheme, doc);
      schemeMediaCss = extracted.css;
      schemeRulesMatched = extracted.count;

      html.style.colorScheme = current.colorScheme;
      html.setAttribute("data-lr-page-scheme", current.colorScheme);
      html.setAttribute("data-theme", current.colorScheme);
      html.classList.toggle("dark", current.colorScheme === "dark");
      html.classList.toggle("light", current.colorScheme === "light");
    } else {
      html.style.colorScheme = origHtmlColorScheme;
      html.removeAttribute("data-lr-page-scheme");
      if (origDataTheme === null) html.removeAttribute("data-theme");
      else html.setAttribute("data-theme", origDataTheme);
      html.classList.toggle("dark", origHadDarkClass);
      html.classList.toggle("light", origHadLightClass);
    }

    // 2. Zoom 150%/200% (WCAG 1.4.4) strictly on document.body so #dsh-redline-host stays 100% crisp
    if (current.zoom !== 1) {
      doc.body.style.zoom = String(current.zoom);
      html.setAttribute("data-lr-zoom", String(Math.round(current.zoom * 100)));
    } else {
      doc.body.style.zoom = origBodyZoom;
      html.removeAttribute("data-lr-zoom");
    }

    // 3. Data attributes & lightweight SVG vision filter defs
    if (current.textSpacing) html.setAttribute("data-lr-text-spacing", "1");
    else html.removeAttribute("data-lr-text-spacing");

    if (current.reducedMotion) html.setAttribute("data-lr-reduced-motion", "1");
    else html.removeAttribute("data-lr-reduced-motion");

    if (current.vision && current.vision !== "none") {
      html.setAttribute("data-lr-vision", current.vision);
      ensureVisionSvg(current.vision);
    } else {
      html.removeAttribute("data-lr-vision");
      removeVisionSvg();
    }

    // 4. Inject scoped CSS sheet
    const cssText = buildPageEnvCss(current, { schemeMediaCss });
    if (cssText && doc.head) {
      styleEl = doc.createElement("style");
      styleEl.id = "dsh-redline-env-style";
      styleEl.textContent = cssText;
      doc.head.appendChild(styleEl);
    }

    return { env: current, schemeRulesMatched };
  }

  return {
    apply,
    getState: () => ({ ...current }),
    getSchemeRulesMatched: () => schemeRulesMatched,
    scanReflow: () => scanReflowAndClipping(doc),
    reset() {
      return apply(DEFAULT_ENV_SIM);
    },
    destroy() {
      apply(DEFAULT_ENV_SIM);
    },
  };
}

