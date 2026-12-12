(function () {
  "use strict";
  const __mods = Object.create(null);

  __mods["core/audit-engine.js"] = function(__req, exports) {
// SPDX-License-Identifier: MIT
// Extended A11y & Overflow Audit detectors (focus order, :focus-visible, heading hierarchy,
// image CLS dimensions, mobile 390px overflow) and Multi-Viewport Batch Audit engine.

const BATCH_VIEWPORTS = Object.freeze([
  Object.freeze({ id: "mobile", width: 390, label: "Mobile · 390px" }),
  Object.freeze({ id: "desktop", width: 1440, label: "Desktop · 1440px" }),
]);

const NATIVELY_FOCUSABLE_TAGS = new Set(["button", "a", "input", "select", "textarea", "summary", "details"]);

const NON_VISUAL_AUDIT_TAGS = new Set([
  "script",
  "style",
  "link",
  "meta",
  "noscript",
  "template",
  "head",
  "title",
  "base",
  "br",
  "wbr",
  "source",
  "track",
  "param",
]);

function isNativelyFocusableDescriptor(desc) {
  if (!desc) return false;
  const tag = String(desc.tag || "").toLowerCase();
  if (tag === "a") return Boolean(desc.hasHref);
  if (tag === "input") return String(desc.inputType || "").toLowerCase() !== "hidden";
  return NATIVELY_FOCUSABLE_TAGS.has(tag);
}

/**
 * Pure detector for broken focus order via positive tabindex (WCAG 2.4.3).
 */
function auditFocusOrderDescriptor(desc) {
  if (!desc || !desc.hasTabIndex) return null;
  const raw = String(desc.tabIndexAttr ?? "").trim();
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;

  const nativeFocusable = isNativelyFocusableDescriptor(desc);
  if (nativeFocusable) {
    return {
      check: "focusOrder",
      status: "fail",
      value: `tabindex="${parsed}"`,
      fix: {
        check: "focusOrder",
        prop: "tabindex",
        before: `tabindex="${parsed}"`,
        after: "(removed)",
        removeAttr: "tabindex",
        summary: `Remove tabindex="${parsed}" to restore natural DOM focus order`,
      },
    };
  }

  return {
    check: "focusOrder",
    status: "fail",
    value: `tabindex="${parsed}"`,
    fix: {
      check: "focusOrder",
      prop: "tabindex",
      before: `tabindex="${parsed}"`,
      after: "0",
      attr: { name: "tabindex", value: "0" },
      summary: `tabindex: "${parsed}" → "0" (follow natural DOM focus order)`,
    },
  };
}

/**
 * Pure analyzer for a single CSS style rule's effect on focus visibility.
 * Determines whether the selector suppresses focus outline without a compensating indicator,
 * or explicitly provides a visible :focus-visible / :focus indicator.
 */
function analyzeCssRuleFocusEffect(selectorText, styleDecl) {
  if (!selectorText || !styleDecl) return { visibleFocus: [], suppressedFocus: [], suppressedBase: [] };
  const getVal = (prop) => {
    if (typeof styleDecl.getPropertyValue === "function") {
      return String(styleDecl.getPropertyValue(prop) || "").trim().toLowerCase();
    }
    const camel = prop.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
    return String(styleDecl[prop] ?? styleDecl[camel] ?? "").trim().toLowerCase();
  };

  const outline = getVal("outline");
  const outlineStyle = getVal("outline-style");
  const outlineWidth = getVal("outline-width");
  const boxShadow = getVal("box-shadow");
  const borderColor = getVal("border-color");
  const backgroundColor = getVal("background-color");

  const suppressesOutline =
    outline === "none" ||
    outline === "0" ||
    outline === "0px" ||
    outlineStyle === "none" ||
    outlineWidth === "0" ||
    outlineWidth === "0px";

  const hasVisibleOutline =
    Boolean(outline && outline !== "none" && outline !== "0" && outline !== "0px" && !outline.startsWith("0 ")) ||
    Boolean(outlineStyle && outlineStyle !== "none" && outlineWidth !== "0" && outlineWidth !== "0px");

  const hasVisibleShadow = Boolean(boxShadow && boxShadow !== "none");
  const hasVisibleFallback = Boolean(borderColor || backgroundColor);
  const providesIndicator = hasVisibleOutline || hasVisibleShadow || hasVisibleFallback;

  const visibleFocus = [];
  const suppressedFocus = [];
  const suppressedBase = [];

  const parts = String(selectorText).split(",");
  for (const rawPart of parts) {
    const sel = rawPart.trim();
    if (!sel) continue;
    const isFocusVisible = /:focus-visible\b/i.test(sel);
    const isFocus = isFocusVisible || /:focus\b/i.test(sel);
    const baseSel = sel
      .replace(/:focus-visible\b/gi, "")
      .replace(/:focus-within\b/gi, "")
      .replace(/:focus\b/gi, "")
      .trim();
    if (!baseSel) continue;

    if (isFocus) {
      if (providesIndicator && !suppressesOutline) {
        visibleFocus.push(baseSel);
      } else if (hasVisibleShadow || hasVisibleFallback) {
        visibleFocus.push(baseSel);
      } else if (suppressesOutline) {
        suppressedFocus.push(baseSel);
      }
    } else if (suppressesOutline && !hasVisibleShadow) {
      suppressedBase.push(baseSel);
    }
  }

  return { visibleFocus, suppressedFocus, suppressedBase };
}

function walkStyleRules(rules, visit) {
  if (!rules) return;
  for (let i = 0; i < rules.length; i += 1) {
    const rule = rules[i];
    if (!rule) continue;
    if (rule.type === 1 && rule.selectorText && rule.style) {
      visit(rule);
    } else if (rule.cssRules && rule.cssRules.length > 0) {
      walkStyleRules(rule.cssRules, visit);
    }
  }
}

/**
 * Builds a once-per-scan stylesheet index of selectors that suppress or provide :focus-visible styles.
 */
function buildFocusStyleIndex(doc) {
  const visibleFocusSet = new Set();
  const suppressedFocusSet = new Set();
  const suppressedBaseSet = new Set();
  if (!doc || !doc.styleSheets) {
    return {
      visibleFocusSelectors: [],
      suppressedFocusSelectors: [],
      suppressedBaseSelectors: [],
    };
  }

  for (let i = 0; i < doc.styleSheets.length; i += 1) {
    const sheet = doc.styleSheets[i];
    const owner = sheet?.ownerNode;
    if (owner && typeof owner.getAttribute === "function") {
      if (owner.getAttribute("data-rl-force") === "1" || owner.getAttribute("data-rl-batch-vp")) continue;
    }
    let rules = null;
    try {
      rules = sheet.cssRules || sheet.rules;
    } catch {
      continue;
    }
    walkStyleRules(rules, (rule) => {
      const sel = rule.selectorText;
      const st = rule.style;
      if (
        !/:focus/i.test(sel) &&
        !st.outline &&
        !st.outlineStyle &&
        !st.outlineWidth &&
        (typeof st.getPropertyValue !== "function" ||
          (!st.getPropertyValue("outline") &&
            !st.getPropertyValue("outline-style") &&
            !st.getPropertyValue("outline-width")))
      ) {
        return;
      }
      const res = analyzeCssRuleFocusEffect(sel, st);
      for (const s of res.visibleFocus) visibleFocusSet.add(s);
      for (const s of res.suppressedFocus) suppressedFocusSet.add(s);
      for (const s of res.suppressedBase) suppressedBaseSet.add(s);
    });
  }

  return {
    visibleFocusSelectors: Array.from(visibleFocusSet),
    suppressedFocusSelectors: Array.from(suppressedFocusSet),
    suppressedBaseSelectors: Array.from(suppressedBaseSet),
  };
}

function matchesAnySelector(el, selectors) {
  if (!el || typeof el.matches !== "function" || !Array.isArray(selectors) || !selectors.length) return false;
  for (let i = 0; i < selectors.length; i += 1) {
    try {
      if (el.matches(selectors[i])) return true;
    } catch {
      // Ignore pseudo-elements or unsupported selectors
    }
  }
  return false;
}

/**
 * Checks whether an interactive focusable element suppresses focus outline without a visible :focus-visible ring.
 */
function auditFocusVisibleElement(el, focusIndex, cs) {
  if (!el || el.nodeType !== 1) return null;
  const tag = el.tagName.toLowerCase();
  const tabIndexAttr = el.getAttribute("tabindex");
  const isDisabled = el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true";
  if (isDisabled) return null;

  const isInteractiveFocusable =
    isNativelyFocusableDescriptor({
      tag,
      hasHref: el.hasAttribute("href"),
      inputType: el.getAttribute("type") || "",
    }) ||
    (tabIndexAttr !== null && Number.parseInt(tabIndexAttr, 10) >= 0) ||
    el.getAttribute("role") === "button";

  if (!isInteractiveFocusable) return null;

  const inlineOutline = el.style ? String(el.style.outline || el.style.outlineStyle || "").trim().toLowerCase() : "";
  const inlineSuppresses = inlineOutline === "none" || inlineOutline === "0" || inlineOutline === "0px";
  const idx = focusIndex || { visibleFocusSelectors: [], suppressedFocusSelectors: [], suppressedBaseSelectors: [] };

  if (!inlineSuppresses) {
    if (!idx.suppressedFocusSelectors?.length && !idx.suppressedBaseSelectors?.length) return null;

    const suppressedByFocusRule = matchesAnySelector(el, idx.suppressedFocusSelectors);
    const suppressedByBaseRule =
      !suppressedByFocusRule &&
      (!cs || cs.outlineStyle === "none" || cs.outlineWidth === "0px") &&
      matchesAnySelector(el, idx.suppressedBaseSelectors);

    if (!suppressedByFocusRule && !suppressedByBaseRule) return null;
    if (matchesAnySelector(el, idx.visibleFocusSelectors)) return null;
  }

  return {
    check: "focusVisible",
    status: "fail",
    value: "no :focus-visible",
    fix: {
      check: "focusVisible",
      prop: "outline",
      before: "outline: none",
      after: "2px solid #2563eb",
      css: {
        outline: "2px solid #2563eb",
        "outline-offset": "2px",
      },
      summary: "Restore visible focus ring (outline: 2px solid #2563eb; outline-offset: 2px)",
    },
  };
}

/**
 * Pure detector for heading hierarchy skips (e.g. h1 -> h4) and duplicate h1 (WCAG 1.3.1 / 2.4.6).
 */
function auditHeadingHierarchy(entries) {
  if (!Array.isArray(entries) || entries.length === 0) return [];
  const findings = [];
  let prevLevel = 0;
  let h1Count = 0;

  for (const entry of entries) {
    if (!entry) continue;
    const level = Number(entry.level);
    if (!Number.isFinite(level) || level < 1 || level > 6) continue;

    if (level === 1) {
      h1Count += 1;
      if (h1Count > 1) {
        findings.push({
          check: "headingOrder",
          status: "warn",
          value: "Duplicate h1",
          expectedLevel: 2,
          actualLevel: 1,
          element: entry.element || null,
          label: entry.label || "h1",
          selector: entry.selector || "h1",
          fix: {
            check: "headingOrder",
            prop: "aria-level",
            before: "<h1> (duplicate)",
            after: 'aria-level="2"',
            attrs: { role: "heading", "aria-level": "2" },
            summary: 'Multiple <h1> elements: change secondary heading to <h2> (or aria-level="2")',
          },
        });
      }
    }

    if (prevLevel > 0 && level > prevLevel + 1) {
      const expected = prevLevel + 1;
      const skipped = [];
      for (let s = expected; s < level; s += 1) skipped.push(`h${s}`);
      findings.push({
        check: "headingOrder",
        status: "fail",
        value: `h${prevLevel} → h${level}`,
        expectedLevel: expected,
        actualLevel: level,
        skippedLevels: skipped,
        element: entry.element || null,
        label: entry.label || `h${level}`,
        selector: entry.selector || `h${level}`,
        fix: {
          check: "headingOrder",
          prop: "aria-level",
          before: `h${prevLevel} → h${level} (skipped ${skipped.join(", ")})`,
          after: `h${expected}`,
          attrs: { role: "heading", "aria-level": String(expected) },
          summary: `Skipped ${skipped.join(", ")} (h${prevLevel} → h${level}): use <h${expected}> or aria-level="${expected}"`,
        },
      });
    } else if (prevLevel === 0 && level > 2) {
      findings.push({
        check: "headingOrder",
        status: "warn",
        value: `Starts at h${level}`,
        expectedLevel: 1,
        actualLevel: level,
        element: entry.element || null,
        label: entry.label || `h${level}`,
        selector: entry.selector || `h${level}`,
        fix: {
          check: "headingOrder",
          prop: "aria-level",
          before: `First heading is <h${level}>`,
          after: "h1",
          attrs: { role: "heading", "aria-level": "1" },
          summary: `Document heading starts at <h${level}>: promote primary heading to <h1> or <h2>`,
        },
      });
    }

    prevLevel = level;
  }

  return findings;
}

/**
 * Extracts a heading entry from a single visible element, or returns null if not a heading.
 */
function extractHeadingEntry(node, helpers = {}) {
  if (!node || node.nodeType !== 1) return null;
  const tag = node.tagName.toLowerCase();
  let level = 0;
  const headingMatch = /^h([1-6])$/.exec(tag);
  if (headingMatch) {
    const ariaLevel = Number.parseInt(node.getAttribute("aria-level") || "", 10);
    level = Number.isFinite(ariaLevel) && ariaLevel >= 1 && ariaLevel <= 6 ? ariaLevel : Number(headingMatch[1]);
  } else if (node.getAttribute("role") === "heading") {
    const ariaLevel = Number.parseInt(node.getAttribute("aria-level") || "2", 10);
    level = Number.isFinite(ariaLevel) && ariaLevel >= 1 && ariaLevel <= 6 ? ariaLevel : 2;
  }
  if (!level) return null;
  const rect =
    helpers.rect ||
    (typeof node.getBoundingClientRect === "function" ? node.getBoundingClientRect() : { width: 1, height: 1 });
  if (rect.width === 0 && rect.height === 0) return null;
  const quickLabelFn = helpers.quickLabel || ((n) => n.tagName.toLowerCase());
  const cssPathFn = helpers.cssPath || ((n) => n.tagName.toLowerCase());
  return {
    tag,
    level,
    text: String(node.textContent || "").trim().slice(0, 60),
    element: node,
    label: quickLabelFn(node),
    selector: cssPathFn(node),
  };
}

/**
 * Extracts document-order heading entries (h1..h6 and [role="heading"][aria-level]) from a node list.
 */
function extractHeadingEntries(nodes, helpers = {}) {
  const entries = [];
  if (!Array.isArray(nodes)) return entries;
  for (const node of nodes) {
    const entry = extractHeadingEntry(node, helpers);
    if (entry) entries.push(entry);
  }
  return entries;
}

/**
 * Pure detector for <img> elements lacking explicit width/height attributes or CSS aspect-ratio (CLS risk).
 */
function auditImageClsDescriptor(desc) {
  if (!desc) return null;
  const rw = Math.round(Number(desc.renderedWidth || 0));
  const rh = Math.round(Number(desc.renderedHeight || 0));
  const nw = Math.round(Number(desc.naturalWidth || 0));
  const nh = Math.round(Number(desc.naturalHeight || 0));
  if (rw < 24 && rh < 24) return null;
  if (nw <= 0 || nh <= 0) return null;

  const widthNum = Number.parseFloat(String(desc.widthAttr ?? ""));
  const heightNum = Number.parseFloat(String(desc.heightAttr ?? ""));
  const hasExplicitAttrs =
    Boolean(desc.hasWidthAttr && desc.hasHeightAttr) &&
    Number.isFinite(widthNum) &&
    widthNum > 0 &&
    Number.isFinite(heightNum) &&
    heightNum > 0;

  const ar = String(desc.cssAspectRatio || "").trim().toLowerCase();
  const hasAspectRatio = Boolean(ar && ar !== "auto" && ar !== "initial" && ar !== "normal");

  if (hasExplicitAttrs || hasAspectRatio) return null;

  const area = rw * rh;
  const status = area >= 4096 ? "fail" : "warn";
  const targetW = nw > 0 ? nw : rw;
  const targetH = nh > 0 ? nh : rh;

  return {
    check: "imageCls",
    status,
    value: "no width/height",
    fix: {
      check: "imageCls",
      prop: "width / height",
      before: "missing dimensions (CLS)",
      after: `${targetW}×${targetH}`,
      attrs: {
        width: String(targetW),
        height: String(targetH),
      },
      summary: `Add width="${targetW}" height="${targetH}" to prevent CLS`,
    },
  };
}

/**
 * Evaluates a CSS @media condition string for a simulated target viewport width (in px).
 * Returns true if the media query matches targetWidthPx, false if it does not, or null if unrelated to width.
 */
function evaluateMediaQueryForWidth(conditionText, widthPx) {
  if (!conditionText || !Number.isFinite(widthPx) || widthPx <= 0) return null;
  const branches = String(conditionText).split(",");
  let sawWidthFeature = false;

  for (const rawBranch of branches) {
    const branch = rawBranch.trim().toLowerCase();
    if (!branch) continue;
    if (/\bprint\b/.test(branch) && !/\bscreen\b/.test(branch)) continue;
    if (/\bprefers-color-scheme\b|\bprefers-reduced-motion\b|\bhover\b|\bpointer\b/.test(branch)) continue;

    let branchHasWidth = false;
    let branchPass = true;

    const maxMatches = [...branch.matchAll(/\(\s*max-width\s*:\s*([\d.]+)\s*(px|rem|em)\s*\)/g)];
    for (const m of maxMatches) {
      branchHasWidth = true;
      const val = parseFloat(m[1]) * (m[2] === "px" ? 1 : 16);
      if (widthPx > val) branchPass = false;
    }

    const minMatches = [...branch.matchAll(/\(\s*min-width\s*:\s*([\d.]+)\s*(px|rem|em)\s*\)/g)];
    for (const m of minMatches) {
      branchHasWidth = true;
      const val = parseFloat(m[1]) * (m[2] === "px" ? 1 : 16);
      if (widthPx < val) branchPass = false;
    }

    // Modern CSS Media Queries Level 4 range syntax: (width <= 768px), (width >= 1024px)
    const rangeMatches = [...branch.matchAll(/\(\s*width\s*(<=|>=|<|>)\s*([\d.]+)\s*(px|rem|em)\s*\)/g)];
    for (const m of rangeMatches) {
      branchHasWidth = true;
      const op = m[1];
      const val = parseFloat(m[2]) * (m[3] === "px" ? 1 : 16);
      if (op === "<=" && !(widthPx <= val)) branchPass = false;
      if (op === "<" && !(widthPx < val)) branchPass = false;
      if (op === ">=" && !(widthPx >= val)) branchPass = false;
      if (op === ">" && !(widthPx > val)) branchPass = false;
    }

    if (branchHasWidth) {
      sawWidthFeature = true;
      if (branchPass) return true;
    }
  }

  return sawWidthFeature ? false : null;
}

/**
 * Collects CSS rules inside @media blocks that match `targetWidthPx` so a constrained 390px
 * batch pass activates responsive mobile layout rules even inside a 1440px browser window.
 */
function buildBatchMediaOverrideCss(doc, targetWidthPx) {
  if (!doc || !doc.styleSheets || !Number.isFinite(targetWidthPx)) return "";
  const chunks = [];

  function walkMedia(rules) {
    if (!rules) return;
    for (let i = 0; i < rules.length; i += 1) {
      const rule = rules[i];
      if (!rule) continue;
      if (rule.type === 4 && rule.media) {
        const cond = rule.conditionText || rule.media.mediaText || "";
        const matched = evaluateMediaQueryForWidth(cond, targetWidthPx);
        if (matched === true && rule.cssRules) {
          for (let j = 0; j < rule.cssRules.length; j += 1) {
            const inner = rule.cssRules[j];
            if (inner && inner.cssText) chunks.push(inner.cssText);
          }
        }
      } else if (rule.cssRules && rule.cssRules.length > 0 && rule.type !== 4) {
        walkMedia(rule.cssRules);
      }
    }
  }

  for (let i = 0; i < doc.styleSheets.length; i += 1) {
    const sheet = doc.styleSheets[i];
    const owner = sheet?.ownerNode;
    if (owner && typeof owner.getAttribute === "function") {
      if (owner.getAttribute("data-rl-force") === "1" || owner.getAttribute("data-rl-batch-vp")) continue;
    }
    let rules = null;
    try {
      rules = sheet.cssRules || sheet.rules;
    } catch {
      continue;
    }
    walkMedia(rules);
  }

  return chunks.join("\n");
}

/**
 * Checks if an element is cleanly clipped or scrolled inside an ancestor whose own box fits within viewport bounds.
 * Supports optional per-pass WeakMap caching (`options.cache`, storing whether a node or any of its ancestors clips
 * within `bounds`) and `options.getRect` for O(1) amortized lookups in document-order scans.
 */
function isOverflowContainedByAncestor(
  el,
  bounds,
  getStyle = typeof getComputedStyle === "function" ? getComputedStyle : null,
  options = {}
) {
  if (!el || !bounds || !getStyle) return false;
  const cache = options && options.cache ? options.cache : null;
  const getRect =
    options && typeof options.getRect === "function"
      ? options.getRect
      : (node) => node.getBoundingClientRect();

  const chain = [];
  let cur = el.parentElement;
  let result = false;

  while (cur && cur.nodeType === 1) {
    if (cache && cache.has(cur)) {
      result = cache.get(cur);
      break;
    }
    const tag = cur.tagName.toLowerCase();
    if (tag === "html" || tag === "body") break;
    chain.push(cur);
    const cs = getStyle(cur);
    const ovX = cs.overflowX || cs.overflow || "";
    if (ovX === "hidden" || ovX === "clip" || ovX === "auto" || ovX === "scroll") {
      const pRect = getRect(cur);
      if (pRect.left >= bounds.left - 1 && pRect.right <= bounds.right + 1) {
        result = true;
        break;
      }
    }
    cur = cur.parentElement;
  }

  if (cache && chain.length > 0) {
    for (let i = 0; i < chain.length; i += 1) {
      cache.set(chain[i], result);
    }
  }
  return result;
}

/**
 * Prunes cascade horizontal-overflow noise so only genuine root-cause offending elements are reported.
 * - Drops stretched ancestor containers when a descendant already accounts for the overflow.
 * - Drops passive children that only overflow because their parent container was stretched (no intrinsic width pressure).
 */
function pruneCascadeOverflowFindings(overflowFindings = [], viewportWidth = 390) {
  if (!Array.isArray(overflowFindings) || overflowFindings.length <= 1) return overflowFindings;
  const elSet = new Set(overflowFindings.map((f) => f.element).filter(Boolean));
  const byEl = new Map();
  for (const f of overflowFindings) {
    if (f.element) byEl.set(f.element, f);
  }

  const hasIntrinsicPressure = (f) => {
    const meta = f._overflowMeta;
    if (!meta) return true;
    if (meta.minWidthPx > viewportWidth - 8) return true;
    if (meta.explicitWidthPx > viewportWidth - 8) return true;
    if (meta.nowrap && Math.max(meta.scrollWidth, meta.rectWidth) > viewportWidth - 8) return true;
    if (meta.scrollWidth > meta.clientWidth + 2 && meta.scrollWidth > viewportWidth - 8) return true;
    return false;
  };

  const kept = [];
  for (const item of overflowFindings) {
    const node = item.element;
    if (!node) {
      kept.push(item);
      continue;
    }

    const selfIntrinsic = hasIntrinsicPressure(item);

    // 1. If a descendant of `node` ALSO overflows and explains the overflow (either because the descendant
    // has intrinsic pressure, or because `node` itself does not), skip the wrapper `node`.
    let hasBetterDescendant = false;
    for (const otherEl of elSet) {
      if (otherEl !== node && typeof node.contains === "function" && node.contains(otherEl)) {
        const otherItem = byEl.get(otherEl);
        if (!selfIntrinsic || (otherItem && hasIntrinsicPressure(otherItem))) {
          hasBetterDescendant = true;
          break;
        }
      }
    }
    if (hasBetterDescendant) continue;

    // 2. If an ancestor of `node` is also overflowing AND `node` has no intrinsic width pressure,
    // `node` is just a passive victim (e.g. a normal <h3>, <p>, <span>, or width:100% <img> inside a stretched container).
    let hasOverflowingAncestor = false;
    let cur = node.parentElement;
    while (cur) {
      if (byEl.has(cur)) {
        hasOverflowingAncestor = true;
        break;
      }
      cur = cur.parentElement;
    }
    if (hasOverflowingAncestor && !selfIntrinsic) continue;

    kept.push(item);
  }

  // Fallback: if every item had no intrinsic pressure, keep deepest leaves
  return kept.length > 0 ? kept : overflowFindings.slice(0, 5);
}

/**
 * Merges Mobile (390px) and Desktop (1440px) audit findings into deduplicated breakpoint groups.
 */
function mergeBatchAuditFindings(mobileFindings = [], desktopFindings = []) {
  const map = new Map();
  const order = [];

  const makeKey = (item) => `${item.selector || item.label || ""}::${item.check || ""}`;

  const addPass = (list, bpId) => {
    for (const item of Array.isArray(list) ? list : []) {
      if (!item || !item.check) continue;
      const key = makeKey(item);
      if (!map.has(key)) {
        const entry = {
          ...item,
          breakpoints: [bpId],
          bpScope: bpId,
          bpValues: { [bpId]: item.value || "" },
        };
        map.set(key, entry);
        order.push(entry);
      } else {
        const existing = map.get(key);
        if (!existing.breakpoints.includes(bpId)) {
          existing.breakpoints.push(bpId);
        }
        existing.bpValues[bpId] = item.value || "";
        existing.bpScope = existing.breakpoints.length > 1 ? "both" : existing.breakpoints[0];
        if (item.status === "fail" && existing.status !== "fail") {
          existing.status = "fail";
          existing.value = item.value;
          existing.detail = item.detail;
          existing.fix = item.fix || existing.fix;
        }
        if (!existing.element && item.element) existing.element = item.element;
      }
    }
  };

  addPass(mobileFindings, "mobile");
  addPass(desktopFindings, "desktop");

  const severityRank = (item) => (item.status === "fail" ? 0 : 1);
  const scopeRank = (item) => (item.bpScope === "mobile" ? 0 : item.bpScope === "desktop" ? 1 : 2);

  order.sort((a, b) => {
    const sc = scopeRank(a) - scopeRank(b);
    if (sc !== 0) return sc;
    return severityRank(a) - severityRank(b);
  });

  const groups = {
    mobile: order.filter((f) => f.bpScope === "mobile"),
    desktop: order.filter((f) => f.bpScope === "desktop"),
    both: order.filter((f) => f.bpScope === "both"),
  };

  const counts = {
    total: order.length,
    mobileOnly: groups.mobile.length,
    desktopOnly: groups.desktop.length,
    both: groups.both.length,
    mobileTotal: groups.mobile.length + groups.both.length,
    desktopTotal: groups.desktop.length + groups.both.length,
  };

  return {
    findings: order,
    groups,
    counts,
  };
}

  exports.isNativelyFocusableDescriptor = isNativelyFocusableDescriptor;
  exports.auditFocusOrderDescriptor = auditFocusOrderDescriptor;
  exports.analyzeCssRuleFocusEffect = analyzeCssRuleFocusEffect;
  exports.buildFocusStyleIndex = buildFocusStyleIndex;
  exports.auditFocusVisibleElement = auditFocusVisibleElement;
  exports.auditHeadingHierarchy = auditHeadingHierarchy;
  exports.extractHeadingEntry = extractHeadingEntry;
  exports.extractHeadingEntries = extractHeadingEntries;
  exports.auditImageClsDescriptor = auditImageClsDescriptor;
  exports.evaluateMediaQueryForWidth = evaluateMediaQueryForWidth;
  exports.buildBatchMediaOverrideCss = buildBatchMediaOverrideCss;
  exports.isOverflowContainedByAncestor = isOverflowContainedByAncestor;
  exports.pruneCascadeOverflowFindings = pruneCascadeOverflowFindings;
  exports.mergeBatchAuditFindings = mergeBatchAuditFindings;
  exports.BATCH_VIEWPORTS = BATCH_VIEWPORTS;
  exports.NON_VISUAL_AUDIT_TAGS = NON_VISUAL_AUDIT_TAGS;
  };

  __mods["core/time-slice.js"] = function(__req, exports) {
// SPDX-License-Identifier: MIT
// Cooperative ~4ms time-slicing engine using scheduler.yield() with
// requestIdleCallback -> MessageChannel -> setTimeout fallback chain.

const DEFAULT_SLICE_BUDGET_MS = 4;
const DEFAULT_FRAME_BUDGET_MS = 8;
const INTERACTIVE_SLICE_BUDGET_MS = 8;
const INTERACTIVE_FRAME_BUDGET_MS = 14;
const DEFAULT_IDLE_TIMEOUT_MS = 50;

function getNow(env) {
  if (env && env.performance && typeof env.performance.now === "function") {
    return () => env.performance.now();
  }
  return () => Date.now();
}

/**
 * Detects the best available cooperative main-thread yield mechanism.
 * When `options.priority === "user-visible"`, skips `requestIdleCallback` so
 * active animations or compositor frames never stall user-initiated UI scans.
 */
function detectYieldStrategy(env = globalThis, options = {}) {
  const priority = options?.priority === "user-visible" ? "user-visible" : "background";
  if (env && env.scheduler && typeof env.scheduler.yield === "function") {
    return "scheduler.yield";
  }
  if (priority !== "user-visible" && env && typeof env.requestIdleCallback === "function") {
    return "requestIdleCallback";
  }
  if (env && typeof env.MessageChannel === "function") {
    return "messageChannel";
  }
  return "timeout";
}

/**
 * Checks whether the current time slice should yield back to the browser main thread.
 * Yields when the ~4ms budget is exhausted, when an active IdleDeadline runs out,
 * or when pending user input is detected via navigator.scheduling.isInputPending().
 */
function shouldYieldSlice(sliceStart, budgetMs = DEFAULT_SLICE_BUDGET_MS, options = {}) {
  const env = options.env || globalThis;
  const now = options.now || getNow(env);
  const safeBudget = Number.isFinite(budgetMs) && budgetMs > 0 ? budgetMs : DEFAULT_SLICE_BUDGET_MS;

  if (now() - sliceStart >= safeBudget) {
    return true;
  }

  const idleDeadline = options.idleDeadline;
  if (idleDeadline && typeof idleDeadline.timeRemaining === "function") {
    try {
      if (idleDeadline.timeRemaining() <= 0.5 && !idleDeadline.didTimeout) {
        return true;
      }
    } catch {
      // Ignore host deadline errors
    }
  }

  const scheduling = env?.navigator?.scheduling;
  if (scheduling && typeof scheduling.isInputPending === "function") {
    try {
      if (scheduling.isInputPending({ includeContinuous: true })) {
        return true;
      }
    } catch {
      // Ignore unsupported options
    }
  }

  return false;
}

/**
 * Yields control back to the browser event loop so input, layout, and paint stay responsive.
 * Prefers Prioritized Task Scheduling (`scheduler.yield()`), falling back to
 * `requestIdleCallback`, `MessageChannel`, and finally `setTimeout(0)`.
 * Returns an optional `IdleDeadline` when resumed via `requestIdleCallback`.
 */
function yieldToMain(options = {}) {
  const env = options.env || globalThis;
  const signal = options.signal || null;
  const idleTimeoutMs =
    Number.isFinite(options.idleTimeoutMs) && options.idleTimeoutMs > 0
      ? options.idleTimeoutMs
      : DEFAULT_IDLE_TIMEOUT_MS;

  if (signal && signal.aborted) {
    return Promise.resolve(null);
  }

  const strategy = options.strategy || detectYieldStrategy(env, { priority: options.priority });

  if (strategy === "scheduler.yield" && env?.scheduler && typeof env.scheduler.yield === "function") {
    return Promise.resolve()
      .then(() => env.scheduler.yield())
      .then(() => null)
      .catch(() => null);
  }

  if (strategy === "requestIdleCallback" && typeof env?.requestIdleCallback === "function") {
    return new Promise((resolve) => {
      let settled = false;
      let handle = null;
      const done = (deadline) => {
        if (settled) return;
        settled = true;
        if (signal && typeof signal.removeEventListener === "function") {
          signal.removeEventListener("abort", onAbort);
        }
        resolve(deadline || null);
      };
      const onAbort = () => {
        if (handle !== null && typeof env.cancelIdleCallback === "function") {
          try {
            env.cancelIdleCallback(handle);
          } catch {
            // Ignore cancel errors
          }
        }
        done(null);
      };
      if (signal && typeof signal.addEventListener === "function") {
        signal.addEventListener("abort", onAbort, { once: true });
      }
      handle = env.requestIdleCallback((deadline) => done(deadline), { timeout: idleTimeoutMs });
    });
  }

  if (strategy === "messageChannel" && typeof env?.MessageChannel === "function") {
    return new Promise((resolve) => {
      let settled = false;
      const channel = new env.MessageChannel();
      const done = () => {
        if (settled) return;
        settled = true;
        channel.port1.onmessage = null;
        if (signal && typeof signal.removeEventListener === "function") {
          signal.removeEventListener("abort", done);
        }
        resolve(null);
      };
      if (signal && typeof signal.addEventListener === "function") {
        signal.addEventListener("abort", done, { once: true });
      }
      channel.port1.onmessage = done;
      channel.port2.postMessage(null);
    });
  }

  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const done = () => {
      if (settled) return;
      settled = true;
      if (signal && typeof signal.removeEventListener === "function") {
        signal.removeEventListener("abort", onAbort);
      }
      resolve(null);
    };
    const onAbort = () => {
      if (timer !== null) clearTimeout(timer);
      done();
    };
    if (signal && typeof signal.addEventListener === "function") {
      signal.addEventListener("abort", onAbort, { once: true });
    }
    timer = setTimeout(done, 0);
  });
}

/**
 * Yields across a rendering frame boundary so the browser can commit layout,
 * paint live progress updates, and run animations at 60fps even while
 * `scheduler.yield()` continuations are active. Falls back safely when the
 * tab is hidden or `requestAnimationFrame` is unavailable.
 */
function yieldToFrame(options = {}) {
  const env = options.env || globalThis;
  const signal = options.signal || null;
  const timeoutMs =
    Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 32;

  if (signal && signal.aborted) {
    return Promise.resolve();
  }

  const isHidden = env?.document?.visibilityState === "hidden";
  if (isHidden || typeof env?.requestAnimationFrame !== "function") {
    return yieldToMain(options).then(() => undefined);
  }

  return new Promise((resolve) => {
    let settled = false;
    let rafId = null;
    let timerId = null;

    const cleanup = () => {
      if (rafId !== null && typeof env.cancelAnimationFrame === "function") {
        try {
          env.cancelAnimationFrame(rafId);
        } catch {
          // Ignore cancel errors
        }
        rafId = null;
      }
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      if (signal && typeof signal.removeEventListener === "function") {
        signal.removeEventListener("abort", done);
      }
    };

    const done = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    if (signal && typeof signal.addEventListener === "function") {
      signal.addEventListener("abort", done, { once: true });
    }

    rafId = env.requestAnimationFrame(() => {
      rafId = null;
      done();
    });
    timerId = setTimeout(() => {
      timerId = null;
      done();
    }, timeoutMs);
  });
}

/**
 * Processes an indexed collection incrementally in ~4ms time slices, yielding cooperatively
 * between slices so large DOM scans never freeze the UI or cause Long Tasks.
 * When `requestAnimationFrame` is available, also yields across a frame boundary after
 * `frameBudgetMs` (~8ms) of accumulated work so `scheduler.yield()` continuations never
 * starve rendering, animations, or live progress painting.
 */
async function runTimeSliced(options = {}) {
  const {
    items,
    processItem,
    onSlice,
    budgetMs = DEFAULT_SLICE_BUDGET_MS,
    frameBudgetMs = DEFAULT_FRAME_BUDGET_MS,
    idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS,
    minItemsPerSlice = 1,
    checkInterval = 4,
    signal = null,
    shouldContinue = null,
    priority = "background",
    env = globalThis,
  } = options;

  const list = Array.isArray(items) || (items && typeof items.length === "number") ? items : [];
  const total = Number.isFinite(options.total) ? Math.max(0, options.total) : list.length;
  const safeBudget = Number.isFinite(budgetMs) && budgetMs > 0 ? budgetMs : DEFAULT_SLICE_BUDGET_MS;
  const safeFrameBudget =
    Number.isFinite(frameBudgetMs) && frameBudgetMs > 0 ? frameBudgetMs : 0;
  const safeMinItems = Math.max(1, Math.floor(minItemsPerSlice) || 1);
  const safeCheckEvery = Math.max(1, Math.floor(checkInterval) || 1);
  const now = options.now || getNow(env);
  const strategy = options.strategy || detectYieldStrategy(env, { priority });
  const canYieldFrame =
    safeFrameBudget > 0 &&
    typeof env?.requestAnimationFrame === "function" &&
    env?.document?.visibilityState !== "hidden";

  const isCancelled = () => {
    if (signal && signal.aborted) return true;
    if (typeof shouldContinue === "function" && !shouldContinue()) return true;
    return false;
  };

  let cursor = 0;
  let slices = 0;
  let frameYields = 0;
  let maxSliceMs = 0;
  let totalWorkMs = 0;
  let workSincePaintMs = 0;
  let activeDeadline = null;

  if (total === 0) {
    return {
      completed: !isCancelled(),
      cancelled: isCancelled(),
      processed: 0,
      total: 0,
      slices: 0,
      frameYields: 0,
      maxSliceMs: 0,
      totalWorkMs: 0,
      strategy,
    };
  }

  while (cursor < total) {
    if (isCancelled()) {
      return {
        completed: false,
        cancelled: true,
        processed: cursor,
        total,
        slices,
        frameYields,
        maxSliceMs,
        totalWorkMs,
        strategy,
      };
    }

    const sliceStart = now();
    let processedInSlice = 0;
    const effectiveBudget =
      activeDeadline && typeof activeDeadline.timeRemaining === "function" && !activeDeadline.didTimeout
        ? Math.max(0.5, Math.min(safeBudget, activeDeadline.timeRemaining()))
        : safeBudget;

    while (cursor < total) {
      if (isCancelled()) {
        const elapsed = Math.max(0, now() - sliceStart);
        totalWorkMs += elapsed;
        if (elapsed > maxSliceMs) maxSliceMs = elapsed;
        return {
          completed: false,
          cancelled: true,
          processed: cursor,
          total,
          slices: slices + (processedInSlice > 0 ? 1 : 0),
          frameYields,
          maxSliceMs,
          totalWorkMs,
          strategy,
        };
      }

      processItem(list[cursor], cursor);
      cursor += 1;
      processedInSlice += 1;

      if (
        processedInSlice >= safeMinItems &&
        (processedInSlice % safeCheckEvery === 0 || cursor >= total) &&
        cursor < total
      ) {
        if (
          shouldYieldSlice(sliceStart, effectiveBudget, {
            now,
            env,
            idleDeadline: activeDeadline,
          })
        ) {
          break;
        }
      }
    }

    const sliceElapsed = Math.max(0, now() - sliceStart);
    slices += 1;
    totalWorkMs += sliceElapsed;
    workSincePaintMs += sliceElapsed;
    if (sliceElapsed > maxSliceMs) maxSliceMs = sliceElapsed;

    if (typeof onSlice === "function") {
      onSlice({
        processed: cursor,
        total,
        ratio: total > 0 ? cursor / total : 1,
        slices,
        sliceElapsed,
        now: now(),
        strategy,
      });
    }

    if (cursor < total) {
      if (isCancelled()) {
        return {
          completed: false,
          cancelled: true,
          processed: cursor,
          total,
          slices,
          frameYields,
          maxSliceMs,
          totalWorkMs,
          strategy,
        };
      }
      if (canYieldFrame && workSincePaintMs >= safeFrameBudget) {
        workSincePaintMs = 0;
        frameYields += 1;
        activeDeadline = null;
        await yieldToFrame({ env, signal, idleTimeoutMs, strategy });
      } else {
        activeDeadline = await yieldToMain({ env, signal, idleTimeoutMs, strategy });
      }
    }
  }

  return {
    completed: true,
    cancelled: false,
    processed: cursor,
    total,
    slices,
    frameYields,
    maxSliceMs,
    totalWorkMs,
    strategy,
  };
}

  exports.detectYieldStrategy = detectYieldStrategy;
  exports.shouldYieldSlice = shouldYieldSlice;
  exports.yieldToMain = yieldToMain;
  exports.yieldToFrame = yieldToFrame;
  exports.runTimeSliced = runTimeSliced;
  exports.DEFAULT_SLICE_BUDGET_MS = DEFAULT_SLICE_BUDGET_MS;
  exports.DEFAULT_FRAME_BUDGET_MS = DEFAULT_FRAME_BUDGET_MS;
  exports.INTERACTIVE_SLICE_BUDGET_MS = INTERACTIVE_SLICE_BUDGET_MS;
  exports.INTERACTIVE_FRAME_BUDGET_MS = INTERACTIVE_FRAME_BUDGET_MS;
  exports.DEFAULT_IDLE_TIMEOUT_MS = DEFAULT_IDLE_TIMEOUT_MS;
  };

  __mods["ui/audit-drawer.js"] = function(__req, exports) {
const { el, clear, svgIcon } = __req("ui/dom-builder.js");
const { isOverlayNode, quickLabel, cssPath } = __req("core/dom.js");
const { auditElement, groupAuditFindings } = __req("core/color-a11y.js");
const { BATCH_VIEWPORTS, NON_VISUAL_AUDIT_TAGS, auditFocusOrderDescriptor, buildFocusStyleIndex, auditFocusVisibleElement, auditHeadingHierarchy, extractHeadingEntry, auditImageClsDescriptor, buildBatchMediaOverrideCss, isOverflowContainedByAncestor, pruneCascadeOverflowFindings, mergeBatchAuditFindings } = __req("core/audit-engine.js");
const { INTERACTIVE_SLICE_BUDGET_MS, INTERACTIVE_FRAME_BUDGET_MS, runTimeSliced, yieldToFrame } = __req("core/time-slice.js");

const CHECK_TITLE_KEYS = {
  contrast: ["auditCheckContrast", "Low text contrast"],
  focusOrder: ["auditCheckFocusOrder", "Broken focus order (tabindex)"],
  focusVisible: ["auditCheckFocusVisible", "Missing :focus-visible indicator"],
  headingOrder: ["auditCheckHeadingOrder", "Heading hierarchy skipped"],
  imageCls: ["auditCheckImageCls", "Image missing width/height (CLS)"],
  alt: ["auditCheckAlt", "Missing image alt"],
  name: ["auditCheckName", "Button missing aria-label"],
  targetSize: ["auditCheckTargetSize", "Undersized touch target"],
  overflow: ["auditCheckOverflow", "Horizontal overflow"],
  textClipping: ["auditCheckClipping", "Text clipped (WCAG 1.4.4 / 1.4.12)"],
};

function waitFrames(count = 2) {
  return new Promise((resolve) => {
    let left = Math.max(1, count);
    const tick = () => {
      left -= 1;
      if (left <= 0) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

function activeViewportBounds(explicitWidth) {
  const docEl = document.documentElement;
  const docRect = docEl.getBoundingClientRect();
  if (Number.isFinite(explicitWidth) && explicitWidth > 0) {
    const left = Math.round(docRect.left);
    return { left, right: left + explicitWidth, width: explicitWidth };
  }
  const width = Math.round(window.innerWidth || docRect.width || 0);
  return { left: 0, right: width, width };
}

function createAuditDrawer(root, { store, t, actions }) {
  let drawerEl = null;
  let cancelToken = 0;
  let activeAbortController = null;
  let rescanRaf = 0;
  let activeBatchRestore = null;
  let scanStats = { scanned: 0, total: 0, found: 0 };
  let scanUi = {
    mounted: false,
    fillEl: null,
    progressTextEl: null,
    phaseEl: null,
    metaEl: null,
  };

  function resetScanUiRefs() {
    scanUi = {
      mounted: false,
      fillEl: null,
      progressTextEl: null,
      phaseEl: null,
      metaEl: null,
    };
  }

  function formatScanMeta() {
    if (!scanStats.total) return "";
    return `${scanStats.scanned.toLocaleString()} / ${scanStats.total.toLocaleString()} DOM`;
  }

  function updateScanningProgressUi(state) {
    if (!drawerEl || !scanUi.mounted) return false;
    const pct = Math.max(0, Math.min(100, Number(state.auditProgress) || 0));
    if (scanUi.fillEl) {
      scanUi.fillEl.style.width = `${pct}%`;
    }
    if (scanUi.progressTextEl) {
      scanUi.progressTextEl.textContent = t("auditScanningProgress", "Scanning DOM… {p}%", { p: pct });
    }
    if (scanUi.phaseEl) {
      const phaseText = state.auditPhase || "";
      scanUi.phaseEl.textContent = phaseText;
      scanUi.phaseEl.style.display = phaseText ? "" : "none";
    }
    if (scanUi.metaEl) {
      const metaText = formatScanMeta();
      scanUi.metaEl.textContent = metaText;
      scanUi.metaEl.style.display = metaText ? "" : "none";
    }
    return true;
  }

  function restoreBatchViewport() {
    if (typeof activeBatchRestore === "function") {
      const fn = activeBatchRestore;
      activeBatchRestore = null;
      try {
        fn();
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  function stopScan() {
    cancelToken += 1;
    if (activeAbortController) {
      try {
        activeAbortController.abort();
      } catch {
        // Ignore abort errors
      }
      activeAbortController = null;
    }
    if (rescanRaf) {
      cancelAnimationFrame(rescanRaf);
      rescanRaf = 0;
    }
    restoreBatchViewport();
    if (store.getState().auditScanning) {
      store.setState({ auditScanning: false, auditPhase: "" });
    }
  }

  function close() {
    stopScan();
    resetScanUiRefs();
    if (drawerEl) {
      drawerEl.remove();
      drawerEl = null;
    }
  }

  function formatFinding(row, node, extra = {}) {
    const titleMeta = CHECK_TITLE_KEYS[row.check];
    const element = row.element || node || null;
    const label = row.label || (element ? quickLabel(element) : "");
    const selector = row.selector || (element ? cssPath(element) : "");
    let detail = "";
    if (row.fix) {
      if (row.check === "targetSize") {
        detail = t("auditFixTargetSummary", "Resize target {before} → ≥{after}", { before: row.fix.before, after: row.fix.after });
      } else if (row.check === "overflow") {
        detail = t("auditFixOverflowSummary", "Constrain {excess} overflow ({after})", { excess: row.value || row.fix.before, after: row.fix.after });
      } else {
        detail = row.fix.summary || t("auditFixPropSummary", "Fix {prop}: {before} → {after}", { prop: row.fix.prop, before: row.fix.before, after: row.fix.after });
      }
    } else {
      detail = t("auditMeasured", "Measured {val}", { val: row.value });
    }

    return {
      ...row,
      ...extra,
      element,
      label,
      selector,
      title: titleMeta ? t(titleMeta[0], titleMeta[1]) : row.check,
      detail,
    };
  }

  async function scanPassAsync({ token, signal, viewportBounds, progressStart = 0, progressEnd = 100, focusIndex }) {
    const rawNodes = document.body ? document.body.querySelectorAll("*") : [];
    const total = Math.max(1, rawNodes.length);
    const collected = [];
    const headingEntries = [];

    // Per-pass WeakMap caches turn repeated ancestor walks & style/rect reads into O(1) lookups
    const styleCache = new WeakMap();
    const rectCache = new WeakMap();
    const bgCache = new WeakMap();
    const overflowContainCache = new WeakMap();

    const cachedGetStyle = (el) => {
      let cs = styleCache.get(el);
      if (cs === undefined) {
        cs = getComputedStyle(el);
        styleCache.set(el, cs);
      }
      return cs;
    };

    const cachedGetRect = (el) => {
      let rect = rectCache.get(el);
      if (rect === undefined) {
        rect = el.getBoundingClientRect();
        rectCache.set(el, rect);
      }
      return rect;
    };

    let lastProgress = progressStart;
    let lastProgressTs = -Infinity;
    scanStats = { scanned: 0, total: rawNodes.length, found: 0 };

    const result = await runTimeSliced({
      items: rawNodes,
      total: rawNodes.length,
      priority: "user-visible",
      budgetMs: INTERACTIVE_SLICE_BUDGET_MS,
      frameBudgetMs: INTERACTIVE_FRAME_BUDGET_MS,
      minItemsPerSlice: 8,
      checkInterval: 16,
      signal,
      shouldContinue: () => token === cancelToken,
      processItem: (node) => {
        if (!node || node.nodeType !== 1 || isOverlayNode(node)) return;
        const tag = node.tagName.toLowerCase();
        if (NON_VISUAL_AUDIT_TAGS.has(tag)) return;

        const rect = cachedGetRect(node);
        if (rect.width === 0 && rect.height === 0) return;

        // Collect visible headings incrementally in document order (avoids upfront O(N) pass)
        if ((tag.length === 2 && tag[0] === "h" && tag[1] >= "1" && tag[1] <= "6") || node.getAttribute("role") === "heading") {
          const entry = extractHeadingEntry(node, { rect, quickLabel, cssPath });
          if (entry) headingEntries.push(entry);
        }

        const cs = cachedGetStyle(node);
        const contained = isOverflowContainedByAncestor(node, viewportBounds, cachedGetStyle, {
          getRect: cachedGetRect,
          cache: overflowContainCache,
        });

        // 1. Existing WCAG contrast, alt, accessible name, target size, viewport overflow, text clipping
        const rows = auditElement(node, {
          viewportBounds,
          viewportWidth: viewportBounds.width,
          overflowContained: contained,
          computedStyle: cs,
          rect,
          getStyle: cachedGetStyle,
          bgCache,
        });
        for (const r of rows) {
          if (r.status === "pass") continue;
          const extra =
            r.check === "overflow"
              ? {
                  _overflowMeta: {
                    minWidthPx: parseFloat(cs.minWidth) || 0,
                    explicitWidthPx: node.style?.width ? parseFloat(cs.width) || 0 : 0,
                    nowrap: cs.whiteSpace === "nowrap" || cs.whiteSpace === "pre",
                    replacedMedia: /^(img|video|canvas|iframe|table|pre|svg)$/.test(tag),
                    rectWidth: Math.round(rect.width),
                    scrollWidth: Math.round(node.scrollWidth || 0),
                    clientWidth: Math.round(node.clientWidth || 0),
                  },
                }
              : {};
          collected.push(formatFinding(r, node, extra));
        }

        // 2. Broken focus order (positive tabindex > 0)
        if (node.hasAttribute("tabindex")) {
          const fo = auditFocusOrderDescriptor({
            tag,
            hasHref: node.hasAttribute("href"),
            inputType: node.getAttribute("type") || "",
            hasTabIndex: true,
            tabIndexAttr: node.getAttribute("tabindex"),
          });
          if (fo) collected.push(formatFinding(fo, node));
        }

        // 3. Missing :focus-visible indicator
        const fv = auditFocusVisibleElement(node, focusIndex, cs);
        if (fv) collected.push(formatFinding(fv, node));

        // 4. Images without explicit width/height dimensions (CLS)
        if (tag === "img") {
          const clsFinding = auditImageClsDescriptor({
            hasWidthAttr: node.hasAttribute("width"),
            hasHeightAttr: node.hasAttribute("height"),
            widthAttr: node.getAttribute("width"),
            heightAttr: node.getAttribute("height"),
            cssAspectRatio: cs.aspectRatio,
            naturalWidth: node.naturalWidth,
            naturalHeight: node.naturalHeight,
            renderedWidth: rect.width,
            renderedHeight: rect.height,
            position: cs.position,
          });
          if (clsFinding) collected.push(formatFinding(clsFinding, node));
        }
      },
      onSlice: ({ processed, now }) => {
        if (token !== cancelToken) return;
        scanStats = { scanned: processed, total: rawNodes.length, found: collected.length };
        const ratio = processed / total;
        const progress = Math.min(progressEnd, Math.round(progressStart + ratio * (progressEnd - progressStart)));
        if (now - lastProgressTs >= 48 || processed >= rawNodes.length) {
          lastProgressTs = now;
          if (progress !== lastProgress) {
            lastProgress = progress;
            store.setState({ auditProgress: progress });
          } else {
            updateScanningProgressUi(store.getState());
          }
        }
      },
    });

    if (result.cancelled || token !== cancelToken) return null;

    // Evaluate document-order heading hierarchy collected during the incremental pass
    const headingFindings = auditHeadingHierarchy(headingEntries).map((hf) => formatFinding(hf, hf.element));

    const rawOverflow = collected.filter((f) => f.check === "overflow");
    const nonOverflow = collected.filter((f) => f.check !== "overflow");
    const prunedOverflow = pruneCascadeOverflowFindings(rawOverflow, viewportBounds.width).map((f) => {
      const cleaned = { ...f };
      delete cleaned._overflowMeta;
      return cleaned;
    });
    return [...headingFindings, ...nonOverflow, ...prunedOverflow];
  }

  async function runScan() {
    stopScan();
    const token = ++cancelToken;
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    activeAbortController = controller;
    const signal = controller ? controller.signal : null;
    const activeVp = store.getState().viewportWidth;
    const viewportBounds = activeViewportBounds(activeVp);

    scanStats = { scanned: 0, total: 0, found: 0 };
    store.setState({
      auditMode: "single",
      auditBpFilter: "all",
      auditBatchCounts: null,
      auditPhase: "",
      auditScanning: true,
      auditProgress: 0,
      auditFindings: [],
    });

    const focusIndex = buildFocusStyleIndex(document);
    if (token !== cancelToken) return;

    const collected = await scanPassAsync({
      token,
      signal,
      viewportBounds,
      progressStart: 0,
      progressEnd: 100,
      focusIndex,
    });
    if (token !== cancelToken || !collected) return;
    if (activeAbortController === controller) activeAbortController = null;

    store.setState({
      auditScanning: false,
      auditProgress: 100,
      auditPhase: "",
      auditFindings: collected,
    });
  }

  async function runBatchScan() {
    stopScan();
    const token = ++cancelToken;
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    activeAbortController = controller;
    const signal = controller ? controller.signal : null;
    const docEl = document.documentElement;
    const saved = {
      width: docEl.style.width,
      maxWidth: docEl.style.maxWidth,
      marginInline: docEl.style.marginInline,
      boxShadow: docEl.style.boxShadow,
      scrollX: window.scrollX || 0,
      scrollY: window.scrollY || 0,
    };

    let overrideStyleEl = null;
    const removeOverrideStyle = () => {
      if (overrideStyleEl && overrideStyleEl.parentNode) {
        overrideStyleEl.parentNode.removeChild(overrideStyleEl);
      }
      overrideStyleEl = null;
    };

    activeBatchRestore = () => {
      removeOverrideStyle();
      docEl.style.width = saved.width;
      docEl.style.maxWidth = saved.maxWidth;
      docEl.style.marginInline = saved.marginInline;
      docEl.style.boxShadow = saved.boxShadow;
      window.scrollTo(saved.scrollX, saved.scrollY);
    };

    scanStats = { scanned: 0, total: 0, found: 0 };
    store.setState({
      auditMode: "batch",
      auditBpFilter: "all",
      auditBatchCounts: null,
      auditScanning: true,
      auditProgress: 0,
      auditFindings: [],
      auditPhase: t("auditBatchPhaseMobile", "Scanning Mobile (390px)…"),
    });

    try {
      await yieldToFrame({ signal });
      if (token !== cancelToken) return;

      const focusIndex = buildFocusStyleIndex(document);
      const mobileVp = BATCH_VIEWPORTS[0];
      const desktopVp = BATCH_VIEWPORTS[1];

      // Pass 1: Mobile 390px
      const mobileMediaCss = buildBatchMediaOverrideCss(document, mobileVp.width);
      if (mobileMediaCss) {
        overrideStyleEl = document.createElement("style");
        overrideStyleEl.setAttribute("data-rl-batch-vp", String(mobileVp.width));
        overrideStyleEl.textContent = mobileMediaCss;
        (document.head || document.documentElement).appendChild(overrideStyleEl);
      }
      docEl.style.width = `${mobileVp.width}px`;
      docEl.style.maxWidth = `${mobileVp.width}px`;
      docEl.style.marginInline = "auto";
      docEl.style.boxShadow = "none";

      await waitFrames(2);
      if (token !== cancelToken) return;

      const mobileBounds = activeViewportBounds(mobileVp.width);
      const mobileFindings = await scanPassAsync({
        token,
        signal,
        viewportBounds: mobileBounds,
        progressStart: 0,
        progressEnd: 50,
        focusIndex,
      });
      if (token !== cancelToken || !mobileFindings) return;

      // Pass 2: Desktop 1440px
      removeOverrideStyle();
      store.setState({
        auditProgress: 52,
        auditPhase: t("auditBatchPhaseDesktop", "Scanning Desktop (1440px)…"),
      });

      const naturalWidth = Math.round(window.innerWidth || desktopVp.width);
      if (naturalWidth >= 1280) {
        docEl.style.width = "";
        docEl.style.maxWidth = "";
        docEl.style.marginInline = "";
        docEl.style.boxShadow = "";
      } else {
        docEl.style.width = `${desktopVp.width}px`;
        docEl.style.maxWidth = `${desktopVp.width}px`;
        docEl.style.marginInline = "0";
        docEl.style.boxShadow = "none";
      }

      await waitFrames(2);
      if (token !== cancelToken) return;

      const desktopTargetWidth = naturalWidth >= 1280 ? naturalWidth : desktopVp.width;
      const desktopBounds = activeViewportBounds(desktopTargetWidth);
      const desktopFindings = await scanPassAsync({
        token,
        signal,
        viewportBounds: desktopBounds,
        progressStart: 52,
        progressEnd: 100,
        focusIndex,
      });
      if (token !== cancelToken || !desktopFindings) return;

      const merged = mergeBatchAuditFindings(mobileFindings, desktopFindings);
      restoreBatchViewport();
      await waitFrames(1);
      if (token !== cancelToken) return;

      if (activeAbortController === controller) activeAbortController = null;
      store.setState({
        auditScanning: false,
        auditProgress: 100,
        auditPhase: "",
        auditMode: "batch",
        auditBatchCounts: merged.counts,
        auditFindings: merged.findings,
      });
    } finally {
      if (activeAbortController === controller) activeAbortController = null;
      restoreBatchViewport();
    }
  }

  function triggerActiveRescan() {
    if (store.getState().auditMode === "batch") {
      void runBatchScan();
    } else {
      void runScan();
    }
  }

  function renderFindingCard(item, isBatch) {
    const severityColor = item.status === "fail" ? "var(--rl-ink)" : "var(--rl-amber)";
    const swatchPair =
      item.check === "contrast" && item.fix
        ? el("span", { class: "rl-swatch-pair", "aria-hidden": "true" }, [
            el("span", { class: "rl-swatch-dot", style: { background: item.fix.before } }),
            el("span", { class: "rl-swatch-arrow", text: "→" }),
            el("span", { class: "rl-swatch-dot", style: { background: item.fix.after } }),
          ])
        : null;

    const bpTag = isBatch && item.bpScope
      ? el("span", {
          class: `rl-bp-tag is-${item.bpScope}`,
          text: item.bpScope === "mobile" ? "390px" : item.bpScope === "desktop" ? "1440px" : "390 + 1440",
        })
      : null;

    const isMobileOnly = isBatch && item.bpScope === "mobile";

    return el(
      "div",
      {
        class: "rl-list-item",
        onMouseenter: () => item.element && actions.highlightElement(item.element),
        onMouseleave: () => actions.clearHighlight(),
      },
      [
        el("div", { class: "rl-list-top rl-audit-card-top" }, [
          el("div", { class: "rl-audit-title-row" }, [
            el("span", { style: { fontWeight: "600", color: severityColor, fontSize: "12px" }, text: item.title }),
            bpTag,
          ]),
          el("span", { class: "rl-mono", style: { fontSize: "11px", color: "var(--rl-text-dim)", flexShrink: "0" }, text: item.value || "" }),
        ]),
        el("div", {
          class: "rl-mono rl-list-selector",
          title: item.selector || item.label || "",
          text: item.label || item.selector || "",
        }),
        el("div", { class: "rl-list-text rl-audit-detail" }, [
          swatchPair,
          el("span", { text: item.detail || "" }),
        ]),
        el("div", { class: "rl-list-foot" }, [
          el("div", { class: "rl-audit-foot-left" }, [
            el("button", {
              class: "rl-btn is-sm",
              type: "button",
              text: t("jump", "Jump"),
              onClick: () => {
                if (item.element) {
                  item.element.scrollIntoView({ behavior: "smooth", block: "center" });
                  actions.pulseElement(item.element);
                }
              },
            }),
            isMobileOnly
              ? el("button", {
                  class: "rl-btn is-sm",
                  type: "button",
                  text: t("auditPreviewMobile", "Preview 390px"),
                  onClick: () => {
                    actions.setViewport(390);
                    requestAnimationFrame(() => {
                      if (item.element) {
                        item.element.scrollIntoView({ behavior: "smooth", block: "center" });
                        actions.pulseElement(item.element);
                      }
                    });
                  },
                })
              : null,
          ]),
          item.fix
            ? el("button", {
                class: "rl-btn is-primary is-sm",
                type: "button",
                text: t("fixAndPin", "Fix & Pin"),
                onClick: () => {
                  actions.commitAuditFix(item.element, item);
                  if (rescanRaf) cancelAnimationFrame(rescanRaf);
                  rescanRaf = requestAnimationFrame(() => {
                    rescanRaf = 0;
                    if (!drawerEl) return;
                    triggerActiveRescan();
                  });
                },
              })
            : null,
        ]),
      ]
    );
  }

  function render() {
    const state = store.getState();
    if (state.mode !== "audit" || state.minimized) {
      close();
      return;
    }

    if (!drawerEl) {
      drawerEl = el("aside", { class: "rl-drawer", role: "region", "aria-label": t("auditTitle", "A11y & Overflow Audit") });
      root.appendChild(drawerEl);
    }

    clear(drawerEl);

    const allFindings = state.auditFindings || [];
    const isBatch = state.auditMode === "batch";
    const bpFilter = state.auditBpFilter || "all";

    const bpFiltered = isBatch && bpFilter !== "all"
      ? allFindings.filter((f) =>
          bpFilter === "mobile"
            ? f.bpScope === "mobile" || f.bpScope === "both"
            : bpFilter === "desktop"
            ? f.bpScope === "desktop" || f.bpScope === "both"
            : f.bpScope === "both"
        )
      : allFindings;

    const groupedArr = groupAuditFindings(bpFiltered);
    const byCheck = Object.fromEntries(groupedArr.map((g) => [g.check, g.items]));
    const filter = state.auditFilter || "all";

    const focusItems = [...(byCheck.focusOrder || []), ...(byCheck.focusVisible || [])];
    const headingItems = byCheck.headingOrder || [];
    const mediaItems = [...(byCheck.imageCls || []), ...(byCheck.alt || [])];
    const nameItems = byCheck.name || [];
    const targetItems = byCheck.targetSize || [];
    const overflowItems = [...(byCheck.overflow || []), ...(byCheck.textClipping || [])];

    const categoryMap = {
      all: bpFiltered,
      contrast: byCheck.contrast || [],
      focus: focusItems,
      headingOrder: headingItems,
      media: mediaItems,
      name: nameItems,
      targetSize: targetItems,
      overflow: overflowItems,
    };
    const visible = categoryMap[filter] || bpFiltered;

    const head = el("div", { class: "rl-drawer-head" }, [
      el("div", { class: "rl-drawer-title" }, [
        svgIcon("audit", 16),
        el("span", { text: t("auditTitle", "A11y & Overflow Audit") }),
      ]),
      el("div", { class: "rl-pop-actions" }, [
        state.auditScanning
          ? el("button", {
              class: "rl-btn is-sm",
              type: "button",
              text: t("cancel", "Cancel"),
              onClick: stopScan,
            })
          : el("button", {
              class: `rl-btn is-sm${isBatch ? " is-primary" : ""}`,
              type: "button",
              title: t("auditBatchTitle", "Scan Mobile (390px) and Desktop (1440px) together"),
              text: t("auditBatchBtn", "390 + 1440"),
              onClick: runBatchScan,
            }),
        !state.auditScanning
          ? el("button", {
              class: "rl-btn is-sm",
              type: "button",
              text: t("rescan", "Rescan"),
              onClick: runScan,
            })
          : null,
        el("button", {
          class: "rl-icon-btn",
          type: "button",
          title: t("close", "Close"),
          onClick: () => actions.exitMode(),
        }, [svgIcon("close", 15)]),
      ]),
    ]);

    resetScanUiRefs();
    let progressBar = null;
    if (state.auditScanning) {
      const fillEl = el("div", { class: "rl-progress-fill", style: { width: `${state.auditProgress}%` } });
      scanUi.fillEl = fillEl;
      progressBar = el("div", { class: "rl-progress-bar" }, [fillEl]);
    }

    const counts = state.auditBatchCounts;
    const bpBar =
      isBatch && counts && !state.auditScanning
        ? el("div", { class: "rl-audit-bp-bar", role: "group", "aria-label": t("auditBatchGroupLabel", "Viewport Breakpoints") }, [
            bpPill("all", t("all", "All"), counts.total, bpFilter),
            bpPill("mobile", "390px", counts.mobileTotal, bpFilter, counts.mobileOnly),
            bpPill("desktop", "1440px", counts.desktopTotal, bpFilter, counts.desktopOnly),
            bpPill("both", t("auditBpBoth", "Both"), counts.both, bpFilter),
          ])
        : null;

    const tabs = el("div", { class: "rl-drawer-tabs", role: "tablist" }, [
      catTab("all", t("all", "All"), bpFiltered.length, filter),
      catTab("contrast", t("a11yAuditGroupContrast", "Contrast"), (byCheck.contrast || []).length, filter),
      catTab("focus", t("auditTabFocus", "Focus"), focusItems.length, filter),
      catTab("headingOrder", t("auditTabHeadings", "Headings"), headingItems.length, filter),
      catTab("media", t("auditTabMedia", "CLS / Alt"), mediaItems.length, filter),
      catTab("name", t("auditTabNames", "Names"), nameItems.length, filter),
      catTab("targetSize", t("auditTabTarget", "Target"), targetItems.length, filter),
      catTab("overflow", t("auditTabOverflow", "Overflow"), overflowItems.length, filter),
    ]);

    const body = el("div", { class: "rl-drawer-body" });

    if (state.auditScanning) {
      const phaseEl = el("div", {
        class: "rl-audit-phase",
        text: state.auditPhase || "",
        style: { display: state.auditPhase ? "" : "none" },
      });
      const progressTextEl = el("div", {
        class: "rl-mono",
        text: t("auditScanningProgress", "Scanning DOM… {p}%", { p: state.auditProgress }),
      });
      const metaText = formatScanMeta();
      const metaEl = el("div", {
        class: "rl-mono",
        style: { fontSize: "11px", color: "var(--rl-text-dim)", display: metaText ? "" : "none" },
        text: metaText,
      });
      scanUi.phaseEl = phaseEl;
      scanUi.progressTextEl = progressTextEl;
      scanUi.metaEl = metaEl;
      scanUi.mounted = true;
      body.appendChild(el("div", { class: "rl-empty-state" }, [phaseEl, progressTextEl, metaEl]));
    } else if (!visible.length) {
      body.appendChild(
        el("div", { class: "rl-empty-state" }, [
          svgIcon("check", 22),
          el("div", { style: { fontWeight: "600", color: "var(--rl-text)" }, text: t("auditClean", "No issues in this category") }),
          el("div", { style: { fontSize: "12px" }, text: t("auditCleanHint", "All scanned elements passed this check.") }),
        ])
      );
    } else if (isBatch) {
      const mobileOnly = visible.filter((f) => f.bpScope === "mobile");
      const desktopOnly = visible.filter((f) => f.bpScope === "desktop");
      const bothBp = visible.filter((f) => f.bpScope === "both");

      const sections = [
        {
          id: "mobile",
          label: t("auditGroupMobile", "Mobile · 390px only"),
          items: mobileOnly,
          previewWidth: 390,
        },
        {
          id: "desktop",
          label: t("auditGroupDesktop", "Desktop · 1440px only"),
          items: desktopOnly,
          previewWidth: null,
        },
        {
          id: "both",
          label: t("auditGroupBoth", "Both · 390px & 1440px"),
          items: bothBp,
          previewWidth: null,
        },
      ];

      for (const sec of sections) {
        if (!sec.items.length) continue;
        body.appendChild(
          el("div", { class: `rl-audit-group-head is-${sec.id}` }, [
            el("div", { class: "rl-audit-group-title" }, [
              el("span", { text: sec.label }),
              el("span", { class: "rl-tab-count", text: String(sec.items.length) }),
            ]),
            sec.previewWidth
              ? el("button", {
                  class: "rl-audit-group-act",
                  type: "button",
                  text: store.getState().viewportWidth === 390
                    ? t("auditResetViewport", "Reset 1440px")
                    : t("auditPreviewMobile", "Preview 390px"),
                  onClick: () => {
                    if (store.getState().viewportWidth === 390) actions.setViewport(null);
                    else actions.setViewport(390);
                    render();
                  },
                })
              : null,
          ])
        );
        for (const item of sec.items) {
          body.appendChild(renderFindingCard(item, true));
        }
      }
    } else {
      for (const item of visible) {
        body.appendChild(renderFindingCard(item, false));
      }
    }

    drawerEl.appendChild(head);
    if (progressBar) drawerEl.appendChild(progressBar);
    if (bpBar) drawerEl.appendChild(bpBar);
    drawerEl.appendChild(tabs);
    drawerEl.appendChild(body);
  }

  function bpPill(id, label, count, current, uniqueCount) {
    const suffix = uniqueCount > 0 ? `${count} (${uniqueCount}!)` : String(count);
    return el(
      "button",
      {
        class: `rl-audit-bp-btn${current === id ? " is-active" : ""}`,
        type: "button",
        "aria-pressed": current === id ? "true" : "false",
        onClick: () => store.setState({ auditBpFilter: id }),
      },
      [
        el("span", { text: label }),
        el("span", { class: "rl-tab-count", text: suffix }),
      ]
    );
  }

  function catTab(id, label, count, current) {
    return el("button", {
      class: `rl-filter-tab${current === id ? " is-active" : ""}`,
      type: "button",
      role: "tab",
      "aria-selected": current === id ? "true" : "false",
      onClick: () => store.setState({ auditFilter: id }),
    }, [
      el("span", { text: label }),
      el("span", { class: "rl-tab-count", text: String(count) }),
    ]);
  }

  const unsub = store.subscribe((st, changed) => {
    if (changed.includes("mode") && st.mode === "audit") {
      render();
      runScan();
      return;
    }
    // Fast-path in-place update during incremental scanning so the Cancel button & header are never torn down
    if (
      st.mode === "audit" &&
      !st.minimized &&
      st.auditScanning &&
      scanUi.mounted &&
      changed.every((k) => k === "auditProgress" || k === "auditPhase")
    ) {
      if (updateScanningProgressUi(st)) return;
    }
    if (
      changed.some((k) =>
        [
          "mode",
          "minimized",
          "settings",
          "auditScanning",
          "auditProgress",
          "auditFindings",
          "auditFilter",
          "auditMode",
          "auditBpFilter",
          "auditBatchCounts",
          "auditPhase",
          "viewportWidth",
        ].includes(k)
      )
    ) {
      render();
    }
  });

  return {
    runScan,
    runBatchScan,
    render,
    close,
    destroy() {
      unsub();
      close();
    },
  };
}

  exports.createAuditDrawer = createAuditDrawer;
  };

  const __rt = globalThis.__LR_RUNTIME__;
  if (__rt && typeof __rt.register === "function") {
    __rt.register("audit", __mods);
  } else {
    (globalThis.__LR_PENDING_CHUNKS__ = globalThis.__LR_PENDING_CHUNKS__ || []).push(["audit", __mods]);
  }
})();
