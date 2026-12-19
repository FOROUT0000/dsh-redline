export const BASELINE_DB_NAME = "dsh-redline-baselines";
export const BASELINE_STORE_NAME = "snapshots";
export const BASELINE_DB_VERSION = 2;
export const BASELINE_LS_KEY = "rl:baselines:v1";
export const BASELINE_MAX_PER_PAGE = 12;
export const BASELINE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function pageKeyOf(urlLike) {
  const raw = typeof urlLike === "string" ? urlLike.trim() : "";
  if (!raw) return "/";
  try {
    const p = new URL(raw, "http://localhost");
    return `${p.origin}${p.pathname.replace(/\/+$/, "") || "/"}`;
  } catch {
    return raw.split("#")[0].split("?")[0].replace(/\/+$/, "") || "/";
  }
}

export function isBlobLike(v) {
  return Boolean(v && typeof v === "object" && v.size > 0 && ((typeof Blob !== "undefined" && v instanceof Blob) || typeof v.arrayBuffer === "function"));
}

export function hasBaselineMedia(r) {
  return Boolean(r && typeof r.id === "string" && r.id && ((typeof r.dataUrl === "string" && r.dataUrl) || isBlobLike(r.imageBlob)));
}

export function dataUrlToBlob(dataUrl) {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:") || typeof Blob === "undefined") return null;
  const c = dataUrl.indexOf(",");
  if (c <= 5) return null;
  const hdr = dataUrl.slice(5, c);
  const body = dataUrl.slice(c + 1);
  if (!body) return null;
  const type = hdr.replace(/;base64$/i, "").split(";")[0].trim() || "application/octet-stream";
  try {
    if (/;base64$/i.test(hdr)) {
      if (typeof atob !== "function") return null;
      const bin = atob(body.replace(/\s+/g, ""));
      if (!bin.length) return null;
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) u8[i] = bin.charCodeAt(i);
      return new Blob([u8], { type });
    }
    const text = decodeURIComponent(body);
    return text ? new Blob([text], { type }) : null;
  } catch {
    return null;
  }
}

export function blobToDataUrl(blob) {
  if (!isBlobLike(blob) || typeof FileReader !== "function") return Promise.resolve("");
  return new Promise((res) => {
    try {
      const fr = new FileReader();
      fr.onload = () => res(typeof fr.result === "string" ? fr.result : "");
      fr.onerror = () => res("");
      fr.readAsDataURL(blob);
    } catch { res(""); }
  });
}

export async function resolveBaselineDataUrl(rec) {
  if (!rec || typeof rec !== "object") return "";
  const u = typeof rec.dataUrl === "string" ? rec.dataUrl : "";
  if (u.startsWith("data:")) return u;
  const b = isBlobLike(rec._imageBlob) ? rec._imageBlob : isBlobLike(rec.imageBlob) ? rec.imageBlob : null;
  if (b) { const d = await blobToDataUrl(b); if (d) return d; }
  if (u.startsWith("blob:") && typeof fetch === "function") {
    try { const r = await fetch(u); if (r.ok) { const d = await blobToDataUrl(await r.blob()); if (d) return d; } } catch {}
  }
  return u;
}

const origStates = new WeakMap();
const ORIG_ATTR = "data-rl-orig-snap";
const ORIG_CSS_ID = "dsh-redline-orig-snap-style";
const readProp = (s, p) => ({ value: s?.getPropertyValue?.(p) || "", priority: s?.getPropertyPriority?.(p) || "" });
const writeProp = (s, p, v) => { if (v?.value) s.setProperty(p, v.value, v.priority || ""); else s.removeProperty(p); };
const readAttr = (el, n) => ({ had: Boolean(el?.hasAttribute?.(n)), value: el?.getAttribute ? el.getAttribute(n) : null });
const writeAttr = (el, n, v) => { if (v?.had && v.value !== null) el?.setAttribute?.(n, v.value); else el?.removeAttribute?.(n); };
const origEntry = (el) => {
  if (!el || typeof el !== "object") return null;
  let e = origStates.get(el);
  if (!e) origStates.set(el, (e = { styles: new Map(), attrs: new Map(), text: null }));
  return e;
};

export function recordOriginalStyleProp(el, prop) {
  if (!el?.style || typeof prop !== "string" || !prop) return;
  const e = origEntry(el);
  if (e && !e.styles.has(prop)) e.styles.set(prop, readProp(el.style, prop));
}

export function recordOriginalText(el, node) {
  if (!el || !node || typeof node !== "object") return;
  const e = origEntry(el);
  if (e && !e.text) e.text = { node, value: node.nodeValue };
}

export function recordOriginalAttr(el, name) {
  if (!el || typeof name !== "string" || !name) return;
  const e = origEntry(el);
  if (e && !e.attrs.has(name)) e.attrs.set(name, readAttr(el, name));
}

export function hasOriginalStateMutations(el) {
  const e = el && typeof el === "object" ? origStates.get(el) : null;
  if (!e) return false;
  if (el.style) {
    for (const [p, o] of e.styles) {
      const c = readProp(el.style, p);
      if (c.value !== o.value || c.priority !== o.priority) return true;
    }
  }
  if (e.text?.node && e.text.node.nodeValue !== e.text.value) return true;
  for (const [n, o] of e.attrs) {
    const c = readAttr(el, n);
    if (c.had !== o.had || c.value !== o.value) return true;
  }
  return false;
}

const wait2Raf = () =>
  typeof requestAnimationFrame === "function"
    ? new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    : Promise.resolve();

export async function withOriginalElementState(el, fn, opt = {}) {
  if (typeof fn !== "function" || !el || el.isConnected === false) return null;
  const e = origStates.get(el);
  if (!e || !hasOriginalStateMutations(el)) return await fn();
  const wait = typeof opt.waitPaint === "function" ? opt.waitPaint : wait2Raf;
  const curStyles = new Map();
  if (el.style) for (const p of e.styles.keys()) curStyles.set(p, readProp(el.style, p));
  const curText = e.text?.node ? e.text.node.nodeValue : null;
  const curAttrs = new Map();
  for (const n of e.attrs.keys()) curAttrs.set(n, readAttr(el, n));
  const prevTr = readProp(el.style, "transition");
  const doc = el.ownerDocument || (typeof document !== "undefined" ? document : null);
  let marked = false;
  if (el.setAttribute && doc?.createElement && (doc.head || doc.documentElement)) {
    try {
      if (!doc.getElementById?.(ORIG_CSS_ID)) {
        const st = doc.createElement("style");
        st.id = ORIG_CSS_ID;
        st.textContent = `[${ORIG_ATTR}="1"],[${ORIG_ATTR}="1"] *{transition:none!important;animation:none!important;}`;
        (doc.head || doc.documentElement).appendChild(st);
      }
      el.setAttribute(ORIG_ATTR, "1");
      marked = true;
    } catch {}
  }
  el.style?.setProperty?.("transition", "none", "important");
  try {
    if (el.style) for (const [p, o] of e.styles) if (p !== "transition") writeProp(el.style, p, o);
    if (e.text?.node) e.text.node.nodeValue = e.text.value;
    for (const [n, o] of e.attrs) writeAttr(el, n, o);
    void el.offsetWidth;
    await wait();
    return await fn();
  } finally {
    if (el.style) for (const [p, c] of curStyles) if (p !== "transition") writeProp(el.style, p, c);
    if (e.text?.node && curText !== null) e.text.node.nodeValue = curText;
    for (const [n, c] of curAttrs) writeAttr(el, n, c);
    void el.offsetWidth;
    await wait();
    if (el.style) writeProp(el.style, "transition", e.styles.has("transition") ? curStyles.get("transition") : prevTr);
    if (marked) try { el.removeAttribute(ORIG_ATTR); } catch {}
  }
}

export function restoreOriginalElementState(el) {
  const e = el && typeof el === "object" ? origStates.get(el) : null;
  if (!e) return false;
  origStates.delete(el);
  if (el.isConnected === false) return false;
  if (el.style) for (const [p, o] of e.styles) writeProp(el.style, p, o);
  if (e.text?.node) e.text.node.nodeValue = e.text.value;
  for (const [n, o] of e.attrs) writeAttr(el, n, o);
  return true;
}

const normTargets = (entry) => {
  const out = [];
  const push = (t) => { if (t && typeof t === "object" && !out.includes(t)) out.push(t); };
  if (entry?.target) push(entry.target);
  if (Array.isArray(entry?.targets)) for (const t of entry.targets) push(t);
  return out;
};

export function createPinEffectTracker() {
  let entries = [];
  const safeCall = (fn) => { if (typeof fn === "function") try { fn(); } catch {} };
  return {
    register(id, entry) {
      if (!id || !entry || typeof entry.revert !== "function") return;
      entries = entries.filter((e) => e.id !== id);
      entries.push({ ...entry, id, targets: normTargets(entry) });
    },
    get: (id) => entries.find((e) => e.id === id) || null,
    size: () => entries.length,
    remove(ids) {
      const list = Array.isArray(ids) ? ids : ids instanceof Set ? [...ids] : ids ? [ids] : [];
      if (!list.length || !entries.length) return { removed: [], revertedCount: 0 };
      const idSet = new Set(list);
      const minIdx = entries.findIndex((e) => idSet.has(e.id));
      if (minIdx === -1) return { removed: [], revertedCount: 0 };
      for (let i = entries.length - 1; i >= minIdx; i -= 1) safeCall(entries[i].revert);
      const tail = entries.slice(minIdx);
      entries = entries.slice(0, minIdx);
      const removed = [];
      const kept = [];
      for (const e of tail) {
        if (idSet.has(e.id)) removed.push(e);
        else kept.push(e);
      }
      for (const e of kept) {
        entries.push(e);
        safeCall(e.reapply);
      }
      const activeTargets = new Set();
      for (const e of entries) for (const t of e.targets) activeTargets.add(t);
      for (const e of removed) {
        for (const t of e.targets) {
          if (!activeTargets.has(t)) restoreOriginalElementState(t);
        }
      }
      return { removed, revertedCount: removed.length };
    },
    restore(entry) {
      if (!entry?.id || typeof entry.revert !== "function") return false;
      const item = { ...entry, targets: normTargets(entry) };
      entries = entries.filter((e) => e.id !== item.id);
      entries.push(item);
      safeCall(item.reapply);
      return true;
    },
    clear() {
      const all = entries;
      entries = [];
      for (let i = all.length - 1; i >= 0; i -= 1) safeCall(all[i].revert);
      for (const e of all) for (const t of e.targets) restoreOriginalElementState(t);
    },
  };
}

export function selectBaselinesForRemovedPins(baselines, removedPins, remainingPins = []) {
  if (!Array.isArray(baselines) || !baselines.length || !Array.isArray(removedPins) || !removedPins.length) {
    return { toRemove: [], toRebind: [] };
  }
  const removedIds = new Set();
  const removedSelectors = new Set();
  for (const p of removedPins) {
    if (p?.id) removedIds.add(p.id);
    if (p?.selector) removedSelectors.add(p.selector);
  }
  const remainingBySel = new Map();
  for (const p of Array.isArray(remainingPins) ? remainingPins : []) {
    if (p?.selector && !removedIds.has(p.id) && !remainingBySel.has(p.selector)) {
      remainingBySel.set(p.selector, p);
    }
  }
  const toRemove = [];
  const toRebind = [];
  for (const b of baselines) {
    if (!b?.id) continue;
    const direct = Boolean(b.pinId && removedIds.has(b.pinId));
    const selMatch = Boolean(b.selector && removedSelectors.has(b.selector));
    if (!direct && !selMatch) continue;
    const survivor = b.selector ? remainingBySel.get(b.selector) : null;
    if (survivor) {
      if (direct) toRebind.push({ baseline: b, pinId: survivor.id, pinIndex: survivor.index ?? null });
    } else if (direct || !b.pinId) {
      toRemove.push(b);
    }
  }
  return { toRemove, toRebind };
}

export function serializeBaselineForIdb(rec) {
  if (!rec || typeof rec !== "object") return null;
  const { dataUrl, thumbUrl, imageBlob: curBlob, thumbBlob: curThumb, ...meta } = rec;
  const imageBlob = isBlobLike(curBlob) ? curBlob : dataUrlToBlob(dataUrl);
  if (!imageBlob) return { ...meta, dataUrl: dataUrl || "", thumbUrl: thumbUrl || "" };
  const row = { ...meta, imageBlob };
  if (isBlobLike(curThumb)) {
    row.thumbBlob = curThumb;
  } else if (thumbUrl && thumbUrl !== dataUrl) {
    const tb = dataUrlToBlob(thumbUrl);
    if (tb) row.thumbBlob = tb;
    else row.thumbUrl = thumbUrl;
  }
  return row;
}

export function createBaselineRecord(i = {}) {
  const now = Number.isFinite(i.capturedAt) ? Number(i.capturedAt) : Date.now();
  const s = (v) => (typeof v === "string" ? v : "");
  const r = {
    id: s(i.id) || `base_${now}_${Math.random().toString(36).slice(2, 7)}`,
    pinId: s(i.pinId),
    pinIndex: Number.isFinite(i.pinIndex) ? Number(i.pinIndex) : null,
    pageKey: pageKeyOf(i.pageKey || i.pageUrl || ""),
    selector: s(i.selector),
    label: s(i.label),
    component: s(i.component),
    source: i.source && typeof i.source === "object" ? i.source : null,
    comment: s(i.comment),
    dataUrl: s(i.dataUrl),
    thumbUrl: s(i.thumbUrl),
    width: Number(i.width) || 0,
    height: Number(i.height) || 0,
    offsetX: Number.isFinite(i.offsetX) ? Number(i.offsetX) : 28,
    offsetY: Number.isFinite(i.offsetY) ? Number(i.offsetY) : 28,
    elWidth: Number(i.elWidth) || 0,
    elHeight: Number(i.elHeight) || 0,
    capturedAt: now,
    viewport: i.viewport && typeof i.viewport === "object" ? i.viewport : null,
  };
  if (isBlobLike(i.imageBlob)) r.imageBlob = i.imageBlob;
  if (isBlobLike(i.thumbBlob)) r.thumbBlob = i.thumbBlob;
  return r;
}

export function partitionPageBaselines(list, opt = {}) {
  const cap = Number.isFinite(opt.maxPerPage) ? Math.max(1, Number(opt.maxPerPage)) : BASELINE_MAX_PER_PAGE;
  const age = Number.isFinite(opt.maxAgeMs) ? Math.max(1000, Number(opt.maxAgeMs)) : BASELINE_MAX_AGE_MS;
  const now = Number.isFinite(opt.now) ? Number(opt.now) : Date.now();
  if (!Array.isArray(list) || !list.length) return { kept: [], removedIds: [] };
  const removedIds = [];
  const valid = [];
  for (const r of list) {
    if (!hasBaselineMedia(r) || now - (Number(r.capturedAt) || 0) > age) {
      if (r?.id) removedIds.push(r.id);
    } else valid.push(r);
  }
  valid.sort((a, b) => (Number(b.capturedAt) || 0) - (Number(a.capturedAt) || 0));
  for (let i = cap; i < valid.length; i += 1) removedIds.push(valid[i].id);
  return { kept: valid.slice(0, cap), removedIds };
}

export function pruneBaselines(list, opt = {}) {
  const cap = Number.isFinite(opt.maxPerPage) ? Math.max(1, Number(opt.maxPerPage)) : BASELINE_MAX_PER_PAGE;
  const age = Number.isFinite(opt.maxAgeMs) ? Math.max(1000, Number(opt.maxAgeMs)) : BASELINE_MAX_AGE_MS;
  const now = Number.isFinite(opt.now) ? Number(opt.now) : Date.now();
  if (!Array.isArray(list) || !list.length) return [];
  const counts = new Map();
  const kept = [];
  for (const r of list.filter((x) => hasBaselineMedia(x) && now - (Number(x.capturedAt) || 0) <= age).sort((a, b) => (Number(b.capturedAt) || 0) - (Number(a.capturedAt) || 0))) {
    const k = pageKeyOf(r.pageKey || "/");
    const n = counts.get(k) || 0;
    if (n < cap) { counts.set(k, n + 1); kept.push(r); }
  }
  return kept;
}

export function findBaselineForPin(list, pin) {
  if (!Array.isArray(list) || !list.length || !pin) return null;
  return (pin.id && list.find((b) => b.pinId === pin.id)) || (pin.selector && list.find((b) => b.selector === pin.selector)) || null;
}

const hasIdx = (st, n) => Boolean(st?.indexNames && (typeof st.indexNames.contains === "function" ? st.indexNames.contains(n) : Array.from(st.indexNames).includes(n)));
const idbReq = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error || new Error("IDB error")); });
const txDone = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = tx.onabort = () => rej(tx.error || new Error("IDB tx failed")); });

function openBaselineDb(factory) {
  const idb = factory || (typeof globalThis.indexedDB !== "undefined" ? globalThis.indexedDB : null);
  if (typeof idb?.open !== "function") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = idb.open(BASELINE_DB_NAME, BASELINE_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        const st = db.objectStoreNames.contains(BASELINE_STORE_NAME)
          ? req.transaction.objectStore(BASELINE_STORE_NAME)
          : db.createObjectStore(BASELINE_STORE_NAME, { keyPath: "id" });
        if (!hasIdx(st, "by_pageKey")) st.createIndex("by_pageKey", "pageKey", { unique: false });
        if (!hasIdx(st, "by_pinId")) st.createIndex("by_pinId", "pinId", { unique: false });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function createLocalStorageAdapter(s) {
  return {
    async getAll() {
      try { const p = JSON.parse(s.getItem(BASELINE_LS_KEY) || "[]"); return Array.isArray(p) ? p : []; } catch { return []; }
    },
    async putAll(recs) {
      const t = pruneBaselines(recs, { maxPerPage: 6 });
      try { s.setItem(BASELINE_LS_KEY, JSON.stringify(t)); } catch { try { s.setItem(BASELINE_LS_KEY, JSON.stringify(t.slice(0, 2))); } catch {} }
    },
  };
}

export function createBaselineStore(options = {}) {
  const maxPerPage = Number.isFinite(options.maxPerPage) ? Number(options.maxPerPage) : BASELINE_MAX_PER_PAGE;
  const maxAgeMs = Number.isFinite(options.maxAgeMs) ? Number(options.maxAgeMs) : BASELINE_MAX_AGE_MS;
  const customAdapter = options.adapter || null;
  const urlApi = options.urlApi || (typeof globalThis.URL !== "undefined" ? globalThis.URL : null);
  const nowFn = typeof options.now === "function" ? options.now : () => Date.now();

  let dbPromise = null;
  let dbInst = null;
  let fb = null;
  let mem = [];
  const urls = new Map();

  function revoke(id) {
    const e = urls.get(id);
    if (!e) return;
    urls.delete(id);
    if (typeof urlApi?.revokeObjectURL !== "function") return;
    try {
      if (e.dataUrl) urlApi.revokeObjectURL(e.dataUrl);
      if (e.thumbOwned && e.thumbUrl && e.thumbUrl !== e.dataUrl) urlApi.revokeObjectURL(e.thumbUrl);
    } catch {}
  }

  function hydrate(row) {
    if (!row || typeof row !== "object") return null;
    if (!isBlobLike(row.imageBlob)) {
      const { imageBlob: _a, thumbBlob: _b, ...rest } = row;
      const dataUrl = typeof rest.dataUrl === "string" ? rest.dataUrl : "";
      return { ...rest, dataUrl, thumbUrl: (typeof rest.thumbUrl === "string" && rest.thumbUrl) || dataUrl };
    }
    const { imageBlob, thumbBlob, ...meta } = row;
    const attachBlob = (rec) => {
      try {
        Object.defineProperty(rec, "_imageBlob", { value: imageBlob, enumerable: false, configurable: true });
      } catch {}
      return rec;
    };
    if (typeof urlApi?.createObjectURL !== "function") return attachBlob({ ...meta, dataUrl: meta.dataUrl || "", thumbUrl: meta.thumbUrl || "" });
    const sig = `${Number(meta.capturedAt) || 0}:${imageBlob.size}:${isBlobLike(thumbBlob) ? thumbBlob.size : 0}`;
    const prev = urls.get(meta.id);
    if (prev?.sig === sig) return attachBlob({ ...meta, dataUrl: prev.dataUrl, thumbUrl: prev.thumbUrl });
    if (prev) revoke(meta.id);
    const dataUrl = urlApi.createObjectURL(imageBlob);
    const thumbOwned = isBlobLike(thumbBlob);
    const thumbUrl = thumbOwned ? urlApi.createObjectURL(thumbBlob) : (meta.thumbUrl || dataUrl);
    urls.set(meta.id, { dataUrl, thumbUrl, thumbOwned, sig });
    return attachBlob({ ...meta, dataUrl, thumbUrl });
  }

  function getFallback() {
    if (fb) return fb;
    if (customAdapter) return (fb = customAdapter);
    try { if (globalThis.localStorage) return (fb = createLocalStorageAdapter(globalThis.localStorage)); } catch {}
    return (fb = { async getAll() { return [...mem]; }, async putAll(r) { mem = [...r]; } });
  }

  const getDb = () => (customAdapter ? Promise.resolve(null) : (dbPromise ||= openBaselineDb(options.indexedDB).then((d) => ((dbInst = d), d))));
  const pageQuery = async (st, key, keysOnly) =>
    hasIdx(st, "by_pageKey")
      ? (await idbReq(st.index("by_pageKey")[keysOnly ? "getAllKeys" : "getAll"](key))) || []
      : ((await idbReq(st.getAll())) || []).filter((r) => pageKeyOf(r.pageKey) === key).map((r) => (keysOnly ? r.id : r));
  const writeFb = async (recs) => {
    const p = pruneBaselines(recs, { maxPerPage, maxAgeMs, now: nowFn() });
    await getFallback().putAll(p);
    return p;
  };

  return {
    async listForPage(urlOrKey) {
      const key = pageKeyOf(urlOrKey);
      const db = await getDb();
      if (db) {
        try {
          const rows = await pageQuery(db.transaction(BASELINE_STORE_NAME, "readonly").objectStore(BASELINE_STORE_NAME), key, false);
          const { kept, removedIds } = partitionPageBaselines(rows, { maxPerPage, maxAgeMs, now: nowFn() });
          if (removedIds.length) {
            const tx = db.transaction(BASELINE_STORE_NAME, "readwrite");
            const st = tx.objectStore(BASELINE_STORE_NAME);
            for (const id of removedIds) st.delete(id);
            await txDone(tx);
            for (const id of removedIds) revoke(id);
          }
          return kept.map(hydrate).filter(Boolean);
        } catch {}
      }
      return pruneBaselines(await getFallback().getAll(), { maxPerPage, maxAgeMs, now: nowFn() }).filter((r) => pageKeyOf(r.pageKey) === key);
    },

    async save(input) {
      const rec = createBaselineRecord(input);
      if (!hasBaselineMedia(rec)) return null;
      const db = await getDb();
      if (db) {
        try {
          const payload = serializeBaselineForIdb(rec);
          const tx = db.transaction(BASELINE_STORE_NAME, "readwrite");
          const st = tx.objectStore(BASELINE_STORE_NAME);
          const del = new Set();
          const rem = [];
          for (const row of await pageQuery(st, rec.pageKey, false)) {
            if (!row?.id) continue;
            if (row.id === rec.id || (rec.pinId && row.pinId === rec.pinId) || (rec.selector && row.selector === rec.selector)) {
              if (row.id !== rec.id) del.add(row.id);
            } else rem.push(row);
          }
          if (rec.pinId && hasIdx(st, "by_pinId")) {
            for (const k of (await idbReq(st.index("by_pinId").getAllKeys(rec.pinId))) || []) if (k && k !== rec.id) del.add(k);
          }
          const { kept, removedIds } = partitionPageBaselines([payload, ...rem], { maxPerPage, maxAgeMs, now: nowFn() });
          for (const rid of removedIds) if (rid && rid !== rec.id) del.add(rid);
          for (const id of del) st.delete(id);
          if (kept.some((r) => r.id === rec.id)) st.put(payload);
          await txDone(tx);
          for (const id of del) revoke(id);
          return hydrate(payload);
        } catch {}
      }
      const next = (await getFallback().getAll()).filter(
        (r) => r.id !== rec.id && !(rec.pinId && r.pinId === rec.pinId) && !(rec.selector && pageKeyOf(r.pageKey) === rec.pageKey && r.selector === rec.selector)
      );
      next.unshift(rec);
      return (await writeFb(next)).find((r) => r.id === rec.id) || rec;
    },

    async remove(id) {
      if (!id) return false;
      const db = await getDb();
      if (db) {
        try {
          const tx = db.transaction(BASELINE_STORE_NAME, "readwrite");
          const st = tx.objectStore(BASELINE_STORE_NAME);
          const keys = new Set();
          const direct = await idbReq(st.get(id));
          if (direct?.id) keys.add(direct.id);
          if (hasIdx(st, "by_pinId")) {
            for (const k of (await idbReq(st.index("by_pinId").getAllKeys(id))) || []) if (k) keys.add(k);
          } else {
            for (const r of (await idbReq(st.getAll())) || []) if (r && (r.id === id || r.pinId === id)) keys.add(r.id);
          }
          if (!keys.size) return false;
          for (const k of keys) st.delete(k);
          await txDone(tx);
          for (const k of keys) revoke(k);
          return true;
        } catch {}
      }
      const existing = await getFallback().getAll();
      const next = existing.filter((r) => r.id !== id && r.pinId !== id);
      if (next.length === existing.length) return false;
      await writeFb(next);
      return true;
    },

    async clearPage(urlOrKey) {
      const key = pageKeyOf(urlOrKey);
      const db = await getDb();
      if (db) {
        try {
          const tx = db.transaction(BASELINE_STORE_NAME, "readwrite");
          const st = tx.objectStore(BASELINE_STORE_NAME);
          const keys = await pageQuery(st, key, true);
          for (const k of keys) st.delete(k);
          await txDone(tx);
          for (const k of keys) revoke(k);
          return true;
        } catch {}
      }
      await writeFb((await getFallback().getAll()).filter((r) => pageKeyOf(r.pageKey) !== key));
      return true;
    },

    dispose() {
      for (const id of Array.from(urls.keys())) revoke(id);
      try { dbInst?.close?.(); } catch {}
      dbInst = null;
      dbPromise = null;
    },
  };
}
