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
