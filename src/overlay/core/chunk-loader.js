// SPDX-License-Identifier: MIT
// On-demand lazy chunk loader for heavy Redline overlay modules, locales, and vendored html2canvas.
// Supports both Direct mode (<script src>) and Electron Client mode (CSP-safe bridge executeJavaScript).

export const FEATURE_CHUNKS = Object.freeze([
  "pins",
  "draw",
  "audit",
  "tour",
  "style",
  "repro",
  "diff",
  "reference",
  "motion",
]);

export const SHARED_CHUNKS = Object.freeze([
  "shared-a11y",
  "shared-diff",
]);

export const LOCALE_CHUNKS = Object.freeze([
  "locale-pt",
  "locale-es",
  "locale-fr",
  "locale-de",
  "locale-ja",
  "locale-zh",
  "locale-ru",
]);

export const VENDOR_CHUNKS = Object.freeze(["html2canvas"]);

export const ALLOWED_CHUNK_NAMES = Object.freeze([
  ...FEATURE_CHUNKS,
  ...SHARED_CHUNKS,
  ...LOCALE_CHUNKS,
  ...VENDOR_CHUNKS,
]);

const ALLOWED_SET = new Set(ALLOWED_CHUNK_NAMES);

export function isAllowedChunkName(name) {
  return typeof name === "string" && ALLOWED_SET.has(name);
}

export function chunkUrlFor(name, apiBase = "") {
  if (!isAllowedChunkName(name)) return null;
  const base = String(apiBase || "").replace(/\/+$/, "");
  if (name === "html2canvas") {
    return `${base}/.lr/vendor/html2canvas.min.js`;
  }
  return `${base}/.lr/chunks/${name}.js`;
}

export function localeChunkNameFor(lang) {
  const normalized = String(lang || "").toLowerCase();
  if (!normalized || normalized === "en") return null;
  const candidate = `locale-${normalized}`;
  return ALLOWED_SET.has(candidate) ? candidate : null;
}

/**
 * Resolves the shared overlay runtime registry installed by lib/overlay.js (or a custom test stub).
 */
export function getOverlayRuntime(env = globalThis) {
  return env && env.__LR_RUNTIME__ && typeof env.__LR_RUNTIME__.register === "function"
    ? env.__LR_RUNTIME__
    : null;
}

/**
 * Creates a deduplicated, CSP-resilient on-demand chunk loader.
 */
export function createChunkLoader(options = {}) {
  const env = options.env || globalThis;
  const explicitRt = options.runtime || null;
  const initRt = explicitRt || getOverlayRuntime(env);
  const explicitDeps =
    options.chunkDeps && typeof options.chunkDeps === "object" ? options.chunkDeps : null;
  const bridge = options.bridge || null;
  const apiBase = String(options.apiBase || "").replace(/\/+$/, "");
  const timeoutMs =
    Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 15000;
  const onLocaleLoaded = typeof options.onLocaleLoaded === "function" ? options.onLocaleLoaded : null;

  const inFlight = new Map();
  const loadedLocal = new Set();

  const getRt = () => explicitRt || getOverlayRuntime(env) || initRt;
  const rts = () => {
    const rt = getRt();
    return initRt && initRt !== rt ? [rt, initRt] : rt ? [rt] : [];
  };
  const hasRegistry = () => rts().some((r) => typeof r?.hasChunk === "function");
  const isClient = () => Boolean(bridge && bridge.mode === "client" && typeof bridge.send === "function");

  function getChunkDeps(name) {
    const map = explicitDeps || getRt()?.chunkDeps || initRt?.chunkDeps;
    const raw = map && Array.isArray(map[name]) ? map[name] : null;
    if (!raw?.length) return [];
    const deps = [];
    for (const d of raw) {
      if (d !== name && isAllowedChunkName(d) && !deps.includes(d)) deps.push(d);
    }
    return deps;
  }

  function isReg(name) {
    if (!isAllowedChunkName(name)) return false;
    if (name === "html2canvas") {
      return typeof env?.window?.html2canvas === "function" || typeof env?.html2canvas === "function";
    }
    const list = rts();
    let sawReg = false;
    for (const r of list) {
      if (typeof r?.hasChunk === "function") {
        sawReg = true;
        if (r.hasChunk(name)) return true;
      }
    }
    return sawReg ? false : loadedLocal.has(name);
  }

  function isLoaded(name) {
    if (!isReg(name)) return false;
    return getChunkDeps(name).every((d) => isReg(d));
  }

  function hasModule(id) {
    return rts().some((r) => typeof r?.hasModule === "function" && r.hasModule(id));
  }

  function requireModule(id) {
    for (const r of rts()) {
      if (typeof r?.hasModule === "function" && r.hasModule(id) && typeof r.req === "function") {
        return r.req(id);
      }
    }
    const rt = getRt();
    if (rt && typeof rt.req === "function") return rt.req(id);
    throw new Error(`Overlay runtime unavailable for module: ${id}`);
  }

  function notifyLocale(name) {
    if (!name.startsWith("locale-") || !onLocaleLoaded) return;
    const lang = name.slice(7);
    const dict = getRt()?.locales?.[lang] || initRt?.locales?.[lang];
    if (dict) onLocaleLoaded(lang, dict);
  }

  function loadViaScriptTag(name) {
    const doc = env?.document;
    const url = chunkUrlFor(name, apiBase);
    if (!doc || !url) return Promise.resolve(false);

    return new Promise((resolve) => {
      let settled = false;
      let timer = null;
      const script = doc.createElement("script");
      script.src = url;
      script.async = true;
      script.setAttribute("data-lr-chunk", name);

      const finish = (ok) => {
        if (settled) return;
        settled = true;
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        script.onload = script.onerror = null;
        if (script.parentNode) {
          try {
            script.parentNode.removeChild(script);
          } catch {}
        }
        resolve(Boolean(ok));
      };

      timer = setTimeout(() => finish(isReg(name)), timeoutMs);
      script.onload = () => {
        const ok = name === "html2canvas" || hasRegistry() ? isReg(name) : true;
        if (ok && !hasRegistry() && name !== "html2canvas") loadedLocal.add(name);
        finish(ok);
      };
      script.onerror = () => finish(false);

      const target = doc.head || doc.documentElement || doc.body;
      if (!target) {
        finish(false);
        return;
      }
      target.appendChild(script);
    });
  }

  async function sendBridge(payload, names) {
    if (typeof bridge?.send !== "function" || !names.length) return false;
    try {
      const res = await bridge.send("chunk.load", payload);
      if (!res || res.ok === false) return false;
      for (const n of names) {
        if (n !== "html2canvas" && !hasRegistry()) loadedLocal.add(n);
        if (isReg(n)) notifyLocale(n);
      }
      return true;
    } catch {
      return false;
    }
  }

  async function loadViaClientBridge(name) {
    const ok = await sendBridge({ name }, [name]);
    return ok ? (name === "html2canvas" || hasRegistry() ? isReg(name) : true) : isReg(name);
  }

  function runClientBatch(names) {
    const batchPromise = (async () => {
      await sendBridge({ names }, names);
      const missing = names.filter((n) => !isReg(n));
      if (missing.length) {
        await Promise.all(
          missing.map(async (n) => {
            let ok = await loadViaClientBridge(n);
            if (!ok && env?.document) ok = await loadViaScriptTag(n);
            if (ok) notifyLocale(n);
          })
        );
      }
      return true;
    })();

    const tasks = new Map();
    for (const n of names) {
      const t = batchPromise
        .then(() => isReg(n))
        .catch(() => isReg(n))
        .finally(() => {
          if (inFlight.get(n) === t) inFlight.delete(n);
        });
      inFlight.set(n, t);
      tasks.set(n, t);
    }
    return tasks;
  }

  async function loadSingle(name) {
    if (!isAllowedChunkName(name)) return false;
    if (isReg(name)) return true;
    const existing = inFlight.get(name);
    if (existing) return existing;

    const task = (async () => {
      let ok = isClient() ? await loadViaClientBridge(name) : false;
      if (!ok && (!isClient() || env?.document)) ok = await loadViaScriptTag(name);
      if (ok) notifyLocale(name);
      return ok;
    })();

    inFlight.set(name, task);
    try {
      return await task;
    } finally {
      if (inFlight.get(name) === task) inFlight.delete(name);
    }
  }

  function fetchSlice(slice) {
    if (isClient() && slice.length >= 2) return runClientBatch(slice);
    const tasks = new Map();
    for (const n of slice) tasks.set(n, loadSingle(n));
    return tasks;
  }

  async function load(name) {
    if (!isAllowedChunkName(name)) return false;
    if (isLoaded(name)) return true;
    return getChunkDeps(name).length ? Boolean((await loadMany([name]))[name]) : loadSingle(name);
  }

  function waitForIdle(ms) {
    const ric =
      (typeof env?.requestIdleCallback === "function" && env.requestIdleCallback.bind(env)) ||
      (typeof env?.window?.requestIdleCallback === "function" && env.window.requestIdleCallback.bind(env.window)) ||
      (typeof requestIdleCallback === "function" ? requestIdleCallback : null);
    return new Promise((r) => (ric ? ric(() => r(), { timeout: ms }) : setTimeout(r, 0)));
  }

  const posInt = (v, fb) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : fb);

  /**
   * Loads multiple chunks together while respecting `batchSize`, `batchDelayMs`,
   * and `idle` (`requestIdleCallback`) in BOTH Electron client mode and Direct mode.
   */
  async function loadMany(names, loadOptions = {}) {
    const rawList = Array.isArray(names) ? names : typeof names === "string" ? [names] : [];
    const requested = [];
    const ordered = [];
    for (const name of rawList) {
      if (!isAllowedChunkName(name) || requested.includes(name)) continue;
      requested.push(name);
      for (const d of getChunkDeps(name)) {
        if (!ordered.includes(d)) ordered.push(d);
      }
      if (!ordered.includes(name)) ordered.push(name);
    }
    if (!requested.length) return {};

    const chunkOk = Object.create(null);
    const toFetch = [];
    const awaiting = [];
    const collect = (n, target) => {
      if (isReg(n)) chunkOk[n] = true;
      else if (inFlight.has(n)) awaiting.push(inFlight.get(n).then((ok) => { chunkOk[n] = Boolean(ok); }));
      else target.push(n);
    };

    for (const n of ordered) collect(n, toFetch);

    const batchSize = posInt(loadOptions.batchSize, toFetch.length || 1);
    const batchDelayMs = posInt(loadOptions.batchDelayMs, 0);
    const useIdle = Boolean(loadOptions.idle);
    const idleTimeoutMs = posInt(loadOptions.idleTimeoutMs, 800);
    const signal = loadOptions.signal || null;

    for (let i = 0; i < toFetch.length; i += batchSize) {
      if (signal?.aborted) break;
      if (i > 0) {
        if (batchDelayMs > 0) await new Promise((r) => setTimeout(r, batchDelayMs));
        if (signal?.aborted) break;
        if (useIdle) await waitForIdle(idleTimeoutMs);
        if (signal?.aborted) break;
      }

      const slice = [];
      for (let j = i; j < Math.min(i + batchSize, toFetch.length); j += 1) collect(toFetch[j], slice);
      if (!slice.length) continue;

      const tasks = fetchSlice(slice);
      await Promise.all(slice.map((n) => tasks.get(n).then((ok) => { chunkOk[n] = Boolean(ok); })));
    }

    if (awaiting.length) await Promise.all(awaiting);

    const results = {};
    for (const name of requested) {
      results[name] = Boolean(chunkOk[name] && getChunkDeps(name).every((d) => chunkOk[d] || isReg(d)));
    }
    return results;
  }

  function prefetch(names, prefetchOptions = {}) {
    return loadMany(names, prefetchOptions).catch(() => ({}));
  }

  async function loadModule(chunkName, moduleId) {
    if (hasModule(moduleId) && isLoaded(chunkName)) return requireModule(moduleId);
    const ok = await load(chunkName);
    if (!ok || !hasModule(moduleId)) return null;
    return requireModule(moduleId);
  }

  async function loadLocale(lang) {
    const chunkName = localeChunkNameFor(lang);
    return chunkName ? load(chunkName) : true;
  }

  return {
    isLoaded,
    hasModule,
    requireModule,
    load,
    loadMany,
    prefetch,
    loadModule,
    loadLocale,
    getLoadedChunks() {
      const names = new Set(loadedLocal);
      for (const r of rts()) {
        if (r?.loadedChunks) for (const n of r.loadedChunks) names.add(n);
      }
      if (isReg("html2canvas")) names.add("html2canvas");
      return Array.from(names);
    },
  };
}


