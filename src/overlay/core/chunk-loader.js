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
  const explicitRuntime = options.runtime || null;
  const initialRuntime = explicitRuntime || getOverlayRuntime(env);
  const bridge = options.bridge || null;
  const apiBase = String(options.apiBase || "").replace(/\/+$/, "");
  const timeoutMs =
    Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 15000;
  const onLocaleLoaded = typeof options.onLocaleLoaded === "function" ? options.onLocaleLoaded : null;

  const inFlight = new Map();
  const loadedLocal = new Set();

  function getRuntime() {
    return explicitRuntime || getOverlayRuntime(env) || initialRuntime;
  }

  function hasRegistry() {
    const rt = getRuntime();
    return Boolean(
      (rt && typeof rt.hasChunk === "function") ||
      (initialRuntime && typeof initialRuntime.hasChunk === "function")
    );
  }

  function isLoaded(name) {
    if (!isAllowedChunkName(name)) return false;
    if (name === "html2canvas") {
      return typeof env?.window?.html2canvas === "function" || typeof env?.html2canvas === "function";
    }
    const rt = getRuntime();
    if (rt && typeof rt.hasChunk === "function") {
      if (rt.hasChunk(name)) return true;
      if (initialRuntime && initialRuntime !== rt && typeof initialRuntime.hasChunk === "function") {
        return Boolean(initialRuntime.hasChunk(name));
      }
      return false;
    }
    if (initialRuntime && typeof initialRuntime.hasChunk === "function") {
      return Boolean(initialRuntime.hasChunk(name));
    }
    return loadedLocal.has(name);
  }

  function hasModule(moduleId) {
    const rt = getRuntime();
    if (rt && typeof rt.hasModule === "function" && rt.hasModule(moduleId)) return true;
    if (initialRuntime && initialRuntime !== rt && typeof initialRuntime.hasModule === "function") {
      return Boolean(initialRuntime.hasModule(moduleId));
    }
    return false;
  }

  function requireModule(moduleId) {
    const rt = getRuntime();
    if (rt && typeof rt.hasModule === "function" && rt.hasModule(moduleId) && typeof rt.req === "function") {
      return rt.req(moduleId);
    }
    if (
      initialRuntime &&
      initialRuntime !== rt &&
      typeof initialRuntime.hasModule === "function" &&
      initialRuntime.hasModule(moduleId) &&
      typeof initialRuntime.req === "function"
    ) {
      return initialRuntime.req(moduleId);
    }
    if (rt && typeof rt.req === "function") {
      return rt.req(moduleId);
    }
    throw new Error(`Overlay runtime unavailable for module: ${moduleId}`);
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
        script.onload = null;
        script.onerror = null;
        if (script.parentNode) {
          try {
            script.parentNode.removeChild(script);
          } catch {
            // Ignore cleanup errors
          }
        }
        resolve(Boolean(ok));
      };

      timer = setTimeout(() => finish(isLoaded(name)), timeoutMs);
      script.onload = () => {
        const verified = name === "html2canvas" || hasRegistry() ? isLoaded(name) : true;
        if (verified && !hasRegistry() && name !== "html2canvas") {
          loadedLocal.add(name);
        }
        finish(verified);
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

  async function loadViaClientBridge(name) {
    if (!bridge || typeof bridge.send !== "function") return false;
    try {
      const res = await bridge.send("chunk.load", { name });
      if (res && res.ok !== false) {
        if (name === "html2canvas" || hasRegistry()) {
          return isLoaded(name);
        }
        loadedLocal.add(name);
        return true;
      }
      return isLoaded(name);
    } catch {
      return false;
    }
  }

  function notifyLocaleChunkIfLoaded(name) {
    if (!name.startsWith("locale-") || !onLocaleLoaded) return;
    const lang = name.slice("locale-".length);
    const rt = getRuntime();
    const dict = rt?.locales?.[lang] || initialRuntime?.locales?.[lang];
    if (dict) onLocaleLoaded(lang, dict);
  }

  async function loadViaClientBridgeBatch(names) {
    if (!bridge || typeof bridge.send !== "function" || !names.length) return false;
    try {
      const res = await bridge.send("chunk.load", { names });
      if (res && res.ok !== false) {
        for (const name of names) {
          if (name !== "html2canvas" && !hasRegistry()) {
            loadedLocal.add(name);
          }
          if (isLoaded(name)) {
            notifyLocaleChunkIfLoaded(name);
          }
        }
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  async function load(name) {
    if (!isAllowedChunkName(name)) return false;
    if (isLoaded(name)) return true;

    const existing = inFlight.get(name);
    if (existing) return existing;

    const task = (async () => {
      const preferClientBridge = Boolean(
        bridge && bridge.mode === "client" && typeof bridge.send === "function"
      );

      let ok = false;
      if (preferClientBridge) {
        ok = await loadViaClientBridge(name);
        // Fallback to script tag only if client bridge did not handle chunk.load
        if (!ok && env?.document) {
          ok = await loadViaScriptTag(name);
        }
      } else {
        ok = await loadViaScriptTag(name);
      }

      if (ok) {
        notifyLocaleChunkIfLoaded(name);
      }
      return ok;
    })();

    inFlight.set(name, task);
    try {
      return await task;
    } finally {
      inFlight.delete(name);
    }
  }

  /**
   * Loads multiple chunks together.
   * In Electron client mode, bundles unloaded chunks into ONE single `chunk.load` `{ names }`
   * bridge IPC round-trip (falling back to individual loads for older hosts).
   * In Direct mode, loads chunks in parallel (or staggered batches when `batchSize` is set).
   */
  async function loadMany(names, loadOptions = {}) {
    const rawList = Array.isArray(names) ? names : typeof names === "string" ? [names] : [];
    const unique = [];
    for (const name of rawList) {
      if (isAllowedChunkName(name) && !unique.includes(name)) {
        unique.push(name);
      }
    }
    if (!unique.length) return {};

    const results = {};
    const toFetch = [];
    const awaitingExisting = [];

    for (const name of unique) {
      if (isLoaded(name)) {
        results[name] = true;
      } else if (inFlight.has(name)) {
        awaitingExisting.push(
          inFlight.get(name).then((ok) => {
            results[name] = Boolean(ok);
          })
        );
      } else {
        toFetch.push(name);
      }
    }

    const preferClientBridge = Boolean(
      bridge && bridge.mode === "client" && typeof bridge.send === "function"
    );

    if (preferClientBridge && toFetch.length >= 2) {
      const batchPromise = (async () => {
        await loadViaClientBridgeBatch(toFetch);
        // Graceful fallback for older hosts that only support single `{ name }` payloads
        const missing = toFetch.filter((name) => !isLoaded(name));
        if (missing.length > 0) {
          await Promise.all(
            missing.map(async (name) => {
              let ok = await loadViaClientBridge(name);
              if (!ok && env?.document) {
                ok = await loadViaScriptTag(name);
              }
              if (ok) notifyLocaleChunkIfLoaded(name);
            })
          );
        }
        return true;
      })();

      const perChunkTasks = [];
      for (const name of toFetch) {
        const chunkTask = batchPromise
          .then(() => isLoaded(name))
          .catch(() => isLoaded(name))
          .finally(() => {
            if (inFlight.get(name) === chunkTask) {
              inFlight.delete(name);
            }
          });
        inFlight.set(name, chunkTask);
        perChunkTasks.push(
          chunkTask.then((ok) => {
            results[name] = Boolean(ok);
          })
        );
      }
      await Promise.all([...awaitingExisting, ...perChunkTasks]);
      return results;
    }

    const batchSize =
      Number.isFinite(loadOptions.batchSize) && loadOptions.batchSize > 0
        ? Math.floor(loadOptions.batchSize)
        : toFetch.length || 1;
    const batchDelayMs =
      Number.isFinite(loadOptions.batchDelayMs) && loadOptions.batchDelayMs > 0
        ? Math.floor(loadOptions.batchDelayMs)
        : 0;

    for (let i = 0; i < toFetch.length; i += batchSize) {
      if (i > 0 && batchDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, batchDelayMs));
      }
      const slice = toFetch.slice(i, i + batchSize);
      await Promise.all(
        slice.map(async (name) => {
          results[name] = await load(name);
        })
      );
    }

    if (awaitingExisting.length > 0) {
      await Promise.all(awaitingExisting);
    }
    return results;
  }

  /**
   * Fire-and-forget speculative pre-warm for one or more chunks.
   * Deduplicated against active loads and never throws.
   */
  function prefetch(names, prefetchOptions = {}) {
    return loadMany(names, prefetchOptions).catch(() => ({}));
  }

  async function loadModule(chunkName, moduleId) {
    if (hasModule(moduleId)) {
      return requireModule(moduleId);
    }
    const ok = await load(chunkName);
    if (!ok || !hasModule(moduleId)) return null;
    return requireModule(moduleId);
  }

  async function loadLocale(lang) {
    const chunkName = localeChunkNameFor(lang);
    if (!chunkName) return true;
    return load(chunkName);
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
      const rt = getRuntime();
      if (rt && rt.loadedChunks) {
        for (const n of rt.loadedChunks) names.add(n);
      }
      if (initialRuntime && initialRuntime !== rt && initialRuntime.loadedChunks) {
        for (const n of initialRuntime.loadedChunks) names.add(n);
      }
      if (isLoaded("html2canvas")) names.add("html2canvas");
      return Array.from(names);
    },
  };
}
