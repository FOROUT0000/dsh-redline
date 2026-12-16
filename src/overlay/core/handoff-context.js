import { isOverlayNode } from "./dom.js";
import { getCssomIndex, queryMatchingVarTokens } from "./cssom-index.js";
import {
  isInternalRedlineRequest,
  redactSensitiveText,
  scrubTelemetryUrl,
  getTelemetryBus,
} from "./telemetry-bus.js";

export { isInternalRedlineRequest, redactSensitiveText };

export const DEFAULT_ERROR_WINDOW_MS = 10_000;
export const MAX_RECENT_ERRORS = 8;
export const MAX_BUFFER_ERRORS = 32;

const SKIP_HTML_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "IFRAME"]);

const SEMANTIC_ATTRS = [
  "id",
  "class",
  "role",
  "type",
  "name",
  "href",
  "src",
  "alt",
  "placeholder",
  "disabled",
  "checked",
  "aria-label",
  "aria-labelledby",
  "aria-expanded",
  "aria-selected",
  "aria-invalid",
  "aria-current",
  "data-testid",
  "data-test-id",
  "data-state",
  "data-variant",
  "data-slot",
  "data-component",
];

const COMPUTED_STYLE_PROPS = [
  "display",
  "position",
  "width",
  "height",
  "padding",
  "margin",
  "gap",
  "flex-direction",
  "align-items",
  "justify-content",
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "color",
  "background-color",
  "border",
  "border-radius",
  "opacity",
  "z-index",
];

const TOKEN_MATCH_PROPS = [
  "color",
  "background-color",
  "border-top-color",
  "font-family",
  "border-top-left-radius",
];

export function scrubHandoffUrl(rawUrl, baseOrigin = "") {
  return scrubTelemetryUrl(rawUrl, baseOrigin, 240);
}

function cleanClassList(el, maxCount = 12) {
  if (!el || !el.classList) return [];
  const out = [];
  for (const cls of el.classList) {
    if (!cls || cls.startsWith("dsh-redline-") || cls.startsWith("lr-")) continue;
    out.push(cls);
    if (out.length >= maxCount) break;
  }
  return out;
}

function escapeAttrVal(value) {
  return String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function formatOpeningTag(el, { includeStyle = false } = {}) {
  const tag = String(el.tagName || "div").toLowerCase();
  const attrs = [];
  for (const name of SEMANTIC_ATTRS) {
    if (typeof el.hasAttribute !== "function" || !el.hasAttribute(name)) continue;
    let raw = el.getAttribute(name);
    if (raw === null) continue;
    if (name === "class") {
      const clean = cleanClassList(el, 12);
      if (clean.length === 0) continue;
      raw = clean.join(" ");
    } else if (name === "href" || name === "src") {
      if (/^\s*data:/i.test(raw)) {
        raw = "[data-uri]";
      } else {
        raw = scrubHandoffUrl(raw, typeof window !== "undefined" && window.location ? window.location.origin : "");
        if (raw.length > 90) raw = `${raw.slice(0, 89)}…`;
      }
    } else if (raw.length > 100) {
      raw = `${raw.slice(0, 99)}…`;
    }
    if (raw === "" && (name === "disabled" || name === "checked")) {
      attrs.push(name);
    } else {
      attrs.push(`${name}="${escapeAttrVal(raw)}"`);
    }
  }
  if (includeStyle && typeof el.getAttribute === "function") {
    const inlineStyle = (el.getAttribute("style") || "").trim();
    if (inlineStyle && inlineStyle.length <= 90 && !/data:/i.test(inlineStyle)) {
      attrs.push(`style="${escapeAttrVal(inlineStyle)}"`);
    }
  }
  return attrs.length > 0 ? `<${tag} ${attrs.join(" ")}>` : `<${tag}>`;
}

function serializeMinimalNode(node, depth, opts) {
  if (!node) return "";
  if (node.nodeType === 3) {
    const text = String(node.textContent || "").replace(/\s+/g, " ").trim();
    if (!text) return "";
    return text.length > 80 ? `${text.slice(0, 79)}…` : text;
  }
  if (node.nodeType !== 1) return "";
  if (isOverlayNode(node)) return "";
  const upperTag = String(node.tagName || "").toUpperCase();
  if (SKIP_HTML_TAGS.has(upperTag)) return "";
  const lowerTag = upperTag.toLowerCase();
  const openTag = formatOpeningTag(node, { includeStyle: opts.includeInlineStyle });
  if (upperTag === "SVG") {
    return `${openTag}…</svg>`;
  }
  const voidTags = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
  if (voidTags.has(lowerTag)) {
    return openTag;
  }

  const childNodes = Array.from(node.childNodes || []).filter((child) => {
    if (child.nodeType === 3) return String(child.textContent || "").trim() !== "";
    if (child.nodeType !== 1) return false;
    if (isOverlayNode(child)) return false;
    return !SKIP_HTML_TAGS.has(String(child.tagName || "").toUpperCase());
  });

  if (childNodes.length === 0) {
    return `${openTag}</${lowerTag}>`;
  }

  if (depth >= opts.maxDepth) {
    const textPreview = String(node.textContent || "").replace(/\s+/g, " ").trim();
    const compactText = textPreview
      ? textPreview.length > 48
        ? `${textPreview.slice(0, 47)}…`
        : textPreview
      : "…";
    return `${openTag}${compactText}</${lowerTag}>`;
  }

  const parts = [];
  let shown = 0;
  for (const child of childNodes) {
    if (shown >= opts.maxChildren) break;
    const chunk = serializeMinimalNode(child, depth + 1, opts);
    if (!chunk) continue;
    parts.push(chunk);
    shown += 1;
  }
  const omitted = childNodes.length - shown;
  if (omitted > 0) {
    parts.push(`<!-- +${omitted} more -->`);
  }
  return `${openTag}${parts.join("")}</${lowerTag}>`;
}

export function extractMinimalHtmlSubtree(el, options = {}) {
  if (!el || el.nodeType !== 1) return { html: "", parentTag: "" };
  const maxDepth = Number.isFinite(Number(options.maxDepth)) ? Math.max(0, Math.min(4, Number(options.maxDepth))) : 2;
  const maxChildren = Number.isFinite(Number(options.maxChildren)) ? Math.max(1, Math.min(16, Number(options.maxChildren))) : 6;
  const maxChars = Number.isFinite(Number(options.maxHtmlChars)) ? Math.max(120, Math.min(2000, Number(options.maxHtmlChars))) : 560;
  const includeInlineStyle = options.includeInlineStyle === true;

  let html = serializeMinimalNode(el, 0, { maxDepth, maxChildren, includeInlineStyle });
  if (html.length > maxChars) {
    html = `${html.slice(0, Math.max(0, maxChars - 2))}…`;
  }

  let parentTag = "";
  const parent = el.parentElement;
  if (parent && parent.nodeType === 1 && !isOverlayNode(parent)) {
    const pTag = String(parent.tagName || "").toUpperCase();
    if (pTag !== "HTML" && pTag !== "BODY") {
      parentTag = formatOpeningTag(parent, { includeStyle: false }).slice(0, 140);
    }
  }
  return { html, parentTag };
}

const REGION_ROOT_TAGS = new Set(["ARTICLE", "SECTION", "FORM", "DIALOG", "ASIDE", "HEADER", "FOOTER", "NAV", "FIELDSET"]);
const GENERIC_ROOT_IDS = new Set(["root", "app", "__next", "__nuxt", "main", "page", "top"]);

function elementRegionSegment(node) {
  const tag = String(node.tagName || "div").toLowerCase();
  const id = typeof node.getAttribute === "function" ? (node.getAttribute("id") || "").trim() : "";
  if (id && !GENERIC_ROOT_IDS.has(id.toLowerCase()) && !id.startsWith("dsh-redline")) {
    return `${tag}#${id}`;
  }
  const testId =
    typeof node.getAttribute === "function"
      ? (node.getAttribute("data-testid") || node.getAttribute("data-test-id") || node.getAttribute("data-component") || "").trim()
      : "";
  if (testId) {
    return `${tag}[data-testid="${testId}"]`;
  }
  const classes = cleanClassList(node, 2);
  let suffix = classes.length > 0 ? `.${classes.join(".")}` : "";
  const parent = node.parentElement;
  if (parent && parent.childNodes) {
    const sameTagSiblings = Array.from(parent.childNodes).filter(
      (n) => n && n.nodeType === 1 && String(n.tagName || "").toUpperCase() === String(node.tagName || "").toUpperCase()
    );
    if (sameTagSiblings.length > 1) {
      const idx = sameTagSiblings.indexOf(node);
      if (idx >= 0) suffix += `:nth-of-type(${idx + 1})`;
    }
  }
  return `${tag}${suffix}`;
}

export function findSemanticRegionSelector(el) {
  if (!el || el.nodeType !== 1) return "";
  let cur = el.parentElement;
  let fallbackIdSeg = "";
  let fallbackCardSeg = "";
  let hops = 0;
  while (cur && cur.nodeType === 1 && hops < 12) {
    hops += 1;
    const upper = String(cur.tagName || "").toUpperCase();
    if (upper === "BODY" || upper === "HTML" || upper === "MAIN") break;
    if (isOverlayNode(cur)) {
      cur = cur.parentElement;
      continue;
    }
    const id = typeof cur.getAttribute === "function" ? (cur.getAttribute("id") || "").trim() : "";
    const hasUniqueId = Boolean(id && !GENERIC_ROOT_IDS.has(id.toLowerCase()) && !id.startsWith("dsh-redline"));
    const testId =
      typeof cur.getAttribute === "function"
        ? (cur.getAttribute("data-testid") || cur.getAttribute("data-test-id") || cur.getAttribute("data-component") || "").trim()
        : "";
    if (REGION_ROOT_TAGS.has(upper)) {
      const seg = elementRegionSegment(cur);
      const grand = cur.parentElement;
      if (!hasUniqueId && !testId && grand && grand.nodeType === 1) {
        const gId = typeof grand.getAttribute === "function" ? (grand.getAttribute("id") || "").trim() : "";
        if (gId && !GENERIC_ROOT_IDS.has(gId.toLowerCase())) {
          return `${String(grand.tagName || "div").toLowerCase()}#${gId} > ${seg}`;
        }
      }
      return seg;
    }
    if (!fallbackIdSeg && (hasUniqueId || testId)) {
      fallbackIdSeg = elementRegionSegment(cur);
    }
    if (!fallbackCardSeg) {
      const cls = cleanClassList(cur, 6).join(" ");
      if (/(?:^|\s|[-_])(card|panel|modal|dialog|drawer|widget|tile|banner|toolbar|sidebar|popover)(?:\s|[-_]|$)/i.test(cls)) {
        fallbackCardSeg = elementRegionSegment(cur);
      }
    }
    cur = cur.parentElement;
  }
  return fallbackIdSeg || fallbackCardSeg || "";
}

function readRootDesignTokens(doc) {
  const valueToToken = new Map();
  if (!doc || !doc.documentElement || typeof window === "undefined" || typeof window.getComputedStyle !== "function") {
    return valueToToken;
  }
  const index = getCssomIndex(doc);
  if (index.rootValueMap) return index.rootValueMap;
  try {
    const rootStyle = window.getComputedStyle(doc.documentElement);
    for (const name of index.rootPropNames) {
      const resolved = rootStyle.getPropertyValue(name).trim();
      if (resolved && !valueToToken.has(resolved)) {
        valueToToken.set(resolved, name);
      }
    }
  } catch {
  }
  index.rootValueMap = valueToToken;
  return valueToToken;
}

export function extractRelevantClassesAndTokens(el, options = {}) {
  if (!el || el.nodeType !== 1) return { classes: [], tokens: [] };
  const maxClasses = Number.isFinite(Number(options.maxClasses)) ? Number(options.maxClasses) : 12;
  const maxTokens = Number.isFinite(Number(options.maxTokens)) ? Number(options.maxTokens) : 10;
  const classes = cleanClassList(el, maxClasses);
  const tokenMap = new Map();

  const canCompute = typeof window !== "undefined" && typeof window.getComputedStyle === "function";
  const computed = canCompute ? window.getComputedStyle(el) : null;

  const recordTokenName = (name) => {
    if (!name || !name.startsWith("--") || name.startsWith("--lr-") || tokenMap.has(name)) return;
    if (tokenMap.size >= maxTokens) return;
    const val = computed ? computed.getPropertyValue(name).trim() : "";
    tokenMap.set(name, val || "");
  };

  const inlineStyle = typeof el.getAttribute === "function" ? el.getAttribute("style") || "" : "";
  if (inlineStyle) {
    const varRe = /var\(\s*(--[A-Za-z0-9_-]+)/g;
    let m;
    while ((m = varRe.exec(inlineStyle)) !== null) {
      recordTokenName(m[1]);
    }
    const declRe = /(--[A-Za-z0-9_-]+)\s*:\s*([^;]+)/g;
    while ((m = declRe.exec(inlineStyle)) !== null) {
      if (!m[1].startsWith("--lr-") && tokenMap.size < maxTokens) {
        tokenMap.set(m[1], m[2].trim());
      }
    }
  }

  const doc = el.ownerDocument || (typeof document !== "undefined" ? document : null);
  if (doc && typeof el.matches === "function" && tokenMap.size < maxTokens) {
    try {
      for (const name of queryMatchingVarTokens(el, doc, maxTokens)) {
        recordTokenName(name);
        if (tokenMap.size >= maxTokens) break;
      }
    } catch {
    }
  }

  if (computed && tokenMap.size < maxTokens && doc) {
    const rootTokens = readRootDesignTokens(doc);
    for (const prop of TOKEN_MATCH_PROPS) {
      if (tokenMap.size >= maxTokens) break;
      const val = computed.getPropertyValue(prop).trim();
      if (!val) continue;
      const matchedName = rootTokens.get(val);
      if (matchedName && !tokenMap.has(matchedName)) {
        tokenMap.set(matchedName, val);
      }
    }
  }

  const tokens = [];
  for (const [name, val] of tokenMap.entries()) {
    tokens.push(val ? `${name}: ${val.slice(0, 64)}` : name);
  }
  return { classes, tokens };
}

export function extractCompactComputedStyles(el) {
  if (!el || el.nodeType !== 1 || typeof window === "undefined" || typeof window.getComputedStyle !== "function") {
    return null;
  }
  const computed = window.getComputedStyle(el);
  if (!computed) return null;
  const out = {};
  for (const prop of COMPUTED_STYLE_PROPS) {
    const val = computed.getPropertyValue(prop).trim();
    if (!val || val === "none" || val === "normal" || val === "auto" || val === "0px" || val === "rgba(0, 0, 0, 0)") {
      continue;
    }
    out[prop] = val.slice(0, 80);
  }
  return Object.keys(out).length > 0 ? out : null;
}

export function extractSmartDomContext(el, options = {}) {
  if (!el || el.nodeType !== 1) return null;
  const smartContextBudget = options.smartContextBudget !== false;
  const { html, parentTag } = extractMinimalHtmlSubtree(el, {
    maxDepth: smartContextBudget ? 2 : 3,
    maxChildren: smartContextBudget ? 6 : 10,
    maxHtmlChars: smartContextBudget ? 560 : 1200,
    includeInlineStyle: !smartContextBudget,
  });
  const { classes, tokens } = extractRelevantClassesAndTokens(el, {
    maxClasses: 12,
    maxTokens: 10,
  });
  const regionSelector = findSemanticRegionSelector(el);
  const result = {
    mode: smartContextBudget ? "smart" : "full",
    html,
  };
  if (parentTag) result.parentTag = parentTag;
  if (regionSelector) result.regionSelector = regionSelector;
  if (classes.length > 0) result.classes = classes;
  if (tokens.length > 0) result.tokens = tokens;
  if (!smartContextBudget) {
    const computed = extractCompactComputedStyles(el);
    if (computed) result.computed = computed;
  }
  return result;
}

function errorDedupeKey(entry) {
  return [
    entry.kind || "",
    entry.method || "",
    entry.url || "",
    entry.status ?? "",
    entry.message || "",
  ].join("|");
}

export function mergeRecentErrors(listA = [], listB = [], maxEntries = MAX_RECENT_ERRORS) {
  const combined = [...(Array.isArray(listA) ? listA : []), ...(Array.isArray(listB) ? listB : [])]
    .filter((entry) => entry && typeof entry === "object" && typeof entry.message === "string" && entry.message.trim() !== "");
  const byKey = new Map();
  for (const item of combined) {
    const key = errorDedupeKey(item);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...item });
    } else {
      const nextCount = (existing.count || 1) + (item.count || 1);
      const fresher = (item.ageMs ?? Number.MAX_SAFE_INTEGER) < (existing.ageMs ?? Number.MAX_SAFE_INTEGER) ? item : existing;
      byKey.set(key, { ...fresher, count: nextCount });
    }
  }
  return Array.from(byKey.values())
    .sort((a, b) => (b.ageMs ?? 0) - (a.ageMs ?? 0))
    .slice(-maxEntries);
}

export function createPassiveErrorMonitor(options = {}) {
  const windowMs = Number.isFinite(Number(options.windowMs)) ? Math.max(1000, Number(options.windowMs)) : DEFAULT_ERROR_WINDOW_MS;
  const maxEntries = Number.isFinite(Number(options.maxEntries)) ? Math.max(4, Number(options.maxEntries)) : MAX_RECENT_ERRORS;
  const bufferLimit = Number.isFinite(Number(options.bufferLimit)) ? Math.max(maxEntries, Number(options.bufferLimit)) : MAX_BUFFER_ERRORS;
  const nowFn = typeof options.now === "function" ? options.now : () => Date.now();
  const win = options.targetWindow !== undefined ? options.targetWindow : (typeof window !== "undefined" ? window : null);
  const baseOrigin =
    typeof options.baseOrigin === "string"
      ? options.baseOrigin
      : (win && win.location && win.location.origin ? win.location.origin : "");

  const entries = [];
  let active = true;

  function appendSanitizedItem(item) {
    if (!active || !item || !item.message) return;
    if (item.message.includes("[dsh-redline]")) return;
    entries.push(item);
    if (entries.length > bufferLimit) {
      entries.splice(0, entries.length - bufferLimit);
    }
  }

  function pushEntry(entry) {
    if (!active || !entry) return;
    const cleanMsg = redactSensitiveText(String(entry.message || ""), 280);
    if (!cleanMsg) return;
    const item = {
      kind: entry.kind || "runtime",
      at: Number.isFinite(Number(entry.at)) ? Number(entry.at) : nowFn(),
      message: cleanMsg,
    };
    if (entry.method) item.method = String(entry.method).toUpperCase().slice(0, 12);
    if (entry.url) item.url = scrubHandoffUrl(String(entry.url), baseOrigin);
    if (Number.isFinite(Number(entry.status))) item.status = Number(entry.status);
    if (entry.source) item.source = redactSensitiveText(String(entry.source), 140);
    appendSanitizedItem(item);
  }

  const bus = getTelemetryBus(options);
  const unsubscribe = bus.subscribe({
    windowError: true,
    consoleError: true,
    network: true,
    onEvent(ev) {
      if (!active || !ev) return;
      if (ev.channel === "console") {
        if (ev.isInternal || !ev.message) return;
        appendSanitizedItem({
          kind: "console",
          at: nowFn(),
          message: ev.message,
          source: ev.source || "console.error",
        });
      } else if (ev.channel === "runtime") {
        if (!ev.message) return;
        appendSanitizedItem({
          kind: "runtime",
          at: nowFn(),
          message: ev.message,
          source: ev.source || (ev.subtype === "unhandledrejection" ? "unhandledrejection" : "window.error"),
        });
      } else if (ev.channel === "network" && ev.failed) {
        if (!ev.message) return;
        const item = {
          kind: "network",
          at: nowFn(),
          message: ev.message,
        };
        if (ev.method) item.method = ev.method;
        if (ev.url) item.url = ev.url;
        if (Number.isFinite(Number(ev.status))) item.status = Number(ev.status);
        appendSanitizedItem(item);
      }
    },
  });

  function getRecentErrors(nowTs = nowFn(), customWindowMs = windowMs) {
    const cutoff = nowTs - Math.max(0, Number(customWindowMs) || windowMs);
    const deduped = new Map();
    for (const item of entries) {
      if (item.at < cutoff || item.at > nowTs + 1000) continue;
      const ageMs = Math.max(0, Math.round(nowTs - item.at));
      const key = errorDedupeKey(item);
      const prev = deduped.get(key);
      if (!prev) {
        deduped.set(key, {
          kind: item.kind,
          ageMs,
          message: item.message,
          ...(item.method ? { method: item.method } : {}),
          ...(item.url ? { url: item.url } : {}),
          ...(item.status !== undefined ? { status: item.status } : {}),
          ...(item.source ? { source: item.source } : {}),
        });
      } else {
        deduped.set(key, {
          ...prev,
          ageMs: Math.min(prev.ageMs, ageMs),
          count: (prev.count || 1) + 1,
        });
      }
    }
    return Array.from(deduped.values())
      .sort((a, b) => b.ageMs - a.ageMs)
      .slice(-maxEntries);
  }

  function clear() {
    entries.length = 0;
  }

  function destroy() {
    if (!active) return;
    active = false;
    unsubscribe();
  }

  return {
    getRecentErrors,
    recordError: pushEntry,
    clear,
    destroy,
  };
}
