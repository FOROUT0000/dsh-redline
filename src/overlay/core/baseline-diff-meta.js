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
    if (typeof urlApi?.createObjectURL !== "function") return { ...meta, dataUrl: meta.dataUrl || "", thumbUrl: meta.thumbUrl || "" };
    const sig = `${Number(meta.capturedAt) || 0}:${imageBlob.size}:${isBlobLike(thumbBlob) ? thumbBlob.size : 0}`;
    const prev = urls.get(meta.id);
    if (prev?.sig === sig) return { ...meta, dataUrl: prev.dataUrl, thumbUrl: prev.thumbUrl };
    if (prev) revoke(meta.id);
    const dataUrl = urlApi.createObjectURL(imageBlob);
    const thumbOwned = isBlobLike(thumbBlob);
    const thumbUrl = thumbOwned ? urlApi.createObjectURL(thumbBlob) : (meta.thumbUrl || dataUrl);
    urls.set(meta.id, { dataUrl, thumbUrl, thumbOwned, sig });
    return { ...meta, dataUrl, thumbUrl };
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
