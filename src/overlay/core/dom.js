// SPDX-License-Identifier: MIT
// Semantic DOM selector synthesis, ancestor trail, component detection, and Shadow DOM boundary helpers.

import { inspectElementSource } from "./component-source.js";

export const OVERLAY_HOST_ID = "dsh-redline-host";

const UTILITY_CLASS_RE = /^(?:css-[a-z0-9]+|sc-[a-zA-Z0-9]+|jsx-\d+|_[a-zA-Z0-9]{5,}|[a-z]{1,2}-[0-9a-z[\]/]+)$/;
const HASH_ID_RE = /^(?:[0-9a-f]{8,}|:r[0-9a-z]+:|react-.*-\d+|radix-.*|headlessui-.*)$/i;

export function escapeIdent(value) {
  const str = String(value ?? "");
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(str);
  }
  return str.replace(/([^\w-])/g, "\\$1");
}

export const PIERCE_SEP = " >>> ";
const PIERCE_SPLIT_RE = /\s*>>>\s*/;
const MAX_PIERCE_DEPTH = 12;

export function getSameOriginFrameDocument(el) {
  if (!el || el.nodeType !== 1) return null;
  const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  if (tag !== "IFRAME" && tag !== "FRAME") return null;
  try {
    const doc = el.contentDocument;
    return doc && typeof doc.querySelector === "function" ? doc : null;
  } catch {
    return null;
  }
}

export function getFrameElementOf(doc) {
  if (!doc || doc.nodeType !== 9) return null;
  try {
    const frame = doc.defaultView?.frameElement;
    return frame && frame.nodeType === 1 ? frame : null;
  } catch {
    return null;
  }
}

export function getElementWindow(el, fallbackWin = typeof window !== "undefined" ? window : null) {
  try {
    return el?.ownerDocument?.defaultView || fallbackWin;
  } catch {
    return fallbackWin;
  }
}

export function getViewportRect(el, topWin = typeof window !== "undefined" ? window : null) {
  if (!el || typeof el.getBoundingClientRect !== "function") return null;
  const r = el.getBoundingClientRect();
  if (!r || !Number.isFinite(r.left) || !Number.isFinite(r.top)) return null;
  const doc = el.ownerDocument;
  const topDoc = topWin?.document;
  if (!doc || !topDoc || doc === topDoc) return r;

  let dx = 0;
  let dy = 0;
  let curDoc = doc;
  let guard = 0;
  while (curDoc && curDoc !== topDoc && guard < MAX_PIERCE_DEPTH) {
    const frame = getFrameElementOf(curDoc);
    if (!frame || typeof frame.getBoundingClientRect !== "function") break;
    const fr = frame.getBoundingClientRect();
    dx += (Number.isFinite(fr.left) ? fr.left : 0) + (Number.isFinite(frame.clientLeft) ? frame.clientLeft : 0);
    dy += (Number.isFinite(fr.top) ? fr.top : 0) + (Number.isFinite(frame.clientTop) ? frame.clientTop : 0);
    curDoc = frame.ownerDocument;
    guard += 1;
  }
  const width = Number.isFinite(r.width) ? r.width : 0;
  const height = Number.isFinite(r.height) ? r.height : 0;
  const left = r.left + dx;
  const top = r.top + dy;
  return {
    left,
    top,
    right: (Number.isFinite(r.right) ? r.right : r.left + width) + dx,
    bottom: (Number.isFinite(r.bottom) ? r.bottom : r.top + height) + dy,
    width,
    height,
    x: left,
    y: top,
  };
}

export function isOverlayNode(node) {
  let cur = node;
  let guard = 0;
  while (cur && guard < 64) {
    if (cur.id === OVERLAY_HOST_ID || cur.id === "dsh-redline-ref-layer") return true;
    if (cur.dataset && (cur.dataset.dshRedlineForce === "1" || cur.dataset.dshRedlineIgnore === "1")) return true;
    const root = typeof cur.getRootNode === "function" ? cur.getRootNode() : null;
    if (root && root.host && root.host.id === OVERLAY_HOST_ID) return true;
    cur = cur.parentNode || cur.host || null;
    guard += 1;
  }
  return false;
}

export function locateAll(selector, root = typeof document !== "undefined" ? document : null) {
  if (!selector || typeof selector !== "string" || !root || typeof root.querySelectorAll !== "function") return [];
  if (!selector.includes(">>>")) {
    try {
      return [...root.querySelectorAll(selector)].filter((el) => el && !isOverlayNode(el));
    } catch {
      return [];
    }
  }
  const parts = selector.split(PIERCE_SPLIT_RE).map((s) => s.trim()).filter(Boolean);
  if (!parts.length || parts.length > MAX_PIERCE_DEPTH + 1) return [];

  let scopes = [root];
  for (let i = 0; i < parts.length; i += 1) {
    const seg = parts[i];
    const isLast = i === parts.length - 1;
    const next = [];
    for (const scope of scopes) {
      if (!scope || typeof scope.querySelectorAll !== "function") continue;
      let list;
      try {
        list = scope.querySelectorAll(seg);
      } catch {
        continue;
      }
      for (const node of list) {
        if (!node || isOverlayNode(node)) continue;
        if (isLast) {
          next.push(node);
        } else {
          const inner = node.shadowRoot || getSameOriginFrameDocument(node);
          if (inner) next.push(inner);
        }
      }
    }
    if (!next.length) return [];
    scopes = next;
  }
  return scopes;
}

export function countSelectorMatches(selector, root = typeof document !== "undefined" ? document : null) {
  if (!selector || !root || typeof root.querySelectorAll !== "function") return 0;
  if (typeof selector === "string" && selector.includes(">>>")) {
    return locateAll(selector, root).length;
  }
  try {
    return root.querySelectorAll(selector).length;
  } catch {
    return 0;
  }
}

export function locate(selector, root = typeof document !== "undefined" ? document : null) {
  if (!selector || typeof selector !== "string" || !root || typeof root.querySelector !== "function") return null;
  if (selector.includes(">>>")) {
    return locateAll(selector, root)[0] || null;
  }
  try {
    const found = root.querySelector(selector);
    return found && !isOverlayNode(found) ? found : null;
  } catch {
    return null;
  }
}

function stableClasses(el) {
  if (!el || !el.classList) return [];
  return [...el.classList]
    .filter((c) => c && c.length <= 36 && !c.startsWith("dsh-redline-") && !UTILITY_CLASS_RE.test(c))
    .slice(0, 2);
}

function localCssPath(el, queryRoot) {
  const tag = el.tagName.toLowerCase();

  // 1. Prefer unique data-testid / data-test-id
  for (const attr of ["data-testid", "data-test-id", "data-cy"]) {
    const val = el.getAttribute?.(attr);
    if (val && val.trim()) {
      const sel = `[${attr}="${val.replace(/"/g, '\\"')}"]`;
      if (countSelectorMatches(sel, queryRoot) === 1) return sel;
    }
  }

  // 2. Prefer semantic unique #id
  const id = el.getAttribute?.("id");
  if (id && id.trim() && !HASH_ID_RE.test(id.trim())) {
    const sel = `#${escapeIdent(id.trim())}`;
    if (countSelectorMatches(sel, queryRoot) === 1) return sel;
  }

  // 3. Build shortest unambiguous path upward within queryRoot
  const isUniqueTarget = (candidate) => {
    if (!candidate) return false;
    if (!queryRoot || typeof queryRoot.querySelectorAll !== "function") return false;
    try {
      const list = queryRoot.querySelectorAll(candidate);
      return list.length === 1 && list[0] === el;
    } catch {
      return false;
    }
  };

  const segments = [];
  let cur = el;
  let depth = 0;
  while (cur && cur.nodeType === 1 && depth < 16) {
    const cTag = cur.tagName.toLowerCase();
    if (cTag === "html") break;

    const cId = cur.getAttribute?.("id");
    if (cId && cId.trim() && !HASH_ID_RE.test(cId.trim())) {
      const idSeg = `#${escapeIdent(cId.trim())}`;
      segments.unshift(idSeg);
      const candidate = segments.join(" > ");
      if (isUniqueTarget(candidate)) return candidate;
      break;
    }

    const classes = stableClasses(cur);
    let seg = classes.length > 0 ? `${cTag}.${classes.map(escapeIdent).join(".")}` : cTag;

    const parent = cur.parentElement;
    if (parent) {
      const siblings = [...parent.children].filter((s) => s.tagName === cur.tagName);
      if (siblings.length > 1) {
        const idx = siblings.indexOf(cur) + 1;
        seg = `${seg}:nth-of-type(${idx})`;
      }
    }

    segments.unshift(seg);
    const candidate = segments.join(" > ");
    if (isUniqueTarget(candidate)) return candidate;

    if (cTag === "body") break;
    cur = parent;
    depth += 1;
  }

  const best = segments.join(" > ");
  if (best && isUniqueTarget(best)) return best;

  // 4. Fallback: exact structural :nth-child path up to body/root when deep trees remain ambiguous
  const strictSegs = [];
  let node = el;
  while (node && node.nodeType === 1) {
    const nTag = node.tagName.toLowerCase();
    if (nTag === "html") break;
    if (nTag === "body") {
      strictSegs.unshift("body");
      break;
    }
    const parent = node.parentElement;
    if (parent && parent.children) {
      const idx = [...parent.children].indexOf(node) + 1;
      strictSegs.unshift(idx > 0 ? `${nTag}:nth-child(${idx})` : nTag);
    } else {
      strictSegs.unshift(nTag);
    }
    const candidate = strictSegs.join(" > ");
    if (isUniqueTarget(candidate)) return candidate;
    node = parent;
  }

  return strictSegs.join(" > ") || best || tag;
}

export function cssPath(el, root = typeof document !== "undefined" ? document : null, _depth = 0) {
  if (!el || el.nodeType !== 1) return "";
  const nodeRoot =
    (typeof el.getRootNode === "function" ? el.getRootNode() : null) ||
    el.ownerDocument ||
    root;
  const queryRoot =
    nodeRoot && typeof nodeRoot.querySelectorAll === "function"
      ? nodeRoot
      : root || (typeof document !== "undefined" ? document : null);

  const local = localCssPath(el, queryRoot);
  if (_depth >= MAX_PIERCE_DEPTH || !nodeRoot || nodeRoot === root) return local;

  // Shadow DOM boundary: host >>> inner-selector
  if (nodeRoot.host && nodeRoot.host.nodeType === 1) {
    const hostPath = cssPath(nodeRoot.host, root, _depth + 1);
    return hostPath ? `${hostPath}${PIERCE_SEP}${local}` : local;
  }

  // Same-origin iframe boundary: iframe >>> inner-selector
  if (nodeRoot.nodeType === 9) {
    const frameEl = getFrameElementOf(nodeRoot);
    if (frameEl && frameEl.nodeType === 1) {
      const framePath = cssPath(frameEl, root, _depth + 1);
      return framePath ? `${framePath}${PIERCE_SEP}${local}` : local;
    }
  }

  return local;
}

export function quickLabel(el) {
  if (!el || el.nodeType !== 1) return "";
  const tag = el.tagName.toLowerCase();
  const id = el.getAttribute?.("id");
  if (id && id.trim() && !HASH_ID_RE.test(id.trim())) return `${tag}#${id.trim()}`;
  const testId = el.getAttribute?.("data-testid");
  if (testId && testId.trim()) return `${tag}[${testId.trim().slice(0, 22)}]`;
  const classes = stableClasses(el);
  if (classes.length > 0) return `${tag}.${classes[0]}`;
  const aria = el.getAttribute?.("aria-label");
  if (aria && aria.trim()) return `${tag}[${aria.trim().slice(0, 20)}]`;
  return tag;
}

function stepAncestor(node) {
  if (!node) return null;
  if (node.parentElement) return node.parentElement;
  const root = typeof node.getRootNode === "function" ? node.getRootNode() : null;
  if (root && root.host && root.host.nodeType === 1) return root.host;
  return getFrameElementOf(node.ownerDocument);
}

export function ancestorTrail(el, maxDepth = 10) {
  const trail = [];
  let cur = stepAncestor(el);
  while (cur && trail.length < maxDepth) {
    const tag = cur.tagName?.toLowerCase?.() ?? "";
    if (tag === "html") {
      cur = getFrameElementOf(cur.ownerDocument);
      continue;
    }
    if (!isOverlayNode(cur)) {
      trail.push({
        element: cur,
        label: quickLabel(cur),
        selector: cssPath(cur),
      });
    }
    if (tag === "body") {
      const frame = getFrameElementOf(cur.ownerDocument);
      if (!frame) break;
      cur = frame;
      continue;
    }
    cur = stepAncestor(cur);
  }
  return trail;
}

export function detectComponentName(el) {
  const source = inspectElementSource(el);
  return source?.component || "";
}

export function detectPseudos(el, getStyle = null) {
  const styleFn =
    typeof getStyle === "function"
      ? getStyle
      : (() => {
          const w = getElementWindow(el, typeof globalThis !== "undefined" ? globalThis : null);
          return typeof w?.getComputedStyle === "function" ? (n, p) => w.getComputedStyle(n, p) : null;
        })();
  if (!el || el.nodeType !== 1 || !styleFn) return [];
  const found = [];
  for (const pseudo of ["::before", "::after"]) {
    try {
      const cs = styleFn(el, pseudo);
      const content = cs?.content;
      if (content && content !== "none" && content !== "normal" && content !== '""' && content !== "''") {
        found.push(pseudo);
      }
    } catch {
      /* ignore */
    }
  }
  return found;
}

export function elementTextSnippet(el, maxLen = 140) {
  if (!el) return "";
  const raw = String(el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
  return raw.length > maxLen ? `${raw.slice(0, maxLen - 1)}…` : raw;
}

export function elementRole(el) {
  if (!el || el.nodeType !== 1) return "";
  const explicit = el.getAttribute?.("role");
  if (explicit) return explicit.trim();
  const tag = el.tagName.toLowerCase();
  const IMPLICIT = {
    a: "link",
    button: "button",
    input: "textbox",
    textarea: "textbox",
    select: "combobox",
    img: "img",
    nav: "navigation",
    main: "main",
    header: "banner",
    footer: "contentinfo",
    aside: "complementary",
    h1: "heading",
    h2: "heading",
    h3: "heading",
    h4: "heading",
  };
  return IMPLICIT[tag] || "";
}

export function captureViewport(win = typeof window !== "undefined" ? window : null) {
  if (!win) return { width: 0, height: 0, scrollX: 0, scrollY: 0, dpr: 1 };
  return {
    width: Math.round(win.innerWidth || 0),
    height: Math.round(win.innerHeight || 0),
    scrollX: Math.round(win.scrollX || 0),
    scrollY: Math.round(win.scrollY || 0),
    dpr: Number((win.devicePixelRatio || 1).toFixed(2)),
  };
}
