const CACHE = new WeakMap();
const VAR_REF_RE = /var\(\s*(--[A-Za-z0-9_-]+)/g;
const ID_RE = /(?:^|[^\\])#((?:\\[^0-9a-fA-F\s]|[A-Za-z0-9_-])+)/;
const CLS_RE = /(?:^|[^\\])\.((?:\\[^0-9a-fA-F\s]|[A-Za-z0-9_-])+)/;
const TAG_RE = /^([A-Za-z][A-Za-z0-9-]*)(?=$|[:[])/;

function isInternalSheet(sheet) {
  const n = sheet?.ownerNode;
  return Boolean(n && (n.dataset?.rlForce === "1" || String(n.id || "").startsWith("dsh-redline")));
}

export function walkCssRules(rules, visit, mediaConds = [], depth = 0) {
  if (!rules || depth > 12) return;
  for (let i = 0; i < rules.length; i += 1) {
    const r = rules[i];
    if (!r) continue;
    if (r.type === 3 && r.styleSheet) {
      try { walkCssRules(r.styleSheet.cssRules, visit, mediaConds, depth + 1); } catch {}
      continue;
    }
    if (r.style && typeof r.selectorText === "string") {
      visit(r, mediaConds);
      if (r.cssRules?.length) walkCssRules(r.cssRules, visit, mediaConds, depth + 1);
      continue;
    }
    if (r.cssRules?.length) {
      const m = (r.type === 4 || r.media) ? String(r.conditionText || r.media?.mediaText || "").trim() : "";
      walkCssRules(r.cssRules, visit, m ? [...mediaConds, m] : mediaConds, depth + 1);
    }
  }
}

export function walkDocumentStyleSheets(doc, visit) {
  if (!doc) return;
  const lists = [doc.styleSheets, doc.adoptedStyleSheets];
  for (const list of lists) {
    if (!list) continue;
    for (let i = 0; i < list.length; i += 1) {
      const sheet = list[i];
      if (!sheet || isInternalSheet(sheet)) continue;
      let rules;
      try { rules = sheet.cssRules; } catch { continue; }
      if (rules) walkCssRules(rules, visit);
    }
  }
}

export function matchesMediaConds(conds, win) {
  if (!conds?.length || typeof win?.matchMedia !== "function") return true;
  for (let i = 0; i < conds.length; i += 1) {
    try {
      if (!win.matchMedia(conds[i]).matches) return false;
    } catch {}
  }
  return true;
}

function splitTopLevel(str, delim) {
  const out = [];
  let cur = "";
  let dp = 0;
  let db = 0;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (ch === "\\" && i + 1 < str.length) { cur += ch + str[++i]; continue; }
    if (ch === "(") dp += 1;
    else if (ch === ")" && dp > 0) dp -= 1;
    else if (ch === "[") db += 1;
    else if (ch === "]" && db > 0) db -= 1;
    if (ch === delim && dp === 0 && db === 0) {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function subjectBucket(sel) {
  let dp = 0;
  let db = 0;
  let start = 0;
  for (let i = 0; i < sel.length; i += 1) {
    const ch = sel[i];
    if (ch === "\\" && i + 1 < sel.length) { i += 1; continue; }
    if (ch === "(") dp += 1;
    else if (ch === ")" && dp > 0) dp -= 1;
    else if (ch === "[") db += 1;
    else if (ch === "]" && db > 0) db -= 1;
    else if (dp === 0 && db === 0 && (ch === " " || ch === ">" || ch === "+" || ch === "~")) start = i + 1;
  }
  const subj = sel.slice(start).trim();
  if (!subj || /:(?:is|where|not|has)\(/i.test(subj) || /\\[0-9a-fA-F]/.test(subj)) return null;
  const unesc = (s) => s.replace(/\\([^0-9a-fA-F\s])/g, "$1");
  const idM = ID_RE.exec(subj);
  if (idM) return { k: "id", v: unesc(idM[1]) };
  const clsM = CLS_RE.exec(subj);
  if (clsM) return { k: "cls", v: unesc(clsM[1]) };
  const tagM = TAG_RE.exec(subj);
  if (tagM) return { k: "tag", v: tagM[1].toLowerCase() };
  return null;
}

function pushMap(map, key, item) {
  let arr = map.get(key);
  if (!arr) { arr = []; map.set(key, arr); }
  arr.push(item);
}

function captureSheetMeta(doc) {
  const sheets = [];
  const lens = [];
  for (const list of [doc.styleSheets, doc.adoptedStyleSheets]) {
    if (!list) continue;
    for (let i = 0; i < list.length; i += 1) {
      const s = list[i];
      if (!s || isInternalSheet(s)) continue;
      sheets.push(s);
      let len = -1;
      try { len = s.cssRules ? s.cssRules.length : 0; } catch {}
      lens.push(len);
    }
  }
  return { sheets, lens };
}

function sameSheetMeta(a, b) {
  if (!a || !b || a.sheets.length !== b.sheets.length) return false;
  for (let i = 0; i < a.sheets.length; i += 1) {
    if (a.sheets[i] !== b.sheets[i] || a.lens[i] !== b.lens[i]) return false;
  }
  return true;
}

function isStyleMutation(m) {
  const isRel = (n) => {
    if (!n || n.nodeType !== 1) return false;
    if (n.dataset?.rlForce === "1" || String(n.id || "").startsWith("dsh-redline")) return false;
    const t = (n.tagName || "").toUpperCase();
    return t === "STYLE" || t === "LINK";
  };
  if (m.type === "attributes") return isRel(m.target);
  if (m.type === "characterData") return isRel(m.target?.parentNode);
  if (isRel(m.target)) return true;
  for (const list of [m.addedNodes, m.removedNodes]) {
    if (!list) continue;
    for (let i = 0; i < list.length; i += 1) if (isRel(list[i])) return true;
  }
  return false;
}

function buildIndex(doc, buildCount) {
  const customProps = new Map();
  const rootPropNames = new Set();
  const byId = new Map();
  const byClass = new Map();
  const byTag = new Map();
  const universal = [];
  let totalRules = 0;
  let varRules = 0;

  walkDocumentStyleSheets(doc, (rule, mediaConds) => {
    totalRules += 1;
    const st = rule.style;
    const selText = rule.selectorText || "";
    const isRoot = selText.includes(":root") || selText.includes("html") || selText.includes(":host");

    for (let i = 0; i < st.length; i += 1) {
      const name = st[i];
      if (!name || !name.startsWith("--") || name.startsWith("--rl-") || name.startsWith("--lr-")) continue;
      const val = st.getPropertyValue(name).trim();
      if (val && (!customProps.has(name) || isRoot)) customProps.set(name, val);
      if (isRoot) rootPropNames.add(name);
    }

    const cssText = String(st.cssText || "");
    if (!cssText.includes("var(--")) return;
    const varNames = [];
    VAR_REF_RE.lastIndex = 0;
    let m;
    while ((m = VAR_REF_RE.exec(cssText)) !== null) {
      if (!m[1].startsWith("--rl-") && !m[1].startsWith("--lr-") && !varNames.includes(m[1])) varNames.push(m[1]);
    }
    if (!varNames.length) return;
    varRules += 1;

    for (const sel of splitTopLevel(selText, ",")) {
      const entry = { selector: sel, varNames, mediaConds };
      const b = subjectBucket(sel);
      if (!b) universal.push(entry);
      else if (b.k === "id") pushMap(byId, b.v, entry);
      else if (b.k === "cls") pushMap(byClass, b.v, entry);
      else pushMap(byTag, b.v, entry);
    }
  });

  return {
    customProps,
    rootPropNames,
    varBuckets: { byId, byClass, byTag, universal },
    pseudoRules: null,
    rootValueMap: null,
    stats: { totalRules, varRules, buildCount },
  };
}

export function getCssomIndex(doc) {
  if (!doc) return buildIndex(null, 0);
  let state = CACHE.get(doc);
  if (!state) {
    state = { dirty: true, meta: null, index: null, buildCount: 0, observer: null };
    if (typeof MutationObserver === "function" && doc.head) {
      try {
        const obs = new MutationObserver((muts) => {
          for (let i = 0; i < muts.length; i += 1) {
            if (isStyleMutation(muts[i])) { state.dirty = true; break; }
          }
        });
        obs.observe(doc.head, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["href", "media", "disabled"] });
        state.observer = obs;
      } catch {}
    }
    CACHE.set(doc, state);
  }
  const meta = captureSheetMeta(doc);
  if (state.dirty || !state.index || !sameSheetMeta(state.meta, meta)) {
    state.buildCount += 1;
    state.index = buildIndex(doc, state.buildCount);
    state.meta = meta;
    state.dirty = false;
  }
  return state.index;
}

export function queryMatchingVarTokens(el, doc, maxTokens = 10) {
  if (!el || !doc || typeof el.matches !== "function") return [];
  const { varBuckets } = getCssomIndex(doc);
  const win = doc.defaultView || (typeof window !== "undefined" ? window : null);
  const groups = [];
  if (el.id) { const g = varBuckets.byId.get(el.id); if (g) groups.push(g); }
  const cl = el.classList;
  if (cl) {
    for (let i = 0; i < cl.length; i += 1) {
      const g = varBuckets.byClass.get(cl[i]);
      if (g) groups.push(g);
    }
  }
  const tag = (el.tagName || "").toLowerCase();
  if (tag) { const g = varBuckets.byTag.get(tag); if (g) groups.push(g); }
  if (varBuckets.universal.length) groups.push(varBuckets.universal);

  const out = [];
  const seen = new Set();
  for (let g = 0; g < groups.length && out.length < maxTokens; g += 1) {
    const arr = groups[g];
    for (let i = 0; i < arr.length && out.length < maxTokens; i += 1) {
      const entry = arr[i];
      if (!matchesMediaConds(entry.mediaConds, win)) continue;
      let hit = false;
      try { hit = el.matches(entry.selector); } catch { continue; }
      if (!hit) continue;
      for (let j = 0; j < entry.varNames.length && out.length < maxTokens; j += 1) {
        const v = entry.varNames[j];
        if (!seen.has(v)) { seen.add(v); out.push(v); }
      }
    }
  }
  return out;
}

export function invalidateCssomIndex(doc) {
  const s = doc && CACHE.get(doc);
  if (s) s.dirty = true;
}

export function disposeCssomIndex(doc) {
  const s = doc && CACHE.get(doc);
  if (!s) return;
  try { s.observer?.disconnect(); } catch {}
  CACHE.delete(doc);
}
