const CACHE = new WeakMap();
const VAR_RE = /var\(\s*(--[A-Za-z0-9_-]+)/g;
const ID_RE = /(?:^|[^\\])#((?:\\[^0-9a-fA-F\s]|[A-Za-z0-9_-])+)/;
const CLS_RE = /(?:^|[^\\])\.((?:\\[^0-9a-fA-F\s]|[A-Za-z0-9_-])+)/;
const TAG_RE = /^([A-Za-z][A-Za-z0-9-]*)(?=$|[:[])/;

function isInt(n) {
  if (!n) return false;
  const d = n.dataset;
  return d?.rlForce === "1" || !!d?.rlBatchVp || String(n.id || "").startsWith("dsh-redline") ||
    n.getAttribute?.("data-rl-force") === "1" || !!n.getAttribute?.("data-rl-batch-vp");
}

function eachSheet(doc, fn) {
  for (const list of [doc?.styleSheets, doc?.adoptedStyleSheets]) {
    if (list) for (let i = 0; i < list.length; i++) if (list[i] && !isInt(list[i].ownerNode)) fn(list[i]);
  }
}

export function walkCssRules(rules, visit, mc = [], d = 0, onMedia = null) {
  if (!rules || d > 12) return;
  for (let i = 0; i < rules.length; i++) {
    const r = rules[i];
    if (!r) continue;
    if (r.type === 3 && r.styleSheet) {
      try { walkCssRules(r.styleSheet.cssRules || r.styleSheet.rules, visit, mc, d + 1, onMedia); } catch {}
    } else if (r.style && typeof r.selectorText === "string") {
      visit(r, mc);
      if (r.cssRules?.length) walkCssRules(r.cssRules, visit, mc, d + 1, onMedia);
    } else if (r.cssRules?.length) {
      const m = r.type === 4 || r.media ? String(r.conditionText || r.media?.mediaText || "").trim() : "";
      if (onMedia && m && !mc.length) onMedia(m, r.cssRules);
      walkCssRules(r.cssRules, visit, m ? [...mc, m] : mc, d + 1, onMedia);
    }
  }
}

export function walkDocumentStyleSheets(doc, visit, onMedia = null) {
  eachSheet(doc, (s) => {
    try { walkCssRules(s.cssRules || s.rules, visit, [], 0, onMedia); } catch {}
  });
}

export function matchesMediaConds(conds, win) {
  if (!conds?.length || !win?.matchMedia) return true;
  for (let i = 0; i < conds.length; i++) {
    try { if (!win.matchMedia(conds[i]).matches) return false; } catch {}
  }
  return true;
}

export function splitTopLevel(s, delim) {
  const out = [];
  let cur = "", dp = 0, db = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\\" && i + 1 < s.length) { cur += c + s[++i]; continue; }
    if (c === "(") dp++; else if (c === ")" && dp) dp--;
    else if (c === "[") db++; else if (c === "]" && db) db--;
    if (c === delim && !dp && !db) { if (cur.trim()) out.push(cur.trim()); cur = ""; }
    else cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function subjectBucket(s) {
  let dp = 0, db = 0, st = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\\" && i + 1 < s.length) { i++; continue; }
    if (c === "(") dp++; else if (c === ")" && dp) dp--;
    else if (c === "[") db++; else if (c === "]" && db) db--;
    else if (!dp && !db && (c === " " || c === ">" || c === "+" || c === "~")) st = i + 1;
  }
  const subj = s.slice(st).trim();
  if (!subj || /:(?:is|where|not|has)\(/i.test(subj) || /\\[0-9a-fA-F]/.test(subj)) return null;
  const u = (x) => x.replace(/\\([^0-9a-fA-F\s])/g, "$1");
  let m = ID_RE.exec(subj);
  if (m) return ["byId", u(m[1])];
  m = CLS_RE.exec(subj);
  if (m) return ["byClass", u(m[1])];
  m = TAG_RE.exec(subj);
  return m ? ["byTag", m[1].toLowerCase()] : null;
}

export function createSelectorBuckets() {
  return { byId: new Map(), byClass: new Map(), byTag: new Map(), universal: [], all: [] };
}

export function addSelectorToBuckets(bk, sel, entry = sel) {
  bk.all.push(entry);
  const b = subjectBucket(sel);
  if (!b) { bk.universal.push(entry); return; }
  const map = bk[b[0]];
  let a = map.get(b[1]);
  if (!a) map.set(b[1], a = []);
  a.push(entry);
}

function collectGroups(el, bk) {
  if (!el.classList) return bk.all.length ? [bk.all] : [];
  const gs = [], add = (g) => g && gs.push(g);
  add(el.id && bk.byId.get(el.id));
  for (let i = 0; i < el.classList.length; i++) add(bk.byClass.get(el.classList[i]));
  add(el.tagName && bk.byTag.get(el.tagName.toLowerCase()));
  if (bk.universal.length) gs.push(bk.universal);
  return gs;
}

export function matchSelectorBuckets(el, bk) {
  if (!el?.matches || !bk) return false;
  for (const g of collectGroups(el, bk)) {
    for (let i = 0; i < g.length; i++) try { if (el.matches(g[i])) return true; } catch {}
  }
  return false;
}

const RECHECK_MS = 250;
const nowMs = () => (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());
const ruleLen = (s) => { try { return (s.cssRules || s.rules)?.length || 0; } catch { return -1; } };
const markTick = (s) => { if (s.tick) return; s.tick = true; const f = () => { s.tick = false; }; typeof queueMicrotask === "function" ? queueMicrotask(f) : Promise.resolve().then(f); };

function captureMeta(doc) {
  const sheets = [], lens = [];
  const add = (l) => { if (l) for (let i = 0; i < l.length; i++) if (l[i] && !isInt(l[i].ownerNode)) { sheets.push(l[i]); lens.push(ruleLen(l[i])); } };
  add(doc?.styleSheets);
  const sc = sheets.length, a = doc?.adoptedStyleSheets || null;
  add(a);
  return { sheets, lens, sc, sl: doc?.styleSheets?.length || 0, ar: a, al: a?.length || 0 };
}

function fastChanged(doc, m) {
  const a = doc?.adoptedStyleSheets || null, al = a?.length || 0;
  if (!m || (doc?.styleSheets?.length || 0) !== m.sl || a !== m.ar || al !== m.al) return true;
  let k = m.sc;
  for (let i = 0; i < al; i++) if (a[i] && !isInt(a[i].ownerNode) && m.sheets[k++] !== a[i]) return true;
  return k !== m.sheets.length;
}

function metaChanged(doc, m) {
  if (!m) return true;
  let k = 0;
  for (const l of [doc?.styleSheets, doc?.adoptedStyleSheets]) if (l) for (let i = 0; i < l.length; i++) {
    const s = l[i];
    if (!s || isInt(s.ownerNode)) continue;
    if (k >= m.sheets.length || m.sheets[k] !== s || (m.lens[k] !== -1 && ruleLen(s) !== m.lens[k])) return true;
    k++;
  }
  return k !== m.sheets.length;
}

function isStyleMut(m) {
  const ok = (n) => n?.nodeType === 1 && !isInt(n) && /^(?:STYLE|LINK)$/i.test(n.tagName || "");
  if (m.type === "attributes") return ok(m.target);
  if (m.type === "characterData") return ok(m.target?.parentNode);
  if (ok(m.target)) return true;
  for (const l of [m.addedNodes, m.removedNodes]) if (l) for (let i = 0; i < l.length; i++) if (ok(l[i])) return true;
  return false;
}

function buildIndex(doc, buildCount) {
  const customProps = new Map(), rootPropNames = new Set(), varBuckets = createSelectorBuckets();
  const varRuleList = [], focusRules = [], mediaBlocks = [];
  let totalRules = 0, varRules = 0;

  walkDocumentStyleSheets(doc, (rule, mediaConds) => {
    totalRules++;
    const st = rule.style, sel = rule.selectorText || "";
    const isRoot = sel.includes(":root") || sel.includes("html") || sel.includes(":host");
    for (let i = 0; i < st.length; i++) {
      const k = st[i];
      if (!k?.startsWith("--") || k.startsWith("--rl-") || k.startsWith("--lr-")) continue;
      const v = st.getPropertyValue(k).trim();
      if (v && (!customProps.has(k) || isRoot)) customProps.set(k, v);
      if (isRoot) rootPropNames.add(k);
    }
    const gp = (p) => st.getPropertyValue?.(p);
    if (/:focus/i.test(sel) || st.outline || st.outlineStyle || st.outlineWidth || gp("outline") || gp("outline-style") || gp("outline-width")) {
      focusRules.push({ selectorText: sel, style: st });
    }
    const css = String(st.cssText || "");
    if (!css.includes("var(--")) return;
    const varNames = [];
    VAR_RE.lastIndex = 0;
    let m;
    while ((m = VAR_RE.exec(css))) {
      if (!m[1].startsWith("--rl-") && !m[1].startsWith("--lr-") && !varNames.includes(m[1])) varNames.push(m[1]);
    }
    if (!varNames.length) return;
    varRules++;
    varRuleList.push({ rule, mediaConds });
    for (const selector of splitTopLevel(sel, ",")) addSelectorToBuckets(varBuckets, selector, { selector, varNames, mediaConds });
  }, (cond, cssRules) => mediaBlocks.push({ cond, cssRules }));

  return {
    customProps, rootPropNames, varBuckets, varRuleList, focusRules, mediaBlocks,
    pseudoRules: null, rootValueMap: null, stats: { totalRules, varRules, buildCount },
  };
}

export function getCssomIndex(doc) {
  if (!doc) return buildIndex(null, 0);
  let s = CACHE.get(doc);
  if (!s) {
    s = { dirty: true, meta: null, index: null, buildCount: 0, obs: null, at: -Infinity, tick: false };
    if (typeof MutationObserver === "function" && doc.head) {
      try {
        s.obs = new MutationObserver((ms) => { for (let i = 0; i < ms.length; i++) if (isStyleMut(ms[i])) { s.dirty = true; s.tick = false; break; } });
        s.obs.observe(doc.head, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["href", "media", "disabled"] });
      } catch {}
    }
    CACHE.set(doc, s);
  }
  if (!s.dirty && s.index) {
    if (s.tick) return s.index;
    const t = nowMs(), fd = fastChanged(doc, s.meta);
    if (s.obs && !fd && t - s.at < RECHECK_MS) { markTick(s); return s.index; }
    if (!metaChanged(doc, s.meta)) {
      if (fd && s.meta) { s.meta.sl = doc?.styleSheets?.length || 0; s.meta.ar = doc?.adoptedStyleSheets || null; s.meta.al = doc?.adoptedStyleSheets?.length || 0; }
      s.at = t; markTick(s); return s.index;
    }
  }
  s.index = buildIndex(doc, ++s.buildCount);
  s.meta = captureMeta(doc);
  s.dirty = false;
  s.at = nowMs();
  markTick(s);
  return s.index;
}

export function queryMatchingVarTokens(el, doc, max = 10) {
  if (!el?.matches || !doc) return [];
  const win = doc.defaultView || (typeof window !== "undefined" ? window : null);
  const out = [], seen = new Set();
  for (const arr of collectGroups(el, getCssomIndex(doc).varBuckets)) {
    for (let i = 0; i < arr.length && out.length < max; i++) {
      const e = arr[i];
      if (!matchesMediaConds(e.mediaConds, win)) continue;
      try { if (!el.matches(e.selector)) continue; } catch { continue; }
      for (let j = 0; j < e.varNames.length && out.length < max; j++) {
        const v = e.varNames[j];
        if (!seen.has(v)) { seen.add(v); out.push(v); }
      }
    }
  }
  return out;
}

export function invalidateCssomIndex(doc) {
  const s = doc && CACHE.get(doc);
  if (s) { s.dirty = true; s.tick = false; }
}

export function disposeCssomIndex(doc) {
  const s = doc && CACHE.get(doc);
  if (!s) return;
  try { s.obs?.disconnect(); } catch {}
  CACHE.delete(doc);
}
