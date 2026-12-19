// SPDX-License-Identifier: MIT
// Extended A11y & Overflow Audit detectors (focus order, :focus-visible, heading hierarchy,
// image CLS dimensions, mobile 390px overflow) and Multi-Viewport Batch Audit engine.

export const BATCH_VIEWPORTS = Object.freeze([
  Object.freeze({ id: "mobile", width: 390, label: "Mobile · 390px" }),
  Object.freeze({ id: "desktop", width: 1440, label: "Desktop · 1440px" }),
]);

const NATIVELY_FOCUSABLE_TAGS = new Set(["button", "a", "input", "select", "textarea", "summary", "details"]);

export const NON_VISUAL_AUDIT_TAGS = new Set([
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

export function isNativelyFocusableDescriptor(desc) {
  if (!desc) return false;
  const tag = String(desc.tag || "").toLowerCase();
  if (tag === "a") return Boolean(desc.hasHref);
  if (tag === "input") return String(desc.inputType || "").toLowerCase() !== "hidden";
  return NATIVELY_FOCUSABLE_TAGS.has(tag);
}

/**
 * Pure detector for broken focus order via positive tabindex (WCAG 2.4.3).
 */
export function auditFocusOrderDescriptor(desc) {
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
export function analyzeCssRuleFocusEffect(selectorText, styleDecl) {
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
export function buildFocusStyleIndex(doc) {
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
export function auditFocusVisibleElement(el, focusIndex, cs) {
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
export function auditHeadingHierarchy(entries) {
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
export function extractHeadingEntry(node, helpers = {}) {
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
export function extractHeadingEntries(nodes, helpers = {}) {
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
export function auditImageClsDescriptor(desc) {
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
export function evaluateMediaQueryForWidth(conditionText, widthPx) {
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
export function buildBatchMediaOverrideCss(doc, targetWidthPx) {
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
export function isOverflowContainedByAncestor(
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
export function pruneCascadeOverflowFindings(overflowFindings = [], viewportWidth = 390) {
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
export function mergeBatchAuditFindings(mobileFindings = [], desktopFindings = []) {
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

/**
 * Surgically removes resolved finding(s) from the active audit list in place and
 * recomputes batch breakpoint counts when needed, avoiding destructive full-DOM rescans.
 */
export function reconcileAuditFindingsAfterFix(findings, resolvedItems, { isBatch = false } = {}) {
  const list = Array.isArray(findings) ? findings : [];
  const targets = Array.isArray(resolvedItems)
    ? resolvedItems.filter(Boolean)
    : resolvedItems
      ? [resolvedItems]
      : [];

  if (!list.length || !targets.length) {
    return {
      findings: list,
      removedCount: 0,
      batchCounts: isBatch ? computeBatchAuditCounts(list) : null,
    };
  }

  const isResolved = (candidate) => {
    if (!candidate) return false;
    for (const item of targets) {
      if (candidate === item) return true;
      if (candidate.check !== item.check) continue;
      if (item.element && candidate.element) {
        if (candidate.element === item.element) return true;
        continue;
      }
      if (item.selector && candidate.selector && candidate.selector === item.selector) {
        const itemProp = item.fix?.prop || "";
        const candProp = candidate.fix?.prop || "";
        if (!itemProp || !candProp || itemProp === candProp) return true;
      }
    }
    return false;
  };

  const remaining = list.filter((f) => !isResolved(f));
  return {
    findings: remaining,
    removedCount: list.length - remaining.length,
    batchCounts: isBatch ? computeBatchAuditCounts(remaining) : null,
  };
}

function computeBatchAuditCounts(findings) {
  let mobileOnly = 0;
  let desktopOnly = 0;
  let both = 0;
  for (const f of findings) {
    if (!f) continue;
    if (f.bpScope === "mobile") mobileOnly += 1;
    else if (f.bpScope === "desktop") desktopOnly += 1;
    else if (f.bpScope === "both") both += 1;
  }
  return {
    total: findings.length,
    mobileOnly,
    desktopOnly,
    both,
    mobileTotal: mobileOnly + both,
    desktopTotal: desktopOnly + both,
  };
}

// ---------------------------------------------------------------------------
// Extended A11y Detectors: Unlabeled Inputs, Empty Links, Duplicate IDs, ARIA
// ---------------------------------------------------------------------------

const NON_LABELED_INPUT_TYPES = new Set(["hidden", "submit", "button", "reset", "image"]);

function deriveControlSuggestion(desc, fallback) {
  const raw = String(
    desc.placeholder || desc.nameAttr || desc.id || desc.testId || desc.inputType || ""
  )
    .replace(/^qa-/, "")
    .replace(/[-_]+/g, " ")
    .trim();
  if (!raw) return fallback;
  return raw[0].toUpperCase() + raw.slice(1).slice(0, 48);
}

/**
 * Pure detector for <input>, <select>, and <textarea> lacking an associated <label> or ARIA label (WCAG 1.3.1 / 3.3.2).
 */
export function auditFormLabelDescriptor(desc) {
  if (!desc) return null;
  const tag = String(desc.tag || "").toLowerCase();
  if (tag !== "input" && tag !== "select" && tag !== "textarea") return null;
  if (tag === "input" && NON_LABELED_INPUT_TYPES.has(String(desc.inputType || "text").toLowerCase())) {
    return null;
  }
  if (desc.ariaHidden) return null;

  const hasLabel =
    Boolean(desc.hasWrappingLabel) ||
    Boolean(desc.hasForLabel) ||
    Boolean(String(desc.ariaLabel || "").trim()) ||
    Boolean(String(desc.ariaLabelledByText || "").trim()) ||
    Boolean(String(desc.title || "").trim());

  if (hasLabel) return null;

  const hasPlaceholder = Boolean(String(desc.placeholder || "").trim());
  const suggested = deriveControlSuggestion(desc, tag === "select" ? "Select option" : "Form field");
  const forHint = desc.id ? ` or <label for="${desc.id}">` : "";

  return {
    check: "inputLabel",
    status: "fail",
    value: hasPlaceholder ? "placeholder only" : "no <label>",
    fix: {
      check: "inputLabel",
      prop: "aria-label",
      before: hasPlaceholder ? `placeholder="${String(desc.placeholder).trim().slice(0, 32)}" (no <label>)` : "(missing <label>)",
      after: suggested,
      attr: { name: "aria-label", value: suggested },
      summary: `Add aria-label="${suggested}"${forHint}`,
    },
  };
}

/**
 * Pure detector for empty <a> links lacking accessible text, aria-label, title, or child img alt (WCAG 2.4.4).
 */
export function auditEmptyLinkDescriptor(desc) {
  if (!desc) return null;
  const tag = String(desc.tag || "").toLowerCase();
  if (tag !== "a") return null;
  if (desc.ariaHidden && Number(desc.tabIndex) < 0) return null;

  const hasName =
    Boolean(String(desc.text || "").trim()) ||
    Boolean(String(desc.ariaLabel || "").trim()) ||
    Boolean(String(desc.ariaLabelledByText || "").trim()) ||
    Boolean(String(desc.title || "").trim()) ||
    Boolean(String(desc.imgAlt || "").trim());

  if (hasName) return null;

  const href = String(desc.href || "").trim();
  let slug = "";
  if (href && !href.startsWith("javascript:")) {
    const clean = href.replace(/^https?:\/\/[^/]+/i, "").replace(/[?#].*$/, "");
    const seg = clean.split("/").filter(Boolean).pop() || (href.startsWith("#") ? href.slice(1) : "");
    slug = seg.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").trim();
  }
  const rawHint = String(desc.testId || desc.id || slug || "")
    .replace(/^qa-/, "")
    .replace(/[-_]+/g, " ")
    .trim();
  const suggested = rawHint ? `Open ${rawHint}` : "Open link";

  return {
    check: "emptyLink",
    status: "fail",
    value: "empty link",
    fix: {
      check: "emptyLink",
      prop: "aria-label",
      before: "<a> (empty)",
      after: suggested,
      attr: { name: "aria-label", value: suggested },
      summary: `Add aria-label="${suggested}" or visible link text`,
    },
  };
}

/**
 * Pure detector for duplicate id attributes in the DOM (breaks <label for>, aria-labelledby, and anchor targets).
 */
export function auditDuplicateIds(entries) {
  if (!Array.isArray(entries) || entries.length < 2) return [];
  const byId = new Map();
  for (const entry of entries) {
    if (!entry) continue;
    const id = String(entry.id || "").trim();
    if (!id) continue;
    if (!byId.has(id)) byId.set(id, []);
    byId.get(id).push(entry);
  }

  const usedIds = new Set(byId.keys());
  const findings = [];
  for (const [id, list] of byId.entries()) {
    if (list.length < 2) continue;
    for (let i = 1; i < list.length; i += 1) {
      const item = list[i];
      let suffix = i + 1;
      while (usedIds.has(`${id}-${suffix}`)) suffix += 1;
      const nextId = `${id}-${suffix}`;
      usedIds.add(nextId);
      findings.push({
        check: "duplicateId",
        status: "fail",
        value: `#${id} (×${list.length})`,
        duplicateId: id,
        duplicateCount: list.length,
        element: item.element || null,
        label: item.label || `#${id}`,
        selector: item.selector || `#${id}`,
        fix: {
          check: "duplicateId",
          prop: "id",
          before: `id="${id}" (duplicate ×${list.length})`,
          after: nextId,
          attr: { name: "id", value: nextId },
          summary: `Duplicate id="${id}": rename to unique id="${nextId}"`,
        },
      });
    }
  }
  return findings;
}

const VALID_ARIA_ROLES = new Set(
  (
    "alert alertdialog application article banner blockquote button caption cell checkbox code columnheader combobox complementary contentinfo definition deletion dialog directory document emphasis feed figure form generic grid gridcell group heading img insertion link list listbox listitem log main marquee math menu menubar menuitem menuitemcheckbox menuitemradio meter navigation none note option paragraph presentation progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton status strong subscript superscript switch tab table tablist tabpanel term textbox time timer toolbar tooltip tree treegrid treeitem"
  ).split(" ")
);

const ABSTRACT_ARIA_ROLES = new Set(
  "command composite input landmark range roletype section sectionhead select structure widget window".split(" ")
);

const VALID_ARIA_ATTRS = new Set(
  (
    "aria-activedescendant aria-atomic aria-autocomplete aria-braillelabel aria-brailleroledescription aria-busy aria-checked aria-colcount aria-colindex aria-colindextext aria-colspan aria-controls aria-current aria-describedby aria-description aria-details aria-disabled aria-dropeffect aria-errormessage aria-expanded aria-flowto aria-grabbed aria-haspopup aria-hidden aria-invalid aria-keyshortcuts aria-label aria-labelledby aria-level aria-live aria-modal aria-multiline aria-multiselectable aria-orientation aria-owns aria-placeholder aria-posinset aria-pressed aria-readonly aria-relevant aria-required aria-roledescription aria-rowcount aria-rowindex aria-rowindextext aria-rowspan aria-selected aria-setsize aria-sort aria-valuemax aria-valuemin aria-valuenow aria-valuetext"
  ).split(" ")
);

const ARIA_TYPO_MAP = Object.freeze({
  "aria-labeledby": "aria-labelledby",
  "aria-lable": "aria-label",
  "aria-labe": "aria-label",
  "aria-described-by": "aria-describedby",
  "aria-labelled-by": "aria-labelledby",
  "aria-roledesc": "aria-roledescription",
  "aria-hiden": "aria-hidden",
  "aria-expaned": "aria-expanded",
  "aria-requried": "aria-required",
});

const ARIA_ENUM_VALUES = Object.freeze({
  "aria-atomic": new Set(["true", "false"]),
  "aria-busy": new Set(["true", "false"]),
  "aria-disabled": new Set(["true", "false"]),
  "aria-hidden": new Set(["true", "false"]),
  "aria-modal": new Set(["true", "false"]),
  "aria-multiline": new Set(["true", "false"]),
  "aria-multiselectable": new Set(["true", "false"]),
  "aria-readonly": new Set(["true", "false"]),
  "aria-required": new Set(["true", "false"]),
  "aria-expanded": new Set(["true", "false", "undefined"]),
  "aria-selected": new Set(["true", "false", "undefined"]),
  "aria-checked": new Set(["true", "false", "mixed", "undefined"]),
  "aria-pressed": new Set(["true", "false", "mixed", "undefined"]),
  "aria-live": new Set(["off", "polite", "assertive"]),
  "aria-orientation": new Set(["horizontal", "vertical", "undefined"]),
  "aria-autocomplete": new Set(["inline", "list", "both", "none"]),
  "aria-haspopup": new Set(["true", "false", "menu", "listbox", "tree", "grid", "dialog"]),
  "aria-invalid": new Set(["true", "false", "grammar", "spelling"]),
  "aria-current": new Set(["page", "step", "location", "date", "time", "true", "false"]),
  "aria-sort": new Set(["ascending", "descending", "none", "other"]),
});

/**
 * Pure detector for invalid/abstract ARIA roles, misspelled/unknown aria-* attributes,
 * and invalid enumerated ARIA attribute values (WCAG 4.1.2).
 */
export function auditAriaDescriptor(desc) {
  if (!desc) return null;

  // 1. Validate role attribute (space-separated fallback list)
  const rawRole = String(desc.role || "").trim();
  if (rawRole) {
    const tokens = rawRole.toLowerCase().split(/\s+/).filter(Boolean);
    const invalidTokens = tokens.filter((tok) => !VALID_ARIA_ROLES.has(tok));
    if (invalidTokens.length > 0) {
      const bad = invalidTokens[0];
      const isAbstract = ABSTRACT_ARIA_ROLES.has(bad);
      return {
        check: "ariaInvalid",
        status: "fail",
        value: `role="${bad}"`,
        fix: {
          check: "ariaInvalid",
          prop: "role",
          before: `role="${rawRole}"`,
          after: "(removed)",
          removeAttr: "role",
          summary: isAbstract
            ? `Abstract ARIA role="${bad}" cannot be used directly — remove or use a concrete role`
            : `Invalid ARIA role="${bad}" — remove or replace with a valid WAI-ARIA role`,
        },
      };
    }
  }

  // 2. Validate aria-* attributes & token values
  const ariaAttrs = Array.isArray(desc.ariaAttrs) ? desc.ariaAttrs : [];
  for (const pair of ariaAttrs) {
    if (!pair || !pair.name) continue;
    const name = String(pair.name).toLowerCase();
    const val = String(pair.value ?? "").trim();

    if (!VALID_ARIA_ATTRS.has(name)) {
      const suggestion = ARIA_TYPO_MAP[name] || "";
      return {
        check: "ariaInvalid",
        status: "fail",
        value: name,
        fix: suggestion
          ? {
              check: "ariaInvalid",
              prop: suggestion,
              before: `${name}="${val}"`,
              after: `${suggestion}="${val}"`,
              removeAttr: name,
              attr: { name: suggestion, value: val },
              summary: `Unknown attribute "${name}" — rename to "${suggestion}"`,
            }
          : {
              check: "ariaInvalid",
              prop: name,
              before: `${name}="${val}"`,
              after: "(removed)",
              removeAttr: name,
              summary: `Unknown ARIA attribute "${name}" — remove invalid attribute`,
            },
      };
    }

    const allowedVals = ARIA_ENUM_VALUES[name];
    if (allowedVals) {
      const normVal = val.toLowerCase();
      if (!normVal || !allowedVals.has(normVal)) {
        const fallbackVal = allowedVals.has("false") ? "false" : Array.from(allowedVals)[0];
        return {
          check: "ariaInvalid",
          status: "fail",
          value: `${name}="${val || "(empty)"}"`,
          fix: {
            check: "ariaInvalid",
            prop: name,
            before: `${name}="${val}"`,
            after: fallbackVal,
            attr: { name, value: fallbackVal },
            summary: `Invalid ${name}="${val}" (allowed: ${Array.from(allowedVals).slice(0, 4).join("|")})`,
          },
        };
      }
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Safe Batch Auto-Fix Selection (Contrast + Image CLS Dimensions)
// ---------------------------------------------------------------------------

export const SAFE_AUTO_FIX_CHECKS = Object.freeze(["contrast", "imageCls"]);
const SAFE_AUTO_FIX_SET = new Set(SAFE_AUTO_FIX_CHECKS);

/**
 * Selects deduplicated, safe, non-destructive A11y findings (contrast + image CLS dimensions)
 * eligible for one-click batch auto-fix and grouped agent handoff.
 */
export function selectSafeAutoFixFindings(findings) {
  if (!Array.isArray(findings) || !findings.length) return [];
  const out = [];
  const seenElCheck = new Set();
  const seenKeyCheck = new Set();

  for (const item of findings) {
    if (!item || !SAFE_AUTO_FIX_SET.has(item.check) || !item.fix) continue;
    if (item.element && typeof item.element.isConnected === "boolean" && !item.element.isConnected) {
      continue;
    }
    if (item.element) {
      let bucket = null;
      for (const entry of seenElCheck) {
        if (entry.el === item.element && entry.check === item.check) {
          bucket = entry;
          break;
        }
      }
      if (bucket) continue;
      seenElCheck.add({ el: item.element, check: item.check });
    } else {
      const key = `${item.selector || item.label || ""}::${item.check}`;
      if (seenKeyCheck.has(key)) continue;
      seenKeyCheck.add(key);
    }
    out.push(item);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Visual Tab Order Sequence & Anomaly Graph Engine
// ---------------------------------------------------------------------------

/**
 * Pure HTML sequential focus navigation sorter & anomaly detector.
 * Orders positive tabindex (>0) ascending first, then tabindex=0 / native focusables in DOM order,
 * and flags positive-tabindex disruptions, sharp visual back-jumps, and modal focus escapes.
 */
export function computeTabOrderGraph(rawItems) {
  if (!Array.isArray(rawItems) || !rawItems.length) {
    return {
      nodes: [],
      edges: [],
      summary: { total: 0, positiveTabCount: 0, backJumpCount: 0, modalEscapeCount: 0, anomalies: 0 },
    };
  }

  const indexed = rawItems
    .filter((it) => it && it.rect && Number.isFinite(it.rect.left) && Number.isFinite(it.rect.top))
    .map((it, idx) => ({
      ...it,
      domIndex: Number.isFinite(it.domIndex) ? it.domIndex : idx,
      tabIndex: Number.isFinite(Number(it.tabIndex)) ? Math.floor(Number(it.tabIndex)) : 0,
    }))
    .filter((it) => it.tabIndex >= 0);

  indexed.sort((a, b) => {
    const aPos = a.tabIndex > 0;
    const bPos = b.tabIndex > 0;
    if (aPos && bPos) {
      if (a.tabIndex !== b.tabIndex) return a.tabIndex - b.tabIndex;
      return a.domIndex - b.domIndex;
    }
    if (aPos !== bPos) return aPos ? -1 : 1;
    return a.domIndex - b.domIndex;
  });

  const nodes = indexed.map((it, i) => {
    const r = it.rect;
    const w = Math.max(0, Number(r.width) || 0);
    const h = Math.max(0, Number(r.height) || 0);
    const positiveTab = it.tabIndex > 0;
    return {
      order: i + 1,
      element: it.element || null,
      selector: it.selector || it.label || it.tag || `stop-${i + 1}`,
      label: it.label || it.tag || `stop-${i + 1}`,
      tag: it.tag || "",
      tabIndex: it.tabIndex,
      domIndex: it.domIndex,
      inModal: Boolean(it.inModal),
      rect: { left: r.left, top: r.top, width: w, height: h },
      cx: r.left + w / 2,
      cy: r.top + h / 2,
      bx: r.left,
      by: r.top,
      anomaly: positiveTab ? "positive-tabindex" : null,
    };
  });

  const edges = [];
  let positiveTabCount = nodes.filter((n) => n.tabIndex > 0).length;
  let backJumpCount = 0;
  let modalEscapeCount = 0;

  for (let i = 0; i < nodes.length - 1; i += 1) {
    const from = nodes[i];
    const to = nodes[i + 1];
    const dx = to.cx - from.cx;
    const dy = to.cy - from.cy;

    let kind = "normal";
    if (from.inModal !== to.inModal && (from.inModal || to.inModal)) {
      kind = "focus-trap";
      modalEscapeCount += 1;
      if (!to.anomaly) to.anomaly = "focus-trap";
    } else if (from.tabIndex > 0 || to.tabIndex > 0) {
      kind = "positive-tabindex";
    } else if (dy < -120 || (Math.abs(dy) <= 36 && dx < -180)) {
      kind = "backjump";
      backJumpCount += 1;
      if (!to.anomaly) to.anomaly = "backjump";
    }

    edges.push({
      fromOrder: from.order,
      toOrder: to.order,
      x1: from.bx,
      y1: from.by,
      x2: to.bx,
      y2: to.by,
      kind,
    });
  }

  return {
    nodes,
    edges,
    summary: {
      total: nodes.length,
      positiveTabCount,
      backJumpCount,
      modalEscapeCount,
      anomalies: positiveTabCount + backJumpCount + modalEscapeCount,
    },
  };
}

/**
 * Collects live keyboard-focusable elements in document order and computes the Tab Order graph.
 */
export function collectFocusableSequence(doc, helpers = {}) {
  if (!doc || !doc.body) return computeTabOrderGraph([]);
  const isOverlay = helpers.isOverlayNode || (() => false);
  const getStyle = helpers.getStyle || (typeof getComputedStyle === "function" ? getComputedStyle : null);
  const getRect = helpers.getRect || ((n) => n.getBoundingClientRect());
  const quickLabelFn = helpers.quickLabel || ((n) => n.tagName.toLowerCase());
  const cssPathFn = helpers.cssPath || ((n) => n.tagName.toLowerCase());
  const maxStops = Number.isFinite(helpers.maxStops) ? helpers.maxStops : 120;

  const candidateSelector =
    'a[href], button, input:not([type="hidden"]), select, textarea, summary, iframe, audio[controls], video[controls], [tabindex], [contenteditable]:not([contenteditable="false"])';

  let raw;
  try {
    raw = doc.body.querySelectorAll(candidateSelector);
  } catch {
    return computeTabOrderGraph([]);
  }

  const items = [];
  for (let i = 0; i < raw.length && items.length < maxStops; i += 1) {
    const el = raw[i];
    if (!el || el.nodeType !== 1 || isOverlay(el)) continue;
    if (el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true") continue;
    if (typeof el.closest === "function" && el.closest("[inert], [aria-hidden='true']")) continue;

    const tag = el.tagName.toLowerCase();
    const rawTi = el.getAttribute("tabindex");
    let tabIndex = 0;
    if (rawTi !== null) {
      const parsed = Number.parseInt(rawTi.trim(), 10);
      if (Number.isFinite(parsed)) {
        if (parsed < 0) continue;
        tabIndex = parsed;
      }
    }

    if (getStyle) {
      const cs = getStyle(el);
      if (!cs || cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) === 0) continue;
    }

    const rect = getRect(el);
    if (!rect || rect.width < 2 || rect.height < 2) continue;

    const inModal = Boolean(
      typeof el.closest === "function" && el.closest('[aria-modal="true"], dialog[open]')
    );

    items.push({
      element: el,
      tag,
      tabIndex,
      domIndex: i,
      inModal,
      rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      label: quickLabelFn(el),
      selector: cssPathFn(el),
    });
  }

  return computeTabOrderGraph(items);
}

