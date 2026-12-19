// SPDX-License-Identifier: MIT
// Semantic DOM selector synthesis, ancestor trail, component detection, and Shadow DOM boundary helpers.

import { inspectElementSource } from "./component-source.js";

export const OVERLAY_HOST_ID = "dsh-redline-host";

const UTILITY_CLASS_RE = /^(?:css-[a-z0-9]+|sc-[a-zA-Z0-9]+|jsx-\d+|_[a-zA-Z0-9]{5,}|[a-z]{1,2}-[0-9a-z[\]/]+)$/;
const HASH_ID_RE = /^(?:[0-9a-f]{8,}|:r[0-9a-z]+:|react-.*-\d+|radix-.*|headlessui-.*)$/i;
const LANDMARK_RE = /^(?:body|main|header|footer|nav|aside|h1|form|article|dialog)$/;
const PIERCE_SPLIT_RE = /\s*>>>\s*/;
const MAX_PIERCE_DEPTH = 12;
const IMPLICIT_ROLES = {
  a: "link", button: "button", input: "textbox", textarea: "textbox", select: "combobox",
  img: "img", nav: "navigation", main: "main", header: "banner", footer: "contentinfo",
  aside: "complementary", h1: "heading", h2: "heading", h3: "heading", h4: "heading",
};
const defWin = () => (typeof window !== "undefined" ? window : null);
const defDoc = () => (typeof document !== "undefined" ? document : null);
const fin = (v, f = 0) => (Number.isFinite(v) ? v : f);
const semId = (el) => { const v = el?.getAttribute?.("id")?.trim(); return v && !HASH_ID_RE.test(v) ? v : ""; };

export function escapeIdent(v) {
  const s = String(v ?? "");
  return typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(s) : s.replace(/([^\w-])/g, "\\$1");
}

export const PIERCE_SEP = " >>> ";

export function getSameOriginFrameDocument(el) {
  if (!el || el.nodeType !== 1) return null;
  const t = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  if (t !== "IFRAME" && t !== "FRAME") return null;
  try { const d = el.contentDocument; return d && typeof d.querySelector === "function" ? d : null; } catch { return null; }
}

export function getFrameElementOf(doc) {
  if (!doc || doc.nodeType !== 9) return null;
  try { const f = doc.defaultView?.frameElement; return f && f.nodeType === 1 ? f : null; } catch { return null; }
}

export function getElementWindow(el, fb = defWin()) {
  try { return el?.ownerDocument?.defaultView || fb; } catch { return fb; }
}

export function getViewportRect(el, tw = defWin()) {
  if (!el || typeof el.getBoundingClientRect !== "function") return null;
  const r = el.getBoundingClientRect();
  if (!r || !Number.isFinite(r.left) || !Number.isFinite(r.top)) return null;
  const doc = el.ownerDocument, topDoc = tw?.document;
  if (!doc || !topDoc || doc === topDoc) return r;
  let dx = 0, dy = 0, cur = doc, g = 0;
  while (cur && cur !== topDoc && g < MAX_PIERCE_DEPTH) {
    const f = getFrameElementOf(cur);
    if (!f || typeof f.getBoundingClientRect !== "function") break;
    const fr = f.getBoundingClientRect();
    dx += fin(fr.left) + fin(f.clientLeft);
    dy += fin(fr.top) + fin(f.clientTop);
    cur = f.ownerDocument;
    g++;
  }
  const width = fin(r.width), height = fin(r.height), left = r.left + dx, top = r.top + dy;
  return { left, top, right: fin(r.right, r.left + width) + dx, bottom: fin(r.bottom, r.top + height) + dy, width, height, x: left, y: top };
}

export function isOverlayNode(node) {
  for (let c = node, g = 0; c && g < 64; c = c.parentNode || c.host || null, g++) {
    if (c.id === OVERLAY_HOST_ID || c.id === "dsh-redline-ref-layer") return true;
    const d = c.dataset;
    if (d && (d.dshRedlineForce === "1" || d.dshRedlineIgnore === "1")) return true;
    const r = typeof c.getRootNode === "function" ? c.getRootNode() : null;
    if (r?.host?.id === OVERLAY_HOST_ID) return true;
  }
  return false;
}

export function locateAll(sel, root = defDoc()) {
  if (!sel || typeof sel !== "string" || !root || typeof root.querySelectorAll !== "function") return [];
  if (!sel.includes(">>>")) {
    try { return [...root.querySelectorAll(sel)].filter((e) => e && !isOverlayNode(e)); } catch { return []; }
  }
  const ps = sel.split(PIERCE_SPLIT_RE).map((s) => s.trim()).filter(Boolean);
  if (!ps.length || ps.length > MAX_PIERCE_DEPTH + 1) return [];
  let sc = [root];
  for (let i = 0; i < ps.length; i++) {
    const seg = ps[i], last = i === ps.length - 1, nx = [];
    for (const s of sc) {
      if (!s || typeof s.querySelectorAll !== "function") continue;
      let list;
      try { list = s.querySelectorAll(seg); } catch { continue; }
      for (const n of list) {
        if (!n || isOverlayNode(n)) continue;
        if (last) nx.push(n);
        else { const inner = n.shadowRoot || getSameOriginFrameDocument(n); if (inner) nx.push(inner); }
      }
    }
    if (!nx.length) return [];
    sc = nx;
  }
  return sc;
}

export function countSelectorMatches(sel, root = defDoc()) {
  if (!sel || !root || typeof root.querySelectorAll !== "function") return 0;
  if (typeof sel === "string" && sel.includes(">>>")) return locateAll(sel, root).length;
  try { return root.querySelectorAll(sel).length; } catch { return 0; }
}

export function locate(sel, root = defDoc()) {
  if (!sel || typeof sel !== "string" || !root || typeof root.querySelector !== "function") return null;
  if (sel.includes(">>>")) return locateAll(sel, root)[0] || null;
  try { const f = root.querySelector(sel); return f && !isOverlayNode(f) ? f : null; } catch { return null; }
}

function stableClasses(el) {
  if (!el?.classList) return [];
  return [...el.classList].filter((c) => c && c.length <= 36 && !c.startsWith("dsh-redline-") && !UTILITY_CLASS_RE.test(c)).slice(0, 2);
}

function nthOfType(el) {
  const t = el.tagName;
  if (el.previousElementSibling !== undefined || el.nextElementSibling !== undefined) {
    let i = 1;
    for (let s = el.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === t) i++;
    if (i > 1) return i;
    for (let s = el.nextElementSibling; s; s = s.nextElementSibling) if (s.tagName === t) return 1;
    return 0;
  }
  const ch = el.parentElement?.children;
  if (!ch || ch.length < 2) return 0;
  let i = 0, n = 0;
  for (let k = 0; k < ch.length; k++) if (ch[k]?.tagName === t) { n++; if (ch[k] === el) i = n; else if (i) return i; }
  return n > 1 ? i : 0;
}

function nthChild(el) {
  if (el.previousElementSibling !== undefined) {
    let i = 1;
    for (let s = el.previousElementSibling; s; s = s.previousElementSibling) i++;
    return i;
  }
  const ch = el.parentElement?.children;
  if (ch) for (let k = 0; k < ch.length; k++) if (ch[k] === el) return k + 1;
  return 0;
}

function localCssPath(el, q) {
  const tag = el.tagName.toLowerCase();
  for (const a of ["data-testid", "data-test-id", "data-cy"]) {
    const v = el.getAttribute?.(a)?.trim();
    if (v) {
      const s = `[${a}="${v.replace(/"/g, '\\"')}"]`;
      if (countSelectorMatches(s, q) === 1) return s;
    }
  }
  const id = semId(el);
  if (id) {
    const s = `#${escapeIdent(id)}`;
    if (countSelectorMatches(s, q) === 1) return s;
  }
  const uniq = (c) => {
    if (!c || !q?.querySelectorAll) return false;
    try { const l = q.querySelectorAll(c); return l.length === 1 && l[0] === el; } catch { return false; }
  };

  const segs = [];
  let cur = el, d = 0, anc = false, last = "";
  while (cur && cur.nodeType === 1 && d < 16) {
    const t = cur.tagName.toLowerCase();
    if (t === "html") break;
    const cid = semId(cur);
    if (cid) {
      segs.unshift(`#${escapeIdent(cid)}`);
      if (uniq((last = segs.join(" > ")))) return last;
      break;
    }
    const cls = stableClasses(cur);
    let seg = cls.length ? `${t}.${cls.map(escapeIdent).join(".")}` : t;
    if (cls.length || LANDMARK_RE.test(t)) anc = true;
    const p = cur.parentElement;
    if (p) { const i = nthOfType(cur); if (i) seg += `:nth-of-type(${i})`; }
    segs.unshift(seg);
    const pt = p?.tagName, top = !p || t === "body" || pt === "HTML" || pt === "html", n = segs.length;
    if (!(!anc && d < 15 && semId(p)) && (anc || top || n === 3 || n === 6 || n === 10)) {
      if (uniq((last = segs.join(" > ")))) return last;
    }
    if (t === "body") break;
    cur = p; d++;
  }
  const best = segs.join(" > ");
  if (best && best !== last && uniq(best)) return best;

  const st = [];
  for (let n = el; n && n.nodeType === 1;) {
    const t = n.tagName.toLowerCase();
    if (t === "html") break;
    if (t === "body") { st.unshift("body"); break; }
    const p = n.parentElement, i = p ? nthChild(n) : 0;
    st.unshift(i ? `${t}:nth-child(${i})` : t);
    const pt = p?.tagName;
    if (!p || pt === "HTML" || pt === "html" || st.length >= segs.length) {
      const c = st.join(" > ");
      if (uniq(c)) return c;
    }
    n = p;
  }
  return st.join(" > ") || best || tag;
}

export function cssPath(el, root = defDoc(), d = 0) {
  if (!el || el.nodeType !== 1) return "";
  const nr = (typeof el.getRootNode === "function" ? el.getRootNode() : null) || el.ownerDocument || root;
  const qr = nr && typeof nr.querySelectorAll === "function" ? nr : root || defDoc();
  const local = localCssPath(el, qr);
  if (d >= MAX_PIERCE_DEPTH || !nr || nr === root) return local;
  if (nr.host?.nodeType === 1) {
    const hp = cssPath(nr.host, root, d + 1);
    return hp ? `${hp}${PIERCE_SEP}${local}` : local;
  }
  if (nr.nodeType === 9) {
    const f = getFrameElementOf(nr);
    if (f?.nodeType === 1) {
      const fp = cssPath(f, root, d + 1);
      return fp ? `${fp}${PIERCE_SEP}${local}` : local;
    }
  }
  return local;
}

export function quickLabel(el) {
  if (!el || el.nodeType !== 1) return "";
  const t = el.tagName.toLowerCase(), id = semId(el);
  if (id) return `${t}#${id}`;
  const tid = el.getAttribute?.("data-testid")?.trim();
  if (tid) return `${t}[${tid.slice(0, 22)}]`;
  const c = stableClasses(el);
  if (c.length) return `${t}.${c[0]}`;
  const a = el.getAttribute?.("aria-label")?.trim();
  return a ? `${t}[${a.slice(0, 20)}]` : t;
}

function stepAncestor(n) {
  if (!n) return null;
  if (n.parentElement) return n.parentElement;
  const r = typeof n.getRootNode === "function" ? n.getRootNode() : null;
  return r?.host?.nodeType === 1 ? r.host : getFrameElementOf(n.ownerDocument);
}

export function ancestorTrail(el, max = 10) {
  const out = [];
  for (let c = stepAncestor(el); c && out.length < max;) {
    const t = c.tagName?.toLowerCase?.() ?? "";
    if (t === "html") { c = getFrameElementOf(c.ownerDocument); continue; }
    if (!isOverlayNode(c)) out.push({ element: c, label: quickLabel(c), selector: cssPath(c) });
    if (t === "body") { const f = getFrameElementOf(c.ownerDocument); if (!f) break; c = f; continue; }
    c = stepAncestor(c);
  }
  return out;
}

export function detectComponentName(el) {
  return inspectElementSource(el)?.component || "";
}

export function detectPseudos(el, gs = null) {
  const fn = typeof gs === "function" ? gs : (() => {
    const w = getElementWindow(el, typeof globalThis !== "undefined" ? globalThis : null);
    return typeof w?.getComputedStyle === "function" ? (n, p) => w.getComputedStyle(n, p) : null;
  })();
  if (!el || el.nodeType !== 1 || !fn) return [];
  const out = [];
  for (const p of ["::before", "::after"]) {
    try {
      const c = fn(el, p)?.content;
      if (c && c !== "none" && c !== "normal" && c !== '""' && c !== "''") out.push(p);
    } catch {}
  }
  return out;
}

export function elementTextSnippet(el, max = 140) {
  if (!el) return "";
  const r = String(el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
  return r.length > max ? `${r.slice(0, max - 1)}…` : r;
}

export function elementRole(el) {
  if (!el || el.nodeType !== 1) return "";
  const e = el.getAttribute?.("role");
  return e ? e.trim() : IMPLICIT_ROLES[el.tagName.toLowerCase()] || "";
}

export function captureViewport(w = defWin()) {
  if (!w) return { width: 0, height: 0, scrollX: 0, scrollY: 0, dpr: 1 };
  const r = Math.round;
  return { width: r(w.innerWidth || 0), height: r(w.innerHeight || 0), scrollX: r(w.scrollX || 0), scrollY: r(w.scrollY || 0), dpr: Number((w.devicePixelRatio || 1).toFixed(2)) };
}
