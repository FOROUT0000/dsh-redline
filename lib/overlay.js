(function () {
  "use strict";
  if (
    typeof window !== "undefined" &&
    window.__LR_LOADED__ === true &&
    globalThis.__LR_RUNTIME__ &&
    typeof globalThis.__LR_RUNTIME__.register === "function" &&
    (typeof document === "undefined" || document.getElementById("dsh-redline-host") !== null)
  ) {
    return;
  }
  const __mods = Object.create(null);
  const __cache = Object.create(null);
  const __loadedChunks = new Set();
  const __locales = Object.create(null);

  function __req(id) {
    if (__cache[id]) return __cache[id];
    const fn = __mods[id];
    if (!fn) throw new Error("Redline module not found: " + id);
    const exports = Object.create(null);
    __cache[id] = exports;
    fn(__req, exports);
    return exports;
  }

  function __registerChunk(chunkName, modMap, extra) {
    if (modMap && typeof modMap === "object") {
      for (const id of Object.keys(modMap)) {
        if (!__mods[id]) __mods[id] = modMap[id];
      }
    }
    if (extra && extra.locales && typeof extra.locales === "object") {
      for (const lang of Object.keys(extra.locales)) {
        __locales[lang] = extra.locales[lang];
      }
    }
    if (typeof chunkName === "string" && chunkName !== "") {
      __loadedChunks.add(chunkName);
    }
  }

  const __runtime = {
    register: __registerChunk,
    hasChunk(name) {
      return __loadedChunks.has(name);
    },
    hasModule(id) {
      return Boolean(__mods[id]);
    },
    req: __req,
    loadedChunks: __loadedChunks,
    locales: __locales,
  };
  globalThis.__LR_RUNTIME__ = __runtime;

  if (Array.isArray(globalThis.__LR_PENDING_CHUNKS__)) {
    for (const pending of globalThis.__LR_PENDING_CHUNKS__) {
      if (Array.isArray(pending)) {
        __registerChunk(pending[0], pending[1], pending[2]);
      }
    }
    globalThis.__LR_PENDING_CHUNKS__.length = 0;
  }

  __mods["core/chunk-loader.js"] = function(__req, exports) {
// SPDX-License-Identifier: MIT
// On-demand lazy chunk loader for heavy Redline overlay modules, locales, and vendored html2canvas.
// Supports both Direct mode (<script src>) and Electron Client mode (CSP-safe bridge executeJavaScript).

const FEATURE_CHUNKS = Object.freeze([
  "draw",
  "audit",
  "tour",
  "style",
  "repro",
  "diff",
  "reference",
]);

const LOCALE_CHUNKS = Object.freeze([
  "locale-pt",
  "locale-es",
  "locale-fr",
  "locale-de",
  "locale-ja",
  "locale-zh",
  "locale-ru",
]);

const VENDOR_CHUNKS = Object.freeze(["html2canvas"]);

const ALLOWED_CHUNK_NAMES = Object.freeze([
  ...FEATURE_CHUNKS,
  ...LOCALE_CHUNKS,
  ...VENDOR_CHUNKS,
]);

const ALLOWED_SET = new Set(ALLOWED_CHUNK_NAMES);

function isAllowedChunkName(name) {
  return typeof name === "string" && ALLOWED_SET.has(name);
}

function chunkUrlFor(name, apiBase = "") {
  if (!isAllowedChunkName(name)) return null;
  const base = String(apiBase || "").replace(/\/+$/, "");
  if (name === "html2canvas") {
    return `${base}/.lr/vendor/html2canvas.min.js`;
  }
  return `${base}/.lr/chunks/${name}.js`;
}

function localeChunkNameFor(lang) {
  const normalized = String(lang || "").toLowerCase();
  if (!normalized || normalized === "en") return null;
  const candidate = `locale-${normalized}`;
  return ALLOWED_SET.has(candidate) ? candidate : null;
}

/**
 * Resolves the shared overlay runtime registry installed by lib/overlay.js (or a custom test stub).
 */
function getOverlayRuntime(env = globalThis) {
  return env && env.__LR_RUNTIME__ && typeof env.__LR_RUNTIME__.register === "function"
    ? env.__LR_RUNTIME__
    : null;
}

/**
 * Creates a deduplicated, CSP-resilient on-demand chunk loader.
 */
function createChunkLoader(options = {}) {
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

  exports.isAllowedChunkName = isAllowedChunkName;
  exports.chunkUrlFor = chunkUrlFor;
  exports.localeChunkNameFor = localeChunkNameFor;
  exports.getOverlayRuntime = getOverlayRuntime;
  exports.createChunkLoader = createChunkLoader;
  exports.FEATURE_CHUNKS = FEATURE_CHUNKS;
  exports.LOCALE_CHUNKS = LOCALE_CHUNKS;
  exports.VENDOR_CHUNKS = VENDOR_CHUNKS;
  exports.ALLOWED_CHUNK_NAMES = ALLOWED_CHUNK_NAMES;
  };

  __mods["core/hotkeys.js"] = function(__req, exports) {
// SPDX-License-Identifier: MIT
// Canonical keyboard shortcut parser, matcher, keycap formatter, and editable-target shield.

const MODIFIER_ORDER = ["ctrl", "alt", "shift", "meta"];
const MODIFIER_LABELS = { ctrl: "Ctrl", alt: "Alt", shift: "Shift", meta: "Meta" };
const KEY_RE = /^[a-z0-9]$/i;
const MAX_SPEC_LEN = 32;

function parseHotkey(spec) {
  if (typeof spec !== "string" || spec.length === 0 || spec.length > 32) return undefined;
  const parts = spec.split("+").map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return undefined;
  const rawKey = parts[parts.length - 1];
  if (!/^[a-z0-9]$/i.test(rawKey)) return undefined;
  const order = ["ctrl", "alt", "shift", "meta"];
  const rawMods = parts.slice(0, -1).map((m) => m.toLowerCase());
  const modSet = new Set(rawMods);
  if (modSet.size !== rawMods.length) return undefined;
  for (const mod of modSet) {
    if (!order.includes(mod)) return undefined;
  }
  return {
    key: rawKey.toLowerCase(),
    modifiers: order.filter((m) => modSet.has(m)),
  };
}

function normalizeEventKey(event, hasModifiers) {
  const produced = String(event?.key ?? "").toLowerCase();
  if (!hasModifiers && /^[a-z0-9]$/.test(produced)) return produced;
  const code = String(event?.code ?? "");
  const letter = /^Key([A-Za-z])$/.exec(code);
  if (letter) return letter[1].toLowerCase();
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(code);
  if (digit) return digit[1];
  return produced;
}

function hotkeyMatches(event, hotkeySpec) {
  const parsed = typeof hotkeySpec === "string" ? parseHotkey(hotkeySpec) : hotkeySpec;
  if (!parsed) return false;
  if (Boolean(event?.ctrlKey) !== parsed.modifiers.includes("ctrl")) return false;
  if (Boolean(event?.altKey) !== parsed.modifiers.includes("alt")) return false;
  if (Boolean(event?.shiftKey) !== parsed.modifiers.includes("shift")) return false;
  if (Boolean(event?.metaKey) !== parsed.modifiers.includes("meta")) return false;
  return normalizeEventKey(event, parsed.modifiers.length > 0) === parsed.key;
}

function formatHotkey(hotkeySpec, fallback = "") {
  const parsed = typeof hotkeySpec === "string" ? parseHotkey(hotkeySpec) : hotkeySpec;
  if (!parsed) return String(fallback).toUpperCase();
  const mods = parsed.modifiers.map((m) => MODIFIER_LABELS[m] ?? m);
  return [...mods, parsed.key.toUpperCase()].join("+");
}

function isEditableEventTarget(event) {
  const path = typeof event?.composedPath === "function" ? event.composedPath() : [event?.target];
  for (const node of path) {
    if (!node || typeof node !== "object") continue;
    const tag = typeof node.tagName === "string" ? node.tagName.toUpperCase() : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (node.isContentEditable === true) return true;
  }
  return false;
}

  exports.parseHotkey = parseHotkey;
  exports.normalizeEventKey = normalizeEventKey;
  exports.hotkeyMatches = hotkeyMatches;
  exports.formatHotkey = formatHotkey;
  exports.isEditableEventTarget = isEditableEventTarget;
  };

  __mods["core/i18n.js"] = function(__req, exports) {
// SPDX-License-Identifier: MIT
// Lightweight 8-language translator and Web Speech dictation locale resolver.

const SUPPORTED_LANGUAGES = ["en", "pt", "es", "fr", "de", "ja", "zh", "ru"];

function resolveUiLanguage(raw, navigatorLang = "en") {
  if (typeof raw === "string" && SUPPORTED_LANGUAGES.includes(raw)) return raw;
  const probe = String(raw && raw !== "auto" ? raw : navigatorLang || "en").toLowerCase();
  if (probe.startsWith("pt")) return "pt";
  if (probe.startsWith("es")) return "es";
  if (probe.startsWith("fr")) return "fr";
  if (probe.startsWith("de")) return "de";
  if (probe.startsWith("ja")) return "ja";
  if (probe.startsWith("zh")) return "zh";
  if (probe.startsWith("ru")) return "ru";
  return "en";
}

function dictateLocale(lang, navigatorLang = "en-US") {
  if (lang === "pt") return "pt-BR";
  if (lang === "es") return "es-ES";
  if (lang === "fr") return "fr-FR";
  if (lang === "de") return "de-DE";
  if (lang === "ja") return "ja-JP";
  if (lang === "zh") return "zh-CN";
  if (lang === "ru") return "ru-RU";
  if (lang === "en") return "en-US";
  return navigatorLang || "en-US";
}

function interpolate(template, vars) {
  if (typeof template !== "string") return "";
  if (!vars || typeof vars !== "object") return template;
  return template.replace(/\{(\w+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match
  );
}

function createTranslator(dictionaries, initialLang = "auto", navLang) {
  const browserLang =
    navLang || (typeof navigator !== "undefined" && navigator.language ? navigator.language : "en");
  let activeLang = resolveUiLanguage(initialLang, browserLang);

  function t(key, fallbackOrVars, maybeVars) {
    const dict = dictionaries[activeLang] ?? dictionaries.en ?? {};
    const enDict = dictionaries.en ?? {};
    const fallbackStr = typeof fallbackOrVars === "string" ? fallbackOrVars : key;
    const vars = typeof fallbackOrVars === "string" ? maybeVars : fallbackOrVars;
    const raw = Object.prototype.hasOwnProperty.call(dict, key)
      ? dict[key]
      : Object.prototype.hasOwnProperty.call(enDict, key)
        ? enDict[key]
        : fallbackStr;
    return interpolate(raw, vars);
  }

  t.setLang = (next, nextNav) => {
    activeLang = resolveUiLanguage(next, nextNav || browserLang);
    return activeLang;
  };
  t.getLang = () => activeLang;
  t.hasLocale = (lang) => Boolean(lang && Object.prototype.hasOwnProperty.call(dictionaries, lang));
  t.registerLocale = (lang, dict) => {
    if (typeof lang === "string" && lang && dict && typeof dict === "object") {
      dictionaries[lang] = dict;
      return true;
    }
    return false;
  };
  return t;
}

  exports.resolveUiLanguage = resolveUiLanguage;
  exports.dictateLocale = dictateLocale;
  exports.interpolate = interpolate;
  exports.createTranslator = createTranslator;
  exports.SUPPORTED_LANGUAGES = SUPPORTED_LANGUAGES;
  };

  __mods["core/component-source.js"] = function(__req, exports) {
// SPDX-License-Identifier: MIT
// Direct component & source-file mapping engine for React 18/19, Next.js (App/Pages/RSC),
// Vue 2/3 (Vite/Nuxt), Svelte 4/5 (SvelteKit), Astro, Web Components, and test/source attributes.
// Uses a WeakMap hover cache and bounded traversal for zero-layout, sub-millisecond hover sweeps.

const SOURCE_CACHE = typeof WeakMap === "function" ? new WeakMap() : null;

const MAX_DOM_ANCESTORS = 6;
const MAX_FIBER_HOPS = 28;
const MAX_VUE_HOPS = 16;
const MAX_SVELTE_HOPS = 12;
const MAX_STACK_ITEMS = 4;

const TEST_ID_ATTRS = ["data-testid", "data-test-id", "data-cy", "data-qa"];

const INTERNAL_COMPONENT_NAMES = new Set([
  "Fragment",
  "Suspense",
  "SuspenseList",
  "StrictMode",
  "Profiler",
  "Provider",
  "Consumer",
  "ContextProvider",
  "ContextConsumer",
  "Anonymous",
  "anonymous",
  "default",
  "Default",
  "Root",
  "ServerRoot",
  "AppRouter",
  "Router",
  "OuterLayoutRouter",
  "InnerLayoutRouter",
  "InnerScrollAndFocusHandler",
  "ScrollAndFocusHandler",
  "RenderFromTemplateContext",
  "TemplateContext",
  "SegmentBoundary",
  "SegmentViewNode",
  "LayoutRouter",
  "RedirectBoundary",
  "RedirectErrorBoundary",
  "NotFoundBoundary",
  "NotFoundErrorBoundary",
  "ErrorBoundary",
  "ErrorBoundaryHandler",
  "HotReload",
  "ReactDevOverlay",
  "PathnameContextProviderAdapter",
  "SearchParamsContextProviderAdapter",
  "GlobalError",
  "ClientSegmentRoot",
  "ServerInsertedHTMLProvider",
  "HTTPAccessFallbackBoundary",
  "HTTPAccessFallbackErrorBoundary",
  "LoadingBoundary",
  "MetadataBoundary",
  "ViewportBoundary",
  "Transition",
  "TransitionGroup",
  "KeepAlive",
  "Teleport",
  "RouterView",
  "NuxtPage",
  "NuxtLayout",
  "NuxtRoot",
  "ClientOnly",
]);

const INTERNAL_PATH_RE =
  /(?:^|\/)(?:node_modules|@vite|@react-refresh|@id|__vite-browser-external|webpack\/runtime|next\/dist|react-dom|react\/cjs|scheduler\/cjs)\//i;

const SRC_ROOT_RE = /^.*\/(src\/.+)$/;
const TOP_ROOT_RE = /^.*\/((?:app|pages|routes|packages|apps)\/.+)$/;
const SUB_ROOT_RE = /(?:^|\/)((?:components|views|layouts|features|modules|widgets|sections|screens|islands|lib)\/.+)$/;

function safeGet(obj, key) {
  if (!obj || (typeof obj !== "object" && typeof obj !== "function")) return undefined;
  try {
    return obj[key];
  } catch {
    return undefined;
  }
}

function safeAttr(el, name) {
  const getter = safeGet(el, "getAttribute");
  if (typeof getter !== "function") return "";
  try {
    const val = getter.call(el, name);
    return typeof val === "string" ? val.trim() : "";
  } catch {
    return "";
  }
}

function toPosInt(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.floor(num);
}

function isUserComponentName(name) {
  if (typeof name !== "string") return false;
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 80) return false;
  if (trimmed.startsWith("_") || trimmed.startsWith("$")) return false;
  if (INTERNAL_COMPONENT_NAMES.has(trimmed)) return false;
  if (/^(?:Proxy|Bound|Anonymous|Object|Function|Module)\b/.test(trimmed)) return false;
  if (trimmed.includes("-")) return true; // Web component / kebab component
  return /^[A-Z][A-Za-z0-9_$]*$/.test(trimmed);
}

function componentNameFromFile(filePath) {
  if (typeof filePath !== "string" || !filePath) return "";
  const clean = filePath.replace(/\\/g, "/").split(/[?#]/)[0];
  const parts = clean.split("/").filter(Boolean);
  if (!parts.length) return "";
  let stem = parts[parts.length - 1].replace(/\.(?:tsx|ts|jsx|js|mjs|cjs|vue|svelte|astro|mdx)$/i, "");
  if (/^(?:index|page|layout|route|\+page|\+layout)$/i.test(stem) && parts.length >= 2) {
    const parent = parts[parts.length - 2].replace(/^\[+|\]+$/g, "");
    if (parent && parent !== "src" && parent !== "components") {
      stem = `${parent}-${stem.replace(/^\+/, "")}`;
    }
  }
  const normalized = stem
    .replace(/^\+/, "")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((seg) => seg[0].toUpperCase() + seg.slice(1))
    .join("");
  return isUserComponentName(normalized) ? normalized : "";
}

function normalizeSourcePath(rawPath) {
  if (typeof rawPath !== "string") return "";
  let s = rawPath.trim();
  if (!s) return "";

  // Strip surrounding parens or quotes if leaked from stack frames
  s = s.replace(/^[(["'`]+|[)\]"'`]+$/g, "");
  // Strip query string and hash (e.g., ?t=1700000000&v=abc)
  s = s.replace(/[?#].*$/, "");
  // Normalize slashes
  s = s.replace(/\\/g, "/");

  // Strip bundler / runtime prefixes (Turbopack, Webpack, RSC, Vite, file://, http://)
  s = s
    .replace(/^rsc:\/\/React\/[^/]+\//i, "")
    .replace(/^webpack-internal:\/\/\/(?:\([^)]*\)\/)?/i, "")
    .replace(/^webpack:\/\/[^/]*\//i, "")
    .replace(/^turbopack:\/\/\/(?:\[[^\]]+\]\/)?/i, "")
    .replace(/^vite-fs:\//i, "")
    .replace(/^about:\/\/React\/[^/]+\//i, "")
    .replace(/^file:\/\/\/?/i, "")
    .replace(/^https?:\/\/[^/]+\//i, "")
    .replace(/^\/?@fs\//i, "")
    .replace(/^\[project\]\//i, "")
    .replace(/^\(app-pages-browser\)\//i, "")
    .replace(/^\(ssr\)\//i, "")
    .replace(/^\(rsc\)\//i, "")
    .replace(/^\.\//, "");

  // Decode URI-encoded spaces/brackets safely
  try {
    if (s.includes("%")) s = decodeURIComponent(s);
  } catch {
    /* keep raw */
  }

  // Collapse redundant slashes
  s = s.replace(/\/{2,}/g, "/").replace(/^\/+/, "");

  // Ignore internal runtime/vendor paths
  if (!s || INTERNAL_PATH_RE.test(s) || /^_next\/static\/chunks\/(?:webpack|main|framework|polyfills)/i.test(s)) {
    return "";
  }

  // Strip drive letters or machine workspace roots down to repo-relative path
  const prefixed = `/${s}`;
  const srcMatch = SRC_ROOT_RE.exec(prefixed);
  if (srcMatch) return srcMatch[1];
  const topMatch = TOP_ROOT_RE.exec(prefixed);
  if (topMatch) return topMatch[1];
  const subMatch = SUB_ROOT_RE.exec(s);
  if (subMatch) return subMatch[1];

  // Strip leading Windows drive or home/workspace directory prefixes
  s = s.replace(/^[A-Za-z]:\//, "");
  const segments = s.split("/").filter(Boolean);
  if (segments.length > 4) {
    return segments.slice(-3).join("/");
  }
  return segments.join("/");
}

function basenameOfPath(filePath) {
  if (typeof filePath !== "string" || !filePath) return "";
  const clean = filePath.replace(/\\/g, "/");
  const idx = clean.lastIndexOf("/");
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

function parseLocationString(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Matches path:line:col or path:line (preserving Windows C:\...)
  const match = /^(.+?):(\d+)(?::(\d+))?$/.exec(trimmed);
  if (match) {
    const file = normalizeSourcePath(match[1]);
    if (!file) return null;
    return {
      file,
      line: toPosInt(match[2]),
      column: toPosInt(match[3]),
    };
  }
  const file = normalizeSourcePath(trimmed);
  return file ? { file, line: null, column: null } : null;
}

// Parse React 19 _debugStack (Error or string) across V8, Firefox, Safari, Turbopack, Webpack, Vite
function parseDebugStack(debugStack) {
  const stackText =
    typeof debugStack === "string"
      ? debugStack
      : typeof safeGet(debugStack, "stack") === "string"
        ? safeGet(debugStack, "stack")
        : "";
  if (!stackText) return null;

  const lines = stackText.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line === "Error" || line.startsWith("Error:")) continue;
    // Skip React internal fake frame markers
    if (line.includes("react_stack_bottom_frame") || line.includes("jsxDEV") || line.includes("createElementWithValidation")) {
      continue;
    }

    let fnName = "";
    let locPart = "";

    // V8: "at Button (http://localhost:3000/src/components/Button.tsx:42:13)"
    // V8 bare: "at http://localhost:3000/src/components/Button.tsx:42:13"
    const v8Named = /^at\s+([^\s(]+)\s+\((.+)\)$/.exec(line);
    if (v8Named) {
      fnName = v8Named[1].replace(/^(?:Object\.|exports\.|__WEBPACK_DEFAULT_EXPORT__)/, "");
      locPart = v8Named[2];
    } else {
      const v8Bare = /^at\s+(.+)$/.exec(line);
      if (v8Bare) {
        locPart = v8Bare[1];
      } else {
        // Firefox / Safari: "Button@http://localhost:3000/src/components/Button.tsx:42:13"
        const ffMatch = /^([^@]*)@(.+)$/.exec(line);
        if (ffMatch) {
          fnName = ffMatch[1].trim();
          locPart = ffMatch[2].trim();
        }
      }
    }

    if (!locPart) continue;
    const locMatch = /^(.+?):(\d+):(\d+)$/.exec(locPart) || /^(.+?):(\d+)$/.exec(locPart);
    if (!locMatch) continue;

    const rawUrl = locMatch[1];
    if (INTERNAL_PATH_RE.test(rawUrl)) continue;
    const file = normalizeSourcePath(rawUrl);
    if (!file) continue;

    const cleanFn = fnName.replace(/^async\s+/, "").split(".").pop() || "";
    return {
      file,
      line: toPosInt(locMatch[2]),
      column: toPosInt(locMatch[3]),
      component: isUserComponentName(cleanFn) ? cleanFn : "",
      rawUrl,
    };
  }
  return null;
}

function unwrapReactTypeName(type) {
  if (!type) return "";
  if (typeof type === "function") {
    return safeGet(type, "displayName") || safeGet(type, "name") || "";
  }
  if (typeof type === "object") {
    const direct = safeGet(type, "displayName") || safeGet(type, "name");
    if (typeof direct === "string" && direct) return direct;
    // React.forwardRef -> type.render
    const render = safeGet(type, "render");
    if (render) {
      const rName = safeGet(render, "displayName") || safeGet(render, "name");
      if (typeof rName === "string" && rName) return rName;
    }
    // React.memo -> type.type
    const inner = safeGet(type, "type");
    if (inner) return unwrapReactTypeName(inner);
  }
  return "";
}

function readFiberDebugLocation(fiber) {
  if (!fiber || typeof fiber !== "object") return null;

  // 1. React 18 & dev plugins: _debugSource
  const dbg = safeGet(fiber, "_debugSource");
  if (dbg && typeof dbg === "object") {
    const rawFile = safeGet(dbg, "fileName");
    const file = normalizeSourcePath(rawFile);
    if (file) {
      return {
        file,
        line: toPosInt(safeGet(dbg, "lineNumber")),
        column: toPosInt(safeGet(dbg, "columnNumber")),
        rawUrl: typeof rawFile === "string" ? rawFile : "",
      };
    }
  }

  // 2. React 19 RSC ReactComponentInfo: debugLocation { fileName, lineNumber, columnNumber } or debugStack
  const dbgLoc = safeGet(fiber, "debugLocation");
  if (dbgLoc && typeof dbgLoc === "object") {
    const rawFile = safeGet(dbgLoc, "fileName") || safeGet(dbgLoc, "file");
    const file = normalizeSourcePath(rawFile);
    if (file) {
      return {
        file,
        line: toPosInt(safeGet(dbgLoc, "lineNumber") ?? safeGet(dbgLoc, "line")),
        column: toPosInt(safeGet(dbgLoc, "columnNumber") ?? safeGet(dbgLoc, "column")),
        rawUrl: typeof rawFile === "string" ? rawFile : "",
      };
    }
  }

  // 3. React 19: _debugStack / debugStack (Error with V8/FF/Safari stack trace)
  const dbgStack = safeGet(fiber, "_debugStack") || safeGet(fiber, "debugStack");
  if (dbgStack) {
    const parsed = parseDebugStack(dbgStack);
    if (parsed) return parsed;
  }

  return null;
}

function isNextRuntimeHint(rawUrl, file, rsc, win) {
  if (rsc) return true;
  if (typeof rawUrl === "string" && (rawUrl.includes("/_next/") || rawUrl.includes("rsc://React/Server"))) {
    return true;
  }
  if (typeof file === "string" && /^(?:app|src\/app|pages|src\/pages)\//.test(file)) {
    return true;
  }
  if (win && typeof win === "object") {
    try {
      if (win.__NEXT_DATA__ || win.next) return true;
      if (win.document?.getElementById?.("__next")) return true;
    } catch {
      /* ignore */
    }
  }
  return false;
}

function findReactFiberOnElement(el) {
  if (!el || typeof el !== "object") return null;
  let keys;
  try {
    keys = Object.keys(el);
  } catch {
    return null;
  }
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    if (k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$")) {
      return safeGet(el, k) || null;
    }
  }
  return null;
}

function extractReactSource(el, win) {
  let cur = el;
  let hostFiber = null;
  for (let d = 0; cur && d < MAX_DOM_ANCESTORS; d += 1) {
    hostFiber = findReactFiberOnElement(cur);
    if (hostFiber) break;
    cur = safeGet(cur, "parentElement");
  }
  if (!hostFiber) return null;

  let location = readFiberDebugLocation(hostFiber);
  let component = "";
  let rsc = false;
  const stack = [];
  const seenStack = new Set();

  const pushStack = (name) => {
    if (!isUserComponentName(name) || seenStack.has(name)) return;
    seenStack.add(name);
    if (!component) component = name;
    if (stack.length < MAX_STACK_ITEMS) stack.push(name);
  };

  // First follow _debugOwner chain (captures exact logical author component + React 19 RSC ReactComponentInfo)
  let owner = safeGet(hostFiber, "_debugOwner");
  let ownerHops = 0;
  while (owner && ownerHops < MAX_FIBER_HOPS) {
    const env = safeGet(owner, "env");
    if (typeof env === "string" && /server/i.test(env)) rsc = true;

    const ownerName =
      unwrapReactTypeName(safeGet(owner, "type")) ||
      (typeof safeGet(owner, "name") === "string" ? safeGet(owner, "name") : "");
    pushStack(ownerName);

    if (!location) {
      const ownerLoc = readFiberDebugLocation(owner);
      if (ownerLoc) location = ownerLoc;
    }

    owner = safeGet(owner, "_debugOwner") || safeGet(owner, "owner");
    ownerHops += 1;
  }

  // Then walk fiber.return chain to fill any missing component/location/stack context
  let fiber = safeGet(hostFiber, "return");
  let hops = 0;
  while (fiber && hops < MAX_FIBER_HOPS) {
    const env = safeGet(fiber, "env");
    if (typeof env === "string" && /server/i.test(env)) rsc = true;

    const name = unwrapReactTypeName(safeGet(fiber, "type"));
    pushStack(name);

    if (!location) {
      const fibLoc = readFiberDebugLocation(fiber);
      if (fibLoc) location = fibLoc;
    }

    if (stack.length >= MAX_STACK_ITEMS && location) break;
    fiber = safeGet(fiber, "return");
    hops += 1;
  }

  if (!component && location?.component) {
    pushStack(location.component);
  }
  if (!component && location?.file) {
    const derived = componentNameFromFile(location.file);
    if (derived) pushStack(derived);
  }

  if (!component && !location) return null;

  const framework = isNextRuntimeHint(location?.rawUrl, location?.file, rsc, win) ? "next" : "react";
  return {
    framework,
    component: component || "",
    file: location?.file || "",
    line: location?.line ?? null,
    column: location?.column ?? null,
    rsc,
    stack,
  };
}

function extractVueSource(el) {
  let cur = el;
  let comp = null;
  let vue2 = null;
  let inspectorAttr = "";
  let vnodeLoc = null;

  for (let d = 0; cur && d < MAX_DOM_ANCESTORS; d += 1) {
    if (!inspectorAttr) {
      inspectorAttr = safeAttr(cur, "data-v-inspector");
    }
    if (!vnodeLoc) {
      const vnode = safeGet(cur, "__vnode") || safeGet(cur, "_vnode");
      const start = safeGet(safeGet(vnode, "loc"), "start");
      if (start && toPosInt(safeGet(start, "line"))) {
        vnodeLoc = {
          line: toPosInt(safeGet(start, "line")),
          column: toPosInt(safeGet(start, "column")),
        };
      }
    }
    const v3 = safeGet(cur, "__vueParentComponent");
    if (v3 && typeof v3 === "object") {
      comp = v3;
      break;
    }
    const v2 = safeGet(cur, "__vue__");
    if (v2 && typeof v2 === "object") {
      vue2 = v2;
      break;
    }
    cur = safeGet(cur, "parentElement");
  }

  if (!comp && !vue2 && !inspectorAttr) return null;

  let file = "";
  let line = vnodeLoc?.line ?? null;
  let column = vnodeLoc?.column ?? null;
  let component = "";
  const stack = [];
  const seen = new Set();

  const pushStack = (name) => {
    if (!isUserComponentName(name) || seen.has(name)) return;
    seen.add(name);
    if (!component) component = name;
    if (stack.length < MAX_STACK_ITEMS) stack.push(name);
  };

  if (inspectorAttr) {
    const parsed = parseLocationString(inspectorAttr);
    if (parsed) {
      file = parsed.file;
      if (parsed.line) line = parsed.line;
      if (parsed.column) column = parsed.column;
    }
  }

  if (comp) {
    let node = comp;
    let hops = 0;
    while (node && hops < MAX_VUE_HOPS) {
      const type = safeGet(node, "type");
      const rawFile = safeGet(type, "__file");
      const normFile = normalizeSourcePath(rawFile);
      if (!file && normFile) file = normFile;

      if (!line) {
        const start = safeGet(safeGet(safeGet(node, "vnode"), "loc"), "start");
        const l = toPosInt(safeGet(start, "line"));
        if (l) {
          line = l;
          column = toPosInt(safeGet(start, "column"));
        }
      }

      const explicitName =
        safeGet(type, "name") ||
        safeGet(type, "__name") ||
        safeGet(type, "displayName") ||
        componentNameFromFile(normFile);
      pushStack(explicitName);

      if (stack.length >= MAX_STACK_ITEMS && file) break;
      node = safeGet(node, "parent");
      hops += 1;
    }
  } else if (vue2) {
    let node = vue2;
    let hops = 0;
    while (node && hops < MAX_VUE_HOPS) {
      const opts = safeGet(node, "$options");
      const rawFile = safeGet(opts, "__file");
      const normFile = normalizeSourcePath(rawFile);
      if (!file && normFile) file = normFile;

      const explicitName =
        safeGet(opts, "name") ||
        safeGet(opts, "_componentTag") ||
        componentNameFromFile(normFile);
      pushStack(explicitName);

      if (stack.length >= MAX_STACK_ITEMS && file) break;
      node = safeGet(node, "$parent");
      hops += 1;
    }
  }

  if (!component && file) {
    const derived = componentNameFromFile(file);
    if (derived) pushStack(derived);
  }

  if (!component && !file) return null;

  return {
    framework: "vue",
    component,
    file,
    line,
    column,
    rsc: false,
    stack,
  };
}

function extractSvelteSource(el) {
  let cur = el;
  let meta = null;
  for (let d = 0; cur && d < MAX_DOM_ANCESTORS; d += 1) {
    const candidate = safeGet(cur, "__svelte_meta");
    if (candidate && typeof candidate === "object") {
      meta = candidate;
      break;
    }
    cur = safeGet(cur, "parentElement");
  }
  if (!meta) return null;

  let file = "";
  let line = null;
  let column = null;
  let component = "";
  const stack = [];
  const seen = new Set();

  const pushStack = (name) => {
    if (!isUserComponentName(name) || seen.has(name)) return;
    seen.add(name);
    if (!component) component = name;
    if (stack.length < MAX_STACK_ITEMS) stack.push(name);
  };

  let node = meta;
  let hops = 0;
  while (node && hops < MAX_SVELTE_HOPS) {
    const loc = safeGet(node, "loc");
    const rawFile = safeGet(loc, "file");
    const normFile = normalizeSourcePath(rawFile);
    if (!file && normFile) {
      file = normFile;
      const rawLine = safeGet(loc, "line");
      if (typeof rawLine === "number" && Number.isFinite(rawLine) && rawLine >= 0) {
        // Svelte 4/5 dev loc.line can be 0-based on line 0; normalize 0 -> 1, keep positive integers
        line = rawLine === 0 ? 1 : Math.floor(rawLine);
      }
      const rawCol = safeGet(loc, "column");
      if (typeof rawCol === "number" && Number.isFinite(rawCol) && rawCol >= 0) {
        column = rawCol === 0 ? 1 : Math.floor(rawCol);
      }
    }
    const derived = componentNameFromFile(normFile);
    if (derived) pushStack(derived);
    if (stack.length >= MAX_STACK_ITEMS && file) break;
    node = safeGet(node, "parent");
    hops += 1;
  }

  if (!component && !file) return null;

  return {
    framework: "svelte",
    component,
    file,
    line,
    column,
    rsc: false,
    stack,
  };
}

function extractAttributeSource(el) {
  let cur = el;
  for (let d = 0; cur && d < MAX_DOM_ANCESTORS; d += 1) {
    // Astro dev toolbar attributes
    const astroFile = safeAttr(cur, "data-astro-source-file");
    if (astroFile) {
      const file = normalizeSourcePath(astroFile);
      const locStr = safeAttr(cur, "data-astro-source-loc");
      const [lStr, cStr] = locStr ? locStr.split(":") : [];
      const component = safeAttr(cur, "data-component") || componentNameFromFile(file);
      return {
        framework: "astro",
        component,
        file,
        line: toPosInt(lStr),
        column: toPosInt(cStr),
        rsc: false,
        stack: component ? [component] : [],
      };
    }

    // Generic / Vite-plugin-inspector / SWC source attributes
    const inspectorPath = safeAttr(cur, "data-inspector-relative-path") || safeAttr(cur, "data-source-file");
    if (inspectorPath) {
      const file = normalizeSourcePath(inspectorPath);
      const line = toPosInt(safeAttr(cur, "data-inspector-line") || safeAttr(cur, "data-source-line"));
      const column = toPosInt(safeAttr(cur, "data-inspector-column") || safeAttr(cur, "data-source-column"));
      const component = safeAttr(cur, "data-component") || safeAttr(cur, "data-component-name") || componentNameFromFile(file);
      const fw = file.endsWith(".vue")
        ? "vue"
        : file.endsWith(".svelte")
          ? "svelte"
          : file.endsWith(".astro")
            ? "astro"
            : /\.[jt]sx$/.test(file)
              ? "react"
              : "dom";
      return {
        framework: fw,
        component,
        file,
        line,
        column,
        rsc: false,
        stack: component ? [component] : [],
      };
    }

    const combined = safeAttr(cur, "data-source") || safeAttr(cur, "data-source-loc") || safeAttr(cur, "data-loc");
    if (combined) {
      const parsed = parseLocationString(combined);
      if (parsed) {
        const component = safeAttr(cur, "data-component") || safeAttr(cur, "data-component-name") || componentNameFromFile(parsed.file);
        const fw = parsed.file.endsWith(".vue")
          ? "vue"
          : parsed.file.endsWith(".svelte")
            ? "svelte"
            : parsed.file.endsWith(".astro")
              ? "astro"
              : /\.[jt]sx$/.test(parsed.file)
                ? "react"
                : "dom";
        return {
          framework: fw,
          component,
          file: parsed.file,
          line: parsed.line,
          column: parsed.column,
          rsc: false,
          stack: component ? [component] : [],
        };
      }
    }

    const explicitComp = safeAttr(cur, "data-component") || safeAttr(cur, "data-component-name");
    if (explicitComp) {
      return {
        framework: "dom",
        component: explicitComp.slice(0, 80),
        file: "",
        line: null,
        column: null,
        rsc: false,
        stack: [explicitComp.slice(0, 80)],
      };
    }

    // Custom Element (Web Component)
    const tag = typeof safeGet(cur, "tagName") === "string" ? safeGet(cur, "tagName").toLowerCase() : "";
    if (tag.includes("-")) {
      return {
        framework: "web-component",
        component: tag,
        file: "",
        line: null,
        column: null,
        rsc: false,
        stack: [tag],
      };
    }

    cur = safeGet(cur, "parentElement");
  }
  return null;
}

function extractTestId(el) {
  if (!el) return { testId: "", testIdAttr: "" };
  for (let i = 0; i < TEST_ID_ATTRS.length; i += 1) {
    const attr = TEST_ID_ATTRS[i];
    const val = safeAttr(el, attr);
    if (val) {
      return { testId: val.slice(0, 120), testIdAttr: attr };
    }
  }
  return { testId: "", testIdAttr: "" };
}

function formatSourceLocation(file, line = null, column = null, { includeColumn = false } = {}) {
  if (!file) return "";
  if (Number.isFinite(line) && line > 0) {
    if (includeColumn && Number.isFinite(column) && column > 0) {
      return `${file}:${line}:${column}`;
    }
    return `${file}:${line}`;
  }
  return file;
}

function frameworkDisplayName(framework, rsc = false) {
  switch (framework) {
    case "next":
      return rsc ? "Next.js · RSC" : "Next.js";
    case "react":
      return rsc ? "React · RSC" : "React";
    case "vue":
      return "Vue";
    case "svelte":
      return "Svelte";
    case "astro":
      return "Astro";
    case "web-component":
      return "Web Component";
    default:
      return "";
  }
}

function formatSourceSummary(source) {
  if (!source || typeof source !== "object") return "";
  const comp = source.component ? `<${source.component}>` : "";
  const loc = source.shortLocation || source.location || "";
  if (comp && loc) return `${comp} · ${loc}`;
  if (loc) return loc;
  if (comp) return comp;
  if (source.testId) return `[${source.testIdAttr || "data-testid"}="${source.testId}"]`;
  return "";
}

function hasSourceInfo(source) {
  if (!source || typeof source !== "object") return false;
  return Boolean(source.component || source.file || source.testId);
}

function clearSourceCache(el = null) {
  if (!SOURCE_CACHE) return;
  if (el && typeof el === "object") {
    SOURCE_CACHE.delete(el);
  }
}

function inspectElementSource(el, { fresh = false, win = typeof window !== "undefined" ? window : null } = {}) {
  if (!el || typeof el !== "object") return null;

  if (!fresh && SOURCE_CACHE && SOURCE_CACHE.has(el)) {
    return SOURCE_CACHE.get(el);
  }

  let detected =
    extractReactSource(el, win) ||
    extractVueSource(el) ||
    extractSvelteSource(el) ||
    extractAttributeSource(el);

  const { testId, testIdAttr } = extractTestId(el);

  if (!detected && !testId) {
    if (SOURCE_CACHE) SOURCE_CACHE.set(el, null);
    return null;
  }

  const file = detected?.file || "";
  const shortFile = basenameOfPath(file);
  const line = detected?.line ?? null;
  const column = detected?.column ?? null;
  const location = formatSourceLocation(file, line, column, { includeColumn: false });
  const shortLocation = formatSourceLocation(shortFile, line, column, { includeColumn: false });

  const result = {
    framework: detected?.framework || "dom",
    component: detected?.component || "",
    file,
    shortFile,
    line,
    column,
    location,
    shortLocation,
    testId,
    testIdAttr,
    rsc: Boolean(detected?.rsc),
    stack: Array.isArray(detected?.stack) ? detected.stack.slice(0, MAX_STACK_ITEMS) : [],
  };

  if (SOURCE_CACHE) SOURCE_CACHE.set(el, result);
  return result;
}

  exports.componentNameFromFile = componentNameFromFile;
  exports.normalizeSourcePath = normalizeSourcePath;
  exports.basenameOfPath = basenameOfPath;
  exports.parseLocationString = parseLocationString;
  exports.parseDebugStack = parseDebugStack;
  exports.formatSourceLocation = formatSourceLocation;
  exports.frameworkDisplayName = frameworkDisplayName;
  exports.formatSourceSummary = formatSourceSummary;
  exports.hasSourceInfo = hasSourceInfo;
  exports.clearSourceCache = clearSourceCache;
  exports.inspectElementSource = inspectElementSource;
  };

  __mods["core/dom.js"] = function(__req, exports) {
// SPDX-License-Identifier: MIT
// Semantic DOM selector synthesis, ancestor trail, component detection, and Shadow DOM boundary helpers.

const { inspectElementSource } = __req("core/component-source.js");

const OVERLAY_HOST_ID = "dsh-redline-host";

const UTILITY_CLASS_RE = /^(?:css-[a-z0-9]+|sc-[a-zA-Z0-9]+|jsx-\d+|_[a-zA-Z0-9]{5,}|[a-z]{1,2}-[0-9a-z[\]/]+)$/;
const HASH_ID_RE = /^(?:[0-9a-f]{8,}|:r[0-9a-z]+:|react-.*-\d+|radix-.*|headlessui-.*)$/i;

function escapeIdent(value) {
  const str = String(value ?? "");
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(str);
  }
  return str.replace(/([^\w-])/g, "\\$1");
}

function isOverlayNode(node) {
  let cur = node;
  while (cur) {
    if (cur.id === OVERLAY_HOST_ID || cur.id === "dsh-redline-ref-layer") return true;
    if (cur.dataset && (cur.dataset.dshRedlineForce === "1" || cur.dataset.dshRedlineIgnore === "1")) return true;
    const root = typeof cur.getRootNode === "function" ? cur.getRootNode() : null;
    if (root && root.host && root.host.id === OVERLAY_HOST_ID) return true;
    cur = cur.parentNode || cur.host || null;
  }
  return false;
}

function countSelectorMatches(selector, root = typeof document !== "undefined" ? document : null) {
  if (!selector || !root || typeof root.querySelectorAll !== "function") return 0;
  try {
    return root.querySelectorAll(selector).length;
  } catch {
    return 0;
  }
}

function locate(selector, root = typeof document !== "undefined" ? document : null) {
  if (!selector || !root || typeof root.querySelector !== "function") return null;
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

function cssPath(el, root = typeof document !== "undefined" ? document : null) {
  if (!el || el.nodeType !== 1) return "";
  const tag = el.tagName.toLowerCase();

  // 1. Prefer unique data-testid / data-test-id
  for (const attr of ["data-testid", "data-test-id", "data-cy"]) {
    const val = el.getAttribute?.(attr);
    if (val && val.trim()) {
      const sel = `[${attr}="${val.replace(/"/g, '\\"')}"]`;
      if (countSelectorMatches(sel, root) === 1) return sel;
    }
  }

  // 2. Prefer semantic unique #id
  const id = el.getAttribute?.("id");
  if (id && id.trim() && !HASH_ID_RE.test(id.trim())) {
    const sel = `#${escapeIdent(id.trim())}`;
    if (countSelectorMatches(sel, root) === 1) return sel;
  }

  // 3. Build shortest unambiguous path upward
  const queryRoot =
    root ||
    (typeof el.getRootNode === "function" ? el.getRootNode() : null) ||
    (typeof document !== "undefined" ? document : null);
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

function quickLabel(el) {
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

function ancestorTrail(el, maxDepth = 10) {
  const trail = [];
  let cur = el?.parentElement ?? null;
  while (cur && trail.length < maxDepth) {
    const tag = cur.tagName?.toLowerCase?.() ?? "";
    if (tag === "html") break;
    if (!isOverlayNode(cur)) {
      trail.push({
        element: cur,
        label: quickLabel(cur),
        selector: cssPath(cur),
      });
    }
    if (tag === "body") break;
    cur = cur.parentElement;
  }
  return trail;
}

function detectComponentName(el) {
  const source = inspectElementSource(el);
  return source?.component || "";
}

function detectPseudos(el, getStyle = typeof getComputedStyle === "function" ? getComputedStyle : null) {
  if (!el || el.nodeType !== 1 || !getStyle) return [];
  const found = [];
  for (const pseudo of ["::before", "::after"]) {
    try {
      const cs = getStyle(el, pseudo);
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

function elementTextSnippet(el, maxLen = 140) {
  if (!el) return "";
  const raw = String(el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
  return raw.length > maxLen ? `${raw.slice(0, maxLen - 1)}…` : raw;
}

function elementRole(el) {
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

function captureViewport(win = typeof window !== "undefined" ? window : null) {
  if (!win) return { width: 0, height: 0, scrollX: 0, scrollY: 0, dpr: 1 };
  return {
    width: Math.round(win.innerWidth || 0),
    height: Math.round(win.innerHeight || 0),
    scrollX: Math.round(win.scrollX || 0),
    scrollY: Math.round(win.scrollY || 0),
    dpr: Number((win.devicePixelRatio || 1).toFixed(2)),
  };
}

  exports.escapeIdent = escapeIdent;
  exports.isOverlayNode = isOverlayNode;
  exports.countSelectorMatches = countSelectorMatches;
  exports.locate = locate;
  exports.cssPath = cssPath;
  exports.quickLabel = quickLabel;
  exports.ancestorTrail = ancestorTrail;
  exports.detectComponentName = detectComponentName;
  exports.detectPseudos = detectPseudos;
  exports.elementTextSnippet = elementTextSnippet;
  exports.elementRole = elementRole;
  exports.captureViewport = captureViewport;
  exports.OVERLAY_HOST_ID = OVERLAY_HOST_ID;
  };

  __mods["core/handoff-context.js"] = function(__req, exports) {
const { isOverlayNode } = __req("core/dom.js");

const DEFAULT_ERROR_WINDOW_MS = 10_000;
const MAX_RECENT_ERRORS = 8;
const MAX_BUFFER_ERRORS = 32;

const SENSITIVE_QUERY_KEYS = new Set([
  "token",
  "access_token",
  "refresh_token",
  "id_token",
  "key",
  "apikey",
  "api_key",
  "secret",
  "client_secret",
  "auth",
  "authorization",
  "password",
  "passwd",
  "pwd",
  "session",
  "sessionid",
  "sig",
  "signature",
  "jwt",
  "code",
]);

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

let cachedRootTokenMap = null;
let cachedRootTokenAt = 0;

function isInternalRedlineRequest(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl) return false;
  return /(?:^|\/)\.lr(?:\/|$|\?)/.test(rawUrl);
}

function redactSensitiveText(input, maxLen = 320) {
  if (typeof input !== "string" || input.length === 0) return "";
  let out = input
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*/gi, "$1 [redacted]")
    .replace(/\b(sk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{12,}|pk_(?:live|test)_[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z\-_]{20,}|gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|xox[baprs]-[A-Za-z0-9-]{10,}|dsh_(?:live|sec)_[A-Za-z0-9_-]{10,})\b/g, "[redacted-key]")
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}\b/g, "[redacted-jwt]")
    .replace(/([?&](?:token|access_token|refresh_token|id_token|key|apikey|api_key|secret|client_secret|auth|authorization|password|passwd|pwd|session|sessionid|sig|signature|jwt)=)[^&#\s]+/gi, "$1[redacted]")
    .replace(/(\b(?:authorization|api[-_]?key|secret|password|passwd|access[-_]?token|refresh[-_]?token)\b\s*[:=]\s*["']?)([^\s"',;}{]+)/gi, "$1[redacted]");
  out = out.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
  if (out.length > maxLen) {
    return `${out.slice(0, Math.max(0, maxLen - 1))}…`;
  }
  return out;
}

function scrubHandoffUrl(rawUrl, baseOrigin = "") {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return "";
  try {
    const fallbackBase =
      baseOrigin ||
      (typeof window !== "undefined" && window.location && window.location.origin
        ? window.location.origin
        : "http://localhost");
    const parsed = new URL(rawUrl, fallbackBase);
    const params = new URLSearchParams(parsed.search);
    let mutated = false;
    for (const key of Array.from(params.keys())) {
      const lower = key.toLowerCase();
      if (
        SENSITIVE_QUERY_KEYS.has(lower) ||
        lower.includes("token") ||
        lower.includes("secret") ||
        lower.includes("password") ||
        lower.includes("apikey")
      ) {
        params.set(key, "[redacted]");
        mutated = true;
      }
    }
    const qs = mutated ? (params.toString() ? `?${params.toString()}` : "") : parsed.search;
    if (baseOrigin && parsed.origin === baseOrigin) {
      return `${parsed.pathname}${qs}`.slice(0, 240);
    }
    return `${parsed.origin}${parsed.pathname}${qs}`.slice(0, 240);
  } catch {
    return redactSensitiveText(rawUrl, 240);
  }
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

function extractMinimalHtmlSubtree(el, options = {}) {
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

function findSemanticRegionSelector(el) {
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
  const now = Date.now();
  if (cachedRootTokenMap && now - cachedRootTokenAt < 3000) {
    return cachedRootTokenMap;
  }
  const valueToToken = new Map();
  if (!doc || !doc.documentElement || typeof window === "undefined" || typeof window.getComputedStyle !== "function") {
    return valueToToken;
  }
  try {
    const rootStyle = window.getComputedStyle(doc.documentElement);
    const seenNames = new Set();
    const sheets = doc.styleSheets ? Array.from(doc.styleSheets) : [];
    for (const sheet of sheets) {
      let rules;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      if (!rules) continue;
      for (const rule of rules) {
        if (!rule || !rule.style) continue;
        const sel = String(rule.selectorText || "");
        if (!sel.includes(":root") && !sel.includes("html")) continue;
        for (let i = 0; i < rule.style.length; i += 1) {
          const prop = rule.style[i];
          if (typeof prop === "string" && prop.startsWith("--") && !prop.startsWith("--lr-")) {
            seenNames.add(prop);
          }
        }
      }
    }
    for (const name of seenNames) {
      const resolved = rootStyle.getPropertyValue(name).trim();
      if (!resolved) continue;
      if (!valueToToken.has(resolved)) {
        valueToToken.set(resolved, name);
      }
    }
  } catch {
  }
  cachedRootTokenMap = valueToToken;
  cachedRootTokenAt = now;
  return valueToToken;
}

function extractRelevantClassesAndTokens(el, options = {}) {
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
  if (doc && doc.styleSheets && typeof el.matches === "function") {
    try {
      const sheets = Array.from(doc.styleSheets);
      for (const sheet of sheets) {
        let rules;
        try {
          rules = sheet.cssRules;
        } catch {
          continue;
        }
        if (!rules) continue;
        for (const rule of rules) {
          if (!rule || !rule.selectorText || !rule.style) continue;
          let matched = false;
          try {
            matched = el.matches(rule.selectorText);
          } catch {
            continue;
          }
          if (!matched) continue;
          const cssText = String(rule.style.cssText || "");
          if (cssText.includes("var(--")) {
            const varRe = /var\(\s*(--[A-Za-z0-9_-]+)/g;
            let m;
            while ((m = varRe.exec(cssText)) !== null) {
              recordTokenName(m[1]);
            }
          }
          if (tokenMap.size >= maxTokens) break;
        }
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

function extractCompactComputedStyles(el) {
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

function extractSmartDomContext(el, options = {}) {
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

function formatConsoleArgList(args) {
  const parts = [];
  for (const item of Array.isArray(args) ? args : [args]) {
    if (item === null) parts.push("null");
    else if (item === undefined) parts.push("undefined");
    else if (item instanceof Error) parts.push(`${item.name || "Error"}: ${item.message || ""}`.trim());
    else if (typeof item === "string") parts.push(item);
    else if (typeof item === "number" || typeof item === "boolean") parts.push(String(item));
    else if (typeof item === "object") {
      try {
        parts.push(JSON.stringify(item));
      } catch {
        parts.push(Object.prototype.toString.call(item));
      }
    } else {
      parts.push(String(item));
    }
  }
  return parts.join(" ");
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

function mergeRecentErrors(listA = [], listB = [], maxEntries = MAX_RECENT_ERRORS) {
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

function createPassiveErrorMonitor(options = {}) {
  const windowMs = Number.isFinite(Number(options.windowMs)) ? Math.max(1000, Number(options.windowMs)) : DEFAULT_ERROR_WINDOW_MS;
  const maxEntries = Number.isFinite(Number(options.maxEntries)) ? Math.max(4, Number(options.maxEntries)) : MAX_RECENT_ERRORS;
  const bufferLimit = Number.isFinite(Number(options.bufferLimit)) ? Math.max(maxEntries, Number(options.bufferLimit)) : MAX_BUFFER_ERRORS;
  const nowFn = typeof options.now === "function" ? options.now : () => Date.now();
  const win = options.targetWindow !== undefined ? options.targetWindow : (typeof window !== "undefined" ? window : null);
  const cons = options.targetConsole !== undefined ? options.targetConsole : (typeof console !== "undefined" ? console : null);
  const xhrProto = options.targetXhrProto !== undefined
    ? options.targetXhrProto
    : (typeof XMLHttpRequest !== "undefined" ? XMLHttpRequest.prototype : null);
  const baseOrigin =
    typeof options.baseOrigin === "string"
      ? options.baseOrigin
      : (win && win.location && win.location.origin ? win.location.origin : "");

  const entries = [];
  let active = true;

  function pushEntry(entry) {
    if (!active || !entry) return;
    const cleanMsg = redactSensitiveText(String(entry.message || ""), 280);
    if (!cleanMsg) return;
    if (cleanMsg.includes("[dsh-redline]")) return;
    const item = {
      kind: entry.kind || "runtime",
      at: Number.isFinite(Number(entry.at)) ? Number(entry.at) : nowFn(),
      message: cleanMsg,
    };
    if (entry.method) item.method = String(entry.method).toUpperCase().slice(0, 12);
    if (entry.url) item.url = scrubHandoffUrl(String(entry.url), baseOrigin);
    if (Number.isFinite(Number(entry.status))) item.status = Number(entry.status);
    if (entry.source) item.source = redactSensitiveText(String(entry.source), 140);
    entries.push(item);
    if (entries.length > bufferLimit) {
      entries.splice(0, entries.length - bufferLimit);
    }
  }

  const onWindowError = (ev) => {
    if (!active || !ev) return;
    const msg = ev.message || (ev.error && ev.error.message) || "Uncaught runtime error";
    const loc = ev.filename ? `${scrubHandoffUrl(ev.filename, baseOrigin)}${ev.lineno ? `:${ev.lineno}` : ""}` : "";
    pushEntry({ kind: "runtime", message: msg, source: loc || "window.error" });
  };

  const onUnhandledRejection = (ev) => {
    if (!active || !ev) return;
    const reason = ev.reason;
    const msg =
      reason instanceof Error
        ? `${reason.name || "Error"}: ${reason.message || ""}`.trim()
        : typeof reason === "string"
          ? reason
          : formatConsoleArgList([reason]);
    pushEntry({ kind: "runtime", message: `Unhandled rejection: ${msg || "Promise rejected"}`, source: "unhandledrejection" });
  };

  if (win && typeof win.addEventListener === "function") {
    win.addEventListener("error", onWindowError, true);
    win.addEventListener("unhandledrejection", onUnhandledRejection);
  }

  let origConsoleError = null;
  let wrappedConsoleError = null;
  if (cons && typeof cons.error === "function") {
    origConsoleError = cons.error;
    wrappedConsoleError = function patchedRedlineConsoleError(...args) {
      if (active) {
        try {
          pushEntry({
            kind: "console",
            message: formatConsoleArgList(args),
            source: "console.error",
          });
        } catch {
        }
      }
      return origConsoleError.apply(this, args);
    };
    try {
      cons.error = wrappedConsoleError;
    } catch {
      origConsoleError = null;
      wrappedConsoleError = null;
    }
  }

  let origFetch = null;
  let wrappedFetch = null;
  if (win && typeof win.fetch === "function") {
    origFetch = win.fetch;
    wrappedFetch = function patchedRedlineFetch(input, init) {
      const rawUrl = typeof input === "string" ? input : (input && typeof input.url === "string" ? input.url : "");
      const method = (init && init.method) || (input && input.method) || "GET";
      if (!active || isInternalRedlineRequest(rawUrl)) {
        return origFetch.apply(this, arguments);
      }
      let promise;
      try {
        promise = origFetch.apply(this, arguments);
      } catch (err) {
        pushEntry({
          kind: "network",
          method,
          url: rawUrl,
          status: 0,
          message: err && err.message ? err.message : "Network request failed",
        });
        throw err;
      }
      if (promise && typeof promise.then === "function") {
        promise.then(
          (res) => {
            if (!active || !res) return;
            const status = Number(res.status);
            if (Number.isFinite(status) && status >= 400) {
              pushEntry({
                kind: "network",
                method,
                url: res.url || rawUrl,
                status,
                message: `HTTP ${status}${res.statusText ? ` ${res.statusText}` : ""}`,
              });
            }
          },
          (err) => {
            if (!active) return;
            pushEntry({
              kind: "network",
              method,
              url: rawUrl,
              status: 0,
              message: err && err.message ? err.message : "Network request failed",
            });
          }
        );
      }
      return promise;
    };
    try {
      win.fetch = wrappedFetch;
    } catch {
      origFetch = null;
      wrappedFetch = null;
    }
  }

  let origXhrOpen = null;
  let origXhrSend = null;
  let wrappedXhrOpen = null;
  let wrappedXhrSend = null;
  const xhrMeta = new WeakMap();
  if (xhrProto && typeof xhrProto.open === "function" && typeof xhrProto.send === "function") {
    origXhrOpen = xhrProto.open;
    origXhrSend = xhrProto.send;
    wrappedXhrOpen = function patchedRedlineXhrOpen(method, url) {
      if (active) {
        xhrMeta.set(this, { method: String(method || "GET").toUpperCase(), url: String(url || "") });
      }
      return origXhrOpen.apply(this, arguments);
    };
    wrappedXhrSend = function patchedRedlineXhrSend() {
      const meta = xhrMeta.get(this);
      if (active && meta && !isInternalRedlineRequest(meta.url) && typeof this.addEventListener === "function") {
        const onLoadEnd = () => {
          this.removeEventListener("loadend", onLoadEnd);
          if (!active) return;
          const status = Number(this.status);
          if (status === 0 || status >= 400) {
            pushEntry({
              kind: "network",
              method: meta.method,
              url: this.responseURL || meta.url,
              status: Number.isFinite(status) ? status : 0,
              message: status >= 400
                ? `HTTP ${status}${this.statusText ? ` ${this.statusText}` : ""}`
                : "XHR network failure",
            });
          }
        };
        this.addEventListener("loadend", onLoadEnd);
      }
      return origXhrSend.apply(this, arguments);
    };
    try {
      xhrProto.open = wrappedXhrOpen;
      xhrProto.send = wrappedXhrSend;
    } catch {
      origXhrOpen = null;
      origXhrSend = null;
      wrappedXhrOpen = null;
      wrappedXhrSend = null;
    }
  }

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
    if (win && typeof win.removeEventListener === "function") {
      win.removeEventListener("error", onWindowError, true);
      win.removeEventListener("unhandledrejection", onUnhandledRejection);
    }
    if (cons && origConsoleError && cons.error === wrappedConsoleError) {
      try { cons.error = origConsoleError; } catch {}
    }
    if (win && origFetch && win.fetch === wrappedFetch) {
      try { win.fetch = origFetch; } catch {}
    }
    if (xhrProto && origXhrOpen && xhrProto.open === wrappedXhrOpen) {
      try { xhrProto.open = origXhrOpen; } catch {}
    }
    if (xhrProto && origXhrSend && xhrProto.send === wrappedXhrSend) {
      try { xhrProto.send = origXhrSend; } catch {}
    }
  }

  return {
    getRecentErrors,
    recordError: pushEntry,
    clear,
    destroy,
  };
}

  exports.isInternalRedlineRequest = isInternalRedlineRequest;
  exports.redactSensitiveText = redactSensitiveText;
  exports.scrubHandoffUrl = scrubHandoffUrl;
  exports.extractMinimalHtmlSubtree = extractMinimalHtmlSubtree;
  exports.findSemanticRegionSelector = findSemanticRegionSelector;
  exports.extractRelevantClassesAndTokens = extractRelevantClassesAndTokens;
  exports.extractCompactComputedStyles = extractCompactComputedStyles;
  exports.extractSmartDomContext = extractSmartDomContext;
  exports.mergeRecentErrors = mergeRecentErrors;
  exports.createPassiveErrorMonitor = createPassiveErrorMonitor;
  exports.DEFAULT_ERROR_WINDOW_MS = DEFAULT_ERROR_WINDOW_MS;
  exports.MAX_RECENT_ERRORS = MAX_RECENT_ERRORS;
  exports.MAX_BUFFER_ERRORS = MAX_BUFFER_ERRORS;
  };

  __mods["core/geometry.js"] = function(__req, exports) {
// SPDX-License-Identifier: MIT
// Pure geometry math: collision-free popover placement, Figma spacing guides, box-model bands, angle snapping, edge clustering.

function roundPx(value) {
  return Math.round(Number(value) || 0);
}

function clampAxis(desired, size, extent, margin = 12) {
  const max = Math.max(margin, extent - size - margin);
  return Math.max(margin, Math.min(max, desired));
}

function boxOfRect(rect) {
  const left = Number(rect?.left) || 0;
  const top = Number(rect?.top) || 0;
  const width = Math.max(0, Number(rect?.width) || 0);
  const height = Math.max(0, Number(rect?.height) || 0);
  return {
    left,
    top,
    width,
    height,
    right: rect?.right != null ? Number(rect.right) : left + width,
    bottom: rect?.bottom != null ? Number(rect.bottom) : top + height,
  };
}

function placePopover(anchorRect, panelSize, viewport, margin = 14) {
  const a = boxOfRect(anchorRect);
  const pw = Math.max(120, Number(panelSize?.width) || 340);
  const ph = Math.max(100, Number(panelSize?.height) || 260);
  const vw = Math.max(320, Number(viewport?.width) || 1280);
  const vh = Math.max(320, Number(viewport?.height) || 800);
  const gap = 14;

  const spaceRight = vw - a.right - margin;
  const spaceLeft = a.left - margin;
  const spaceBottom = vh - a.bottom - margin;
  const spaceTop = a.top - margin;

  let chosen;
  if (spaceRight >= pw + gap) {
    chosen = { side: "right", x: a.right + gap, y: a.top };
  } else if (spaceLeft >= pw + gap) {
    chosen = { side: "left", x: a.left - pw - gap, y: a.top };
  } else if (spaceBottom >= ph + gap) {
    chosen = { side: "bottom", x: a.left + (a.width - pw) / 2, y: a.bottom + gap };
  } else if (spaceTop >= ph + gap) {
    chosen = { side: "top", x: a.left + (a.width - pw) / 2, y: a.top - ph - gap };
  } else if (spaceRight >= spaceLeft) {
    chosen = { side: "right", x: a.right + gap, y: a.top };
  } else {
    chosen = { side: "top", x: a.left + (a.width - pw) / 2, y: a.top - ph - gap };
  }

  return {
    left: Math.round(clampAxis(chosen.x, pw, vw, margin)),
    top: Math.round(clampAxis(chosen.y, ph, vh, margin)),
    side: chosen.side,
  };
}

function overlapCenter(start, end, otherStart, otherEnd) {
  const lo = Math.max(start, otherStart);
  const hi = Math.min(end, otherEnd);
  if (hi > lo) return (lo + hi) / 2;
  return (start + end) / 2;
}

function makeVerticalGuide(side, x, y1, y2, extStart, extEnd) {
  const from = Math.min(y1, y2);
  const to = Math.max(y1, y2);
  const distance = roundPx(to - from);
  if (distance <= 0) return null;
  const extensions = [];
  if (extStart !== undefined && extEnd !== undefined && Math.abs(extEnd - extStart) > 1) {
    extensions.push({
      axis: "h",
      x: Math.min(extStart, extEnd),
      y: y2,
      length: Math.abs(extEnd - extStart),
    });
  }
  return { side, axis: "v", x, start: from, end: to, distance, extensions };
}

function makeHorizontalGuide(side, y, x1, x2, extStart, extEnd) {
  const from = Math.min(x1, x2);
  const to = Math.max(x1, x2);
  const distance = roundPx(to - from);
  if (distance <= 0) return null;
  const extensions = [];
  if (extStart !== undefined && extEnd !== undefined && Math.abs(extEnd - extStart) > 1) {
    extensions.push({
      axis: "v",
      x: x2,
      y: Math.min(extStart, extEnd),
      length: Math.abs(extEnd - extStart),
    });
  }
  return { side, axis: "h", y, start: from, end: to, distance, extensions };
}

function measureBetween(rectA, rectB) {
  const a = boxOfRect(rectA);
  const b = boxOfRect(rectB);
  const guides = [];

  const aInsideB = a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
  const bInsideA = b.left >= a.left && b.right <= a.right && b.top >= a.top && b.bottom <= a.bottom;

  if (aInsideB || bInsideA) {
    const inner = aInsideB ? a : b;
    const outer = aInsideB ? b : a;
    const cx = inner.left + inner.width / 2;
    const cy = inner.top + inner.height / 2;
    for (const g of [
      makeVerticalGuide("top", cx, outer.top, inner.top),
      makeVerticalGuide("bottom", cx, inner.bottom, outer.bottom),
      makeHorizontalGuide("left", cy, outer.left, inner.left),
      makeHorizontalGuide("right", cy, inner.right, outer.right),
    ]) {
      if (g) guides.push(g);
    }
    return guides;
  }

  const cx = overlapCenter(a.left, a.right, b.left, b.right);
  const cy = overlapCenter(a.top, a.bottom, b.top, b.bottom);
  const xOverlaps = Math.min(a.right, b.right) > Math.max(a.left, b.left);
  const yOverlaps = Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);

  if (b.bottom <= a.top) {
    const g = makeVerticalGuide("top", cx, b.bottom, a.top, xOverlaps ? undefined : cx, xOverlaps ? undefined : cx < b.left ? b.left : b.right);
    if (g) guides.push(g);
  } else if (b.top >= a.bottom) {
    const g = makeVerticalGuide("bottom", cx, a.bottom, b.top, xOverlaps ? undefined : cx, xOverlaps ? undefined : cx < b.left ? b.left : b.right);
    if (g) guides.push(g);
  }

  if (b.right <= a.left) {
    const g = makeHorizontalGuide("left", cy, b.right, a.left, yOverlaps ? undefined : cy, yOverlaps ? undefined : cy < b.top ? b.top : b.bottom);
    if (g) guides.push(g);
  } else if (b.left >= a.right) {
    const g = makeHorizontalGuide("right", cy, a.right, b.left, yOverlaps ? undefined : cy, yOverlaps ? undefined : cy < b.top ? b.top : b.bottom);
    if (g) guides.push(g);
  }

  if (guides.length === 0) {
    const td = makeVerticalGuide("top", cx, a.top, b.top);
    const ld = makeHorizontalGuide("left", cy, a.left, b.left);
    if (td) guides.push(td);
    if (ld) guides.push(ld);
  }

  return guides;
}

function toSpacing(guides, targetMeta) {
  if (!Array.isArray(guides) || guides.length === 0) return null;
  const out = {
    to: targetMeta?.label || "",
    selector: targetMeta?.selector || "",
    parent: Boolean(targetMeta?.parent),
  };
  for (const g of guides) {
    if (g && g.side && Number.isFinite(g.distance)) out[g.side] = g.distance;
  }
  return out;
}

function pxNum(value) {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}

function boxModelOf(el, getStyle = typeof getComputedStyle === "function" ? getComputedStyle : null) {
  if (!el || !getStyle) return null;
  const cs = getStyle(el);
  if (!cs) return null;
  return {
    margin: {
      top: pxNum(cs.marginTop),
      right: pxNum(cs.marginRight),
      bottom: pxNum(cs.marginBottom),
      left: pxNum(cs.marginLeft),
    },
    padding: {
      top: pxNum(cs.paddingTop),
      right: pxNum(cs.paddingRight),
      bottom: pxNum(cs.paddingBottom),
      left: pxNum(cs.paddingLeft),
    },
    border: {
      top: pxNum(cs.borderTopWidth),
      right: pxNum(cs.borderRightWidth),
      bottom: pxNum(cs.borderBottomWidth),
      left: pxNum(cs.borderLeftWidth),
    },
    display: cs.display || "",
    flexDirection: cs.flexDirection || "row",
    rowGap: pxNum(cs.rowGap),
    columnGap: pxNum(cs.columnGap),
  };
}

function marginBandsFor(box, model) {
  if (!model) return [];
  const { margin: m } = model;
  const bands = [];
  if (m.top > 0) bands.push({ kind: "margin", side: "top", value: roundPx(m.top), left: box.left, top: box.top - m.top, width: box.width, height: m.top });
  if (m.bottom > 0) bands.push({ kind: "margin", side: "bottom", value: roundPx(m.bottom), left: box.left, top: box.bottom, width: box.width, height: m.bottom });
  if (m.left > 0) bands.push({ kind: "margin", side: "left", value: roundPx(m.left), left: box.left - m.left, top: box.top, width: m.left, height: box.height });
  if (m.right > 0) bands.push({ kind: "margin", side: "right", value: roundPx(m.right), left: box.right, top: box.top, width: m.right, height: box.height });
  return bands;
}

function paddingBandsFor(box, model) {
  if (!model) return [];
  const { padding: p, border: b } = model;
  const il = box.left + b.left;
  const it = box.top + b.top;
  const iw = Math.max(0, box.width - b.left - b.right);
  const ih = Math.max(0, box.height - b.top - b.bottom);
  const bands = [];
  if (p.top > 0) bands.push({ kind: "padding", side: "top", value: roundPx(p.top), left: il, top: it, width: iw, height: p.top });
  if (p.bottom > 0) bands.push({ kind: "padding", side: "bottom", value: roundPx(p.bottom), left: il, top: it + ih - p.bottom, width: iw, height: p.bottom });
  if (p.left > 0) bands.push({ kind: "padding", side: "left", value: roundPx(p.left), left: il, top: it + p.top, width: p.left, height: Math.max(0, ih - p.top - p.bottom) });
  if (p.right > 0) bands.push({ kind: "padding", side: "right", value: roundPx(p.right), left: il + iw - p.right, top: it + p.top, width: p.right, height: Math.max(0, ih - p.top - p.bottom) });
  return bands;
}

function gapBandsFor(el, model) {
  if (!el || !model) return [];
  if (!model.display.includes("flex") && !model.display.includes("grid")) return [];
  if (model.rowGap <= 0 && model.columnGap <= 0) return [];
  const children = [...el.children]
    .map((c) => boxOfRect(c.getBoundingClientRect()))
    .filter((r) => r.width > 0 && r.height > 0);
  if (children.length < 2) return [];
  const bands = [];
  for (let i = 0; i < children.length - 1 && bands.length < 24; i += 1) {
    const a = children[i];
    const b = children[i + 1];
    const sameRow = Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
    if (sameRow && b.left > a.right && model.columnGap > 0) {
      const gapW = b.left - a.right;
      if (gapW <= model.columnGap + 4) {
        bands.push({
          kind: "gap",
          side: "column",
          value: roundPx(gapW),
          left: a.right,
          top: Math.max(a.top, b.top),
          width: gapW,
          height: Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top),
        });
      }
    } else if (!sameRow && b.top > a.bottom && model.rowGap > 0) {
      const gapH = b.top - a.bottom;
      if (gapH <= model.rowGap + 4) {
        bands.push({
          kind: "gap",
          side: "row",
          value: roundPx(gapH),
          left: Math.min(a.left, b.left),
          top: a.bottom,
          width: Math.max(a.right, b.right) - Math.min(a.left, b.left),
          height: gapH,
        });
      }
    }
  }
  return bands;
}

function snapAngle(from, to, stepDeg = 15) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.001) return { x: to.x, y: to.y };
  const stepRad = (stepDeg * Math.PI) / 180;
  const snapped = Math.round(Math.atan2(dy, dx) / stepRad) * stepRad;
  return {
    x: from.x + Math.cos(snapped) * dist,
    y: from.y + Math.sin(snapped) * dist,
  };
}

function clusterEdgePins(entries, viewport, margin = 20) {
  const clusters = [];
  const vw = viewport.width || 1280;
  const vh = viewport.height || 800;
  const offscreen = [];

  for (const entry of entries) {
    const { x, y, pin } = entry;
    if (x >= 0 && x <= vw && y >= 0 && y <= vh) continue;
    let side = "bottom";
    let cx = clampAxis(x, 42, vw, margin);
    let cy = clampAxis(y, 28, vh, margin);
    if (y < 0) {
      side = "top";
      cy = margin;
    } else if (y > vh) {
      side = "bottom";
      cy = vh - 40 - margin;
    } else if (x < 0) {
      side = "left";
      cx = margin;
    } else {
      side = "right";
      cx = vw - 48 - margin;
    }
    offscreen.push({ side, x: cx, y: cy, pins: [pin] });
  }

  for (const item of offscreen) {
    const existing = clusters.find((c) => c.side === item.side && Math.hypot(c.x - item.x, c.y - item.y) < 46);
    if (existing) existing.pins.push(item.pins[0]);
    else clusters.push(item);
  }
  return clusters;
}

const ALL_DOCK_SLOTS = [
  "bottom-center",
  "bottom-left",
  "bottom-right",
  "top-center",
  "top-left",
  "top-right",
];

function computeDockRect(dockPos, dockSize, viewport, margin = 16) {
  const vw = Math.max(320, Number(viewport?.width) || 1280);
  const vh = Math.max(240, Number(viewport?.height) || 800);
  const rawW = Math.max(120, Number(dockSize?.width) || 460);
  const width = Math.min(rawW, Math.max(120, vw - margin * 2));
  const height = Math.max(36, Number(dockSize?.height) || 48);

  const isTop = String(dockPos || "").startsWith("top");
  const isLeft = String(dockPos || "").endsWith("left");
  const isRight = String(dockPos || "").endsWith("right");

  const left = isLeft
    ? margin
    : isRight
      ? Math.max(margin, vw - width - margin)
      : Math.max(margin, (vw - width) / 2);

  const top = isTop ? margin : Math.max(margin, vh - height - margin);

  return {
    left: Math.round(left),
    top: Math.round(top),
    width: Math.round(width),
    height: Math.round(height),
  };
}

function pickBestDock(point, dockSize, viewport, currentDock = "bottom-center", margin = 16) {
  const vw = Math.max(320, Number(viewport?.width) || 1280);
  const vh = Math.max(240, Number(viewport?.height) || 800);
  const px = Number(point?.x) || 0;
  const py = Number(point?.y) || 0;
  const hysteresis = 26;

  let best = null;
  for (const slot of ALL_DOCK_SLOTS) {
    const isTop = slot.startsWith("top");
    const isLeft = slot.endsWith("left");
    const isRight = slot.endsWith("right");
    const anchorX = isLeft ? vw * 0.18 : isRight ? vw * 0.82 : vw * 0.5;
    const anchorY = isTop ? vh * 0.16 : vh * 0.84;
    const anchorDist = Math.hypot(px - anchorX, py - anchorY);
    const score = slot === currentDock ? Math.max(0, anchorDist - hysteresis) : anchorDist;
    if (!best || score < best.score) {
      best = { dock: slot, score };
    }
  }

  const rect = computeDockRect(best.dock, dockSize, { width: vw, height: vh }, margin);
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const distance = Math.hypot(px - cx, py - cy);
  const magnetRadius = 260;
  const magnetStrength = Math.max(0, Math.min(1, 1 - distance / magnetRadius));

  return {
    dock: best.dock,
    rect,
    distance: Math.round(distance),
    magnetStrength: Number(magnetStrength.toFixed(3)),
  };
}

function stepDockTilt(currentTilt, dx, dtMs, reducedMotion = false) {
  if (reducedMotion) return 0;
  const REF_DT = 1000 / 60;
  const stepDt = dtMs > 0 ? Math.min(100, Math.max(1, dtMs)) : REF_DT;
  const dtNorm = stepDt / REF_DT;
  const targetTilt = Math.max(-2.2, Math.min(2.2, (dx / dtNorm) * 0.14));
  const decay = Math.pow(0.72, dtNorm);
  const next = currentTilt * decay + targetTilt * (1 - decay);
  return Math.abs(next) < 0.04 ? 0 : next;
}


  exports.roundPx = roundPx;
  exports.clampAxis = clampAxis;
  exports.boxOfRect = boxOfRect;
  exports.placePopover = placePopover;
  exports.measureBetween = measureBetween;
  exports.toSpacing = toSpacing;
  exports.boxModelOf = boxModelOf;
  exports.marginBandsFor = marginBandsFor;
  exports.paddingBandsFor = paddingBandsFor;
  exports.gapBandsFor = gapBandsFor;
  exports.snapAngle = snapAngle;
  exports.clusterEdgePins = clusterEdgePins;
  exports.computeDockRect = computeDockRect;
  exports.pickBestDock = pickBestDock;
  exports.stepDockTilt = stepDockTilt;
  };

  __mods["core/color-a11y.js"] = function(__req, exports) {
// SPDX-License-Identifier: MIT
// WCAG 2.1 contrast math, binary-search minimal color auto-fix, image telemetry, and element accessibility auditor.

function parseColor(value) {
  if (!value || typeof value !== "string") return null;
  const str = value.trim().toLowerCase();
  if (str === "transparent") return { r: 0, g: 0, b: 0, a: 0 };

  if (str.startsWith("#")) {
    const hex = str.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
      if ([r, g, b].every(Number.isFinite)) return { r, g, b, a };
    } else if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      if ([r, g, b].every(Number.isFinite)) return { r, g, b, a };
    }
    return null;
  }

  const m = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(str);
  if (m) {
    const r = Math.max(0, Math.min(255, Math.round(Number(m[1]))));
    const g = Math.max(0, Math.min(255, Math.round(Number(m[2]))));
    const b = Math.max(0, Math.min(255, Math.round(Number(m[3]))));
    let a = 1;
    if (m[4] !== undefined) {
      a = m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    }
    if ([r, g, b, a].every(Number.isFinite)) return { r, g, b, a: Math.max(0, Math.min(1, a)) };
  }

  const h = /^hsla?\(\s*(-?[\d.]+)(?:deg)?\s*[,\s]\s*([\d.]+)%\s*[,\s]\s*([\d.]+)%(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(str);
  if (h) {
    const hue = (((parseFloat(h[1]) % 360) + 360) % 360) / 360;
    const sat = Math.max(0, Math.min(1, parseFloat(h[2]) / 100));
    const lig = Math.max(0, Math.min(1, parseFloat(h[3]) / 100));
    let a = 1;
    if (h[4] !== undefined) {
      a = h[4].endsWith("%") ? parseFloat(h[4]) / 100 : parseFloat(h[4]);
    }
    if ([hue, sat, lig, a].every(Number.isFinite)) {
      const q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
      const p = 2 * lig - q;
      const hue2rgb = (t) => {
        let tt = t;
        if (tt < 0) tt += 1;
        if (tt > 1) tt -= 1;
        if (tt < 1 / 6) return p + (q - p) * 6 * tt;
        if (tt < 1 / 2) return q;
        if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
        return p;
      };
      const r = Math.round((sat === 0 ? lig : hue2rgb(hue + 1 / 3)) * 255);
      const g = Math.round((sat === 0 ? lig : hue2rgb(hue)) * 255);
      const b = Math.round((sat === 0 ? lig : hue2rgb(hue - 1 / 3)) * 255);
      return { r, g, b, a: Math.max(0, Math.min(1, a)) };
    }
  }
  return null;
}

function hexOf(color) {
  if (!color) return "#000000";
  const toHex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${toHex(color.r)}${toHex(color.g)}${toHex(color.b)}`;
}

function colorDistanceRgb(a, b) {
  const c1 = typeof a === "string" ? parseColor(a) : a;
  const c2 = typeof b === "string" ? parseColor(b) : b;
  if (!c1 || !c2) return Infinity;
  const rMean = (c1.r + c2.r) / 2;
  const dr = c1.r - c2.r;
  const dg = c1.g - c2.g;
  const db = c1.b - c2.b;
  const dist = Math.sqrt(
    (2 + rMean / 256) * dr * dr +
    4 * dg * dg +
    (2 + (255 - rMean) / 256) * db * db
  );
  const da = Math.abs((c1.a ?? 1) - (c2.a ?? 1)) * 255;
  return Math.round((dist + da) * 100) / 100;
}

function blendColor(base, target, amount) {
  const t = Math.max(0, Math.min(1, amount));
  return {
    r: Math.round(base.r + (target.r - base.r) * t),
    g: Math.round(base.g + (target.g - base.g) * t),
    b: Math.round(base.b + (target.b - base.b) * t),
    a: 1,
  };
}

function compositeOver(fg, bg) {
  const a = fg.a ?? 1;
  return {
    r: Math.round(fg.r * a + bg.r * (1 - a)),
    g: Math.round(fg.g * a + bg.g * (1 - a)),
    b: Math.round(fg.b * a + bg.b * (1 - a)),
    a: 1,
  };
}

function relativeLuminance(rgb) {
  const chan = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * chan(rgb.r) + 0.7152 * chan(rgb.g) + 0.0722 * chan(rgb.b);
}

function contrastRatio(fgInput, bgInput) {
  const fg = typeof fgInput === "string" ? parseColor(fgInput) : fgInput;
  const bg = typeof bgInput === "string" ? parseColor(bgInput) : bgInput;
  if (!fg || !bg) return null;
  const compFg = fg.a < 1 ? compositeOver(fg, bg) : fg;
  const l1 = relativeLuminance(compFg);
  const l2 = relativeLuminance(bg);
  const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  return Math.round(ratio * 100) / 100;
}

function proposeContrastFix(textColorStr, bgColorStr, minRatio = 4.5) {
  const fg = parseColor(textColorStr);
  const bg = parseColor(bgColorStr);
  if (!fg || !bg) return null;

  const beforeRatio = contrastRatio(fg, bg);
  if (beforeRatio === null || beforeRatio >= minRatio) return null;

  const white = { r: 255, g: 255, b: 255, a: 1 };
  const black = { r: 0, g: 0, b: 0, a: 1 };

  const searchToward = (extreme) => {
    if (contrastRatio(extreme, bg) < minRatio) return null;
    let lo = 0;
    let hi = 1;
    let best = extreme;
    for (let i = 0; i < 16; i += 1) {
      const mid = (lo + hi) / 2;
      const cand = blendColor(fg, extreme, mid);
      const r = contrastRatio(cand, bg);
      if (r >= minRatio) {
        best = cand;
        hi = mid;
      } else {
        lo = mid;
      }
    }
    return { color: best, amount: hi, ratio: contrastRatio(best, bg) };
  };

  const towardWhite = searchToward(white);
  const towardBlack = searchToward(black);
  let pick = null;
  if (towardWhite && towardBlack) {
    pick = towardWhite.amount <= towardBlack.amount ? towardWhite : towardBlack;
  } else {
    pick = towardWhite || towardBlack;
  }
  if (!pick) return null;

  return {
    check: "contrast",
    prop: "color",
    before: hexOf(fg),
    after: hexOf(pick.color),
    ratioBefore: beforeRatio,
    ratioAfter: pick.ratio,
  };
}

function evaluateLiveContrast(fgInput, bgInput, options = {}) {
  const rawFg = typeof fgInput === "string" ? parseColor(fgInput) : fgInput;
  const rawBg = typeof bgInput === "string" ? parseColor(bgInput) : bgInput;
  if (!rawFg || !rawBg) return null;

  const opacity = Number.isFinite(Number(options.opacity))
    ? Math.max(0, Math.min(1, Number(options.opacity)))
    : 1;
  const bg = rawBg.a < 1 ? compositeOver(rawBg, { r: 255, g: 255, b: 255, a: 1 }) : rawBg;
  const fgWithOpacity = {
    r: rawFg.r,
    g: rawFg.g,
    b: rawFg.b,
    a: Math.max(0, Math.min(1, (rawFg.a ?? 1) * opacity)),
  };
  const effectiveFg = fgWithOpacity.a < 1 ? compositeOver(fgWithOpacity, bg) : fgWithOpacity;
  const ratio = contrastRatio(effectiveFg, bg);
  if (ratio === null) return null;

  const fontSizePx = Number.isFinite(Number(options.fontSizePx)) ? Number(options.fontSizePx) : 14;
  const fontWeight = Number.isFinite(Number(options.fontWeight)) ? Number(options.fontWeight) : 400;
  const isLargeText = fontSizePx >= 24 || (fontSizePx >= 18.66 && fontWeight >= 700);
  const thresholdAA = isLargeText ? 3.0 : 4.5;
  const thresholdAAA = isLargeText ? 4.5 : 7.0;
  const aaPass = ratio >= thresholdAA;
  const aaaPass = ratio >= thresholdAAA;
  const grade = aaaPass ? "AAA" : aaPass ? (isLargeText ? "AA Large" : "AA") : "Fail";

  const fgHex = hexOf(effectiveFg);
  const bgHex = hexOf(bg);
  const fixAA = !aaPass ? proposeContrastFix(fgHex, bgHex, thresholdAA) : null;
  const fixAAA = !aaaPass ? proposeContrastFix(fgHex, bgHex, thresholdAAA) : null;

  return {
    ratio,
    ratioText: `${ratio.toFixed(2)}:1`,
    fgHex,
    bgHex,
    fontSizePx,
    fontWeight,
    isLargeText,
    thresholdAA,
    thresholdAAA,
    aaPass,
    aaaPass,
    grade,
    fixAA,
    fixAAA,
  };
}

function effectiveBackgroundColor(
  el,
  getStyle = typeof getComputedStyle === "function" ? getComputedStyle : null,
  bgCache = null
) {
  const fallback = { r: 17, g: 19, b: 25, a: 1 };
  if (!el || !getStyle) return fallback;
  if (bgCache && bgCache.has(el)) {
    return bgCache.get(el);
  }
  const chain = [];
  let cur = el;
  let base = null;
  while (cur && cur.nodeType === 1) {
    if (bgCache && bgCache.has(cur)) {
      base = bgCache.get(cur);
      break;
    }
    const parsed = parseColor(getStyle(cur).backgroundColor);
    chain.push({ node: cur, color: parsed });
    if (parsed && parsed.a >= 0.99) {
      base = { r: 255, g: 255, b: 255, a: 1 };
      break;
    }
    cur = cur.parentElement;
  }

  let acc = base || { r: 255, g: 255, b: 255, a: 1 };
  let sawColor = Boolean(base);
  for (let i = chain.length - 1; i >= 0; i -= 1) {
    const entry = chain[i];
    if (entry.color && entry.color.a > 0) {
      acc = compositeOver(entry.color, acc);
      sawColor = true;
    }
    if (bgCache) {
      bgCache.set(entry.node, sawColor ? acc : fallback);
    }
  }
  return sawColor ? acc : fallback;
}

function deriveAltText(descriptor) {
  const aria = String(descriptor?.ariaLabel || "").trim();
  if (aria) return aria;
  const caption = String(descriptor?.figcaption || "").trim();
  if (caption) return caption;
  const title = String(descriptor?.title || "").trim();
  if (title) return title;
  const src = String(descriptor?.src || "").trim();
  if (!src || src.startsWith("data:")) return "Preview graphic";
  const clean = src.split("?")[0].split("#")[0];
  const base = clean.slice(clean.lastIndexOf("/") + 1).replace(/\.[a-z0-9]{2,5}$/i, "");
  const words = base.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  if (!words) return "Image";
  return words[0].toUpperCase() + words.slice(1);
}

function imageFormatHint(src) {
  const s = String(src || "").trim();
  if (s.startsWith("data:image/svg")) return "SVG";
  if (s.startsWith("data:image/")) {
    const m = /^data:image\/([a-z0-9+.-]+)/i.exec(s);
    return m ? m[1].toUpperCase() : "DATA";
  }
  const clean = s.split("?")[0].split("#")[0];
  const m = /\.([a-z0-9]{2,5})$/i.exec(clean);
  if (!m) return "";
  const ext = m[1].toLowerCase();
  return ext === "jpg" ? "JPEG" : ext.toUpperCase();
}

function imageScaleNote(natural, rendered) {
  if (!natural || !rendered || natural.w <= 0 || natural.h <= 0 || rendered.w <= 0 || rendered.h <= 0) return null;
  const ratioW = rendered.w / natural.w;
  const ratioH = rendered.h / natural.h;
  const maxRatio = Math.max(ratioW, ratioH);
  const minRatio = Math.min(ratioW, ratioH);
  if (maxRatio > 1.25) return { kind: "upscaled", percent: Math.round((maxRatio - 1) * 100) };
  if (minRatio < 0.5) return { kind: "downscaled", percent: Math.round((1 - minRatio) * 100) };
  return null;
}

function overflowWidth(rect, viewportOrBounds) {
  if (!rect) return null;
  let boundsLeft = 0;
  let boundsRight = 0;
  if (typeof viewportOrBounds === "object" && viewportOrBounds !== null) {
    boundsLeft = Number(viewportOrBounds.left ?? 0);
    boundsRight = Number(viewportOrBounds.right ?? (boundsLeft + Number(viewportOrBounds.width ?? 0)));
  } else {
    boundsRight = Number(viewportOrBounds);
  }
  if (!Number.isFinite(boundsRight) || boundsRight <= boundsLeft) return null;
  const left = Number(rect.left ?? 0);
  const right = Number(rect.right ?? left + rect.width);
  if (!Number.isFinite(right)) return null;
  const rightExcess = Math.round(right - boundsRight);
  const leftExcess = Math.round(boundsLeft - left);
  const excess = Math.max(rightExcess, leftExcess);
  return excess > 1 ? excess : null;
}

function proposeTargetSizeFix(rect, display = "") {
  if (!rect) return null;
  const w = Math.round(rect.width || 0);
  const h = Math.round(rect.height || 0);
  if (Math.min(w, h) >= 40) return null;
  const css = {};
  if (w < 40) css["min-width"] = "40px";
  if (h < 40) css["min-height"] = "40px";
  if (display === "inline") {
    css.display = "inline-flex";
    css["align-items"] = "center";
    css["justify-content"] = "center";
  }
  const targetW = Math.max(40, w);
  const targetH = Math.max(40, h);
  const props = Object.keys(css).filter((p) => p === "min-width" || p === "min-height");
  return {
    check: "targetSize",
    prop: props.join(" / ") || "min-height",
    before: `${w}×${h}px`,
    after: `${targetW}×${targetH}px`,
    css,
    summary: `Resize target ${w}×${h}px → ≥${targetW}×${targetH}px`,
  };
}

function proposeOverflowFix(excess, scrollWidth = 0, clientWidth = 0) {
  if (!Number.isFinite(excess) || excess <= 1) return null;
  const css = {
    "max-width": "100%",
    "box-sizing": "border-box",
  };
  if (scrollWidth > clientWidth + 1) {
    css["overflow-x"] = "auto";
  }
  return {
    check: "overflow",
    prop: "max-width",
    before: `+${Math.round(excess)}px overflow`,
    after: "max-width: 100%",
    css,
    summary: `Constrain +${Math.round(excess)}px overflow with max-width: 100%`,
  };
}

function applyAuditFixLive(target, fix, getStyle = typeof getComputedStyle === "function" ? getComputedStyle : null) {
  if (!target || !fix) return { changes: [], edits: {}, revert: () => {} };
  const changes = [];
  const edits = {};
  const undoSteps = [];

  if (fix.removeAttr && typeof fix.removeAttr === "string") {
    const name = fix.removeAttr;
    const had = typeof target.hasAttribute === "function" ? target.hasAttribute(name) : false;
    const prev = typeof target.getAttribute === "function" ? target.getAttribute(name) : null;
    if (typeof target.removeAttribute === "function") target.removeAttribute(name);
    changes.push({ prop: `[${name}]`, before: fix.before || prev || "(set)", after: "(removed)" });
    undoSteps.push(() => {
      if (had && prev !== null && typeof target.setAttribute === "function") target.setAttribute(name, prev);
    });
  } else if (fix.attrs && typeof fix.attrs === "object") {
    for (const [name, rawVal] of Object.entries(fix.attrs)) {
      const value = String(rawVal);
      const had = typeof target.hasAttribute === "function" ? target.hasAttribute(name) : false;
      const prev = typeof target.getAttribute === "function" ? target.getAttribute(name) : null;
      if (typeof target.setAttribute === "function") target.setAttribute(name, value);
      changes.push({ prop: `[${name}]`, before: prev || "(missing)", after: value });
      undoSteps.push(() => {
        if (had && prev !== null) target.setAttribute(name, prev);
        else target.removeAttribute(name);
      });
    }
  } else if (fix.attr && typeof fix.attr.name === "string") {
    const { name, value } = fix.attr;
    const had = typeof target.hasAttribute === "function" ? target.hasAttribute(name) : false;
    const prev = typeof target.getAttribute === "function" ? target.getAttribute(name) : null;
    target.setAttribute(name, value);
    changes.push({ prop: `[${name}]`, before: fix.before || prev || "(missing)", after: value });
    undoSteps.push(() => {
      if (had && prev !== null) target.setAttribute(name, prev);
      else target.removeAttribute(name);
    });
  } else if (fix.prop === "alt" || fix.prop === "aria-label") {
    const name = fix.prop;
    const had = typeof target.hasAttribute === "function" ? target.hasAttribute(name) : false;
    const prev = typeof target.getAttribute === "function" ? target.getAttribute(name) : null;
    target.setAttribute(name, fix.after);
    changes.push({ prop: `[${name}]`, before: fix.before || prev || "(missing)", after: fix.after });
    undoSteps.push(() => {
      if (had && prev !== null) target.setAttribute(name, prev);
      else target.removeAttribute(name);
    });
  }

  const hasAttrOnlyFix = Boolean(fix.removeAttr || fix.attrs || fix.attr || fix.prop === "alt" || fix.prop === "aria-label");
  const cssMap = fix.css && typeof fix.css === "object"
    ? fix.css
    : (!hasAttrOnlyFix && fix.prop ? { [fix.prop]: fix.after } : null);

  if (cssMap && target.style) {
    const cs = getStyle ? getStyle(target) : null;
    for (const [prop, afterVal] of Object.entries(cssMap)) {
      const prevInline = target.style.getPropertyValue(prop);
      const prevPrio = target.style.getPropertyPriority(prop);
      const computedBefore =
        (prop === fix.prop && fix.before) ||
        (cs && typeof cs.getPropertyValue === "function" ? cs.getPropertyValue(prop).trim() : "") ||
        prevInline ||
        "auto";
      target.style.setProperty(prop, String(afterVal), "important");
      changes.push({ prop, before: computedBefore, after: String(afterVal) });
      edits[prop] = String(afterVal);
      undoSteps.push(() => {
        if (prevInline) target.style.setProperty(prop, prevInline, prevPrio);
        else target.style.removeProperty(prop);
      });
    }
  }

  return {
    changes,
    edits,
    revert() {
      for (let i = undoSteps.length - 1; i >= 0; i -= 1) {
        undoSteps[i]();
      }
    },
  };
}

function auditElement(el, options = {}) {
  const getStyle = options.getStyle ?? (typeof getComputedStyle === "function" ? getComputedStyle : null);
  const rows = [];
  if (!el || el.nodeType !== 1 || !getStyle) return rows;

  const cs = options.computedStyle || getStyle(el);
  const tag = el.tagName.toLowerCase();
  const rect = options.rect || el.getBoundingClientRect();

  // 1. Text contrast (only elements with direct visible text)
  const hasDirectText = [...(el.childNodes || [])].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
  if (hasDirectText) {
    const fg = parseColor(cs.color);
    const bg = effectiveBackgroundColor(el, getStyle, options.bgCache || null);
    const ratio = fg ? contrastRatio(fg, bg) : null;
    const fontSize = parseFloat(cs.fontSize) || 14;
    const fontWeight = parseInt(cs.fontWeight, 10) || 400;
    const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
    const threshold = isLarge ? 3.0 : 4.5;
    if (ratio !== null) {
      const status = ratio >= threshold ? "pass" : ratio >= 3.0 ? "warn" : "fail";
      const fix = status !== "pass" ? proposeContrastFix(cs.color, hexOf(bg), threshold) : null;
      if (fix) {
        fix.css = { color: fix.after };
        fix.summary = `color: ${fix.before} → ${fix.after} (${fix.ratioBefore}:1 → ${fix.ratioAfter}:1)`;
      }
      rows.push({ check: "contrast", status, value: `${ratio}:1`, threshold, fix });
    }
  }

  // 2. Image alt attribute
  if (tag === "img") {
    const hasAlt = el.hasAttribute("alt");
    const altVal = el.getAttribute("alt") ?? "";
    const suggested = deriveAltText({
      src: el.currentSrc || el.getAttribute("src") || "",
      ariaLabel: el.getAttribute("aria-label") || "",
      title: el.getAttribute("title") || "",
      figcaption: el.closest?.("figure")?.querySelector?.("figcaption")?.textContent || "",
    });
    rows.push({
      check: "alt",
      status: hasAlt ? "pass" : "fail",
      value: hasAlt ? altVal || '""' : "missing",
      fix: !hasAlt
        ? {
            check: "alt",
            prop: "alt",
            before: "(missing)",
            after: suggested,
            attr: { name: "alt", value: suggested },
            summary: `alt="${suggested}"`,
          }
        : null,
    });
  }

  // 3. Interactive accessible name & touch target size
  const interactive = /^(button|a|input|select|textarea|summary)$/.test(tag) || el.getAttribute("role") === "button";
  if (interactive) {
    const labelledById = String(el.getAttribute("aria-labelledby") || "").trim();
    let labelledByText = "";
    if (labelledById && el.ownerDocument && typeof el.ownerDocument.getElementById === "function") {
      labelledByText = labelledById
        .split(/\s+/)
        .map((id) => el.ownerDocument.getElementById(id)?.textContent || "")
        .join(" ")
        .trim();
    }
    const imgAltText =
      typeof el.querySelector === "function"
        ? String(el.querySelector("img[alt]")?.getAttribute("alt") || el.querySelector("svg > title")?.textContent || "").trim()
        : "";
    const inputValue = tag === "input" && /^(button|submit|reset)$/i.test(el.getAttribute("type") || "")
      ? String(el.getAttribute("value") || "")
      : "";
    const name = (
      el.getAttribute("aria-label") ||
      labelledByText ||
      el.innerText ||
      imgAltText ||
      inputValue ||
      el.getAttribute("title") ||
      el.getAttribute("placeholder") ||
      ""
    ).trim();
    const rawHint = String(el.getAttribute("data-testid") || el.id || "").replace(/^qa-/, "").replace(/[-_]+/g, " ").trim();
    const suggestedName = rawHint
      ? rawHint[0].toUpperCase() + rawHint.slice(1)
      : tag === "a" ? "Open link" : tag === "input" ? "Text input" : "Action button";
    rows.push({
      check: "name",
      status: name.length > 0 ? "pass" : "fail",
      value: name ? name.slice(0, 28) : "no aria-label",
      fix: name.length === 0
        ? {
            check: "name",
            prop: "aria-label",
            before: "(missing aria-label)",
            after: suggestedName,
            attr: { name: "aria-label", value: suggestedName },
            summary: `aria-label="${suggestedName}"`,
          }
        : null,
    });

    const minDim = Math.min(Math.round(rect.width), Math.round(rect.height));
    const targetStatus = minDim >= 40 ? "pass" : minDim >= 24 ? "warn" : "fail";
    rows.push({
      check: "targetSize",
      status: targetStatus,
      value: `${Math.round(rect.width)}×${Math.round(rect.height)}`,
      fix: targetStatus !== "pass" ? proposeTargetSizeFix(rect, cs.display) : null,
    });
  }

  // 4. Horizontal viewport overflow (supports both full viewportWidth and constrained container bounds)
  const vpTarget = options.viewportBounds ?? options.viewportWidth ?? (typeof window !== "undefined" ? window.innerWidth : 0);
  const excess = overflowWidth(rect, vpTarget);
  if (excess !== null && rect.width > 0 && rect.height > 0 && !options.overflowContained) {
    rows.push({
      check: "overflow",
      status: "fail",
      value: `+${excess}px`,
      fix: proposeOverflowFix(excess, el.scrollWidth || 0, el.clientWidth || 0),
    });
  }

  // 5. Clipped text container (WCAG 1.4.4 Zoom 200% & WCAG 1.4.12 Text Spacing)
  const ovX = cs.overflowX || cs.overflow || "";
  const ovY = cs.overflowY || cs.overflow || "";
  const clipsY = ovY === "hidden" || ovY === "clip";
  const clipsX = (ovX === "hidden" || ovX === "clip") && cs.textOverflow !== "ellipsis";
  if ((clipsY || clipsX) && rect.width >= 16 && rect.height >= 16 && (el.textContent || "").trim().length > 0) {
    const clipY = clipsY ? Math.round((el.scrollHeight || 0) - (el.clientHeight || 0)) : 0;
    const clipX = clipsX ? Math.round((el.scrollWidth || 0) - (el.clientWidth || 0)) : 0;
    if (clipY > 3 || clipX > 4) {
      const hasFixedH = clipsY && clipY > 3 && cs.height && cs.height !== "auto";
      rows.push({
        check: "textClipping",
        status: "fail",
        value: clipY > 3 ? `+${clipY}px clipped` : `+${clipX}px clipped`,
        fix: {
          check: "textClipping",
          prop: hasFixedH ? "height" : "overflow",
          before: hasFixedH ? `${cs.height} (overflow: ${ovY})` : `overflow: ${ovY || ovX}`,
          after: hasFixedH ? "auto" : "visible",
          css: hasFixedH
            ? { height: "auto", "min-height": cs.height, overflow: "visible" }
            : { overflow: "visible" },
          summary: hasFixedH
            ? `height: ${cs.height} → auto; overflow: visible (WCAG 1.4.4 / 1.4.12)`
            : `overflow: ${ovY || ovX} → visible (WCAG 1.4.4 / 1.4.12)`,
        },
      });
    }
  }

  return rows;
}

function groupAuditFindings(findings) {
  const order = [
    "contrast",
    "focusOrder",
    "focusVisible",
    "headingOrder",
    "imageCls",
    "alt",
    "name",
    "targetSize",
    "overflow",
    "textClipping",
    "role",
  ];
  const map = new Map();
  for (const item of findings) {
    if (!item || !item.check) continue;
    if (!map.has(item.check)) map.set(item.check, []);
    map.get(item.check).push(item);
  }
  const groups = [];
  for (const check of order) {
    const items = map.get(check);
    if (items && items.length > 0) groups.push({ check, items, count: items.length });
  }
  return groups;
}

  exports.parseColor = parseColor;
  exports.hexOf = hexOf;
  exports.colorDistanceRgb = colorDistanceRgb;
  exports.blendColor = blendColor;
  exports.compositeOver = compositeOver;
  exports.relativeLuminance = relativeLuminance;
  exports.contrastRatio = contrastRatio;
  exports.proposeContrastFix = proposeContrastFix;
  exports.evaluateLiveContrast = evaluateLiveContrast;
  exports.effectiveBackgroundColor = effectiveBackgroundColor;
  exports.deriveAltText = deriveAltText;
  exports.imageFormatHint = imageFormatHint;
  exports.imageScaleNote = imageScaleNote;
  exports.overflowWidth = overflowWidth;
  exports.proposeTargetSizeFix = proposeTargetSizeFix;
  exports.proposeOverflowFix = proposeOverflowFix;
  exports.applyAuditFixLive = applyAuditFixLive;
  exports.auditElement = auditElement;
  exports.groupAuditFindings = groupAuditFindings;
  };

  __mods["core/css-engine.js"] = function(__req, exports) {
const { roundPx } = __req("core/geometry.js");

const EDITABLE_PROPS = Object.freeze([
  "color",
  "background-color",
  "opacity",
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "letter-spacing",
  "text-align",
  "text-transform",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "width",
  "height",
  "min-width",
  "max-width",
  "min-height",
  "max-height",
  "display",
  "flex-direction",
  "justify-content",
  "align-items",
  "flex-wrap",
  "gap",
  "row-gap",
  "column-gap",
  "grid-template-columns",
  "grid-template-rows",
  "justify-items",
  "align-content",
  "place-items",
  "position",
  "z-index",
  "overflow",
  "border-width",
  "border-style",
  "border-color",
  "border-radius",
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius",
  "box-shadow",
  "transform",
]);

const EDITABLE_SET = new Set(EDITABLE_PROPS);

const FONT_OPTIONS = Object.freeze([
  { label: "Inherit", value: "" },
  { label: "System UI", value: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' },
  { label: "DM Sans", value: '"DM Sans", system-ui, sans-serif' },
  { label: "Bricolage Grotesque", value: '"Bricolage Grotesque", system-ui, sans-serif' },
  { label: "Plus Jakarta Sans", value: '"Plus Jakarta Sans", system-ui, sans-serif' },
  { label: "Newsreader Serif", value: '"Newsreader", Georgia, serif' },
  { label: "Georgia Serif", value: "Georgia, Cambria, serif" },
  { label: "JetBrains Mono", value: '"JetBrains Mono", ui-monospace, monospace' },
  { label: "Monospace", value: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" },
]);

const FORCE_STATE_CLASSES = Object.freeze({
  hover: "lr-force-hover",
  focus: "lr-force-focus",
  active: "lr-force-active",
});

const UNSAFE_CSS_RE = /url\s*\(|expression\s*\(|@import|behavior\s*:|javascript\s*:|-moz-binding|<\/style|[{}]/i;

function isSafeCssValue(raw) {
  if (raw == null) return false;
  const s = String(raw).trim();
  if (!s || s.length > 400) return false;
  if (s.includes(";")) return false;
  return !UNSAFE_CSS_RE.test(s);
}

function parseNumeric(raw) {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const m = s.match(/^(-?\d+(?:\.\d+)?)\s*(px|rem|em|%|vw|vh|deg|ch|fr)?$/i);
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num)) return null;
  return { num, unit: (m[2] || "").toLowerCase() };
}

function formatNumeric(num, unit = "px") {
  if (!Number.isFinite(num)) return "";
  const rounded = Math.abs(num) < 1e-6 ? 0 : Math.round(num * 1000) / 1000;
  return `${rounded}${unit}`;
}

function rootFontSizePx(doc = globalThis.document) {
  try {
    const view = doc?.defaultView || globalThis.window;
    const root = doc?.documentElement;
    if (!view || !root) return 16;
    const px = parseFloat(view.getComputedStyle(root).fontSize);
    return Number.isFinite(px) && px > 0 ? px : 16;
  } catch {
    return 16;
  }
}

function pxToRem(px, rootPx = 16) {
  const base = Number.isFinite(rootPx) && rootPx > 0 ? rootPx : 16;
  return Math.round((px / base) * 1000) / 1000;
}

function remToPx(rem, rootPx = 16) {
  const base = Number.isFinite(rootPx) && rootPx > 0 ? rootPx : 16;
  return Math.round(rem * base * 100) / 100;
}

function splitCssList(input, delimiter = ",") {
  const s = String(input || "").trim();
  if (!s) return [];
  const out = [];
  let depth = 0;
  let quote = "";
  let buf = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      buf += ch;
      if (ch === quote && s[i - 1] !== "\\") quote = "";
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      buf += ch;
      continue;
    }
    if (ch === "(") {
      depth++;
      buf += ch;
      continue;
    }
    if (ch === ")") {
      depth = Math.max(0, depth - 1);
      buf += ch;
      continue;
    }
    const isMatch = delimiter === " " ? /\s/.test(ch) : ch === delimiter;
    if (depth === 0 && isMatch) {
      if (buf.trim()) out.push(buf.trim());
      buf = "";
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

function expandFourSide(prefix, rawVal) {
  const parts = splitCssList(rawVal, " ");
  if (!parts.length || parts.length > 4) return [];
  const [a, b = a, c = a, d = b] = parts;
  return [
    [`${prefix}-top`, a],
    [`${prefix}-right`, b],
    [`${prefix}-bottom`, c],
    [`${prefix}-left`, d],
  ];
}

function expandBorderShorthand(rawVal) {
  const parts = splitCssList(rawVal, " ");
  const out = [];
  const styles = new Set(["none", "solid", "dashed", "dotted", "double", "groove", "ridge", "inset", "outset"]);
  for (const part of parts) {
    if (styles.has(part.toLowerCase())) {
      out.push(["border-style", part.toLowerCase()]);
    } else if (/^-?\d/.test(part) || /^(thin|medium|thick)$/i.test(part)) {
      out.push(["border-width", part]);
    } else {
      out.push(["border-color", part]);
    }
  }
  return out;
}

function parseCssDeclarations(text) {
  if (!text || typeof text !== "string") return [];
  let cleaned = text.replace(/\/\*[\s\S]*?\*\//g, "").trim();
  const braceMatch = cleaned.match(/\{([\s\S]*)\}/);
  if (braceMatch) cleaned = braceMatch[1];
  const lines = cleaned.split(/[;\n]+/);
  const result = [];
  for (const line of lines) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const prop = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).replace(/!important\s*$/i, "").trim();
    if (!prop || !value || !/^[a-z-]+$/.test(prop)) continue;
    if (!isSafeCssValue(value)) continue;
    result.push([prop, value]);
  }
  return result;
}

function cssPasteEntries(text) {
  const raw = parseCssDeclarations(text);
  const expanded = [];
  for (const [prop, val] of raw) {
    if (prop === "margin") {
      expanded.push(...expandFourSide("margin", val));
    } else if (prop === "padding") {
      expanded.push(...expandFourSide("padding", val));
    } else if (prop === "border") {
      expanded.push(...expandBorderShorthand(val));
    } else if (prop === "background") {
      if (/^(#|rgb|hsl|oklch|var\(|transparent|currentcolor|[a-z]+$)/i.test(val)) {
        expanded.push(["background-color", val]);
      }
    } else if (EDITABLE_SET.has(prop)) {
      expanded.push([prop, val]);
    }
  }
  const dedup = new Map();
  for (const [prop, val] of expanded) {
    if (EDITABLE_SET.has(prop) && isSafeCssValue(val)) {
      dedup.set(prop, val);
    }
  }
  return Array.from(dedup.entries()).map(([prop, value]) => ({ prop, value }));
}

function parseSimpleShadow(raw) {
  const s = String(raw || "").trim();
  if (!s || s === "none") {
    return { enabled: false, inset: false, x: 0, y: 8, blur: 24, spread: 0, color: "rgba(0, 0, 0, 0.25)" };
  }
  const first = splitCssList(s, ",")[0] || s;
  const tokens = splitCssList(first, " ");
  let inset = false;
  let color = "rgba(0, 0, 0, 0.25)";
  const nums = [];
  for (const tok of tokens) {
    if (tok.toLowerCase() === "inset") {
      inset = true;
    } else if (/^-?\d/.test(tok)) {
      const p = parseNumeric(tok);
      nums.push(p ? p.num : 0);
    } else {
      color = tok;
    }
  }
  return {
    enabled: true,
    inset,
    x: nums[0] ?? 0,
    y: nums[1] ?? 0,
    blur: nums[2] ?? 0,
    spread: nums[3] ?? 0,
    color,
  };
}

function serializeSimpleShadow(sh) {
  if (!sh || sh.enabled === false) return "none";
  const parts = [];
  if (sh.inset) parts.push("inset");
  parts.push(formatNumeric(Number(sh.x) || 0, "px"));
  parts.push(formatNumeric(Number(sh.y) || 0, "px"));
  parts.push(formatNumeric(Math.max(0, Number(sh.blur) || 0), "px"));
  parts.push(formatNumeric(Number(sh.spread) || 0, "px"));
  parts.push(sh.color || "rgba(0, 0, 0, 0.25)");
  return parts.join(" ");
}

function parseSimpleTransform(raw) {
  const s = String(raw || "").trim();
  const res = { tx: 0, ty: 0, rotate: 0, scale: 1 };
  if (!s || s === "none") return res;

  const matrixMatch = s.match(/^matrix\(\s*([^)]+)\s*\)$/i);
  if (matrixMatch) {
    const parts = matrixMatch[1].split(",").map((v) => parseFloat(v.trim()));
    if (parts.length === 6 && parts.every(Number.isFinite)) {
      const [a, b, , , tx, ty] = parts;
      res.tx = Math.round(tx * 100) / 100;
      res.ty = Math.round(ty * 100) / 100;
      res.scale = Math.round(Math.hypot(a, b) * 1000) / 1000;
      res.rotate = Math.round((Math.atan2(b, a) * 180) / Math.PI * 10) / 10;
      return res;
    }
  }

  const tr = s.match(/translate\(\s*([^,)]+)(?:,\s*([^)]+))?\)/i);
  if (tr) {
    const px = parseNumeric(tr[1]);
    const py = tr[2] ? parseNumeric(tr[2]) : null;
    if (px) res.tx = px.num;
    if (py) res.ty = py.num;
  }
  const trx = s.match(/translateX\(\s*([^)]+)\)/i);
  if (trx) {
    const px = parseNumeric(trx[1]);
    if (px) res.tx = px.num;
  }
  const tryM = s.match(/translateY\(\s*([^)]+)\)/i);
  if (tryM) {
    const py = parseNumeric(tryM[1]);
    if (py) res.ty = py.num;
  }
  const rot = s.match(/rotate\(\s*([^)]+)\)/i);
  if (rot) {
    const pr = parseNumeric(rot[1]);
    if (pr) res.rotate = pr.num;
  }
  const sc = s.match(/scale\(\s*([^,)]+)/i);
  if (sc) {
    const ps = parseFloat(sc[1]);
    if (Number.isFinite(ps)) res.scale = ps;
  }
  return res;
}

function serializeSimpleTransform(t) {
  if (!t) return "none";
  const tx = Number(t.tx) || 0;
  const ty = Number(t.ty) || 0;
  const rotate = Number(t.rotate) || 0;
  const scale = Number.isFinite(Number(t.scale)) ? Number(t.scale) : 1;
  const parts = [];
  if (Math.abs(tx) > 0.01 || Math.abs(ty) > 0.01) {
    parts.push(`translate(${formatNumeric(tx, "px")}, ${formatNumeric(ty, "px")})`);
  }
  if (Math.abs(rotate) > 0.01) {
    parts.push(`rotate(${formatNumeric(rotate, "deg")})`);
  }
  if (Math.abs(scale - 1) > 0.001) {
    parts.push(`scale(${Math.round(scale * 1000) / 1000})`);
  }
  return parts.length ? parts.join(" ") : "none";
}

function collectCustomProps(el, doc = globalThis.document) {
  const colorTokens = [];
  const tokens = [];
  if (!doc) return { colorTokens, tokens };
  const seen = new Map();

  try {
    const sheets = Array.from(doc.styleSheets || []);
    for (const sheet of sheets) {
      let rules;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      if (!rules) continue;
      for (const rule of Array.from(rules)) {
        if (!rule || !rule.style) continue;
        for (let i = 0; i < rule.style.length; i++) {
          const name = rule.style[i];
          if (name && name.startsWith("--") && !name.startsWith("--rl-")) {
            const val = rule.style.getPropertyValue(name).trim();
            if (val && !seen.has(name)) {
              seen.set(name, val);
            }
          }
        }
      }
    }
  } catch {
    // Cross-origin stylesheets are safely skipped
  }

  const target = el || doc.documentElement;
  const cs = target && doc.defaultView ? doc.defaultView.getComputedStyle(target) : null;

  for (const [name, rawVal] of seen.entries()) {
    const resolved = cs ? cs.getPropertyValue(name).trim() || rawVal : rawVal;
    const item = { name, value: resolved, varRef: `var(${name})` };
    tokens.push(item);
    if (/^(#|rgb|hsl|oklch|lch|lab|color\()/i.test(resolved)) {
      colorTokens.push(item);
    }
    if (tokens.length >= 64) break;
  }
  return { colorTokens: colorTokens.slice(0, 18), tokens };
}

function buildCssPatch(pin) {
  if (!pin || typeof pin !== "object") return "";
  const selector = pin.selector || pin.targetSelector || "/* element */";
  const lines = [];

  if (Array.isArray(pin.changes) && pin.changes.length) {
    for (const ch of pin.changes) {
      const prop = ch.prop || ch.property;
      const val = ch.after ?? ch.to ?? ch.value;
      if (prop && val != null && String(val).trim() !== "") {
        lines.push(`  ${prop}: ${String(val).trim()};`);
      }
    }
  } else if (pin.edits && typeof pin.edits === "object") {
    for (const [prop, val] of Object.entries(pin.edits)) {
      if (prop === "__text__") continue;
      if (val != null && String(val).trim() !== "") {
        lines.push(`  ${prop}: ${String(val).trim()};`);
      }
    }
  }

  if (!lines.length) return "";
  const pseudo = pin.pseudo ? pin.pseudo : "";
  return `${selector}${pseudo} {\n${lines.join("\n")}\n}`;
}

function editableTextNode(el) {
  if (!el || el.nodeType !== 1) return null;
  const tag = (el.tagName || "").toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select" || tag === "img" || tag === "svg" || tag === "canvas") {
    return null;
  }
  const textNodes = [];
  for (const child of Array.from(el.childNodes || [])) {
    if (child.nodeType === 3 && child.nodeValue && child.nodeValue.trim().length > 0) {
      textNodes.push(child);
    } else if (child.nodeType === 1) {
      return null;
    }
  }
  return textNodes.length === 1 ? textNodes[0] : null;
}

function createLivePatch(el) {
  const view = el?.ownerDocument?.defaultView || globalThis.window;
  const computed = el && view ? view.getComputedStyle(el) : null;
  const initialInline = new Map();
  const initialComputed = new Map();
  const applied = new Map();
  const textNode = editableTextNode(el);
  const initialText = textNode ? textNode.nodeValue : null;
  let currentText = initialText;
  let reverted = false;

  function snapshotProp(prop) {
    if (!initialInline.has(prop)) {
      initialInline.set(prop, {
        value: el.style.getPropertyValue(prop),
        priority: el.style.getPropertyPriority(prop),
      });
    }
    if (!initialComputed.has(prop)) {
      initialComputed.set(prop, computed ? computed.getPropertyValue(prop).trim() : "");
    }
  }

  return {
    element: el,
    canEditText: Boolean(textNode),
    getInitialText: () => initialText,
    getText: () => currentText,
    getComputed(prop) {
      if (!el || !view) return "";
      return view.getComputedStyle(el).getPropertyValue(prop).trim();
    },
    getInitialComputed(prop) {
      snapshotProp(prop);
      return initialComputed.get(prop) || "";
    },
    set(prop, value) {
      if (!el || !prop) return false;
      const val = value == null ? "" : String(value).trim();
      if (val && !isSafeCssValue(val)) return false;
      snapshotProp(prop);
      if (!val) {
        const orig = initialInline.get(prop);
        if (orig && orig.value) {
          el.style.setProperty(prop, orig.value, orig.priority);
        } else {
          el.style.removeProperty(prop);
        }
        applied.delete(prop);
      } else {
        el.style.setProperty(prop, val, "important");
        applied.set(prop, val);
      }
      reverted = false;
      return true;
    },
    setText(next) {
      if (!textNode) return false;
      currentText = String(next ?? "");
      textNode.nodeValue = currentText;
      reverted = false;
      return true;
    },
    applySnapshot(snap) {
      if (!snap || typeof snap !== "object") return;
      for (const prop of Array.from(applied.keys())) {
        if (!(prop in snap.styles)) {
          this.set(prop, "");
        }
      }
      for (const [prop, val] of Object.entries(snap.styles || {})) {
        this.set(prop, val);
      }
      if (textNode && typeof snap.text === "string") {
        this.setText(snap.text);
      }
    },
    snapshot() {
      const styles = {};
      for (const [prop, val] of applied.entries()) {
        styles[prop] = val;
      }
      return { styles, text: currentText };
    },
    diff() {
      const changes = [];
      for (const [prop, after] of applied.entries()) {
        const before = initialComputed.get(prop) || "";
        if (after !== before) {
          changes.push({ prop, before, after });
        }
      }
      if (textNode && currentText !== initialText) {
        changes.push({
          prop: "text-content",
          before: (initialText || "").trim(),
          after: (currentText || "").trim(),
        });
      }
      return changes;
    },
    editsObject() {
      const edits = {};
      for (const [prop, val] of applied.entries()) {
        edits[prop] = val;
      }
      if (textNode && currentText !== initialText) {
        edits.__text__ = currentText;
      }
      return edits;
    },
    hasChanges() {
      return this.diff().length > 0;
    },
    revert() {
      if (reverted || !el) return;
      for (const [prop, orig] of initialInline.entries()) {
        if (orig.value) {
          el.style.setProperty(prop, orig.value, orig.priority);
        } else {
          el.style.removeProperty(prop);
        }
      }
      if (textNode && initialText !== null) {
        textNode.nodeValue = initialText;
        currentText = initialText;
      }
      applied.clear();
      reverted = true;
    },
  };
}

function buildForceRules(el, activeStates, doc = globalThis.document) {
  if (!el || !doc || !activeStates || !activeStates.length) return "";
  const stateMap = {
    hover: { pseudo: ":hover", cls: `.${FORCE_STATE_CLASSES.hover}` },
    focus: { pseudo: ":focus", cls: `.${FORCE_STATE_CLASSES.focus}` },
    active: { pseudo: ":active", cls: `.${FORCE_STATE_CLASSES.active}` },
  };
  const cssOut = [];
  const sheets = Array.from(doc.styleSheets || []);

  for (const sheet of sheets) {
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    if (!rules) continue;
    for (const rule of Array.from(rules)) {
      if (!rule || rule.type !== 1 || !rule.selectorText) continue;
      for (const st of activeStates) {
        const cfg = stateMap[st];
        if (!cfg || !rule.selectorText.includes(cfg.pseudo)) continue;
        const selectors = splitCssList(rule.selectorText, ",");
        const matched = [];
        for (const sel of selectors) {
          if (!sel.includes(cfg.pseudo)) continue;
          const base = sel.replaceAll(cfg.pseudo, "").trim();
          if (!base) continue;
          try {
            if (el.matches(base)) {
              matched.push(sel.replaceAll(cfg.pseudo, cfg.cls));
            }
          } catch {
            // Invalid compound selector skipped
          }
        }
        if (matched.length && rule.style?.cssText) {
          cssOut.push(`${matched.join(", ")} { ${rule.style.cssText} }`);
        }
      }
    }
  }
  return cssOut.join("\n");
}

function createHistoryStack(initial) {
  const stack = [structuredCloneSafe(initial)];
  let index = 0;

  return {
    push(snapshot) {
      const cloned = structuredCloneSafe(snapshot);
      if (JSON.stringify(cloned) === JSON.stringify(stack[index])) return false;
      stack.splice(index + 1);
      stack.push(cloned);
      if (stack.length > 60) {
        stack.shift();
      }
      index = stack.length - 1;
      return true;
    },
    undo() {
      if (index <= 0) return null;
      index -= 1;
      return structuredCloneSafe(stack[index]);
    },
    redo() {
      if (index >= stack.length - 1) return null;
      index += 1;
      return structuredCloneSafe(stack[index]);
    },
    canUndo: () => index > 0,
    canRedo: () => index < stack.length - 1,
    current: () => structuredCloneSafe(stack[index]),
    size: () => stack.length,
    reset(next) {
      stack.length = 0;
      stack.push(structuredCloneSafe(next));
      index = 0;
    },
  };
}

function structuredCloneSafe(v) {
  return JSON.parse(JSON.stringify(v ?? {}));
}

function roundMetric(n) {
  return roundPx(n);
}

  exports.isSafeCssValue = isSafeCssValue;
  exports.parseNumeric = parseNumeric;
  exports.formatNumeric = formatNumeric;
  exports.rootFontSizePx = rootFontSizePx;
  exports.pxToRem = pxToRem;
  exports.remToPx = remToPx;
  exports.splitCssList = splitCssList;
  exports.parseCssDeclarations = parseCssDeclarations;
  exports.cssPasteEntries = cssPasteEntries;
  exports.parseSimpleShadow = parseSimpleShadow;
  exports.serializeSimpleShadow = serializeSimpleShadow;
  exports.parseSimpleTransform = parseSimpleTransform;
  exports.serializeSimpleTransform = serializeSimpleTransform;
  exports.collectCustomProps = collectCustomProps;
  exports.buildCssPatch = buildCssPatch;
  exports.editableTextNode = editableTextNode;
  exports.createLivePatch = createLivePatch;
  exports.buildForceRules = buildForceRules;
  exports.createHistoryStack = createHistoryStack;
  exports.roundMetric = roundMetric;
  exports.EDITABLE_PROPS = EDITABLE_PROPS;
  exports.FONT_OPTIONS = FONT_OPTIONS;
  exports.FORCE_STATE_CLASSES = FORCE_STATE_CLASSES;
  };

  __mods["core/state-simulator.js"] = function(__req, exports) {
const { splitCssList } = __req("core/css-engine.js");
const { isOverlayNode, quickLabel, cssPath } = __req("core/dom.js");

const INTERACTIVE_STATES = Object.freeze([
  "hover",
  "focus",
  "focus-visible",
  "active",
  "disabled",
]);

const FORCE_STATE_CLASSES = Object.freeze({
  hover: "lr-force-hover",
  focus: "lr-force-focus",
  "focus-visible": "lr-force-focus-visible",
  active: "lr-force-active",
  disabled: "lr-force-disabled",
});

const ZOOM_PRESETS = Object.freeze([1, 1.5, 2]);
const COLOR_SCHEMES = Object.freeze(["auto", "light", "dark"]);

const DEFAULT_ENV_SIM = Object.freeze({
  colorScheme: "auto",
  zoom: 1,
  textSpacing: false,
  reducedMotion: false,
});

const WCAG_TEXT_SPACING_METRICS = Object.freeze({
  lineHeight: "1.5",
  letterSpacing: "0.12em",
  wordSpacing: "0.16em",
  paragraphSpacing: "2em",
});

const STATE_MATCHERS = Object.freeze({
  hover: {
    tokens: [/:hover(?![a-zA-Z0-9_-])/g],
    cls: `.${FORCE_STATE_CLASSES.hover}`,
  },
  focus: {
    tokens: [/:focus(?![a-zA-Z0-9_-])/g],
    cls: `.${FORCE_STATE_CLASSES.focus}`,
  },
  "focus-visible": {
    tokens: [/:focus-visible(?![a-zA-Z0-9_-])/g, /:focus(?![a-zA-Z0-9_-])/g],
    strictTokens: [/:focus-visible(?![a-zA-Z0-9_-])/g],
    cls: `.${FORCE_STATE_CLASSES["focus-visible"]}`,
  },
  active: {
    tokens: [/:active(?![a-zA-Z0-9_-])/g],
    cls: `.${FORCE_STATE_CLASSES.active}`,
  },
  disabled: {
    tokens: [
      /:disabled(?![a-zA-Z0-9_-])/g,
      /\[disabled(?:\s*=\s*(?:""|''|"disabled"|'disabled'|true|"true"|'true'))?\]/gi,
      /\[aria-disabled\s*=\s*(?:"true"|'true'|true)\]/gi,
    ],
    cls: `.${FORCE_STATE_CLASSES.disabled}`,
  },
});

const NATIVE_DISABLEABLE_TAGS = new Set([
  "BUTTON",
  "INPUT",
  "SELECT",
  "TEXTAREA",
  "FIELDSET",
  "OPTGROUP",
  "OPTION",
]);

function normalizeEnvSim(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const colorScheme = COLOR_SCHEMES.includes(src.colorScheme) ? src.colorScheme : "auto";
  const rawZoom = Number(src.zoom);
  const zoom = ZOOM_PRESETS.includes(rawZoom)
    ? rawZoom
    : Number.isFinite(rawZoom) && rawZoom >= 1 && rawZoom <= 2.5
      ? Math.round(rawZoom * 100) / 100
      : 1;
  return {
    colorScheme,
    zoom,
    textSpacing: Boolean(src.textSpacing),
    reducedMotion: Boolean(src.reducedMotion),
  };
}

function isEnvSimActive(env) {
  const e = normalizeEnvSim(env);
  return e.colorScheme !== "auto" || e.zoom !== 1 || e.textSpacing || e.reducedMotion;
}

function normalizeForcedStates(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    const clean = String(item || "").trim().toLowerCase().replace(/^:/, "");
    if (INTERACTIVE_STATES.includes(clean) && !out.includes(clean)) {
      out.push(clean);
    }
  }
  return out;
}

function testAnyRegex(str, list) {
  for (const re of list) {
    re.lastIndex = 0;
    if (re.test(str)) return true;
  }
  return false;
}

function replaceAllRegex(str, list, replacement) {
  let out = str;
  for (const re of list) {
    re.lastIndex = 0;
    out = out.replace(re, replacement);
  }
  return out;
}

/**
 * Pure selector rewriter for single or combined interactive states.
 * Preserves token boundaries so :focus never corrupts :focus-visible or :focus-within.
 */
function rewriteSelectorForStates(selector, activeStates) {
  const states = normalizeForcedStates(activeStates);
  if (!selector || !states.length) return null;

  const sel = String(selector).trim();
  if (!sel) return null;

  // Order focus-visible before focus so compound selectors never collide
  const ordered = [];
  for (const st of ["focus-visible", "hover", "focus", "active", "disabled"]) {
    if (states.includes(st)) ordered.push(st);
  }

  let rewritten = sel;
  let base = sel;
  const hitStates = [];

  for (const st of ordered) {
    const cfg = STATE_MATCHERS[st];
    if (!cfg) continue;
    // For focus-visible alone, rewrite :focus-visible AND plain :focus (since :focus also matches during keyboard focus-visible)
    const tokenList =
      st === "focus-visible" && states.includes("focus")
        ? cfg.strictTokens
        : cfg.tokens;
    if (!testAnyRegex(rewritten, tokenList)) continue;
    hitStates.push(st);
    rewritten = replaceAllRegex(rewritten, tokenList, cfg.cls);
    base = replaceAllRegex(base, tokenList, "");
  }

  if (!hitStates.length) return null;

  // Clean up bare universal/combinator artifacts if stripping pseudo-class left an empty compound segment
  const cleanBase = base
    .replace(/(^|[\s>+~])(?=$|[\s>+~])/g, "$1*")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleanBase || rewritten === sel) return null;
  return { rewritten, base: cleanBase, hitStates };
}

function walkCssRulesRecursive(ruleList, visit, wrappers = []) {
  if (!ruleList) return;
  const arr = Array.from(ruleList);
  for (const rule of arr) {
    if (!rule) continue;
    // StyleRule (type 1)
    if (rule.type === 1 && rule.selectorText) {
      visit(rule, wrappers);
      if (rule.cssRules && rule.cssRules.length) {
        // CSS Nesting children inherit parent selector context — skip raw relative nesting safely unless resolved
      }
      continue;
    }
    // MediaRule (type 4), SupportsRule (type 12), LayerBlockRule (name/condition)
    if (rule.cssRules && rule.cssRules.length) {
      let header = "";
      if (rule.type === 4 && rule.conditionText) {
        header = `@media ${rule.conditionText}`;
      } else if (rule.type === 12 && rule.conditionText) {
        header = `@supports ${rule.conditionText}`;
      } else if (typeof rule.name === "string" && rule.constructor?.name?.includes("Layer")) {
        header = rule.name ? `@layer ${rule.name}` : "@layer";
      }
      walkCssRulesRecursive(rule.cssRules, visit, header ? [...wrappers, header] : wrappers);
    }
  }
}

function wrapRuleText(bodyText, wrappers) {
  let out = bodyText;
  for (let i = wrappers.length - 1; i >= 0; i -= 1) {
    out = `${wrappers[i]} { ${out} }`;
  }
  return out;
}

/**
 * Inspects accessible stylesheets (including nested @media/@supports/@layer rules)
 * and synthesizes forced-state CSS rules matching `el` for all active states.
 */
function buildForcedStateStyles(el, activeStates, doc = globalThis.document) {
  const states = normalizeForcedStates(activeStates);
  const matchedByState = Object.fromEntries(INTERACTIVE_STATES.map((s) => [s, 0]));
  if (!el || !doc || !states.length) {
    return { css: "", matchedByState, totalRules: 0, states };
  }

  const cssOut = [];
  let totalRules = 0;
  const sheets = Array.from(doc.styleSheets || []);

  for (const sheet of sheets) {
    // Ignore our own injected force style sheets
    if (sheet.ownerNode && sheet.ownerNode.dataset && sheet.ownerNode.dataset.rlForce === "1") {
      continue;
    }
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    if (!rules) continue;

    walkCssRulesRecursive(rules, (rule, wrappers) => {
      if (!rule.style?.cssText) return;
      const selectors = splitCssList(rule.selectorText, ",");
      const matchedSelectors = [];
      const statesForRule = new Set();

      for (const sel of selectors) {
        const res = rewriteSelectorForStates(sel, states);
        if (!res) continue;

        let isMatch = false;
        try {
          if (typeof el.matches === "function" && el.matches(res.base)) {
            isMatch = true;
          }
        } catch {
          // Ignore invalid/unsupported base selector
        }

        // Also support descendant rules like `.card:hover .btn` when forcing state on `.card`
        if (!isMatch && /[\s>+~]/.test(res.base)) {
          const forcedSeg = res.rewritten.split(/[\s>+~]+/).find((part) => part.includes(".lr-force-"));
          if (forcedSeg) {
            const segBase = forcedSeg.replace(/\.lr-force-[a-z-]+/g, "").trim() || "*";
            try {
              if (typeof el.matches === "function" && el.matches(segBase)) {
                isMatch = true;
              }
            } catch {
              // Ignore
            }
          }
        }

        if (isMatch) {
          matchedSelectors.push(res.rewritten);
          for (const st of res.hitStates) statesForRule.add(st);
        }
      }

      if (matchedSelectors.length) {
        totalRules += 1;
        for (const st of statesForRule) {
          matchedByState[st] = (matchedByState[st] || 0) + 1;
        }
        const rawBlock = `${matchedSelectors.join(", ")} { ${rule.style.cssText} }`;
        cssOut.push(wrapRuleText(rawBlock, wrappers));
      }
    });
  }

  return {
    css: cssOut.join("\n"),
    matchedByState,
    totalRules,
    states,
  };
}

/**
 * Evaluates whether a visible focus indicator is present on `el` (WCAG 2.4.7).
 */
function inspectFocusIndicator(el, baselineStyle, doc = globalThis.document) {
  if (!el || !doc?.defaultView) {
    return { hasVisibleRing: false, reason: "unavailable" };
  }
  const cs = doc.defaultView.getComputedStyle(el);
  const outlineWidth = parseFloat(cs.outlineWidth) || 0;
  const outlineVisible =
    cs.outlineStyle && cs.outlineStyle !== "none" && cs.outlineStyle !== "hidden" && outlineWidth > 0;

  if (outlineVisible) {
    return {
      hasVisibleRing: true,
      reason: `outline ${cs.outlineWidth} ${cs.outlineStyle}`,
    };
  }

  if (baselineStyle) {
    if (cs.boxShadow && cs.boxShadow !== "none" && cs.boxShadow !== baselineStyle.boxShadow) {
      return { hasVisibleRing: true, reason: "box-shadow ring" };
    }
    if (cs.borderColor !== baselineStyle.borderColor || cs.backgroundColor !== baselineStyle.backgroundColor) {
      return { hasVisibleRing: true, reason: "surface/border shift" };
    }
  } else if (cs.boxShadow && cs.boxShadow !== "none") {
    return { hasVisibleRing: true, reason: "box-shadow" };
  }

  return { hasVisibleRing: false, reason: "missing-focus-ring" };
}

/**
 * Stateful controller for forcing multiple pseudo-states & native disabled attributes on a target element.
 */
function createElementStateController(doc = globalThis.document) {
  let target = null;
  let forceStyleEl = null;
  let activeStates = new Set();
  let baselineSnapshot = null;
  let savedDisabledAttr = null;
  let savedAriaDisabled = null;
  let lastReport = {
    css: "",
    matchedByState: Object.fromEntries(INTERACTIVE_STATES.map((s) => [s, 0])),
    totalRules: 0,
    states: [],
    focusRing: null,
  };

  function captureBaseline(el) {
    if (!el || !doc?.defaultView) return null;
    const cs = doc.defaultView.getComputedStyle(el);
    return {
      outlineStyle: cs.outlineStyle,
      outlineWidth: cs.outlineWidth,
      boxShadow: cs.boxShadow,
      borderColor: cs.borderColor,
      backgroundColor: cs.backgroundColor,
    };
  }

  function restoreDisabledAttrs(el) {
    if (!el) return;
    if (savedDisabledAttr !== null) {
      if (savedDisabledAttr === false) {
        el.removeAttribute("disabled");
      } else {
        el.setAttribute("disabled", savedDisabledAttr);
      }
      savedDisabledAttr = null;
    }
    if (savedAriaDisabled !== null) {
      if (savedAriaDisabled === false) {
        el.removeAttribute("aria-disabled");
      } else {
        el.setAttribute("aria-disabled", savedAriaDisabled);
      }
      savedAriaDisabled = null;
    }
  }

  function applyDisabledAttrs(el, enabled) {
    if (!el) return;
    if (enabled) {
      if (savedDisabledAttr === null && NATIVE_DISABLEABLE_TAGS.has(el.tagName)) {
        savedDisabledAttr = el.hasAttribute("disabled") ? el.getAttribute("disabled") || "" : false;
        el.setAttribute("disabled", "");
      }
      if (savedAriaDisabled === null) {
        savedAriaDisabled = el.hasAttribute("aria-disabled") ? el.getAttribute("aria-disabled") || "" : false;
        el.setAttribute("aria-disabled", "true");
      }
    } else {
      restoreDisabledAttrs(el);
    }
  }

  function clear() {
    if (target) {
      for (const cls of Object.values(FORCE_STATE_CLASSES)) {
        target.classList.remove(cls);
      }
      target.removeAttribute("data-lr-force-states");
      restoreDisabledAttrs(target);
    }
    if (forceStyleEl) {
      forceStyleEl.remove();
      forceStyleEl = null;
    }
    activeStates.clear();
    baselineSnapshot = null;
    lastReport = {
      css: "",
      matchedByState: Object.fromEntries(INTERACTIVE_STATES.map((s) => [s, 0])),
      totalRules: 0,
      states: [],
      focusRing: null,
    };
  }

  function setTarget(el) {
    if (target === el) return;
    clear();
    target = el || null;
    if (target) {
      baselineSnapshot = captureBaseline(target);
    }
  }

  function sync() {
    if (!target) return lastReport;
    const states = normalizeForcedStates(Array.from(activeStates));

    for (const [key, cls] of Object.entries(FORCE_STATE_CLASSES)) {
      target.classList.toggle(cls, states.includes(key));
    }

    if (states.length) {
      target.setAttribute("data-lr-force-states", states.join(" "));
    } else {
      target.removeAttribute("data-lr-force-states");
    }

    applyDisabledAttrs(target, states.includes("disabled"));

    if (forceStyleEl) {
      forceStyleEl.remove();
      forceStyleEl = null;
    }

    const report = buildForcedStateStyles(target, states, doc);
    if (report.css && doc?.head) {
      forceStyleEl = doc.createElement("style");
      forceStyleEl.dataset.rlForce = "1";
      forceStyleEl.textContent = report.css;
      doc.head.appendChild(forceStyleEl);
    }

    const checkFocus = states.includes("focus-visible") || states.includes("focus");
    const focusRing = checkFocus ? inspectFocusIndicator(target, baselineSnapshot, doc) : null;

    lastReport = {
      ...report,
      focusRing,
    };
    return lastReport;
  }

  return {
    setTarget,
    toggle(st) {
      const clean = normalizeForcedStates([st])[0];
      if (!clean) return lastReport;
      if (activeStates.has(clean)) activeStates.delete(clean);
      else activeStates.add(clean);
      return sync();
    },
    setStates(list) {
      activeStates = new Set(normalizeForcedStates(list));
      return sync();
    },
    has: (st) => activeStates.has(st),
    getStates: () => normalizeForcedStates(Array.from(activeStates)),
    getReport: () => lastReport,
    clear,
  };
}

/**
 * Extracts CSS rules nested under `@media (prefers-color-scheme: dark|light)`
 * so the page simulator can activate native dark/light media queries without DevTools.
 */
function collectPrefersColorSchemeRules(scheme, doc = globalThis.document) {
  if ((scheme !== "dark" && scheme !== "light") || !doc) {
    return { css: "", count: 0 };
  }
  const targetRe = new RegExp(`prefers-color-scheme\\s*:\\s*${scheme}\\b`, "i");
  const blocks = [];
  let count = 0;

  function walk(ruleList) {
    if (!ruleList) return;
    for (const rule of Array.from(ruleList)) {
      if (!rule) continue;
      if (rule.type === 4 && typeof rule.conditionText === "string" && targetRe.test(rule.conditionText)) {
        const inner = Array.from(rule.cssRules || [])
          .map((r) => r.cssText)
          .filter(Boolean);
        if (inner.length) {
          count += inner.length;
          blocks.push(inner.join("\n"));
        }
        continue;
      }
      if (rule.cssRules && rule.cssRules.length) {
        walk(rule.cssRules);
      }
    }
  }

  for (const sheet of Array.from(doc.styleSheets || [])) {
    if (sheet.ownerNode && sheet.ownerNode.id === "dsh-redline-env-style") continue;
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    walk(rules);
  }

  return { css: blocks.join("\n"), count };
}

/**
 * Generates the scoped stylesheet for Page Environment & WCAG 1.4.4 / 1.4.12 simulation.
 * Strictly scopes rules to `body` so `#dsh-redline-host` (sibling on `<html>`) is never distorted.
 */
function buildPageEnvCss(envInput, options = {}) {
  const env = normalizeEnvSim(envInput);
  const parts = [];

  if (env.colorScheme === "dark" || env.colorScheme === "light") {
    parts.push(`:root { color-scheme: ${env.colorScheme} !important; }`);
    if (options.schemeMediaCss) {
      parts.push(`/* Extracted @media (prefers-color-scheme: ${env.colorScheme}) */\n${options.schemeMediaCss}`);
    }
  }

  if (env.textSpacing) {
    parts.push(
      [
        "/* WCAG 1.4.12 Text Spacing */",
        "body, body *:not(svg):not(svg *):not(script):not(style) {",
        `  line-height: ${WCAG_TEXT_SPACING_METRICS.lineHeight} !important;`,
        `  letter-spacing: ${WCAG_TEXT_SPACING_METRICS.letterSpacing} !important;`,
        `  word-spacing: ${WCAG_TEXT_SPACING_METRICS.wordSpacing} !important;`,
        "}",
        "body p, body li, body blockquote, body dd, body dt {",
        `  margin-bottom: ${WCAG_TEXT_SPACING_METRICS.paragraphSpacing} !important;`,
        "}",
      ].join("\n")
    );
  }

  if (env.reducedMotion) {
    parts.push(
      [
        "/* Simulated prefers-reduced-motion: reduce */",
        "body, body *, body *::before, body *::after {",
        "  animation-duration: 0.01ms !important;",
        "  animation-iteration-count: 1 !important;",
        "  transition-duration: 0.01ms !important;",
        "  scroll-behavior: auto !important;",
        "}",
      ].join("\n")
    );
  }

  return parts.join("\n\n");
}

/**
 * Scans the live document for WCAG 1.4.4 (Reflow / Zoom 200%) & WCAG 1.4.12 (Text Spacing)
 * clipping or horizontal overflow issues.
 */
function scanReflowAndClipping(doc = globalThis.document, maxItems = 12) {
  const win = doc?.defaultView || globalThis.window;
  if (!doc || !doc.body || !win) {
    return { horizontalOverflowPx: 0, clippedCount: 0, clipped: [] };
  }

  const vw = win.innerWidth || doc.documentElement.clientWidth || 0;
  const horizontalOverflowPx = Math.max(0, Math.round((doc.documentElement.scrollWidth || 0) - vw));
  const clipped = [];

  const nodes = doc.body.querySelectorAll("*");
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    if (!node || isOverlayNode(node)) continue;
    const tag = node.tagName;
    if (tag === "SCRIPT" || tag === "STYLE" || tag === "SVG" || tag === "PATH" || tag === "IFRAME") continue;

    const cs = win.getComputedStyle(node);
    if (!cs || cs.display === "none" || cs.visibility === "hidden") continue;

    const ovX = cs.overflowX || cs.overflow || "";
    const ovY = cs.overflowY || cs.overflow || "";
    const clipsX = ovX === "hidden" || ovX === "clip";
    const clipsY = ovY === "hidden" || ovY === "clip";
    if (!clipsX && !clipsY) continue;

    const text = (node.textContent || "").trim();
    if (!text) continue;

    const rect = node.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) continue;

    // Ignore intentional single-line ellipsis truncation on tiny labels unless vertical clipping occurs
    const overflowY = clipsY ? Math.round(node.scrollHeight - node.clientHeight) : 0;
    const overflowX = clipsX && cs.textOverflow !== "ellipsis" ? Math.round(node.scrollWidth - node.clientWidth) : 0;

    if (overflowY > 3 || overflowX > 4) {
      // Avoid double-reporting parent wrappers when an inner child is the actual clipped box
      const parentAlready = clipped.some((c) => c.element && node.contains(c.element));
      if (!parentAlready) {
        clipped.push({
          element: node,
          label: quickLabel(node),
          selector: cssPath(node),
          axis: overflowY > 3 && overflowX > 4 ? "both" : overflowY > 3 ? "vertical" : "horizontal",
          overflowX: Math.max(0, overflowX),
          overflowY: Math.max(0, overflowY),
          height: Math.round(rect.height),
        });
      }
      if (clipped.length >= maxItems) break;
    }
  }

  return {
    horizontalOverflowPx,
    clippedCount: clipped.length,
    clipped,
  };
}

/**
 * Manages page-level Dark/Light, Zoom 200%, WCAG 1.4.12 Text Spacing, and Reduced Motion
 * cleanly while preserving and restoring the host page's exact original DOM attributes/styles.
 */
function createPageEnvController(doc = globalThis.document) {
  let styleEl = null;
  let current = { ...DEFAULT_ENV_SIM };
  let schemeRulesMatched = 0;

  let capturedOriginals = false;
  let origHtmlColorScheme = "";
  let origDataTheme = null;
  let origHadDarkClass = false;
  let origHadLightClass = false;
  let origBodyZoom = "";

  function captureOriginals() {
    if (capturedOriginals || !doc?.documentElement || !doc?.body) return;
    capturedOriginals = true;
    const html = doc.documentElement;
    origHtmlColorScheme = html.style.colorScheme || "";
    origDataTheme = html.hasAttribute("data-theme") ? html.getAttribute("data-theme") : null;
    origHadDarkClass = html.classList.contains("dark");
    origHadLightClass = html.classList.contains("light");
    origBodyZoom = doc.body.style.zoom || "";
  }

  function restoreOriginals() {
    if (!capturedOriginals || !doc?.documentElement || !doc?.body) return;
    const html = doc.documentElement;
    html.style.colorScheme = origHtmlColorScheme;
    if (origDataTheme === null) html.removeAttribute("data-theme");
    else html.setAttribute("data-theme", origDataTheme);
    html.classList.toggle("dark", origHadDarkClass);
    html.classList.toggle("light", origHadLightClass);
    html.removeAttribute("data-lr-page-scheme");
    html.removeAttribute("data-lr-zoom");
    html.removeAttribute("data-lr-text-spacing");
    html.removeAttribute("data-lr-reduced-motion");
    doc.body.style.zoom = origBodyZoom;
    capturedOriginals = false;
  }

  function apply(nextEnv) {
    current = normalizeEnvSim(nextEnv);
    const active = isEnvSimActive(current);

    if (styleEl) {
      styleEl.remove();
      styleEl = null;
    }
    schemeRulesMatched = 0;

    if (!active) {
      restoreOriginals();
      return { env: current, schemeRulesMatched: 0 };
    }

    if (!doc?.documentElement || !doc?.body) {
      return { env: current, schemeRulesMatched: 0 };
    }

    captureOriginals();
    const html = doc.documentElement;

    // 1. Color scheme simulation (native CSSOM @media extraction + color-scheme + root classes/attrs)
    let schemeMediaCss = "";
    if (current.colorScheme === "dark" || current.colorScheme === "light") {
      const extracted = collectPrefersColorSchemeRules(current.colorScheme, doc);
      schemeMediaCss = extracted.css;
      schemeRulesMatched = extracted.count;

      html.style.colorScheme = current.colorScheme;
      html.setAttribute("data-lr-page-scheme", current.colorScheme);
      html.setAttribute("data-theme", current.colorScheme);
      html.classList.toggle("dark", current.colorScheme === "dark");
      html.classList.toggle("light", current.colorScheme === "light");
    } else {
      html.style.colorScheme = origHtmlColorScheme;
      html.removeAttribute("data-lr-page-scheme");
      if (origDataTheme === null) html.removeAttribute("data-theme");
      else html.setAttribute("data-theme", origDataTheme);
      html.classList.toggle("dark", origHadDarkClass);
      html.classList.toggle("light", origHadLightClass);
    }

    // 2. Zoom 150%/200% (WCAG 1.4.4) strictly on document.body so #dsh-redline-host stays 100% crisp
    if (current.zoom !== 1) {
      doc.body.style.zoom = String(current.zoom);
      html.setAttribute("data-lr-zoom", String(Math.round(current.zoom * 100)));
    } else {
      doc.body.style.zoom = origBodyZoom;
      html.removeAttribute("data-lr-zoom");
    }

    // 3. Data attributes for styling hooks & testability
    if (current.textSpacing) html.setAttribute("data-lr-text-spacing", "1");
    else html.removeAttribute("data-lr-text-spacing");

    if (current.reducedMotion) html.setAttribute("data-lr-reduced-motion", "1");
    else html.removeAttribute("data-lr-reduced-motion");

    // 4. Inject scoped CSS sheet
    const cssText = buildPageEnvCss(current, { schemeMediaCss });
    if (cssText && doc.head) {
      styleEl = doc.createElement("style");
      styleEl.id = "dsh-redline-env-style";
      styleEl.textContent = cssText;
      doc.head.appendChild(styleEl);
    }

    return { env: current, schemeRulesMatched };
  }

  return {
    apply,
    getState: () => ({ ...current }),
    getSchemeRulesMatched: () => schemeRulesMatched,
    scanReflow: () => scanReflowAndClipping(doc),
    reset() {
      return apply(DEFAULT_ENV_SIM);
    },
    destroy() {
      apply(DEFAULT_ENV_SIM);
    },
  };
}

/**
 * Builds structured pin simulation context if any element pseudo-state or page environment simulation is active.
 */
function buildPinSimState({ forcedStates = [], envSim = null, reflow = null } = {}) {
  const states = normalizeForcedStates(forcedStates);
  const env = normalizeEnvSim(envSim);
  const envActive = isEnvSimActive(env);
  if (!states.length && !envActive) return null;

  const out = {};
  if (states.length) out.forcedStates = states;
  if (env.colorScheme !== "auto") out.colorScheme = env.colorScheme;
  if (env.zoom !== 1) out.zoom = env.zoom;
  if (env.textSpacing) out.textSpacing = true;
  if (env.reducedMotion) out.reducedMotion = true;
  if (reflow && (reflow.clippedCount > 0 || reflow.horizontalOverflowPx > 0)) {
    out.reflow = {
      clippedCount: Number(reflow.clippedCount) || 0,
      horizontalOverflowPx: Number(reflow.horizontalOverflowPx) || 0,
    };
  }
  return out;
}

function serializeSimStateForTransport(simState) {
  if (!simState || typeof simState !== "object") return null;
  const states = normalizeForcedStates(simState.forcedStates || []);
  const colorScheme = simState.colorScheme === "dark" || simState.colorScheme === "light" ? simState.colorScheme : null;
  const zoomNum = Number(simState.zoom);
  const zoom = Number.isFinite(zoomNum) && zoomNum > 1 && zoomNum <= 3 ? Math.round(zoomNum * 100) / 100 : null;
  const textSpacing = Boolean(simState.textSpacing);
  const reducedMotion = Boolean(simState.reducedMotion);

  if (!states.length && !colorScheme && !zoom && !textSpacing && !reducedMotion) return null;

  const out = {};
  if (states.length) out.forcedStates = states;
  if (colorScheme) out.colorScheme = colorScheme;
  if (zoom) out.zoom = zoom;
  if (textSpacing) out.textSpacing = true;
  if (reducedMotion) out.reducedMotion = true;
  if (simState.reflow && typeof simState.reflow === "object") {
    const cc = Number(simState.reflow.clippedCount) || 0;
    const ox = Number(simState.reflow.horizontalOverflowPx) || 0;
    if (cc > 0 || ox > 0) out.reflow = { clippedCount: cc, horizontalOverflowPx: ox };
  }
  return out;
}

function formatSimStateSummary(simState) {
  const s = serializeSimStateForTransport(simState);
  if (!s) return "";
  const parts = [];
  if (s.forcedStates?.length) {
    parts.push(s.forcedStates.map((st) => `:${st}`).join(" "));
  }
  if (s.colorScheme) {
    parts.push(s.colorScheme === "dark" ? "Dark" : "Light");
  }
  if (s.zoom) {
    parts.push(`Zoom ${Math.round(s.zoom * 100)}%`);
  }
  if (s.textSpacing) {
    parts.push("WCAG 1.4.12 Spacing");
  }
  if (s.reducedMotion) {
    parts.push("Reduced Motion");
  }
  return parts.join(" · ");
}

  exports.normalizeEnvSim = normalizeEnvSim;
  exports.isEnvSimActive = isEnvSimActive;
  exports.normalizeForcedStates = normalizeForcedStates;
  exports.rewriteSelectorForStates = rewriteSelectorForStates;
  exports.buildForcedStateStyles = buildForcedStateStyles;
  exports.inspectFocusIndicator = inspectFocusIndicator;
  exports.createElementStateController = createElementStateController;
  exports.collectPrefersColorSchemeRules = collectPrefersColorSchemeRules;
  exports.buildPageEnvCss = buildPageEnvCss;
  exports.scanReflowAndClipping = scanReflowAndClipping;
  exports.createPageEnvController = createPageEnvController;
  exports.buildPinSimState = buildPinSimState;
  exports.serializeSimStateForTransport = serializeSimStateForTransport;
  exports.formatSimStateSummary = formatSimStateSummary;
  exports.INTERACTIVE_STATES = INTERACTIVE_STATES;
  exports.FORCE_STATE_CLASSES = FORCE_STATE_CLASSES;
  exports.ZOOM_PRESETS = ZOOM_PRESETS;
  exports.COLOR_SCHEMES = COLOR_SCHEMES;
  exports.DEFAULT_ENV_SIM = DEFAULT_ENV_SIM;
  exports.WCAG_TEXT_SPACING_METRICS = WCAG_TEXT_SPACING_METRICS;
  };

  __mods["core/native-capture.js"] = function(__req, exports) {
const { OVERLAY_HOST_ID } = __req("core/dom.js");

const BRIDGE_NEGATIVE_TTL_MS = 15_000;
const BRIDGE_CLIENT_BACKOFF_MS = 3_000;

let bridgeUnavailableUntil = 0;
let lastNativeEngine = null;
let screenStream = null;
let screenVideo = null;
let screenStreamOwned = false;

function waitFrames(count = 1) {
  if (typeof globalThis.requestAnimationFrame !== "function") {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let remaining = Math.max(1, count);
    const step = () => {
      remaining -= 1;
      if (remaining <= 0) resolve();
      else globalThis.requestAnimationFrame(step);
    };
    globalThis.requestAnimationFrame(step);
  });
}

function raceBridgeTimeout(promise, ms) {
  let timer = null;
  const budget = Math.max(400, Number(ms) || 2200);
  return Promise.race([
    Promise.resolve(promise),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve({ ok: false, timedOut: true }), budget);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function rectsOverlap(a, b) {
  if (!a || !b) return true;
  return !(
    a.right <= b.x ||
    a.left >= b.x + b.width ||
    a.bottom <= b.y ||
    a.top >= b.y + b.height
  );
}

async function withOverlayHidden(task, { clip = null } = {}) {
  const host = typeof globalThis.document !== "undefined" ? document.getElementById(OVERLAY_HOST_ID) : null;
  const hiddenNodes = [];

  if (host && host.style) {
    const shadowRoot = host.shadowRoot || null;
    const rlRoot = shadowRoot && typeof shadowRoot.getElementById === "function" ? shadowRoot.getElementById("rl-root") : null;
    if (clip && rlRoot && rlRoot.children && rlRoot.children.length > 0) {
      for (const child of Array.from(rlRoot.children)) {
        if (!child || !child.style) continue;
        const cls = typeof child.className === "string" ? child.className : "";
        const alwaysHide = cls.includes("rl-reticle-layer") || cls.includes("rl-pins-layer");
        let shouldHide = alwaysHide;
        if (!shouldHide && typeof child.getBoundingClientRect === "function") {
          const r = child.getBoundingClientRect();
          if (r && r.width > 0 && r.height > 0 && rectsOverlap(r, clip)) {
            shouldHide = true;
          }
        }
        if (shouldHide && child.style.visibility !== "hidden") {
          hiddenNodes.push({ node: child, prev: child.style.visibility });
          child.style.visibility = "hidden";
        }
      }
    } else if (host.style.visibility !== "hidden") {
      hiddenNodes.push({ node: host, prev: host.style.visibility });
      host.style.visibility = "hidden";
    }
  }

  try {
    if (hiddenNodes.length > 0) {
      await waitFrames(1);
    }
    return await task();
  } finally {
    for (const entry of hiddenNodes) {
      if (entry.node && entry.node.style) {
        entry.node.style.visibility = entry.prev || "";
      }
    }
  }
}

function clampViewportClipRect(rect, viewport = {}) {
  if (!rect || typeof rect !== "object") return null;
  const vw = Math.max(1, Math.round(Number(viewport.width ?? viewport.w) || (typeof globalThis.window !== "undefined" ? window.innerWidth : 1280)));
  const vh = Math.max(1, Math.round(Number(viewport.height ?? viewport.h) || (typeof globalThis.window !== "undefined" ? window.innerHeight : 800)));
  const rx = Number(rect.x ?? rect.left);
  const ry = Number(rect.y ?? rect.top);
  const rw = Number(rect.width ?? rect.w);
  const rh = Number(rect.height ?? rect.h);
  if (!Number.isFinite(rx) || !Number.isFinite(ry) || !Number.isFinite(rw) || !Number.isFinite(rh)) return null;
  if (rw <= 0 || rh <= 0) return null;

  const x0 = Math.max(0, Math.min(vw - 1, Math.floor(rx)));
  const y0 = Math.max(0, Math.min(vh - 1, Math.floor(ry)));
  const x1 = Math.max(x0 + 1, Math.min(vw, Math.ceil(rx + rw)));
  const y1 = Math.max(y0 + 1, Math.min(vh, Math.ceil(ry + rh)));
  const width = x1 - x0;
  const height = y1 - y0;
  if (width < 4 || height < 4) return null;
  return { x: x0, y: y0, width, height };
}

function isScreenCaptureSupported() {
  return (
    typeof globalThis.navigator !== "undefined" &&
    Boolean(navigator.mediaDevices) &&
    typeof navigator.mediaDevices.getDisplayMedia === "function"
  );
}

function getActiveVideoTrack(stream) {
  if (!stream || typeof stream.getVideoTracks !== "function") return null;
  const tracks = stream.getVideoTracks();
  return tracks.find((tr) => tr && tr.readyState === "live") || null;
}

function hasActiveScreenCapture() {
  const external = typeof globalThis.window !== "undefined" ? window.__LR_NATIVE_CAPTURE_STREAM__ : null;
  if (getActiveVideoTrack(external)) return true;
  return Boolean(getActiveVideoTrack(screenStream));
}

function stopScreenCapture() {
  if (screenStream && screenStreamOwned) {
    try {
      for (const tr of screenStream.getTracks()) tr.stop();
    } catch {
    }
  }
  screenStream = null;
  screenStreamOwned = false;
  if (screenVideo) {
    try {
      screenVideo.pause();
      screenVideo.srcObject = null;
    } catch {
    }
    screenVideo = null;
  }
}

async function attachScreenCaptureStream(stream, { owned = false } = {}) {
  const track = getActiveVideoTrack(stream);
  if (!track) return false;
  if (screenStream && screenStream !== stream) {
    stopScreenCapture();
  }
  screenStream = stream;
  screenStreamOwned = Boolean(owned);
  track.addEventListener(
    "ended",
    () => {
      if (screenStream === stream) {
        screenStream = null;
        screenStreamOwned = false;
        if (screenVideo) {
          try {
            screenVideo.srcObject = null;
          } catch {
          }
          screenVideo = null;
        }
      }
    },
    { once: true }
  );

  if (typeof globalThis.document !== "undefined" && typeof document.createElement === "function") {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    try {
      await video.play();
    } catch {
    }
    screenVideo = video;
  }
  return true;
}

async function enableScreenCapture() {
  if (hasActiveScreenCapture()) return true;
  if (!isScreenCaptureSupported()) return false;
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { displaySurface: "browser" },
      audio: false,
      preferCurrentTab: true,
      selfBrowserSurface: "include",
    });
    return await attachScreenCaptureStream(stream, { owned: true });
  } catch {
    return false;
  }
}

async function grabFromScreenCapture({ rect = null, viewport = {}, quality = 0.84 } = {}) {
  const external = typeof globalThis.window !== "undefined" ? window.__LR_NATIVE_CAPTURE_STREAM__ : null;
  const activeStream = getActiveVideoTrack(external) ? external : getActiveVideoTrack(screenStream) ? screenStream : null;
  if (!activeStream) return null;
  const track = getActiveVideoTrack(activeStream);
  if (!track) return null;

  if (typeof globalThis.document === "undefined") return null;

  return withOverlayHidden(async () => {
    let source = null;
    let srcW = 0;
    let srcH = 0;
    let closeBitmap = null;

    if (typeof globalThis.ImageCapture === "function") {
      try {
        const ic = new globalThis.ImageCapture(track);
        if (typeof ic.grabFrame === "function") {
          const bmp = await ic.grabFrame();
          if (bmp && bmp.width > 0 && bmp.height > 0) {
            source = bmp;
            srcW = bmp.width;
            srcH = bmp.height;
            closeBitmap = () => {
              try {
                bmp.close?.();
              } catch {
              }
            };
          }
        }
      } catch {
        source = null;
      }
    }

    if (!source) {
      if (activeStream !== screenStream || !screenVideo) {
        await attachScreenCaptureStream(activeStream, { owned: false });
      }
      if (screenVideo && screenVideo.videoWidth > 0 && screenVideo.videoHeight > 0) {
        if (typeof screenVideo.requestVideoFrameCallback === "function") {
          await new Promise((resolve) => {
            const t = setTimeout(resolve, 120);
            screenVideo.requestVideoFrameCallback(() => {
              clearTimeout(t);
              resolve();
            });
          });
        }
        source = screenVideo;
        srcW = screenVideo.videoWidth;
        srcH = screenVideo.videoHeight;
      }
    }

    if (!source || srcW <= 0 || srcH <= 0) return null;

    try {
      const vw = Math.max(1, Number(viewport.width ?? viewport.w) || (typeof globalThis.window !== "undefined" ? window.innerWidth : srcW));
      const vh = Math.max(1, Number(viewport.height ?? viewport.h) || (typeof globalThis.window !== "undefined" ? window.innerHeight : srcH));
      const clip = clampViewportClipRect(rect, { width: vw, height: vh });

      let sx = 0;
      let sy = 0;
      let sw = srcW;
      let sh = srcH;
      if (clip) {
        const scaleX = srcW / vw;
        const scaleY = srcH / vh;
        sx = Math.max(0, Math.floor(clip.x * scaleX));
        sy = Math.max(0, Math.floor(clip.y * scaleY));
        sw = Math.max(1, Math.min(srcW - sx, Math.ceil(clip.width * scaleX)));
        sh = Math.max(1, Math.min(srcH - sy, Math.ceil(clip.height * scaleY)));
      }

      const canvas = document.createElement("canvas");
      canvas.width = sw;
      canvas.height = sh;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      lastNativeEngine = "screen-capture";
      return {
        dataUrl,
        engine: "screen-capture",
        clipped: Boolean(clip),
        width: clip ? clip.width : vw,
        height: clip ? clip.height : vh,
      };
    } finally {
      if (closeBitmap) closeBitmap();
    }
  });
}

async function grabFromBridge({ rect = null, viewport = {}, quality = 0.84, timeoutMs = 2200, pageUrl = "" } = {}) {
  const bridge = typeof globalThis.window !== "undefined" ? window.__LR_BRIDGE__ : null;
  if (!bridge || typeof bridge.send !== "function") return null;

  const now = Date.now();
  if (bridgeUnavailableUntil > now) return null;

  const vw = Math.max(1, Number(viewport.width ?? viewport.w) || (typeof globalThis.window !== "undefined" ? window.innerWidth : 1280));
  const vh = Math.max(1, Number(viewport.height ?? viewport.h) || (typeof globalThis.window !== "undefined" ? window.innerHeight : 800));
  const dpr = Number(viewport.dpr) || (typeof globalThis.window !== "undefined" ? window.devicePixelRatio || 1 : 1);
  const clip = clampViewportClipRect(rect, { width: vw, height: vh });
  const jpegQ = Math.max(40, Math.min(98, Math.round((Number(quality) || 0.84) * 100)));
  const url = pageUrl || (typeof globalThis.window !== "undefined" ? window.__LR__?.pageUrl || window.location?.href || "" : "");
  const effectiveTimeoutMs = Math.max(500, Math.min(4000, Number(timeoutMs) || 2200));
  const clientManagedVisibility = bridge.mode === "client";

  const sendCapture = async () => {
    try {
      const response = await raceBridgeTimeout(
        bridge.send("capture.viewport", {
          pageUrl: url,
          rect: clip ? { ...clip, scale: Math.min(2, dpr) } : null,
          viewport: { width: vw, height: vh, dpr },
          quality: jpegQ,
          timeoutMs: effectiveTimeoutMs,
          hostManagesVisibility: clientManagedVisibility,
        }),
        effectiveTimeoutMs + 250
      );
      if (
        response &&
        response.ok === true &&
        typeof response.dataUrl === "string" &&
        response.dataUrl.startsWith("data:image/")
      ) {
        bridgeUnavailableUntil = 0;
        const engine = typeof response.engine === "string" && response.engine !== "" ? response.engine : "bridge";
        lastNativeEngine = engine;
        return {
          dataUrl: response.dataUrl,
          engine,
          clipped: Boolean(response.clipped),
          width: Number(response.width) || (response.clipped && clip ? clip.width : vw),
          height: Number(response.height) || (response.clipped && clip ? clip.height : vh),
        };
      }
      const ttl = bridge.mode === "client" ? BRIDGE_CLIENT_BACKOFF_MS : BRIDGE_NEGATIVE_TTL_MS;
      bridgeUnavailableUntil = Date.now() + ttl;
      return null;
    } catch {
      const ttl = bridge.mode === "client" ? BRIDGE_CLIENT_BACKOFF_MS : BRIDGE_NEGATIVE_TTL_MS;
      bridgeUnavailableUntil = Date.now() + ttl;
      return null;
    }
  };

  // In DeepSeek Harness client mode, lib/client.js hides only overlapping overlay nodes
  // strictly around webview.capturePage() (~20-40ms), avoiding dock disappearance across bridge waits.
  if (clientManagedVisibility) {
    return sendCapture();
  }
  return withOverlayHidden(sendCapture, { clip });
}

async function captureNativeFrame(options = {}) {
  const viaBridge = await grabFromBridge(options);
  if (viaBridge && viaBridge.dataUrl) {
    return viaBridge;
  }

  if (hasActiveScreenCapture()) {
    const viaScreen = await grabFromScreenCapture(options);
    if (viaScreen && viaScreen.dataUrl) {
      return viaScreen;
    }
  }

  return null;
}

function getNativeCaptureInfo() {
  return {
    lastEngine: lastNativeEngine,
    screenCaptureActive: hasActiveScreenCapture(),
    screenCaptureSupported: isScreenCaptureSupported(),
  };
}

function resetNativeCaptureState() {
  bridgeUnavailableUntil = 0;
  lastNativeEngine = null;
  stopScreenCapture();
}

  exports.clampViewportClipRect = clampViewportClipRect;
  exports.isScreenCaptureSupported = isScreenCaptureSupported;
  exports.hasActiveScreenCapture = hasActiveScreenCapture;
  exports.stopScreenCapture = stopScreenCapture;
  exports.attachScreenCaptureStream = attachScreenCaptureStream;
  exports.enableScreenCapture = enableScreenCapture;
  exports.captureNativeFrame = captureNativeFrame;
  exports.getNativeCaptureInfo = getNativeCaptureInfo;
  exports.resetNativeCaptureState = resetNativeCaptureState;
  };

  __mods["core/capture.js"] = function(__req, exports) {
const { isOverlayNode } = __req("core/dom.js");
const { captureNativeFrame, clampViewportClipRect } = __req("core/native-capture.js");

function resolveRedactionPainter(options) {
  if (typeof options?.applyRedactions === "function") return options.applyRedactions;
  const rt = globalThis.__LR_RUNTIME__;
  if (rt && typeof rt.hasModule === "function" && rt.hasModule("core/draw-snap.js")) {
    const mod = rt.req("core/draw-snap.js");
    if (typeof mod?.applyRedactionsToCanvas === "function") return mod.applyRedactionsToCanvas;
  }
  return null;
}

const CAPTURE_PRESETS = Object.freeze({
  fast: { name: "fast", scale: 1, quality: 0.72, maxEdge: 900 },
  balanced: { name: "balanced", scale: 1.5, quality: 0.84, maxEdge: 1280 },
  crisp: { name: "crisp", scale: 2, quality: 0.92, maxEdge: 1680 },
});

const SHOT_THUMB_EDGE = 420;

function capturePresetOf(name) {
  return CAPTURE_PRESETS[name] || CAPTURE_PRESETS.balanced;
}

function shrinkScale(w, h, maxEdge) {
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return 1;
  if (!Number.isFinite(maxEdge) || maxEdge <= 0) return 1;
  const longest = Math.max(w, h);
  return longest > maxEdge ? maxEdge / longest : 1;
}

function bufferToBase64(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  if (typeof globalThis.btoa === "function") {
    return globalThis.btoa(binary);
  }
  return Buffer.from(bytes).toString("base64");
}

function pasteWorkerSource() {
  return `
self.onmessage = async (ev) => {
  try {
    const { blob, maxEdge, quality } = ev.data;
    const bmp = await createImageBitmap(blob);
    const longest = Math.max(bmp.width, bmp.height);
    const scale = longest > maxEdge ? maxEdge / longest : 1;
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bmp, 0, 0, w, h);
    const out = await canvas.convertToBlob({ type: "image/jpeg", quality: quality || 0.85 });
    const buf = await out.arrayBuffer();
    self.postMessage({ ok: true, width: w, height: h, mime: "image/jpeg", buffer: buf }, [buf]);
  } catch (err) {
    self.postMessage({ ok: false, error: String(err && err.message || err) });
  }
};
`;
}

async function raceWithTimeout(promise, ms = 4500) {
  let timer = null;
  try {
    const timeoutPromise = new Promise((resolve) => {
      timer = setTimeout(() => resolve({ status: "timeout", value: null }), ms);
    });
    const workPromise = Promise.resolve(promise)
      .then((value) => ({ status: "ok", value }))
      .catch((error) => ({ status: "error", value: null, error }));
    return await Promise.race([workPromise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function readBlobAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("FileReader failed"));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image decode failed"));
    img.src = src;
  });
}

async function shrinkShot(dataUrl, maxEdge = SHOT_THUMB_EDGE, quality = 0.82) {
  if (!dataUrl || typeof globalThis.document === "undefined") return dataUrl || "";
  try {
    const img = await loadImageElement(dataUrl);
    const scale = shrinkScale(img.naturalWidth || img.width, img.naturalHeight || img.height, maxEdge);
    const w = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL("image/jpeg", quality);
  } catch {
    return dataUrl;
  }
}

async function decodePastedImage(fileOrBlob, maxEdge = 1280, quality = 0.84) {
  if (!fileOrBlob) return null;
  const rawDataUrl = await readBlobAsDataUrl(fileOrBlob);
  if (typeof globalThis.document === "undefined") {
    return { dataUrl: rawDataUrl, thumbUrl: rawDataUrl, width: 0, height: 0, mime: fileOrBlob.type || "image/png" };
  }
  const img = await loadImageElement(rawDataUrl);
  const w0 = img.naturalWidth || img.width;
  const h0 = img.naturalHeight || img.height;
  const scale = shrinkScale(w0, h0, maxEdge);
  const w = Math.max(1, Math.round(w0 * scale));
  const h = Math.max(1, Math.round(h0 * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { dataUrl: rawDataUrl, thumbUrl: rawDataUrl, width: w0, height: h0, mime: fileOrBlob.type || "image/png" };
  ctx.drawImage(img, 0, 0, w, h);
  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  const thumbUrl = await shrinkShot(dataUrl, SHOT_THUMB_EDGE, 0.78);
  return { dataUrl, thumbUrl, width: w, height: h, mime: "image/jpeg" };
}

function releasePinShots(pins) {
  if (!Array.isArray(pins) || typeof URL === "undefined" || typeof URL.revokeObjectURL !== "function") return;
  for (const pin of pins) {
    for (const key of ["screenshot", "afterShot", "pastedShot", "thumb", "attachment"]) {
      const val = pin?.[key];
      if (typeof val === "string" && val.startsWith("blob:")) {
        try {
          URL.revokeObjectURL(val);
        } catch {
        }
      }
    }
  }
}

let h2cLoader = null;

function loadHtml2Canvas(apiBase = "") {
  if (typeof globalThis.window === "undefined") return Promise.resolve(null);
  if (typeof globalThis.window.html2canvas === "function") {
    return Promise.resolve(globalThis.window.html2canvas);
  }
  if (h2cLoader) return h2cLoader;

  h2cLoader = (async () => {
    // Prefer CSP-safe client bridge injection in Electron webview guests
    const bridge = globalThis.window.__LR_BRIDGE__;
    if (bridge && bridge.mode === "client" && typeof bridge.send === "function") {
      try {
        const res = await bridge.send("chunk.load", { name: "html2canvas" });
        if (res && res.ok !== false && typeof globalThis.window.html2canvas === "function") {
          return globalThis.window.html2canvas;
        }
      } catch {
        // Fall through to script tag fallback
      }
    }

    return await new Promise((resolve) => {
      const base = String(apiBase || "").replace(/\/+$/, "");
      const script = document.createElement("script");
      script.src = `${base}/.lr/vendor/html2canvas.min.js`;
      script.async = true;
      script.onload = () => {
        if (script.parentNode) {
          try {
            script.parentNode.removeChild(script);
          } catch {}
        }
        resolve(typeof window.html2canvas === "function" ? window.html2canvas : null);
      };
      script.onerror = () => {
        if (script.parentNode) {
          try {
            script.parentNode.removeChild(script);
          } catch {}
        }
        h2cLoader = null;
        resolve(null);
      };
      (document.head || document.documentElement).appendChild(script);
    });
  })();
  return h2cLoader;
}

function computeElementGroupRect(targets) {
  const list = Array.isArray(targets) ? targets : targets ? [targets] : [];
  let minLeft = Infinity;
  let minTop = Infinity;
  let maxRight = -Infinity;
  let maxBottom = -Infinity;
  let validCount = 0;

  for (const node of list) {
    if (!node || typeof node.getBoundingClientRect !== "function") continue;
    const r = node.getBoundingClientRect();
    if (!r || !Number.isFinite(r.left) || !Number.isFinite(r.top)) continue;
    const w = Number.isFinite(r.width) ? r.width : 0;
    const h = Number.isFinite(r.height) ? r.height : 0;
    if (w <= 0 && h <= 0) continue;
    minLeft = Math.min(minLeft, r.left);
    minTop = Math.min(minTop, r.top);
    maxRight = Math.max(maxRight, r.right ?? r.left + w);
    maxBottom = Math.max(maxBottom, r.bottom ?? r.top + h);
    validCount += 1;
  }

  if (validCount === 0 || !Number.isFinite(minLeft) || !Number.isFinite(minTop)) return null;
  const width = Math.max(1, maxRight - minLeft);
  const height = Math.max(1, maxBottom - minTop);
  return {
    left: minLeft,
    top: minTop,
    right: minLeft + width,
    bottom: minTop + height,
    width,
    height,
  };
}

function computeCropBounds(rect, viewport = {}, options = {}) {
  if (!rect || !Number.isFinite(rect.left) || !Number.isFinite(rect.top)) return null;
  const vw = Math.max(1, Number(viewport.width) || 1280);
  const vh = Math.max(1, Number(viewport.height) || 800);
  const scrollX = Number.isFinite(Number(viewport.scrollX)) ? Number(viewport.scrollX) : 0;
  const scrollY = Number.isFinite(Number(viewport.scrollY)) ? Number(viewport.scrollY) : 0;
  const docW = Math.max(vw, Number(viewport.docWidth) || vw + scrollX);
  const docH = Math.max(vh, Number(viewport.docHeight) || vh + scrollY);
  const padding = Number.isFinite(Number(options.padding)) ? Math.max(0, Math.min(240, Math.round(Number(options.padding)))) : 72;
  const match = options.matchBaseline && typeof options.matchBaseline === "object" ? options.matchBaseline : null;

  const elDocLeft = rect.left + scrollX;
  const elDocTop = rect.top + scrollY;
  const elWidth = Math.max(1, Math.round(Number(rect.width) || 1));
  const elHeight = Math.max(1, Math.round(Number(rect.height) || 1));

  let cropX;
  let cropY;
  let cropW;
  let cropH;
  if (match && Number.isFinite(match.width) && Number.isFinite(match.height) && match.width >= 24 && match.height >= 24) {
    const offX = Number.isFinite(match.offsetX) ? match.offsetX : padding;
    const offY = Number.isFinite(match.offsetY) ? match.offsetY : padding;
    cropX = Math.max(0, Math.floor(elDocLeft - offX));
    cropY = Math.max(0, Math.floor(elDocTop - offY));
    cropW = Math.max(24, Math.min(vw, Math.ceil(match.width)));
    cropH = Math.max(24, Math.min(vh, Math.ceil(match.height)));
  } else {
    cropX = Math.max(0, Math.floor(elDocLeft - padding));
    cropY = Math.max(0, Math.floor(elDocTop - padding));
    const desiredRight = Math.min(docW, Math.ceil(elDocLeft + elWidth + padding));
    const desiredBottom = Math.min(docH, Math.ceil(elDocTop + elHeight + padding));
    cropW = Math.max(24, Math.min(vw, Math.max(desiredRight - cropX, elWidth)));
    cropH = Math.max(24, Math.min(vh, Math.max(desiredBottom - cropY, elHeight)));
  }

  if (cropX + cropW > docW) cropX = Math.max(0, docW - cropW);
  if (cropY + cropH > docH) cropY = Math.max(0, docH - cropH);

  return {
    cropX,
    cropY,
    cropW,
    cropH,
    offsetX: Math.round(elDocLeft - cropX),
    offsetY: Math.round(elDocTop - cropY),
    elWidth,
    elHeight,
    padding,
    viewportRect: {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      w: elWidth,
      h: elHeight,
      padding,
    },
  };
}

const UNSUPPORTED_H2C_COLOR_RE = /\b(?:oklch|oklab|lch|lab|color-mix|light-dark|color)\s*\(/i;

let colorNormCtx = null;

function normalizeCssColorToRgba(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  if (!UNSUPPORTED_H2C_COLOR_RE.test(value)) return value;
  if (typeof globalThis.document === "undefined") return "rgb(128, 128, 128)";
  try {
    if (!colorNormCtx) {
      const c = document.createElement("canvas");
      c.width = 1;
      c.height = 1;
      colorNormCtx = c.getContext("2d", { willReadFrequently: true });
    }
    if (!colorNormCtx) return "rgb(128, 128, 128)";
    colorNormCtx.clearRect(0, 0, 1, 1);
    colorNormCtx.fillStyle = "rgba(0, 0, 0, 0)";
    colorNormCtx.fillStyle = value;
    colorNormCtx.fillRect(0, 0, 1, 1);
    const data = colorNormCtx.getImageData(0, 0, 1, 1).data;
    const alpha = Math.round((data[3] / 255) * 1000) / 1000;
    return alpha >= 1 ? `rgb(${data[0]}, ${data[1]}, ${data[2]})` : `rgba(${data[0]}, ${data[1]}, ${data[2]}, ${alpha})`;
  } catch {
    return "rgb(128, 128, 128)";
  }
}

function sanitizeCssTextForHtml2Canvas(cssText) {
  if (typeof cssText !== "string" || !UNSUPPORTED_H2C_COLOR_RE.test(cssText)) return cssText;
  let out = "";
  let i = 0;
  const len = cssText.length;
  while (i < len) {
    const slice = cssText.slice(i);
    const match = /\b(?:oklch|oklab|lch|lab|color-mix|light-dark|color)\s*\(/i.exec(slice);
    if (!match) {
      out += slice;
      break;
    }
    out += slice.slice(0, match.index);
    const fnStart = i + match.index;
    let cursor = fnStart + match[0].length;
    let depth = 1;
    while (cursor < len && depth > 0) {
      const ch = cssText[cursor];
      if (ch === "(") depth += 1;
      else if (ch === ")") depth -= 1;
      cursor += 1;
    }
    const rawFn = cssText.slice(fnStart, cursor);
    out += normalizeCssColorToRgba(rawFn) || "rgba(0, 0, 0, 0)";
    i = cursor;
  }
  return out;
}

function sanitizeClonedDocumentForHtml2Canvas(clonedDoc) {
  if (!clonedDoc) return;
  try {
    const styles = clonedDoc.querySelectorAll("style");
    for (const styleEl of styles) {
      if (styleEl.textContent && UNSUPPORTED_H2C_COLOR_RE.test(styleEl.textContent)) {
        styleEl.textContent = sanitizeCssTextForHtml2Canvas(styleEl.textContent);
      }
    }
    const styledEls = clonedDoc.querySelectorAll("[style]");
    for (const node of styledEls) {
      const raw = node.getAttribute("style");
      if (raw && UNSUPPORTED_H2C_COLOR_RE.test(raw)) {
        node.setAttribute("style", sanitizeCssTextForHtml2Canvas(raw));
      }
    }
  } catch {
  }
}

function resolvePageBackgroundColor() {
  try {
    const bodyBg = window.getComputedStyle(document.body)?.backgroundColor;
    if (bodyBg && bodyBg !== "rgba(0, 0, 0, 0)" && bodyBg !== "transparent") {
      return UNSUPPORTED_H2C_COLOR_RE.test(bodyBg) ? normalizeCssColorToRgba(bodyBg) : bodyBg;
    }
    const docBg = window.getComputedStyle(document.documentElement)?.backgroundColor;
    if (docBg && docBg !== "rgba(0, 0, 0, 0)" && docBg !== "transparent") {
      return UNSUPPORTED_H2C_COLOR_RE.test(docBg) ? normalizeCssColorToRgba(docBg) : docBg;
    }
  } catch {
  }
  return "#ffffff";
}

function runRenderTask(renderTask, timeoutMs) {
  if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
    return raceWithTimeout(renderTask, timeoutMs);
  }
  return Promise.resolve(renderTask)
    .then((value) => ({ status: "ok", value }))
    .catch((error) => ({ status: "error", value: null, error }));
}

function resolveUnstuckLayoutPosition(el) {
  let left = 0;
  let top = 0;
  let cur = el;
  let guard = 0;
  while (cur && guard < 40) {
    left += Number(cur.offsetLeft) || 0;
    top += Number(cur.offsetTop) || 0;
    cur = cur.offsetParent;
    guard += 1;
  }
  return { left, top };
}

function resolveHtml2CanvasTargetRect(elOrElements, rawRect, scrollX = 0, scrollY = 0) {
  if (!rawRect) return null;
  const primary = Array.isArray(elOrElements) ? elOrElements[0] : elOrElements;
  if (!primary || typeof globalThis.window === "undefined" || typeof window.getComputedStyle !== "function") {
    return { left: rawRect.left, top: rawRect.top, width: rawRect.width, height: rawRect.height, scrollX, scrollY };
  }
  let cur = primary;
  let guard = 0;
  while (cur && cur !== document.documentElement && guard < 25) {
    let pos = "";
    try {
      pos = window.getComputedStyle(cur)?.position || "";
    } catch {
      pos = "";
    }
    if (pos === "fixed") {
      return { left: rawRect.left, top: rawRect.top, width: rawRect.width, height: rawRect.height, scrollX: 0, scrollY: 0 };
    }
    if (pos === "sticky") {
      const unstuck = resolveUnstuckLayoutPosition(primary);
      return {
        left: unstuck.left,
        top: unstuck.top,
        width: rawRect.width,
        height: rawRect.height,
        scrollX: 0,
        scrollY: 0,
      };
    }
    cur = cur.parentElement;
    guard += 1;
  }
  return { left: rawRect.left, top: rawRect.top, width: rawRect.width, height: rawRect.height, scrollX, scrollY };
}

async function cropNativeImageToViewportRect(dataUrl, clipRect, viewport, preset) {
  if (!dataUrl || typeof globalThis.document === "undefined") return null;
  const img = await loadImageElement(dataUrl);
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (natW <= 0 || natH <= 0) return null;

  const vw = Math.max(1, Number(viewport?.width) || natW);
  const vh = Math.max(1, Number(viewport?.height) || natH);
  const scaleX = natW / vw;
  const scaleY = natH / vh;
  const sx = Math.max(0, Math.min(natW - 1, Math.floor(clipRect.x * scaleX)));
  const sy = Math.max(0, Math.min(natH - 1, Math.floor(clipRect.y * scaleY)));
  const sw = Math.max(1, Math.min(natW - sx, Math.ceil(clipRect.width * scaleX)));
  const sh = Math.max(1, Math.min(natH - sy, Math.ceil(clipRect.height * scaleY)));

  const downscale = shrinkScale(sw, sh, preset.maxEdge);
  const dw = Math.max(1, Math.round(sw * downscale));
  const dh = Math.max(1, Math.round(sh * downscale));

  const canvas = document.createElement("canvas");
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
  const croppedUrl = canvas.toDataURL("image/jpeg", preset.quality);
  const thumbUrl = await shrinkShot(croppedUrl, SHOT_THUMB_EDGE, 0.78);
  return { dataUrl: croppedUrl, thumbUrl };
}

async function renderDataUrlToCanvas(dataUrl, maxEdge = 0) {
  if (!dataUrl || typeof globalThis.document === "undefined") return null;
  const img = await loadImageElement(dataUrl);
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (natW <= 0 || natH <= 0) return null;
  const scale = maxEdge > 0 ? shrinkScale(natW, natH, maxEdge) : 1;
  const w = Math.max(1, Math.round(natW * scale));
  const h = Math.max(1, Math.round(natH * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  return canvas;
}

async function captureElementCrop(elOrElements, options = {}) {
  if (!elOrElements || typeof globalThis.window === "undefined" || typeof globalThis.document === "undefined") return null;
  const preset = capturePresetOf(options.preset || "balanced");
  const apiBase = options.apiBase || "";
  const padding = Number.isFinite(options.padding) ? options.padding : 72;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 12000;

  const rawRect = computeElementGroupRect(elOrElements);
  if (!rawRect) return null;

  const docEl = document.documentElement;
  const body = document.body;
  const rawScrollX = window.scrollX || 0;
  const rawScrollY = window.scrollY || 0;
  const adjusted = resolveHtml2CanvasTargetRect(elOrElements, rawRect, rawScrollX, rawScrollY);
  const viewport = {
    width: window.innerWidth || 1280,
    height: window.innerHeight || 800,
    scrollX: adjusted.scrollX,
    scrollY: adjusted.scrollY,
    docWidth: Math.max(window.innerWidth || 0, docEl?.scrollWidth || 0, body?.scrollWidth || 0),
    docHeight: Math.max(window.innerHeight || 0, docEl?.scrollHeight || 0, body?.scrollHeight || 0),
  };

  const bounds = computeCropBounds(
    {
      left: adjusted.left,
      top: adjusted.top,
      width: adjusted.width,
      height: adjusted.height,
    },
    viewport,
    {
      padding,
      matchBaseline: options.matchBaseline,
    }
  );
  if (!bounds) return null;

  // Always preserve real viewport-relative rect for native webview.capturePage() cropping
  bounds.viewportRect = {
    x: Math.round(rawRect.left),
    y: Math.round(rawRect.top),
    w: Math.max(1, Math.round(rawRect.width)),
    h: Math.max(1, Math.round(rawRect.height)),
    padding: bounds.padding,
  };

  // Tier 1 / Tier 2: Native capture via Electron bridge, CDP, or active Screen Capture
  const intersectsViewport =
    rawRect.right > 0 &&
    rawRect.left < viewport.width &&
    rawRect.bottom > 0 &&
    rawRect.top < viewport.height;

  if (intersectsViewport && !options.forceHtml2Canvas) {
    const baseClip =
      options.matchBaseline &&
      Number.isFinite(options.matchBaseline.offsetX) &&
      Number.isFinite(options.matchBaseline.offsetY) &&
      Number.isFinite(options.matchBaseline.width) &&
      Number.isFinite(options.matchBaseline.height)
        ? {
            x: rawRect.left - options.matchBaseline.offsetX,
            y: rawRect.top - options.matchBaseline.offsetY,
            width: options.matchBaseline.width,
            height: options.matchBaseline.height,
          }
        : {
            x: rawRect.left - bounds.padding,
            y: rawRect.top - bounds.padding,
            width: rawRect.width + bounds.padding * 2,
            height: rawRect.height + bounds.padding * 2,
          };

    const nativeClip = clampViewportClipRect(baseClip, {
      width: viewport.width,
      height: viewport.height,
    });

    if (nativeClip) {
      const nativeBudget = timeoutMs > 0 ? Math.min(timeoutMs, 2200) : 2200;
      const native = await captureNativeFrame({
        rect: nativeClip,
        viewport: {
          width: viewport.width,
          height: viewport.height,
          dpr: Math.min(preset.scale, window.devicePixelRatio || 1.5),
        },
        quality: preset.quality,
        timeoutMs: nativeBudget,
      });
      if (native && native.dataUrl) {
        try {
          let dataUrl = "";
          let thumbUrl = "";
          if (native.clipped) {
            dataUrl = await shrinkShot(native.dataUrl, preset.maxEdge, preset.quality);
            thumbUrl = await shrinkShot(dataUrl, SHOT_THUMB_EDGE, 0.78);
          } else {
            const cropped = await cropNativeImageToViewportRect(
              native.dataUrl,
              nativeClip,
              viewport,
              preset
            );
            if (cropped) {
              dataUrl = cropped.dataUrl;
              thumbUrl = cropped.thumbUrl;
            }
          }
          if (dataUrl) {
            return {
              dataUrl,
              thumbUrl,
              width: nativeClip.width,
              height: nativeClip.height,
              offsetX: Math.max(0, Math.round(rawRect.left - nativeClip.x)),
              offsetY: Math.max(0, Math.round(rawRect.top - nativeClip.y)),
              elWidth: Math.max(1, Math.round(rawRect.width)),
              elHeight: Math.max(1, Math.round(rawRect.height)),
              padding: bounds.padding,
              viewportRect: bounds.viewportRect,
              engine: native.engine,
            };
          }
        } catch {
          // Fall through cleanly to html2canvas fallback
        }
      }
    }
  }

  if (options.nativeOnly) return null;

  // Tier 3: html2canvas fallback (lazy-loaded only when native engines are unavailable)
  const h2c = await loadHtml2Canvas(apiBase);
  if (!h2c) return null;

  const resolvedBg = resolvePageBackgroundColor();
  const rootTarget = docEl || body;

  const renderTask = h2c(rootTarget, {
    x: bounds.cropX,
    y: bounds.cropY,
    width: bounds.cropW,
    height: bounds.cropH,
    windowWidth: viewport.width,
    windowHeight: viewport.height,
    scrollX: 0,
    scrollY: 0,
    scale: Math.min(preset.scale, window.devicePixelRatio || 1.5),
    useCORS: true,
    allowTaint: false,
    logging: false,
    backgroundColor: resolvedBg,
    onclone: sanitizeClonedDocumentForHtml2Canvas,
    ignoreElements: (node) => isOverlayNode(node),
  });

  const outcome = await runRenderTask(renderTask, timeoutMs);
  if (outcome.status !== "ok" || !outcome.value) return null;

  try {
    const canvas = outcome.value;
    const raw = canvas.toDataURL("image/jpeg", preset.quality);
    const dataUrl = await shrinkShot(raw, preset.maxEdge, preset.quality);
    const thumbUrl = await shrinkShot(dataUrl, SHOT_THUMB_EDGE, 0.78);
    return {
      dataUrl,
      thumbUrl,
      width: bounds.cropW,
      height: bounds.cropH,
      offsetX: bounds.offsetX,
      offsetY: bounds.offsetY,
      elWidth: bounds.elWidth,
      elHeight: bounds.elHeight,
      padding: bounds.padding,
      viewportRect: bounds.viewportRect,
      engine: "html2canvas",
    };
  } catch {
    return null;
  }
}

function isDrawAnnotation(pin) {
  if (!pin || typeof pin !== "object") return false;
  return pin.kind === "draw" || pin.selector === "canvas:drawing" || pin.tag === "canvas";
}

function resolveViewportShotForPins(pins, { shotsEnabled = true, explicitViewportShot = null } = {}) {
  if (!shotsEnabled || !Array.isArray(pins) || pins.length === 0) return null;
  let hasDraw = false;
  let latestDrawShot = null;
  for (let i = pins.length - 1; i >= 0; i -= 1) {
    const pin = pins[i];
    if (!isDrawAnnotation(pin)) continue;
    hasDraw = true;
    const candidate =
      typeof pin.screenshot === "string" && pin.screenshot !== ""
        ? pin.screenshot
        : typeof pin.shot === "string" && pin.shot !== ""
          ? pin.shot
          : null;
    if (candidate) {
      latestDrawShot = candidate;
      break;
    }
  }
  if (!hasDraw) return null;
  if (typeof explicitViewportShot === "string" && explicitViewportShot !== "") {
    return explicitViewportShot;
  }
  return latestDrawShot;
}

async function captureViewportShot(options = {}) {
  if (typeof globalThis.window === "undefined" || typeof globalThis.document === "undefined") return null;
  const preset = capturePresetOf(options.preset || "balanced");
  const apiBase = options.apiBase || "";
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 12000;

  const width = window.innerWidth;
  const height = window.innerHeight;
  const scrollX = window.scrollX || 0;
  const scrollY = window.scrollY || 0;
  if (width <= 0 || height <= 0) return null;

  if (!options.forceHtml2Canvas) {
    const native = await captureNativeFrame({
      rect: null,
      viewport: {
        width,
        height,
        dpr: Math.min(preset.scale, window.devicePixelRatio || 1.5),
      },
      quality: preset.quality,
      timeoutMs: Math.min(timeoutMs, 5000),
    });
    if (native && native.dataUrl) {
      try {
        let raw = native.dataUrl;
        if (Array.isArray(options.redactions) && options.redactions.length > 0) {
          const canvas = await renderDataUrlToCanvas(native.dataUrl, preset.maxEdge);
          const paintRedactions = resolveRedactionPainter(options);
          if (canvas && paintRedactions) {
            paintRedactions(canvas, options.redactions, canvas.width / width);
            raw = canvas.toDataURL("image/jpeg", preset.quality);
          }
        }
        const dataUrl = await shrinkShot(raw, preset.maxEdge, preset.quality);
        const thumbUrl = await shrinkShot(dataUrl, SHOT_THUMB_EDGE, 0.78);
        return { dataUrl, thumbUrl, width, height, engine: native.engine };
      } catch {
        // Fall through to html2canvas
      }
    }
  }

  const h2c = await loadHtml2Canvas(apiBase);
  if (!h2c) return null;

  const rootTarget = document.documentElement || document.body;
  const renderTask = h2c(rootTarget, {
    x: scrollX,
    y: scrollY,
    width,
    height,
    windowWidth: width,
    windowHeight: height,
    scrollX: 0,
    scrollY: 0,
    scale: Math.min(preset.scale, window.devicePixelRatio || 1.5),
    useCORS: true,
    allowTaint: false,
    logging: false,
    backgroundColor: resolvePageBackgroundColor(),
    onclone: sanitizeClonedDocumentForHtml2Canvas,
    ignoreElements: (node) => isOverlayNode(node),
  });

  const outcome = await runRenderTask(renderTask, timeoutMs);
  if (outcome.status !== "ok" || !outcome.value) return null;

  try {
    const canvas = outcome.value;
    if (Array.isArray(options.redactions) && options.redactions.length > 0 && width > 0) {
      const paintRedactions = resolveRedactionPainter(options);
      if (paintRedactions) paintRedactions(canvas, options.redactions, canvas.width / width);
    }
    const raw = canvas.toDataURL("image/jpeg", preset.quality);
    const dataUrl = await shrinkShot(raw, preset.maxEdge, preset.quality);
    const thumbUrl = await shrinkShot(dataUrl, SHOT_THUMB_EDGE, 0.78);
    return { dataUrl, thumbUrl, width, height, engine: "html2canvas" };
  } catch {
    return null;
  }
}

async function captureViewportWithSketch(sketchDataUrl, options = {}) {
  if (typeof globalThis.window === "undefined" || typeof globalThis.document === "undefined") return null;
  const preset = capturePresetOf(options.preset || "balanced");
  const apiBase = options.apiBase || "";
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 12000;

  const width = window.innerWidth;
  const height = window.innerHeight;
  const scrollX = window.scrollX || 0;
  const scrollY = window.scrollY || 0;
  if (width <= 0 || height <= 0) return null;

  const compositeSketchAndExport = async (canvas, engine) => {
    if (Array.isArray(options.redactions) && options.redactions.length > 0 && width > 0) {
      const paintRedactions = resolveRedactionPainter(options);
      if (paintRedactions) paintRedactions(canvas, options.redactions, canvas.width / width);
    }
    if (typeof sketchDataUrl === "string" && sketchDataUrl !== "") {
      const sketch = await loadImageElement(sketchDataUrl);
      const sketchWidth = sketch.naturalWidth || sketch.width;
      const sketchHeight = sketch.naturalHeight || sketch.height;
      if (sketchWidth > 0 && sketchHeight > 0) {
        const dscale = canvas.width / sketchWidth;
        canvas.getContext("2d").drawImage(sketch, 0, 0, sketchWidth * dscale, sketchHeight * dscale);
      }
    }
    const raw = canvas.toDataURL("image/jpeg", preset.quality);
    const dataUrl = await shrinkShot(raw, preset.maxEdge, preset.quality);
    const thumbUrl = await shrinkShot(dataUrl, SHOT_THUMB_EDGE, 0.78);
    return { dataUrl, thumbUrl, width, height, engine };
  };

  if (!options.forceHtml2Canvas) {
    const native = await captureNativeFrame({
      rect: null,
      viewport: {
        width,
        height,
        dpr: Math.min(preset.scale, window.devicePixelRatio || 1.5),
      },
      quality: preset.quality,
      timeoutMs: timeoutMs > 0 ? Math.min(timeoutMs, 2500) : 2500,
    });
    if (native && native.dataUrl) {
      try {
        const canvas = await renderDataUrlToCanvas(native.dataUrl, preset.maxEdge);
        if (canvas) {
          return await compositeSketchAndExport(canvas, native.engine);
        }
      } catch {
        // Fall through to html2canvas
      }
    }
  }

  const h2c = await loadHtml2Canvas(apiBase);
  if (!h2c) return null;

  const rootTarget = document.documentElement || document.body;
  const renderTask = h2c(rootTarget, {
    x: scrollX,
    y: scrollY,
    width,
    height,
    windowWidth: width,
    windowHeight: height,
    scrollX: 0,
    scrollY: 0,
    scale: Math.min(preset.scale, window.devicePixelRatio || 1.5),
    useCORS: true,
    allowTaint: false,
    logging: false,
    backgroundColor: resolvePageBackgroundColor(),
    onclone: sanitizeClonedDocumentForHtml2Canvas,
    ignoreElements: (node) => isOverlayNode(node),
  });

  const outcome = await runRenderTask(renderTask, timeoutMs);
  if (outcome.status !== "ok" || !outcome.value) return null;

  try {
    return await compositeSketchAndExport(outcome.value, "html2canvas");
  } catch {
    return null;
  }
}

async function captureViewportBackdrop(options = {}) {
  if (typeof globalThis.window === "undefined" || typeof globalThis.document === "undefined") return null;
  const apiBase = options.apiBase || "";
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 2500;

  const width = window.innerWidth;
  const height = window.innerHeight;
  const scrollX = window.scrollX || 0;
  const scrollY = window.scrollY || 0;
  if (width <= 0 || height <= 0) return null;

  const targetScale = Number.isFinite(options.scale) ? options.scale : 0.35;

  if (!options.forceHtml2Canvas) {
    const native = await captureNativeFrame({
      rect: null,
      viewport: { width, height, dpr: 1 },
      quality: 0.78,
      timeoutMs: timeoutMs > 0 ? Math.min(timeoutMs, 1800) : 1800,
    });
    if (native && native.dataUrl) {
      try {
        const img = await loadImageElement(native.dataUrl);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(width * targetScale));
        canvas.height = Math.max(1, Math.round(height * targetScale));
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          return {
            canvas,
            scrollX,
            scrollY,
            width,
            height,
            scale: canvas.width / width,
            engine: native.engine,
          };
        }
      } catch {
        // Fall through to html2canvas
      }
    }
  }

  const h2c = await loadHtml2Canvas(apiBase);
  if (!h2c) return null;

  const resolvedBg = (() => {
    try {
      const bodyBg = window.getComputedStyle(document.body)?.backgroundColor;
      if (bodyBg && bodyBg !== "rgba(0, 0, 0, 0)" && bodyBg !== "transparent") return bodyBg;
      const docBg = window.getComputedStyle(document.documentElement)?.backgroundColor;
      if (docBg && docBg !== "rgba(0, 0, 0, 0)" && docBg !== "transparent") return docBg;
    } catch {
    }
    return "#ffffff";
  })();

  const renderTask = h2c(document.body, {
    x: scrollX,
    y: scrollY,
    width,
    height,
    windowWidth: width,
    windowHeight: height,
    scrollX: 0,
    scrollY: 0,
    scale: targetScale,
    useCORS: true,
    allowTaint: false,
    logging: false,
    backgroundColor: resolvedBg,
    ignoreElements: (node) => isOverlayNode(node),
  });

  const outcome = await raceWithTimeout(renderTask, timeoutMs);
  if (outcome.status !== "ok" || !outcome.value) return null;
  const canvas = outcome.value;
  return {
    canvas,
    scrollX,
    scrollY,
    width,
    height,
    scale: canvas.width / width,
    engine: "html2canvas",
  };
}

function pickPointAt(x, y, doc = globalThis.document) {
  if (!doc || typeof doc.elementsFromPoint !== "function") return null;
  const list = doc.elementsFromPoint(x, y);
  for (const el of list) {
    if (!el || el === doc.documentElement || el === doc.body) continue;
    if (isOverlayNode(el)) continue;
    return el;
  }
  return null;
}

  exports.capturePresetOf = capturePresetOf;
  exports.shrinkScale = shrinkScale;
  exports.bufferToBase64 = bufferToBase64;
  exports.pasteWorkerSource = pasteWorkerSource;
  exports.raceWithTimeout = raceWithTimeout;
  exports.loadImageElement = loadImageElement;
  exports.shrinkShot = shrinkShot;
  exports.decodePastedImage = decodePastedImage;
  exports.releasePinShots = releasePinShots;
  exports.loadHtml2Canvas = loadHtml2Canvas;
  exports.computeElementGroupRect = computeElementGroupRect;
  exports.computeCropBounds = computeCropBounds;
  exports.normalizeCssColorToRgba = normalizeCssColorToRgba;
  exports.sanitizeCssTextForHtml2Canvas = sanitizeCssTextForHtml2Canvas;
  exports.resolveHtml2CanvasTargetRect = resolveHtml2CanvasTargetRect;
  exports.captureElementCrop = captureElementCrop;
  exports.isDrawAnnotation = isDrawAnnotation;
  exports.resolveViewportShotForPins = resolveViewportShotForPins;
  exports.captureViewportShot = captureViewportShot;
  exports.captureViewportWithSketch = captureViewportWithSketch;
  exports.captureViewportBackdrop = captureViewportBackdrop;
  exports.pickPointAt = pickPointAt;
  exports.CAPTURE_PRESETS = CAPTURE_PRESETS;
  exports.SHOT_THUMB_EDGE = SHOT_THUMB_EDGE;
  };

  __mods["core/repro-meta.js"] = function(__req, exports) {
// SPDX-License-Identifier: MIT
// Lightweight micro-repro constants and media cleanup helpers shared by core overlay UI
// without statically pulling the full 48 KB repro recorder into the initial bundle.

const MIN_REPRO_MS = 3000;
const MAX_REPRO_MS = 8000;
const DEFAULT_REPRO_MS = 5000;
const REPRO_DURATION_PRESETS = Object.freeze([3000, 5000, 8000]);
const MAX_REPRO_EVENTS = 120;
const MAX_REPRO_KEYFRAMES = 6;
const MAX_CLIP_BYTES = 1_200_000;

function clampReproDuration(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n)) return DEFAULT_REPRO_MS;
  return Math.max(MIN_REPRO_MS, Math.min(MAX_REPRO_MS, Math.round(n)));
}

function releaseReproMedia(item) {
  if (typeof URL === "undefined" || typeof URL.revokeObjectURL !== "function") return;
  const list = Array.isArray(item) ? item : [item];
  for (const entry of list) {
    const repro = entry?.repro || entry;
    const blobUrl = repro?.clip?.blobUrl;
    if (typeof blobUrl === "string" && blobUrl.startsWith("blob:")) {
      try {
        URL.revokeObjectURL(blobUrl);
      } catch {
        // Ignore blob URL revoke errors
      }
    }
  }
}

function supportsTabVideoCapture() {
  return (
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices) &&
    typeof navigator.mediaDevices.getDisplayMedia === "function" &&
    typeof globalThis.MediaRecorder !== "undefined"
  );
}

  exports.clampReproDuration = clampReproDuration;
  exports.releaseReproMedia = releaseReproMedia;
  exports.supportsTabVideoCapture = supportsTabVideoCapture;
  exports.MIN_REPRO_MS = MIN_REPRO_MS;
  exports.MAX_REPRO_MS = MAX_REPRO_MS;
  exports.DEFAULT_REPRO_MS = DEFAULT_REPRO_MS;
  exports.REPRO_DURATION_PRESETS = REPRO_DURATION_PRESETS;
  exports.MAX_REPRO_EVENTS = MAX_REPRO_EVENTS;
  exports.MAX_REPRO_KEYFRAMES = MAX_REPRO_KEYFRAMES;
  exports.MAX_CLIP_BYTES = MAX_CLIP_BYTES;
  };

  __mods["core/baseline-diff.js"] = function(__req, exports) {
const BASELINE_DB_NAME = "dsh-redline-baselines";
const BASELINE_STORE_NAME = "snapshots";
const BASELINE_LS_KEY = "rl:baselines:v1";
const BASELINE_MAX_PER_PAGE = 12;
const BASELINE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function pageKeyOf(urlLike) {
  const raw = typeof urlLike === "string" ? urlLike.trim() : "";
  if (!raw) return "/";
  try {
    const parsed = new URL(raw, "http://localhost");
    const pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    return `${parsed.origin}${pathname}`;
  } catch {
    const clean = raw.split("#")[0].split("?")[0].replace(/\/+$/, "");
    return clean || "/";
  }
}

function clampSplitRatio(ratio) {
  const num = Number(ratio);
  if (!Number.isFinite(num)) return 0.5;
  return Math.max(0, Math.min(1, num));
}

function clampOnionOpacity(opacity) {
  const num = Number(opacity);
  if (!Number.isFinite(num)) return 0.55;
  return Math.max(0, Math.min(1, num));
}

function computeDiffStageRect(liveRect, baseline, viewport = { width: 1280, height: 800 }) {
  const vw = Math.max(320, Number(viewport?.width) || 1280);
  const vh = Math.max(240, Number(viewport?.height) || 800);
  const lr = liveRect || { left: 40, top: 80, width: 200, height: 80 };
  const baseW = Number(baseline?.width) > 0 ? Number(baseline.width) : Math.max(24, Math.ceil(lr.width));
  const baseH = Number(baseline?.height) > 0 ? Number(baseline.height) : Math.max(24, Math.ceil(lr.height));
  const offsetX = Number.isFinite(baseline?.offsetX) ? Number(baseline.offsetX) : Math.max(0, Math.round((baseW - lr.width) / 2));
  const offsetY = Number.isFinite(baseline?.offsetY) ? Number(baseline.offsetY) : Math.max(0, Math.round((baseH - lr.height) / 2));

  const left = Math.round(lr.left - offsetX);
  const top = Math.round(lr.top - offsetY);
  const width = Math.max(24, Math.round(baseW));
  const height = Math.max(24, Math.round(baseH));

  const prevElW = Number(baseline?.elWidth) > 0 ? Number(baseline.elWidth) : Math.round(lr.width);
  const prevElH = Number(baseline?.elHeight) > 0 ? Number(baseline.elHeight) : Math.round(lr.height);
  const dw = Math.round(lr.width - prevElW);
  const dh = Math.round(lr.height - prevElH);

  const hudHeight = 46;
  const dockClearance = 82;
  const roomAbove = top - 12;
  const roomBelow = vh - dockClearance - (top + height) - 12;
  let hudPlacement = "top";
  if (roomAbove >= hudHeight) {
    hudPlacement = "top";
  } else if (roomBelow >= hudHeight) {
    hudPlacement = "bottom";
  } else {
    hudPlacement = roomAbove >= roomBelow ? "top" : "bottom";
  }

  return {
    left,
    top,
    width,
    height,
    offsetX,
    offsetY,
    elWidth: Math.round(lr.width),
    elHeight: Math.round(lr.height),
    sizeDelta: { dw, dh },
    hudPlacement,
    hudTop:
      hudPlacement === "top"
        ? Math.max(10, top - hudHeight - 10)
        : Math.min(vh - dockClearance - hudHeight, top + height + 10),
    hudCenterX: Math.max(16, Math.min(vw - 16, left + width / 2)),
  };
}

function computePixelDelta(rgbaBefore, rgbaAfter, options = {}) {
  const threshold = Number.isFinite(options.threshold) ? Math.max(1, Number(options.threshold)) : 22;
  const len = Math.min(rgbaBefore?.length || 0, rgbaAfter?.length || 0);
  const totalPixels = Math.floor(len / 4);
  if (totalPixels <= 0) {
    return {
      changedPixels: 0,
      totalPixels: 0,
      changedRatio: 0,
      changedPercent: 0,
      maxDelta: 0,
      diffRgba: new Uint8ClampedArray(0),
    };
  }

  const diffRgba = new Uint8ClampedArray(totalPixels * 4);
  const thresholdSq = threshold * threshold;
  let changedPixels = 0;
  let maxDelta = 0;

  for (let p = 0; p < totalPixels; p += 1) {
    const i = p * 4;
    const dr = rgbaAfter[i] - rgbaBefore[i];
    const dg = rgbaAfter[i + 1] - rgbaBefore[i + 1];
    const db = rgbaAfter[i + 2] - rgbaBefore[i + 2];
    const da = rgbaAfter[i + 3] - rgbaBefore[i + 3];

    // Perceptual luminance-weighted color distance squared + alpha sensitivity
    const distSq = 0.299 * dr * dr + 0.587 * dg * dg + 0.114 * db * db + 0.25 * da * da;
    if (distSq > thresholdSq) {
      changedPixels += 1;
      const dist = Math.sqrt(distSq);
      if (dist > maxDelta) maxDelta = dist;
      const intensity = Math.min(1, (dist - threshold) / 140);
      // Crisp vermilion -> warm amber heat highlight for changed pixels
      diffRgba[i] = Math.round(225 + 26 * intensity);
      diffRgba[i + 1] = Math.round(29 + 162 * intensity);
      diffRgba[i + 2] = Math.round(46 - 10 * intensity);
      diffRgba[i + 3] = Math.round(215 + 40 * intensity);
    } else {
      // Dimmed desaturated after-pixel silhouette so changed regions pop immediately
      const luma = Math.round(0.299 * rgbaAfter[i] + 0.587 * rgbaAfter[i + 1] + 0.114 * rgbaAfter[i + 2]);
      const muted = Math.round(14 + luma * 0.22);
      diffRgba[i] = muted;
      diffRgba[i + 1] = muted + 3;
      diffRgba[i + 2] = muted + 8;
      diffRgba[i + 3] = 228;
    }
  }

  const changedRatio = changedPixels / totalPixels;
  return {
    changedPixels,
    totalPixels,
    changedRatio,
    changedPercent: Math.round(changedRatio * 1000) / 10,
    maxDelta: Math.round(maxDelta * 10) / 10,
    diffRgba,
  };
}

function createBaselineRecord(input = {}) {
  const now = Number.isFinite(input.capturedAt) ? Number(input.capturedAt) : Date.now();
  const id = typeof input.id === "string" && input.id ? input.id : `base_${now}_${Math.random().toString(36).slice(2, 7)}`;
  return {
    id,
    pinId: typeof input.pinId === "string" ? input.pinId : "",
    pinIndex: Number.isFinite(input.pinIndex) ? Number(input.pinIndex) : null,
    pageKey: pageKeyOf(input.pageKey || input.pageUrl || ""),
    selector: typeof input.selector === "string" ? input.selector : "",
    label: typeof input.label === "string" ? input.label : "",
    component: typeof input.component === "string" ? input.component : "",
    source: input.source && typeof input.source === "object" ? input.source : null,
    comment: typeof input.comment === "string" ? input.comment : "",
    dataUrl: typeof input.dataUrl === "string" ? input.dataUrl : "",
    thumbUrl: typeof input.thumbUrl === "string" ? input.thumbUrl : "",
    width: Number(input.width) || 0,
    height: Number(input.height) || 0,
    offsetX: Number.isFinite(input.offsetX) ? Number(input.offsetX) : 28,
    offsetY: Number.isFinite(input.offsetY) ? Number(input.offsetY) : 28,
    elWidth: Number(input.elWidth) || 0,
    elHeight: Number(input.elHeight) || 0,
    capturedAt: now,
    viewport: input.viewport && typeof input.viewport === "object" ? input.viewport : null,
  };
}

function pruneBaselines(list, options = {}) {
  const maxPerPage = Number.isFinite(options.maxPerPage) ? Math.max(1, Number(options.maxPerPage)) : BASELINE_MAX_PER_PAGE;
  const maxAgeMs = Number.isFinite(options.maxAgeMs) ? Math.max(1000, Number(options.maxAgeMs)) : BASELINE_MAX_AGE_MS;
  const now = Number.isFinite(options.now) ? Number(options.now) : Date.now();
  if (!Array.isArray(list) || !list.length) return [];

  const valid = list
    .filter((item) => item && typeof item.id === "string" && typeof item.dataUrl === "string" && item.dataUrl)
    .filter((item) => now - (Number(item.capturedAt) || 0) <= maxAgeMs)
    .sort((a, b) => (Number(b.capturedAt) || 0) - (Number(a.capturedAt) || 0));

  const perPageCount = new Map();
  const kept = [];
  for (const item of valid) {
    const key = pageKeyOf(item.pageKey || "/");
    const count = perPageCount.get(key) || 0;
    if (count >= maxPerPage) continue;
    perPageCount.set(key, count + 1);
    kept.push(item);
  }
  return kept;
}

function findBaselineForPin(baselines, pin) {
  if (!Array.isArray(baselines) || !baselines.length || !pin) return null;
  if (pin.id) {
    const byPin = baselines.find((b) => b.pinId === pin.id);
    if (byPin) return byPin;
  }
  if (pin.selector) {
    const bySel = baselines.find((b) => b.selector === pin.selector);
    if (bySel) return bySel;
  }
  return null;
}

function openBaselineDb() {
  if (typeof globalThis.indexedDB === "undefined" || !globalThis.indexedDB) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = globalThis.indexedDB.open(BASELINE_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(BASELINE_STORE_NAME)) {
          const store = db.createObjectStore(BASELINE_STORE_NAME, { keyPath: "id" });
          store.createIndex("by_pageKey", "pageKey", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbReq(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB request failed"));
  });
}

function createLocalStorageAdapter(storage) {
  return {
    async getAll() {
      try {
        const raw = storage.getItem(BASELINE_LS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    },
    async putAll(records) {
      const trimmed = pruneBaselines(records, { maxPerPage: 6 });
      try {
        storage.setItem(BASELINE_LS_KEY, JSON.stringify(trimmed));
      } catch {
        // Storage quota full: keep only 2 most recent
        try {
          storage.setItem(BASELINE_LS_KEY, JSON.stringify(trimmed.slice(0, 2)));
        } catch {
        }
      }
    },
  };
}

function createMemoryAdapter() {
  let rows = [];
  return {
    async getAll() {
      return [...rows];
    },
    async putAll(records) {
      rows = [...records];
    },
  };
}

function createBaselineStore(options = {}) {
  const maxPerPage = Number.isFinite(options.maxPerPage) ? Number(options.maxPerPage) : BASELINE_MAX_PER_PAGE;
  const maxAgeMs = Number.isFinite(options.maxAgeMs) ? Number(options.maxAgeMs) : BASELINE_MAX_AGE_MS;
  const customAdapter = options.adapter || null;

  let dbPromise = null;
  let fallbackAdapter = null;

  function getFallback() {
    if (fallbackAdapter) return fallbackAdapter;
    if (customAdapter) {
      fallbackAdapter = customAdapter;
      return fallbackAdapter;
    }
    try {
      if (typeof globalThis.localStorage !== "undefined" && globalThis.localStorage) {
        fallbackAdapter = createLocalStorageAdapter(globalThis.localStorage);
        return fallbackAdapter;
      }
    } catch {
    }
    fallbackAdapter = createMemoryAdapter();
    return fallbackAdapter;
  }

  async function getDb() {
    if (customAdapter) return null;
    if (!dbPromise) dbPromise = openBaselineDb();
    return dbPromise;
  }

  async function readAll() {
    const db = await getDb();
    if (db) {
      try {
        const tx = db.transaction(BASELINE_STORE_NAME, "readonly");
        const all = await idbReq(tx.objectStore(BASELINE_STORE_NAME).getAll());
        return Array.isArray(all) ? all : [];
      } catch {
        // Fall through to fallback adapter
      }
    }
    return getFallback().getAll();
  }

  async function writeAll(records) {
    const pruned = pruneBaselines(records, { maxPerPage, maxAgeMs });
    const db = await getDb();
    if (db) {
      try {
        const tx = db.transaction(BASELINE_STORE_NAME, "readwrite");
        const store = tx.objectStore(BASELINE_STORE_NAME);
        await idbReq(store.clear());
        for (const rec of pruned) {
          store.put(rec);
        }
        await new Promise((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || new Error("IDB commit failed"));
          tx.onabort = () => reject(tx.error || new Error("IDB abort"));
        });
        return pruned;
      } catch {
        // Fall through to fallback adapter
      }
    }
    await getFallback().putAll(pruned);
    return pruned;
  }

  return {
    async listForPage(urlOrKey) {
      const key = pageKeyOf(urlOrKey);
      const all = pruneBaselines(await readAll(), { maxPerPage, maxAgeMs });
      return all.filter((r) => pageKeyOf(r.pageKey) === key);
    },

    async save(input) {
      const record = createBaselineRecord(input);
      if (!record.dataUrl) return null;
      const existing = await readAll();
      // Replace prior baseline for the exact same pinId or same pageKey+selector so we don't duplicate clutter
      const filtered = existing.filter(
        (r) =>
          r.id !== record.id &&
          !(record.pinId && r.pinId === record.pinId) &&
          !(record.selector && pageKeyOf(r.pageKey) === record.pageKey && r.selector === record.selector)
      );
      filtered.unshift(record);
      const saved = await writeAll(filtered);
      return saved.find((r) => r.id === record.id) || record;
    },

    async remove(id) {
      if (!id) return false;
      const existing = await readAll();
      const next = existing.filter((r) => r.id !== id && r.pinId !== id);
      if (next.length === existing.length) return false;
      await writeAll(next);
      return true;
    },

    async clearPage(urlOrKey) {
      const key = pageKeyOf(urlOrKey);
      const existing = await readAll();
      const next = existing.filter((r) => pageKeyOf(r.pageKey) !== key);
      await writeAll(next);
      return true;
    },
  };
}

  exports.pageKeyOf = pageKeyOf;
  exports.clampSplitRatio = clampSplitRatio;
  exports.clampOnionOpacity = clampOnionOpacity;
  exports.computeDiffStageRect = computeDiffStageRect;
  exports.computePixelDelta = computePixelDelta;
  exports.createBaselineRecord = createBaselineRecord;
  exports.pruneBaselines = pruneBaselines;
  exports.findBaselineForPin = findBaselineForPin;
  exports.createBaselineStore = createBaselineStore;
  exports.BASELINE_DB_NAME = BASELINE_DB_NAME;
  exports.BASELINE_STORE_NAME = BASELINE_STORE_NAME;
  exports.BASELINE_LS_KEY = BASELINE_LS_KEY;
  exports.BASELINE_MAX_PER_PAGE = BASELINE_MAX_PER_PAGE;
  exports.BASELINE_MAX_AGE_MS = BASELINE_MAX_AGE_MS;
  };

  __mods["core/reference-overlay.js"] = function(__req, exports) {
const { pageKeyOf } = __req("core/baseline-diff.js");

const REF_LAYER_ID = "dsh-redline-ref-layer";
const REF_BLEND_MODES = Object.freeze(["normal", "difference", "multiply"]);
const REF_SCALE_PRESETS = Object.freeze([
  { id: "0.5", label: "@2x", scale: 0.5 },
  { id: "1", label: "1×", scale: 1 },
  { id: "1.5", label: "1.5×", scale: 1.5 },
]);

const MIN_REF_SCALE = 0.1;
const MAX_REF_SCALE = 3;
const DEFAULT_REF_OPACITY = 0.5;
const DEFAULT_REF_SCALE = 1;
const MAX_REF_IMAGE_DIM = 2400;

const DB_NAME = "dsh-redline-references";
const DB_VERSION = 1;
const STORE_NAME = "references";

function clampRefOpacity(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_REF_OPACITY;
  return Math.max(0, Math.min(1, Math.round(num * 100) / 100));
}

function clampRefScale(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_REF_SCALE;
  return Math.max(MIN_REF_SCALE, Math.min(MAX_REF_SCALE, Math.round(num * 1000) / 1000));
}

function clampSplitPos(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 50;
  return Math.max(2, Math.min(98, Math.round(num * 10) / 10));
}

function normalizeBlendMode(mode) {
  return REF_BLEND_MODES.includes(mode) ? mode : "normal";
}

function createReferenceState(input = {}) {
  const naturalWidth = Math.max(1, Math.round(Number(input.naturalWidth) || 1));
  const naturalHeight = Math.max(1, Math.round(Number(input.naturalHeight) || 1));
  return {
    id: typeof input.id === "string" && input.id ? input.id : `ref_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    pageKey: typeof input.pageKey === "string" ? input.pageKey : "",
    name: String(input.name || "reference-mockup.png").slice(0, 120),
    dataUrl: typeof input.dataUrl === "string" ? input.dataUrl : "",
    thumbUrl: typeof input.thumbUrl === "string" ? input.thumbUrl : "",
    naturalWidth,
    naturalHeight,
    x: Number.isFinite(Number(input.x)) ? Math.round(Number(input.x)) : 0,
    y: Number.isFinite(Number(input.y)) ? Math.round(Number(input.y)) : 0,
    scale: clampRefScale(input.scale ?? DEFAULT_REF_SCALE),
    opacity: clampRefOpacity(input.opacity ?? DEFAULT_REF_OPACITY),
    locked: Boolean(input.locked),
    visible: input.visible !== false,
    scrollAnchored: input.scrollAnchored !== false,
    blendMode: normalizeBlendMode(input.blendMode),
    splitEnabled: Boolean(input.splitEnabled),
    splitPos: clampSplitPos(input.splitPos ?? 50),
    invert: Boolean(input.invert),
    targetSelector: typeof input.targetSelector === "string" ? input.targetSelector.slice(0, 320) : "",
    createdAt: typeof input.createdAt === "string" ? input.createdAt : new Date().toISOString(),
  };
}

function referenceDisplaySize(ref) {
  if (!ref) return { width: 0, height: 0 };
  const s = clampRefScale(ref.scale);
  return {
    width: Math.max(1, Math.round((Number(ref.naturalWidth) || 1) * s)),
    height: Math.max(1, Math.round((Number(ref.naturalHeight) || 1) * s)),
  };
}

function referenceViewportRect(ref, scroll = { x: 0, y: 0 }) {
  if (!ref) return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
  const { width, height } = referenceDisplaySize(ref);
  const sx = Number(scroll?.x) || 0;
  const sy = Number(scroll?.y) || 0;
  const left = ref.scrollAnchored !== false ? Math.round(ref.x - sx) : Math.round(ref.x);
  const top = ref.scrollAnchored !== false ? Math.round(ref.y - sy) : Math.round(ref.y);
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  };
}

function convertAnchorMode(ref, nextScrollAnchored, scroll = { x: 0, y: 0 }) {
  if (!ref) return ref;
  const cur = ref.scrollAnchored !== false;
  const next = Boolean(nextScrollAnchored);
  if (cur === next) return ref;
  const sx = Number(scroll?.x) || 0;
  const sy = Number(scroll?.y) || 0;
  return {
    ...ref,
    scrollAnchored: next,
    x: next ? Math.round(ref.x + sx) : Math.round(ref.x - sx),
    y: next ? Math.round(ref.y + sy) : Math.round(ref.y - sy),
  };
}

function nudgeReference(ref, dx, dy) {
  if (!ref) return ref;
  return {
    ...ref,
    x: Math.round((Number(ref.x) || 0) + (Number(dx) || 0)),
    y: Math.round((Number(ref.y) || 0) + (Number(dy) || 0)),
  };
}

function alignReferenceToRect(ref, rect, { mode = "match-width", scroll = { x: 0, y: 0 }, selector = "" } = {}) {
  if (!ref || !rect) return ref;
  const sx = ref.scrollAnchored !== false ? Number(scroll?.x) || 0 : 0;
  const sy = ref.scrollAnchored !== false ? Number(scroll?.y) || 0 : 0;
  const targetLeft = Math.round((Number(rect.left) || 0) + sx);
  const targetTop = Math.round((Number(rect.top) || 0) + sy);
  const targetW = Math.max(1, Number(rect.width) || 1);
  const targetH = Math.max(1, Number(rect.height) || 1);
  const natW = Math.max(1, Number(ref.naturalWidth) || 1);
  const natH = Math.max(1, Number(ref.naturalHeight) || 1);

  let nextScale = clampRefScale(ref.scale);
  let nextX = targetLeft;
  let nextY = targetTop;

  if (mode === "match-width" || mode === "fit-width") {
    nextScale = clampRefScale(targetW / natW);
    nextX = targetLeft;
    nextY = targetTop;
  } else if (mode === "center") {
    const dispW = natW * nextScale;
    const dispH = natH * nextScale;
    nextX = Math.round(targetLeft + (targetW - dispW) / 2);
    nextY = Math.round(targetTop + (targetH - dispH) / 2);
  } else if (mode === "contain") {
    nextScale = clampRefScale(Math.min(targetW / natW, targetH / natH));
    const dispW = natW * nextScale;
    const dispH = natH * nextScale;
    nextX = Math.round(targetLeft + (targetW - dispW) / 2);
    nextY = Math.round(targetTop + (targetH - dispH) / 2);
  }

  return {
    ...ref,
    x: nextX,
    y: nextY,
    scale: nextScale,
    targetSelector: selector || ref.targetSelector || "",
  };
}

function computeAlignmentDelta(ref, elementRect, scroll = { x: 0, y: 0 }) {
  if (!ref || !elementRect) return null;
  const refRect = referenceViewportRect(ref, scroll);
  const elLeft = Math.round(Number(elementRect.left) || 0);
  const elTop = Math.round(Number(elementRect.top) || 0);
  const elWidth = Math.round(Number(elementRect.width) || 0);
  const elHeight = Math.round(Number(elementRect.height) || 0);
  return {
    dx: Math.round(elLeft - refRect.left),
    dy: Math.round(elTop - refRect.top),
    dw: Math.round(elWidth - refRect.width),
    dh: Math.round(elHeight - refRect.height),
    refRect,
    elementRect: { left: elLeft, top: elTop, width: elWidth, height: elHeight },
  };
}

function buildReferenceAnnotationMeta(ref, elementRect, scroll = { x: 0, y: 0 }) {
  if (!ref) return null;
  const disp = referenceDisplaySize(ref);
  const delta = elementRect ? computeAlignmentDelta(ref, elementRect, scroll) : null;
  return {
    name: String(ref.name || "reference-mockup.png").slice(0, 120),
    naturalWidth: ref.naturalWidth,
    naturalHeight: ref.naturalHeight,
    displayWidth: disp.width,
    displayHeight: disp.height,
    x: Math.round(ref.x || 0),
    y: Math.round(ref.y || 0),
    scale: clampRefScale(ref.scale),
    opacity: clampRefOpacity(ref.opacity),
    blendMode: normalizeBlendMode(ref.blendMode),
    scrollAnchored: ref.scrollAnchored !== false,
    delta: delta
      ? {
          dx: delta.dx,
          dy: delta.dy,
          dw: delta.dw,
          dh: delta.dh,
        }
      : null,
  };
}

function serializeReferenceForTransport(meta) {
  if (!meta || typeof meta !== "object") return null;
  const out = {
    name: String(meta.name || "reference-mockup.png").slice(0, 120),
    naturalWidth: Math.max(1, Math.round(Number(meta.naturalWidth) || 1)),
    naturalHeight: Math.max(1, Math.round(Number(meta.naturalHeight) || 1)),
    displayWidth: Math.max(1, Math.round(Number(meta.displayWidth) || 1)),
    displayHeight: Math.max(1, Math.round(Number(meta.displayHeight) || 1)),
    x: Math.round(Number(meta.x) || 0),
    y: Math.round(Number(meta.y) || 0),
    scale: clampRefScale(meta.scale),
    opacity: clampRefOpacity(meta.opacity),
    blendMode: normalizeBlendMode(meta.blendMode),
    scrollAnchored: meta.scrollAnchored !== false,
  };
  if (meta.delta && typeof meta.delta === "object") {
    out.delta = {
      dx: Math.round(Number(meta.delta.dx) || 0),
      dy: Math.round(Number(meta.delta.dy) || 0),
      dw: Math.round(Number(meta.delta.dw) || 0),
      dh: Math.round(Number(meta.delta.dh) || 0),
    };
  }
  return out;
}

function formatReferenceDeltaSummary(meta) {
  if (!meta) return "";
  const pct = Math.round(clampRefScale(meta.scale) * 100);
  const op = Math.round(clampRefOpacity(meta.opacity) * 100);
  const parts = [`${meta.name} (${meta.displayWidth}×${meta.displayHeight} @ ${pct}%, ${op}% ${meta.blendMode})`];
  if (meta.delta) {
    const fmt = (n) => (n > 0 ? `+${n}` : `${n}`);
    parts.push(`Δpos ${fmt(meta.delta.dx)}px, ${fmt(meta.delta.dy)}px · Δsize ${fmt(meta.delta.dw)}px, ${fmt(meta.delta.dh)}px`);
  }
  return parts.join(" · ");
}

function decodeReferenceImageBlob(fileOrBlob, fallbackName = "pasted-mockup.png") {
  return new Promise((resolve) => {
    if (!fileOrBlob || typeof FileReader === "undefined") {
      resolve(null);
      return;
    }
    const name =
      typeof fileOrBlob.name === "string" && fileOrBlob.name.trim()
        ? fileOrBlob.name.trim().slice(0, 120)
        : fallbackName;
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = typeof reader.result === "string" ? reader.result : "";
      if (!rawUrl.startsWith("data:image/")) {
        resolve(null);
        return;
      }
      const img = new Image();
      img.onload = () => {
        const naturalWidth = Math.max(1, img.naturalWidth || img.width || 800);
        const naturalHeight = Math.max(1, img.naturalHeight || img.height || 600);
        // Normalize oversized bitmaps into crisp bounded PNG/WebP dataUrls while keeping SVG crisp
        let dataUrl = rawUrl;
        let thumbUrl = rawUrl;
        try {
          const isSvg = rawUrl.startsWith("data:image/svg+xml");
          const maxDim = Math.max(naturalWidth, naturalHeight);
          if (!isSvg && maxDim > MAX_REF_IMAGE_DIM) {
            const ratio = MAX_REF_IMAGE_DIM / maxDim;
            const cw = Math.max(1, Math.round(naturalWidth * ratio));
            const ch = Math.max(1, Math.round(naturalHeight * ratio));
            const canvas = document.createElement("canvas");
            canvas.width = cw;
            canvas.height = ch;
            const ctx = canvas.getContext("2d");
            if (ctx) {
              ctx.drawImage(img, 0, 0, cw, ch);
              dataUrl = canvas.toDataURL("image/png");
            }
          }
          // Generate compact thumbnail for Inspector/HUD preview
          const tRatio = Math.min(1, 240 / maxDim);
          const tw = Math.max(1, Math.round(naturalWidth * tRatio));
          const th = Math.max(1, Math.round(naturalHeight * tRatio));
          const tCanvas = document.createElement("canvas");
          tCanvas.width = tw;
          tCanvas.height = th;
          const tCtx = tCanvas.getContext("2d");
          if (tCtx) {
            tCtx.drawImage(img, 0, 0, tw, th);
            thumbUrl = tCanvas.toDataURL("image/jpeg", 0.72);
          }
        } catch {
          // Keep original dataUrl if canvas export is unavailable
        }
        resolve({
          name,
          dataUrl,
          thumbUrl,
          naturalWidth,
          naturalHeight,
        });
      };
      img.onerror = () => resolve(null);
      img.src = rawUrl;
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(fileOrBlob);
  });
}

function decodeReferenceDataUrl(dataUrl, name = "figma-spec.svg") {
  return new Promise((resolve) => {
    if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.onload = () => {
      const naturalWidth = Math.max(1, img.naturalWidth || img.width || 600);
      const naturalHeight = Math.max(1, img.naturalHeight || img.height || 360);
      resolve({
        name: String(name || "figma-spec.png").slice(0, 120),
        dataUrl,
        thumbUrl: dataUrl,
        naturalWidth,
        naturalHeight,
      });
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function createReferenceStore({ memoryOnly = false } = {}) {
  const mem = new Map();
  let dbPromise = null;

  function openDb() {
    if (memoryOnly || typeof indexedDB === "undefined") return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: "pageKey" });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return dbPromise;
  }

  async function save(pageUrl, refState) {
    const key = pageKeyOf(pageUrl || "");
    if (!refState || !refState.dataUrl) return null;
    const record = createReferenceState({ ...refState, pageKey: key });
    mem.set(key, record);
    const db = await openDb();
    if (!db) return record;
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve(record);
        tx.onerror = () => resolve(record);
      } catch {
        resolve(record);
      }
    });
  }

  async function load(pageUrl) {
    const key = pageKeyOf(pageUrl || "");
    const db = await openDb();
    if (!db) return mem.get(key) || null;
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => {
          const val = req.result ? createReferenceState(req.result) : mem.get(key) || null;
          if (val) mem.set(key, val);
          resolve(val);
        };
        req.onerror = () => resolve(mem.get(key) || null);
      } catch {
        resolve(mem.get(key) || null);
      }
    });
  }

  async function remove(pageUrl) {
    const key = pageKeyOf(pageUrl || "");
    mem.delete(key);
    const db = await openDb();
    if (!db) return true;
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  return { save, load, remove };
}

  exports.clampRefOpacity = clampRefOpacity;
  exports.clampRefScale = clampRefScale;
  exports.clampSplitPos = clampSplitPos;
  exports.normalizeBlendMode = normalizeBlendMode;
  exports.createReferenceState = createReferenceState;
  exports.referenceDisplaySize = referenceDisplaySize;
  exports.referenceViewportRect = referenceViewportRect;
  exports.convertAnchorMode = convertAnchorMode;
  exports.nudgeReference = nudgeReference;
  exports.alignReferenceToRect = alignReferenceToRect;
  exports.computeAlignmentDelta = computeAlignmentDelta;
  exports.buildReferenceAnnotationMeta = buildReferenceAnnotationMeta;
  exports.serializeReferenceForTransport = serializeReferenceForTransport;
  exports.formatReferenceDeltaSummary = formatReferenceDeltaSummary;
  exports.decodeReferenceImageBlob = decodeReferenceImageBlob;
  exports.decodeReferenceDataUrl = decodeReferenceDataUrl;
  exports.createReferenceStore = createReferenceStore;
  exports.REF_LAYER_ID = REF_LAYER_ID;
  exports.REF_BLEND_MODES = REF_BLEND_MODES;
  exports.REF_SCALE_PRESETS = REF_SCALE_PRESETS;
  exports.MIN_REF_SCALE = MIN_REF_SCALE;
  exports.MAX_REF_SCALE = MAX_REF_SCALE;
  exports.DEFAULT_REF_OPACITY = DEFAULT_REF_OPACITY;
  exports.DEFAULT_REF_SCALE = DEFAULT_REF_SCALE;
  exports.MAX_REF_IMAGE_DIM = MAX_REF_IMAGE_DIM;
  };

  __mods["core/store.js"] = function(__req, exports) {
const TOOLBAR_DOCKS = Object.freeze([
  "bottom-center",
  "bottom-left",
  "bottom-right",
  "top-center",
  "top-left",
  "top-right",
]);

const DEFAULT_SETTINGS = Object.freeze({
  theme: "dark",
  lang: "auto",
  dock: "bottom-center",
  drawDock: "top-center",
  hideToolbar: false,
  screenshot: true,
  cropPad: 72,
  captureQuality: "padrao",
  captureTimeout: 12,
  capturePreset: "balanced",
  smartContextBudget: true,
  autoCaptureErrors: true,
  groupByComponent: true,
  viewportPresets: [390, 768, 1280, 1440],
  hotkeys: {
    comment: "c",
    adjust: "v",
    draw: "d",
    group: "g",
    ruler: "r",
    audit: "a",
    ledger: "l",
    repro: "b",
    reference: "o",
    states: "s",
    hidePins: "h",
    escape: "Escape",
  },
  tourSeen: false,
});

const LEGACY_DRAW_DOCK_MAP = Object.freeze({
  left: "top-left",
  top: "top-center",
  right: "top-right",
  bottom: "bottom-center",
});

function stripDockPrefix(value) {
  if (typeof value !== "string") return "";
  return value.startsWith("dock-") ? value.slice(5) : value;
}

function normalizeViewportPresets(list) {
  const fallback = [390, 768, 1280, 1440];
  if (!Array.isArray(list)) return [...fallback];
  const nums = list
    .map((v) => Math.round(Number(v)))
    .filter((v) => Number.isFinite(v) && v >= 320 && v <= 2560);
  const unique = Array.from(new Set(nums)).sort((a, b) => a - b);
  return unique.length ? unique : [...fallback];
}

function normalizeToolbarDock(dock) {
  const clean = stripDockPrefix(dock);
  return TOOLBAR_DOCKS.includes(clean) ? clean : DEFAULT_SETTINGS.dock;
}

function normalizeDrawDock(dock) {
  const clean = stripDockPrefix(dock);
  if (TOOLBAR_DOCKS.includes(clean)) return clean;
  if (Object.prototype.hasOwnProperty.call(LEGACY_DRAW_DOCK_MAP, clean)) {
    return LEGACY_DRAW_DOCK_MAP[clean];
  }
  return DEFAULT_SETTINGS.drawDock;
}

function normalizeTheme(theme) {
  if (theme === "light" || theme === "hc" || theme === "dark") return theme;
  if (theme === "high-contrast" || theme === "contrast") return "hc";
  return DEFAULT_SETTINGS.theme;
}

function isOverlaySuspended(state) {
  if (!state) return false;
  return Boolean(state.minimized || state.tourOpen);
}

function mergeNormalizedSettings(base, patch = {}) {
  const src = patch && typeof patch === "object" ? patch : {};
  const merged = {
    ...base,
    ...src,
    hotkeys: {
      ...base.hotkeys,
      ...(src.keys || {}),
      ...(src.hotkeys || {}),
    },
  };
  merged.theme = normalizeTheme(merged.theme);
  const rawDock = src.dock !== undefined ? src.dock : src.toolbarDock !== undefined ? src.toolbarDock : merged.dock;
  merged.dock = normalizeToolbarDock(rawDock);
  const rawDrawDock = src.drawDock !== undefined ? src.drawDock : merged.drawDock;
  merged.drawDock = normalizeDrawDock(rawDrawDock);
  merged.hideToolbar = typeof merged.hideToolbar === "boolean" ? merged.hideToolbar : false;
  merged.screenshot = typeof merged.screenshot === "boolean" ? merged.screenshot : true;
  const rawPad = Number(merged.cropPad);
  merged.cropPad = Number.isFinite(rawPad) ? Math.max(16, Math.min(200, Math.round(rawPad))) : DEFAULT_SETTINGS.cropPad;
  const rawTimeout = Number(merged.captureTimeout);
  merged.captureTimeout = Number.isFinite(rawTimeout) ? Math.max(0, Math.min(60, Math.round(rawTimeout))) : DEFAULT_SETTINGS.captureTimeout;
  const qualityMap = { leve: "fast", padrao: "balanced", alta: "crisp" };
  const presetToQuality = { fast: "leve", balanced: "padrao", crisp: "alta" };
  if (typeof src.captureQuality === "string" && Object.prototype.hasOwnProperty.call(qualityMap, src.captureQuality)) {
    merged.captureQuality = src.captureQuality;
    if (src.capturePreset === undefined) {
      merged.capturePreset = qualityMap[src.captureQuality];
    }
  } else if (typeof src.capturePreset === "string" && Object.prototype.hasOwnProperty.call(presetToQuality, src.capturePreset)) {
    merged.capturePreset = src.capturePreset;
    merged.captureQuality = presetToQuality[src.capturePreset];
  } else {
    merged.captureQuality = Object.prototype.hasOwnProperty.call(qualityMap, merged.captureQuality)
      ? merged.captureQuality
      : DEFAULT_SETTINGS.captureQuality;
    merged.capturePreset = Object.prototype.hasOwnProperty.call(presetToQuality, merged.capturePreset)
      ? merged.capturePreset
      : qualityMap[merged.captureQuality];
  }
  merged.smartContextBudget = typeof merged.smartContextBudget === "boolean" ? merged.smartContextBudget : true;
  merged.autoCaptureErrors = typeof merged.autoCaptureErrors === "boolean" ? merged.autoCaptureErrors : true;
  merged.groupByComponent = typeof merged.groupByComponent === "boolean" ? merged.groupByComponent : true;
  if (src.tourDone !== undefined && src.tourSeen === undefined) {
    merged.tourSeen = Boolean(src.tourDone);
  }
  merged.viewportPresets = normalizeViewportPresets(merged.viewportPresets);
  return merged;
}

function hasPreloadedSettings(cfg) {
  if (!cfg || typeof cfg !== "object") return false;
  const s = cfg.settings;
  return Boolean(s && typeof s === "object" && Object.keys(s).length > 0);
}

function normalizeSettingsPatch(base, patch = {}) {
  return mergeNormalizedSettings(base || DEFAULT_SETTINGS, patch);
}

function settingsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  if (
    a.theme !== b.theme ||
    a.lang !== b.lang ||
    a.dock !== b.dock ||
    a.drawDock !== b.drawDock ||
    Boolean(a.hideToolbar) !== Boolean(b.hideToolbar) ||
    Boolean(a.screenshot) !== Boolean(b.screenshot) ||
    Number(a.cropPad) !== Number(b.cropPad) ||
    Number(a.captureTimeout) !== Number(b.captureTimeout) ||
    a.captureQuality !== b.captureQuality ||
    a.capturePreset !== b.capturePreset ||
    Boolean(a.smartContextBudget) !== Boolean(b.smartContextBudget) ||
    Boolean(a.autoCaptureErrors) !== Boolean(b.autoCaptureErrors) ||
    Boolean(a.groupByComponent) !== Boolean(b.groupByComponent) ||
    Boolean(a.tourSeen) !== Boolean(b.tourSeen)
  ) {
    return false;
  }
  const ap = Array.isArray(a.viewportPresets) ? a.viewportPresets : [];
  const bp = Array.isArray(b.viewportPresets) ? b.viewportPresets : [];
  if (ap.length !== bp.length || ap.some((v, i) => v !== bp[i])) return false;
  const ah = a.hotkeys || {};
  const bh = b.hotkeys || {};
  const keys = new Set([...Object.keys(ah), ...Object.keys(bh)]);
  for (const k of keys) {
    if (ah[k] !== bh[k]) return false;
  }
  return true;
}

function createStore(initial = {}) {
  const mergedSettings = mergeNormalizedSettings(DEFAULT_SETTINGS, initial.settings || {});
  const initialMinimized =
    initial.minimized !== undefined ? Boolean(initial.minimized) : Boolean(mergedSettings.hideToolbar);

  let state = {
    mode: "idle", // idle | comment | adjust | group | draw | audit
    rulerOn: false,
    altMeasure: false,
    pinsHidden: false,
    minimized: initialMinimized,
    tourOpen: false,
    ledgerOpen: false,
    ledgerFilter: "all", // all | open | resolved
    viewportMenuOpen: false,
    moreMenuOpen: false,
    viewportWidth: null,
    spotlightPinId: null,
    selectedPinId: null,
    hoveredPinId: null,
    auditFilter: "all",
    auditMode: "single", // single | batch
    auditBpFilter: "all", // all | mobile | desktop | both
    auditBatchCounts: null,
    auditPhase: "",
    auditScanning: false,
    auditProgress: 0,
    auditFindings: [],
    groupSelection: [],
    pins: Array.isArray(initial.pins) ? initial.pins : [],
    baselines: Array.isArray(initial.baselines) ? initial.baselines : [],
    activeDiffId: null,
    reproRecording: false,
    reproDurationMs: 5000,
    reproElapsedMs: 0,
    reproCounts: { interactions: 0, errors: 0, failedNet: 0, hasTabClip: false },
    pendingRepro: null,
    referenceOpen: false,
    referenceActive: false,
    referenceLocked: false,
    referenceVisible: true,
    referenceMeta: null,
    envSim: { colorScheme: "auto", zoom: 1, textSpacing: false, reducedMotion: false },
    envSchemeRules: 0,
    envReflow: { horizontalOverflowPx: 0, clippedCount: 0, clipped: [] },
    settings: mergedSettings,
    toasts: [],
    ...initial,
    minimized: initialMinimized,
    settings: mergedSettings,
  };

  const listeners = new Set();

  function emit(changedKeys) {
    for (const fn of listeners) {
      try {
        fn(state, changedKeys);
      } catch {
        // Isolate subscriber errors
      }
    }
  }

  return {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    setState(patch) {
      const next = typeof patch === "function" ? patch(state) : patch;
      if (!next || typeof next !== "object") return state;
      const changed = [];
      for (const key of Object.keys(next)) {
        if (state[key] !== next[key]) changed.push(key);
      }
      if (!changed.length) return state;
      state = { ...state, ...next };
      emit(changed);
      return state;
    },
    updateSettings(patch) {
      const merged = mergeNormalizedSettings(state.settings, patch);
      state = { ...state, settings: merged };
      emit(["settings"]);
      return merged;
    },
    upsertPin(pin) {
      if (!pin || typeof pin !== "object" || !pin.id) return null;
      const idx = state.pins.findIndex((p) => p.id === pin.id);
      const nextPins = [...state.pins];
      if (idx === -1) {
        nextPins.push(pin);
      } else {
        nextPins[idx] = { ...nextPins[idx], ...pin };
      }
      state = { ...state, pins: nextPins };
      emit(["pins"]);
      return nextPins[idx === -1 ? nextPins.length - 1 : idx];
    },
    updatePin(id, patch) {
      if (!id || !patch || typeof patch !== "object") return null;
      const idx = state.pins.findIndex((p) => p.id === id);
      if (idx === -1) return null;
      const nextPins = [...state.pins];
      nextPins[idx] = { ...nextPins[idx], ...patch, id };
      state = { ...state, pins: nextPins };
      emit(["pins"]);
      return nextPins[idx];
    },
    removePin(id) {
      const idx = state.pins.findIndex((p) => p.id === id);
      if (idx === -1) return null;
      const removed = state.pins[idx];
      const nextPins = state.pins.filter((p) => p.id !== id);
      const nextSelected = state.selectedPinId === id ? null : state.selectedPinId;
      const nextSpot = state.spotlightPinId === id ? null : state.spotlightPinId;
      state = { ...state, pins: nextPins, selectedPinId: nextSelected, spotlightPinId: nextSpot };
      emit(["pins", "selectedPinId", "spotlightPinId"]);
      return { pin: removed, index: idx };
    },
    restorePin(pin, index) {
      if (!pin || state.pins.some((p) => p.id === pin.id)) return;
      const nextPins = [...state.pins];
      const at = Number.isFinite(index) ? Math.max(0, Math.min(nextPins.length, index)) : nextPins.length;
      nextPins.splice(at, 0, pin);
      state = { ...state, pins: nextPins };
      emit(["pins"]);
    },
    setBaselines(list) {
      const next = Array.isArray(list) ? list : [];
      const activeExists = state.activeDiffId && next.some((b) => b.id === state.activeDiffId);
      state = {
        ...state,
        baselines: next,
        activeDiffId: activeExists ? state.activeDiffId : null,
      };
      emit(["baselines", "activeDiffId"]);
      return next;
    },
    upsertBaseline(record) {
      if (!record || !record.id) return null;
      const filtered = state.baselines.filter(
        (b) =>
          b.id !== record.id &&
          !(record.pinId && b.pinId === record.pinId) &&
          !(record.selector && b.selector === record.selector)
      );
      const next = [record, ...filtered];
      state = { ...state, baselines: next };
      emit(["baselines"]);
      return record;
    },
    removeBaseline(id) {
      if (!id) return false;
      const next = state.baselines.filter((b) => b.id !== id && b.pinId !== id);
      if (next.length === state.baselines.length) return false;
      const nextActive = state.activeDiffId === id ? null : state.activeDiffId;
      state = { ...state, baselines: next, activeDiffId: nextActive };
      emit(["baselines", "activeDiffId"]);
      return true;
    },
    resetTransient() {
      state = {
        ...state,
        mode: "idle",
        selectedPinId: null,
        spotlightPinId: null,
        activeDiffId: null,
        viewportMenuOpen: false,
        moreMenuOpen: false,
        groupSelection: [],
      };
      emit(["mode", "selectedPinId", "spotlightPinId", "activeDiffId", "viewportMenuOpen", "moreMenuOpen", "groupSelection"]);
    },
  };
}

  exports.normalizeViewportPresets = normalizeViewportPresets;
  exports.normalizeToolbarDock = normalizeToolbarDock;
  exports.normalizeDrawDock = normalizeDrawDock;
  exports.normalizeTheme = normalizeTheme;
  exports.isOverlaySuspended = isOverlaySuspended;
  exports.hasPreloadedSettings = hasPreloadedSettings;
  exports.normalizeSettingsPatch = normalizeSettingsPatch;
  exports.settingsEqual = settingsEqual;
  exports.createStore = createStore;
  exports.TOOLBAR_DOCKS = TOOLBAR_DOCKS;
  exports.DEFAULT_SETTINGS = DEFAULT_SETTINGS;
  };

  __mods["core/dock-layout.js"] = function(__req, exports) {
/**
 * Pure responsive layout engine for the floating Redline Atelier dock bar.
 * Computes locale-aware width budgets and selects the optimal density tier
 * (`full` | `compact-desktop` | `tablet` | `mobile`) so the dock never clips
 * or overflows horizontally across desktop, tablet, webview panes, and phones.
 */

const DOCK_TIERS = Object.freeze(["full", "compact-desktop", "tablet", "mobile"]);

/**
 * Counts effective visual character units for a label (CJK glyphs count ~1.7x Latin).
 */
function estimateTextUnits(text) {
  const s = String(text || "");
  let units = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0) || 0;
    units += cp > 0x2e80 ? 1.7 : 1;
  }
  return units;
}

/**
 * Returns the next more-compact tier, or null if already at the most compact tier (`mobile`).
 */
function nextCompactTier(tier) {
  const idx = DOCK_TIERS.indexOf(tier);
  if (idx < 0 || idx >= DOCK_TIERS.length - 1) return null;
  return DOCK_TIERS[idx + 1];
}

/**
 * Resolves the most conservative true visible viewport width across window, visualViewport,
 * documentElement, and fixed overlay root so Electron webviews, scrollbars, and sites with
 * horizontal overflow never overestimate usable width.
 */
function resolveEffectiveViewportWidth({
  innerWidth = 0,
  clientWidth = 0,
  visualViewportWidth = 0,
  rootWidth = 0,
} = {}) {
  const candidates = [innerWidth, clientWidth, visualViewportWidth, rootWidth]
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n) && n >= 200);
  if (candidates.length === 0) return 1280;
  return Math.max(240, Math.floor(Math.min(...candidates)));
}

/**
 * Resolves the responsive tier and layout capabilities for the dock bar.
 * Accepts an optional `forcedTier` (used by the DOM-measured overflow self-correction guard).
 */
function resolveDockLayout({
  viewportWidth = 1280,
  primaryLabels = ["Comment", "Style", "Draw", "Repro"],
  hasDiff = false,
  vpTag = "",
  isRecording = false,
  edgeMargin = 20,
  forcedTier = null,
} = {}) {
  const vw = Math.max(240, Math.floor(Number(viewportWidth) || 1280));
  const available = Math.max(220, vw - edgeMargin * 2);

  const labelUnits = Array.isArray(primaryLabels)
    ? primaryLabels.reduce((acc, lbl) => acc + estimateTextUnits(lbl), 0)
    : 22;
  const vpTagUnits = vpTag ? estimateTextUnits(vpTag) : 0;

  const diffExtra = hasDiff ? 56 : 0;
  const vpTagExtra = vpTagUnits > 0 ? Math.round(vpTagUnits * 8 + 20) : 0;
  const recExtra = isRecording ? 32 : 0;

  // Tier 1: Full desktop (grip + brand + labels + kbd chips + all tools), calibrated for fallback system fonts
  const fullRequired = Math.round(770 + labelUnits * 8.8 + diffExtra + vpTagExtra + recExtra);

  // Tier 2: Compact desktop / large tablet landscape (hides kbd chips, tighter padding, keeps full text labels)
  const compactRequired = Math.round(625 + labelUnits * 8.4 + diffExtra + vpTagExtra + recExtra);

  // Tier 3: Tablet (icon-only primary track ~564px measured, drag via brand mark, all tools remain directly on dock)
  const tabletRequired = Math.round(
    584 + (hasDiff ? 48 : 0) + (vpTagUnits > 0 ? Math.round(vpTagUnits * 7.5 + 16) : 0) + recExtra
  );

  let tier = "mobile";
  if (forcedTier && DOCK_TIERS.includes(forcedTier)) {
    tier = forcedTier;
  } else if (available >= fullRequired) {
    tier = "full";
  } else if (available >= compactRequired) {
    tier = "compact-desktop";
  } else if (available >= tabletRequired) {
    tier = "tablet";
  } else {
    tier = "mobile";
  }

  return {
    tier,
    availableWidth: available,
    showGrip: tier === "full" || tier === "compact-desktop",
    showPrimaryLabels: tier === "full" || tier === "compact-desktop",
    showKbd: tier === "full",
    showVpTagText: tier !== "mobile" && Boolean(vpTag),
    useOverflowMenu: tier === "mobile",
    centerHorizontalDock: tier === "mobile" || vw <= 680,
    compactMobile: vw <= 380,
    budgets: {
      full: fullRequired,
      compactDesktop: compactRequired,
      tablet: tabletRequired,
    },
  };
}

/**
 * Returns whether any tool currently placed inside the mobile "More" overflow menu is active,
 * plus an optional numeric badge count (e.g., pending visual diff baselines).
 */
function getOverflowActivity({
  mode = "idle",
  rulerOn = false,
  referenceOpen = false,
  referenceActive = false,
  pinsHidden = false,
  activeDiffId = null,
  baselineCount = 0,
} = {}) {
  const active = Boolean(
    mode === "group" ||
      mode === "audit" ||
      mode === "reference-snap" ||
      rulerOn ||
      referenceOpen ||
      referenceActive ||
      pinsHidden ||
      activeDiffId
  );
  return {
    hasActiveTool: active,
    hasPendingDiff: Number(baselineCount) > 0,
  };
}

/**
 * Computes horizontally clamped fixed positioning for a dock-anchored popover menu.
 */
function computeAnchoredPopoverPosition({
  anchorRect,
  menuWidth,
  viewportWidth,
  viewportHeight,
  isTop = false,
  margin = 10,
  gap = 8,
}) {
  const vw = Math.max(240, Number(viewportWidth) || 1280);
  const vh = Math.max(240, Number(viewportHeight) || 800);
  const clampedWidth = Math.min(Math.max(180, Number(menuWidth) || 280), vw - margin * 2);
  const anchorCenterX = anchorRect
    ? (Number(anchorRect.left) || 0) + (Number(anchorRect.width) || 0) / 2
    : vw / 2;
  const left = Math.max(margin, Math.min(vw - clampedWidth - margin, anchorCenterX - clampedWidth / 2));

  const pos = {
    width: Math.round(clampedWidth),
    left: Math.round(left),
  };
  if (isTop) {
    pos.top = Math.round(Math.max(margin, (Number(anchorRect?.bottom) || 56) + gap));
  } else {
    pos.bottom = Math.round(Math.max(margin, vh - (Number(anchorRect?.top) || vh - 56) + gap));
  }
  return pos;
}

  exports.estimateTextUnits = estimateTextUnits;
  exports.nextCompactTier = nextCompactTier;
  exports.resolveEffectiveViewportWidth = resolveEffectiveViewportWidth;
  exports.resolveDockLayout = resolveDockLayout;
  exports.getOverflowActivity = getOverflowActivity;
  exports.computeAnchoredPopoverPosition = computeAnchoredPopoverPosition;
  exports.DOCK_TIERS = DOCK_TIERS;
  };

  __mods["core/raf.js"] = function(__req, exports) {
// SPDX-License-Identifier: MIT
// Frame-capped rAF scheduler: one commit per interval, a guaranteed trailing frame, and zero rAF while idle.

function createFrameScheduler(fn, fps = 60, deps = {}) {
  const requestFrame = deps.requestAnimationFrame || ((cb) => requestAnimationFrame(cb));
  const cancelFrame = deps.cancelAnimationFrame || ((id) => cancelAnimationFrame(id));
  const minInterval = Number.isFinite(fps) && fps > 0 ? 1000 / fps - 1 : 0;

  let lastRun = null;
  let pending = false;
  let rafId = 0;

  function commit(ts) {
    const dt = lastRun !== null && ts >= lastRun ? ts - lastRun : 0;
    lastRun = ts;
    fn(ts, dt);
  }

  function frame(ts) {
    rafId = 0;
    const throttled = minInterval > 0 && lastRun !== null && ts >= lastRun && ts - lastRun < minInterval;
    if (!throttled) {
      pending = false;
      commit(ts);
      return;
    }
    rafId = requestFrame(frame);
  }

  function schedule() {
    if (pending) return;
    pending = true;
    rafId = requestFrame(frame);
  }

  function cancel() {
    if (rafId) cancelFrame(rafId);
    rafId = 0;
    pending = false;
    lastRun = null;
  }

  return {
    schedule,
    flush(ts) {
      if (!pending) return;
      if (rafId) cancelFrame(rafId);
      rafId = 0;
      pending = false;
      commit(ts !== undefined ? ts : lastRun !== null ? lastRun : 0);
    },
    cancel,
    isPending() {
      return pending;
    },
  };
}

  exports.createFrameScheduler = createFrameScheduler;
  };

  __mods["core/layout-cache.js"] = function(__req, exports) {
// SPDX-License-Identifier: MIT
// Layout geometry cache, ResizeObserver + IntersectionObserver tracking,
// strict read-then-write frame batching, and compositor-only translate3d helpers.

function toTranslate3d(x, y) {
  const rx = Number.isFinite(x) ? Math.round(x) : 0;
  const ry = Number.isFinite(y) ? Math.round(y) : 0;
  return `translate3d(${rx}px, ${ry}px, 0)`;
}

function applyTransformPos(node, x, y, state = null) {
  if (!node || !node.style) return false;
  const rx = Number.isFinite(x) ? Math.round(x) : 0;
  const ry = Number.isFinite(y) ? Math.round(y) : 0;
  if (state && state.x === rx && state.y === ry) return false;
  node.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
  if (state) {
    state.x = rx;
    state.y = ry;
  }
  return true;
}

function applyTransformBox(node, x, y, w, h, state = null) {
  if (!node || !node.style) return false;
  const rx = Number.isFinite(x) ? Math.round(x) : 0;
  const ry = Number.isFinite(y) ? Math.round(y) : 0;
  const rw = Number.isFinite(w) ? Math.max(0, Math.round(w)) : 0;
  const rh = Number.isFinite(h) ? Math.max(0, Math.round(h)) : 0;
  let changed = false;
  if (!state || state.x !== rx || state.y !== ry) {
    node.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
    if (state) {
      state.x = rx;
      state.y = ry;
    }
    changed = true;
  }
  if (!state || state.w !== rw) {
    node.style.width = `${rw}px`;
    if (state) state.w = rw;
    changed = true;
  }
  if (!state || state.h !== rh) {
    node.style.height = `${rh}px`;
    if (state) state.h = rh;
    changed = true;
  }
  return changed;
}

function normalizeRect(raw) {
  if (!raw || typeof raw !== "object") return null;
  const left = Number.isFinite(raw.left) ? raw.left : Number.isFinite(raw.x) ? raw.x : 0;
  const top = Number.isFinite(raw.top) ? raw.top : Number.isFinite(raw.y) ? raw.y : 0;
  const width = Number.isFinite(raw.width) ? raw.width : 0;
  const height = Number.isFinite(raw.height) ? raw.height : 0;
  return {
    left,
    top,
    right: Number.isFinite(raw.right) ? raw.right : left + width,
    bottom: Number.isFinite(raw.bottom) ? raw.bottom : top + height,
    width,
    height,
    x: left,
    y: top,
  };
}

/**
 * Strict read-then-write frame batcher.
 * Coalesces keyed (read, write) pairs into a single animation frame where ALL
 * DOM/layout reads execute strictly before ANY DOM/style writes.
 */
function createReadWriteBatcher(deps = {}) {
  const requestFrame =
    deps.requestAnimationFrame ||
    ((cb) => (typeof requestAnimationFrame === "function" ? requestAnimationFrame(cb) : setTimeout(() => cb(Date.now()), 16)));
  const cancelFrame =
    deps.cancelAnimationFrame ||
    ((id) => (typeof cancelAnimationFrame === "function" ? cancelAnimationFrame(id) : clearTimeout(id)));

  const tasks = new Map();
  let rafId = 0;
  let scheduled = false;
  let anonymousSeq = 0;

  function runBatch(ts) {
    rafId = 0;
    scheduled = false;
    if (tasks.size === 0) return;

    const batch = Array.from(tasks.values());
    tasks.clear();

    // Phase 1: ALL geometry/style reads (zero DOM writes)
    const results = new Array(batch.length);
    for (let i = 0; i < batch.length; i += 1) {
      const task = batch[i];
      try {
        results[i] = typeof task.read === "function" ? task.read(ts) : undefined;
      } catch {
        results[i] = undefined;
      }
    }

    // Phase 2: ALL DOM/transform writes (zero layout reads)
    for (let i = 0; i < batch.length; i += 1) {
      const task = batch[i];
      if (typeof task.write !== "function") continue;
      try {
        task.write(results[i], ts);
      } catch {}
    }
  }

  function ensureScheduled() {
    if (scheduled) return;
    scheduled = true;
    rafId = requestFrame(runBatch);
  }

  function schedule(key, readFn, writeFn) {
    const taskKey = key != null ? key : `__anon_${++anonymousSeq}`;
    tasks.set(taskKey, { read: readFn, write: writeFn });
    ensureScheduled();
  }

  function flush(ts = 0) {
    if (rafId) {
      cancelFrame(rafId);
      rafId = 0;
    }
    scheduled = false;
    runBatch(ts);
  }

  function cancel(key) {
    if (key != null) {
      tasks.delete(key);
      if (tasks.size === 0 && rafId) {
        cancelFrame(rafId);
        rafId = 0;
        scheduled = false;
      }
      return;
    }
    tasks.clear();
    if (rafId) {
      cancelFrame(rafId);
      rafId = 0;
    }
    scheduled = false;
  }

  return {
    schedule,
    flush,
    cancel,
    isPending() {
      return scheduled || tasks.size > 0;
    },
    size() {
      return tasks.size;
    },
  };
}

/**
 * Element layout geometry cache backed by ResizeObserver and IntersectionObserver.
 * - Tracks element visibility via IntersectionObserver so offscreen elements do NOT
 *   trigger getBoundingClientRect() during scroll.
 * - Tracks element size changes via ResizeObserver so dynamic layout changes invalidate
 *   cached rects and notify consumers automatically.
 * - Measures batches in a single read pass before any DOM mutations occur.
 */
function createLayoutCache(options = {}) {
  const win = options.window || (typeof window !== "undefined" ? window : null);
  const ResizeObsCtor =
    options.ResizeObserver !== undefined
      ? options.ResizeObserver
      : typeof ResizeObserver === "function"
      ? ResizeObserver
      : null;
  const IntersectionObsCtor =
    options.IntersectionObserver !== undefined
      ? options.IntersectionObserver
      : typeof IntersectionObserver === "function"
      ? IntersectionObserver
      : null;
  const rootMargin = typeof options.rootMargin === "string" ? options.rootMargin : "140px 140px 140px 140px";
  const onInvalidate = typeof options.onInvalidate === "function" ? options.onInvalidate : null;

  const entries = new Map(); // Element -> { rect, docLeft, docTop, width, height, intersecting, dirty }
  const stats = {
    reads: 0,
    cacheHits: 0,
    culledOffscreen: 0,
    resizes: 0,
    intersections: 0,
  };

  let destroyed = false;

  function readViewport() {
    return {
      width: win && Number.isFinite(win.innerWidth) ? win.innerWidth : 1280,
      height: win && Number.isFinite(win.innerHeight) ? win.innerHeight : 720,
      scrollX: win && Number.isFinite(win.scrollX) ? win.scrollX : 0,
      scrollY: win && Number.isFinite(win.scrollY) ? win.scrollY : 0,
    };
  }

  function storeMeasuredRect(entry, rawRect, vp) {
    const r = normalizeRect(rawRect);
    if (!r) return null;
    entry.rect = r;
    entry.docLeft = r.left + vp.scrollX;
    entry.docTop = r.top + vp.scrollY;
    entry.width = r.width;
    entry.height = r.height;
    entry.dirty = false;
    return r;
  }

  function projectCachedRect(entry, vp) {
    if (!entry || entry.docLeft === null || entry.docTop === null) return null;
    const left = entry.docLeft - vp.scrollX;
    const top = entry.docTop - vp.scrollY;
    return {
      left,
      top,
      right: left + entry.width,
      bottom: top + entry.height,
      width: entry.width,
      height: entry.height,
      x: left,
      y: top,
    };
  }

  let resizeObserver = null;
  if (ResizeObsCtor) {
    try {
      resizeObserver = new ResizeObsCtor((obsEntries) => {
        if (destroyed || !Array.isArray(obsEntries)) return;
        let invalidated = false;
        for (const obsEntry of obsEntries) {
          const target = obsEntry?.target;
          const rec = target ? entries.get(target) : null;
          if (!rec) continue;
          rec.dirty = true;
          stats.resizes += 1;
          invalidated = true;
        }
        if (invalidated && onInvalidate) onInvalidate("resize");
      });
    } catch {
      resizeObserver = null;
    }
  }

  let intersectionObserver = null;
  if (IntersectionObsCtor) {
    try {
      intersectionObserver = new IntersectionObsCtor(
        (obsEntries) => {
          if (destroyed || !Array.isArray(obsEntries)) return;
          const vp = readViewport();
          let changed = false;
          for (const obsEntry of obsEntries) {
            const target = obsEntry?.target;
            const rec = target ? entries.get(target) : null;
            if (!rec) continue;
            const nextIntersecting = Boolean(obsEntry.isIntersecting);
            const prevIntersecting = rec.intersecting;
            rec.intersecting = nextIntersecting;
            stats.intersections += 1;
            if (obsEntry.boundingClientRect) {
              storeMeasuredRect(rec, obsEntry.boundingClientRect, vp);
            } else {
              rec.dirty = true;
            }
            if (prevIntersecting !== nextIntersecting || nextIntersecting) {
              changed = true;
            }
          }
          if (changed && onInvalidate) onInvalidate("intersection");
        },
        { root: null, rootMargin, threshold: 0 }
      );
    } catch {
      intersectionObserver = null;
    }
  }

  function track(element) {
    if (destroyed || !element || typeof element !== "object") return false;
    if (entries.has(element)) return true;
    const rec = {
      rect: null,
      docLeft: null,
      docTop: null,
      width: 0,
      height: 0,
      intersecting: null, // null = unknown until IntersectionObserver fires first time
      dirty: true,
    };
    entries.set(element, rec);
    if (resizeObserver) {
      try {
        resizeObserver.observe(element);
      } catch {}
    }
    if (intersectionObserver) {
      try {
        intersectionObserver.observe(element);
      } catch {}
    }
    return true;
  }

  function untrack(element) {
    if (!element || !entries.has(element)) return false;
    entries.delete(element);
    if (resizeObserver) {
      try {
        resizeObserver.unobserve(element);
      } catch {}
    }
    if (intersectionObserver) {
      try {
        intersectionObserver.unobserve(element);
      } catch {}
    }
    return true;
  }

  function syncTracked(elements) {
    if (destroyed) return;
    const nextSet = new Set();
    if (elements) {
      for (const el of elements) {
        if (el && el.isConnected !== false) nextSet.add(el);
      }
    }
    for (const existing of Array.from(entries.keys())) {
      if (!nextSet.has(existing) || existing.isConnected === false) {
        untrack(existing);
      }
    }
    for (const el of nextSet) {
      if (!entries.has(el)) track(el);
    }
  }

  function invalidateAll() {
    for (const rec of entries.values()) {
      rec.dirty = true;
    }
  }

  function invalidateElement(element) {
    const rec = entries.get(element);
    if (rec) rec.dirty = true;
  }

  function invalidateWithin(container) {
    if (!container || typeof container.contains !== "function") {
      invalidateAll();
      return;
    }
    for (const [el, rec] of entries.entries()) {
      try {
        if (el === container || container.contains(el)) {
          rec.dirty = true;
        }
      } catch {
        rec.dirty = true;
      }
    }
  }

  function isOffscreen(element) {
    const rec = entries.get(element);
    return Boolean(rec && rec.intersecting === false);
  }

  /**
   * Reads geometry for a list of elements in ONE single read pass.
   * Offscreen elements (known via IntersectionObserver) with a valid cached
   * document-space rect do NOT call getBoundingClientRect() on scroll.
   */
  function measureBatch(elements, opts = {}) {
    const forceAll = Boolean(opts.forceAll);
    const vp = readViewport();
    const rectMap = new Map();
    if (!elements) return { viewport: vp, rects: rectMap };

    for (const el of elements) {
      if (!el || el.isConnected === false || typeof el.getBoundingClientRect !== "function") {
        continue;
      }
      if (rectMap.has(el)) continue;

      let rec = entries.get(el);
      if (!rec) {
        track(el);
        rec = entries.get(el);
      }

      // Fast path: IntersectionObserver confirmed element is offscreen and not resized.
      // Derive viewport-relative coordinates in O(1) without touching getBoundingClientRect()!
      if (!forceAll && rec && rec.intersecting === false && !rec.dirty && rec.docLeft !== null) {
        const projected = projectCachedRect(rec, vp);
        if (projected) {
          stats.culledOffscreen += 1;
          stats.cacheHits += 1;
          rectMap.set(el, { rect: projected, offscreen: true, cached: true });
          continue;
        }
      }

      // Live read path (onscreen, newly tracked, or resized)
      stats.reads += 1;
      const raw = el.getBoundingClientRect();
      const measured = storeMeasuredRect(rec, raw, vp);
      if (measured) {
        const off = rec ? rec.intersecting === false : false;
        rectMap.set(el, { rect: measured, offscreen: off, cached: false });
      }
    }

    return { viewport: vp, rects: rectMap };
  }

  function measureOne(element, opts = {}) {
    if (!element) return null;
    const { viewport, rects } = measureBatch([element], opts);
    const hit = rects.get(element);
    return hit ? { ...hit, viewport } : null;
  }

  function getStats() {
    return { ...stats, tracked: entries.size };
  }

  function resetStats() {
    stats.reads = 0;
    stats.cacheHits = 0;
    stats.culledOffscreen = 0;
    stats.resizes = 0;
    stats.intersections = 0;
  }

  function destroy() {
    destroyed = true;
    if (resizeObserver) {
      try {
        resizeObserver.disconnect();
      } catch {}
      resizeObserver = null;
    }
    if (intersectionObserver) {
      try {
        intersectionObserver.disconnect();
      } catch {}
      intersectionObserver = null;
    }
    entries.clear();
  }

  return {
    track,
    untrack,
    syncTracked,
    invalidateAll,
    invalidateElement,
    invalidateWithin,
    isOffscreen,
    measureBatch,
    measureOne,
    readViewport,
    getStats,
    resetStats,
    destroy,
  };
}

  exports.toTranslate3d = toTranslate3d;
  exports.applyTransformPos = applyTransformPos;
  exports.applyTransformBox = applyTransformBox;
  exports.normalizeRect = normalizeRect;
  exports.createReadWriteBatcher = createReadWriteBatcher;
  exports.createLayoutCache = createLayoutCache;
  };

  __mods["ui/icons.js"] = function(__req, exports) {
const ICONS = Object.freeze({
  brand: '<path d="M5 19L19 5M14 5h5v5M5 10V5h5M19 14v5h-5"/>',
  grip: '<circle cx="9" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.3" fill="currentColor" stroke="none"/>',
  comment: '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8Z"/>',
  sliders: '<line x1="4" y1="7" x2="20" y2="7"/><circle cx="9" cy="7" r="2.2"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="15" cy="17" r="2.2"/>',
  draw: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  group: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 17.5h7M17.5 14v7"/>',
  ruler: '<path d="M21.3 8.7 15.3 2.7a1 1 0 0 0-1.4 0L2.7 13.9a1 1 0 0 0 0 1.4l6 6a1 1 0 0 0 1.4 0l11.2-11.2a1 1 0 0 0 0-1.4Z"/><path d="m7.5 9.5 2 2M10.5 6.5l2 2M13.5 12.5l2 2"/>',
  audit: '<path d="M12 3 4 7v5c0 5 3.5 8.5 8 9.8 4.5-1.3 8-4.8 8-9.8V7l-8-4Z"/><path d="m9.5 12.2 1.8 1.8 3.7-4"/>',
  ledger: '<path d="M4 6h16M4 12h10M4 18h13"/><circle cx="18.5" cy="12" r="2"/>',
  viewport: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  themeDark: '<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z"/>',
  themeLight: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  themeHc: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18a9 9 0 0 0 0-18Z" fill="currentColor" stroke="none"/>',
  eye: '<path d="M2 12s3.8-7 10-7 10 7 10 7-3.8 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M17.9 17.9A10.1 10.1 0 0 1 12 19c-6.2 0-10-7-10-7a18.5 18.5 0 0 1 5.1-5.9M9.9 4.2A9.1 9.1 0 0 1 12 4c6.2 0 10 7 10 7a18.5 18.5 0 0 1-2.2 3.2"/><path d="m2 2 20 20"/>',
  minimize: '<path d="M5 12h14"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 19v3"/>',
  undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
  redo: '<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
  focus: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  duplicate: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4Z"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7.1-7.1l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7.1 7.1l1.7-1.7"/>',
  unlink: '<path d="m18.8 12.2 1.7-1.7a5 5 0 0 0-7.1-7.1l-1.7 1.7M5.2 11.8l-1.7 1.7a5 5 0 0 0 7.1 7.1l1.7-1.7M2 2l20 20"/>',
  eyedropper: '<path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3Z"/>',
  pointer: '<path d="m4 4 7 17 2.5-7.5L21 11Z"/>',
  arrow: '<path d="M5 19 19 5M10 5h9v9"/>',
  line: '<path d="M5 19 19 5"/>',
  rect: '<rect x="4" y="5" width="16" height="14" rx="2"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="9" ry="6.5"/>',
  step: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M10 10l2-2"/>',
  text: '<path d="M4 7V4h16v3M9 20h6M12 4v16"/>',
  eraser: '<path d="m7 21-4.3-4.3a2 2 0 0 1 0-2.8l9.9-9.9a2 2 0 0 1 2.8 0l5.9 5.9a2 2 0 0 1 0 2.8L13 21Z"/><path d="M22 21H7"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  spark: '<path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2Z"/>',
  compare: '<rect x="3" y="4" width="18" height="16" rx="2"/><line x1="12" y1="2" x2="12" y2="22"/><path d="m9 10-2 2 2 2M15 10l2 2-2 2"/>',
  layers: '<path d="m12 2 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>',
  record: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
  video: '<rect x="2.5" y="6" width="14" height="12" rx="2"/><path d="m16.5 10.5 5-3v9l-5-3Z"/>',
  activity: '<path d="M3 12h4l2.5-6 5 12 2.5-6H21"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  unlock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.4-2"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15-5-5L5 20"/>',
  more: '<circle cx="5.5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  redact: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 5v14M13 5v14M18 5v14M3 10h18M3 14h18" opacity="0.65"/><path d="m3 19 18-14"/>',
  magnet: '<path d="M6 15V7a6 6 0 0 1 12 0v8"/><path d="M6 15a2 2 0 0 0 4 0v-4M14 11v4a2 2 0 0 0 4 0"/><path d="M6 11h4M14 11h4"/>',
  stepArrow: '<circle cx="6.5" cy="17.5" r="3.5"/><path d="M9.5 14.5 19 5M13 5h6v6"/>',
});

  exports.ICONS = ICONS;
  };

  __mods["ui/dom-builder.js"] = function(__req, exports) {
const { ICONS } = __req("ui/icons.js");

const SVG_NS = "http://www.w3.org/2000/svg";

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  if (attrs && typeof attrs === "object") {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class" || k === "className") {
        node.className = String(v);
      } else if (k === "text") {
        node.textContent = String(v);
      } else if (k === "style" && typeof v === "object") {
        Object.assign(node.style, v);
      } else if (k === "dataset" && typeof v === "object") {
        for (const [dk, dv] of Object.entries(v)) {
          if (dv != null) node.dataset[dk] = String(dv);
        }
      } else if (k.startsWith("on") && typeof v === "function") {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (v === true) {
        node.setAttribute(k, "");
      } else {
        node.setAttribute(k, String(v));
      }
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null || child === false) continue;
    if (typeof child === "string" || typeof child === "number") {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

function clear(node) {
  if (!node) return;
  while (node.firstChild) node.removeChild(node.firstChild);
}

function svgIcon(name, size = 16) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = ICONS[name] || ICONS.spark;
  return svg;
}

function makeDraggable(card, handle, onMoved) {
  if (!card || !handle) return () => {};
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let origLeft = 0;
  let origTop = 0;

  function onDown(ev) {
    if (ev.button !== 0) return;
    if (ev.target.closest("button, input, textarea, select")) return;
    dragging = true;
    const rect = card.getBoundingClientRect();
    startX = ev.clientX;
    startY = ev.clientY;
    origLeft = rect.left;
    origTop = rect.top;
    card.style.right = "auto";
    card.style.bottom = "auto";
    card.style.left = `${origLeft}px`;
    card.style.top = `${origTop}px`;
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    ev.preventDefault();
  }

  function onMove(ev) {
    if (!dragging) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = card.offsetWidth || 320;
    const h = card.offsetHeight || 200;
    const nextLeft = Math.max(8, Math.min(vw - w - 8, origLeft + (ev.clientX - startX)));
    const nextTop = Math.max(8, Math.min(vh - Math.min(h, 80) - 8, origTop + (ev.clientY - startY)));
    card.style.left = `${Math.round(nextLeft)}px`;
    card.style.top = `${Math.round(nextTop)}px`;
    if (onMoved) onMoved(nextLeft, nextTop);
  }

  function onUp() {
    if (!dragging) return;
    dragging = false;
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
  }

  handle.addEventListener("pointerdown", onDown);
  return () => {
    handle.removeEventListener("pointerdown", onDown);
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
  };
}

function installScrub(labelEl, getVal, setVal, step = 1, onCommit) {
  if (!labelEl) return;
  labelEl.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    const startX = ev.clientX;
    const startVal = Number(getVal()) || 0;
    let changed = false;
    ev.preventDefault();
    const onMove = (mEv) => {
      const mult = mEv.shiftKey ? 10 : mEv.altKey ? 0.1 : 1;
      const dx = Math.round((mEv.clientX - startX) / 2);
      const next = Math.round((startVal + dx * step * mult) * 100) / 100;
      changed = true;
      setVal(next);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      if (changed && typeof onCommit === "function") onCommit();
    };
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
  });
}

function installInputScrub(inputEl, { getVal, setVal, onCommit, step = 1, min = -Infinity, max = Infinity }) {
  if (!inputEl) return;
  const DRAG_THRESHOLD = 3;

  inputEl.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    // If already focused for typing, let normal text selection work unless dragged from edge
    const wasFocused = document.activeElement === inputEl || (inputEl.getRootNode && inputEl.getRootNode().activeElement === inputEl);
    if (wasFocused) return;

    const startX = ev.clientX;
    const startVal = Number(getVal()) || 0;
    let scrubbing = false;
    let prevCursor = "";

    ev.preventDefault();

    const onMove = (mEv) => {
      const rawDx = mEv.clientX - startX;
      if (!scrubbing && Math.abs(rawDx) < DRAG_THRESHOLD) return;
      if (!scrubbing) {
        scrubbing = true;
        inputEl.classList.add("is-scrubbing");
        prevCursor = document.body.style.cursor;
        document.body.style.cursor = "ew-resize";
      }
      const mult = mEv.shiftKey ? 10 : mEv.altKey ? 0.1 : 1;
      const dx = Math.round(rawDx / 2);
      const rawNext = Math.round((startVal + dx * step * mult) * 100) / 100;
      const clamped = Math.max(min, Math.min(max, rawNext));
      setVal(clamped);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      if (scrubbing) {
        inputEl.classList.remove("is-scrubbing");
        document.body.style.cursor = prevCursor;
        if (typeof onCommit === "function") onCommit();
      } else {
        inputEl.focus();
        if (typeof inputEl.select === "function") inputEl.select();
      }
    };

    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
  });

  inputEl.addEventListener("keydown", (ev) => {
    if (ev.key !== "ArrowUp" && ev.key !== "ArrowDown") return;
    ev.preventDefault();
    const dir = ev.key === "ArrowUp" ? 1 : -1;
    const mult = ev.shiftKey ? 10 : ev.altKey ? 0.1 : 1;
    const cur = Number(getVal()) || 0;
    const rawNext = Math.round((cur + dir * step * mult) * 100) / 100;
    const clamped = Math.max(min, Math.min(max, rawNext));
    setVal(clamped);
    if (typeof onCommit === "function") onCommit();
  });
}

async function copyText(text) {
  const str = String(text || "");
  if (!str) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(str);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = str;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    return true;
  } catch {
    return false;
  }
}

  exports.el = el;
  exports.clear = clear;
  exports.svgIcon = svgIcon;
  exports.makeDraggable = makeDraggable;
  exports.installScrub = installScrub;
  exports.installInputScrub = installInputScrub;
  exports.copyText = copyText;
  };

  __mods["ui/toasts.js"] = function(__req, exports) {
// SPDX-License-Identifier: MIT
// Lightweight toast notification stack kept in the core overlay bundle.

const { el } = __req("ui/dom-builder.js");

function createToastManager(root) {
  const stack = el("div", { class: "rl-toast-stack", role: "status", "aria-live": "polite" });
  root.appendChild(stack);
  let seq = 1;
  const active = new Map();

  function dismiss(id) {
    const entry = active.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    entry.node.remove();
    active.delete(id);
  }

  function show(message, opts = {}) {
    const id = seq++;
    const duration = Number.isFinite(opts.duration) ? opts.duration : opts.action ? 5200 : 2800;
    const node = el("div", { class: "rl-toast" }, [
      el("span", { text: message }),
      opts.action
        ? el("button", {
            class: "rl-toast-action",
            type: "button",
            text: opts.actionLabel || "Undo",
            onClick: () => {
              dismiss(id);
              opts.action();
            },
          })
        : null,
    ]);
    stack.appendChild(node);
    const timer = setTimeout(() => dismiss(id), duration);
    active.set(id, { node, timer });
    while (active.size > 3) {
      const oldest = active.keys().next().value;
      dismiss(oldest);
    }
    return id;
  }

  return {
    show,
    dismiss,
    destroy() {
      for (const id of Array.from(active.keys())) dismiss(id);
      stack.remove();
    },
  };
}

  exports.createToastManager = createToastManager;
  };

  __mods["ui/reticle.js"] = function(__req, exports) {
const { el, clear } = __req("ui/dom-builder.js");
const { quickLabel } = __req("core/dom.js");
const { inspectElementSource } = __req("core/component-source.js");
const { roundPx, boxModelOf, marginBandsFor, paddingBandsFor, gapBandsFor, measureBetween } = __req("core/geometry.js");
function getWorkbenchAnalyzers() {
  const rt = globalThis.__LR_RUNTIME__;
  if (rt && typeof rt.hasModule === "function" && rt.hasModule("core/workbench-engine.js")) {
    return rt.req("core/workbench-engine.js");
  }
  return null;
}
const { createLayoutCache, createReadWriteBatcher, applyTransformPos, applyTransformBox, toTranslate3d } = __req("core/layout-cache.js");

function createReticle(root) {
  const layer = el("div", { class: "rl-reticle-layer" });
  const layoutBox = el("div", { class: "rl-layout-overlay" });
  const bandsBox = el("div");
  const guidesBox = el("div");
  const groupBox = el("div");
  const reticle = el("div", { class: "rl-reticle", style: { display: "none" } }, [
    el("span", { class: "rl-bracket nw" }),
    el("span", { class: "rl-bracket ne" }),
    el("span", { class: "rl-bracket sw" }),
    el("span", { class: "rl-bracket se" }),
  ]);
  const loupe = el("div", { class: "rl-loupe", style: { display: "none" } });

  layer.appendChild(layoutBox);
  layer.appendChild(bandsBox);
  layer.appendChild(groupBox);
  layer.appendChild(reticle);
  layer.appendChild(guidesBox);
  layer.appendChild(loupe);
  root.appendChild(layer);

  const reticleState = { x: NaN, y: NaN, w: NaN, h: NaN, visible: false, isGroup: false };
  const loupeState = { x: NaN, y: NaN, visible: false };

  let activeHoverTarget = null;
  let activeHoverOpts = {};
  let activeLayoutTarget = null;
  let activeGroupElements = [];
  let viewportListenersBound = false;
  let instantTimer = 0;

  const batcher = createReadWriteBatcher();

  const layoutCache = createLayoutCache({
    rootMargin: "120px 120px 120px 120px",
    onInvalidate() {
      scheduleTrackedRefresh(false);
    },
  });

  function syncObservedTargets() {
    const tracked = [];
    if (activeHoverTarget && activeHoverTarget.isConnected) tracked.push(activeHoverTarget);
    if (activeHoverOpts?.measureRef && activeHoverOpts.measureRef.isConnected) {
      tracked.push(activeHoverOpts.measureRef);
    }
    if (activeLayoutTarget && activeLayoutTarget.isConnected) tracked.push(activeLayoutTarget);
    for (let i = 0; i < activeGroupElements.length; i += 1) {
      const node = activeGroupElements[i];
      if (node && node.isConnected) tracked.push(node);
    }
    layoutCache.syncTracked(tracked);
    if (tracked.length > 0) bindViewportListeners();
    else unbindViewportListeners();
  }

  function markReticleInstant() {
    reticle.classList.add("is-instant");
    if (instantTimer) clearTimeout(instantTimer);
    instantTimer = setTimeout(() => {
      instantTimer = 0;
      reticle.classList.remove("is-instant");
    }, 120);
  }

  function onViewportScroll(ev) {
    const target = ev?.target;
    if (
      target &&
      target !== document &&
      target !== window &&
      target !== document.documentElement &&
      target !== document.body
    ) {
      layoutCache.invalidateWithin(target);
    }
    markReticleInstant();
    scheduleTrackedRefresh(false);
  }

  function onViewportResize() {
    layoutCache.invalidateAll();
    markReticleInstant();
    scheduleTrackedRefresh(true);
  }

  function bindViewportListeners() {
    if (viewportListenersBound) return;
    viewportListenersBound = true;
    window.addEventListener("scroll", onViewportScroll, { passive: true, capture: true });
    window.addEventListener("resize", onViewportResize, { passive: true });
  }

  function unbindViewportListeners() {
    if (!viewportListenersBound) return;
    viewportListenersBound = false;
    window.removeEventListener("scroll", onViewportScroll, true);
    window.removeEventListener("resize", onViewportResize);
  }

  function scheduleTrackedRefresh(forceAll = false) {
    if (activeLayoutTarget) {
      batcher.schedule(
        "layout-overlay",
        () => readLayoutOverlay(activeLayoutTarget, forceAll),
        (frame) => writeLayoutOverlay(frame)
      );
    }
    if (activeHoverTarget) {
      batcher.schedule(
        "hover",
        () => readHoverFrame(activeHoverTarget, activeHoverOpts, forceAll),
        (frame) => writeHoverFrame(frame)
      );
    }
    if (activeGroupElements.length > 0) {
      batcher.schedule(
        "group",
        () => readGroupSelection(activeGroupElements, forceAll),
        (rects) => writeGroupSelection(rects)
      );
    }
  }

  // ─── LAYOUT OVERLAY (READ-THEN-WRITE + TRANSLATE3D) ───

  function readLayoutOverlay(target, forceAll = true) {
    if (!target || !target.isConnected || typeof target.getBoundingClientRect !== "function") {
      return null;
    }
    const measured = layoutCache.measureOne(target, { forceAll });
    if (!measured || !measured.rect || measured.offscreen) return null;
    const rect = measured.rect;
    if (rect.width <= 0 || rect.height <= 0) return null;

    const cs = window.getComputedStyle(target);
    if (!cs) return null;
    const disp = String(cs.display || "").toLowerCase();
    const isGrid = disp === "grid" || disp === "inline-grid";
    const isFlex = disp === "flex" || disp === "inline-flex";
    if (!isGrid && !isFlex) return null;

    const styles = {
      gridTemplateColumns: cs.gridTemplateColumns,
      gridTemplateRows: cs.gridTemplateRows,
      flexDirection: cs.flexDirection,
      flexWrap: cs.flexWrap,
      justifyContent: cs.justifyContent,
      alignItems: cs.alignItems,
      gap: cs.gap,
      columnGap: cs.columnGap,
      rowGap: cs.rowGap,
      paddingTop: cs.paddingTop,
      paddingRight: cs.paddingRight,
      paddingBottom: cs.paddingBottom,
      paddingLeft: cs.paddingLeft,
      borderTopWidth: cs.borderTopWidth,
      borderRightWidth: cs.borderRightWidth,
      borderBottomWidth: cs.borderBottomWidth,
      borderLeftWidth: cs.borderLeftWidth,
    };

    const summaryTop = rect.top > 28 ? Math.round(rect.top - 24) : Math.round(rect.top + 4);
    const summaryLeft = Math.max(8, Math.min(measured.viewport.width - 260, Math.round(rect.left)));

    const wb = getWorkbenchAnalyzers();
    if (!wb) return null;

    if (isGrid) {
      const data = wb.computeGridTrackOverlay(rect, styles);
      if (!data) return null;
      return { kind: "grid", rect, data, summaryLeft, summaryTop };
    }

    const childRects = [];
    const children = target.children || [];
    for (let i = 0; i < children.length; i += 1) {
      const ch = children[i];
      if (ch && ch.nodeType === 1 && typeof ch.getBoundingClientRect === "function") {
        childRects.push(ch.getBoundingClientRect());
      }
    }
    const data = wb.computeFlexOverlay(rect, childRects, styles);
    if (!data) return null;
    return { kind: "flex", rect, data, summaryLeft, summaryTop };
  }

  function writeLayoutOverlay(frame) {
    clear(layoutBox);
    if (!frame) return false;

    const frag = document.createDocumentFragment();
    const { rect, data, summaryLeft, summaryTop } = frame;

    if (frame.kind === "grid") {
      frag.appendChild(
        el("div", {
          class: "rl-lo-frame is-grid",
          style: {
            transform: toTranslate3d(rect.left, rect.top),
            width: `${Math.round(rect.width)}px`,
            height: `${Math.round(rect.height)}px`,
          },
        })
      );

      for (const col of data.columns) {
        if (col.width < 2 || col.height < 2) continue;
        const badgeText = col.width >= 68 ? `${col.index} · ${col.sizePx}px` : String(col.index);
        frag.appendChild(
          el(
            "div",
            {
              class: "rl-lo-track is-col",
              style: {
                transform: toTranslate3d(col.left, col.top),
                width: `${col.width}px`,
                height: `${col.height}px`,
              },
            },
            [col.width >= 26 ? el("span", { class: "rl-lo-track-badge is-col", text: badgeText }) : null]
          )
        );
      }

      if (data.rows.length > 1) {
        for (const row of data.rows) {
          if (row.height < 2 || row.width < 2) continue;
          frag.appendChild(
            el(
              "div",
              {
                class: "rl-lo-track is-row",
                style: {
                  transform: toTranslate3d(row.left, row.top),
                  width: `${row.width}px`,
                  height: `${row.height}px`,
                },
              },
              [row.height >= 26 ? el("span", { class: "rl-lo-track-badge is-row", text: `R${row.index} · ${row.sizePx}px` }) : null]
            )
          );
        }
      }

      for (const g of data.colGaps) {
        frag.appendChild(
          el("div", {
            class: "rl-lo-gap is-grid",
            text: g.width >= 16 && g.height >= 16 ? `${g.gapPx}` : "",
            style: {
              transform: toTranslate3d(g.left, g.top),
              width: `${g.width}px`,
              height: `${g.height}px`,
            },
          })
        );
      }

      for (const g of data.rowGaps) {
        frag.appendChild(
          el("div", {
            class: "rl-lo-gap is-grid",
            text: g.height >= 14 && g.width >= 24 ? `${g.gapPx}` : "",
            style: {
              transform: toTranslate3d(g.left, g.top),
              width: `${g.width}px`,
              height: `${g.height}px`,
            },
          })
        );
      }

      frag.appendChild(
        el("div", {
          class: "rl-lo-summary is-grid",
          text: data.summary,
          style: { transform: toTranslate3d(summaryLeft, summaryTop) },
        })
      );
      layoutBox.appendChild(frag);
      return true;
    }

    // Flex container overlay
    frag.appendChild(
      el("div", {
        class: "rl-lo-frame is-flex",
        style: {
          transform: toTranslate3d(rect.left, rect.top),
          width: `${Math.round(rect.width)}px`,
          height: `${Math.round(rect.height)}px`,
        },
      })
    );

    if (data.crossLine) {
      frag.appendChild(
        el("div", {
          class: `rl-lo-axis-line is-${data.crossLine.orientation}`,
          style: {
            transform: toTranslate3d(data.crossLine.left, data.crossLine.top),
            width: `${Math.max(1, data.crossLine.width)}px`,
            height: `${Math.max(1, data.crossLine.height)}px`,
          },
        })
      );
    }

    for (const item of data.items) {
      frag.appendChild(
        el("div", {
          class: "rl-lo-flex-item",
          style: {
            transform: toTranslate3d(item.left, item.top),
            width: `${item.width}px`,
            height: `${item.height}px`,
          },
        })
      );
    }

    for (const g of data.gaps) {
      const showLbl = (g.width >= 14 && g.height >= 12) || (g.height >= 14 && g.width >= 12);
      frag.appendChild(
        el("div", {
          class: "rl-lo-gap is-flex",
          text: showLbl ? `${g.gapPx}` : "",
          style: {
            transform: toTranslate3d(g.left, g.top),
            width: `${g.width}px`,
            height: `${g.height}px`,
          },
        })
      );
    }

    const alignTag = data.alignItems && data.alignItems !== "normal" ? ` · ${data.alignItems}` : "";
    frag.appendChild(
      el("div", {
        class: "rl-lo-summary is-flex",
        text: `${data.summary}${alignTag}`,
        style: { transform: toTranslate3d(summaryLeft, summaryTop) },
      })
    );
    layoutBox.appendChild(frag);
    return true;
  }

  function clearLayoutOverlay() {
    activeLayoutTarget = null;
    batcher.cancel("layout-overlay");
    clear(layoutBox);
    syncObservedTargets();
  }

  function showLayoutOverlay(target) {
    if (!target || !target.isConnected) {
      clearLayoutOverlay();
      return false;
    }
    activeLayoutTarget = target;
    syncObservedTargets();
    batcher.cancel("layout-overlay");
    const frame = readLayoutOverlay(target, true);
    return writeLayoutOverlay(frame);
  }

  function refreshLayoutOverlay() {
    if (!activeLayoutTarget) return false;
    batcher.cancel("layout-overlay");
    const frame = readLayoutOverlay(activeLayoutTarget, true);
    return writeLayoutOverlay(frame);
  }

  // ─── HOVER RETICLE + LOUPE + BOX MODEL + GUIDES (READ-THEN-WRITE) ───

  function hide() {
    activeHoverTarget = null;
    activeHoverOpts = {};
    batcher.cancel("hover");
    if (reticleState.visible) {
      reticle.style.display = "none";
      reticleState.visible = false;
    }
    if (loupeState.visible) {
      loupe.style.display = "none";
      loupeState.visible = false;
    }
    clear(bandsBox);
    clear(guidesBox);
    syncObservedTargets();
  }

  function readHoverFrame(target, opts = {}, forceAll = true) {
    if (!target || !target.isConnected || typeof target.getBoundingClientRect !== "function") {
      return null;
    }

    const batchTargets = [target];
    const hasMeasureRef =
      opts.measureRef &&
      opts.measureRef !== target &&
      opts.measureRef.isConnected &&
      typeof opts.measureRef.getBoundingClientRect === "function";
    if (hasMeasureRef) batchTargets.push(opts.measureRef);

    // ALL layout/style reads in ONE uninterrupted read phase
    const { viewport, rects } = layoutCache.measureBatch(batchTargets, { forceAll });
    const targetHit = rects.get(target);
    if (!targetHit || !targetHit.rect) return null;
    const r = targetHit.rect;
    if (r.width === 0 && r.height === 0) return null;

    const label = quickLabel(target);
    const source = inspectElementSource(target);
    const comp = source?.component || "";
    const shortLoc = source?.shortLocation || "";
    const cs = window.getComputedStyle(target);
    const fontSize = cs ? cs.fontSize : "";
    const dims = `${roundPx(r.width)} × ${roundPx(r.height)} px`;

    const loupeH = 46;
    const row1Chars = label.length + (comp ? comp.length + 5 : 0);
    const row2Chars =
      dims.length +
      (fontSize ? fontSize.length + 3 : 0) +
      (shortLoc ? shortLoc.length + 4 : 0) +
      (source?.rsc ? 5 : 0);
    const loupeW = Math.min(390, Math.max(160, Math.max(row1Chars, row2Chars) * 6.9 + 28));
    let lx = r.left;
    let ly = r.top - loupeH - 8;
    if (ly < 8) ly = r.bottom + 8;
    if (ly + loupeH > viewport.height - 8) ly = Math.max(8, r.top + 8);
    if (lx + loupeW > viewport.width - 8) lx = Math.max(8, viewport.width - loupeW - 8);
    if (lx < 8) lx = 8;

    let bands = null;
    if (opts.rulerOn || opts.mode === "adjust") {
      const bm = boxModelOf(target);
      if (bm) {
        bands = {
          margin: marginBandsFor(r, bm),
          padding: paddingBandsFor(r, bm),
          gap: gapBandsFor(target, bm),
        };
      }
    }

    let guides = null;
    if (hasMeasureRef) {
      const refHit = rects.get(opts.measureRef);
      if (refHit && refHit.rect) {
        guides = measureBetween(r, refHit.rect);
      }
    }

    return {
      r,
      mode: opts.mode || "",
      label,
      comp,
      shortLoc,
      rsc: Boolean(source?.rsc),
      dims,
      fontSize,
      lx,
      ly,
      bands,
      guides,
    };
  }

  function createBandEl(band, cls) {
    if (band.width < 1 || band.height < 1) return null;
    const showVal =
      band.value >= 4 &&
      ((band.width >= 18 && band.height >= 12) || (band.height >= 18 && band.width >= 12));
    return el("div", {
      class: `rl-band ${cls}`,
      text: showVal ? String(band.value) : "",
      style: {
        transform: toTranslate3d(band.left, band.top),
        width: `${Math.round(band.width)}px`,
        height: `${Math.round(band.height)}px`,
      },
    });
  }

  function writeHoverFrame(frame) {
    if (!frame) {
      if (reticleState.visible) {
        reticle.style.display = "none";
        reticleState.visible = false;
      }
      if (loupeState.visible) {
        loupe.style.display = "none";
        loupeState.visible = false;
      }
      clear(bandsBox);
      clear(guidesBox);
      return;
    }

    const { r, mode, label, comp, shortLoc, rsc, dims, fontSize, lx, ly, bands, guides } = frame;

    const isGroup = mode === "group";
    if (reticleState.isGroup !== isGroup) {
      reticle.classList.toggle("is-group", isGroup);
      reticleState.isGroup = isGroup;
    }
    applyTransformBox(reticle, r.left, r.top, r.width, r.height, reticleState);
    if (!reticleState.visible) {
      reticle.style.display = "block";
      reticleState.visible = true;
    }

    // Dual-row optical Loupe HUD
    clear(loupe);
    const loupeFrag = document.createDocumentFragment();
    loupeFrag.appendChild(
      el("div", { class: "rl-loupe-row1" }, [
        el("span", { text: label }),
        comp ? el("span", { class: "rl-loupe-comp", text: `· <${comp}>` }) : null,
      ])
    );
    loupeFrag.appendChild(
      el("div", { class: "rl-loupe-row2" }, [
        shortLoc ? el("span", { class: "rl-loupe-src", text: shortLoc }) : null,
        rsc ? el("span", { class: "rl-loupe-rsc", text: "RSC" }) : null,
        el("span", { text: dims }),
        fontSize ? el("span", { text: `· ${fontSize}` }) : null,
      ])
    );
    loupe.appendChild(loupeFrag);
    applyTransformPos(loupe, lx, ly, loupeState);
    if (!loupeState.visible) {
      loupe.style.display = "flex";
      loupeState.visible = true;
    }

    // Box-Model overlay bands (single fragment commit)
    clear(bandsBox);
    if (bands) {
      const bandFrag = document.createDocumentFragment();
      for (const b of bands.margin) {
        const node = createBandEl(b, "rl-band-margin");
        if (node) bandFrag.appendChild(node);
      }
      for (const b of bands.padding) {
        const node = createBandEl(b, "rl-band-padding");
        if (node) bandFrag.appendChild(node);
      }
      for (const b of bands.gap) {
        const node = createBandEl(b, "rl-band-gap");
        if (node) bandFrag.appendChild(node);
      }
      bandsBox.appendChild(bandFrag);
    }

    // Alt-hold Figma-style spacing guides (single fragment commit)
    clear(guidesBox);
    if (guides && guides.length > 0) {
      const guideFrag = document.createDocumentFragment();
      for (const seg of guides) {
        if (seg.axis === "h") {
          const w = Math.max(1, seg.end - seg.start);
          guideFrag.appendChild(
            el("div", {
              class: "rl-guide",
              style: {
                transform: toTranslate3d(seg.start, seg.y),
                width: `${Math.round(w)}px`,
                height: "1.5px",
              },
            })
          );
          guideFrag.appendChild(
            el("div", {
              class: "rl-guide-label",
              text: `${seg.distance}px`,
              style: {
                transform: `${toTranslate3d((seg.start + seg.end) / 2, seg.y)} translate(-50%, -50%)`,
              },
            })
          );
        } else {
          const h = Math.max(1, seg.end - seg.start);
          guideFrag.appendChild(
            el("div", {
              class: "rl-guide",
              style: {
                transform: toTranslate3d(seg.x, seg.start),
                width: "1.5px",
                height: `${Math.round(h)}px`,
              },
            })
          );
          guideFrag.appendChild(
            el("div", {
              class: "rl-guide-label",
              text: `${seg.distance}px`,
              style: {
                transform: `${toTranslate3d(seg.x, (seg.start + seg.end) / 2)} translate(-50%, -50%)`,
              },
            })
          );
        }
      }
      guidesBox.appendChild(guideFrag);
    }
  }

  function showHover(target, opts = {}) {
    if (!target || typeof target.getBoundingClientRect !== "function") {
      hide();
      return;
    }
    activeHoverTarget = target;
    activeHoverOpts = opts || {};
    syncObservedTargets();
    batcher.cancel("hover");
    const frame = readHoverFrame(target, activeHoverOpts, true);
    writeHoverFrame(frame);
  }

  // ─── GROUP SELECTION OUTLINES (READ-THEN-WRITE + TRANSLATE3D) ───

  function readGroupSelection(elements, forceAll = true) {
    const valid = elements.filter((node) => node && node.isConnected && typeof node.getBoundingClientRect === "function");
    if (valid.length === 0) return [];
    const { rects } = layoutCache.measureBatch(valid, { forceAll });
    const out = [];
    for (let i = 0; i < valid.length; i += 1) {
      const hit = rects.get(valid[i]);
      if (!hit || !hit.rect || hit.offscreen) continue;
      if (hit.rect.width === 0 && hit.rect.height === 0) continue;
      out.push({ rect: hit.rect, index: i + 1 });
    }
    return out;
  }

  function writeGroupSelection(items) {
    clear(groupBox);
    if (!items || items.length === 0) return;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < items.length; i += 1) {
      const { rect, index } = items[i];
      frag.appendChild(
        el(
          "div",
          {
            class: "rl-group-outline",
            style: {
              transform: toTranslate3d(rect.left, rect.top),
              width: `${Math.round(rect.width)}px`,
              height: `${Math.round(rect.height)}px`,
            },
          },
          [el("span", { class: "rl-group-index", text: String(index) })]
        )
      );
    }
    groupBox.appendChild(frag);
  }

  function renderGroupSelection(elements = []) {
    activeGroupElements = Array.isArray(elements) ? elements.slice() : [];
    syncObservedTargets();
    batcher.cancel("group");
    const items = readGroupSelection(activeGroupElements, true);
    writeGroupSelection(items);
  }

  function pulseElement(target, variant = "") {
    if (!target || typeof target.getBoundingClientRect !== "function") return;
    const r = target.getBoundingClientRect();
    const ring = el("div", {
      class: variant === "fix" ? "rl-radar-ring is-fix" : "rl-radar-ring",
      style: {
        transform: toTranslate3d(r.left - 4, r.top - 4),
        width: `${Math.round(r.width + 8)}px`,
        height: `${Math.round(r.height + 8)}px`,
      },
    });
    layer.appendChild(ring);
    setTimeout(() => ring.remove(), 880);
  }

  return {
    showHover,
    hide,
    showLayoutOverlay,
    refreshLayoutOverlay,
    clearLayoutOverlay,
    renderGroupSelection,
    pulseElement,
    getCacheStats: () => layoutCache.getStats(),
    destroy() {
      if (instantTimer) {
        clearTimeout(instantTimer);
        instantTimer = 0;
      }
      activeHoverTarget = null;
      activeHoverOpts = {};
      activeLayoutTarget = null;
      activeGroupElements = [];
      batcher.cancel();
      unbindViewportListeners();
      layoutCache.destroy();
      layer.remove();
    },
  };
}

  exports.createReticle = createReticle;
  };

  __mods["ui/magnetic-dock.js"] = function(__req, exports) {
const { el } = __req("ui/dom-builder.js");
const { TOOLBAR_DOCKS } = __req("core/store.js");
const { computeDockRect, stepDockTilt } = __req("core/geometry.js");
const { createFrameScheduler } = __req("core/raf.js");

const DOCK_LABEL_KEYS = {
  "top-left": ["mainToolbarDockTopLeft", "Top left"],
  "top-center": ["mainToolbarDockTopCenter", "Top center"],
  "top-right": ["mainToolbarDockTopRight", "Top right"],
  "bottom-left": ["mainToolbarDockBottomLeft", "Bottom left"],
  "bottom-center": ["mainToolbarDockBottomCenter", "Bottom center"],
  "bottom-right": ["mainToolbarDockBottomRight", "Bottom right"],
};

const DOCK_HYSTERESIS = 26;
const MAGNET_RADIUS = 260;
const TETHER_BASE_WIDTH = 1000;
const MOVE_LISTENER_OPTS = { capture: true, passive: true };
const PASSIVE_LISTENER_OPTS = { passive: true };

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function createMagneticDockController(
  root,
  {
    wrap,
    inner,
    barEl,
    getDock,
    setDock,
    defaultDock = "bottom-center",
    t,
    getAvoidDock = null,
    onDragStart = null,
    onDragEnd = null,
  }
) {
  const dropzones = el("div", { class: "rl-dropzones", "aria-hidden": "true" });
  const dropScrim = el("div", { class: "rl-drop-scrim" });
  dropzones.appendChild(dropScrim);

  const tetherLine = el("div", { class: "rl-dock-tether-line" });
  const tetherEndDot = el("div", { class: "rl-dock-tether-dot" });
  dropzones.appendChild(tetherLine);
  dropzones.appendChild(tetherEndDot);

  const zoneMap = new Map();
  for (const pos of TOOLBAR_DOCKS) {
    const z = el("div", { class: "rl-dropzone", dataset: { dock: pos } }, [
      el("span", { class: "rl-dropzone-rail" }),
    ]);
    zoneMap.set(pos, z);
    dropzones.appendChild(z);
  }

  const ghostLabel = el("span", { class: "rl-dock-ghost-label", text: "" });
  const ghostSlotLabels = new Map();
  const ghostLabelStack = el("span", { class: "rl-dock-ghost-label-stack" });
  for (const pos of TOOLBAR_DOCKS) {
    const slotSpan = el("span", { class: "rl-dock-ghost-slot-label", text: "" });
    ghostSlotLabels.set(pos, slotSpan);
    ghostLabelStack.appendChild(slotSpan);
  }
  const ghost = el("div", { class: "rl-dock-ghost" }, [
    el("span", { class: "rl-ghost-corner is-tl" }),
    el("span", { class: "rl-ghost-corner is-tr" }),
    el("span", { class: "rl-ghost-corner is-bl" }),
    el("span", { class: "rl-ghost-corner is-br" }),
    el("div", { class: "rl-dock-ghost-wire" }, [
      el("span", { class: "rl-ghost-block is-brand" }),
      el("span", { class: "rl-ghost-block is-track" }),
      ghostLabelStack,
      ghostLabel,
      el("span", { class: "rl-ghost-block is-utils" }),
    ]),
  ]);
  dropzones.appendChild(ghost);
  root.appendChild(dropzones);

  let dragging = false;
  let settleTimer = null;
  let landedTimer = null;
  let settleEndHandler = null;
  let activeDragCleanup = null;

  function emitDragEvent(isDraggingNow) {
    if (typeof window === "undefined" || typeof window.dispatchEvent !== "function" || typeof CustomEvent !== "function") {
      return;
    }
    try {
      window.dispatchEvent(new CustomEvent("dsh-redline:drag", { detail: { dragging: isDraggingNow } }));
    } catch {
      // Ignore in restricted environments
    }
  }

  function dockLabelText(pos) {
    const pair = DOCK_LABEL_KEYS[pos];
    if (!pair) return pos;
    return t(pair[0], pair[1]);
  }

  function buildDockTable(barSize, vpWidth, vpHeight) {
    const vw = Math.max(320, Number(vpWidth) || 1280);
    const vh = Math.max(240, Number(vpHeight) || 800);
    const vp = { width: vw, height: vh };
    const avoid = typeof getAvoidDock === "function" ? getAvoidDock() : null;
    const avoidIsTop = avoid ? avoid.startsWith("top-") : null;

    return TOOLBAR_DOCKS.map((slot) => {
      const isTop = slot.startsWith("top");
      const isLeft = slot.endsWith("left");
      const isRight = slot.endsWith("right");
      const baseRect = computeDockRect(slot, barSize, vp);
      const rect =
        avoid && isTop === avoidIsTop
          ? {
              ...baseRect,
              top: isTop
                ? Math.min(vh - barSize.height - 16, baseRect.top + 92)
                : Math.max(16, baseRect.top - 92),
            }
          : baseRect;
      const label = dockLabelText(slot);
      const ghostSlotLabel = ghostSlotLabels.get(slot) || null;
      if (ghostSlotLabel && ghostSlotLabel.textContent !== label) {
        ghostSlotLabel.textContent = label;
      }
      return {
        dock: slot,
        anchorX: isLeft ? vw * 0.18 : isRight ? vw * 0.82 : vw * 0.5,
        anchorY: isTop ? vh * 0.16 : vh * 0.84,
        baseCx: baseRect.left + baseRect.width / 2,
        baseCy: baseRect.top + baseRect.height / 2,
        rect,
        targetCx: rect.left + rect.width / 2,
        targetCy: rect.top + rect.height / 2,
        label,
        zoneNode: zoneMap.get(slot) || null,
        ghostSlotLabel,
      };
    });
  }

  function cancelSettleTimers() {
    if (settleEndHandler) {
      inner.removeEventListener("transitionend", settleEndHandler);
      settleEndHandler = null;
    }
    if (settleTimer) {
      clearTimeout(settleTimer);
      settleTimer = null;
    }
    if (landedTimer) {
      clearTimeout(landedTimer);
      landedTimer = null;
    }
  }

  function triggerLandedPulse() {
    barEl.classList.remove("is-landed");
    void barEl.offsetWidth;
    barEl.classList.add("is-landed");
    landedTimer = setTimeout(() => {
      barEl.classList.remove("is-landed");
      landedTimer = null;
    }, 320);
  }

  function playFlipSettle(fromRect, targetDock, { fromScale = 1.02, pulse = true } = {}) {
    cancelSettleTimers();
    inner.style.transition = "none";
    inner.style.transform = "";
    wrap.classList.remove("is-dragging-dock", "is-settling-dock");
    barEl.classList.remove("is-landed");

    if (getDock() !== targetDock) {
      setDock(targetDock);
    } else {
      wrap.dataset.dock = targetDock;
    }

    if (prefersReducedMotion() || !fromRect) {
      return;
    }

    const toRect = barEl.getBoundingClientRect();
    const fromCx = fromRect.left + fromRect.width / 2;
    const fromCy = fromRect.top + fromRect.height / 2;
    const toCx = toRect.left + toRect.width / 2;
    const toCy = toRect.top + toRect.height / 2;
    const dx = Math.round(fromCx - toCx);
    const dy = Math.round(fromCy - toCy);
    const dist = Math.hypot(dx, dy);

    if (dist < 1.5 && Math.abs(fromScale - 1) < 0.005) {
      if (pulse) triggerLandedPulse();
      return;
    }

    const duration = Math.round(Math.max(240, Math.min(350, 220 + dist * 0.14)));

    wrap.classList.add("is-settling-dock");
    inner.style.transition = "none";
    inner.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${fromScale})`;
    void inner.offsetHeight;

    inner.style.transition = `transform ${duration}ms cubic-bezier(0.22, 1, 0.36, 1)`;
    inner.style.transform = "translate3d(0, 0, 0) scale(1)";

    let finished = false;
    let thisSettleTimer = null;
    const finish = () => {
      if (finished) return;
      finished = true;
      inner.removeEventListener("transitionend", onEnd);
      if (settleEndHandler === onEnd) settleEndHandler = null;
      if (settleTimer === thisSettleTimer) {
        clearTimeout(thisSettleTimer);
        settleTimer = null;
      }
      inner.style.transition = "";
      inner.style.transform = "";
      wrap.classList.remove("is-settling-dock");
      if (pulse) triggerLandedPulse();
    };

    const onEnd = (ev) => {
      if (ev.target === inner && ev.propertyName === "transform") finish();
    };
    inner.addEventListener("transitionend", onEnd);
    settleEndHandler = onEnd;
    thisSettleTimer = setTimeout(finish, duration + 60);
    settleTimer = thisSettleTimer;
  }

  function animateDockTo(targetDock = defaultDock) {
    if (dragging) return;
    const cur = getDock();
    if (cur === targetDock) {
      triggerLandedPulse();
      return;
    }
    const fromRect = barEl.getBoundingClientRect();
    playFlipSettle(fromRect, targetDock, { fromScale: 1, pulse: true });
  }

  function startDrag(ev, { immediate = false } = {}) {
    if (ev.button !== 0 || dragging) return;
    if (!immediate && ev.target.closest("button, input, a, select")) return;

    const startX = ev.clientX;
    const startY = ev.clientY;
    const activePointerId = typeof ev.pointerId === "number" ? ev.pointerId : null;
    const startDock = getDock();
    const startRect = barEl.getBoundingClientRect();
    const barSize = { width: Math.round(startRect.width), height: Math.round(startRect.height) };
    const halfBarW = barSize.width / 2;
    const halfBarH = barSize.height / 2;
    const threshold = immediate ? 3 : 5;
    const reducedMotion = prefersReducedMotion();
    const dragScale = reducedMotion ? 1 : 1.02;
    const dragScaleStr = dragScale.toFixed(3);

    let vpWidth = window.innerWidth;
    let vpHeight = window.innerHeight;
    let maxLeft = Math.max(8, vpWidth - barSize.width - 8);
    let maxTop = Math.max(8, vpHeight - barSize.height - 8);
    let dockTable = buildDockTable(barSize, vpWidth, vpHeight);
    let bestEntry = dockTable.find((entry) => entry.dock === startDock) || dockTable[0];

    let engaged = false;
    let pointerCaptured = false;
    let pointerX = startX;
    let pointerY = startY;
    let prevPointerX = startX;
    let tiltDeg = 0;
    const dragScheduler = createFrameScheduler(renderDragFrame, 0);

    let lastInnerTransform = "";
    let lastGhostWidth = "";
    let lastGhostHeight = "";
    let lastGhostDock = "";
    let lastGhostTransform = "";
    let activeGhostSlotLabel = null;
    let ghostInstantState = 0;
    let lastTetherAlpha = "";
    let lastTetherLineTransform = "";
    let lastTetherDotTransform = "";

    function positionGhost(entry, instant = false) {
      const { rect, dock: dockPos, label, ghostSlotLabel } = entry;
      const w = `${rect.width}px`;
      const h = `${rect.height}px`;
      if (w !== lastGhostWidth) {
        lastGhostWidth = w;
        ghost.style.width = w;
      }
      if (h !== lastGhostHeight) {
        lastGhostHeight = h;
        ghost.style.height = h;
      }
      if (dockPos !== lastGhostDock) {
        lastGhostDock = dockPos;
        if (activeGhostSlotLabel) activeGhostSlotLabel.classList.remove("is-active");
        if (ghostSlotLabel) ghostSlotLabel.classList.add("is-active");
        activeGhostSlotLabel = ghostSlotLabel;
        ghostLabel.textContent = label;
      }
      const nextTransform = `translate3d(${rect.left}px, ${rect.top}px, 0)`;
      if (instant) {
        ghost.classList.add("is-instant");
        ghostInstantState = 1;
      }
      if (nextTransform !== lastGhostTransform) {
        lastGhostTransform = nextTransform;
        ghost.style.transform = nextTransform;
      }
    }

    function updateTether(fromCx, fromCy, toCx, toCy) {
      const dx = toCx - fromCx;
      const dy = toCy - fromCy;
      const dist = Math.hypot(dx, dy);
      const alpha = Math.max(0, Math.min(0.68, (dist - 36) / 140));
      const opacity = alpha.toFixed(2);
      if (opacity !== lastTetherAlpha) {
        lastTetherAlpha = opacity;
        tetherLine.style.opacity = opacity;
        tetherEndDot.style.opacity = opacity;
      }
      if (alpha <= 0.01) return;

      const lineTransform = `translate3d(${fromCx.toFixed(1)}px, ${fromCy.toFixed(1)}px, 0) rotate(${Math.atan2(dy, dx).toFixed(4)}rad) scaleX(${(dist / TETHER_BASE_WIDTH).toFixed(4)})`;
      if (lineTransform !== lastTetherLineTransform) {
        lastTetherLineTransform = lineTransform;
        tetherLine.style.transform = lineTransform;
      }
      const dotTransform = `translate3d(${(toCx - 3.5).toFixed(1)}px, ${(toCy - 3.5).toFixed(1)}px, 0)`;
      if (dotTransform !== lastTetherDotTransform) {
        lastTetherDotTransform = dotTransform;
        tetherEndDot.style.transform = dotTransform;
      }
    }

    function syncViewportMetrics() {
      vpWidth = window.innerWidth;
      vpHeight = window.innerHeight;
      maxLeft = Math.max(8, vpWidth - barSize.width - 8);
      maxTop = Math.max(8, vpHeight - barSize.height - 8);
      dockTable = buildDockTable(barSize, vpWidth, vpHeight);
      bestEntry = dockTable.find((entry) => entry.dock === bestEntry.dock) || dockTable[0];
    }

    function engageDrag() {
      engaged = true;
      dragging = true;
      cancelSettleTimers();
      barEl.classList.remove("is-landed");
      if (onDragStart) onDragStart();
      emitDragEvent(true);

      wrap.classList.remove("is-settling-dock");
      wrap.classList.add("is-dragging-dock");
      inner.style.transition = "none";

      syncViewportMetrics();
      bestEntry = dockTable.find((entry) => entry.dock === startDock) || dockTable[0];
      for (const slotSpan of ghostSlotLabels.values()) {
        slotSpan.classList.remove("is-active");
      }
      positionGhost(bestEntry, true);
      for (const [pos, node] of zoneMap.entries()) {
        node.classList.toggle("is-hot", pos === bestEntry.dock);
      }
      dropzones.classList.add("is-dragging");

      if (activePointerId !== null && typeof dropScrim.setPointerCapture === "function") {
        try {
          dropScrim.setPointerCapture(activePointerId);
          pointerCaptured = true;
        } catch {
          pointerCaptured = false;
        }
      }

      dragScheduler.schedule();
    }

    function renderDragFrame(_ts, dt) {
      if (!engaged) return;

      if (ghostInstantState === 1) {
        ghostInstantState = 2;
      } else if (ghostInstantState === 2) {
        ghostInstantState = 0;
        ghost.classList.remove("is-instant");
      }

      const desiredLeft = startRect.left + (pointerX - startX);
      const desiredTop = startRect.top + (pointerY - startY);
      const clampedLeft = desiredLeft < 8 ? 8 : desiredLeft > maxLeft ? maxLeft : desiredLeft;
      const clampedTop = desiredTop < 8 ? 8 : desiredTop > maxTop ? maxTop : desiredTop;

      const centerX = clampedLeft + halfBarW;
      const centerY = clampedTop + halfBarH;

      let chosen = dockTable[0];
      let bestScore = Infinity;
      const currentDock = bestEntry.dock;
      for (let i = 0; i < dockTable.length; i += 1) {
        const entry = dockTable[i];
        const anchorDist = Math.hypot(pointerX - entry.anchorX, pointerY - entry.anchorY);
        const score = entry.dock === currentDock ? Math.max(0, anchorDist - DOCK_HYSTERESIS) : anchorDist;
        if (score < bestScore) {
          bestScore = score;
          chosen = entry;
        }
      }

      if (chosen !== bestEntry) {
        if (bestEntry.zoneNode) bestEntry.zoneNode.classList.remove("is-hot");
        if (chosen.zoneNode) chosen.zoneNode.classList.add("is-hot");
        bestEntry = chosen;
        positionGhost(bestEntry, false);
      }

      const distToBase = Math.hypot(pointerX - bestEntry.baseCx, pointerY - bestEntry.baseCy);
      const magnetStrength = Math.max(0, Math.min(1, 1 - distToBase / MAGNET_RADIUS));
      const pullFactor = magnetStrength > 0.3 ? (magnetStrength - 0.3) * 0.22 : 0;

      const pulledLeft = clampedLeft + (bestEntry.targetCx - centerX) * pullFactor;
      const pulledTop = clampedTop + (bestEntry.targetCy - centerY) * pullFactor;

      const tx = pulledLeft - startRect.left;
      const ty = pulledTop - startRect.top;

      tiltDeg = stepDockTilt(tiltDeg, pointerX - prevPointerX, dt, reducedMotion);
      prevPointerX = pointerX;

      const nextInnerTransform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${dragScaleStr}) rotate(${tiltDeg.toFixed(2)}deg)`;
      if (nextInnerTransform !== lastInnerTransform) {
        lastInnerTransform = nextInnerTransform;
        inner.style.transform = nextInnerTransform;
      }

      updateTether(pulledLeft + halfBarW, pulledTop + halfBarH, bestEntry.targetCx, bestEntry.targetCy);

      if (Math.abs(tiltDeg) > 0.05) {
        dragScheduler.schedule();
      }
    }

    function teardown(commit) {
      window.removeEventListener("pointermove", onMove, MOVE_LISTENER_OPTS);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onCancel, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("blur", onCancel);
      window.removeEventListener("resize", onResize, PASSIVE_LISTENER_OPTS);
      activeDragCleanup = null;

      if (pointerCaptured && activePointerId !== null && typeof dropScrim.releasePointerCapture === "function") {
        try {
          dropScrim.releasePointerCapture(activePointerId);
        } catch {
          // Ignore if browser already released capture
        }
        pointerCaptured = false;
      }

      if (!engaged) {
        dragScheduler.cancel();
        return;
      }
      if (commit) dragScheduler.flush();

      const dropRect = barEl.getBoundingClientRect();
      dragScheduler.cancel();
      engaged = false;
      dragging = false;
      emitDragEvent(false);

      ghost.classList.remove("is-instant");
      dropzones.classList.remove("is-dragging");
      tetherLine.style.opacity = "0";
      tetherEndDot.style.opacity = "0";
      if (bestEntry?.zoneNode) bestEntry.zoneNode.classList.remove("is-hot");

      const finalDock = commit ? bestEntry.dock : startDock;
      playFlipSettle(dropRect, finalDock, { fromScale: dragScale, pulse: commit });
      if (onDragEnd) onDragEnd(finalDock, commit);
    }

    const onMove = (mEv) => {
      pointerX = mEv.clientX;
      pointerY = mEv.clientY;
      if (!engaged) {
        if (Math.hypot(pointerX - startX, pointerY - startY) < threshold) return;
        engageDrag();
      }
      dragScheduler.schedule();
    };

    const onResize = () => {
      if (!engaged) return;
      syncViewportMetrics();
      positionGhost(bestEntry, true);
      dragScheduler.schedule();
    };

    const onUp = () => teardown(true);
    const onCancel = () => teardown(false);
    const onKeyDown = (kEv) => {
      if (kEv.key === "Escape") {
        kEv.preventDefault();
        kEv.stopPropagation();
        teardown(false);
      }
    };

    activeDragCleanup = () => teardown(false);
    window.addEventListener("pointermove", onMove, MOVE_LISTENER_OPTS);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onCancel, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("blur", onCancel);
    window.addEventListener("resize", onResize, PASSIVE_LISTENER_OPTS);
  }

  return {
    startDrag,
    animateDockTo,
    triggerLandedPulse,
    isDragging: () => dragging,
    destroy() {
      if (activeDragCleanup) activeDragCleanup();
      cancelSettleTimers();
      dropzones.remove();
    },
  };
}

  exports.createMagneticDockController = createMagneticDockController;
  };

  __mods["ui/dock.js"] = function(__req, exports) {
const { el, clear, svgIcon } = __req("ui/dom-builder.js");
const { formatHotkey } = __req("core/hotkeys.js");
const { createMagneticDockController } = __req("ui/magnetic-dock.js");
const { createFrameScheduler } = __req("core/raf.js");
const { resolveDockLayout, nextCompactTier, resolveEffectiveViewportWidth, getOverflowActivity, computeAnchoredPopoverPosition } = __req("core/dock-layout.js");
const { REPRO_DURATION_PRESETS, supportsTabVideoCapture } = __req("core/repro-meta.js");
const { ZOOM_PRESETS, isEnvSimActive, formatSimStateSummary } = __req("core/state-simulator.js");

function createDock(root, { store, t, actions }) {
  const wrap = el("div", { class: "rl-dock-wrap" });
  const inner = el("div", { class: "rl-dock-inner" });
  const ribbonSlot = el("div", { class: "rl-ribbon-slot" });
  const dockEl = el("div", {
    class: "rl-dock",
    role: "toolbar",
    "aria-label": t("toolbarAria", "Redline Atelier Toolbar"),
  });
  inner.appendChild(ribbonSlot);
  inner.appendChild(dockEl);
  wrap.appendChild(inner);
  root.appendChild(wrap);

  const puck = el("button", {
    class: "rl-puck",
    type: "button",
    style: { display: "none" },
    onClick: () => actions.setMinimized(false),
  });
  root.appendChild(puck);

  let vpMenu = null;
  let vpAnchorBtn = null;
  let moreMenu = null;
  let moreAnchorBtn = null;
  let hudRefs = null;
  let dockRecTimerEl = null;
  let lastDockRenderKey = "";
  let lastResolvedTier = "";
  let lastLayoutVw = 0;
  let destroyed = false;

  function getViewportWidth() {
    if (typeof window === "undefined") return 1280;
    const vv = window.visualViewport;
    const rootRect = typeof root?.getBoundingClientRect === "function" ? root.getBoundingClientRect() : null;
    return resolveEffectiveViewportWidth({
      innerWidth: window.innerWidth,
      clientWidth: document.documentElement?.clientWidth,
      visualViewportWidth: vv?.width,
      rootWidth: rootRect?.width,
    });
  }

  function closeVpMenu() {
    if (vpMenu) {
      vpMenu.remove();
      vpMenu = null;
    }
  }

  function closeMoreMenu() {
    if (moreMenu) {
      moreMenu.remove();
      moreMenu = null;
    }
  }

  function closeMenus() {
    closeVpMenu();
    closeMoreMenu();
  }

  const magnetic = createMagneticDockController(root, {
    wrap,
    inner,
    barEl: dockEl,
    getDock: () => store.getState().settings.dock,
    setDock: (nextDock) => actions.setDock(nextDock),
    defaultDock: "bottom-center",
    t,
    onDragStart: () => {
      closeMenus();
      const st = store.getState();
      if (st.viewportMenuOpen || st.moreMenuOpen) {
        store.setState({ viewportMenuOpen: false, moreMenuOpen: false });
      }
    },
  });

  dockEl.addEventListener("pointerdown", (ev) => {
    if (ev.target === dockEl || ev.target.closest(".rl-brand-mark")) {
      magnetic.startDrag(ev, { immediate: false });
    }
  });

  function updateReproHudInPlace(state) {
    if (!hudRefs) return;
    const durMs = Math.max(3000, Number(state.reproDurationMs) || 5000);
    const elapsedMs = Math.max(0, Math.min(durMs, Number(state.reproElapsedMs) || 0));
    const pct = Math.min(100, Math.round((elapsedMs / durMs) * 100));
    const counts = state.reproCounts || { interactions: 0, errors: 0, failedNet: 0, hasTabClip: false };

    hudRefs.timerEl.textContent = `${(elapsedMs / 1000).toFixed(1)}s / ${Math.round(durMs / 1000)}s`;
    hudRefs.progressFill.style.width = `${pct}%`;

    for (const item of hudRefs.presetBtns) {
      item.btn.classList.toggle("is-active", durMs === item.ms);
    }

    hudRefs.actCountEl.textContent = t("reproLiveAct", "{n} act", { n: counts.interactions || 0 });
    if (counts.errors > 0) {
      hudRefs.errCountEl.textContent = `· ${counts.errors} err`;
      hudRefs.errCountEl.style.display = "";
    } else {
      hudRefs.errCountEl.style.display = "none";
    }
    if (counts.failedNet > 0) {
      hudRefs.netCountEl.textContent = `· ${counts.failedNet} net`;
      hudRefs.netCountEl.style.display = "";
    } else {
      hudRefs.netCountEl.style.display = "none";
    }

    if (hudRefs.clipBtn && hudRefs.clipLabelEl) {
      hudRefs.clipBtn.classList.toggle("is-clip-on", Boolean(counts.hasTabClip));
      hudRefs.clipLabelEl.textContent = counts.hasTabClip
        ? t("reproClipOn", "Clip ON")
        : t("reproAddClip", "+ Clip");
    }
    if (dockRecTimerEl) {
      dockRecTimerEl.textContent = `${(elapsedMs / 1000).toFixed(1)}s`;
    }
  }

  function renderRibbon(state) {
    const {
      mode,
      rulerOn,
      groupSelection,
      viewportWidth,
      reproRecording,
    } = state;

    if (reproRecording) {
      if (hudRefs && hudRefs.rootEl.isConnected) {
        updateReproHudInPlace(state);
        return;
      }
      clear(ribbonSlot);
      const presetBtns = REPRO_DURATION_PRESETS.map((ms) => {
        const btn = el("button", {
          class: "rl-repro-preset",
          type: "button",
          text: `${Math.round(ms / 1000)}s`,
          onClick: () => actions.setReproDuration(ms),
        });
        return { ms, btn };
      });
      const presetWrap = el(
        "div",
        { class: "rl-repro-presets", role: "group", "aria-label": t("reproDurationAria", "Clip duration") },
        presetBtns.map((p) => p.btn)
      );

      const timerEl = el("span", { class: "rl-repro-timer rl-mono" });
      const actCountEl = el("span");
      const errCountEl = el("span", { class: "is-danger", style: { display: "none" } });
      const netCountEl = el("span", { class: "is-danger", style: { display: "none" } });
      const progressFill = el("div", { class: "rl-repro-progress-fill" });

      const canTabClip = supportsTabVideoCapture();
      const clipLabelEl = canTabClip ? el("span") : null;
      const clipBtn = canTabClip
        ? el(
            "button",
            {
              class: "rl-ribbon-action",
              type: "button",
              title: t("reproTabClipTitle", "Optionally record browser tab video clip"),
              onClick: () => actions.enableReproTabClip(),
            },
            [svgIcon("video", 12), clipLabelEl]
          )
        : null;

      const hud = el("div", { class: "rl-ribbon rl-repro-hud", role: "status", "aria-live": "polite" }, [
        el("div", { class: "rl-repro-hud-row" }, [
          el("span", { class: "rl-rec-indicator" }, [
            el("span", { class: "rl-rec-dot" }),
            el("span", { text: "REC" }),
          ]),
          timerEl,
          presetWrap,
          el("span", { class: "rl-repro-live-counts rl-mono" }, [actCountEl, errCountEl, netCountEl]),
          clipBtn,
          el(
            "button",
            {
              class: "rl-ribbon-action is-primary",
              type: "button",
              onClick: () => actions.stopReproRecording(),
            },
            [svgIcon("stop", 11), el("span", { text: t("reproStopAttach", "Stop & Attach") })]
          ),
          el("button", {
            class: "rl-ribbon-action",
            type: "button",
            title: t("cancel", "Cancel"),
            text: "Esc",
            onClick: () => actions.cancelReproRecording(),
          }),
        ]),
        el("div", { class: "rl-repro-progress-track" }, [progressFill]),
      ]);
      hudRefs = {
        rootEl: hud,
        timerEl,
        presetBtns,
        actCountEl,
        errCountEl,
        netCountEl,
        clipBtn,
        clipLabelEl,
        progressFill,
      };
      ribbonSlot.appendChild(hud);
      updateReproHudInPlace(state);
      return;
    }

    hudRefs = null;
    clear(ribbonSlot);
    if (state.viewportMenuOpen || state.moreMenuOpen) return;

    let tag = "";
    let hint = "";
    let extraBtn = null;

    if (mode === "repro-pick") {
      tag = t("modeReproPick", "Attach Repro");
      hint = t("hintReproPick", "Click any element to attach the captured micro-repro · Esc cancels");
    } else if (mode === "reference-snap") {
      tag = t("modeRefSnap", "Align Mockup");
      hint = t("hintRefSnap", "Click any element to align the reference overlay over it · Esc cancels");
    } else if (mode === "comment") {
      tag = t("modeComment", "Comment");
      hint = t("hintComment", "Click any element to drop a pin · Hold Alt to measure");
    } else if (mode === "adjust") {
      tag = t("modeAdjust", "Style Workbench");
      hint = t("hintAdjust", "Click an element to inspect Box Model, Tokens & CSS");
    } else if (mode === "group") {
      tag = `${t("modeGroup", "Group")} (${groupSelection.length})`;
      hint = t("hintGroup", "Select multiple elements, then annotate them together");
      if (groupSelection.length >= 2) {
        extraBtn = el("button", {
          class: "rl-ribbon-action is-primary",
          type: "button",
          text: t("groupConfirm", "Comment on {n}", { n: groupSelection.length }),
          onClick: () => actions.confirmGroup(),
        });
      }
    } else if (mode === "draw") {
      tag = t("modeDraw", "Draw Studio");
      hint = t("hintDraw", "Sketch callouts · Hold Shift for 15° snap · Esc to exit");
    } else if (mode === "audit") {
      tag = t("modeAudit", "A11y Audit");
      hint = t("hintAudit", "Review contrast, alt text, tap targets & overflow");
    } else if (rulerOn) {
      tag = t("ruler", "Optical Ruler");
      hint = t("hintRuler", "Hover elements to inspect Margin, Padding & Flex Gaps");
    } else if (isEnvSimActive(state.envSim) || viewportWidth) {
      const simSummary = formatSimStateSummary(state.envSim);
      const parts = [];
      if (viewportWidth) parts.push(`${viewportWidth}px`);
      if (simSummary) parts.push(simSummary);
      const reflow = state.envReflow || { clippedCount: 0, horizontalOverflowPx: 0 };
      if (reflow.clippedCount > 0) {
        parts.push(t("simClippedShort", "{n} clipped", { n: reflow.clippedCount }));
      }
      tag = t("simRibbonTag", "State Sim");
      hint = parts.join(" · ");
      extraBtn = el("button", {
        class: "rl-ribbon-action",
        type: "button",
        text: t("reset", "Reset"),
        onClick: () => actions.resetAllSimulations(),
      });
    } else {
      return;
    }

    const bar = el("div", { class: "rl-ribbon" }, [
      el("span", { class: "rl-ribbon-tag", text: tag }),
      el("span", { class: "rl-ribbon-sep", text: "·" }),
      el("span", { class: "rl-ribbon-hint", text: hint }),
      extraBtn,
      mode !== "idle" || rulerOn
        ? el("button", {
            class: "rl-ribbon-action",
            type: "button",
            text: "Esc",
            onClick: () => actions.exitMode(),
          })
        : null,
    ]);
    ribbonSlot.appendChild(bar);
  }

  function renderVpMenu(state) {
    closeVpMenu();
    if (!state.viewportMenuOpen || !vpAnchorBtn || magnetic.isDragging()) return;
    const rect = vpAnchorBtn.getBoundingClientRect();
    const isTop = state.settings.dock.startsWith("top");
    const env = state.envSim || { colorScheme: "auto", zoom: 1, textSpacing: false, reducedMotion: false };
    const reflow = state.envReflow || { horizontalOverflowPx: 0, clippedCount: 0, clipped: [] };
    const anySimActive = Boolean(state.viewportWidth || isEnvSimActive(env));

    const menu = el("div", {
      class: "rl-vp-menu is-env-studio",
      role: "dialog",
      "aria-label": t("simStudioTitle", "States & WCAG Simulator"),
    });

    // Header
    menu.appendChild(
      el("div", { class: "rl-env-head" }, [
        el("span", { class: "rl-env-title", text: t("simStudioTitle", "States & WCAG Simulator") }),
        anySimActive
          ? el("button", {
              class: "rl-env-reset-btn",
              type: "button",
              text: t("reset", "Reset"),
              onClick: () => actions.resetAllSimulations(),
            })
          : null,
      ])
    );

    // 1. Page Color Scheme (Auto | Light | Dark)
    const schemeRow = el("div", { class: "rl-env-seg", role: "group", "aria-label": t("simColorSchemeLabel", "Page color scheme") });
    for (const sc of [
      { id: "auto", label: t("simSchemeAutoOpt", "Auto") },
      { id: "light", label: t("simSchemeLight", "Light") },
      { id: "dark", label: t("simSchemeDark", "Dark") },
    ]) {
      schemeRow.appendChild(
        el("button", {
          class: `rl-env-seg-btn${env.colorScheme === sc.id ? " is-active" : ""}`,
          type: "button",
          "aria-pressed": String(env.colorScheme === sc.id),
          text: sc.label,
          onClick: () => actions.updateEnvSim({ colorScheme: sc.id }),
        })
      );
    }
    const schemeMeta =
      env.colorScheme !== "auto"
        ? state.envSchemeRules > 0
          ? t("simSchemeRulesApplied", "{n} native @media rule(s) active", { n: state.envSchemeRules })
          : t("simSchemeTokenApplied", "color-scheme & root theme active")
        : "";
    menu.appendChild(
      el("div", { class: "rl-env-group" }, [
        el("div", { class: "rl-env-label-row" }, [
          el("span", { class: "rl-env-label", text: t("simColorSchemeLabel", "Page Color Scheme") }),
          schemeMeta ? el("span", { class: "rl-env-meta", text: schemeMeta }) : null,
        ]),
        schemeRow,
      ])
    );

    // 2. Zoom / Resize Text (WCAG 1.4.4)
    const zoomRow = el("div", { class: "rl-env-seg", role: "group", "aria-label": t("simZoomLabel", "Page Zoom (WCAG 1.4.4)") });
    for (const z of ZOOM_PRESETS) {
      zoomRow.appendChild(
        el("button", {
          class: `rl-env-seg-btn rl-mono${env.zoom === z ? " is-active" : ""}`,
          type: "button",
          "aria-pressed": String(env.zoom === z),
          text: `${Math.round(z * 100)}%`,
          onClick: () => actions.updateEnvSim({ zoom: z }),
        })
      );
    }
    menu.appendChild(
      el("div", { class: "rl-env-group" }, [
        el("div", { class: "rl-env-label-row" }, [
          el("span", { class: "rl-env-label", text: t("simZoomLabel", "Zoom / Reflow") }),
          el("span", { class: "rl-env-meta rl-mono", text: "WCAG 1.4.4" }),
        ]),
        zoomRow,
      ])
    );

    // 3. WCAG 1.4.12 Text Spacing & Reduced Motion toggles
    menu.appendChild(
      el("div", { class: "rl-env-group" }, [
        el("button", {
          class: `rl-env-toggle-row${env.textSpacing ? " is-active" : ""}`,
          type: "button",
          "aria-pressed": String(Boolean(env.textSpacing)),
          onClick: () => actions.updateEnvSim({ textSpacing: !env.textSpacing }),
        }, [
          el("div", { class: "rl-env-toggle-copy" }, [
            el("span", { class: "rl-env-toggle-title", text: t("simTextSpacingTitle", "Text Spacing (WCAG 1.4.12)") }),
            el("span", { class: "rl-env-toggle-sub rl-mono", text: "1.5× line · 0.12em · 0.16em word" }),
          ]),
          el("span", { class: "rl-env-switch", text: env.textSpacing ? t("toggleOn", "On") : t("toggleOff", "Off") }),
        ]),
        el("button", {
          class: `rl-env-toggle-row${env.reducedMotion ? " is-active" : ""}`,
          type: "button",
          "aria-pressed": String(Boolean(env.reducedMotion)),
          onClick: () => actions.updateEnvSim({ reducedMotion: !env.reducedMotion }),
        }, [
          el("div", { class: "rl-env-toggle-copy" }, [
            el("span", { class: "rl-env-toggle-title", text: t("simReducedMotionTitle", "Reduced Motion") }),
            el("span", { class: "rl-env-toggle-sub rl-mono", text: "prefers-reduced-motion: reduce" }),
          ]),
          el("span", { class: "rl-env-switch", text: env.reducedMotion ? t("toggleOn", "On") : t("toggleOff", "Off") }),
        ]),
      ])
    );

    // 4. Live Reflow & Clipping Diagnostics (when Zoom > 100%, Text Spacing, or Viewport Width active)
    if (env.zoom > 1 || env.textSpacing || state.viewportWidth) {
      const hasIssues = reflow.clippedCount > 0 || reflow.horizontalOverflowPx > 0;
      const diagChildren = [
        el("div", { class: "rl-env-diag-head" }, [
          el("span", {
            class: `rl-env-diag-status${hasIssues ? " is-warn" : " is-ok"}`,
            text: hasIssues
              ? t("simReflowIssues", "{c} clipped · {x}px horiz. overflow", {
                  c: reflow.clippedCount,
                  x: reflow.horizontalOverflowPx,
                })
              : t("simReflowClean", "Clean reflow · 0 clipped"),
          }),
          el("button", {
            class: "rl-env-link-btn",
            type: "button",
            text: t("simOpenAudit", "A11y Audit"),
            onPointerenter: () => actions.prefetchChunk?.("audit"),
            onFocus: () => actions.prefetchChunk?.("audit"),
            onClick: () => {
              store.setState({ viewportMenuOpen: false });
              actions.toggleMode("audit");
            },
          }),
        ]),
      ];
      if (Array.isArray(reflow.clipped) && reflow.clipped.length > 0) {
        const list = el("div", { class: "rl-env-clipped-list" });
        for (const item of reflow.clipped.slice(0, 3)) {
          list.appendChild(
            el("button", {
              class: "rl-env-clipped-item",
              type: "button",
              title: item.selector,
              onMouseenter: () => item.element && actions.highlightElement(item.element),
              onMouseleave: () => actions.clearHighlight(),
              onClick: () => {
                store.setState({ viewportMenuOpen: false });
                if (item.element) {
                  item.element.scrollIntoView({ behavior: "smooth", block: "center" });
                  actions.pulseElement(item.element);
                  actions.openStyleWorkbench(item.element);
                }
              },
            }, [
              el("span", { class: "rl-env-clipped-lbl rl-mono", text: item.label }),
              el("span", {
                class: "rl-env-clipped-ov rl-mono",
                text: item.overflowY > 0 ? `+${item.overflowY}px Y` : `+${item.overflowX}px X`,
              }),
            ])
          );
        }
        diagChildren.push(list);
      }
      menu.appendChild(el("div", { class: "rl-env-diag" }, diagChildren));
    }

    // 5. Responsive Viewport Width Presets
    const vpSeg = el("div", { class: "rl-env-vp-grid", role: "group", "aria-label": t("viewportLabel", "Preview width") });
    const presets = [
      { label: "100%", width: null },
      ...state.settings.viewportPresets.map((w) => ({ label: `${w}`, width: w })),
    ];
    for (const p of presets) {
      const selected = state.viewportWidth === p.width;
      vpSeg.appendChild(
        el("button", {
          class: `rl-env-seg-btn rl-mono${selected ? " is-active" : ""}`,
          type: "button",
          "aria-pressed": String(selected),
          text: p.label,
          onClick: () => actions.setViewport(p.width),
        })
      );
    }
    menu.appendChild(
      el("div", { class: "rl-env-group" }, [
        el("div", { class: "rl-env-label-row" }, [
          el("span", { class: "rl-env-label", text: t("viewportLabel", "Preview Width") }),
          el("span", { class: "rl-env-meta rl-mono", text: state.viewportWidth ? `${state.viewportWidth}px` : "100%" }),
        ]),
        vpSeg,
      ])
    );

    const vw = getViewportWidth();
    const dockRect = dockEl.getBoundingClientRect();
    const useDockAnchor = vw <= 540 && dockRect.width > 0;
    const pos = computeAnchoredPopoverPosition({
      anchorRect: useDockAnchor ? dockRect : rect,
      menuWidth: useDockAnchor ? Math.min(360, Math.max(300, Math.round(dockRect.width))) : 324,
      viewportWidth: vw,
      viewportHeight: window.innerHeight || 800,
      isTop,
    });
    menu.style.width = `${pos.width}px`;
    menu.style.left = `${pos.left}px`;
    if (isTop) {
      menu.style.top = `${pos.top}px`;
    } else {
      menu.style.bottom = `${pos.bottom}px`;
    }

    vpMenu = menu;
    root.appendChild(menu);
  }

  function renderMoreMenu(state, layout) {
    closeMoreMenu();
    if (!state.moreMenuOpen || !layout?.useOverflowMenu || !moreAnchorBtn || magnetic.isDragging()) {
      return;
    }
    const rect = moreAnchorBtn.getBoundingClientRect();
    const isTop = state.settings.dock.startsWith("top");
    const hk = state.settings.hotkeys;
    const baselineCount = Array.isArray(state.baselines) ? state.baselines.length : 0;

    const menu = el("div", {
      class: "rl-dock-more-menu",
      role: "dialog",
      "aria-label": t("dockMoreToolsTitle", "More Tools"),
    });

    menu.appendChild(
      el("div", { class: "rl-more-head" }, [
        el("span", { class: "rl-env-title", text: t("dockMoreToolsTitle", "More Tools") }),
        el("button", {
          class: "rl-icon-btn",
          type: "button",
          "aria-label": t("close", "Close"),
          onClick: () => store.setState({ moreMenuOpen: false }),
        }, [svgIcon("close", 13)]),
      ])
    );

    const grid = el("div", { class: "rl-more-grid" });
    const makeTile = ({ icon, label, sub, active, passive, badge, prefetch, onClick, keepOpen = false }) =>
      el(
        "button",
        {
          class: `rl-more-tile${active ? " is-active" : passive ? " is-passive" : ""}`,
          type: "button",
          "aria-pressed": String(Boolean(active || passive)),
          onPointerenter: prefetch ? () => actions.prefetchChunk?.(prefetch) : undefined,
          onFocus: prefetch ? () => actions.prefetchChunk?.(prefetch) : undefined,
          onClick: () => {
            if (!keepOpen) store.setState({ moreMenuOpen: false });
            onClick();
          },
        },
        [
          el("span", { class: "rl-more-tile-ico" }, [svgIcon(icon, 15)]),
          el("span", { class: "rl-more-tile-copy" }, [
            el("span", { class: "rl-more-tile-label", text: label }),
            sub ? el("span", { class: "rl-more-tile-sub rl-mono", text: sub }) : null,
          ]),
          badge ? el("span", { class: "rl-more-tile-badge rl-mono", text: badge }) : null,
        ]
      );

    grid.appendChild(
      makeTile({
        icon: "group",
        label: t("modeGroup", "Group"),
        sub: formatHotkey(hk.group),
        active: state.mode === "group",
        onClick: () => actions.toggleMode("group"),
      })
    );
    grid.appendChild(
      makeTile({
        icon: "ruler",
        label: t("ruler", "Ruler"),
        sub: formatHotkey(hk.ruler),
        passive: state.rulerOn,
        onClick: () => actions.toggleRuler(),
      })
    );
    grid.appendChild(
      makeTile({
        icon: "audit",
        label: t("modeAudit", "A11y Audit"),
        sub: formatHotkey(hk.audit),
        active: state.mode === "audit",
        prefetch: "audit",
        onClick: () => actions.toggleMode("audit"),
      })
    );
    grid.appendChild(
      makeTile({
        icon: "layers",
        label: t("refTitle", "Reference"),
        sub: formatHotkey(hk.reference || "o"),
        active: Boolean(state.referenceOpen || state.mode === "reference-snap"),
        passive: Boolean(!state.referenceOpen && state.referenceActive),
        prefetch: "reference",
        onClick: () => actions.toggleReferenceOverlay(),
      })
    );
    if (baselineCount > 0) {
      grid.appendChild(
        makeTile({
          icon: "compare",
          label: t("diffShort", "Diff"),
          active: Boolean(state.activeDiffId),
          badge: String(baselineCount),
          prefetch: "diff",
          onClick: () => actions.toggleVisualDiff(),
        })
      );
    }
    const themeIcon =
      state.settings.theme === "light" ? "themeLight" : state.settings.theme === "hc" ? "themeHc" : "themeDark";
    grid.appendChild(
      makeTile({
        icon: themeIcon,
        label: t("theme", "Theme"),
        sub: themeDisplayName(state.settings.theme),
        keepOpen: true,
        onClick: () => actions.cycleTheme(),
      })
    );
    grid.appendChild(
      makeTile({
        icon: state.pinsHidden ? "eyeOff" : "eye",
        label: t("eyeTitle", "Show/hide pins"),
        sub: formatHotkey(hk.hidePins),
        passive: state.pinsHidden,
        onClick: () => actions.togglePinsHidden(),
      })
    );

    menu.appendChild(grid);

    const vw = getViewportWidth();
    const dockRect = dockEl.getBoundingClientRect();
    const anchor = dockRect.width > 0 ? dockRect : rect;
    const pos = computeAnchoredPopoverPosition({
      anchorRect: anchor,
      menuWidth: dockRect.width > 0 ? Math.min(360, Math.max(296, Math.round(dockRect.width))) : 320,
      viewportWidth: vw,
      viewportHeight: window.innerHeight || 800,
      isTop,
    });
    menu.style.width = `${pos.width}px`;
    menu.style.left = `${pos.left}px`;
    if (isTop) {
      menu.style.top = `${pos.top}px`;
    } else {
      menu.style.bottom = `${pos.bottom}px`;
    }

    moreMenu = menu;
    root.appendChild(menu);
  }

  function themeDisplayName(theme) {
    if (theme === "light") return t("themeLight", "Light");
    if (theme === "hc") return t("themeContrast", "High contrast");
    return t("themeDark", "Dark");
  }

  function applyDockLayoutAttrs(layout) {
    wrap.dataset.tier = layout.tier;
    wrap.dataset.centerMobile = layout.centerHorizontalDock ? "1" : "0";
    wrap.dataset.compactMobile = layout.compactMobile ? "1" : "0";
    dockEl.dataset.tier = layout.tier;
  }

  function measureDockOverflow(maxAllowed) {
    const rectW = typeof dockEl.getBoundingClientRect === "function" ? dockEl.getBoundingClientRect().width : 0;
    const scrollW = dockEl.scrollWidth || 0;
    const offsetW = dockEl.offsetWidth || 0;
    const clientW = dockEl.clientWidth || 0;
    const effectiveW = Math.ceil(Math.max(rectW, scrollW, offsetW));
    return effectiveW > maxAllowed || (clientW > 0 && scrollW > clientW + 1);
  }

  function populateDockContents(state, layout, { openCount, baselineCount, envActive, vpShortTag }) {
    const { settings, mode, rulerOn, pinsHidden, activeDiffId, ledgerOpen, viewportWidth } = state;

    dockRecTimerEl = null;
    moreAnchorBtn = null;
    clear(dockEl);

    const grip = el(
      "button",
      {
        class: "rl-grip",
        type: "button",
        title: t("dragDock", "Drag to move toolbar · Double-click to recenter"),
        "aria-label": t("toolbarMoveAria", "Move toolbar"),
      },
      [svgIcon("grip", 14)]
    );
    grip.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      magnetic.startDrag(ev, { immediate: true });
    });
    grip.addEventListener("dblclick", (ev) => {
      ev.preventDefault();
      magnetic.animateDockTo("bottom-center");
    });

    const brand = el(
      "div",
      {
        class: "rl-brand-mark",
        title: t("dragDockBrand", "Redline Atelier · Drag to move"),
      },
      [svgIcon("brand", 14)]
    );

    const hk = settings.hotkeys;
    const showRecText = Boolean(state.reproRecording || layout.showPrimaryLabels);
    const recBtnText = showRecText
      ? el("span", {
          class: "rl-btn-text",
          text: state.reproRecording
            ? `${((state.reproElapsedMs || 0) / 1000).toFixed(1)}s`
            : t("reproTool", "Repro"),
        })
      : null;
    if (state.reproRecording && recBtnText) {
      dockRecTimerEl = recBtnText;
    }

    const primaryTrack = el(
      "div",
      { class: "rl-seg-track", role: "group", "aria-label": t("primaryToolsAria", "Primary Tools") },
      [
        toolBtn({
          icon: "comment",
          iconOnly: !layout.showPrimaryLabels,
          label: layout.showPrimaryLabels ? t("commentTool", "Comment") : "",
          kbd: layout.showKbd ? formatHotkey(hk.comment) : "",
          active: mode === "comment",
          title: `${t("commentTool", "Comment")} (${formatHotkey(hk.comment)})`,
          onClick: () => actions.toggleMode("comment"),
        }),
        toolBtn({
          icon: "sliders",
          iconOnly: !layout.showPrimaryLabels,
          label: layout.showPrimaryLabels ? t("adjustTool", "Style") : "",
          kbd: layout.showKbd ? formatHotkey(hk.adjust) : "",
          active: mode === "adjust",
          title: `${t("modeAdjust", "Style Workbench")} (${formatHotkey(hk.adjust)})`,
          prefetch: "style",
          onClick: () => actions.toggleMode("adjust"),
        }),
        toolBtn({
          icon: "draw",
          iconOnly: !layout.showPrimaryLabels,
          label: layout.showPrimaryLabels ? t("drawTool", "Draw") : "",
          kbd: layout.showKbd ? formatHotkey(hk.draw) : "",
          active: mode === "draw",
          title: `${t("modeDraw", "Draw Studio")} (${formatHotkey(hk.draw)})`,
          prefetch: "draw",
          onClick: () => actions.toggleMode("draw"),
        }),
        el(
          "button",
          {
            class: `rl-tool-btn rl-rec-btn${!showRecText ? " is-icon" : ""}${state.reproRecording ? " is-recording" : mode === "repro-pick" ? " is-active" : ""}`,
            type: "button",
            title: state.reproRecording
              ? `${t("reproStopAttach", "Stop & Attach")} (${formatHotkey(hk.repro || "b")})`
              : `${t("toolReproTitle", "Record Bug Micro-Repro (3–8s + Trace)")} (${formatHotkey(hk.repro || "b")})`,
            "aria-label": state.reproRecording
              ? t("reproStopAttach", "Stop & Attach")
              : t("toolReproTitle", "Record Bug Micro-Repro (3–8s + Trace)"),
            "aria-pressed": String(Boolean(state.reproRecording || mode === "repro-pick")),
            onPointerenter: () => actions.prefetchChunk?.("repro"),
            onFocus: () => actions.prefetchChunk?.("repro"),
            onClick: () => {
              if (state.reproRecording) {
                actions.stopReproRecording();
              } else {
                actions.startReproRecording();
              }
            },
          },
          [
            state.reproRecording
              ? el("span", { class: "rl-rec-dot" })
              : svgIcon("record", 15),
            recBtnText,
            !state.reproRecording && layout.showKbd
              ? el("span", { class: "rl-kbd", text: formatHotkey(hk.repro || "b") })
              : null,
          ]
        ),
      ]
    );

    const ledgerBtn = el(
      "button",
      {
        class: `rl-tool-btn has-count${ledgerOpen ? " is-passive" : ""}`,
        type: "button",
        title: `${t("toolLedger", "Pin Ledger")} (${formatHotkey(hk.ledger)})`,
        "aria-label": `${t("toolLedger", "Pin Ledger")} (${openCount})`,
        "aria-pressed": String(Boolean(ledgerOpen)),
        onClick: () => actions.toggleLedger(),
      },
      [svgIcon("ledger", 15), el("span", { class: "rl-count", text: String(openCount) })]
    );

    vpAnchorBtn = toolBtn({
      icon: "viewport",
      iconOnly: !layout.showVpTagText,
      label: layout.showVpTagText ? vpShortTag : "",
      passive: Boolean(viewportWidth || envActive || state.viewportMenuOpen),
      title: `${t("simStudioTitle", "States & WCAG Simulator")} (${formatHotkey(hk.states || "s")})`,
      onClick: () => actions.toggleEnvMenu(),
    });
    if (!layout.showVpTagText && (viewportWidth || envActive)) {
      vpAnchorBtn.appendChild(el("span", { class: "rl-tool-dot", "aria-hidden": "true" }));
    }

    const minBtn = toolBtn({
      icon: "minimize",
      iconOnly: true,
      title: t("toolbarHideTitle", "Hide toolbar"),
      onClick: () => actions.setMinimized(true),
    });

    if (layout.showGrip) {
      dockEl.appendChild(grip);
    }
    dockEl.appendChild(brand);
    dockEl.appendChild(primaryTrack);

    if (!layout.useOverflowMenu) {
      const groupBtn = toolBtn({
        icon: "group",
        iconOnly: true,
        active: mode === "group",
        title: `${t("toolGroup", "Multi-element group")} (${formatHotkey(hk.group)})`,
        onClick: () => actions.toggleMode("group"),
      });
      const rulerBtn = toolBtn({
        icon: "ruler",
        iconOnly: true,
        passive: rulerOn,
        title: `${t("toolRuler", "Optical Box-Model Ruler")} (${formatHotkey(hk.ruler)})`,
        onClick: () => actions.toggleRuler(),
      });
      const auditBtn = toolBtn({
        icon: "audit",
        iconOnly: true,
        active: mode === "audit",
        title: `${t("toolAudit", "Page A11y & Overflow Audit")} (${formatHotkey(hk.audit)})`,
        prefetch: "audit",
        onClick: () => actions.toggleMode("audit"),
      });
      const refBtn = toolBtn({
        icon: "layers",
        iconOnly: true,
        active: Boolean(state.referenceOpen || mode === "reference-snap"),
        passive: Boolean(!state.referenceOpen && state.referenceActive),
        title: `${t("toolReference", "Figma / Reference Overlay (Onion-Skin)")} (${formatHotkey(hk.reference || "o")})`,
        prefetch: "reference",
        onClick: () => actions.toggleReferenceOverlay(),
      });
      if (state.referenceActive) {
        refBtn.classList.add("has-ref-active");
      }
      const diffBtn =
        baselineCount > 0
          ? el(
              "button",
              {
                class: `rl-tool-btn has-count has-diff-ready${activeDiffId ? " is-active" : ""}`,
                type: "button",
                title: t("toolVisualDiff", "Before / After Visual Diff ({n} baseline)", { n: baselineCount }),
                "aria-label": t("toolVisualDiff", "Before / After Visual Diff ({n} baseline)", { n: baselineCount }),
                "aria-pressed": String(Boolean(activeDiffId)),
                onPointerenter: () => actions.prefetchChunk?.("diff"),
                onFocus: () => actions.prefetchChunk?.("diff"),
                onClick: () => actions.toggleVisualDiff(),
              },
              [svgIcon("compare", 15), el("span", { class: "rl-count is-diff", text: String(baselineCount) })]
            )
          : null;
      const themeIcon =
        settings.theme === "light" ? "themeLight" : settings.theme === "hc" ? "themeHc" : "themeDark";
      const themeBtn = toolBtn({
        icon: themeIcon,
        iconOnly: true,
        title: t("toolThemeCycle", "Theme: {theme} (click to cycle)", {
          theme: themeDisplayName(settings.theme),
        }),
        onClick: () => actions.cycleTheme(),
      });
      const hideBtn = toolBtn({
        icon: pinsHidden ? "eyeOff" : "eye",
        iconOnly: true,
        passive: pinsHidden,
        title: `${t("eyeTitle", "Show/hide pins")} (${formatHotkey(hk.hidePins)})`,
        onClick: () => actions.togglePinsHidden(),
      });

      dockEl.appendChild(el("span", { class: "rl-divider" }));
      dockEl.appendChild(groupBtn);
      dockEl.appendChild(rulerBtn);
      dockEl.appendChild(auditBtn);
      dockEl.appendChild(refBtn);
      dockEl.appendChild(ledgerBtn);
      if (diffBtn) dockEl.appendChild(diffBtn);
      dockEl.appendChild(el("span", { class: "rl-divider" }));
      dockEl.appendChild(vpAnchorBtn);
      dockEl.appendChild(themeBtn);
      dockEl.appendChild(hideBtn);
      dockEl.appendChild(minBtn);
    } else {
      const overflowAct = getOverflowActivity({
        mode,
        rulerOn,
        referenceOpen: state.referenceOpen,
        referenceActive: state.referenceActive,
        pinsHidden,
        activeDiffId,
        baselineCount,
      });
      moreAnchorBtn = el(
        "button",
        {
          class: `rl-tool-btn is-icon rl-more-btn${state.moreMenuOpen || overflowAct.hasActiveTool ? " is-passive" : ""}`,
          type: "button",
          title: t("dockMoreToolsTitle", "More Tools"),
          "aria-label": t("dockMoreToolsTitle", "More Tools"),
          "aria-expanded": String(Boolean(state.moreMenuOpen)),
          onClick: () => actions.toggleMoreMenu(),
        },
        [
          svgIcon("more", 15),
          overflowAct.hasActiveTool || overflowAct.hasPendingDiff
            ? el("span", {
                class: `rl-tool-dot${!overflowAct.hasActiveTool && overflowAct.hasPendingDiff ? " is-diff" : ""}`,
                "aria-hidden": "true",
              })
            : null,
        ]
      );

      dockEl.appendChild(ledgerBtn);
      dockEl.appendChild(vpAnchorBtn);
      dockEl.appendChild(moreAnchorBtn);
      dockEl.appendChild(minBtn);
    }
  }

  function render() {
    if (destroyed || magnetic.isDragging()) return;
    const state = store.getState();
    const { settings, mode, rulerOn, pinsHidden, minimized, pins, baselines, activeDiffId, ledgerOpen, viewportWidth } = state;
    const openCount = pins.filter((p) => !p.resolved && p.kind !== "draw").length;
    const baselineCount = Array.isArray(baselines) ? baselines.length : 0;

    dockEl.setAttribute("aria-label", t("toolbarAria", "Redline Atelier Toolbar"));

    if (minimized) {
      hudRefs = null;
      dockRecTimerEl = null;
      lastDockRenderKey = "";
      lastResolvedTier = "";
      lastLayoutVw = 0;
      wrap.style.display = "none";
      closeMenus();
      clear(puck);
      puck.style.display = "flex";
      puck.setAttribute("title", t("toolbarHiddenTitle", "Show toolbar"));
      puck.appendChild(el("span", { class: "rl-brand-mark" }, [svgIcon("brand", 13)]));
      puck.appendChild(el("span", { text: "Redline" }));
      if (openCount > 0) {
        puck.appendChild(el("span", { class: "rl-count", text: String(openCount) }));
      }
      return;
    }

    puck.style.display = "none";
    wrap.style.display = "flex";
    wrap.dataset.dock = settings.dock;

    const envActive = isEnvSimActive(state.envSim);
    const vpShortTag = state.envSim?.zoom > 1
      ? `${Math.round(state.envSim.zoom * 100)}%`
      : state.envSim?.textSpacing
        ? "1.4.12"
        : state.envSim?.colorScheme && state.envSim.colorScheme !== "auto"
          ? state.envSim.colorScheme === "dark" ? t("simSchemeDark", "Dark") : t("simSchemeLight", "Light")
          : viewportWidth
            ? `${viewportWidth}`
            : "";

    const primaryLabels = [
      t("commentTool", "Comment"),
      t("adjustTool", "Style"),
      t("drawTool", "Draw"),
      t("reproTool", "Repro"),
    ];
    const vw = getViewportWidth();
    const layoutArgs = {
      viewportWidth: vw,
      primaryLabels,
      hasDiff: baselineCount > 0,
      vpTag: vpShortTag,
      isRecording: Boolean(state.reproRecording),
      edgeMargin: vw <= 680 ? 12 : 20,
    };
    const nominalLayout = resolveDockLayout(layoutArgs);
    const isCornerDocked =
      !nominalLayout.centerHorizontalDock &&
      (settings.dock.endsWith("-left") || settings.dock.endsWith("-right"));
    const maxAllowed = Math.max(240, vw - (isCornerDocked ? 32 : 20));

    const dockKey = JSON.stringify([
      nominalLayout.tier,
      nominalLayout.compactMobile,
      nominalLayout.centerHorizontalDock,
      settings.dock,
      settings.theme,
      settings.lang,
      t.getLang(),
      t.hasLocale(t.getLang()),
      primaryLabels,
      settings.hotkeys,
      mode,
      rulerOn,
      pinsHidden,
      openCount,
      baselineCount,
      activeDiffId,
      ledgerOpen,
      viewportWidth,
      state.viewportMenuOpen,
      state.moreMenuOpen,
      state.reproRecording,
      state.referenceOpen,
      state.referenceActive,
      state.referenceLocked,
      state.envSim,
      state.envSchemeRules,
      state.envReflow?.clippedCount || 0,
      state.envReflow?.horizontalOverflowPx || 0,
    ]);

    const cacheStillValid =
      dockKey === lastDockRenderKey &&
      dockEl.childElementCount > 0 &&
      !measureDockOverflow(maxAllowed) &&
      (lastResolvedTier === nominalLayout.tier || vw <= lastLayoutVw);

    if (cacheStillValid) {
      renderRibbon(state);
      if (state.reproRecording && dockRecTimerEl) {
        dockRecTimerEl.textContent = `${((state.reproElapsedMs || 0) / 1000).toFixed(1)}s`;
      }
      const activeLayout =
        lastResolvedTier && lastResolvedTier !== nominalLayout.tier
          ? resolveDockLayout({ ...layoutArgs, forcedTier: lastResolvedTier })
          : nominalLayout;
      if (!activeLayout.useOverflowMenu && state.moreMenuOpen) {
        closeMoreMenu();
        store.setState({ moreMenuOpen: false });
        return;
      }
      if (state.viewportMenuOpen) renderVpMenu(state);
      if (state.moreMenuOpen) renderMoreMenu(state, activeLayout);
      return;
    }

    let layout = nominalLayout;
    applyDockLayoutAttrs(layout);
    populateDockContents(state, layout, { openCount, baselineCount, envActive, vpShortTag });

    // Measured-DOM zero-clipping guard: if actual rendered width (e.g. fallback system font
    // under strict site CSP or OS text scaling) still exceeds the visible pane, step down tiers.
    for (let guard = 0; guard < 4; guard += 1) {
      const corner =
        !layout.centerHorizontalDock &&
        (settings.dock.endsWith("-left") || settings.dock.endsWith("-right"));
      const allowed = Math.max(240, vw - (corner ? 32 : 20));
      if (!measureDockOverflow(allowed)) break;
      const steppedTier = nextCompactTier(layout.tier);
      if (steppedTier) {
        layout = resolveDockLayout({ ...layoutArgs, forcedTier: steppedTier });
        applyDockLayoutAttrs(layout);
        populateDockContents(state, layout, { openCount, baselineCount, envActive, vpShortTag });
      } else if (!layout.compactMobile) {
        layout = { ...layout, compactMobile: true, centerHorizontalDock: true };
        applyDockLayoutAttrs(layout);
        break;
      } else {
        break;
      }
    }

    lastDockRenderKey = dockKey;
    lastResolvedTier = layout.tier;
    lastLayoutVw = vw;

    // Auto-close overflow tray if viewport expanded past mobile tier
    if (!layout.useOverflowMenu && state.moreMenuOpen) {
      closeMoreMenu();
      store.setState({ moreMenuOpen: false });
      return;
    }

    renderRibbon(state);
    renderVpMenu(state);
    renderMoreMenu(state, layout);
  }

  function toolBtn({ icon, label, kbd, iconOnly, active, passive, title, prefetch, onClick }) {
    const classes = ["rl-tool-btn"];
    if (iconOnly) classes.push("is-icon");
    if (active) classes.push("is-active");
    else if (passive) classes.push("is-passive");

    return el(
      "button",
      {
        class: classes.join(" "),
        type: "button",
        title: title || label || "",
        "aria-label": title || label || icon,
        "aria-pressed": String(Boolean(active || passive)),
        onPointerenter: prefetch ? () => actions.prefetchChunk?.(prefetch) : undefined,
        onFocus: prefetch ? () => actions.prefetchChunk?.(prefetch) : undefined,
        onClick,
      },
      [
        svgIcon(icon, 15),
        !iconOnly && label ? el("span", { class: "rl-btn-text", text: label }) : null,
        !iconOnly && kbd ? el("span", { class: "rl-kbd", text: kbd }) : null,
      ]
    );
  }

  const resizeScheduler = createFrameScheduler(() => {
    render();
  });
  const onViewportResize = () => {
    if (!destroyed) resizeScheduler.schedule();
  };
  let resizeObserver = null;
  if (typeof window !== "undefined") {
    window.addEventListener("resize", onViewportResize, { passive: true });
    window.visualViewport?.addEventListener?.("resize", onViewportResize, { passive: true });
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(onViewportResize);
      if (root instanceof Element) resizeObserver.observe(root);
      if (document.documentElement) resizeObserver.observe(document.documentElement);
    }
    if (document.fonts?.ready && typeof document.fonts.ready.then === "function") {
      document.fonts.ready.then(onViewportResize).catch(() => {});
    }
  }

  const unsub = store.subscribe(render);
  render();

  return {
    render,
    closeVpMenu: closeMenus,
    animateDockTo: (target) => magnetic.animateDockTo(target),
    isDragging: () => magnetic.isDragging(),
    destroy() {
      destroyed = true;
      resizeScheduler.cancel();
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("resize", onViewportResize);
        window.visualViewport?.removeEventListener?.("resize", onViewportResize);
      }
      magnetic.destroy();
      unsub();
      closeMenus();
      wrap.remove();
      puck.remove();
    },
  };
}

  exports.createDock = createDock;
  };

  __mods["ui/pins.js"] = function(__req, exports) {
const { el, clear } = __req("ui/dom-builder.js");
const { locate, quickLabel, cssPath } = __req("core/dom.js");
const { pickPointAt } = __req("core/capture.js");
const { clusterEdgePins } = __req("core/geometry.js");
const { createLayoutCache, createReadWriteBatcher, applyTransformPos, applyTransformBox, toTranslate3d } = __req("core/layout-cache.js");

function createPinsLayer(root, { store, t, actions }) {
  const tr = typeof t === "function" ? t : (_k, fb) => fb || _k;
  const layer = el("div", { class: "rl-pins-layer" });
  const spotlightEl = el("div", { class: "rl-spotlight", style: { display: "none" } });
  const pinsWrap = el("div");
  const compassWrap = el("div");
  const previewCard = el("div", { class: "rl-pin-preview", style: { display: "none" } });

  layer.appendChild(spotlightEl);
  layer.appendChild(pinsWrap);
  layer.appendChild(compassWrap);
  layer.appendChild(previewCard);
  root.appendChild(layer);

  // Persistent DOM & geometry caches (zero DOM recreation on scroll/resize)
  const targetCache = new Map(); // pinId -> { selector, el }
  const pinNodes = new Map(); // pinId -> { btn, numEl, posState, className, ariaLabel, numText, visible, pinRef, x, y }
  const compassNodes = []; // pooled compass buttons
  const spotlightState = { x: NaN, y: NaN, w: NaN, h: NaN, visible: false };
  const previewState = { x: NaN, y: NaN, visible: false };
  let activeDragPinId = null;
  let pendingForceMeasure = false;
  let scrollInstantTimer = 0;

  const batcher = createReadWriteBatcher();

  const layoutCache = createLayoutCache({
    rootMargin: "140px 140px 140px 140px",
    onInvalidate() {
      scheduleUpdate(false);
    },
  });

  function registerTarget(pinId, selector, element) {
    if (!pinId) return;
    if (element && element.nodeType === 1 && element.isConnected !== false) {
      targetCache.set(pinId, {
        selector: typeof selector === "string" ? selector : "",
        el: element,
      });
    } else if (typeof selector === "string" && selector !== "") {
      const existing = targetCache.get(pinId);
      if (existing && existing.selector !== selector) {
        targetCache.delete(pinId);
      }
    }
  }

  function resolvePinTarget(pin) {
    if (!pin) return null;
    const cached = targetCache.get(pin.id);
    if (cached && cached.el && cached.el.isConnected) {
      if (!pin.selector || !cached.selector || cached.selector === pin.selector) {
        return cached.el;
      }
    }
    if (!pin.selector) return null;
    const found = locate(pin.selector);
    if (found) {
      targetCache.set(pin.id, { selector: pin.selector, el: found });
      return found;
    }
    targetCache.delete(pin.id);
    return null;
  }

  function showPreview(pin, x, y) {
    if (!pin) return;
    clear(previewCard);
    const title = pin.label || pin.selector || `#${pin.index || ""}`;
    const body =
      pin.comment ||
      (Array.isArray(pin.changes) && pin.changes.length
        ? tr("cssChangesCount", "{n} CSS change(s)", { n: pin.changes.length })
        : pin.kind === "group"
        ? tr("groupedElementsCount", "{n} elements grouped", { n: (pin.selectors || []).length })
        : tr("annotationPinLabel", "Annotation pin"));

    previewCard.appendChild(el("div", { class: "rl-pin-preview-title", text: title }));
    previewCard.appendChild(el("div", { class: "rl-pin-preview-body", text: body }));
    if (pin.repro) {
      const rs = pin.repro.summary || {};
      const dur = ((pin.repro.durationMs || 0) / 1000).toFixed(1);
      previewCard.appendChild(
        el("div", {
          class: "rl-pin-preview-repro",
          text: `REC ${dur}s · ${rs.interactions || 0} act${rs.consoleErrors ? ` · ${rs.consoleErrors} err` : ""}${rs.failedRequests ? ` · ${rs.failedRequests} 4xx/5xx` : ""}`,
        })
      );
    }

    const vp = layoutCache.readViewport();
    const pw = 230;
    const left = Math.max(10, Math.min(vp.width - pw - 10, x + 16));
    const top = Math.max(10, Math.min(vp.height - 76, y - 42));
    applyTransformPos(previewCard, left, top, previewState);
    if (!previewState.visible) {
      previewCard.style.display = "block";
      previewState.visible = true;
    }
  }

  function hidePreview() {
    if (!previewState.visible) return;
    previewCard.style.display = "none";
    previewState.visible = false;
  }

  function startPinDrag(ev, rec) {
    if (ev.button !== 0) return;
    const startX = ev.clientX;
    const startY = ev.clientY;
    let moved = false;

    const onMove = (mEv) => {
      if (!moved && Math.hypot(mEv.clientX - startX, mEv.clientY - startY) < 6) return;
      if (!moved) {
        moved = true;
        activeDragPinId = rec.pinRef.id;
        hidePreview();
      }
      rec.x = mEv.clientX;
      rec.y = mEv.clientY;
      applyTransformPos(rec.btn, mEv.clientX, mEv.clientY, rec.posState);
    };

    const onUp = (uEv) => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      activeDragPinId = null;
      if (!moved) {
        actions.selectPin(rec.pinRef.id);
        return;
      }
      const nextTarget = pickPointAt(uEv.clientX, uEv.clientY);
      if (nextTarget) {
        const r = nextTarget.getBoundingClientRect();
        const relX = r.width > 0 ? Math.max(0.05, Math.min(0.98, (uEv.clientX - r.left) / r.width)) : 0.5;
        const relY = r.height > 0 ? Math.max(0.05, Math.min(0.95, (uEv.clientY - r.top) / r.height)) : 0.5;
        const nextSelector = cssPath(nextTarget);
        targetCache.set(rec.pinRef.id, { selector: nextSelector, el: nextTarget });
        actions.reanchorPin(rec.pinRef.id, {
          tag: nextTarget.tagName ? nextTarget.tagName.toLowerCase() : rec.pinRef.tag || "",
          selector: nextSelector,
          selectors: [nextSelector],
          label: quickLabel(nextTarget),
          target: nextTarget,
          relX,
          relY,
          pageX: Math.round(uEv.clientX + (window.scrollX || 0)),
          pageY: Math.round(uEv.clientY + (window.scrollY || 0)),
        });
      } else {
        scheduleUpdate(true);
      }
    };

    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
  }

  function createPinNode(pin) {
    const numEl = el("span", { class: "rl-pin-num", text: "" });
    const headEl = el("span", { class: "rl-pin-head" }, [numEl]);
    const motionEl = el("span", { class: "rl-pin-motion" }, [headEl]);
    const btn = el("button", { class: "rl-pin", type: "button" }, [motionEl]);
    const rec = {
      btn,
      numEl,
      posState: { x: NaN, y: NaN },
      className: "rl-pin",
      ariaLabel: "",
      numText: "",
      visible: true,
      pinRef: pin,
      x: 0,
      y: 0,
    };
    btn.addEventListener("mouseenter", () => {
      if (activeDragPinId !== null) return;
      showPreview(rec.pinRef, rec.x, rec.y);
    });
    btn.addEventListener("mouseleave", hidePreview);
    btn.addEventListener("pointerdown", (ev) => startPinDrag(ev, rec));
    return rec;
  }

  function pinClassName(pin, selectedPinId) {
    let cls = "rl-pin";
    if (pin.kind === "style") cls += " is-style";
    if (pin.kind === "group") cls += " is-group";
    if (pin.resolved) cls += " is-resolved";
    if (pin.repro) cls += " has-repro";
    if (selectedPinId === pin.id) cls += " is-selected";
    return cls;
  }

  // ─── PHASE 1: READ-ONLY GEOMETRY PASS (ZERO DOM WRITES) ───
  function readLayoutFrame(forceAll = false) {
    const state = store.getState();
    if (state.pinsHidden || state.minimized) {
      layoutCache.syncTracked([]);
      return { hidden: true };
    }

    const activePins = [];
    const targets = [];
    const targetByPin = new Map();
    const activeIds = new Set();

    for (let i = 0; i < state.pins.length; i += 1) {
      const pin = state.pins[i];
      if (!pin || pin.kind === "draw") continue;
      activeIds.add(pin.id);
      const target = resolvePinTarget(pin);
      if (target) {
        targets.push(target);
        targetByPin.set(pin.id, target);
      }
      activePins.push({ pin, num: pin.index || i + 1, target });
    }

    // Prune target cache entries for deleted pins
    for (const id of Array.from(targetCache.keys())) {
      if (!activeIds.has(id)) targetCache.delete(id);
    }

    // Keep ResizeObserver & IntersectionObserver synced to active targets
    layoutCache.syncTracked(targets);

    const useForce = forceAll || pendingForceMeasure;
    pendingForceMeasure = false;

    // Single batched read pass (offscreen elements skip getBoundingClientRect)
    const { viewport, rects } = layoutCache.measureBatch(targets, { forceAll: useForce });
    const vw = viewport.width;
    const vh = viewport.height;
    const sx = viewport.scrollX;
    const sy = viewport.scrollY;

    let spotlightRect = null;
    if (state.spotlightPinId) {
      const spTarget = targetByPin.get(state.spotlightPinId) || null;
      const spHit = spTarget ? rects.get(spTarget) : null;
      if (spHit && spHit.rect) {
        spotlightRect = spHit.rect;
      }
    }

    const items = [];
    const offscreen = [];

    for (let i = 0; i < activePins.length; i += 1) {
      const { pin, num, target } = activePins[i];
      const measured = target ? rects.get(target) : null;
      let x;
      let y;
      let offscreenByObserver = false;

      if (measured && measured.rect) {
        const r = measured.rect;
        const rx = Number.isFinite(pin.relX) ? pin.relX : 0.92;
        const ry = Number.isFinite(pin.relY) ? pin.relY : 0.12;
        x = r.left + r.width * rx;
        y = r.top + r.height * ry;
        offscreenByObserver = measured.offscreen === true;
      } else {
        x = (pin.pageX ?? 100) - sx;
        y = (pin.pageY ?? 100) - sy;
      }

      const inView = !offscreenByObserver && x >= 8 && x <= vw - 8 && y >= 4 && y <= vh - 8;
      if (!inView) {
        offscreen.push({ pin, num, x, y });
      }
      const clampedX = inView ? Math.max(18, Math.min(vw - 18, x)) : x;
      const clampedY = inView ? Math.max(36, Math.min(vh - 8, y)) : y;
      items.push({ pin, num, x: clampedX, y: clampedY, inView });
    }

    const clusters = clusterEdgePins(offscreen, { width: vw, height: vh });
    return {
      hidden: false,
      selectedPinId: state.selectedPinId,
      spotlightRect,
      items,
      clusters,
      activeIds,
    };
  }

  // ─── PHASE 2: WRITE-ONLY COMPOSITOR PASS (ZERO LAYOUT READS) ───
  function writeLayoutFrame(frame) {
    if (!frame) return;

    if (frame.hidden) {
      hidePreview();
      if (spotlightState.visible) {
        spotlightEl.style.display = "none";
        spotlightState.visible = false;
      }
      for (const rec of pinNodes.values()) {
        if (rec.visible) {
          rec.btn.style.display = "none";
          rec.visible = false;
        }
      }
      for (const entry of compassNodes) {
        if (entry.visible) {
          entry.btn.style.display = "none";
          entry.visible = false;
        }
      }
      return;
    }

    // Spotlight (transform: translate3d + width/height only on delta)
    if (frame.spotlightRect) {
      const r = frame.spotlightRect;
      applyTransformBox(spotlightEl, r.left - 6, r.top - 6, r.width + 12, r.height + 12, spotlightState);
      if (!spotlightState.visible) {
        spotlightEl.style.display = "block";
        spotlightState.visible = true;
      }
    } else if (spotlightState.visible) {
      spotlightEl.style.display = "none";
      spotlightState.visible = false;
    }

    // Remove DOM nodes for deleted pins
    for (const [id, rec] of Array.from(pinNodes.entries())) {
      if (!frame.activeIds.has(id)) {
        rec.btn.remove();
        pinNodes.delete(id);
      }
    }

    // Reconcile visible pins (transform: translate3d only; offscreen pins skipped!)
    const newFragment = document.createDocumentFragment();
    let hasNewNodes = false;

    for (let i = 0; i < frame.items.length; i += 1) {
      const { pin, num, x, y, inView } = frame.items[i];
      const existing = pinNodes.get(pin.id);

      if (!inView) {
        // Offscreen pin: hide without mutating transform
        if (existing && existing.visible) {
          existing.btn.style.display = "none";
          existing.visible = false;
        }
        continue;
      }

      let rec = existing;
      if (!rec) {
        rec = createPinNode(pin);
        pinNodes.set(pin.id, rec);
        newFragment.appendChild(rec.btn);
        hasNewNodes = true;
      }

      rec.pinRef = pin;

      const nextCls = pinClassName(pin, frame.selectedPinId);
      if (rec.className !== nextCls) {
        rec.btn.className = nextCls;
        rec.className = nextCls;
      }

      const nextNumText = String(num);
      if (rec.numText !== nextNumText) {
        rec.numEl.textContent = nextNumText;
        rec.numText = nextNumText;
      }

      const nextAria = tr("pinAriaLabel", "Pin {n}: {label}", { n: num, label: pin.label || pin.selector || "" });
      if (rec.ariaLabel !== nextAria) {
        rec.btn.setAttribute("aria-label", nextAria);
        rec.ariaLabel = nextAria;
      }

      if (!rec.visible) {
        rec.btn.style.display = "";
        rec.visible = true;
      }

      if (activeDragPinId !== pin.id) {
        rec.x = x;
        rec.y = y;
        applyTransformPos(rec.btn, x, y, rec.posState);
      }
    }

    if (hasNewNodes) {
      pinsWrap.appendChild(newFragment);
    }

    // Reconcile offscreen compass chips via pooled buttons + translate3d
    const clusters = frame.clusters;
    const compassFrag = document.createDocumentFragment();
    let hasNewCompass = false;

    for (let i = 0; i < clusters.length; i += 1) {
      const cluster = clusters[i];
      const arrow =
        cluster.side === "top"
          ? "↑"
          : cluster.side === "bottom"
          ? "↓"
          : cluster.side === "left"
          ? "←"
          : "→";
      const firstPin = cluster.pins[0];
      const label =
        cluster.pins.length === 1
          ? `${arrow} #${firstPin.index || 1}`
          : `${arrow} ${tr("pinsCount", "{n} pins", { n: cluster.pins.length })}`;

      let entry = compassNodes[i];
      if (!entry) {
        const btn = el("button", { class: "rl-compass", type: "button", text: label });
        entry = { btn, posState: { x: NaN, y: NaN }, label, targetPinId: firstPin.id, visible: true };
        btn.addEventListener("click", () => {
          if (entry.targetPinId) actions.jumpToPin(entry.targetPinId);
        });
        compassNodes.push(entry);
        compassFrag.appendChild(btn);
        hasNewCompass = true;
      }

      entry.targetPinId = firstPin.id;
      if (entry.label !== label) {
        entry.btn.textContent = label;
        entry.label = label;
      }
      if (!entry.visible) {
        entry.btn.style.display = "";
        entry.visible = true;
      }
      applyTransformPos(entry.btn, cluster.x, cluster.y, entry.posState);
    }

    if (hasNewCompass) {
      compassWrap.appendChild(compassFrag);
    }

    for (let i = clusters.length; i < compassNodes.length; i += 1) {
      const entry = compassNodes[i];
      if (entry.visible) {
        entry.btn.style.display = "none";
        entry.visible = false;
      }
    }
  }

  function renderNow(forceAll = true) {
    batcher.cancel("pins");
    const frame = readLayoutFrame(forceAll);
    writeLayoutFrame(frame);
  }

  function scheduleUpdate(forceAll = false) {
    const state = store.getState();
    if (state.pinsHidden || state.minimized || !state.pins.some((p) => p.kind !== "draw")) return;
    if (forceAll) pendingForceMeasure = true;
    batcher.schedule(
      "pins",
      () => readLayoutFrame(false),
      (frame) => writeLayoutFrame(frame)
    );
  }

  function markSpotlightInstant() {
    if (!spotlightState.visible) return;
    spotlightEl.classList.add("is-instant");
    if (scrollInstantTimer) clearTimeout(scrollInstantTimer);
    scrollInstantTimer = setTimeout(() => {
      scrollInstantTimer = 0;
      spotlightEl.classList.remove("is-instant");
    }, 120);
  }

  function onScroll(ev) {
    const target = ev?.target;
    if (
      target &&
      target !== document &&
      target !== window &&
      target !== document.documentElement &&
      target !== document.body
    ) {
      // Nested scrollable container: invalidate only pins inside it
      layoutCache.invalidateWithin(target);
    }
    hidePreview();
    markSpotlightInstant();
    scheduleUpdate(false);
  }

  function onResize() {
    layoutCache.invalidateAll();
    hidePreview();
    markSpotlightInstant();
    scheduleUpdate(true);
  }

  window.addEventListener("scroll", onScroll, { passive: true, capture: true });
  window.addEventListener("resize", onResize, { passive: true });
  const unsub = store.subscribe(() => {
    hidePreview();
    layoutCache.invalidateAll();
    renderNow(true);
  });
  renderNow(true);

  return {
    render: () => renderNow(true),
    registerTarget,
    getCacheStats: () => layoutCache.getStats(),
    destroy() {
      unsub();
      if (scrollInstantTimer) {
        clearTimeout(scrollInstantTimer);
        scrollInstantTimer = 0;
      }
      batcher.cancel();
      layoutCache.destroy();
      targetCache.clear();
      pinNodes.clear();
      compassNodes.length = 0;
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("resize", onResize);
      layer.remove();
    },
  };
}

  exports.createPinsLayer = createPinsLayer;
  };

  __mods["ui/pin-ledger.js"] = function(__req, exports) {
const { el, clear, svgIcon } = __req("ui/dom-builder.js");
const { locate } = __req("core/dom.js");
const { formatSourceSummary } = __req("core/component-source.js");
const { findBaselineForPin } = __req("core/baseline-diff.js");
const { formatSimStateSummary } = __req("core/state-simulator.js");

function createPinLedger(root, { store, t, actions }) {
  let drawerEl = null;

  function close() {
    if (drawerEl) {
      drawerEl.remove();
      drawerEl = null;
    }
  }

  function render() {
    const state = store.getState();
    if (!state.ledgerOpen || state.minimized) {
      close();
      return;
    }

    if (!drawerEl) {
      drawerEl = el("aside", { class: "rl-drawer", role: "region", "aria-label": t("ledgerTitle", "Pin Ledger") });
      root.appendChild(drawerEl);
    }

    clear(drawerEl);

    const allPins = (state.pins || []).filter((p) => p.kind !== "draw");
    const openPins = allPins.filter((p) => !p.resolved);
    const resolvedPins = allPins.filter((p) => p.resolved);
    const baselines = Array.isArray(state.baselines) ? state.baselines : [];
    const filter = state.ledgerFilter || "all";
    const visible =
      filter === "open" ? openPins : filter === "resolved" ? resolvedPins : allPins;

    const head = el("div", { class: "rl-drawer-head" }, [
      el("div", { class: "rl-drawer-title" }, [
        svgIcon("ledger", 16),
        el("span", { text: t("ledgerTitle", "Pin Ledger") }),
        el("span", { class: "rl-mono", style: { fontSize: "12px", color: "var(--rl-text-dim)" }, text: `${openPins.length}/${allPins.length}` }),
      ]),
      el("div", { class: "rl-pop-actions" }, [
        el("button", {
          class: "rl-icon-btn",
          type: "button",
          title: t("close", "Close"),
          onClick: () => store.setState({ ledgerOpen: false }),
        }, [svgIcon("close", 15)]),
      ]),
    ]);

    const tabs = el("div", { class: "rl-drawer-tabs", role: "tablist" }, [
      filterTab("all", `${t("all", "All")} (${allPins.length})`, filter),
      filterTab("open", `${t("open", "Open")} (${openPins.length})`, filter),
      filterTab("resolved", `${t("resolvedStatus", "Resolved")} (${resolvedPins.length})`, filter),
      filterTab("baselines", `${t("diffTabBaselines", "Diffs")} (${baselines.length})`, filter),
    ]);

    const body = el("div", { class: "rl-drawer-body" });

    if (filter === "baselines") {
      if (!baselines.length) {
        body.appendChild(
          el("div", { class: "rl-empty-state" }, [
            svgIcon("compare", 22),
            el("div", { style: { fontWeight: "600", color: "var(--rl-text)" }, text: t("diffEmptyTitle", "No saved baselines yet") }),
            el("div", { style: { fontSize: "12px" }, text: t("diffEmptyHint", "Drop a pin or style edit to save a Before snapshot automatically. After reload, compare Before vs After live.") }),
          ])
        );
      } else {
        for (const base of baselines) {
          const isCurrent = state.activeDiffId === base.id;
          const srcText = formatSourceSummary(base.source) || (base.component ? `<${base.component}>` : "");
          const capturedTime = base.capturedAt ? new Date(base.capturedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
          const item = el(
            "div",
            {
              class: `rl-list-item${isCurrent ? " is-selected" : ""}`,
              onMouseenter: () => {
                const target = base.selector ? locate(base.selector) : null;
                if (target) actions.highlightElement(target);
              },
              onMouseleave: () => actions.clearHighlight(),
            },
            [
              el("div", { class: "rl-baseline-card" }, [
                base.thumbUrl || base.dataUrl
                  ? el("img", {
                      class: "rl-baseline-thumb",
                      src: base.thumbUrl || base.dataUrl,
                      alt: t("diffBeforeAlt", "Before baseline snapshot"),
                    })
                  : null,
                el("div", { class: "rl-baseline-info" }, [
                  el("div", { class: "rl-list-top" }, [
                    el("span", {
                      style: {
                        fontSize: "12.5px",
                        fontWeight: "600",
                        color: "var(--rl-text)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      },
                      text: base.label || base.selector || t("pseudoElement", "Element"),
                    }),
                    el("div", { class: "rl-pop-actions" }, [
                      el("button", {
                        class: "rl-icon-btn",
                        type: "button",
                        title: t("diffAcceptTitle", "Mark fix verified and clear baseline"),
                        onClick: () => actions.acceptBaseline(base.id),
                      }, [svgIcon("check", 14)]),
                      el("button", {
                        class: "rl-icon-btn is-danger",
                        type: "button",
                        title: t("delete", "Delete"),
                        onClick: () => actions.deleteBaseline(base.id),
                      }, [svgIcon("trash", 14)]),
                    ]),
                  ]),
                  srcText ? el("div", { class: "rl-list-source", title: base.source?.location || srcText, text: srcText }) : null,
                  base.comment ? el("div", { class: "rl-list-text", text: base.comment }) : null,
                ]),
              ]),
              el("div", { class: "rl-list-foot" }, [
                el("span", {
                  class: "rl-mono",
                  text: `${base.elWidth || base.width}×${base.elHeight || base.height}px${capturedTime ? ` · ${capturedTime}` : ""}`,
                }),
                el("button", {
                  class: `rl-btn is-sm${isCurrent ? "" : " is-primary"}`,
                  type: "button",
                  onClick: () => {
                    if (isCurrent) {
                      actions.closeVisualDiff();
                    } else {
                      store.setState({ ledgerOpen: false });
                      actions.openVisualDiff(base.id);
                    }
                  },
                }, [svgIcon("compare", 13), el("span", { text: isCurrent ? t("close", "Close") : t("diffCompare", "Compare") })]),
              ]),
            ]
          );
          body.appendChild(item);
        }
      }
    } else if (!visible.length) {
      body.appendChild(
        el("div", { class: "rl-empty-state" }, [
          svgIcon("comment", 22),
          el("div", { style: { fontWeight: "600", color: "var(--rl-text)" }, text: t("ledgerEmpty", "No pins in this view") }),
          el("div", { style: { fontSize: "12px" }, text: t("ledgerEmptyHint", "Press C to annotate any element or V to record live CSS edits.") }),
        ])
      );
    } else {
      visible.forEach((pin, idx) => {
        const num = pin.index || idx + 1;
        const idxCls = ["rl-list-idx"];
        if (pin.resolved) idxCls.push("is-resolved");
        else if (pin.kind === "style") idxCls.push("is-style");
        const matchedBaseline = findBaselineForPin(baselines, pin);

        const summary =
          pin.comment ||
          (Array.isArray(pin.changes) && pin.changes.length
            ? pin.changes.map((c) => `${c.prop}: ${c.after}`).slice(0, 2).join(" · ")
            : pin.kind === "group"
            ? t("groupedElementsCount", "{n} elements grouped", { n: (pin.selectors || []).length })
            : t("annotationFallback", "Annotation"));

        const item = el("div", {
          class: `rl-list-item${state.selectedPinId === pin.id ? " is-selected" : ""}`,
          onMouseenter: () => {
            const target = pin.selector ? locate(pin.selector) : null;
            if (target) actions.highlightElement(target);
          },
          onMouseleave: () => actions.clearHighlight(),
        }, [
          el("div", { class: "rl-list-top" }, [
            el("button", {
              class: "rl-list-label",
              type: "button",
              onClick: () => actions.jumpToPin(pin.id),
            }, [
              el("span", { class: idxCls.join(" "), text: String(num) }),
              el("span", {
                style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
                text: pin.label || pin.selector || t("pseudoElement", "Element"),
              }),
            ]),
            el("div", { class: "rl-pop-actions" }, [
              el("button", {
                class: `rl-icon-btn${pin.resolved ? " is-active" : ""}`,
                type: "button",
                title: pin.resolved ? t("reopen", "Reopen") : t("resolve", "Resolve"),
                onClick: () => actions.toggleResolvePin(pin.id),
              }, [svgIcon("check", 14)]),
              el("button", {
                class: "rl-icon-btn is-danger",
                type: "button",
                title: t("delete", "Delete"),
                onClick: () => actions.deletePin(pin.id),
              }, [svgIcon("trash", 14)]),
            ]),
          ]),
          (() => {
            const srcText = formatSourceSummary(pin.source) || (pin.component ? `<${pin.component}>` : "");
            return srcText
              ? el("div", { class: "rl-list-source", title: pin.source?.location || srcText, text: srcText })
              : null;
          })(),
          el("div", { class: "rl-list-text", text: summary }),
          pin.reference
            ? (() => {
                const d = pin.reference.delta;
                const fmt = (n) => (n > 0 ? `+${n}` : `${n}`);
                const deltaStr = d ? ` · Δ${fmt(d.dx)},${fmt(d.dy)}px` : "";
                return el("div", { class: "rl-ref-ledger-tag" }, [
                  svgIcon("layers", 12),
                  el("span", { text: `${pin.reference.name}${deltaStr}` }),
                ]);
              })()
            : null,
          (() => {
            const simText = formatSimStateSummary(pin.simState);
            return simText
              ? el("div", { class: "rl-sim-ledger-tag" }, [
                  svgIcon("viewport", 12),
                  el("span", { text: simText }),
                ])
              : null;
          })(),
          pin.repro
            ? (() => {
                const rs = pin.repro.summary || {};
                const dur = ((pin.repro.durationMs || 0) / 1000).toFixed(1);
                const issues = (rs.consoleErrors || 0) + (rs.failedRequests || 0);
                return el("div", { class: `rl-repro-ledger-tag${issues > 0 ? " has-issues" : ""}` }, [
                  svgIcon(pin.repro.clip ? "video" : "activity", 12),
                  el("span", {
                    text: `${dur}s · ${rs.interactions || 0} act${rs.consoleErrors ? ` · ${rs.consoleErrors} err` : ""}${rs.failedRequests ? ` · ${rs.failedRequests} net` : ""}`,
                  }),
                ]);
              })()
            : null,
          el("div", { class: "rl-list-foot" }, [
            el("span", {
              class: "rl-mono",
              text: `${t(
                pin.kind === "style" ? "pinKindStyle" : pin.kind === "group" ? "pinKindGroup" : "pinKindComment",
                pin.kind || "comment"
              )}${pin.changes?.length ? ` · ${pin.changes.length} Δ` : ""}`,
            }),
            el("div", { style: { display: "flex", alignItems: "center", gap: "4px" } }, [
              matchedBaseline
                ? el("button", {
                    class: "rl-btn is-ghost is-sm",
                    type: "button",
                    title: t("diffCompareBeforeAfter", "Compare Before / After"),
                    onClick: () => {
                      store.setState({ ledgerOpen: false });
                      actions.openVisualDiff(matchedBaseline.id);
                    },
                  }, [svgIcon("compare", 12), el("span", { text: t("diffShort", "Diff") })])
                : null,
              el("button", {
                class: "rl-btn is-ghost is-sm",
                type: "button",
                text: t("inspect", "Inspect"),
                onClick: () => actions.jumpToPin(pin.id),
              }),
            ]),
          ]),
        ]);

        body.appendChild(item);
      });
    }

    drawerEl.appendChild(head);
    drawerEl.appendChild(tabs);
    drawerEl.appendChild(body);
  }

  function filterTab(id, label, current) {
    return el("button", {
      class: `rl-filter-tab${current === id ? " is-active" : ""}`,
      type: "button",
      role: "tab",
      "aria-selected": String(current === id),
      text: label,
      onClick: () => store.setState({ ledgerFilter: id }),
    });
  }

  const unsub = store.subscribe(render);
  render();

  return {
    render,
    close,
    destroy() {
      unsub();
      close();
    },
  };
}

  exports.createPinLedger = createPinLedger;
  };

  __mods["ui/composer.js"] = function(__req, exports) {
const { el, clear, svgIcon, makeDraggable } = __req("ui/dom-builder.js");
const { quickLabel, cssPath, detectPseudos } = __req("core/dom.js");
const { inspectElementSource, frameworkDisplayName, formatSourceSummary } = __req("core/component-source.js");
const { placePopover, boxModelOf, roundPx } = __req("core/geometry.js");
const { decodePastedImage } = __req("core/capture.js");
const { dictateLocale } = __req("core/i18n.js");
const { releaseReproMedia } = __req("core/repro-meta.js");
const { formatReferenceDeltaSummary } = __req("core/reference-overlay.js");
const { formatSimStateSummary } = __req("core/state-simulator.js");

const MAX_CHARS = 300;

const QUICK_TEMPLATE_DEFS = [
  { id: "spacing", labelKey: "tmplSpacingLabel", fallbackLabel: "Tighten spacing", textKey: "tmplSpacingText", fallbackText: "Tighten padding and alignment here to match surrounding rhythm." },
  { id: "contrast", labelKey: "tmplContrastLabel", fallbackLabel: "Fix contrast", textKey: "tmplContrastText", fallbackText: "Increase text contrast to pass WCAG AA (4.5:1+)." },
  { id: "copy", labelKey: "tmplCopyLabel", fallbackLabel: "Refine copy", textKey: "tmplCopyText", fallbackText: "Shorten and clarify this copy for quicker scannability." },
  { id: "responsive", labelKey: "tmplMobileLabel", fallbackLabel: "Mobile wrap", textKey: "tmplMobileText", fallbackText: "Check mobile wrapping and prevent horizontal overflow." },
];

function createComposer(root, { t, lang, getSimState, mountReproCard, onSubmit, onCancel, onRecordRepro, onCopyTrace, onHighlightSelector, onClearHighlight }) {
  let card = null;
  let cleanupDrag = null;
  let recognition = null;
  let dictating = false;

  function close() {
    stopDictation();
    if (cleanupDrag) {
      cleanupDrag();
      cleanupDrag = null;
    }
    if (card) {
      card.remove();
      card = null;
    }
  }

  function stopDictation() {
    if (recognition) {
      try {
        recognition.stop();
      } catch {
        // Ignore stop errors
      }
      recognition = null;
    }
    dictating = false;
  }

  function open({ target, groupElements = [], clickPoint, repro = null, reference = null, draftComment = "" }) {
    close();
    const isGroup = groupElements.length >= 2;
    const anchorEl = isGroup ? groupElements[0] : target;
    if (!anchorEl) return;

    const label = isGroup
      ? t("groupedElementsCount", "{n} elements grouped", { n: groupElements.length })
      : quickLabel(anchorEl);
    const source = isGroup ? null : inspectElementSource(anchorEl, { fresh: true });
    const comp = source?.component || null;
    const sourceSummary = formatSourceSummary(source);
    const pseudos = isGroup ? { before: false, after: false } : detectPseudos(anchorEl);
    const bm = boxModelOf(anchorEl);
    const fmtBox = (b) => b ? `${roundPx(b.top)}/${roundPx(b.right)}/${roundPx(b.bottom)}/${roundPx(b.left)}px` : "0px";
    const spacingText = bm ? `M ${fmtBox(bm.margin)} · P ${fmtBox(bm.padding)}` : "M 0px · P 0px";

    let selectedPseudo = "";
    let includeSpacing = false;
    let attachment = null;
    let attachedRepro = repro || null;
    let attachedReference = reference || null;
    let attachedSimState = typeof getSimState === "function" ? getSimState() : null;

    card = el("section", { class: "rl-card", role: "dialog", "aria-label": t("composerTitle", "New Redline Note") });

    const head = el("div", { class: "rl-pop-head" }, [
      el("div", { class: "rl-pop-title-wrap" }, [
        el("div", { class: "rl-pop-title", text: isGroup ? t("groupNoteTitle", "Group Feedback") : t("commentTitle", "Redline Note") }),
        el("div", {
          class: "rl-pop-sub",
          title: source?.location || label,
          text: sourceSummary ? `${label} · ${sourceSummary}` : label,
        }),
      ]),
      el("div", { class: "rl-pop-actions" }, [
        el("button", {
          class: "rl-icon-btn",
          type: "button",
          title: t("close", "Close"),
          onClick: () => {
            close();
            if (onCancel) onCancel();
          },
        }, [svgIcon("close", 15)]),
      ]),
    ]);

    const body = el("div", { class: "rl-pop-body" });

    // Direct Source Mapping strip when component / file:line / testId is detected
    if (source && (source.location || source.component || source.testId)) {
      const fwText = frameworkDisplayName(source.framework, source.rsc);
      body.appendChild(
        el("div", { class: "rl-source-strip" }, [
          el("div", { class: "rl-source-ident" }, [
            fwText ? el("span", { class: `rl-source-fw is-${source.framework}`, text: fwText }) : null,
            source.component ? el("span", { class: "rl-source-comp", text: `<${source.component}>` }) : null,
          ]),
          source.location
            ? el("div", { class: "rl-source-loc", title: source.location, text: source.location })
            : source.testId
              ? el("div", { class: "rl-source-meta", text: `${source.testIdAttr}="${source.testId}"` })
              : null,
        ])
      );
    }

    // Scope row: pseudo toggle + spacing context toggle
    const scopeRow = el("div", { class: "rl-scope-row" });
    if (!isGroup && (pseudos.before || pseudos.after)) {
      const seg = el("div", { class: "rl-seg-sm" });
      const opts = [
        { val: "", label: t("pseudoElement", "Element") },
        ...(pseudos.before ? [{ val: "::before", label: "::before" }] : []),
        ...(pseudos.after ? [{ val: "::after", label: "::after" }] : []),
      ];
      const btns = [];
      for (const opt of opts) {
        const b = el("button", {
          class: `rl-seg-btn${opt.val === "" ? " is-active" : ""}`,
          type: "button",
          text: opt.label,
          onClick: () => {
            selectedPseudo = opt.val;
            btns.forEach((x) => x.classList.toggle("is-active", x === b));
          },
        });
        btns.push(b);
        seg.appendChild(b);
      }
      scopeRow.appendChild(seg);
    }

    const spacingBtn = el("button", {
      class: "rl-btn is-sm",
      type: "button",
      title: spacingText,
      text: `+ ${t("attachSpacing", "Box spacing")}`,
      onClick: () => {
        includeSpacing = !includeSpacing;
        spacingBtn.classList.toggle("is-primary", includeSpacing);
      },
    });
    scopeRow.appendChild(spacingBtn);

    if (typeof onRecordRepro === "function") {
      const reproBtn = el(
        "button",
        {
          class: `rl-btn is-sm${attachedRepro ? " is-primary" : ""}`,
          type: "button",
          title: t("toolReproTitle", "Record Bug Micro-Repro (3–8s + Trace)"),
          onClick: () => {
            const currentDraft = textarea.value;
            close();
            onRecordRepro({
              target: anchorEl,
              groupElements: isGroup ? [...groupElements] : [],
              clickPoint,
              draftComment: currentDraft,
            });
          },
        },
        [
          svgIcon("record", 12),
          el("span", {
            text: attachedRepro ? t("reproRerecord", "Record again") : t("reproAttachBtn", "Record Repro"),
          }),
        ]
      );
      scopeRow.appendChild(reproBtn);
    }

    body.appendChild(scopeRow);

    // Quick intent templates
    const tmplRow = el("div", { class: "rl-templates" });
    for (const tmpl of QUICK_TEMPLATE_DEFS) {
      const tmplText = t(tmpl.textKey, tmpl.fallbackText);
      tmplRow.appendChild(
        el("button", {
          class: "rl-tmpl-btn",
          type: "button",
          text: t(tmpl.labelKey, tmpl.fallbackLabel),
          onClick: () => {
            textarea.value = textarea.value ? `${textarea.value.trim()} ${tmplText}` : tmplText;
            updateCharMeter();
            textarea.focus();
          },
        })
      );
    }
    body.appendChild(tmplRow);

    // Textarea + bottom 300-char hairline progress bar
    const textarea = el("textarea", {
      class: "rl-textarea",
      placeholder: t("composerPlaceholder", "Describe the change for your agent… (Ctrl/⌘+Enter to send, paste screenshot)"),
      rows: "3",
    });
    const charBar = el("div", { class: "rl-char-bar" });
    const charCount = el("span", { class: "rl-mono", style: { fontSize: "11px", color: "var(--rl-text-muted)" }, text: `0/${MAX_CHARS}` });

    const taShell = el("div", { class: "rl-textarea-shell" }, [
      textarea,
      el("div", { class: "rl-char-track" }, [charBar]),
    ]);
    body.appendChild(taShell);

    const attachSlot = el("div");
    body.appendChild(attachSlot);

    const refSlot = el("div");
    body.appendChild(refSlot);

    const simSlot = el("div");
    body.appendChild(simSlot);

    const reproSlot = el("div");
    body.appendChild(reproSlot);

    function renderSimStrip() {
      clear(simSlot);
      const summary = formatSimStateSummary(attachedSimState);
      if (!summary) return;
      simSlot.appendChild(
        el("div", { class: "rl-sim-pin-strip" }, [
          el("div", { class: "rl-sim-pin-strip-head" }, [
            svgIcon("viewport", 12),
            el("span", { text: t("simPinContextLabel", "Simulated State") }),
          ]),
          el("div", {
            class: "rl-sim-pin-strip-meta rl-mono",
            text: summary,
          }),
        ])
      );
    }

    function renderReferenceStrip() {
      clear(refSlot);
      if (!attachedReference) return;
      refSlot.appendChild(
        el("div", { class: "rl-ref-pin-strip" }, [
          el("div", { class: "rl-ref-pin-strip-head" }, [
            el("span", { class: "rl-ref-pin-strip-title" }, [
              svgIcon("layers", 12),
              el("span", { text: t("refContextLabel", "Figma / Reference Alignment") }),
            ]),
            el(
              "button",
              {
                class: "rl-icon-btn",
                type: "button",
                title: t("refDetachContext", "Detach reference context"),
                "aria-label": t("refDetachContext", "Detach reference context"),
                onClick: () => {
                  attachedReference = null;
                  renderReferenceStrip();
                },
              },
              [svgIcon("close", 12)]
            ),
          ]),
          el("div", {
            class: "rl-ref-pin-strip-meta rl-mono",
            text: formatReferenceDeltaSummary(attachedReference),
          }),
        ])
      );
    }

    function renderRepro() {
      clear(reproSlot);
      if (!attachedRepro || typeof mountReproCard !== "function") return;
      mountReproCard(reproSlot, attachedRepro, {
        t,
        compact: true,
        onCopy: () => {
          if (typeof onCopyTrace === "function") onCopyTrace();
        },
        onRemove: () => {
          releaseReproMedia(attachedRepro);
          attachedRepro = null;
          renderRepro();
        },
        onRerecord:
          typeof onRecordRepro === "function"
            ? () => {
                const currentDraft = textarea.value;
                releaseReproMedia(attachedRepro);
                close();
                onRecordRepro({
                  target: anchorEl,
                  groupElements: isGroup ? [...groupElements] : [],
                  clickPoint,
                  draftComment: currentDraft,
                });
              }
            : null,
        onHighlightSelector,
        onClearHighlight,
      });
    }

    function renderAttachment() {
      clear(attachSlot);
      if (!attachment) return;
      attachSlot.appendChild(
        el("div", { class: "rl-attach-preview" }, [
          el("img", { src: attachment.thumbUrl || attachment.dataUrl, alt: t("pastedReferenceAlt", "Pasted reference") }),
          el("button", {
            class: "rl-attach-remove",
            type: "button",
            title: t("removeImage", "Remove image"),
            onClick: () => {
              attachment = null;
              renderAttachment();
            },
          }, [svgIcon("close", 13)]),
        ])
      );
    }

    function updateCharMeter() {
      const len = textarea.value.length;
      const pct = Math.min(100, Math.round((len / MAX_CHARS) * 100));
      charBar.style.width = `${pct}%`;
      charBar.classList.toggle("is-warn", len >= MAX_CHARS * 0.8 && len <= MAX_CHARS);
      charBar.classList.toggle("is-over", len > MAX_CHARS);
      charCount.textContent = `${len}/${MAX_CHARS}`;
      charCount.style.color = len > MAX_CHARS ? "var(--rl-danger)" : "var(--rl-text-muted)";
    }

    textarea.addEventListener("input", updateCharMeter);

    textarea.addEventListener("paste", async (ev) => {
      const items = ev.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type && item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (!blob) continue;
          ev.preventDefault();
          const decoded = await decodePastedImage(blob);
          if (decoded) {
            attachment = decoded;
            renderAttachment();
          }
          break;
        }
      }
    });

    textarea.addEventListener("keydown", (ev) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key === "Enter") {
        ev.preventDefault();
        submit();
      }
    });

    // Voice dictation button (if Web Speech API is available)
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const micBtn = SpeechRec
      ? el("button", {
          class: "rl-icon-btn",
          type: "button",
          title: t("dictate", "Voice dictation"),
          onClick: () => {
            if (dictating) {
              stopDictation();
              micBtn.classList.remove("is-active");
              return;
            }
            try {
              recognition = new SpeechRec();
              recognition.lang = dictateLocale(lang ? lang() : "en");
              recognition.interimResults = false;
              recognition.onresult = (resEv) => {
                const text = resEv.results?.[0]?.[0]?.transcript || "";
                if (text) {
                  textarea.value = textarea.value ? `${textarea.value.trim()} ${text}` : text;
                  updateCharMeter();
                }
              };
              recognition.onend = () => {
                dictating = false;
                micBtn.classList.remove("is-active");
              };
              recognition.onerror = () => {
                dictating = false;
                micBtn.classList.remove("is-active");
              };
              dictating = true;
              micBtn.classList.add("is-active");
              recognition.start();
            } catch {
              dictating = false;
            }
          },
        }, [svgIcon("mic", 15)])
      : null;

    function submit() {
      let comment = textarea.value.trim();
      if (!comment && !attachment && !attachedRepro && !attachedReference) {
        textarea.focus();
        return;
      }
      if (!comment && attachedRepro) {
        const s = attachedRepro.summary || {};
        const dur = ((attachedRepro.durationMs || 0) / 1000).toFixed(1);
        comment = t("reproAutoComment", "Bug micro-repro ({s}s · {act} actions, {err} errors, {net} 4xx/5xx)", {
          s: dur,
          act: s.interactions || 0,
          err: s.consoleErrors || 0,
          net: s.failedRequests || 0,
        });
      } else if (!comment && attachedReference) {
        comment = t("refAutoComment", "Alignment divergence vs {name}: {summary}", {
          name: attachedReference.name,
          summary: formatReferenceDeltaSummary(attachedReference),
        });
      }
      const rect = anchorEl.getBoundingClientRect();
      const relX =
        clickPoint && rect.width > 0
          ? Math.max(0.05, Math.min(0.96, (clickPoint.x - rect.left) / rect.width))
          : 0.92;
      const relY =
        clickPoint && rect.height > 0
          ? Math.max(0.05, Math.min(0.95, (clickPoint.y - rect.top) / rect.height))
          : 0.14;

      const payload = {
        kind: isGroup ? "group" : "comment",
        tag: anchorEl?.tagName ? anchorEl.tagName.toLowerCase() : "",
        target: anchorEl,
        groupElements: isGroup ? [...groupElements] : [],
        selector: cssPath(anchorEl),
        selectors: isGroup ? groupElements.map((n) => cssPath(n)) : [cssPath(anchorEl)],
        label,
        component: comp,
        source: isGroup ? inspectElementSource(anchorEl, { fresh: true }) : source,
        sources: isGroup ? groupElements.map((n) => inspectElementSource(n, { fresh: true })) : undefined,
        pseudo: selectedPseudo,
        comment: includeSpacing ? `${comment}\n[Box: ${spacingText}]` : comment,
        pastedShot: attachment ? attachment.dataUrl : null,
        pastedThumb: attachment ? attachment.thumbUrl : null,
        attachment: attachment ? attachment.dataUrl : null,
        thumb: attachment ? attachment.thumbUrl : null,
        repro: attachedRepro || null,
        reference: attachedReference || null,
        simState: attachedSimState || null,
        relX,
        relY,
        pageX: Math.round((clickPoint?.x ?? rect.right) + (window.scrollX || 0)),
        pageY: Math.round((clickPoint?.y ?? rect.top) + (window.scrollY || 0)),
      };

      close();
      if (onSubmit) onSubmit(payload);
    }

    const foot = el("div", { class: "rl-pop-foot" }, [
      el("div", { style: { display: "flex", alignItems: "center", gap: "8px" } }, [
        micBtn,
        charCount,
      ]),
      el("div", { style: { display: "flex", alignItems: "center", gap: "6px" } }, [
        el("button", {
          class: "rl-btn is-ghost is-sm",
          type: "button",
          text: t("cancel", "Cancel"),
          onClick: () => {
            close();
            if (onCancel) onCancel();
          },
        }),
        el("button", {
          class: "rl-btn is-primary is-sm",
          type: "button",
          onClick: submit,
        }, [svgIcon("send", 13), el("span", { text: t("sendPin", "Send Pin") })]),
      ]),
    ]);

    card.appendChild(head);
    card.appendChild(body);
    card.appendChild(foot);
    root.appendChild(card);

    if (draftComment) {
      textarea.value = draftComment;
      updateCharMeter();
    }
    renderReferenceStrip();
    renderSimStrip();
    renderRepro();

    const hasExtraStrip = Boolean(attachedReference || attachedSimState);
    const cardW = attachedRepro ? 396 : 356;
    const cardMaxH = Math.min(
      attachedRepro ? 536 : hasExtraStrip ? 476 : 380,
      Math.max(300, window.innerHeight - 118)
    );
    const pos = placePopover(
      anchorEl.getBoundingClientRect(),
      { width: cardW, height: cardMaxH },
      { width: window.innerWidth, height: Math.max(320, window.innerHeight - 98) }
    );
    if (attachedRepro) card.classList.add("is-wide");
    card.style.maxHeight = `${Math.round(cardMaxH)}px`;
    card.style.left = `${Math.round(pos.left)}px`;
    card.style.top = `${Math.round(Math.max(12, Math.min(pos.top, window.innerHeight - 96 - cardMaxH)))}px`;

    cleanupDrag = makeDraggable(card, head);
    setTimeout(() => textarea.focus(), 20);
  }

  return {
    open,
    close,
    isOpen: () => Boolean(card),
  };
}

  exports.createComposer = createComposer;
  };

  __mods["ui/pin-inspector.js"] = function(__req, exports) {
const { el, clear, svgIcon, makeDraggable, copyText } = __req("ui/dom-builder.js");
const { locate, ancestorTrail, quickLabel, cssPath } = __req("core/dom.js");
const { inspectElementSource, frameworkDisplayName, hasSourceInfo } = __req("core/component-source.js");
const { placePopover, roundPx } = __req("core/geometry.js");
const { buildCssPatch } = __req("core/css-engine.js");
const { auditElement, imageFormatHint, imageScaleNote } = __req("core/color-a11y.js");
const { formatReferenceDeltaSummary } = __req("core/reference-overlay.js");
const { formatSimStateSummary } = __req("core/state-simulator.js");

function createPinInspector(root, { store, t, actions }) {
  let card = null;
  let cleanupDrag = null;
  let previewRevert = null;

  function revertPreview() {
    if (previewRevert) {
      previewRevert();
      previewRevert = null;
    }
  }

  function close() {
    revertPreview();
    if (cleanupDrag) {
      cleanupDrag();
      cleanupDrag = null;
    }
    if (card) {
      card.remove();
      card = null;
    }
  }

  function open(pinId) {
    close();
    const state = store.getState();
    const pin = state.pins.find((p) => p.id === pinId);
    if (!pin) return;

    const target = pin.selector ? locate(pin.selector) : null;
    let editingComment = false;

    card = el("section", {
      class: "rl-card",
      role: "dialog",
      "aria-label": t("pinNumberLabel", "Pin #{n}", { n: pin.index || "" }),
    });

    function renderContent() {
      if (!card) return;
      const latest = store.getState().pins.find((p) => p.id === pinId);
      if (!latest) {
        close();
        return;
      }
      clear(card);

      const kindLabel = t(
        latest.kind === "style" ? "pinKindStyle" : latest.kind === "group" ? "pinKindGroup" : "pinKindComment",
        latest.kind || "comment"
      );

      const head = el("div", { class: "rl-pop-head" }, [
        el("div", { class: "rl-pop-title-wrap" }, [
          el("div", {
            class: "rl-pop-title",
            text: `#${latest.index || 1} · ${latest.label || latest.selector || t("pinWord", "Pin")}`,
          }),
          el("div", {
            class: "rl-pop-sub",
            text: `${kindLabel}${latest.pseudo || ""}${latest.resolved ? ` · ${t("resolvedStatus", "Resolved")}` : ""}`,
          }),
        ]),
        el("div", { class: "rl-pop-actions" }, [
          el("button", {
            class: `rl-icon-btn${store.getState().spotlightPinId === latest.id ? " is-active" : ""}`,
            type: "button",
            title: t("spotlight", "Toggle Focus Spotlight"),
            onClick: () => {
              actions.toggleSpotlight(latest.id);
              renderContent();
            },
          }, [svgIcon("focus", 15)]),
          el("button", {
            class: "rl-icon-btn",
            type: "button",
            title: t("duplicate", "Duplicate pin"),
            onClick: () => actions.duplicatePin(latest.id),
          }, [svgIcon("duplicate", 14)]),
          el("button", {
            class: "rl-icon-btn",
            type: "button",
            title: t("close", "Close"),
            onClick: () => {
              close();
              store.setState({ selectedPinId: null, spotlightPinId: null });
            },
          }, [svgIcon("close", 15)]),
        ]),
      ]);

      const body = el("div", { class: "rl-pop-body" });

      const liveTarget = latest.selector ? locate(latest.selector) : target;

      // Clickable DOM Ancestor Breadcrumb Trail (outermost -> target)
      if (liveTarget) {
        const parents = ancestorTrail(liveTarget, 3).reverse();
        const trail = [...parents, { element: liveTarget, label: quickLabel(liveTarget), selector: latest.selector || "" }];
        if (trail.length) {
          const crumbWrap = el("div", { class: "rl-breadcrumbs" });
          trail.forEach((step, idx) => {
            if (idx > 0) crumbWrap.appendChild(el("span", { class: "rl-crumb-sep", text: "›" }));
            const isLeaf = idx === trail.length - 1;
            crumbWrap.appendChild(
              el("button", {
                class: `rl-crumb${isLeaf ? " is-leaf" : ""}`,
                type: "button",
                text: step.label,
                title: step.selector,
                onMouseenter: () => actions.highlightElement(step.element),
                onMouseleave: () => actions.clearHighlight(),
                onClick: () => {
                  const nextSource = inspectElementSource(step.element, { fresh: true });
                  const nextSelector = step.selector || cssPath(step.element);
                  actions.reanchorPin(latest.id, {
                    tag: step.element?.tagName ? step.element.tagName.toLowerCase() : latest.tag || "",
                    selector: nextSelector,
                    selectors: [nextSelector],
                    label: quickLabel(step.element),
                    component: nextSource?.component || null,
                    source: nextSource,
                    target: step.element,
                  });
                  actions.pulseElement(step.element);
                  renderContent();
                },
              })
            );
          });
          body.appendChild(crumbWrap);
        }
      }

      // Direct Component & Source-File Mapping card
      const pinSource = hasSourceInfo(latest.source)
        ? latest.source
        : liveTarget
          ? inspectElementSource(liveTarget)
          : latest.component
            ? { framework: "dom", component: latest.component, file: "", location: "", shortLocation: "", testId: "", stack: [] }
            : null;
      const copyableSource = pinSource?.location || (pinSource?.component ? `<${pinSource.component}>` : "");

      if (pinSource && hasSourceInfo(pinSource)) {
        const fwLabel = frameworkDisplayName(pinSource.framework, pinSource.rsc);
        const stackText =
          Array.isArray(pinSource.stack) && pinSource.stack.length > 1
            ? pinSource.stack.join(" ‹ ")
            : "";
        body.appendChild(
          el("div", { class: "rl-source-card" }, [
            el("div", { class: "rl-source-head" }, [
              el("div", { class: "rl-source-ident" }, [
                fwLabel ? el("span", { class: `rl-source-fw is-${pinSource.framework}`, text: fwLabel }) : null,
                pinSource.component
                  ? el("span", { class: "rl-source-comp", text: `<${pinSource.component}>` })
                  : el("span", { class: "rl-source-comp", text: t("sourceLocation", "Source location") }),
              ]),
              copyableSource
                ? el("button", {
                    class: "rl-icon-btn",
                    type: "button",
                    title: `${t("copySource", "Copy source")} (${copyableSource})`,
                    onClick: async () => {
                      await copyText(copyableSource);
                      actions.toast(t("copiedSource", "Source location copied"));
                    },
                  }, [svgIcon("copy", 13)])
                : null,
            ]),
            pinSource.location
              ? el("div", { class: "rl-source-loc", title: pinSource.location, text: pinSource.location })
              : null,
            pinSource.testId
              ? el("div", {
                  class: "rl-source-meta",
                  text: `${pinSource.testIdAttr || "data-testid"}="${pinSource.testId}"`,
                })
              : null,
            stackText
              ? el("div", {
                  class: "rl-source-stack",
                  title: t("componentStack", "Component stack"),
                  text: stackText,
                })
              : null,
          ])
        );
      }

      // Comment display or inline editor
      if (editingComment) {
        const ta = el("textarea", { class: "rl-textarea", rows: "3" });
        ta.value = latest.comment || "";
        const editBox = el("div", { class: "rl-textarea-shell" }, [ta]);
        const row = el("div", { style: { display: "flex", justifyContent: "flex-end", gap: "6px" } }, [
          el("button", {
            class: "rl-btn is-ghost is-sm",
            type: "button",
            text: t("cancel", "Cancel"),
            onClick: () => {
              editingComment = false;
              renderContent();
            },
          }),
          el("button", {
            class: "rl-btn is-primary is-sm",
            type: "button",
            text: t("save", "Save"),
            onClick: () => {
              actions.updatePinComment(latest.id, ta.value.trim());
              editingComment = false;
              renderContent();
            },
          }),
        ]);
        body.appendChild(editBox);
        body.appendChild(row);
      } else {
        const noteCard = el("div", { class: "rl-diag-card" }, [
          el("div", { class: "rl-diag-head" }, [
            el("span", { text: t("note", "Feedback Note") }),
            el("button", {
              class: "rl-icon-btn",
              type: "button",
              title: t("editNote", "Edit comment"),
              onClick: () => {
                editingComment = true;
                renderContent();
              },
            }, [svgIcon("edit", 14)]),
          ]),
          el("div", {
            style: { fontSize: "12.5px", color: "var(--rl-text)", whiteSpace: "pre-wrap" },
            text: latest.comment || t("noComment", "(No note attached)"),
          }),
        ]);
        body.appendChild(noteCard);
      }

      // Attached / captured screenshot thumbnail
      const imgSrc = latest.thumb || latest.attachment || latest.screenshot;
      if (imgSrc) {
        body.appendChild(
          el("div", { class: "rl-attach-preview" }, [
            el("img", { src: imgSrc, alt: t("capturedPinContextAlt", "Captured pin context") }),
          ])
        );
      }

      // Attached Reference Alignment metadata
      if (latest.reference) {
        body.appendChild(
          el("div", { class: "rl-ref-pin-strip" }, [
            el("div", { class: "rl-ref-pin-strip-head" }, [
              el("span", { class: "rl-ref-pin-strip-title" }, [
                svgIcon("layers", 12),
                el("span", { text: t("refContextLabel", "Figma / Reference Alignment") }),
              ]),
            ]),
            el("div", {
              class: "rl-ref-pin-strip-meta rl-mono",
              text: formatReferenceDeltaSummary(latest.reference),
            }),
          ])
        );
      }

      // Captured Interactive / WCAG Simulated State metadata
      const simSummary = formatSimStateSummary(latest.simState);
      if (simSummary) {
        body.appendChild(
          el("div", { class: "rl-sim-pin-strip" }, [
            el("div", { class: "rl-sim-pin-strip-head" }, [
              svgIcon("viewport", 12),
              el("span", { text: t("simPinContextLabel", "Simulated State") }),
            ]),
            el("div", {
              class: "rl-sim-pin-strip-meta rl-mono",
              text: simSummary,
            }),
          ])
        );
      }

      // Micro-Repro Bug Trace / Clip Card (lazy-loaded on demand)
      if (latest.repro && typeof actions.mountReproCard === "function") {
        const reproSlot = el("div", { class: "rl-repro-slot" });
        body.appendChild(reproSlot);
        actions.mountReproCard(reproSlot, latest.repro, {
          t,
          compact: false,
          onCopy: () => actions.toast(t("reproCopied", "Micro-repro timeline copied")),
          onRerecord: () => {
            close();
            actions.startReproRecording({ pinId: latest.id, anchorTarget: liveTarget || null });
          },
          onRemove: () => {
            actions.removePinRepro(latest.id);
            renderContent();
          },
          onHighlightSelector: (sel) => {
            const node = locate(sel);
            if (node) actions.highlightElement(node);
          },
          onClearHighlight: () => actions.clearHighlight(),
        });
      }

      // CSS Diff Table + Copy CSS / Copy Selector
      const patchCss = buildCssPatch(latest);
      if (Array.isArray(latest.changes) && latest.changes.length) {
        const table = el("div", { class: "rl-diff-table" });
        for (const ch of latest.changes) {
          table.appendChild(
            el("div", { class: "rl-diff-row" }, [
              el("span", { class: "rl-diff-prop", text: ch.prop }),
              el("span", { class: "rl-diff-vals" }, [
                ch.before ? el("span", { class: "rl-diff-before", text: ch.before }) : null,
                el("span", { class: "rl-diff-after", text: ch.after }),
              ]),
            ])
          );
        }
        body.appendChild(table);
      }

      // Copy & Visual Diff utility row
      const matchedBaseline = typeof actions.findBaselineForPin === "function" ? actions.findBaselineForPin(latest) : null;
      const copyRow = el("div", { style: { display: "flex", gap: "6px", flexWrap: "wrap", flexShrink: "0" } }, [
        matchedBaseline
          ? el("button", {
              class: "rl-btn is-primary is-sm",
              type: "button",
              onClick: () => {
                close();
                actions.openVisualDiff(matchedBaseline.id);
              },
            }, [svgIcon("compare", 13), el("span", { text: t("diffCompareBeforeAfter", "Compare Before / After") })])
          : null,
        copyableSource
          ? el("button", {
              class: "rl-btn is-sm",
              type: "button",
              title: copyableSource,
              onClick: async () => {
                await copyText(copyableSource);
                actions.toast(t("copiedSource", "Source location copied"));
              },
            }, [svgIcon("copy", 13), el("span", { text: t("copySource", "Copy source") })])
          : null,
        el("button", {
          class: "rl-btn is-sm",
          type: "button",
          onClick: async () => {
            await copyText(latest.selector || "");
            actions.toast(t("copiedSelector", "Selector copied"));
          },
        }, [svgIcon("copy", 13), el("span", { text: t("copySelector", "Copy selector") })]),
        patchCss
          ? el("button", {
              class: "rl-btn is-sm",
              type: "button",
              onClick: async () => {
                await copyText(patchCss);
                actions.toast(t("copiedCss", "CSS patch copied"));
              },
            }, [svgIcon("copy", 13), el("span", { text: t("copyCss", "Copy CSS") })])
          : null,
        liveTarget
          ? el("button", {
              class: "rl-btn is-sm",
              type: "button",
              onClick: () => {
                close();
                actions.openStyleWorkbench(liveTarget);
              },
            }, [svgIcon("sliders", 13), el("span", { text: t("tweakStyle", "Tweak CSS") })])
          : null,
        el("button", {
          class: "rl-btn is-sm",
          type: "button",
          onClick: () => {
            close();
            actions.startReproRecording({ pinId: latest.id, anchorTarget: liveTarget || null });
          },
        }, [
          svgIcon("record", 13),
          el("span", {
            text: latest.repro ? t("reproRerecord", "Record again") : t("reproAttachBtn", "Record Repro"),
          }),
        ]),
      ]);
      body.appendChild(copyRow);

      // Image Telemetry if target is <img>
      if (target && target.tagName === "IMG") {
        const r = target.getBoundingClientRect();
        const nat = { w: target.naturalWidth || 0, h: target.naturalHeight || 0 };
        const ren = { w: roundPx(r.width), h: roundPx(r.height) };
        const fmt = imageFormatHint(target.currentSrc || target.src || "");
        const scaleNote = imageScaleNote(nat, ren);
        const scaleStr = scaleNote
          ? ` · ${t(scaleNote.kind === "upscaled" ? "imgScaleUpscaled" : "imgScaleDownscaled", scaleNote.kind)} ${scaleNote.percent}%`
          : "";
        body.appendChild(
          el("div", { class: "rl-diag-card" }, [
            el("div", { class: "rl-diag-head" }, [
              el("span", { text: t("imgDetails", "Image details") }),
              el("span", { class: "rl-mono", style: { fontSize: "11px", color: "var(--rl-sky)" }, text: fmt || "IMG" }),
            ]),
            el("div", {
              class: "rl-diag-meta",
              text: t("imgTelemetryLine", "Natural {nw}×{nh} · Rendered {rw}×{rh}{scale}", {
                nw: nat.w,
                nh: nat.h,
                rw: ren.w,
                rh: ren.h,
                scale: scaleStr,
              }),
            }),
          ])
        );
      }

      // Inline A11y Diagnostics with Preview -> Apply / Discard
      if (target) {
        const findings = auditElement(target).filter((r) => r.status !== "pass");
        if (findings.length) {
          for (const f of findings.slice(0, 2)) {
            const titleMap = {
              contrast: t("auditCheckContrast", "Low text contrast"),
              alt: t("auditCheckAlt", "Missing image alt"),
              name: t("auditCheckName", "Missing accessible name"),
              targetSize: t("auditCheckTargetSize", "Undersized touch target"),
              overflow: t("auditCheckOverflow", "Horizontal overflow"),
              textClipping: t("auditCheckClipping", "Text clipped (WCAG 1.4.4 / 1.4.12)"),
            };
            const detail = f.fix
              ? `${f.fix.prop}: ${f.fix.before} → ${f.fix.after}`
              : t("auditMeasured", "Measured {val}", { val: f.value });
            const diagCard = el("div", { class: "rl-diag-card" }, [
              el("div", { class: "rl-diag-head" }, [
                el("span", { style: { color: "var(--rl-amber)" }, text: titleMap[f.check] || f.check }),
                el("span", { class: "rl-mono", style: { fontSize: "11px" }, text: f.value || "" }),
              ]),
              el("div", { class: "rl-diag-meta", text: detail }),
            ]);

            if (f.fix) {
              const fixRow = el("div", { style: { display: "flex", gap: "6px" } });
              const previewBtn = el("button", {
                class: "rl-btn is-sm",
                type: "button",
                text: t("previewFix", "Preview fix"),
                onClick: () => {
                  revertPreview();
                  const undoFn = actions.previewAuditFix(target, f);
                  previewRevert = undoFn;
                  clear(fixRow);
                  fixRow.appendChild(
                    el("button", {
                      class: "rl-btn is-primary is-sm",
                      type: "button",
                      text: t("applyFix", "Apply & Pin"),
                      onClick: () => {
                        previewRevert = null;
                        actions.commitAuditFix(target, f);
                        renderContent();
                      },
                    })
                  );
                  fixRow.appendChild(
                    el("button", {
                      class: "rl-btn is-ghost is-sm",
                      type: "button",
                      text: t("discard", "Discard"),
                      onClick: () => {
                        revertPreview();
                        renderContent();
                      },
                    })
                  );
                },
              });
              fixRow.appendChild(previewBtn);
              diagCard.appendChild(fixRow);
            }
            body.appendChild(diagCard);
          }
        }
      }

      const foot = el("div", { class: "rl-pop-foot" }, [
        el("button", {
          class: `rl-btn is-sm${latest.resolved ? "" : " is-primary"}`,
          type: "button",
          onClick: () => {
            actions.toggleResolvePin(latest.id);
            renderContent();
          },
        }, [
          svgIcon("check", 13),
          el("span", { text: latest.resolved ? t("reopen", "Reopen") : t("resolve", "Resolve") }),
        ]),
        el("button", {
          class: "rl-btn is-ghost is-sm",
          type: "button",
          style: { color: "var(--rl-danger)" },
          onClick: () => {
            close();
            actions.deletePin(latest.id);
          },
        }, [svgIcon("trash", 13), el("span", { text: t("delete", "Delete") })]),
      ]);

      card.appendChild(head);
      card.appendChild(body);
      card.appendChild(foot);

      if (cleanupDrag) cleanupDrag();
      cleanupDrag = makeDraggable(card, head);
    }

    root.appendChild(card);
    renderContent();

    const hasRepro = Boolean(pin.repro);
    if (hasRepro) card.classList.add("is-wide");
    const anchorRect = target
      ? target.getBoundingClientRect()
      : { left: 120, top: 120, right: 160, bottom: 160, width: 40, height: 40 };
    const cardW = hasRepro ? 396 : 356;
    const cardH = Math.min(hasRepro ? 560 : 480, Math.max(320, window.innerHeight - 118));
    const pos = placePopover(
      anchorRect,
      { width: cardW, height: cardH },
      { width: window.innerWidth, height: Math.max(340, window.innerHeight - 98) }
    );
    card.style.maxHeight = `${Math.round(cardH)}px`;
    card.style.left = `${Math.round(pos.left)}px`;
    card.style.top = `${Math.round(Math.max(12, Math.min(pos.top, window.innerHeight - 96 - cardH)))}px`;
  }

  return {
    open,
    close,
    refresh: () => {
      const id = store.getState().selectedPinId;
      if (card && id) open(id);
    },
    isOpen: () => Boolean(card),
  };
}

  exports.createPinInspector = createPinInspector;
  };

  __mods["index.js"] = function(__req, exports) {
const { OVERLAY_HOST_ID, isOverlayNode, locate, cssPath, quickLabel, captureViewport } = __req("core/dom.js");
const { inspectElementSource } = __req("core/component-source.js");
const { DEFAULT_ERROR_WINDOW_MS, extractSmartDomContext, createPassiveErrorMonitor, mergeRecentErrors } = __req("core/handoff-context.js");
const { hotkeyMatches, isEditableEventTarget } = __req("core/hotkeys.js");
const { createTranslator, resolveUiLanguage } = __req("core/i18n.js");
const { captureElementCrop, captureViewportWithSketch, computeElementGroupRect, pickPointAt, releasePinShots, resolveViewportShotForPins } = __req("core/capture.js");
const { createBaselineStore, pageKeyOf, findBaselineForPin } = __req("core/baseline-diff.js");
const { applyAuditFixLive } = __req("core/color-a11y.js");
const { createChunkLoader } = __req("core/chunk-loader.js");
const { releaseReproMedia, DEFAULT_REPRO_MS, clampReproDuration } = __req("core/repro-meta.js");
const { createStore, isOverlaySuspended, hasPreloadedSettings, normalizeSettingsPatch, settingsEqual } = __req("core/store.js");
const { createFrameScheduler } = __req("core/raf.js");
const { createToastManager } = __req("ui/toasts.js");
const { createReticle } = __req("ui/reticle.js");
const { createDock } = __req("ui/dock.js");
const { createPinsLayer } = __req("ui/pins.js");
const { createPinLedger } = __req("ui/pin-ledger.js");
const { createComposer } = __req("ui/composer.js");
const { createPinInspector } = __req("ui/pin-inspector.js");
const { createReferenceStore, serializeReferenceForTransport } = __req("core/reference-overlay.js");
const { DEFAULT_ENV_SIM, createPageEnvController, buildPinSimState, serializeSimStateForTransport, isEnvSimActive } = __req("core/state-simulator.js");

const THEMES = ["dark", "light", "hc"];

function createBridgeClient() {
  return {
    get mode() {
      return window.__LR_BRIDGE__ && window.__LR_BRIDGE__.mode === "client" ? "client" : "direct";
    },
    async send(type, payload) {
      try {
        if (window.__LR_BRIDGE__ && typeof window.__LR_BRIDGE__.send === "function") {
          return await window.__LR_BRIDGE__.send(type, payload);
        }
      } catch {
      }
      return null;
    },
  };
}

function bootRedlineOverlay({ cssText = "", locales = {} } = {}) {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  if (window.__LR_LOADED__) return null;
  window.__LR_LOADED__ = true;

  const cfg = window.__LR__ || {};
  const bridge = createBridgeClient();
  let destroyed = false;

  const initialLang = resolveUiLanguage(cfg.settings?.lang || "auto", navigator.language);
  const t = createTranslator(locales, initialLang);
  let onLocaleRegistered = null;
  const chunkLoader = createChunkLoader({
    apiBase: cfg.apiBase || "",
    bridge,
    onLocaleLoaded: (lang, dict) => {
      t.registerLocale(lang, dict);
      if (!destroyed && t.getLang() === lang && onLocaleRegistered) {
        onLocaleRegistered();
      }
    },
  });
  if (initialLang !== "en" && !t.hasLocale(initialLang)) {
    void chunkLoader.loadLocale(initialLang);
  }

  const store = createStore({
    settings: cfg.settings || {},
    pins: [],
  });

  let host = document.getElementById(OVERLAY_HOST_ID);
  if (!host) {
    host = document.createElement("div");
    host.id = OVERLAY_HOST_ID;
    document.documentElement.appendChild(host);
  }
  const shadow = host.shadowRoot || host.attachShadow({ mode: "open" });
  const styleEl = document.createElement("style");
  styleEl.textContent = cssText;
  shadow.appendChild(styleEl);

  const root = document.createElement("div");
  root.id = "rl-root";
  root.dataset.theme = store.getState().settings.theme;
  const preloadedSettings = hasPreloadedSettings(cfg);
  let revealTimer = 0;
  function revealRoot() {
    if (revealTimer) {
      clearTimeout(revealTimer);
      revealTimer = 0;
    }
    if (root.style.visibility === "hidden") {
      root.style.visibility = "";
    }
  }
  if (!preloadedSettings && window.__LR_BRIDGE__) {
    root.style.visibility = "hidden";
    revealTimer = window.setTimeout(revealRoot, 180);
  }
  shadow.appendChild(root);

  let pinSeq = 1;
  let lastHoverEl = null;
  let lockedRefEl = null;
  const hoverScheduler = createFrameScheduler(updateHover, 60);
  let lastPointer = { x: 0, y: 0 };
  const currentPageKey = pageKeyOf(cfg.pageUrl || window.location.href);
  const baselineStore = createBaselineStore();
  let pendingStyleBaselinePromise = null;
  let pendingStyleBaselineTarget = null;
  let baselineSavedInSession = false;
  const inFlightPinIds = new Set();
  const syncedPinIds = new Set();
  let reproRecorderInst = null;
  let reproRecorderPromise = null;
  let reproCancelledWhileLoading = false;
  let reproDurationPref = DEFAULT_REPRO_MS;

  function mountReproRecorder(mod) {
    if (!mod || destroyed) return null;
    if (!reproRecorderInst) {
      reproRecorderInst = mod.createReproRecorder();
      reproRecorderInst.setDuration(reproDurationPref);
    }
    return reproRecorderInst;
  }

  function ensureReproRecorderSync() {
    if (reproRecorderInst) return reproRecorderInst;
    if (chunkLoader.hasModule("core/repro-recorder.js")) {
      return mountReproRecorder(chunkLoader.requireModule("core/repro-recorder.js"));
    }
    return null;
  }

  async function ensureReproRecorder() {
    const ready = ensureReproRecorderSync();
    if (ready) return ready;
    if (reproRecorderPromise) return reproRecorderPromise;
    reproRecorderPromise = chunkLoader
      .loadModule("repro", "core/repro-recorder.js")
      .then((mod) => mountReproRecorder(mod))
      .finally(() => {
        reproRecorderPromise = null;
      });
    return reproRecorderPromise;
  }

  const reproRecorder = {
    isRecording: () => Boolean(reproRecorderInst && reproRecorderInst.isRecording()),
    setDuration(ms) {
      reproDurationPref = clampReproDuration(ms);
      if (reproRecorderInst) return reproRecorderInst.setDuration(reproDurationPref);
      return reproDurationPref;
    },
    async start(opts) {
      reproCancelledWhileLoading = false;
      const inst = await ensureReproRecorder();
      if (!inst || reproCancelledWhileLoading || destroyed) {
        if (opts && typeof opts.onStop === "function") opts.onStop(null, { cancelled: true });
        return false;
      }
      return await inst.start(opts);
    },
    async stop() {
      if (!reproRecorderInst) return null;
      return await reproRecorderInst.stop();
    },
    async cancel() {
      reproCancelledWhileLoading = true;
      if (reproRecorderInst) await reproRecorderInst.cancel();
    },
    async enableTabClip() {
      if (!reproRecorderInst) return false;
      return await reproRecorderInst.enableTabClip();
    },
    destroy() {
      reproCancelledWhileLoading = true;
      if (reproRecorderInst) {
        reproRecorderInst.destroy();
        reproRecorderInst = null;
      }
    },
  };

  function serializeReproIfLoaded(repro) {
    if (!repro) return null;
    if (chunkLoader.hasModule("core/repro-recorder.js")) {
      const mod = chunkLoader.requireModule("core/repro-recorder.js");
      if (mod && typeof mod.serializeReproForTransport === "function") {
        return mod.serializeReproForTransport(repro);
      }
    }
    return repro;
  }

  function mountReproCard(slot, repro, opts) {
    if (!slot || !repro) return;
    const renderInto = (mod) => {
      if (!mod || !slot.isConnected || destroyed) return;
      slot.replaceChildren(mod.buildReproCard(repro, opts));
    };
    if (chunkLoader.hasModule("ui/repro-card.js")) {
      renderInto(chunkLoader.requireModule("ui/repro-card.js"));
      return;
    }
    void chunkLoader.loadModule("repro", "ui/repro-card.js").then(renderInto);
  }

  const pageEnv = createPageEnvController(document);
  const errorMonitor = createPassiveErrorMonitor({ windowMs: DEFAULT_ERROR_WINDOW_MS });
  let pendingClickErrors = null;
  let reflowScanRaf = 0;
  let pendingReproContext = null;

  function snapshotClickErrors() {
    pendingClickErrors =
      store.getState().settings.autoCaptureErrors !== false
        ? errorMonitor.getRecentErrors()
        : [];
  }

  const toasts = createToastManager(root);
  const reticle = createReticle(root);

  function syncTheme() {
    root.dataset.theme = store.getState().settings.theme;
  }

  function persistSettings(patch) {
    const next = store.updateSettings(patch);
    syncTheme();
    bridge.send("settings.update", {
      ...next,
      toolbarDock: `dock-${next.dock}`,
      drawDock: `dock-${next.drawDock}`,
      theme: next.theme === "hc" ? "contrast" : next.theme,
      tourDone: Boolean(next.tourSeen),
    });
  }

  function getCaptureOptions(overrides = {}) {
    const st = store.getState().settings;
    const timeoutSec = Number.isFinite(Number(st.captureTimeout)) ? Number(st.captureTimeout) : 12;
    return {
      apiBase: cfg.apiBase || "",
      preset: st.capturePreset || "balanced",
      padding: Number.isFinite(Number(st.cropPad)) ? Number(st.cropPad) : 72,
      timeoutMs: timeoutSec > 0 ? timeoutSec * 1000 : 0,
      ...overrides,
    };
  }

  function extractTargetTag(target, fallbackLabel = "") {
    if (target && typeof target.tagName === "string" && target.tagName.trim() !== "") {
      return target.tagName.trim().toLowerCase();
    }
    const raw = typeof fallbackLabel === "string" ? fallbackLabel.trim() : "";
    const match = /^<?([a-zA-Z][a-zA-Z0-9-]*)/.exec(raw);
    return match ? match[1].toLowerCase() : "";
  }

  function buildPinViewportRect(targets, padding) {
    const r = computeElementGroupRect(targets);
    if (!r) return null;
    return {
      x: Math.round(r.left),
      y: Math.round(r.top),
      w: Math.max(1, Math.round(r.width)),
      h: Math.max(1, Math.round(r.height)),
      padding: Number.isFinite(Number(padding)) ? Math.round(Number(padding)) : 72,
    };
  }

  async function persistAnnotations(pinsOverride, { cleared = false, viewportShot = null, deferShotEnrich = false } = {}) {
    const pins = pinsOverride || store.getState().pins;
    const shotsEnabled = store.getState().settings.screenshot !== false;
    const activeViewportShot = resolveViewportShotForPins(pins, {
      shotsEnabled,
      explicitViewportShot: viewportShot,
    });
    const sentIds = [];
    const payload = {
      pageUrl: cfg.pageUrl || window.location.href,
      pageTitle: typeof document.title === "string" ? document.title : "",
      screenshot: activeViewportShot,
      viewport: captureViewport(),
      cleared: cleared && pins.length === 0,
      deferShotEnrich: Boolean(deferShotEnrich),
      annotations: pins.map((p) => {
        if (p && p.id) sentIds.push(p.id);
        const shotData = p.screenshot || null;
        const pastedData = p.pastedShot || (p.attachment && p.attachment !== shotData ? p.attachment : null);
        const safeSelector = typeof p.selector === "string" ? p.selector : "";
        return {
          id: p.id,
          index: p.index,
          kind: p.kind,
          tag: typeof p.tag === "string" ? p.tag : "",
          selector: safeSelector,
          selectors: Array.isArray(p.selectors) && p.selectors.length ? p.selectors : safeSelector ? [safeSelector] : [],
          label: p.label,
          component: p.component,
          source: p.source || null,
          sources: Array.isArray(p.sources) ? p.sources : undefined,
          pseudo: p.pseudo,
          comment: p.comment,
          changes: p.changes,
          fixes: Array.isArray(p.fixes) && p.fixes.length ? p.fixes : undefined,
          edits: p.edits,
          resolved: Boolean(p.resolved),
          relX: p.relX,
          relY: p.relY,
          pageX: p.pageX,
          pageY: p.pageY,
          rect: p.rect || null,
          shot: shotData,
          afterShot: p.afterShot || null,
          pastedShot: pastedData,
          repro: p.repro ? serializeReproIfLoaded(p.repro) : null,
          reference: p.reference ? serializeReferenceForTransport(p.reference) : null,
          simState: p.simState ? serializeSimStateForTransport(p.simState) : null,
          domContext: p.domContext || null,
          recentErrors: Array.isArray(p.recentErrors) && p.recentErrors.length ? p.recentErrors : undefined,
          stepNotes: Array.isArray(p.stepNotes) && p.stepNotes.length ? p.stepNotes : undefined,
          redactionCount: p.redactionCount > 0 ? p.redactionCount : undefined,
          createdAt: p.createdAt,
        };
      }),
    };
    const res = await bridge.send("annotations.submit", payload);
    if (res && res.ok !== false) {
      for (const id of sentIds) syncedPinIds.add(id);
    }
    return res;
  }

  function nextPinIndex() {
    let max = 0;
    for (const p of store.getState().pins) {
      if (p.kind === "draw") continue;
      max = Math.max(max, p.index || 0);
    }
    return max + 1;
  }

  async function saveBaselineSnapshot(target, meta, shot) {
    if (!shot || !shot.dataUrl) return null;
    const selector = meta?.selector || (target ? cssPath(target) : "");
    if (!selector || selector === "canvas:drawing") return null;
    baselineSavedInSession = true;
    const record = await baselineStore.save({
      pinId: meta?.pinId || meta?.id || "",
      pinIndex: Number.isFinite(meta?.pinIndex ?? meta?.index) ? Number(meta?.pinIndex ?? meta?.index) : null,
      pageKey: currentPageKey,
      selector,
      label: meta?.label || (target ? quickLabel(target) : selector),
      component: meta?.component || meta?.source?.component || "",
      source: meta?.source || null,
      comment: meta?.comment || "",
      dataUrl: shot.dataUrl,
      thumbUrl: shot.thumbUrl || shot.dataUrl,
      width: shot.width,
      height: shot.height,
      offsetX: shot.offsetX,
      offsetY: shot.offsetY,
      elWidth: shot.elWidth,
      elHeight: shot.elHeight,
      viewport: captureViewport(),
    });
    if (record) {
      store.upsertBaseline(record);
    }
    return record;
  }

  function primePreEditBaseline(target) {
    pendingStyleBaselineTarget = target || null;
    if (!target || store.getState().settings.screenshot === false) {
      pendingStyleBaselinePromise = null;
      return;
    }
    // Speculative pre-edit baseline: strictly native & short-timeout so opening Style Workbench
    // never stalls on html2canvas or hides the dock across a slow capture.
    pendingStyleBaselinePromise = captureElementCrop(
      target,
      getCaptureOptions({ timeoutMs: 1400, nativeOnly: true })
    ).catch(() => null);
  }

  async function addPinFromDraft(draft) {
    const id = `pin_${Date.now()}_${pinSeq++}`;
    const index = nextPinIndex();
    const shotsEnabled = store.getState().settings.screenshot !== false;
    const capOpts = getCaptureOptions();
    const captureTargets =
      Array.isArray(draft.groupElements) && draft.groupElements.length > 0
        ? draft.groupElements
        : draft.target
          ? [draft.target]
          : [];
    const pinRect = captureTargets.length > 0 ? buildPinViewportRect(captureTargets, capOpts.padding) : null;
    const resolvedSelector =
      typeof draft.selector === "string" && draft.selector.trim() !== ""
        ? draft.selector.trim()
        : draft.target
          ? cssPath(draft.target)
          : "";
    const resolvedLabel =
      typeof draft.label === "string" && draft.label.trim() !== ""
        ? draft.label.trim()
        : draft.target
          ? quickLabel(draft.target)
          : resolvedSelector;
    const resolvedTag =
      typeof draft.tag === "string" && draft.tag.trim() !== ""
        ? draft.tag.trim().toLowerCase()
        : extractTargetTag(draft.target, resolvedLabel || resolvedSelector);
    const resolvedSource =
      draft.source !== undefined
        ? draft.source
        : draft.target
          ? inspectElementSource(draft.target, { fresh: true })
          : null;
    const initialPastedShot =
      draft.pastedShot || (draft.kind !== "draw" ? draft.attachment || null : null);
    const initialDrawShot =
      draft.kind === "draw" ? (draft.screenshot || draft.attachment || null) : (draft.screenshot || null);
    const initialBaselineUrl =
      draft.kind !== "draw" && draft.baselineShot && draft.baselineShot.dataUrl
        ? draft.baselineShot.dataUrl
        : null;
    const stSettings = store.getState().settings;
    const smartBudgetOn = stSettings.smartContextBudget !== false;
    const autoErrorsOn = stSettings.autoCaptureErrors !== false;
    const resolvedDomContext =
      draft.domContext !== undefined
        ? draft.domContext
        : draft.kind !== "draw" && draft.target && draft.target.nodeType === 1
          ? extractSmartDomContext(draft.target, { smartContextBudget: smartBudgetOn })
          : null;
    const resolvedRecentErrors = Array.isArray(draft.recentErrors)
      ? draft.recentErrors
      : autoErrorsOn
        ? mergeRecentErrors(pendingClickErrors || [], errorMonitor.getRecentErrors())
        : [];
    pendingClickErrors = null;
    const pin = {
      id,
      index,
      kind: draft.kind || "comment",
      tag: resolvedTag,
      selector: resolvedSelector,
      selectors:
        Array.isArray(draft.selectors) && draft.selectors.length > 0
          ? draft.selectors.filter((s) => typeof s === "string" && s !== "")
          : resolvedSelector
            ? [resolvedSelector]
            : [],
      label: resolvedLabel,
      component: draft.component || resolvedSource?.component || null,
      source: resolvedSource || null,
      sources: Array.isArray(draft.sources) ? draft.sources : undefined,
      pseudo: draft.pseudo || "",
      comment: draft.comment || "",
      changes: draft.changes || [],
      fixes: Array.isArray(draft.fixes) ? draft.fixes : [],
      edits: draft.edits || {},
      attachment: initialPastedShot || initialDrawShot || null,
      pastedShot: initialPastedShot || null,
      thumb: draft.thumb || draft.pastedThumb || draft.baselineShot?.thumbUrl || null,
      screenshot: initialDrawShot || initialBaselineUrl || null,
      afterShot: draft.afterShot || null,
      rect: pinRect,
      repro: draft.repro || null,
      reference: draft.reference || null,
      domContext: resolvedDomContext,
      recentErrors: resolvedRecentErrors,
      stepNotes: Array.isArray(draft.stepNotes) ? draft.stepNotes : [],
      redactionCount: Number.isFinite(draft.redactionCount) ? draft.redactionCount : 0,
      simState:
        draft.simState !== undefined
          ? draft.simState
          : buildPinSimState({
              envSim: store.getState().envSim,
              reflow: store.getState().envReflow,
            }),
      resolved: false,
      relX: draft.relX ?? 0.92,
      relY: draft.relY ?? 0.14,
      pageX: draft.pageX ?? 0,
      pageY: draft.pageY ?? 0,
      createdAt: new Date().toISOString(),
    };

    inFlightPinIds.add(id);
    try {
      if (draft.target && draft.target.nodeType === 1) {
        pinsLayer.registerTarget(id, resolvedSelector, draft.target);
      }
      store.upsertPin(pin);
      ensureDeliveredPoll();
      if (!draft.silentToast) {
        toasts.show(t("pinSaved", "Pin #{n} sent to agent", { n: index }));
      }

      const needsAsyncCrop = shotsEnabled && pin.kind !== "draw" && captureTargets.length > 0;
      if (!needsAsyncCrop) {
        await persistAnnotations(undefined, {
          viewportShot: pin.kind === "draw" && initialDrawShot ? initialDrawShot : null,
        });
        return store.getState().pins.find((p) => p.id === id) || pin;
      }

      // Immediately sync pin metadata to the host so the composer card appears right away
      // without waiting for screenshot capture to complete.
      const initialSyncPromise = persistAnnotations(undefined, { deferShotEnrich: true }).catch(() => null);
      const capturedShot = await captureElementCrop(captureTargets, capOpts).catch(() => null);
      await initialSyncPromise;

      const stillPresent = store.getState().pins.some((p) => p.id === id);
      if (stillPresent && capturedShot && capturedShot.dataUrl) {
        const hasBaselineBefore = Boolean(draft.baselineShot && draft.baselineShot.dataUrl);
        const shotPatch = hasBaselineBefore
          ? {
              screenshot: draft.baselineShot.dataUrl,
              afterShot: capturedShot.dataUrl,
              thumb: capturedShot.thumbUrl || draft.baselineShot.thumbUrl || pin.thumb,
              rect: capturedShot.viewportRect || pinRect,
            }
          : {
              screenshot: capturedShot.dataUrl,
              thumb: capturedShot.thumbUrl || pin.thumb,
              rect: capturedShot.viewportRect || pinRect,
            };
        store.updatePin(id, shotPatch);
      }

      const baselineShot = draft.baselineShot || capturedShot;
      if (baselineShot && draft.target) {
        void saveBaselineSnapshot(draft.target, pin, baselineShot);
      }

      if (store.getState().pins.some((p) => p.id === id)) {
        await persistAnnotations(undefined, { viewportShot: null });
      }
      return store.getState().pins.find((p) => p.id === id) || pin;
    } finally {
      inFlightPinIds.delete(id);
    }
  }

  function scheduleReflowScan() {
    if (reflowScanRaf) cancelAnimationFrame(reflowScanRaf);
    reflowScanRaf = requestAnimationFrame(() => {
      reflowScanRaf = 0;
      const st = store.getState();
      if (isEnvSimActive(st.envSim) || st.viewportWidth) {
        store.setState({ envReflow: pageEnv.scanReflow() });
      } else if (st.envReflow.clippedCount > 0 || st.envReflow.horizontalOverflowPx > 0) {
        store.setState({ envReflow: { horizontalOverflowPx: 0, clippedCount: 0, clipped: [] } });
      }
    });
  }

  function applyEnvSim(patch) {
    const prev = store.getState().envSim || DEFAULT_ENV_SIM;
    const next = { ...prev, ...(patch && typeof patch === "object" ? patch : {}) };
    const result = pageEnv.apply(next);
    store.setState({
      envSim: result.env,
      envSchemeRules: result.schemeRulesMatched,
    });
    scheduleReflowScan();
    return result;
  }

  function applyViewportWidth(width) {
    store.setState({ viewportWidth: width });
    if (width) {
      host.setAttribute("data-lr-viewport", String(width));
      document.documentElement.style.maxWidth = `${width}px`;
      document.documentElement.style.marginInline = "auto";
      document.documentElement.style.boxShadow = "0 0 0 1px rgba(225, 29, 46, 0.35)";
    } else {
      host.removeAttribute("data-lr-viewport");
      document.documentElement.style.maxWidth = "";
      document.documentElement.style.marginInline = "";
      document.documentElement.style.boxShadow = "";
    }
    scheduleReflowScan();
  }

  const composer = createComposer(root, {
    t,
    lang: () => t.getLang(),
    mountReproCard,
    getSimState: () =>
      buildPinSimState({
        envSim: store.getState().envSim,
        reflow: store.getState().envReflow,
      }),
    onSubmit: async (payload) => {
      store.setState({ mode: "idle", groupSelection: [], pendingRepro: null });
      reticle.renderGroupSelection([]);
      reticle.hide();
      await addPinFromDraft(payload);
    },
    onCancel: () => {
      pendingClickErrors = null;
      reticle.hide();
    },
    onRecordRepro: (ctx) => {
      void actions.startReproRecording({ composerContext: ctx, anchorTarget: ctx?.target || null });
    },
    onCopyTrace: () => {
      toasts.show(t("reproCopied", "Micro-repro timeline copied"));
    },
    onHighlightSelector: (sel) => {
      const node = locate(sel);
      if (node) reticle.showHover(node, { rulerOn: true });
    },
    onClearHighlight: () => {
      reticle.hide();
    },
  });

  let styleInspectorInst = null;
  let styleInspectorPromise = null;
  let styleInspectorPendingTarget = null;

  function mountStyleInspector(mod) {
    if (!mod || destroyed) return null;
    if (!styleInspectorInst) {
      styleInspectorInst = mod.createStyleInspector(root, {
        t,
        onToast: (msg) => toasts.show(msg),
        getEnvSim: () => store.getState().envSim,
        onUpdateEnvSim: (patch) => applyEnvSim(patch),
        onLayoutOverlay: (target, enabled) => {
          if (enabled && target) {
            return reticle.showLayoutOverlay(target);
          }
          reticle.clearLayoutOverlay();
          return false;
        },
        onConfirm: async (payload) => {
          store.setState({ mode: "idle" });
          reticle.clearLayoutOverlay();
          reticle.hide();
          let baselineShot = null;
          if (pendingStyleBaselineTarget === payload.target && pendingStyleBaselinePromise) {
            baselineShot = await Promise.race([
              pendingStyleBaselinePromise,
              new Promise((resolve) => setTimeout(() => resolve(null), 350)),
            ]);
          }
          pendingStyleBaselinePromise = null;
          pendingStyleBaselineTarget = null;
          await addPinFromDraft({ ...payload, baselineShot });
        },
        onCancel: () => {
          pendingClickErrors = null;
          pendingStyleBaselinePromise = null;
          pendingStyleBaselineTarget = null;
          reticle.clearLayoutOverlay();
          reticle.hide();
        },
      });
    }
    return styleInspectorInst;
  }

  function ensureStyleInspectorSync() {
    if (styleInspectorInst) return styleInspectorInst;
    if (chunkLoader.hasModule("ui/style-inspector.js")) {
      return mountStyleInspector(chunkLoader.requireModule("ui/style-inspector.js"));
    }
    return null;
  }

  function ensureStyleInspector() {
    const ready = ensureStyleInspectorSync();
    if (ready) return Promise.resolve(ready);
    if (styleInspectorPromise) return styleInspectorPromise;
    styleInspectorPromise = chunkLoader
      .loadModule("style", "ui/style-inspector.js")
      .then((mod) => mountStyleInspector(mod))
      .finally(() => {
        styleInspectorPromise = null;
      });
    return styleInspectorPromise;
  }

  const styleInspector = {
    preload() {
      void ensureStyleInspector();
    },
    open(target) {
      if (!target) return;
      const ready = ensureStyleInspectorSync();
      if (ready) {
        ready.open(target);
        return;
      }
      styleInspectorPendingTarget = target;
      void ensureStyleInspector().then((inst) => {
        const pending = styleInspectorPendingTarget;
        styleInspectorPendingTarget = null;
        if (!inst || destroyed) return;
        if (pending && pending.isConnected && store.getState().mode === "adjust" && !store.getState().minimized) {
          inst.open(pending);
        }
      });
    },
    close(revert) {
      styleInspectorPendingTarget = null;
      if (styleInspectorInst) styleInspectorInst.close(revert);
    },
    isOpen: () => Boolean(styleInspectorInst && styleInspectorInst.isOpen()),
  };

  const liveFixReverts = new Map();

  function previewAuditFix(target, finding) {
    if (!target || !finding || !finding.fix) return () => {};
    return applyAuditFixLive(target, finding.fix).revert;
  }

  async function commitAuditFix(target, finding) {
    if (!target || !finding || !finding.fix) return null;
    const preFixShot =
      store.getState().settings.screenshot !== false
        ? await captureElementCrop(target, getCaptureOptions()).catch(() => null)
        : null;
    const applied = applyAuditFixLive(target, finding.fix);
    const { prop, after, summary } = finding.fix;

    reticle.hide();
    if (typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    reticle.pulseElement(target, "fix");
    setTimeout(() => reticle.pulseElement(target, "fix"), 300);

    const rect = target.getBoundingClientRect();
    const fixSource = inspectElementSource(target, { fresh: true });
    const pin = await addPinFromDraft({
      kind: "style",
      tag: extractTargetTag(target, quickLabel(target)),
      target,
      selector: cssPath(target),
      label: quickLabel(target),
      component: fixSource?.component || null,
      source: fixSource,
      comment: t("auditLiveFixComment", "A11y live fix ({check}): {detail}", {
        check: finding.check || prop,
        detail: summary || `${prop} → ${after}`,
      }),
      changes: applied.changes,
      fixes: [
        {
          check: String(finding.check || prop || "a11y"),
          prop: typeof prop === "string" ? prop : "",
          before: String(applied.changes?.[0]?.before ?? ""),
          after: String(after ?? ""),
        },
      ],
      edits: applied.edits,
      baselineShot: preFixShot,
      silentToast: true,
      relX: 0.92,
      relY: 0.14,
      pageX: Math.round(rect.right + (window.scrollX || 0)),
      pageY: Math.round(rect.top + (window.scrollY || 0)),
    });

    if (pin && pin.id) {
      liveFixReverts.set(pin.id, { target, fix: finding.fix, revert: applied.revert });
      toasts.show(t("liveFixApplied", "Live fix applied ({prop}) · Pin #{n}", { prop, n: pin.index }), {
        actionLabel: t("undo", "Undo"),
        action: () => {
          applied.revert();
          liveFixReverts.delete(pin.id);
          store.removePin(pin.id);
          persistAnnotations(undefined, { cleared: true });
          if (store.getState().mode === "audit") auditDrawer.runScan();
        },
      });
    }
    return pin;
  }

  const actions = {
    toggleMode(nextMode) {
      composer.close();
      styleInspector.close(true);
      pinInspector.close();
      visualDiff.close();
      const cur = store.getState().mode;
      const mode = cur === nextMode ? "idle" : nextMode;
      // Fast-path: if the feature chunk is already warm, instantiate before setState
      // so the drawer/studio mounts and renders synchronously on the same click frame.
      if (mode === "audit") {
        ensureAuditDrawerSync();
      } else if (mode === "draw") {
        ensureDrawStudioSync();
      }
      store.setState({
        mode,
        selectedPinId: null,
        spotlightPinId: null,
        activeDiffId: null,
        viewportMenuOpen: false,
        moreMenuOpen: false,
        ledgerOpen: mode === "audit" ? false : store.getState().ledgerOpen,
        groupSelection: [],
      });
      reticle.renderGroupSelection([]);
      reticle.hide();
      if (mode === "adjust") {
        styleInspector.preload();
      }
    },
    exitMode() {
      if (reproRecorder.isRecording()) {
        void actions.cancelReproRecording();
        return;
      }
      const prevPending = store.getState().pendingRepro;
      if (prevPending) releaseReproMedia(prevPending);
      composer.close();
      styleInspector.close(true);
      pinInspector.close();
      visualDiff.close();
      store.setState({
        mode: "idle",
        rulerOn: false,
        selectedPinId: null,
        spotlightPinId: null,
        activeDiffId: null,
        viewportMenuOpen: false,
        moreMenuOpen: false,
        groupSelection: [],
        pendingRepro: null,
      });
      reticle.renderGroupSelection([]);
      reticle.hide();
    },
    async startReproRecording(options = {}) {
      if (reproRecorder.isRecording()) return false;
      composer.close();
      styleInspector.close(true);
      pinInspector.close();
      visualDiff.close();
      reticle.hide();

      const prevPending = store.getState().pendingRepro;
      if (prevPending) releaseReproMedia(prevPending);

      const durationMs = clampReproDuration(options.maxDurationMs ?? store.getState().reproDurationMs ?? DEFAULT_REPRO_MS);
      pendingReproContext = {
        pinId: options.pinId || null,
        composerContext: options.composerContext || null,
      };

      store.setState({
        mode: "idle",
        rulerOn: false,
        selectedPinId: null,
        spotlightPinId: null,
        activeDiffId: null,
        viewportMenuOpen: false,
        moreMenuOpen: false,
        ledgerOpen: false,
        pendingRepro: null,
        reproRecording: true,
        reproDurationMs: durationMs,
        reproElapsedMs: 0,
        reproCounts: { interactions: 0, errors: 0, failedNet: 0, hasTabClip: false },
      });

      await reproRecorder.start({
        maxDurationMs: durationMs,
        apiBase: cfg.apiBase || "",
        captureTabClip: Boolean(options.captureTabClip),
        anchorTarget: options.anchorTarget || null,
        onTick: (live) => {
          store.setState({
            reproElapsedMs: live.elapsedMs,
            reproDurationMs: live.maxDurationMs,
            reproCounts: {
              interactions: live.interactions,
              errors: live.errors,
              failedNet: live.failedNet,
              hasTabClip: live.hasTabClip,
            },
          });
        },
        onStop: (repro, meta = {}) => {
          const ctx = pendingReproContext;
          pendingReproContext = null;
          store.setState({
            reproRecording: false,
            reproElapsedMs: 0,
          });
          if (meta.cancelled || !repro) return;

          const durSec = ((repro.durationMs || 0) / 1000).toFixed(1);
          const s = repro.summary || {};
          const summaryMsg = t("reproCapturedToast", "Captured {s}s repro · {act} actions, {err} err, {net} 4xx/5xx", {
            s: durSec,
            act: s.interactions || 0,
            err: s.consoleErrors || 0,
            net: s.failedRequests || 0,
          });

          if (ctx && ctx.pinId) {
            const existing = store.getState().pins.find((p) => p.id === ctx.pinId);
            if (existing) {
              if (existing.repro) releaseReproMedia(existing.repro);
              store.updatePin(ctx.pinId, { repro });
              void persistAnnotations();
              toasts.show(summaryMsg);
              actions.selectPin(ctx.pinId);
              return;
            }
          }

          if (ctx && ctx.composerContext && ctx.composerContext.target && ctx.composerContext.target.isConnected) {
            toasts.show(summaryMsg);
            composer.open({
              target: ctx.composerContext.target,
              groupElements: ctx.composerContext.groupElements || [],
              clickPoint: ctx.composerContext.clickPoint,
              draftComment: ctx.composerContext.draftComment || "",
              repro,
            });
            return;
          }

          const inferredTarget =
            meta.targetElement && meta.targetElement.isConnected
              ? meta.targetElement
              : repro.summary?.primaryTarget?.selector
                ? locate(repro.summary.primaryTarget.selector)
                : null;

          if (inferredTarget && inferredTarget.isConnected) {
            toasts.show(summaryMsg);
            reticle.pulseElement(inferredTarget);
            composer.open({ target: inferredTarget, repro });
          } else {
            store.setState({ mode: "repro-pick", pendingRepro: repro });
            toasts.show(t("reproPickTargetToast", "{summary} — click any element to attach", { summary: summaryMsg }));
          }
        },
      });
      return true;
    },
    async stopReproRecording() {
      if (!reproRecorder.isRecording()) return null;
      return await reproRecorder.stop();
    },
    async cancelReproRecording() {
      pendingReproContext = null;
      if (reproRecorder.isRecording()) {
        await reproRecorder.cancel();
      }
      store.setState({
        reproRecording: false,
        reproElapsedMs: 0,
      });
      toasts.show(t("reproCancelledToast", "Micro-repro cancelled"));
    },
    setReproDuration(ms) {
      const next = reproRecorder.setDuration(ms);
      store.setState({ reproDurationMs: next });
      return next;
    },
    async enableReproTabClip() {
      if (!reproRecorder.isRecording()) return false;
      const ok = await reproRecorder.enableTabClip();
      if (ok) {
        toasts.show(t("reproClipStartedToast", "Tab video clip recording active"));
      } else {
        toasts.show(t("reproClipFallbackToast", "Tab video skipped · capturing interaction trace & keyframes"));
      }
      return ok;
    },
    removePinRepro(id) {
      const existing = store.getState().pins.find((p) => p.id === id);
      if (!existing || !existing.repro) return;
      releaseReproMedia(existing.repro);
      store.updatePin(id, { repro: null });
      void persistAnnotations();
    },
    toggleRuler() {
      const next = !store.getState().rulerOn;
      store.setState({ rulerOn: next });
      if (!next) reticle.hide();
    },
    toggleLedger() {
      const st = store.getState();
      const next = !st.ledgerOpen;
      store.setState({
        ledgerOpen: next,
        mode: next && st.mode === "audit" ? "idle" : st.mode,
      });
    },
    togglePinsHidden() {
      store.setState({ pinsHidden: !store.getState().pinsHidden });
    },
    setMinimized(val) {
      if (val) {
        composer.close();
        styleInspector.close(true);
        pinInspector.close();
        visualDiff.close();
        reticle.hide();
      }
      store.setState({
        minimized: Boolean(val),
        viewportMenuOpen: false,
        moreMenuOpen: false,
        activeDiffId: val ? null : store.getState().activeDiffId,
      });
    },
    setDock(dock) {
      persistSettings({ dock });
    },
    setDrawDock(drawDock) {
      persistSettings({ drawDock });
    },
    setViewport(width) {
      applyViewportWidth(width);
    },
    toggleEnvMenu() {
      const next = !store.getState().viewportMenuOpen;
      store.setState({ viewportMenuOpen: next, moreMenuOpen: false });
      if (next) scheduleReflowScan();
    },
    toggleMoreMenu() {
      const next = !store.getState().moreMenuOpen;
      store.setState({ moreMenuOpen: next, viewportMenuOpen: false });
    },
    updateEnvSim(patch) {
      applyEnvSim(patch);
    },
    resetAllSimulations() {
      applyViewportWidth(null);
      applyEnvSim(DEFAULT_ENV_SIM);
      toasts.show(t("simResetToast", "Page state simulations reset"));
    },
    cycleTheme() {
      const cur = store.getState().settings.theme;
      const next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
      persistSettings({ theme: next });
      const names = {
        dark: t("themeNameDark", "Obsidian Studio"),
        light: t("themeNameLight", "Alabaster Paper"),
        hc: t("themeNameHc", "High Contrast AAA"),
      };
      toasts.show(t("themeChanged", "Theme: {name}", { name: names[next] }));
    },
    confirmGroup() {
      const list = store.getState().groupSelection;
      if (list.length < 2) return;
      snapshotClickErrors();
      composer.open({ target: list[0], groupElements: list });
    },
    selectPin(id) {
      composer.close();
      styleInspector.close(true);
      store.setState({ selectedPinId: id });
      pinInspector.open(id);
    },
    jumpToPin(id) {
      const pin = store.getState().pins.find((p) => p.id === id);
      if (!pin) return;
      const target = pin.selector ? locate(pin.selector) : null;
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        reticle.pulseElement(target);
      }
      actions.selectPin(id);
    },
    reanchorPin(id, patch) {
      if (!patch || typeof patch !== "object") return;
      const { target, ...cleanPatch } = patch;
      if (target && target.nodeType === 1) {
        pinsLayer.registerTarget(id, cleanPatch.selector || "", target);
      }
      store.updatePin(id, cleanPatch);
      persistAnnotations();
    },
    updatePinComment(id, comment) {
      store.updatePin(id, { comment });
      persistAnnotations();
    },
    toggleResolvePin(id) {
      const pin = store.getState().pins.find((p) => p.id === id);
      if (!pin) return;
      store.updatePin(id, { resolved: !pin.resolved });
      persistAnnotations();
    },
    toggleSpotlight(id) {
      const cur = store.getState().spotlightPinId;
      store.setState({ spotlightPinId: cur === id ? null : id });
    },
    duplicatePin(id) {
      const orig = store.getState().pins.find((p) => p.id === id);
      if (!orig) return;
      const nextIndex = nextPinIndex();
      const copy = {
        ...JSON.parse(JSON.stringify(orig)),
        id: `pin_${Date.now()}_${pinSeq++}`,
        index: nextIndex,
        relX: Math.min(0.96, (orig.relX ?? 0.9) + 0.04),
        relY: Math.min(0.94, (orig.relY ?? 0.14) + 0.04),
        createdAt: new Date().toISOString(),
      };
      store.upsertPin(copy);
      persistAnnotations();
      toasts.show(t("duplicatedPinToast", "Duplicated as Pin #{n}", { n: nextIndex }));
    },
    deletePin(id) {
      const removed = store.removePin(id);
      if (!removed) return;
      const liveEntry = liveFixReverts.get(id);
      if (liveEntry) {
        liveEntry.revert();
        liveFixReverts.delete(id);
        if (store.getState().mode === "audit") auditDrawer.runScan();
      }
      persistAnnotations(undefined, { cleared: true });
      toasts.show(t("deletedPinToast", "Deleted Pin #{n}", { n: removed.pin.index || "" }), {
        actionLabel: t("undo", "Undo"),
        action: () => {
          if (liveEntry && liveEntry.target && liveEntry.fix) {
            const reapplied = applyAuditFixLive(liveEntry.target, liveEntry.fix);
            liveFixReverts.set(id, { target: liveEntry.target, fix: liveEntry.fix, revert: reapplied.revert });
          }
          store.restorePin(removed.pin, removed.index);
          persistAnnotations();
          if (store.getState().mode === "audit") auditDrawer.runScan();
        },
      });
    },
    openStyleWorkbench(target) {
      composer.close();
      pinInspector.close();
      visualDiff.close();
      reticle.hide();
      store.setState({ mode: "adjust", selectedPinId: null, activeDiffId: null });
      snapshotClickErrors();
      primePreEditBaseline(target);
      styleInspector.open(target);
    },
    openComposerForTarget(target) {
      if (!target) return;
      styleInspector.close(true);
      pinInspector.close();
      visualDiff.close();
      reticle.hide();
      store.setState({ mode: "comment", selectedPinId: null, activeDiffId: null });
      snapshotClickErrors();
      composer.open({ target });
    },
    openVisualDiff(idOrBaseline, options = {}) {
      const st = store.getState();
      const list = st.baselines || [];
      let baseline = null;
      if (idOrBaseline && typeof idOrBaseline === "object" && idOrBaseline.dataUrl) {
        baseline = idOrBaseline;
      } else if (typeof idOrBaseline === "string" && idOrBaseline) {
        baseline =
          list.find((b) => b.id === idOrBaseline || b.pinId === idOrBaseline || b.selector === idOrBaseline) ||
          null;
      } else {
        baseline = list.find((b) => b.selector && locate(b.selector)) || list[0] || null;
      }
      if (!baseline) {
        toasts.show(t("diffNoBaselines", "No saved baselines on this page yet"));
        return false;
      }
      composer.close();
      styleInspector.close(true);
      pinInspector.close();
      reticle.hide();
      const opened = visualDiff.open(baseline, options);
      store.setState({
        mode: "idle",
        selectedPinId: null,
        spotlightPinId: null,
        activeDiffId: opened ? baseline.id : null,
      });
      return opened;
    },
    closeVisualDiff() {
      visualDiff.close();
      store.setState({ activeDiffId: null });
    },
    toggleVisualDiff() {
      const st = store.getState();
      if (visualDiff.isOpen()) {
        actions.closeVisualDiff();
        return;
      }
      const list = st.baselines || [];
      if (list.length === 0) {
        toasts.show(t("diffNoBaselines", "No saved baselines on this page yet"));
        return;
      }
      const match = list.find((b) => b.selector && locate(b.selector)) || list[0];
      actions.openVisualDiff(match.id);
    },
    async acceptBaseline(id) {
      const st = store.getState();
      const baseline = (st.baselines || []).find((b) => b.id === id || b.pinId === id);
      if (!baseline) return false;
      visualDiff.close();
      store.removeBaseline(baseline.id);
      await baselineStore.remove(baseline.id);
      if (baseline.pinId) {
        const pin = store.getState().pins.find((p) => p.id === baseline.pinId);
        if (pin && !pin.resolved) {
          store.updatePin(pin.id, { resolved: true });
          void persistAnnotations();
        }
      }
      toasts.show(t("diffAcceptedToast", "Fix verified · baseline cleared"));
      return true;
    },
    async deleteBaseline(id) {
      if (!id) return false;
      if (store.getState().activeDiffId === id) {
        visualDiff.close();
      }
      store.removeBaseline(id);
      await baselineStore.remove(id);
      return true;
    },
    async captureBaseline(target, meta = {}) {
      if (!target) return null;
      const shot = await captureElementCrop(target, getCaptureOptions());
      if (!shot) return null;
      const src = inspectElementSource(target, { fresh: true });
      const rec = await saveBaselineSnapshot(
        target,
        {
          selector: cssPath(target),
          label: quickLabel(target),
          component: src?.component || "",
          source: src,
          ...meta,
        },
        shot
      );
      if (rec) {
        toasts.show(t("baselineCapturedToast", "Baseline snapshot saved"));
      }
      return rec;
    },
    toggleReferenceOverlay() {
      referenceOverlay.toggle();
    },
    openReferenceOverlay() {
      referenceOverlay.open();
    },
    loadReferenceDataUrl(dataUrl, options = {}) {
      return referenceOverlay.loadFromDataUrl(dataUrl, options);
    },
    startReferenceSnapPick() {
      composer.close();
      styleInspector.close(true);
      pinInspector.close();
      visualDiff.close();
      reticle.hide();
      store.setState({ mode: "reference-snap", selectedPinId: null, activeDiffId: null });
      toasts.show(t("hintRefSnap", "Click any element to align the reference overlay over it · Esc cancels"));
    },
    startReferenceDivergencePin() {
      composer.close();
      styleInspector.close(true);
      pinInspector.close();
      visualDiff.close();
      reticle.hide();
      store.setState({ mode: "comment", selectedPinId: null, activeDiffId: null });
      toasts.show(t("refAnnotateHint", "Reference locked · Click any misaligned element to drop a pin"));
    },
    findBaselineForPin: (pin) => findBaselineForPin(store.getState().baselines, pin),
    highlightElement(target) {
      if (target) reticle.showHover(target, { rulerOn: true });
    },
    clearHighlight() {
      reticle.hide();
    },
    pulseElement(target) {
      reticle.pulseElement(target);
    },
    previewAuditFix,
    commitAuditFix,
    mountReproCard,
    prefetchChunk: (name) => {
      if (typeof name === "string" && name) {
        void chunkLoader.prefetch(name);
      }
    },
    toast: (msg, opts) => toasts.show(msg, opts),
  };

  const pinInspector = createPinInspector(root, { store, t, actions });
  const dock = createDock(root, { store, t, actions });
  const pinsLayer = createPinsLayer(root, { store, t, actions });
  const pinLedger = createPinLedger(root, { store, t, actions });

  // Lazy A11y Audit Drawer ("audit" chunk)
  let auditDrawerInst = null;
  let auditDrawerPromise = null;
  function mountAuditDrawer(mod) {
    if (!mod || destroyed) return null;
    if (!auditDrawerInst) {
      auditDrawerInst = mod.createAuditDrawer(root, { store, t, actions });
    }
    return auditDrawerInst;
  }

  function ensureAuditDrawerSync() {
    if (auditDrawerInst) return auditDrawerInst;
    if (chunkLoader.hasModule("ui/audit-drawer.js")) {
      return mountAuditDrawer(chunkLoader.requireModule("ui/audit-drawer.js"));
    }
    return null;
  }

  function ensureAuditDrawer() {
    const ready = ensureAuditDrawerSync();
    if (ready) return Promise.resolve(ready);
    if (auditDrawerPromise) return auditDrawerPromise;
    auditDrawerPromise = chunkLoader
      .loadModule("audit", "ui/audit-drawer.js")
      .then((mod) => mountAuditDrawer(mod))
      .finally(() => {
        auditDrawerPromise = null;
      });
    return auditDrawerPromise;
  }

  const unsubAuditLazy = store.subscribe((st, changed) => {
    if (auditDrawerInst) return;
    if ((changed.includes("mode") || changed.includes("minimized")) && st.mode === "audit" && !st.minimized) {
      void ensureAuditDrawer().then((inst) => {
        if (destroyed) return;
        if (!inst) {
          if (store.getState().mode === "audit") store.setState({ mode: "idle" });
          return;
        }
        const cur = store.getState();
        if (cur.mode === "audit" && !cur.minimized) {
          inst.render();
          inst.runScan();
        }
      });
    }
  });

  const auditDrawer = {
    render() {
      if (auditDrawerInst) auditDrawerInst.render();
    },
    runScan() {
      if (auditDrawerInst) {
        auditDrawerInst.runScan();
        return;
      }
      void ensureAuditDrawer().then((inst) => {
        if (!inst || destroyed) return;
        if (store.getState().mode === "audit" && !store.getState().minimized) {
          inst.render();
          inst.runScan();
        }
      });
    },
    runBatchScan() {
      if (auditDrawerInst) {
        auditDrawerInst.runBatchScan();
        return;
      }
      void ensureAuditDrawer().then((inst) => {
        if (!inst || destroyed) return;
        if (store.getState().mode === "audit" && !store.getState().minimized) {
          inst.render();
          inst.runBatchScan();
        }
      });
    },
    close() {
      if (auditDrawerInst) auditDrawerInst.close();
    },
    destroy() {
      unsubAuditLazy();
      if (auditDrawerInst) {
        auditDrawerInst.destroy();
        auditDrawerInst = null;
      }
    },
  };

  // Lazy Visual Diff ("diff" chunk)
  let visualDiffInst = null;
  let visualDiffPromise = null;
  let pendingDiffOpen = null;
  function mountVisualDiff(mod) {
    if (!mod || destroyed) return null;
    if (!visualDiffInst) {
      visualDiffInst = mod.createVisualDiff(root, { store, t, actions, apiBase: cfg.apiBase || "" });
    }
    return visualDiffInst;
  }

  function ensureVisualDiffSync() {
    if (visualDiffInst) return visualDiffInst;
    if (chunkLoader.hasModule("ui/visual-diff.js")) {
      return mountVisualDiff(chunkLoader.requireModule("ui/visual-diff.js"));
    }
    return null;
  }

  function ensureVisualDiff() {
    const ready = ensureVisualDiffSync();
    if (ready) return Promise.resolve(ready);
    if (visualDiffPromise) return visualDiffPromise;
    visualDiffPromise = chunkLoader
      .loadModule("diff", "ui/visual-diff.js")
      .then((mod) => mountVisualDiff(mod))
      .finally(() => {
        visualDiffPromise = null;
      });
    return visualDiffPromise;
  }

  const visualDiff = {
    open(baseline, options) {
      const ready = ensureVisualDiffSync();
      if (ready) return ready.open(baseline, options);
      pendingDiffOpen = { baseline, options };
      void ensureVisualDiff().then((inst) => {
        const req = pendingDiffOpen;
        pendingDiffOpen = null;
        if (destroyed || !req) return;
        if (!inst) {
          store.setState({ activeDiffId: null });
          return;
        }
        const opened = inst.open(req.baseline, req.options);
        if (!opened) store.setState({ activeDiffId: null });
      });
      return true;
    },
    close() {
      pendingDiffOpen = null;
      if (visualDiffInst) visualDiffInst.close();
    },
    refresh() {
      if (visualDiffInst) visualDiffInst.refresh();
    },
    isOpen: () => Boolean((visualDiffInst && visualDiffInst.isOpen()) || pendingDiffOpen !== null),
    destroy() {
      pendingDiffOpen = null;
      if (visualDiffInst) {
        visualDiffInst.destroy();
        visualDiffInst = null;
      }
    },
  };

  // Lazy Reference Overlay ("reference" chunk — only loads if saved mockup exists or user opens it)
  let referenceOverlayInst = null;
  let referenceOverlayPromise = null;
  const referenceProbeStore = createReferenceStore();

  function mountReferenceOverlay(mod) {
    if (!mod || destroyed) return null;
    if (!referenceOverlayInst) {
      referenceOverlayInst = mod.createReferenceOverlay(root, {
        store,
        t,
        actions,
        toasts,
        pageUrl: () => cfg.pageUrl || window.location.href,
      });
    }
    return referenceOverlayInst;
  }

  function ensureReferenceOverlaySync() {
    if (referenceOverlayInst) return referenceOverlayInst;
    if (chunkLoader.hasModule("ui/reference-overlay.js")) {
      return mountReferenceOverlay(chunkLoader.requireModule("ui/reference-overlay.js"));
    }
    return null;
  }

  function ensureReferenceOverlay() {
    const ready = ensureReferenceOverlaySync();
    if (ready) return Promise.resolve(ready);
    if (referenceOverlayPromise) return referenceOverlayPromise;
    referenceOverlayPromise = chunkLoader
      .loadModule("reference", "ui/reference-overlay.js")
      .then((mod) => mountReferenceOverlay(mod))
      .finally(() => {
        referenceOverlayPromise = null;
      });
    return referenceOverlayPromise;
  }

  const referenceOverlay = {
    async hydrate() {
      try {
        const saved = await referenceProbeStore.load(cfg.pageUrl || window.location.href);
        if (!saved || !saved.dataUrl || destroyed) return;
        const inst = await ensureReferenceOverlay();
        if (inst && !destroyed) await inst.hydrate();
      } catch {
      }
    },
    open() {
      const ready = ensureReferenceOverlaySync();
      if (ready) {
        ready.open();
        return;
      }
      store.setState({ referenceOpen: true });
      void ensureReferenceOverlay().then((inst) => {
        if (destroyed) return;
        if (!inst) {
          if (store.getState().referenceOpen) store.setState({ referenceOpen: false });
          return;
        }
        if (store.getState().referenceOpen) inst.open();
      });
    },
    close() {
      store.setState({ referenceOpen: false });
      if (referenceOverlayInst) referenceOverlayInst.close();
    },
    toggle() {
      const ready = ensureReferenceOverlaySync();
      if (ready) {
        ready.toggle();
        return;
      }
      const next = !store.getState().referenceOpen;
      store.setState({ referenceOpen: next });
      if (next) {
        void ensureReferenceOverlay().then((inst) => {
          if (destroyed) return;
          if (!inst) {
            if (store.getState().referenceOpen) store.setState({ referenceOpen: false });
            return;
          }
          if (store.getState().referenceOpen) inst.open();
        });
      }
    },
    isOpen: () => Boolean(referenceOverlayInst && referenceOverlayInst.isOpen()),
    hasReference: () => Boolean(referenceOverlayInst && referenceOverlayInst.hasReference()),
    getReference: () => (referenceOverlayInst ? referenceOverlayInst.getReference() : null),
    getAnnotationMetaForElement: (targetEl) =>
      referenceOverlayInst ? referenceOverlayInst.getAnnotationMetaForElement(targetEl) : null,
    async loadFromFile(file) {
      const inst = await ensureReferenceOverlay();
      return inst ? inst.loadFromFile(file) : null;
    },
    async loadFromDataUrl(dataUrl, options) {
      const inst = await ensureReferenceOverlay();
      return inst ? inst.loadFromDataUrl(dataUrl, options) : null;
    },
    alignToElement(target, selector, mode) {
      if (referenceOverlayInst) {
        referenceOverlayInst.alignToElement(target, selector, mode);
        return;
      }
      void ensureReferenceOverlay().then((inst) => {
        if (inst && !destroyed) inst.alignToElement(target, selector, mode);
      });
    },
    setLocked(locked) {
      if (referenceOverlayInst) referenceOverlayInst.setLocked(locked);
    },
    refresh() {
      if (referenceOverlayInst) referenceOverlayInst.refresh();
    },
    destroy() {
      if (referenceOverlayInst) {
        referenceOverlayInst.destroy();
        referenceOverlayInst = null;
      }
    },
  };
  async function submitSketchAsAnnotation(sketch) {
    const redactions = Array.isArray(sketch.redactions) ? sketch.redactions : [];
    const stepNotes = Array.isArray(sketch.stepNotes) ? sketch.stepNotes : [];
    const redactionCount = Number.isFinite(sketch.redactionCount) ? sketch.redactionCount : redactions.length;
    const immediateShot = sketch.fallbackDataUrl || sketch.dataUrl || null;
    const pin = await addPinFromDraft({
      kind: "draw",
      tag: "canvas",
      label: t("drawTool", "Draw"),
      selector: "canvas:drawing",
      component: "canvas",
      comment: sketch.comment || "",
      stepNotes,
      redactionCount,
      changes: [],
      edits: {},
      screenshot: immediateShot,
      attachment: immediateShot,
      thumb: null,
      silentToast: true,
      relX: 0.92,
      relY: 0.14,
      pageX: Math.round((sketch.width || window.innerWidth) * 0.92),
      pageY: Math.round((sketch.height || window.innerHeight) * 0.14),
    });

    if (pin && pin.id && store.getState().settings.screenshot !== false) {
      inFlightPinIds.add(pin.id);
      setTimeout(() => {
        captureViewportWithSketch(sketch.dataUrl, getCaptureOptions({ redactions }))
          .then(async (shot) => {
            if (!shot || !shot.dataUrl) return;
            const updated = store.updatePin(pin.id, {
              screenshot: shot.dataUrl,
              attachment: shot.dataUrl,
              thumb: shot.thumbUrl || null,
            });
            if (updated) {
              await persistAnnotations(undefined, { viewportShot: shot.dataUrl }).catch(() => {});
            }
          })
          .catch(() => {})
          .finally(() => {
            inFlightPinIds.delete(pin.id);
          });
      }, 60);
    }
  }

  // Lazy Draw Studio ("draw" chunk)
  let drawStudioInst = null;
  let drawStudioPromise = null;
  function mountDrawStudio(mod) {
    if (!mod || destroyed) return null;
    if (!drawStudioInst) {
      drawStudioInst = mod.createDrawStudio(root, {
        store,
        t,
        actions,
        apiBase: cfg.apiBase || "",
        onSend: async (sketch) => {
          try {
            const itemsCopy = Array.isArray(sketch.items) ? sketch.items.slice() : [];
            const stepNotesCopy = Array.isArray(sketch.stepNotes) ? sketch.stepNotes.slice() : [];
            const redactionCount = Number.isFinite(sketch.redactionCount) ? sketch.redactionCount : 0;
            drawStudioInst.getDocument().clear();
            actions.exitMode();
            toasts.show(t("sketchSent", "Sketch sent to agent"));
            await submitSketchAsAnnotation(sketch);
            void bridge
              .send("drawings.save", {
                pageUrl: cfg.pageUrl || window.location.href,
                viewport: captureViewport(),
                items: itemsCopy,
                stepNotes: stepNotesCopy,
                redactionCount,
                image: sketch.fallbackDataUrl || sketch.dataUrl,
              })
              .catch(() => {});
          } catch (error) {
            toasts.show(`${t("saveFailed", "Failed to save: ")}${String(error?.message ?? error).slice(0, 80)}`);
          }
        },
        onClose: () => actions.exitMode(),
      });
    }
    return drawStudioInst;
  }

  function ensureDrawStudioSync() {
    if (drawStudioInst) return drawStudioInst;
    if (chunkLoader.hasModule("ui/draw-studio.js")) {
      return mountDrawStudio(chunkLoader.requireModule("ui/draw-studio.js"));
    }
    return null;
  }

  function ensureDrawStudio() {
    const ready = ensureDrawStudioSync();
    if (ready) return Promise.resolve(ready);
    if (drawStudioPromise) return drawStudioPromise;
    drawStudioPromise = chunkLoader
      .loadModule("draw", "ui/draw-studio.js")
      .then((mod) => mountDrawStudio(mod))
      .finally(() => {
        drawStudioPromise = null;
      });
    return drawStudioPromise;
  }

  const unsubDrawLazy = store.subscribe((st, changed) => {
    if (drawStudioInst) return;
    if ((changed.includes("mode") || changed.includes("minimized")) && st.mode === "draw" && !st.minimized) {
      void ensureDrawStudio().then((inst) => {
        if (destroyed) return;
        if (!inst) {
          if (store.getState().mode === "draw") store.setState({ mode: "idle" });
          return;
        }
        const cur = store.getState();
        if (cur.mode === "draw" && !cur.minimized) {
          inst.open();
        }
      });
    }
  });

  const drawStudio = {
    open() {
      if (drawStudioInst) {
        drawStudioInst.open();
        return;
      }
      void ensureDrawStudio().then((inst) => {
        if (destroyed) return;
        if (!inst) {
          if (store.getState().mode === "draw") store.setState({ mode: "idle" });
          return;
        }
        if (store.getState().mode === "draw" && !store.getState().minimized) {
          inst.open();
        }
      });
    },
    close() {
      if (drawStudioInst) drawStudioInst.close();
    },
    isTyping: () => Boolean(drawStudioInst && drawStudioInst.isTyping()),
    getDocument: () => (drawStudioInst ? drawStudioInst.getDocument() : null),
    getRenderStats: () => (drawStudioInst && typeof drawStudioInst.getRenderStats === "function" ? drawStudioInst.getRenderStats() : null),
    animateDrawDockTo: (target) => (drawStudioInst ? drawStudioInst.animateDrawDockTo(target) : undefined),
    setTool: (tool) => {
      if (drawStudioInst) {
        drawStudioInst.setTool(tool);
        return;
      }
      void ensureDrawStudio().then((inst) => {
        if (inst && !destroyed) inst.setTool(tool);
      });
    },
    destroy() {
      unsubDrawLazy();
      if (drawStudioInst) {
        drawStudioInst.destroy();
        drawStudioInst = null;
      }
    },
  };

  // Lazy Interactive Tour ("tour" chunk)
  let tourInst = null;
  let tourPromise = null;
  let tourPendingOp = null;

  function mountTour(mod) {
    if (!mod || destroyed) return null;
    if (!tourInst) {
      tourInst = mod.createTour(root, {
        t,
        actions,
        onFinish: () => {
          store.setState({ tourOpen: false });
          persistSettings({ tourSeen: true });
        },
      });
    }
    return tourInst;
  }

  function ensureTourSync() {
    if (tourInst) return tourInst;
    if (chunkLoader.hasModule("ui/tour.js")) {
      return mountTour(chunkLoader.requireModule("ui/tour.js"));
    }
    return null;
  }

  function ensureTour() {
    const ready = ensureTourSync();
    if (ready) return Promise.resolve(ready);
    if (tourPromise) return tourPromise;
    tourPromise = chunkLoader
      .loadModule("tour", "ui/tour.js")
      .then((mod) => mountTour(mod))
      .finally(() => {
        tourPromise = null;
      });
    return tourPromise;
  }

  const tour = {
    open(startIdx = 0) {
      const ready = ensureTourSync();
      if (ready) {
        ready.open(startIdx);
        return;
      }
      tourPendingOp = { type: "open", idx: startIdx };
      void ensureTour().then((inst) => {
        const op = tourPendingOp;
        tourPendingOp = null;
        if (destroyed || !op) return;
        if (!inst) {
          store.setState({ tourOpen: false });
          return;
        }
        if (op.type === "seek") inst.seek(op.idx, op.frame);
        else inst.open(op.idx);
      });
    },
    close() {
      const hadPending = tourPendingOp !== null;
      tourPendingOp = null;
      if (tourInst) {
        tourInst.close();
      } else if (hadPending) {
        store.setState({ tourOpen: false });
      }
    },
    seek(idx, frame) {
      const ready = ensureTourSync();
      if (ready) {
        ready.seek(idx, frame);
        return;
      }
      tourPendingOp = { type: "seek", idx, frame };
      void ensureTour().then((inst) => {
        const op = tourPendingOp;
        tourPendingOp = null;
        if (destroyed || !op) return;
        if (!inst) {
          store.setState({ tourOpen: false });
          return;
        }
        if (op.type === "seek") inst.seek(op.idx, op.frame);
        else inst.open(op.idx);
      });
    },
    refresh() {
      if (tourInst) tourInst.refresh();
    },
    setChapter(idx, opts) {
      if (tourInst) tourInst.setChapter(idx, opts);
    },
    isOpen: () => Boolean((tourInst && tourInst.isOpen()) || tourPendingOp !== null),
  };

  function shouldTrackHover(state) {
    return (
      !dock.isDragging() &&
      !isOverlaySuspended(state) &&
      !state.reproRecording &&
      !composer.isOpen() &&
      !styleInspector.isOpen() &&
      !visualDiff.isOpen() &&
      state.mode !== "draw" &&
      (state.mode === "comment" ||
        state.mode === "repro-pick" ||
        state.mode === "reference-snap" ||
        state.mode === "adjust" ||
        state.mode === "group" ||
        state.rulerOn)
    );
  }

  function updateHover() {
    const state = store.getState();
    if (!shouldTrackHover(state)) return;

    const target = pickPointAt(lastPointer.x, lastPointer.y);
    lastHoverEl = target;
    if (!target) {
      reticle.hide();
      return;
    }
    reticle.showHover(target, {
      mode: state.mode,
      rulerOn: state.rulerOn,
      measureRef: state.altMeasure ? lockedRefEl || target.parentElement : null,
    });
  }

  function onMouseMove(ev) {
    if (dock.isDragging()) return;
    lastPointer.x = ev.clientX;
    lastPointer.y = ev.clientY;
    if (!shouldTrackHover(store.getState())) return;
    hoverScheduler.schedule();
  }

  function onClickCapture(ev) {
    const state = store.getState();
    if (isOverlaySuspended(state) || state.mode === "draw" || visualDiff.isOpen()) return;
    if (isOverlayNode(ev.target)) return;

    if (state.viewportMenuOpen || state.moreMenuOpen) {
      store.setState({ viewportMenuOpen: false, moreMenuOpen: false });
    }

    if (state.mode === "reference-snap") {
      ev.preventDefault();
      ev.stopPropagation();
      const target = pickPointAt(ev.clientX, ev.clientY);
      if (!target) return;
      reticle.hide();
      referenceOverlay.alignToElement(target, cssPath(target), "match-width");
      store.setState({ mode: "idle" });
    } else if (state.mode === "repro-pick") {
      ev.preventDefault();
      ev.stopPropagation();
      const target = pickPointAt(ev.clientX, ev.clientY);
      if (!target) return;
      const repro = state.pendingRepro;
      store.setState({ mode: "idle", pendingRepro: null });
      lockedRefEl = target;
      composer.open({
        target,
        clickPoint: { x: ev.clientX, y: ev.clientY },
        repro,
        reference: referenceOverlay.getAnnotationMetaForElement(target),
      });
    } else if (state.mode === "comment") {
      ev.preventDefault();
      ev.stopPropagation();
      const target = pickPointAt(ev.clientX, ev.clientY);
      if (!target) return;
      lockedRefEl = target;
      snapshotClickErrors();
      composer.open({
        target,
        clickPoint: { x: ev.clientX, y: ev.clientY },
        reference: referenceOverlay.getAnnotationMetaForElement(target),
      });
    } else if (state.mode === "adjust") {
      ev.preventDefault();
      ev.stopPropagation();
      const target = pickPointAt(ev.clientX, ev.clientY);
      if (!target) return;
      lockedRefEl = target;
      snapshotClickErrors();
      primePreEditBaseline(target);
      styleInspector.open(target);
    } else if (state.mode === "group") {
      ev.preventDefault();
      ev.stopPropagation();
      const target = pickPointAt(ev.clientX, ev.clientY);
      if (!target) return;
      const cur = state.groupSelection || [];
      const exists = cur.includes(target);
      const next = exists ? cur.filter((x) => x !== target) : [...cur, target];
      store.setState({ groupSelection: next });
      reticle.renderGroupSelection(next);
    }
  }

  function onKeyDown(ev) {
    if (drawStudio.isTyping() || visualDiff.isOpen()) return;
    const state = store.getState();
    if (ev.key === "Alt") {
      if (!state.altMeasure) {
        store.setState({ altMeasure: true });
        if (lastHoverEl) updateHover();
      }
      return;
    }

    if (ev.key === "Escape") {
      if (state.reproRecording) {
        ev.preventDefault();
        void actions.cancelReproRecording();
        return;
      }
      if (tour.isOpen()) {
        tour.close();
        return;
      }
      if (
        composer.isOpen() ||
        styleInspector.isOpen() ||
        pinInspector.isOpen() ||
        visualDiff.isOpen() ||
        state.mode !== "idle" ||
        state.rulerOn ||
        state.viewportMenuOpen ||
        state.moreMenuOpen
      ) {
        ev.preventDefault();
        actions.exitMode();
      } else if (state.referenceOpen) {
        ev.preventDefault();
        store.setState({ referenceOpen: false });
      } else if (state.ledgerOpen) {
        store.setState({ ledgerOpen: false });
      }
      return;
    }

    if (isEditableEventTarget(ev)) return;
    if (state.minimized || tour.isOpen()) return;
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;

    const hk = state.settings.hotkeys;
    if (hotkeyMatches(ev, hk.repro || "b")) {
      ev.preventDefault();
      if (state.reproRecording) {
        void actions.stopReproRecording();
      } else {
        void actions.startReproRecording();
      }
    } else if (hotkeyMatches(ev, hk.reference || "o")) {
      ev.preventDefault();
      actions.toggleReferenceOverlay();
    } else if (hotkeyMatches(ev, hk.states || "s")) {
      ev.preventDefault();
      actions.toggleEnvMenu();
    } else if (hotkeyMatches(ev, hk.comment)) {
      ev.preventDefault();
      actions.toggleMode("comment");
    } else if (hotkeyMatches(ev, hk.adjust)) {
      ev.preventDefault();
      actions.toggleMode("adjust");
    } else if (hotkeyMatches(ev, hk.draw)) {
      ev.preventDefault();
      actions.toggleMode("draw");
    } else if (hotkeyMatches(ev, hk.group)) {
      ev.preventDefault();
      actions.toggleMode("group");
    } else if (hotkeyMatches(ev, hk.ruler)) {
      ev.preventDefault();
      actions.toggleRuler();
    } else if (hotkeyMatches(ev, hk.audit)) {
      ev.preventDefault();
      actions.toggleMode("audit");
    } else if (hotkeyMatches(ev, hk.ledger)) {
      ev.preventDefault();
      actions.toggleLedger();
    } else if (hotkeyMatches(ev, hk.hidePins)) {
      ev.preventDefault();
      actions.togglePinsHidden();
    }
  }

  function onKeyUp(ev) {
    if (ev.key === "Alt" && store.getState().altMeasure) {
      store.setState({ altMeasure: false });
      if (lastHoverEl) updateHover();
    }
  }

  function refreshAllUi() {
    dock.render();
    pinsLayer.render();
    pinLedger.render();
    auditDrawer.render();
    pinInspector.refresh();
    visualDiff.refresh();
    referenceOverlay.refresh();
    tour.refresh();
  }
  onLocaleRegistered = refreshAllUi;

  function applyExternalSettings(rawSettings) {
    if (!rawSettings || typeof rawSettings !== "object") return false;
    const prevState = store.getState();
    const prevSettings = prevState.settings;
    const prevLang = t.getLang();
    const candidate = normalizeSettingsPatch(prevSettings, rawSettings);
    const nextLang = resolveUiLanguage(candidate.lang, navigator.language);
    const langChanged = nextLang !== prevLang;
    const settingsChanged = !settingsEqual(prevSettings, candidate);
    const hideChanged =
      typeof rawSettings.hideToolbar === "boolean" &&
      rawSettings.hideToolbar !== prevSettings.hideToolbar;
    if (!langChanged && !settingsChanged && !hideChanged) return false;
    if (langChanged) {
      t.setLang(nextLang);
      if (!t.hasLocale(nextLang)) {
        void chunkLoader.loadLocale(nextLang);
      }
    }
    store.updateSettings(rawSettings);
    if (hideChanged) {
      store.setState({ minimized: Boolean(rawSettings.hideToolbar) });
    }
    syncTheme();
    refreshAllUi();
    return true;
  }

  let syncInFlight = false;
  async function syncStateFromBridge({ hydratePins = false } = {}) {
    if (syncInFlight) return null;
    syncInFlight = true;
    try {
      const res = await bridge.send("state.get", { pageUrl: cfg.pageUrl || window.location.href });
      if (!res || typeof res !== "object") return res;
      const incoming =
        res.settings && typeof res.settings === "object"
          ? { ...res.settings }
          : typeof res.lang === "string"
            ? { lang: res.lang }
            : null;
      if (incoming) {
        if (typeof res.lang === "string" && incoming.lang === undefined) {
          incoming.lang = res.lang;
        }
        applyExternalSettings(incoming);
      }
      if (hydratePins) {
        const existing = Array.isArray(res.annotations) ? res.annotations : [];
        if (existing.length) {
          let maxIdx = 0;
          const hydrated = existing.map((a, i) => {
            const index = Number.isFinite(a.index) ? a.index : i + 1;
            const hid = a.id || `pin_init_${i + 1}`;
            maxIdx = Math.max(maxIdx, index);
            syncedPinIds.add(hid);
            return { ...a, id: hid, index };
          });
          pinSeq = maxIdx + 1;
          store.setState({ pins: hydrated });
        }
      }
      return res;
    } finally {
      syncInFlight = false;
      revealRoot();
    }
  }

  function onWindowMessage(ev) {
    const data = ev.data;
    if (!data || data.source !== "dsh-redline") return;
    if (data.type === "locate" && typeof data.selector === "string") {
      const target = locate(data.selector);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        reticle.pulseElement(target);
      }
    } else if (data.type === "settings.sync" && data.settings && typeof data.settings === "object") {
      applyExternalSettings(data.settings);
    }
  }

  const onWindowFocus = () => {
    void syncStateFromBridge();
  };
  const onVisibilityChange = () => {
    if (!document.hidden) void syncStateFromBridge();
  };

  window.addEventListener("mousemove", onMouseMove, { passive: true });
  document.addEventListener("click", onClickCapture, true);
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("keyup", onKeyUp, true);
  window.addEventListener("message", onWindowMessage);
  window.addEventListener("focus", onWindowFocus);
  document.addEventListener("visibilitychange", onVisibilityChange);

  let deliveredPollTimer = null;
  function stopDeliveredPoll() {
    if (deliveredPollTimer === null) return;
    clearInterval(deliveredPollTimer);
    deliveredPollTimer = null;
  }
  function ensureDeliveredPoll() {
    if (deliveredPollTimer !== null) return;
    deliveredPollTimer = setInterval(() => {
      void pollDelivered();
    }, 2500);
  }
  async function pollDelivered() {
    const pins = store.getState().pins;
    if (pins.length === 0) {
      stopDeliveredPoll();
      return;
    }
    const res = await bridge.send("state.get", { pageUrl: cfg.pageUrl || window.location.href });
    if (!res || typeof res !== "object") return;
    const delivered = new Set(Array.isArray(res.deliveredIds) ? res.deliveredIds : []);
    const pending = new Set(Array.isArray(res.pendingIds) ? res.pendingIds : []);
    let removed = 0;
    for (const pin of pins) {
      if (pin.resolved === true) continue;
      if (inFlightPinIds.has(pin.id)) continue;
      const isDelivered = delivered.has(pin.id);
      if (!isDelivered) {
        if (!syncedPinIds.has(pin.id)) continue;
        if (pending.has(pin.id)) continue;
        if (Date.now() - (pin.createdAt ? Date.parse(pin.createdAt) : 0) < 12000) continue;
      }
      if (store.removePin(pin.id)) {
        syncedPinIds.delete(pin.id);
        removed += 1;
      }
    }
    if (removed === 0) return;
    toasts.show(t("deliveredToast", "Annotations delivered to the agent with your message"));
    if (store.getState().pins.length === 0) stopDeliveredPoll();
  }

  async function hydrateBaselinesOnBoot() {
    try {
      const saved = await baselineStore.listForPage(currentPageKey);
      if (!saved.length) return;
      store.setBaselines(saved);
      if (baselineSavedInSession || store.getState().minimized) return;
      const firstMatch = saved.find((b) => b.selector && locate(b.selector));
      if (!firstMatch) return;
      toasts.show(t("baselinesReadyToast", "{n} baseline snapshot(s) ready to compare", { n: saved.length }), {
        actionLabel: t("diffCompare", "Compare"),
        action: () => actions.openVisualDiff(firstMatch.id),
        timeout: 6500,
      });
    } catch {
    }
  }

  const IDLE_WARM_CHUNKS = ["audit", "reference", "style", "repro", "draw", "diff"];
  let idleWarmTimer = null;
  let idleWarmHandle = null;

  function cancelIdleChunkWarm() {
    if (idleWarmTimer !== null) {
      clearTimeout(idleWarmTimer);
      idleWarmTimer = null;
    }
    if (idleWarmHandle !== null && typeof cancelIdleCallback === "function") {
      try {
        cancelIdleCallback(idleWarmHandle);
      } catch {
        // Ignore cancel errors
      }
      idleWarmHandle = null;
    }
  }

  function scheduleIdleChunkWarm() {
    cancelIdleChunkWarm();
    idleWarmTimer = setTimeout(() => {
      idleWarmTimer = null;
      if (destroyed) return;
      const runWarm = () => {
        idleWarmHandle = null;
        if (destroyed) return;
        void chunkLoader.prefetch(IDLE_WARM_CHUNKS, { batchSize: 2, batchDelayMs: 40 });
      };
      if (typeof requestIdleCallback === "function") {
        idleWarmHandle = requestIdleCallback(runWarm, { timeout: 900 });
      } else {
        runWarm();
      }
    }, 180);
  }

  void hydrateBaselinesOnBoot();
  void referenceOverlay.hydrate();

  void syncStateFromBridge({ hydratePins: true }).then((res) => {
    if (!res || typeof res !== "object") return;
    if (Array.isArray(res.annotations) && res.annotations.length > 0) {
      ensureDeliveredPoll();
    }
  });
  scheduleIdleChunkWarm();
  const api = {
    store,
    actions,
    chunkLoader,
    drawStudio,
    tour,
    visualDiff,
    reproRecorder,
    referenceOverlay,
    pageEnv,
    errorMonitor,
    getRecentErrors: () => errorMonitor.getRecentErrors(),
    applySettings: applyExternalSettings,
    syncSettings: () => syncStateFromBridge(),
    openTour: (chapterIdx = 0) => {
      store.setState({ tourOpen: true });
      tour.open(chapterIdx);
    },
    destroy() {
      destroyed = true;
      cancelIdleChunkWarm();
      if (reflowScanRaf) {
        cancelAnimationFrame(reflowScanRaf);
        reflowScanRaf = 0;
      }
      errorMonitor.destroy();
      pageEnv.destroy();
      reproRecorder.destroy();
      referenceOverlay.destroy();
      stopDeliveredPoll();
      revealRoot();
      window.removeEventListener("mousemove", onMouseMove);
      hoverScheduler.cancel();
      document.removeEventListener("click", onClickCapture, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("message", onWindowMessage);
      window.removeEventListener("focus", onWindowFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      releasePinShots(store.getState().pins);
      releaseReproMedia(store.getState().pins);
      releaseReproMedia(store.getState().pendingRepro);
      applyViewportWidth(null);
      dock.destroy();
      pinsLayer.destroy();
      pinLedger.destroy();
      auditDrawer.destroy();
      drawStudio.destroy();
      visualDiff.destroy();
      reticle.destroy();
      tour.close();
      toasts.destroy();
      composer.close();
      pinInspector.close();
      styleInspector.close(true);
      host.remove();
      window.__LR_LOADED__ = false;
    },
  };

  window.__LR_OVERLAY__ = api;
  return api;
}

  exports.bootRedlineOverlay = bootRedlineOverlay;
  };

  const REDLINE_CSS = "@import url(\"https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;600;700&family=DM+Sans:ital,opsz,wght@0,9..40,400;0,9..40,500;0,9..40,600;0,9..40,700&family=JetBrains+Mono:wght@400;500;600&display=swap\");\n:host {\nall: initial;\nposition: fixed;\ninset: 0;\nz-index: 2147483640;\npointer-events: none;\nfont-family: \"DM Sans\", system-ui, -apple-system, sans-serif;\nfont-size: 13px;\nline-height: 1.45;\n-webkit-text-size-adjust: 100%;\ntext-size-adjust: 100%;\n-webkit-font-smoothing: antialiased;\ntext-rendering: optimizeLegibility;\n}\n#rl-root {\n--rl-font-display: \"Bricolage Grotesque\", \"DM Sans\", system-ui, sans-serif;\n--rl-font-sans: \"DM Sans\", system-ui, -apple-system, sans-serif;\n--rl-font-mono: \"JetBrains Mono\", ui-monospace, SFMono-Regular, Menlo, monospace;\n--rl-bg: rgba(16, 18, 23, 0.94);\n--rl-bg-solid: #13151b;\n--rl-surface: #1b1e26;\n--rl-surface-hover: #242834;\n--rl-recessed: #0e1015;\n--rl-border: rgba(255, 255, 255, 0.1);\n--rl-border-strong: rgba(255, 255, 255, 0.18);\n--rl-specular: inset 0 1px 0 rgba(255, 255, 255, 0.08);\n--rl-text: #f3f2ee;\n--rl-text-dim: #9ba1ae;\n--rl-text-muted: #6d7382;\n--rl-ink: #e11d2e;\n--rl-ink-hover: #f02e3f;\n--rl-ink-soft: rgba(225, 29, 46, 0.16);\n--rl-ink-fg: #ffffff;\n--rl-amber: #f59e0b;\n--rl-amber-soft: rgba(245, 158, 11, 0.18);\n--rl-emerald: #22c55e;\n--rl-emerald-soft: rgba(34, 197, 94, 0.16);\n--rl-sky: #38bdf8;\n--rl-sky-soft: rgba(56, 189, 248, 0.16);\n--rl-danger: #f43f5e;\n--rl-shadow-island: 0 20px 50px -12px rgba(0, 0, 0, 0.68), 0 4px 16px -4px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.06);\n--rl-shadow-card: 0 24px 60px -14px rgba(0, 0, 0, 0.72), 0 6px 20px -6px rgba(0, 0, 0, 0.48);\n--rl-radius-island: 16px;\n--rl-radius-card: 14px;\n--rl-radius-ctrl: 9px;\n--rl-ease: cubic-bezier(0.22, 1, 0.36, 1);\n--rl-spring: cubic-bezier(0.34, 1.4, 0.64, 1);\nposition: fixed;\ninset: 0;\npointer-events: none;\ncolor: var(--rl-text);\nfont-family: var(--rl-font-sans);\nfont-size: 13px;\nline-height: 1.45;\n}\n#rl-root[data-theme=\"light\"] {\n--rl-bg: rgba(250, 249, 246, 0.96);\n--rl-bg-solid: #faf9f6;\n--rl-surface: #ffffff;\n--rl-surface-hover: #f1efe9;\n--rl-recessed: #edeae2;\n--rl-border: rgba(21, 23, 28, 0.11);\n--rl-border-strong: rgba(21, 23, 28, 0.22);\n--rl-specular: inset 0 1px 0 rgba(255, 255, 255, 0.85);\n--rl-text: #15171c;\n--rl-text-dim: #545a68;\n--rl-text-muted: #767d8c;\n--rl-ink: #c81424;\n--rl-ink-hover: #a60e1c;\n--rl-ink-soft: rgba(200, 20, 36, 0.12);\n--rl-ink-fg: #ffffff;\n--rl-amber: #d97706;\n--rl-amber-soft: rgba(217, 119, 6, 0.15);\n--rl-emerald: #15803d;\n--rl-emerald-soft: rgba(21, 128, 61, 0.13);\n--rl-sky: #0284c7;\n--rl-sky-soft: rgba(2, 132, 199, 0.14);\n--rl-danger: #be123c;\n--rl-shadow-island: 0 18px 44px -10px rgba(17, 20, 28, 0.18), 0 4px 14px -4px rgba(17, 20, 28, 0.1), 0 0 0 1px rgba(21, 23, 28, 0.08);\n--rl-shadow-card: 0 24px 56px -12px rgba(17, 20, 28, 0.22), 0 6px 18px -6px rgba(17, 20, 28, 0.12);\n}\n#rl-root[data-theme=\"hc\"] {\n--rl-bg: #000000;\n--rl-bg-solid: #000000;\n--rl-surface: #0c0d10;\n--rl-surface-hover: #1c1e26;\n--rl-recessed: #000000;\n--rl-border: #ffffff;\n--rl-border-strong: #ffffff;\n--rl-specular: none;\n--rl-text: #ffffff;\n--rl-text-dim: #e5e7eb;\n--rl-text-muted: #d1d5db;\n--rl-ink: #ff3b4a;\n--rl-ink-hover: #ff616e;\n--rl-ink-soft: rgba(255, 59, 74, 0.28);\n--rl-ink-fg: #000000;\n--rl-amber: #ffd166;\n--rl-amber-soft: rgba(255, 209, 102, 0.25);\n--rl-emerald: #4ade80;\n--rl-emerald-soft: rgba(74, 222, 128, 0.25);\n--rl-sky: #7dd3fc;\n--rl-sky-soft: rgba(125, 211, 252, 0.25);\n--rl-danger: #ff6b81;\n--rl-shadow-island: 0 0 0 2px #ffffff, 0 18px 40px rgba(0, 0, 0, 0.9);\n--rl-shadow-card: 0 0 0 2px #ffffff, 0 20px 44px rgba(0, 0, 0, 0.92);\n}\n:where(#rl-root *, #rl-root *::before, #rl-root *::after) {\nbox-sizing: border-box;\n}\n#rl-root svg {\nwidth: 16px;\nheight: 16px;\nflex-shrink: 0;\ndisplay: block;\n}\n:where(#rl-root button, #rl-root input, #rl-root textarea, #rl-root select) {\nfont-family: inherit;\ncolor: inherit;\n}\n:where(#rl-root button) {\ncursor: pointer;\nborder: 0;\nbackground: transparent;\npadding: 0;\n}\n#rl-root :focus-visible {\noutline: 2px solid var(--rl-ink);\noutline-offset: 2px;\n}\n.rl-mono {\nfont-family: var(--rl-font-mono);\nfont-variant-numeric: tabular-nums;\n}\n.rl-sr-only {\nposition: absolute;\nwidth: 1px;\nheight: 1px;\noverflow: hidden;\nclip: rect(0, 0, 0, 0);\nwhite-space: nowrap;\n}\n@keyframes rl-enter-up {\nfrom { opacity: 0; transform: translateY(10px) scale(0.97); }\nto { opacity: 1; transform: translateY(0) scale(1); }\n}\n@keyframes rl-enter-right {\nfrom { opacity: 0; transform: translateX(20px); }\nto { opacity: 1; transform: translateX(0); }\n}\n@keyframes rl-pin-pop {\n0% { opacity: 0; transform: scale(0.45); }\n70% { opacity: 1; transform: scale(1.08); }\n100% { opacity: 1; transform: scale(1); }\n}\n@keyframes rl-preview-fade {\nfrom { opacity: 0; }\nto { opacity: 1; }\n}\n@keyframes rl-radar {\n0% { opacity: 0.9; scale: 0.92; }\n100% { opacity: 0; scale: 1.38; }\n}\n@keyframes rl-ribbon-in {\nfrom { opacity: 0; transform: translateY(5px); }\nto { opacity: 1; transform: translateY(0); }\n}\n.rl-dropzones {\nposition: fixed;\ninset: 0;\npointer-events: none;\nz-index: 64;\nopacity: 0;\nvisibility: hidden;\ncontain: strict;\ntransition: opacity 180ms var(--rl-ease), visibility 0s linear 180ms;\n}\n.rl-dropzones.is-dragging {\nopacity: 1;\nvisibility: visible;\ntransition: none;\n}\n.rl-drop-scrim {\nposition: fixed;\ninset: 0;\nbackground: rgba(9, 11, 15, 0.1);\nopacity: 0;\nwill-change: opacity;\ncontain: strict;\ntransition: opacity 160ms var(--rl-ease);\n}\n#rl-root[data-theme=\"light\"] .rl-drop-scrim {\nbackground: rgba(21, 23, 28, 0.05);\n}\n.rl-dropzones.is-dragging .rl-drop-scrim {\nopacity: 1;\npointer-events: auto;\ntouch-action: none;\nuser-select: none;\n-webkit-user-select: none;\ncursor: grabbing;\ntransition: none;\n}\n.rl-dock-tether-line {\nposition: fixed;\ntop: 0;\nleft: 0;\nwidth: 1000px;\nheight: 1.5px;\ntransform-origin: 0 50%;\nbackground: color-mix(in srgb, var(--rl-ink) 64%, transparent);\nopacity: 0;\ncontain: strict;\nvisibility: hidden;\nwill-change: transform, opacity;\npointer-events: none;\n}\n.rl-dock-wrap.is-dragging-dock ~ .rl-dropzones .rl-dock-tether-line,\n.rl-dropzones.is-dragging .rl-dock-tether-line {\nvisibility: visible;\n}\n.rl-dock-tether-dot {\nposition: fixed;\ntop: 0;\nleft: 0;\nwidth: 7px;\nheight: 7px;\nborder-radius: 50%;\nbackground: var(--rl-ink);\nopacity: 0;\ncontain: strict;\nwill-change: transform, opacity;\npointer-events: none;\n}\n.rl-dropzone {\nposition: fixed;\ndisplay: flex;\nalign-items: center;\njustify-content: center;\nwidth: 96px;\nheight: 14px;\nopacity: 0;\ncontain: layout style;\ntransition: opacity 200ms var(--rl-ease), transform 200ms var(--rl-ease);\n}\n.rl-dropzone-rail {\nwidth: 60px;\nheight: 5px;\nborder-radius: 999px;\nbackground: rgba(16, 18, 23, 0.34);\nborder: 1px solid rgba(255, 255, 255, 0.38);\nbox-shadow: 0 2px 10px rgba(0, 0, 0, 0.22);\ntransition: width 200ms var(--rl-ease), background 180ms var(--rl-ease), opacity 180ms var(--rl-ease), transform 200ms var(--rl-ease);\n}\n.rl-dropzones.is-dragging .rl-dropzone {\nopacity: 0.85;\ntransition: none;\nwill-change: opacity;\n}\n.rl-dropzone.is-hot {\nopacity: 0 !important;\n}\n.rl-dropzone[data-dock=\"bottom-center\"] { bottom: 26px; left: 50%; transform: translateX(-50%); }\n.rl-dropzone[data-dock=\"bottom-left\"]   { bottom: 26px; left: 32px; justify-content: flex-start; }\n.rl-dropzone[data-dock=\"bottom-right\"]  { bottom: 26px; right: 32px; justify-content: flex-end; }\n.rl-dropzone[data-dock=\"top-center\"]    { top: 26px; left: 50%; transform: translateX(-50%); }\n.rl-dropzone[data-dock=\"top-left\"]      { top: 26px; left: 32px; justify-content: flex-start; }\n.rl-dropzone[data-dock=\"top-right\"]     { top: 26px; right: 32px; justify-content: flex-end; }\n.rl-dock-ghost {\nposition: fixed;\ntop: 0;\nleft: 0;\nborder-radius: var(--rl-radius-island);\nborder: 1.5px dashed color-mix(in srgb, var(--rl-ink) 84%, transparent);\nbackground: linear-gradient(\n180deg,\nrgba(225, 29, 46, 0.14) 0%,\nrgba(19, 21, 27, 0.34) 100%\n);\nbackdrop-filter: blur(10px) saturate(140%);\nbox-shadow:\n0 0 0 1px color-mix(in srgb, var(--rl-ink) 34%, transparent),\n0 14px 36px -10px color-mix(in srgb, var(--rl-ink) 38%, transparent),\ninset 0 1px 0 rgba(255, 255, 255, 0.18);\nopacity: 0;\ncontain: layout style;\nwill-change: transform, opacity;\ntransition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms var(--rl-ease);\n}\n#rl-root[data-theme=\"light\"] .rl-dock-ghost {\nbackground: linear-gradient(\n180deg,\nrgba(200, 20, 36, 0.1) 0%,\nrgba(255, 255, 255, 0.56) 100%\n);\n}\n#rl-root[data-theme=\"hc\"] .rl-dock-ghost {\nbackground: rgba(0, 0, 0, 0.78);\nborder: 2px dashed var(--rl-ink);\n}\n.rl-dropzones.is-dragging .rl-dock-ghost {\nopacity: 1;\nbackdrop-filter: none;\n-webkit-backdrop-filter: none;\nbox-shadow: 0 8px 20px rgba(0, 0, 0, 0.18);\ntransition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1);\n}\n.rl-dock-ghost.is-instant {\ntransition: none !important;\n}\n.rl-ghost-corner {\nposition: absolute;\nwidth: 9px;\nheight: 9px;\nborder-color: var(--rl-ink);\nborder-style: solid;\nborder-width: 0;\npointer-events: none;\nopacity: 0.92;\n}\n.rl-ghost-corner.is-tl { top: -2px; left: -2px; border-top-width: 2px; border-left-width: 2px; border-top-left-radius: 6px; }\n.rl-ghost-corner.is-tr { top: -2px; right: -2px; border-top-width: 2px; border-right-width: 2px; border-top-right-radius: 6px; }\n.rl-ghost-corner.is-bl { bottom: -2px; left: -2px; border-bottom-width: 2px; border-left-width: 2px; border-bottom-left-radius: 6px; }\n.rl-ghost-corner.is-br { bottom: -2px; right: -2px; border-bottom-width: 2px; border-right-width: 2px; border-bottom-right-radius: 6px; }\n.rl-dock-ghost-wire {\nwidth: 100%;\nheight: 100%;\npadding: 0 12px;\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 10px;\n}\n.rl-ghost-block {\nheight: 22px;\nborder-radius: 7px;\nbackground: color-mix(in srgb, var(--rl-ink) 14%, transparent);\nborder: 1px solid color-mix(in srgb, var(--rl-ink) 18%, transparent);\nflex-shrink: 0;\n}\n.rl-ghost-block.is-brand {\nwidth: 24px;\nborder-radius: 7px;\n}\n.rl-ghost-block.is-track {\nflex: 1;\nmax-width: 140px;\nopacity: 0.65;\n}\n.rl-ghost-block.is-utils {\nflex: 1;\nmax-width: 120px;\nopacity: 0.55;\n}\n.rl-dock-ghost-label-stack {\nposition: relative;\nwidth: 122px;\nheight: 22px;\nflex-shrink: 0;\ncontain: layout style;\n}\n.rl-dock-ghost-slot-label {\nposition: absolute;\ninset: 0;\ndisplay: inline-flex;\nalign-items: center;\njustify-content: center;\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\nfont-weight: 600;\nletter-spacing: 0.04em;\ncolor: var(--rl-text);\nbackground: var(--rl-bg-solid);\nborder: 1px solid color-mix(in srgb, var(--rl-ink) 45%, var(--rl-border));\nborder-radius: 7px;\npadding: 0 9px;\nwhite-space: nowrap;\nbox-shadow: 0 4px 12px rgba(0, 0, 0, 0.24);\nopacity: 0;\nwill-change: opacity;\npointer-events: none;\n}\n.rl-dock-ghost-slot-label.is-active {\nopacity: 1;\n}\n#rl-root[data-theme=\"light\"] .rl-dock-ghost-slot-label {\nbox-shadow: 0 4px 12px rgba(21, 23, 28, 0.12);\n}\n.rl-dock-ghost-label {\ndisplay: none;\n}\n.rl-dock-wrap {\nposition: fixed;\nz-index: 60;\ndisplay: flex;\nflex-direction: column;\nalign-items: center;\nmax-width: calc(100% - 16px);\nwidth: max-content;\npointer-events: none;\n}\n.rl-dock-inner {\ndisplay: flex;\nflex-direction: inherit;\nalign-items: inherit;\ngap: 7px;\nmax-width: 100%;\nmin-width: 0;\npointer-events: none;\ncontain: layout style;\nwill-change: transform;\n}\n.rl-dock-wrap[data-dock=\"bottom-center\"] { bottom: max(16px, calc(10px + env(safe-area-inset-bottom, 0px))); left: 50%; transform: translateX(-50%); }\n.rl-dock-wrap[data-dock=\"bottom-left\"]   { bottom: max(16px, calc(10px + env(safe-area-inset-bottom, 0px))); left: 16px; align-items: flex-start; }\n.rl-dock-wrap[data-dock=\"bottom-right\"]  { bottom: max(16px, calc(10px + env(safe-area-inset-bottom, 0px))); right: 16px; align-items: flex-end; }\n.rl-dock-wrap[data-dock=\"top-center\"]    { top: max(16px, calc(10px + env(safe-area-inset-top, 0px))); left: 50%; transform: translateX(-50%); flex-direction: column-reverse; }\n.rl-dock-wrap[data-dock=\"top-left\"]      { top: max(16px, calc(10px + env(safe-area-inset-top, 0px))); left: 16px; align-items: flex-start; flex-direction: column-reverse; }\n.rl-dock-wrap[data-dock=\"top-right\"]     { top: max(16px, calc(10px + env(safe-area-inset-top, 0px))); right: 16px; align-items: flex-end; flex-direction: column-reverse; }\n.rl-dock-wrap[data-center-mobile=\"1\"][data-dock^=\"bottom-\"] {\nbottom: max(10px, calc(6px + env(safe-area-inset-bottom, 0px)));\nleft: 50%;\nright: auto;\ntransform: translateX(-50%);\nalign-items: center;\n}\n.rl-dock-wrap[data-center-mobile=\"1\"][data-dock^=\"top-\"] {\ntop: max(10px, calc(6px + env(safe-area-inset-top, 0px)));\nleft: 50%;\nright: auto;\ntransform: translateX(-50%);\nalign-items: center;\n}\n.rl-ribbon-slot {\ndisplay: flex;\njustify-content: inherit;\nmin-width: 0;\nmax-width: 100%;\ntransition: opacity 150ms var(--rl-ease), transform 180ms var(--rl-ease);\n}\n.rl-dock-wrap.is-dragging-dock .rl-ribbon-slot {\nopacity: 0;\ntransform: scale(0.96);\npointer-events: none;\ntransition: none;\n}\n.rl-dock-wrap.is-dragging-dock .rl-ribbon {\nbackdrop-filter: none;\n-webkit-backdrop-filter: none;\n}\n.rl-ribbon {\npointer-events: auto;\ndisplay: flex;\nalign-items: center;\ngap: 10px;\npadding: 5px 10px 5px 12px;\nborder-radius: 10px;\nbackground: var(--rl-bg);\nbackdrop-filter: blur(18px) saturate(150%);\nborder: 1px solid var(--rl-border);\nbox-shadow: var(--rl-shadow-island), var(--rl-specular);\nfont-size: 12px;\ncolor: var(--rl-text-dim);\nanimation: rl-ribbon-in 180ms var(--rl-ease);\nmax-width: min(92vw, 560px);\n}\n.rl-ribbon-tag {\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\nfont-weight: 600;\ntext-transform: uppercase;\nletter-spacing: 0.06em;\ncolor: var(--rl-ink);\nwhite-space: nowrap;\n}\n.rl-ribbon-sep {\ncolor: var(--rl-text-muted);\n}\n.rl-ribbon-hint {\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\n}\n.rl-ribbon-action {\nmargin-left: 4px;\npadding: 3px 8px;\nborder-radius: 6px;\nbackground: var(--rl-surface);\nborder: 1px solid var(--rl-border);\ncolor: var(--rl-text);\nfont-size: 11px;\nfont-weight: 600;\nwhite-space: nowrap;\ntransition: background 140ms var(--rl-ease), border-color 140ms var(--rl-ease);\n}\n.rl-ribbon-action:hover {\nbackground: var(--rl-surface-hover);\nborder-color: var(--rl-border-strong);\n}\n.rl-ribbon-action.is-primary {\nbackground: var(--rl-ink);\nborder-color: transparent;\ncolor: var(--rl-ink-fg);\n}\n.rl-dock {\npointer-events: auto;\ndisplay: flex;\nalign-items: center;\ngap: 6px;\nmax-width: 100%;\npadding: 6px 8px;\nborder-radius: var(--rl-radius-island);\nbackground: var(--rl-bg);\nbackdrop-filter: blur(22px) saturate(165%);\nborder: 1px solid var(--rl-border);\nbox-shadow: var(--rl-shadow-island), var(--rl-specular);\nuser-select: none;\nanimation: rl-enter-up 240ms var(--rl-ease);\ntransition: box-shadow 200ms var(--rl-ease), border-color 200ms var(--rl-ease), opacity 180ms var(--rl-ease);\n}\n.rl-dock-wrap.is-dragging-dock {\nz-index: 75;\n}\n.rl-dock-wrap.is-dragging-dock .rl-dock,\n.rl-dock-wrap.is-dragging-dock .rl-dock *,\n.rl-draw-wrap.is-dragging-dock .rl-draw-bar,\n.rl-draw-wrap.is-dragging-dock .rl-draw-bar * {\npointer-events: none;\n}\n.rl-dock-wrap.is-dragging-dock .rl-dock {\ncursor: grabbing;\nbackground: var(--rl-bg-solid);\nbackdrop-filter: none;\n-webkit-backdrop-filter: none;\nborder-color: color-mix(in srgb, var(--rl-ink) 55%, var(--rl-border-strong));\nbox-shadow: 0 8px 20px rgba(0, 0, 0, 0.18);\nanimation: none;\ntransition: none;\n}\n#rl-root[data-theme=\"light\"] .rl-dock-wrap.is-dragging-dock .rl-dock {\nbox-shadow: 0 8px 20px rgba(0, 0, 0, 0.18);\n}\n.rl-dock-wrap.is-dragging-dock .rl-grip {\ncursor: grabbing;\ncolor: var(--rl-ink);\nbackground: var(--rl-ink-soft);\ntransition: none;\n}\n.rl-dock.is-landed {\nanimation: rl-dock-land 300ms var(--rl-ease);\n}\n@keyframes rl-dock-land {\n0% {\nbox-shadow:\n0 0 0 3px color-mix(in srgb, var(--rl-ink) 45%, transparent),\nvar(--rl-shadow-island),\nvar(--rl-specular);\nborder-color: var(--rl-ink);\n}\n100% {\nbox-shadow: var(--rl-shadow-island), var(--rl-specular);\nborder-color: var(--rl-border);\n}\n}\n.rl-grip {\nwidth: 22px;\nheight: 34px;\ndisplay: grid;\nplace-items: center;\ncolor: var(--rl-text-muted);\ncursor: grab;\ntouch-action: none;\nborder-radius: 7px;\ntransition: color 140ms var(--rl-ease), background 140ms var(--rl-ease), transform 140ms var(--rl-ease);\n}\n.rl-grip:hover {\ncolor: var(--rl-text);\nbackground: var(--rl-surface);\n}\n.rl-grip:active {\ncursor: grabbing;\n}\n.rl-brand-mark {\ncursor: grab;\ntouch-action: none;\nwidth: 26px;\nheight: 26px;\nborder-radius: 8px;\nbackground: linear-gradient(135deg, var(--rl-ink), #c73221);\ncolor: #ffffff;\ndisplay: grid;\nplace-items: center;\nflex-shrink: 0;\nbox-shadow: 0 4px 12px rgba(225, 29, 46, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.25);\n}\n.rl-brand-mark svg {\nwidth: 14px;\nheight: 14px;\n}\n.rl-seg-track {\ndisplay: flex;\nalign-items: center;\ngap: 2px;\npadding: 3px;\nborder-radius: 11px;\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border);\n}\n.rl-tool-btn {\nposition: relative;\nheight: 32px;\npadding: 0 10px;\nborder-radius: 8px;\ndisplay: inline-flex;\nalign-items: center;\njustify-content: center;\ngap: 6px;\nfont-size: 12.5px;\nfont-weight: 500;\ncolor: var(--rl-text-dim);\nwhite-space: nowrap;\ntransition: background 150ms var(--rl-ease), color 150ms var(--rl-ease), box-shadow 150ms var(--rl-ease), transform 120ms var(--rl-ease);\n}\n.rl-tool-btn:hover {\nbackground: var(--rl-surface-hover);\ncolor: var(--rl-text);\n}\n.rl-tool-btn:active {\ntransform: scale(0.97);\n}\n.rl-tool-btn.is-icon {\nwidth: 32px;\npadding: 0;\n}\n.rl-tool-btn.is-active {\nbackground: var(--rl-ink);\ncolor: var(--rl-ink-fg);\nbox-shadow: 0 4px 14px rgba(225, 29, 46, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.22);\n}\n.rl-tool-btn.is-active:hover {\nbackground: var(--rl-ink-hover);\ncolor: var(--rl-ink-fg);\n}\n.rl-tool-btn.is-passive {\nbackground: var(--rl-surface);\ncolor: var(--rl-text);\nbox-shadow: inset 0 0 0 1px var(--rl-border-strong);\n}\n.rl-tool-btn .rl-kbd {\nfont-family: var(--rl-font-mono);\nfont-size: 10px;\nopacity: 0.65;\npadding: 1px 4px;\nborder-radius: 4px;\nbackground: rgba(255, 255, 255, 0.07);\n}\n#rl-root[data-theme=\"light\"] .rl-tool-btn .rl-kbd {\nbackground: rgba(21, 23, 28, 0.07);\n}\n.rl-tool-btn.is-active .rl-kbd {\nbackground: rgba(0, 0, 0, 0.22);\ncolor: var(--rl-ink-fg);\nopacity: 0.9;\n}\n.rl-count {\nfont-family: var(--rl-font-mono);\nfont-variant-numeric: tabular-nums;\nfont-size: 11px;\nfont-weight: 600;\ncolor: var(--rl-ink);\nmin-width: 14px;\ntext-align: center;\n}\n.rl-tool-btn.is-active .rl-count {\ncolor: var(--rl-ink-fg);\n}\n.rl-divider {\nwidth: 1px;\nheight: 20px;\nbackground: var(--rl-border);\nmargin: 0 2px;\nflex-shrink: 0;\n}\n.rl-vp-menu {\nposition: fixed;\nz-index: 70;\npointer-events: auto;\nwidth: 210px;\npadding: 6px;\nborder-radius: 12px;\nbackground: var(--rl-bg);\nbackdrop-filter: blur(20px);\nborder: 1px solid var(--rl-border);\nbox-shadow: var(--rl-shadow-card), var(--rl-specular);\ndisplay: flex;\nflex-direction: column;\ngap: 2px;\nanimation: rl-enter-up 150ms var(--rl-ease);\n}\n.rl-vp-item {\nwidth: 100%;\npadding: 7px 10px;\nborder-radius: 8px;\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\nfont-size: 12.5px;\ncolor: var(--rl-text-dim);\ntransition: background 120ms var(--rl-ease), color 120ms var(--rl-ease);\n}\n.rl-vp-item:hover {\nbackground: var(--rl-surface-hover);\ncolor: var(--rl-text);\n}\n.rl-vp-item.is-selected {\nbackground: var(--rl-ink-soft);\ncolor: var(--rl-ink);\nfont-weight: 600;\n}\n.rl-puck {\nposition: fixed;\nbottom: 18px;\nright: 18px;\nz-index: 65;\npointer-events: auto;\nheight: 40px;\npadding: 0 14px 0 10px;\nborder-radius: 12px;\ndisplay: flex;\nalign-items: center;\ngap: 8px;\nbackground: var(--rl-bg);\nbackdrop-filter: blur(18px);\nborder: 1px solid var(--rl-border);\nbox-shadow: var(--rl-shadow-island), var(--rl-specular);\ncolor: var(--rl-text);\nfont-size: 12.5px;\nfont-weight: 600;\nanimation: rl-enter-up 180ms var(--rl-ease);\ntransition: transform 150ms var(--rl-ease), border-color 150ms var(--rl-ease);\n}\n.rl-puck:hover {\ntransform: translateY(-2px);\nborder-color: var(--rl-ink);\n}\n.rl-reticle-layer {\nposition: fixed;\ninset: 0;\npointer-events: none;\nz-index: 20;\n}\n.rl-reticle {\nposition: fixed;\ntop: 0;\nleft: 0;\nborder: 1px solid var(--rl-ink);\nbackground: rgba(225, 29, 46, 0.06);\npointer-events: none;\nwill-change: transform;\ntransition: transform 70ms linear, width 70ms linear, height 70ms linear;\n}\n.rl-reticle.is-instant {\ntransition: none;\n}\n.rl-reticle.is-group {\nborder-color: var(--rl-sky);\nbackground: rgba(56, 189, 248, 0.08);\n}\n.rl-bracket {\nposition: absolute;\nwidth: 9px;\nheight: 9px;\nborder-color: var(--rl-ink);\nborder-style: solid;\nborder-width: 0;\n}\n.rl-reticle.is-group .rl-bracket {\nborder-color: var(--rl-sky);\n}\n.rl-bracket.nw { top: -2px; left: -2px; border-top-width: 2.5px; border-left-width: 2.5px; }\n.rl-bracket.ne { top: -2px; right: -2px; border-top-width: 2.5px; border-right-width: 2.5px; }\n.rl-bracket.sw { bottom: -2px; left: -2px; border-bottom-width: 2.5px; border-left-width: 2.5px; }\n.rl-bracket.se { bottom: -2px; right: -2px; border-bottom-width: 2.5px; border-right-width: 2.5px; }\n.rl-loupe {\nposition: fixed;\ntop: 0;\nleft: 0;\npadding: 5px 9px;\nborder-radius: 8px;\nbackground: var(--rl-bg-solid);\nborder: 1px solid var(--rl-border-strong);\nbox-shadow: 0 10px 26px rgba(0, 0, 0, 0.45);\ndisplay: flex;\nflex-direction: column;\ngap: 1px;\nmax-width: 390px;\npointer-events: none;\nwill-change: transform;\n}\n.rl-loupe-row1 {\ndisplay: flex;\nalign-items: center;\ngap: 6px;\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\nfont-weight: 600;\ncolor: var(--rl-text);\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\n}\n.rl-loupe-comp {\ncolor: var(--rl-sky);\nfont-weight: 500;\n}\n.rl-loupe-src {\ncolor: var(--rl-emerald);\nfont-weight: 600;\npadding: 0 5px;\nborder-radius: 4px;\nbackground: rgba(34, 197, 94, 0.14);\noverflow: hidden;\ntext-overflow: ellipsis;\nmax-width: 220px;\n}\n.rl-loupe-rsc {\ncolor: var(--rl-amber);\nfont-weight: 700;\nfont-size: 9.5px;\npadding: 0 4px;\nborder-radius: 4px;\nbackground: rgba(245, 158, 11, 0.14);\n}\n.rl-loupe-row2 {\ndisplay: flex;\nalign-items: center;\ngap: 8px;\nfont-family: var(--rl-font-mono);\nfont-size: 10.5px;\ncolor: var(--rl-text-dim);\n}\n.rl-band {\nposition: fixed;\ntop: 0;\nleft: 0;\npointer-events: none;\ndisplay: grid;\nplace-items: center;\nfont-family: var(--rl-font-mono);\nfont-size: 9.5px;\nfont-weight: 600;\n}\n.rl-band-margin {\nbackground: rgba(245, 158, 11, 0.22);\ncolor: #fbbf24;\n}\n.rl-band-padding {\nbackground: rgba(34, 197, 94, 0.2);\ncolor: #4ade80;\n}\n.rl-band-gap {\nbackground: repeating-linear-gradient(\n-45deg,\nrgba(168, 85, 247, 0.22),\nrgba(168, 85, 247, 0.22) 4px,\nrgba(168, 85, 247, 0.08) 4px,\nrgba(168, 85, 247, 0.08) 8px\n);\ncolor: #d8b4fe;\n}\n.rl-guide {\nposition: fixed;\ntop: 0;\nleft: 0;\nbackground: var(--rl-ink);\npointer-events: none;\n}\n.rl-guide-ext {\nposition: fixed;\ntop: 0;\nleft: 0;\nborder-color: rgba(225, 29, 46, 0.45);\npointer-events: none;\n}\n.rl-guide-label {\nposition: fixed;\ntop: 0;\nleft: 0;\npadding: 2px 5px;\nborder-radius: 4px;\nbackground: var(--rl-ink);\ncolor: #ffffff;\nfont-family: var(--rl-font-mono);\nfont-size: 10px;\nfont-weight: 600;\npointer-events: none;\nwhite-space: nowrap;\n}\n.rl-radar-ring {\nposition: fixed;\ntop: 0;\nleft: 0;\nborder: 2px solid var(--rl-ink);\nborder-radius: 8px;\npointer-events: none;\ntransform-origin: center center;\nanimation: rl-radar 750ms var(--rl-ease) forwards;\n}\n.rl-radar-ring.is-fix {\nborder-color: var(--rl-emerald);\nbackground: rgba(34, 197, 94, 0.12);\nbox-shadow: 0 0 0 4px rgba(34, 197, 94, 0.2);\n}\n.rl-group-outline {\nposition: fixed;\ntop: 0;\nleft: 0;\nborder: 1.5px solid var(--rl-sky);\nbackground: rgba(56, 189, 248, 0.1);\nborder-radius: 4px;\npointer-events: none;\n}\n.rl-group-index {\nposition: absolute;\ntop: -10px;\nleft: -10px;\nwidth: 20px;\nheight: 20px;\nborder-radius: 6px;\nbackground: var(--rl-sky);\ncolor: #09131d;\nfont-family: var(--rl-font-mono);\nfont-size: 10.5px;\nfont-weight: 700;\ndisplay: grid;\nplace-items: center;\n}\n.rl-pins-layer {\nposition: fixed;\ninset: 0;\npointer-events: none;\nz-index: 35;\nwill-change: transform;\n}\n.rl-spotlight {\nposition: fixed;\ntop: 0;\nleft: 0;\nborder-radius: 8px;\nbox-shadow: 0 0 0 9999px rgba(7, 9, 13, 0.62), 0 0 0 2px var(--rl-ink);\npointer-events: none;\nz-index: 25;\nwill-change: transform;\ntransition: transform 140ms var(--rl-ease), width 140ms var(--rl-ease), height 140ms var(--rl-ease);\n}\n.rl-spotlight.is-instant {\ntransition: none;\n}\n.rl-pin {\nposition: fixed;\ntop: 0;\nleft: 0;\nmargin-left: -14px;\nmargin-top: -32px;\npointer-events: auto;\nwidth: 28px;\nheight: 32px;\ndisplay: grid;\nplace-items: start center;\ncursor: pointer;\nwill-change: transform;\ncontain: layout style;\n}\n.rl-pin-motion {\ndisplay: grid;\nplace-items: start center;\ntransform-origin: 50% 100%;\nanimation: rl-pin-pop 280ms var(--rl-spring);\ntransition: transform 150ms var(--rl-ease), filter 150ms var(--rl-ease);\n}\n.rl-pin:hover {\nz-index: 5;\n}\n.rl-pin:hover .rl-pin-motion {\ntransform: translateY(-2px) scale(1.08);\n}\n.rl-pin-head {\nwidth: 26px;\nheight: 26px;\nborder-radius: 9px 9px 9px 2px;\ntransform: rotate(-45deg);\nbackground: var(--rl-ink);\nborder: 2px solid #ffffff;\nbox-shadow: 0 6px 16px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(0, 0, 0, 0.25);\ndisplay: grid;\nplace-items: center;\ntransition: background 150ms var(--rl-ease), box-shadow 150ms var(--rl-ease);\n}\n.rl-pin-num {\ntransform: rotate(45deg);\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\nfont-weight: 700;\ncolor: #ffffff;\nline-height: 1;\n}\n.rl-pin.is-style .rl-pin-head {\nbackground: var(--rl-amber);\n}\n.rl-pin.is-style .rl-pin-num {\ncolor: #151208;\n}\n.rl-pin.is-group .rl-pin-head {\nbackground: var(--rl-sky);\n}\n.rl-pin.is-group .rl-pin-num {\ncolor: #071724;\n}\n.rl-pin.is-resolved .rl-pin-head {\nbackground: var(--rl-emerald);\nopacity: 0.72;\n}\n.rl-pin.is-selected .rl-pin-head {\nbox-shadow: 0 0 0 4px rgba(225, 29, 46, 0.35), 0 8px 20px rgba(0, 0, 0, 0.55);\n}\n.rl-pin-preview {\nposition: fixed;\ntop: 0;\nleft: 0;\nz-index: 55;\npointer-events: none;\nmax-width: 250px;\npadding: 8px 11px;\nborder-radius: 10px;\nbackground: var(--rl-bg-solid);\nborder: 1px solid var(--rl-border-strong);\nbox-shadow: var(--rl-shadow-card);\nwill-change: transform;\nanimation: rl-preview-fade 120ms var(--rl-ease);\n}\n.rl-pin-preview-title {\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\ncolor: var(--rl-ink);\nfont-weight: 600;\nmargin-bottom: 3px;\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\n}\n.rl-pin-preview-body {\nfont-size: 12px;\ncolor: var(--rl-text);\ndisplay: -webkit-box;\n-webkit-line-clamp: 2;\n-webkit-box-orient: vertical;\noverflow: hidden;\n}\n.rl-compass {\nposition: fixed;\ntop: 0;\nleft: 0;\nz-index: 42;\npointer-events: auto;\npadding: 5px 10px;\nborder-radius: 9px;\nbackground: var(--rl-bg);\nbackdrop-filter: blur(16px);\nborder: 1px solid var(--rl-border-strong);\nbox-shadow: var(--rl-shadow-island);\ndisplay: flex;\nalign-items: center;\ngap: 6px;\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\nfont-weight: 600;\ncolor: var(--rl-text);\nwill-change: transform;\ntransition: border-color 140ms var(--rl-ease), scale 140ms var(--rl-ease);\n}\n.rl-compass:hover {\nborder-color: var(--rl-ink);\nscale: 1.04;\n}\n.rl-card {\nposition: fixed;\nz-index: 65;\npointer-events: auto;\nwidth: 356px;\nmax-width: calc(100vw - 24px);\nmax-height: calc(100vh - 118px);\ndisplay: flex;\nflex-direction: column;\nborder-radius: var(--rl-radius-card);\nbackground: var(--rl-bg);\nbackdrop-filter: blur(24px) saturate(165%);\nborder: 1px solid var(--rl-border);\nbox-shadow: var(--rl-shadow-card), var(--rl-specular);\noverflow: hidden;\ncontain: layout style;\nanimation: rl-enter-up 200ms var(--rl-ease);\n}\n.rl-card.is-workbench {\nwidth: 392px;\nmax-height: min(560px, calc(100vh - 124px));\n}\n.rl-pop-head {\nflex-shrink: 0;\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 8px;\npadding: 11px 12px 10px 14px;\nborder-bottom: 1px solid var(--rl-border);\nbackground: rgba(255, 255, 255, 0.02);\ncursor: move;\nuser-select: none;\n}\n.rl-pop-title-wrap {\nmin-width: 0;\ndisplay: flex;\nflex-direction: column;\ngap: 2px;\n}\n.rl-pop-title {\nfont-family: var(--rl-font-display);\nfont-size: 14px;\nfont-weight: 600;\ncolor: var(--rl-text);\nletter-spacing: -0.01em;\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\n}\n.rl-pop-sub {\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\ncolor: var(--rl-text-dim);\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\n}\n.rl-pop-actions {\ndisplay: flex;\nalign-items: center;\ngap: 4px;\nflex-shrink: 0;\n}\n.rl-icon-btn {\nwidth: 28px;\nheight: 28px;\nborder-radius: 7px;\ndisplay: grid;\nplace-items: center;\ncolor: var(--rl-text-dim);\ntransition: background 130ms var(--rl-ease), color 130ms var(--rl-ease);\n}\n.rl-icon-btn:hover {\nbackground: var(--rl-surface-hover);\ncolor: var(--rl-text);\n}\n.rl-icon-btn.is-active {\nbackground: var(--rl-ink-soft);\ncolor: var(--rl-ink);\n}\n.rl-icon-btn.is-danger:hover {\nbackground: rgba(244, 63, 94, 0.16);\ncolor: var(--rl-danger);\n}\n.rl-icon-btn:disabled {\nopacity: 0.35;\ncursor: not-allowed;\n}\n.rl-pop-body {\nmin-height: 0;\nflex: 1;\noverflow-y: auto;\npadding: 12px 14px;\ndisplay: flex;\nflex-direction: column;\ngap: 11px;\n}\n.rl-pop-body::-webkit-scrollbar,\n.rl-drawer-body::-webkit-scrollbar {\nwidth: 6px;\n}\n.rl-pop-body::-webkit-scrollbar-thumb,\n.rl-drawer-body::-webkit-scrollbar-thumb {\nbackground: var(--rl-border-strong);\nborder-radius: 6px;\n}\n.rl-pop-foot {\nflex-shrink: 0;\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 8px;\npadding: 10px 14px;\nborder-top: 1px solid var(--rl-border);\nbackground: rgba(0, 0, 0, 0.14);\n}\n#rl-root[data-theme=\"light\"] .rl-pop-foot {\nbackground: rgba(21, 23, 28, 0.03);\n}\n.rl-btn {\nheight: 32px;\npadding: 0 12px;\nborder-radius: 8px;\ndisplay: inline-flex;\nalign-items: center;\njustify-content: center;\ngap: 6px;\nfont-size: 12.5px;\nfont-weight: 600;\nbackground: var(--rl-surface);\nborder: 1px solid var(--rl-border);\ncolor: var(--rl-text);\ntransition: background 140ms var(--rl-ease), border-color 140ms var(--rl-ease), transform 100ms var(--rl-ease);\n}\n.rl-btn:hover {\nbackground: var(--rl-surface-hover);\nborder-color: var(--rl-border-strong);\n}\n.rl-btn:active {\ntransform: scale(0.98);\n}\n.rl-btn.is-primary {\nbackground: var(--rl-ink);\nborder-color: transparent;\ncolor: var(--rl-ink-fg);\nbox-shadow: 0 4px 14px rgba(225, 29, 46, 0.32);\n}\n.rl-btn.is-primary:hover {\nbackground: var(--rl-ink-hover);\n}\n.rl-btn.is-sm {\nheight: 26px;\npadding: 0 9px;\nfont-size: 11.5px;\nborder-radius: 7px;\n}\n.rl-btn.is-ghost {\nbackground: transparent;\nborder-color: transparent;\ncolor: var(--rl-text-dim);\n}\n.rl-btn.is-ghost:hover {\nbackground: var(--rl-surface);\ncolor: var(--rl-text);\n}\n.rl-scope-row {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 8px;\nflex-shrink: 0;\n}\n.rl-seg-sm {\ndisplay: inline-flex;\nalign-items: center;\ngap: 2px;\npadding: 2px;\nborder-radius: 8px;\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border);\n}\n.rl-seg-btn {\nheight: 24px;\npadding: 0 8px;\nborder-radius: 6px;\nfont-size: 11px;\nfont-weight: 600;\ncolor: var(--rl-text-dim);\ntransition: background 130ms var(--rl-ease), color 130ms var(--rl-ease);\n}\n.rl-seg-btn:hover {\ncolor: var(--rl-text);\n}\n.rl-seg-btn.is-active {\nbackground: var(--rl-surface-hover);\ncolor: var(--rl-text);\nbox-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);\n}\n.rl-templates {\ndisplay: flex;\nflex-wrap: wrap;\ngap: 5px;\nflex-shrink: 0;\n}\n.rl-tmpl-btn {\npadding: 4px 8px;\nborder-radius: 7px;\nbackground: var(--rl-surface);\nborder: 1px solid var(--rl-border);\nfont-size: 11.5px;\ncolor: var(--rl-text-dim);\ntransition: border-color 130ms var(--rl-ease), color 130ms var(--rl-ease), background 130ms var(--rl-ease);\n}\n.rl-tmpl-btn:hover {\nborder-color: var(--rl-ink);\ncolor: var(--rl-text);\nbackground: var(--rl-ink-soft);\n}\n.rl-textarea-shell {\nposition: relative;\nborder-radius: 10px;\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border);\noverflow: hidden;\ntransition: border-color 140ms var(--rl-ease);\n}\n.rl-textarea-shell:focus-within {\nborder-color: var(--rl-ink);\n}\n.rl-textarea {\nwidth: 100%;\nmin-height: 78px;\nmax-height: 180px;\npadding: 10px 11px 12px;\nborder: 0;\nbackground: transparent;\ncolor: var(--rl-text);\nfont-size: 13px;\nline-height: 1.5;\nresize: vertical;\noutline: none;\n}\n.rl-textarea::placeholder {\ncolor: var(--rl-text-muted);\n}\n.rl-char-track {\nheight: 2.5px;\nwidth: 100%;\nbackground: rgba(255, 255, 255, 0.06);\n}\n.rl-char-bar {\nheight: 100%;\nwidth: 0%;\nbackground: var(--rl-ink);\ntransition: width 120ms var(--rl-ease), background 160ms var(--rl-ease);\n}\n.rl-char-bar.is-warn {\nbackground: var(--rl-amber);\n}\n.rl-char-bar.is-over {\nbackground: var(--rl-danger);\n}\n.rl-attach-preview {\nposition: relative;\nborder-radius: 9px;\noverflow: hidden;\nborder: 1px solid var(--rl-border);\nbackground: var(--rl-recessed);\n}\n.rl-attach-preview img {\ndisplay: block;\nwidth: 100%;\nmax-height: 132px;\nobject-fit: cover;\n}\n.rl-attach-remove {\nposition: absolute;\ntop: 6px;\nright: 6px;\nwidth: 24px;\nheight: 24px;\nborder-radius: 6px;\nbackground: rgba(12, 14, 18, 0.85);\ncolor: #ffffff;\ndisplay: grid;\nplace-items: center;\n}\n.rl-breadcrumbs {\ndisplay: flex;\nflex-wrap: wrap;\nalign-items: center;\ngap: 3px;\npadding: 6px 8px;\nborder-radius: 8px;\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border);\nflex-shrink: 0;\n}\n.rl-crumb {\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\ncolor: var(--rl-text-dim);\npadding: 2px 5px;\nborder-radius: 5px;\n}\n.rl-crumb:hover {\nbackground: var(--rl-surface-hover);\ncolor: var(--rl-text);\n}\n.rl-crumb.is-leaf {\ncolor: var(--rl-ink);\nfont-weight: 600;\n}\n.rl-crumb-sep {\ncolor: var(--rl-text-muted);\nfont-size: 10px;\n}\n.rl-source-strip {\ndisplay: flex;\nflex-direction: column;\ngap: 3px;\npadding: 6px 9px;\nborder-radius: 8px;\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border);\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\nmin-width: 0;\nflex-shrink: 0;\n}\n.rl-source-card {\ndisplay: flex;\nflex-direction: column;\ngap: 4px;\npadding: 8px 10px;\nborder-radius: 9px;\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border);\nflex-shrink: 0;\n}\n.rl-source-head {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 6px;\nmin-width: 0;\n}\n.rl-source-ident {\ndisplay: flex;\nalign-items: center;\ngap: 6px;\nmin-width: 0;\noverflow: hidden;\n}\n.rl-source-fw {\nflex-shrink: 0;\npadding: 1px 6px;\nborder-radius: 5px;\nfont-family: var(--rl-font-mono);\nfont-size: 9.5px;\nfont-weight: 700;\nletter-spacing: 0.04em;\ntext-transform: uppercase;\nbackground: var(--rl-surface-hover);\ncolor: var(--rl-text);\nborder: 1px solid var(--rl-border);\n}\n.rl-source-fw.is-react {\ncolor: #38bdf8;\nborder-color: rgba(56, 189, 248, 0.35);\nbackground: rgba(56, 189, 248, 0.12);\n}\n.rl-source-fw.is-next {\ncolor: var(--rl-text);\nborder-color: var(--rl-border-strong);\nbackground: var(--rl-surface-hover);\n}\n.rl-source-fw.is-vue {\ncolor: #4ade80;\nborder-color: rgba(74, 222, 128, 0.35);\nbackground: rgba(34, 197, 94, 0.12);\n}\n.rl-source-fw.is-svelte {\ncolor: #fb923c;\nborder-color: rgba(251, 146, 60, 0.35);\nbackground: rgba(249, 115, 22, 0.14);\n}\n.rl-source-fw.is-astro {\ncolor: #c084fc;\nborder-color: rgba(192, 132, 252, 0.35);\nbackground: rgba(168, 85, 247, 0.14);\n}\n#rl-root[data-theme=\"light\"] .rl-source-fw.is-react { color: #0369a1; background: rgba(3, 105, 161, 0.1); }\n#rl-root[data-theme=\"light\"] .rl-source-fw.is-vue { color: #15803d; background: rgba(21, 128, 61, 0.1); }\n#rl-root[data-theme=\"light\"] .rl-source-fw.is-svelte { color: #c2410c; background: rgba(194, 65, 12, 0.1); }\n#rl-root[data-theme=\"light\"] .rl-source-fw.is-astro { color: #7e22ce; background: rgba(126, 34, 206, 0.1); }\n.rl-source-comp {\nfont-family: var(--rl-font-mono);\nfont-size: 11.5px;\nfont-weight: 600;\ncolor: var(--rl-sky);\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\n}\n.rl-source-loc {\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\ncolor: var(--rl-text);\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\nmin-width: 0;\n}\n.rl-source-meta {\nfont-family: var(--rl-font-mono);\nfont-size: 10.5px;\ncolor: var(--rl-emerald);\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\n}\n.rl-source-stack {\nfont-family: var(--rl-font-mono);\nfont-size: 10px;\ncolor: var(--rl-text-dim);\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\n}\n.rl-list-source {\nfont-family: var(--rl-font-mono);\nfont-size: 10.5px;\ncolor: var(--rl-sky);\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\nmargin-top: -2px;\n}\n.rl-diff-table {\ndisplay: flex;\nflex-direction: column;\ngap: 5px;\npadding: 8px 10px;\nborder-radius: 9px;\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border);\nflex-shrink: 0;\n}\n.rl-diff-row {\ndisplay: grid;\ngrid-template-columns: minmax(86px, auto) 1fr;\ngap: 8px;\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\nalign-items: baseline;\n}\n.rl-diff-prop {\ncolor: var(--rl-sky);\n}\n.rl-diff-vals {\ncolor: var(--rl-text);\noverflow-wrap: anywhere;\n}\n.rl-diff-before {\ncolor: var(--rl-text-muted);\ntext-decoration: line-through;\nmargin-right: 6px;\n}\n.rl-diff-after {\ncolor: var(--rl-emerald);\nfont-weight: 600;\n}\n.rl-diag-card {\npadding: 9px 10px;\nborder-radius: 9px;\nbackground: var(--rl-surface);\nborder: 1px solid var(--rl-border);\ndisplay: flex;\nflex-direction: column;\ngap: 7px;\nflex-shrink: 0;\n}\n.rl-diag-head {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 8px;\nfont-size: 12px;\nfont-weight: 600;\n}\n.rl-diag-meta {\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\ncolor: var(--rl-text-dim);\n}\n.rl-insp-toolbar {\nflex-shrink: 0;\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 6px;\npadding: 8px 14px;\nborder-bottom: 1px solid var(--rl-border);\nbackground: var(--rl-recessed);\n}\n.rl-insp-tabs {\nflex-shrink: 0;\ndisplay: grid;\ngrid-template-columns: repeat(3, 1fr);\ngap: 4px;\npadding: 6px 14px;\nborder-bottom: 1px solid var(--rl-border);\n}\n.rl-tab-btn {\nheight: 30px;\nborder-radius: 8px;\nfont-size: 12px;\nfont-weight: 600;\ncolor: var(--rl-text-dim);\ndisplay: inline-flex;\nalign-items: center;\njustify-content: center;\ngap: 5px;\ntransition: background 140ms var(--rl-ease), color 140ms var(--rl-ease);\n}\n.rl-tab-btn:hover {\ncolor: var(--rl-text);\nbackground: var(--rl-surface);\n}\n.rl-tab-btn.is-active {\nbackground: var(--rl-surface-hover);\ncolor: var(--rl-text);\nbox-shadow: inset 0 0 0 1px var(--rl-border-strong);\n}\n.rl-search-row {\nflex-shrink: 0;\npadding: 8px 14px 0;\n}\n.rl-input,\n.rl-select {\nwidth: 100%;\nheight: 30px;\npadding: 0 9px;\nborder-radius: 7px;\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border);\ncolor: var(--rl-text);\nfont-size: 12px;\noutline: none;\ntransition: border-color 130ms var(--rl-ease);\n}\n.rl-input:focus,\n.rl-select:focus {\nborder-color: var(--rl-ink);\n}\n.rl-section {\nflex-shrink: 0;\ndisplay: flex;\nflex-direction: column;\ngap: 8px;\npadding: 10px 11px;\nborder-radius: 10px;\nbackground: var(--rl-surface);\nborder: 1px solid var(--rl-border);\n}\n.rl-section-head {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\nfont-size: 11px;\nfont-weight: 700;\ntext-transform: uppercase;\nletter-spacing: 0.06em;\ncolor: var(--rl-text-dim);\n}\n.rl-grid-2 {\ndisplay: grid;\ngrid-template-columns: 1fr 1fr;\ngap: 8px;\n}\n.rl-grid-3 {\ndisplay: grid;\ngrid-template-columns: repeat(3, 1fr);\ngap: 6px;\n}\n.rl-field {\ndisplay: flex;\nflex-direction: column;\ngap: 4px;\nmin-width: 0;\n}\n.rl-field-label {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\nfont-size: 11px;\ncolor: var(--rl-text-dim);\ncursor: ew-resize;\nuser-select: none;\n}\n.rl-field-label.is-changed {\ncolor: var(--rl-ink);\nfont-weight: 600;\n}\n.rl-color-row {\ndisplay: flex;\nalign-items: center;\ngap: 6px;\n}\n.rl-swatch-input {\nwidth: 30px;\nheight: 30px;\npadding: 2px;\nborder-radius: 7px;\nborder: 1px solid var(--rl-border-strong);\nbackground: var(--rl-recessed);\ncursor: pointer;\nflex-shrink: 0;\n}\n.rl-token-strip {\ndisplay: flex;\nflex-wrap: wrap;\ngap: 5px;\nmargin-top: 2px;\n}\n.rl-token-chip {\nwidth: 20px;\nheight: 20px;\nborder-radius: 5px;\nborder: 1.5px solid rgba(255, 255, 255, 0.25);\ntransition: transform 120ms var(--rl-ease), border-color 120ms var(--rl-ease);\n}\n.rl-token-chip:hover {\ntransform: scale(1.18);\nborder-color: var(--rl-text);\n}\n.rl-range-row {\ndisplay: flex;\nalign-items: center;\ngap: 8px;\n}\n.rl-range {\nflex: 1;\naccent-color: var(--rl-ink);\n}\n.rl-boxmodel {\nposition: relative;\nborder-radius: 10px;\npadding: 10px 12px 12px;\nbackground: rgba(245, 158, 11, 0.1);\nborder: 1px dashed rgba(245, 158, 11, 0.55);\ndisplay: flex;\nflex-direction: column;\nalign-items: center;\ngap: 6px;\n}\n.rl-bm-tag {\nalign-self: flex-start;\nfont-family: var(--rl-font-mono);\nfont-size: 9.5px;\nfont-weight: 700;\nletter-spacing: 0.06em;\ntext-transform: uppercase;\ncolor: var(--rl-amber);\n}\n.rl-bm-tag.is-scrubbable {\ncursor: ew-resize;\nuser-select: none;\n}\n.rl-bm-pad-frame {\nwidth: 100%;\nborder-radius: 8px;\npadding: 8px 10px 10px;\nbackground: rgba(34, 197, 94, 0.1);\nborder: 1px solid rgba(34, 197, 94, 0.5);\ndisplay: flex;\nflex-direction: column;\nalign-items: center;\ngap: 6px;\n}\n.rl-bm-pad-frame .rl-bm-tag {\ncolor: var(--rl-emerald);\n}\n.rl-bm-mid {\nwidth: 100%;\ndisplay: grid;\ngrid-template-columns: 52px 1fr 52px;\nalign-items: center;\ngap: 6px;\n}\n.rl-bm-core {\nheight: 34px;\nborder-radius: 6px;\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border-strong);\ndisplay: grid;\nplace-items: center;\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\nfont-weight: 600;\ncolor: var(--rl-sky);\nfont-variant-numeric: tabular-nums;\n}\n.rl-bm-input {\nwidth: 52px;\nheight: 24px;\npadding: 0 4px;\nborder-radius: 5px;\nbackground: var(--rl-bg-solid);\nborder: 1px solid var(--rl-border-strong);\ntext-align: center;\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\nfont-variant-numeric: tabular-nums;\ncolor: var(--rl-text);\noutline: none;\ncursor: ew-resize;\nuser-select: none;\ntransition: border-color 120ms var(--rl-ease), background 120ms var(--rl-ease), box-shadow 120ms var(--rl-ease);\n}\n.rl-bm-input:hover {\nborder-color: var(--rl-ink);\nbackground: var(--rl-surface-hover);\n}\n.rl-bm-input:focus {\nborder-color: var(--rl-ink);\ncursor: text;\nuser-select: text;\n}\n.rl-bm-input.is-scrubbing {\nborder-color: var(--rl-ink);\nbackground: var(--rl-ink-soft);\ncolor: var(--rl-ink);\nbox-shadow: 0 0 0 2px rgba(225, 29, 46, 0.22);\ncursor: ew-resize;\n}\n.rl-bm-input.is-changed {\nborder-color: var(--rl-ink);\ncolor: var(--rl-ink);\nfont-weight: 600;\n}\n.rl-diff-badge {\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\nfont-weight: 700;\ncolor: var(--rl-ink);\n}\n.rl-drawer {\nposition: fixed;\ntop: 16px;\nright: 16px;\nbottom: 84px;\nwidth: min(416px, calc(100vw - 24px));\nmax-width: calc(100vw - 24px);\nz-index: 62;\npointer-events: auto;\ndisplay: flex;\nflex-direction: column;\nborder-radius: 16px;\nbackground: var(--rl-bg);\nbackdrop-filter: blur(24px) saturate(165%);\nborder: 1px solid var(--rl-border);\nbox-shadow: var(--rl-shadow-card), var(--rl-specular);\noverflow: hidden;\ncontain: layout style;\nanimation: rl-enter-right 220ms var(--rl-ease);\n}\n.rl-drawer-head {\nflex-shrink: 0;\nmin-width: 0;\npadding: 12px 14px 10px;\nborder-bottom: 1px solid var(--rl-border);\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 8px;\n}\n.rl-drawer-title {\nmin-width: 0;\nfont-family: var(--rl-font-display);\nfont-size: 14.5px;\nfont-weight: 700;\nletter-spacing: -0.015em;\ndisplay: flex;\nalign-items: center;\ngap: 8px;\noverflow: hidden;\n}\n.rl-drawer-title span {\nmin-width: 0;\noverflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;\n}\n.rl-drawer-tabs {\nflex-shrink: 0;\ndisplay: flex;\nflex-wrap: wrap;\nalign-items: center;\ngap: 4px;\npadding: 8px 12px;\nborder-bottom: 1px solid var(--rl-border);\nbackground: var(--rl-recessed);\noverflow-x: hidden;\n}\n.rl-filter-tab {\nheight: 26px;\npadding: 0 8px;\nborder-radius: 7px;\nfont-size: 11px;\nfont-weight: 600;\ncolor: var(--rl-text-dim);\nwhite-space: nowrap;\ndisplay: inline-flex;\nalign-items: center;\ngap: 4px;\nflex-shrink: 0;\nfont-variant-numeric: tabular-nums;\ntransition: background 130ms var(--rl-ease), color 130ms var(--rl-ease);\n}\n.rl-tab-count {\nfont-family: var(--rl-font-mono);\nfont-size: 10.5px;\nfont-weight: 600;\nopacity: 0.72;\n}\n.rl-filter-tab.is-active .rl-tab-count {\ncolor: var(--rl-ink);\nopacity: 1;\n}\n.rl-filter-tab:hover {\ncolor: var(--rl-text);\nbackground: var(--rl-surface);\n}\n.rl-filter-tab.is-active {\nbackground: var(--rl-surface-hover);\ncolor: var(--rl-text);\nbox-shadow: inset 0 0 0 1px var(--rl-border-strong);\n}\n.rl-drawer-body {\nmin-height: 0;\nflex: 1;\noverflow-x: hidden;\noverflow-y: auto;\nscrollbar-width: thin;\npadding: 10px 12px;\ndisplay: flex;\nflex-direction: column;\ngap: 8px;\n}\n.rl-list-item {\nflex-shrink: 0;\nmin-width: 0;\npadding: 10px 11px;\nborder-radius: 10px;\nbackground: var(--rl-surface);\nborder: 1px solid var(--rl-border);\ndisplay: flex;\nflex-direction: column;\ngap: 6px;\noverflow: hidden;\ntransition: border-color 140ms var(--rl-ease), background 140ms var(--rl-ease);\n}\n.rl-list-item:hover {\nborder-color: var(--rl-border-strong);\nbackground: var(--rl-surface-hover);\n}\n.rl-list-item.is-selected {\nborder-color: var(--rl-ink);\n}\n.rl-list-top {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\nflex-wrap: wrap;\ngap: 4px 8px;\nmin-width: 0;\n}\n.rl-list-label {\ndisplay: flex;\nalign-items: center;\ngap: 7px;\nmin-width: 0;\nfont-family: var(--rl-font-mono);\nfont-size: 11.5px;\nfont-weight: 600;\ncolor: var(--rl-text);\n}\n.rl-list-selector {\nfont-size: 11px;\ncolor: var(--rl-sky);\nmin-width: 0;\noverflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;\n}\n.rl-audit-detail {\ndisplay: flex;\nalign-items: center;\nflex-wrap: wrap;\ngap: 6px;\n}\n.rl-swatch-pair {\ndisplay: inline-flex;\nalign-items: center;\ngap: 4px;\nflex-shrink: 0;\n}\n.rl-swatch-dot {\nwidth: 11px;\nheight: 11px;\nborder-radius: 3px;\nborder: 1px solid var(--rl-border-strong);\ndisplay: inline-block;\n}\n.rl-swatch-arrow {\nfont-size: 10px;\ncolor: var(--rl-text-muted);\n}\n.rl-list-idx {\nwidth: 20px;\nheight: 20px;\nborder-radius: 6px;\nbackground: var(--rl-ink);\ncolor: #ffffff;\nfont-size: 10.5px;\ndisplay: grid;\nplace-items: center;\nflex-shrink: 0;\n}\n.rl-list-idx.is-style {\nbackground: var(--rl-amber);\ncolor: #141007;\n}\n.rl-list-idx.is-resolved {\nbackground: var(--rl-emerald);\n}\n.rl-list-text {\nfont-size: 12.5px;\ncolor: var(--rl-text-dim);\nline-height: 1.45;\noverflow-wrap: anywhere;\nmin-width: 0;\n}\n.rl-list-foot {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\nflex-wrap: wrap;\ngap: 6px 8px;\nfont-size: 11px;\ncolor: var(--rl-text-muted);\n}\n.rl-progress-bar {\nheight: 3px;\nwidth: 100%;\nbackground: var(--rl-recessed);\noverflow: hidden;\nflex-shrink: 0;\n}\n.rl-progress-fill {\nheight: 100%;\nbackground: var(--rl-ink);\ntransition: width 140ms linear;\n}\n.rl-empty-state {\npadding: 36px 16px;\ntext-align: center;\ncolor: var(--rl-text-dim);\ndisplay: flex;\nflex-direction: column;\nalign-items: center;\ngap: 8px;\n}\n.rl-audit-bp-bar {\nflex-shrink: 0;\ndisplay: flex;\nflex-wrap: wrap;\nalign-items: center;\ngap: 4px;\npadding: 7px 12px;\nborder-bottom: 1px solid var(--rl-border);\nbackground: var(--rl-surface);\n}\n.rl-audit-bp-btn {\nheight: 24px;\npadding: 0 8px;\nborder-radius: 6px;\nfont-size: 11px;\nfont-weight: 600;\ncolor: var(--rl-text-dim);\nbackground: transparent;\nborder: 1px solid transparent;\nwhite-space: nowrap;\ndisplay: inline-flex;\nalign-items: center;\ngap: 5px;\nfont-variant-numeric: tabular-nums;\ntransition: background 120ms var(--rl-ease), color 120ms var(--rl-ease), border-color 120ms var(--rl-ease);\n}\n.rl-audit-bp-btn:hover {\ncolor: var(--rl-text);\nbackground: var(--rl-surface-hover);\n}\n.rl-audit-bp-btn.is-active {\ncolor: var(--rl-text);\nbackground: var(--rl-recessed);\nborder-color: var(--rl-border-strong);\n}\n.rl-audit-group-head {\nflex-shrink: 0;\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 8px;\npadding: 6px 4px 2px;\nmargin-top: 2px;\n}\n.rl-audit-group-head:first-child {\nmargin-top: 0;\npadding-top: 2px;\n}\n.rl-audit-group-title {\ndisplay: inline-flex;\nalign-items: center;\ngap: 6px;\nfont-size: 11px;\nfont-weight: 700;\ntext-transform: uppercase;\nletter-spacing: 0.04em;\ncolor: var(--rl-text-dim);\n}\n.rl-audit-group-head.is-mobile .rl-audit-group-title {\ncolor: var(--rl-ink);\n}\n.rl-audit-group-head.is-desktop .rl-audit-group-title {\ncolor: var(--rl-sky);\n}\n.rl-audit-group-act {\nfont-size: 11px;\nfont-weight: 600;\ncolor: var(--rl-sky);\npadding: 2px 6px;\nborder-radius: 5px;\nbackground: transparent;\ntransition: background 120ms var(--rl-ease);\n}\n.rl-audit-group-act:hover {\nbackground: var(--rl-surface-hover);\n}\n.rl-audit-card-top {\nflex-wrap: nowrap;\n}\n.rl-audit-title-row {\ndisplay: inline-flex;\nalign-items: center;\nflex-wrap: nowrap;\ngap: 6px;\nmin-width: 0;\nflex: 1 1 auto;\n}\n.rl-audit-title-row > span:first-child {\nmin-width: 0;\noverflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;\n}\n.rl-bp-tag {\nfont-family: var(--rl-font-mono);\nfont-size: 10px;\nfont-weight: 600;\nline-height: 1;\npadding: 3px 5px;\nborder-radius: 4px;\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border);\ncolor: var(--rl-text-dim);\nflex-shrink: 0;\n}\n.rl-bp-tag.is-mobile {\ncolor: var(--rl-ink);\nborder-color: rgba(225, 29, 46, 0.35);\n}\n.rl-bp-tag.is-desktop {\ncolor: var(--rl-sky);\nborder-color: rgba(56, 189, 248, 0.35);\n}\n.rl-audit-foot-left {\ndisplay: inline-flex;\nalign-items: center;\ngap: 6px;\n}\n.rl-audit-phase {\nfont-size: 12.5px;\nfont-weight: 600;\ncolor: var(--rl-text);\n}\n.rl-draw-canvas {\nposition: fixed;\ninset: 0;\nz-index: 50;\npointer-events: auto;\ncursor: crosshair;\noutline: none;\n}\n.rl-draw-canvas.is-passive {\nz-index: 30;\npointer-events: none;\ncursor: default;\n}\n.rl-draw-canvas-active {\nposition: fixed;\ninset: 0;\nz-index: 51;\npointer-events: none;\noutline: none;\n}\n.rl-draw-wrap {\nposition: fixed;\nz-index: 68;\ndisplay: flex;\nflex-direction: column;\nalign-items: center;\npointer-events: none;\n}\n.rl-draw-inner {\ndisplay: flex;\nflex-direction: inherit;\nalign-items: inherit;\npointer-events: none;\ncontain: layout style;\nwill-change: transform;\n}\n.rl-draw-wrap[data-dock=\"top-center\"]    { top: 16px; left: 50%; transform: translateX(-50%); }\n.rl-draw-wrap[data-dock=\"top-left\"]      { top: 16px; left: 16px; align-items: flex-start; }\n.rl-draw-wrap[data-dock=\"top-right\"]     { top: 16px; right: 16px; align-items: flex-end; }\n.rl-draw-wrap[data-dock=\"bottom-center\"] { bottom: 16px; left: 50%; transform: translateX(-50%); }\n.rl-draw-wrap[data-dock=\"bottom-left\"]   { bottom: 16px; left: 16px; align-items: flex-start; }\n.rl-draw-wrap[data-dock=\"bottom-right\"]  { bottom: 16px; right: 16px; align-items: flex-end; }\n.rl-draw-wrap[data-same-slot=\"true\"][data-dock^=\"top-\"]    { top: 108px; }\n.rl-draw-wrap[data-same-slot=\"true\"][data-dock^=\"bottom-\"] { bottom: 108px; }\n.rl-draw-wrap.is-dragging-dock {\nz-index: 75;\n}\n.rl-draw-bar {\npointer-events: auto;\ndisplay: flex;\nalign-items: center;\ngap: 6px;\npadding: 6px 9px;\nborder-radius: 14px;\nbackground: var(--rl-bg);\nbackdrop-filter: blur(22px) saturate(165%);\nborder: 1px solid var(--rl-border);\nbox-shadow: var(--rl-shadow-island), var(--rl-specular);\nmax-width: calc(100vw - 24px);\noverflow-x: auto;\nuser-select: none;\nanimation: rl-enter-up 180ms var(--rl-ease);\ntransition: box-shadow 200ms var(--rl-ease), border-color 200ms var(--rl-ease), opacity 180ms var(--rl-ease);\n}\n.rl-draw-wrap.is-dragging-dock .rl-draw-bar {\ncursor: grabbing;\nbackground: var(--rl-bg-solid);\nbackdrop-filter: none;\n-webkit-backdrop-filter: none;\nborder-color: color-mix(in srgb, var(--rl-ink) 55%, var(--rl-border-strong));\nbox-shadow: 0 8px 20px rgba(0, 0, 0, 0.18);\nanimation: none;\ntransition: none;\n}\n#rl-root[data-theme=\"light\"] .rl-draw-wrap.is-dragging-dock .rl-draw-bar {\nbox-shadow: 0 8px 20px rgba(0, 0, 0, 0.18);\n}\n.rl-draw-wrap.is-dragging-dock .rl-grip {\ncursor: grabbing;\ncolor: var(--rl-ink);\nbackground: var(--rl-ink-soft);\ntransition: none;\n}\n.rl-draw-bar.is-landed {\nanimation: rl-dock-land 300ms var(--rl-ease);\n}\n.rl-draw-bar .rl-btn {\nwhite-space: nowrap;\nflex-shrink: 0;\n}\n.rl-icon-btn.is-snap-on {\ncolor: #38bdf8;\nbackground: rgba(56, 189, 248, 0.14);\nbox-shadow: inset 0 0 0 1px rgba(56, 189, 248, 0.36);\n}\n#rl-root[data-theme=\"light\"] .rl-icon-btn.is-snap-on {\ncolor: #0284c7;\nbackground: rgba(2, 132, 199, 0.12);\nbox-shadow: inset 0 0 0 1px rgba(2, 132, 199, 0.34);\n}\n.rl-draw-steps {\nposition: fixed;\ntop: 76px;\nright: 16px;\nz-index: 74;\npointer-events: auto;\nwidth: min(328px, calc(100vw - 32px));\nmax-height: min(380px, calc(100vh - 156px));\ndisplay: flex;\nflex-direction: column;\ngap: 8px;\npadding: 11px 12px;\nborder-radius: 14px;\nbackground: var(--rl-bg);\nbackdrop-filter: blur(22px) saturate(165%);\nborder: 1px solid var(--rl-border-strong);\nbox-shadow: var(--rl-shadow-card), var(--rl-specular);\nanimation: rl-enter-up 160ms var(--rl-ease);\n}\n.rl-draw-steps-head {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 8px;\n}\n.rl-draw-steps-title {\nfont-size: 11.5px;\nfont-weight: 700;\nletter-spacing: 0.04em;\ntext-transform: uppercase;\ncolor: var(--rl-text-dim);\n}\n.rl-draw-redact-pill {\ndisplay: inline-flex;\nalign-items: center;\ngap: 4px;\npadding: 2px 7px;\nborder-radius: 6px;\nfont-family: var(--rl-mono);\nfont-size: 10.5px;\nfont-weight: 600;\ncolor: #fbbf24;\nbackground: rgba(245, 158, 11, 0.14);\nborder: 1px solid rgba(245, 158, 11, 0.34);\n}\n#rl-root[data-theme=\"light\"] .rl-draw-redact-pill {\ncolor: #b45309;\nbackground: rgba(180, 83, 9, 0.1);\nborder-color: rgba(180, 83, 9, 0.28);\n}\n.rl-draw-steps-list {\ndisplay: flex;\nflex-direction: column;\ngap: 6px;\noverflow-y: auto;\npadding-right: 2px;\n}\n.rl-draw-step-row {\ndisplay: flex;\nalign-items: flex-start;\ngap: 8px;\npadding: 7px 8px;\nborder-radius: 10px;\nbackground: var(--rl-surface);\nborder: 1px solid var(--rl-border);\ntransition: border-color 140ms var(--rl-ease), background 140ms var(--rl-ease);\n}\n.rl-draw-step-row.is-selected {\nborder-color: color-mix(in srgb, var(--rl-ink) 60%, var(--rl-border-strong));\nbackground: var(--rl-surface-hover);\n}\n.rl-draw-step-num {\nflex-shrink: 0;\nwidth: 22px;\nheight: 22px;\nborder-radius: 99px;\ncolor: #ffffff;\nfont-family: var(--rl-mono);\nfont-size: 11.5px;\nfont-weight: 700;\ndisplay: grid;\nplace-items: center;\nmargin-top: 1px;\ncursor: pointer;\n}\n.rl-draw-step-main {\nflex: 1;\nmin-width: 0;\ndisplay: flex;\nflex-direction: column;\ngap: 4px;\n}\n.rl-draw-step-target {\nfont-family: var(--rl-mono);\nfont-size: 10.5px;\ncolor: #38bdf8;\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\n}\n#rl-root[data-theme=\"light\"] .rl-draw-step-target {\ncolor: #0369a1;\n}\n.rl-draw-step-input {\nwidth: 100%;\nheight: 28px;\npadding: 0 8px;\nborder-radius: 7px;\nborder: 1px solid var(--rl-border);\nbackground: var(--rl-bg-solid);\ncolor: var(--rl-text);\nfont-family: var(--rl-font);\nfont-size: 12px;\noutline: none;\ntransition: border-color 140ms var(--rl-ease);\n}\n.rl-draw-step-input:focus {\nborder-color: var(--rl-ink);\n}\n.rl-draw-step-input::placeholder {\ncolor: var(--rl-text-muted);\n}\n.rl-draw-steps-hint {\nfont-size: 11.5px;\nline-height: 1.45;\ncolor: var(--rl-text-dim);\npadding: 6px 8px;\nborder-radius: 8px;\nbackground: var(--rl-surface);\nborder: 1px dashed var(--rl-border-strong);\n}\n.rl-swatch-btn {\nwidth: 22px;\nheight: 22px;\nborder-radius: 6px;\nborder: 2px solid transparent;\ndisplay: grid;\nplace-items: center;\ntransition: transform 120ms var(--rl-ease), border-color 120ms var(--rl-ease);\n}\n.rl-swatch-btn:hover {\ntransform: scale(1.12);\n}\n.rl-swatch-btn.is-active {\nborder-color: #ffffff;\nbox-shadow: 0 0 0 1.5px var(--rl-ink);\n}\n.rl-width-btn {\nwidth: 26px;\nheight: 26px;\nborder-radius: 7px;\ndisplay: grid;\nplace-items: center;\ncolor: var(--rl-text-dim);\n}\n.rl-width-btn:hover {\nbackground: var(--rl-surface-hover);\n}\n.rl-width-btn.is-active {\nbackground: var(--rl-surface-hover);\nbox-shadow: inset 0 0 0 1px var(--rl-border-strong);\n}\n.rl-width-dot {\nborder-radius: 50%;\nbackground: var(--rl-text);\n}\n.rl-tool-grouped {\npadding: 0 7px 0 8px;\ngap: 4px;\n}\n.rl-dchev {\ndisplay: inline-flex;\nalign-items: center;\nopacity: 0.7;\n}\n.rl-dchev svg {\nwidth: 11px !important;\nheight: 11px !important;\n}\n.rl-dcolor-dot {\nwidth: 14px;\nheight: 14px;\nborder-radius: 4px;\nborder: 1.5px solid rgba(255, 255, 255, 0.28);\nflex-shrink: 0;\ndisplay: inline-block;\n}\n.rl-dwidth-line {\nwidth: 18px;\nborder-radius: 99px;\nbackground: var(--rl-text);\nflex-shrink: 0;\ndisplay: inline-block;\n}\n.rl-dmenu {\nposition: fixed;\nz-index: 76;\npointer-events: auto;\nmin-width: 158px;\npadding: 5px;\nborder-radius: 12px;\nbackground: var(--rl-bg);\nbackdrop-filter: blur(22px) saturate(160%);\nborder: 1px solid var(--rl-border-strong);\nbox-shadow: var(--rl-shadow-card), var(--rl-specular);\ndisplay: flex;\nflex-direction: column;\ngap: 2px;\nanimation: rl-enter-up 140ms var(--rl-ease);\n}\n.rl-dmenu-item {\nwidth: 100%;\nheight: 32px;\npadding: 0 10px;\nborder-radius: 8px;\ndisplay: flex;\nalign-items: center;\ngap: 9px;\nfont-size: 12.5px;\nfont-weight: 500;\ncolor: var(--rl-text-dim);\ntext-align: left;\ntransition: background 120ms var(--rl-ease), color 120ms var(--rl-ease);\n}\n.rl-dmenu-item:hover {\nbackground: var(--rl-surface-hover);\ncolor: var(--rl-text);\n}\n.rl-dmenu-item.is-active {\nbackground: var(--rl-ink-soft);\ncolor: var(--rl-ink);\nfont-weight: 600;\n}\n.rl-tour-backdrop {\nposition: fixed;\ninset: 0;\nz-index: 80;\npointer-events: auto;\nbackground: rgba(7, 9, 13, 0.64);\nbackdrop-filter: blur(8px);\ndisplay: grid;\nplace-items: center;\npadding: 20px;\n}\n.rl-tour-card {\nwidth: min(660px, calc(100vw - 24px));\nmax-width: 100%;\nmax-height: calc(100vh - 32px);\noverflow-y: auto;\nborder-radius: 18px;\nbackground: var(--rl-bg-solid);\nborder: 1px solid var(--rl-border-strong);\nbox-shadow: var(--rl-shadow-card), var(--rl-specular);\npadding: 18px 20px 18px;\ndisplay: flex;\nflex-direction: column;\ngap: 13px;\n}\n.rl-tour-card.is-entering {\nanimation: rl-enter-up 220ms var(--rl-ease);\n}\n.rl-tour-topbar {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 12px;\n}\n.rl-tour-brand-row {\ndisplay: inline-flex;\nalign-items: center;\ngap: 8px;\nmin-width: 0;\n}\n.rl-tour-emblem {\nwidth: 22px;\nheight: 22px;\nborder-radius: 6px;\nbackground: var(--rl-ink);\ncolor: var(--rl-ink-fg);\ndisplay: grid;\nplace-items: center;\nflex: none;\n}\n.rl-tour-top-right {\ndisplay: inline-flex;\nalign-items: center;\ngap: 10px;\n}\n.rl-tour-timecode {\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\nfont-variant-numeric: tabular-nums;\ncolor: var(--rl-text-muted);\nwhite-space: nowrap;\n}\n.rl-tour-kicker {\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\nfont-weight: 600;\ncolor: var(--rl-ink);\nletter-spacing: 0.06em;\ntext-transform: uppercase;\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\n}\n.rl-tour-stage-shell {\nborder-radius: 13px;\nborder: 1px solid var(--rl-border-strong);\nbackground: #0c0e13;\noverflow: hidden;\ndisplay: flex;\nflex-direction: column;\nbox-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);\n}\n.rl-hf-scene {\nposition: relative;\nheight: 244px;\nwidth: 100%;\noverflow: hidden;\nbackground-color: #0d1016;\nbackground-image:\nradial-gradient(480px 220px at 85% 0%, rgba(225, 29, 46, 0.14), transparent 65%),\nradial-gradient(rgba(255, 255, 255, 0.08) 1px, transparent 0);\nbackground-size: auto, 18px 18px;\ncolor: #f3f5f8;\nuser-select: none;\n}\n.rl-hf-mock-card {\nposition: absolute;\nleft: 22px;\ntop: 22px;\nwidth: 288px;\nbackground: #f6f4ef;\ncolor: #14161b;\nborder-radius: 12px;\npadding: 14px 16px;\nborder: 1px solid rgba(20, 22, 27, 0.14);\nbox-shadow: 0 18px 40px -16px rgba(0, 0, 0, 0.65);\n}\n.rl-hf-mock-head {\ndisplay: flex;\njustify-content: space-between;\nalign-items: flex-start;\ngap: 8px;\n}\n.rl-hf-mock-title {\nfont-family: var(--rl-font-display);\nfont-size: 14px;\nfont-weight: 700;\nletter-spacing: -0.02em;\n}\n.rl-hf-mock-sub {\nfont-size: 11px;\ncolor: #5a606d;\nmargin-top: 2px;\n}\n.rl-hf-mock-price {\nfont-family: var(--rl-font-mono);\nfont-size: 12px;\nfont-weight: 700;\ncolor: #14161b;\n}\n.rl-hf-mock-lines {\nmargin-top: 12px;\ndisplay: flex;\nflex-direction: column;\ngap: 6px;\n}\n.rl-hf-skel {\nheight: 7px;\nborder-radius: 4px;\nbackground: #e2dfd7;\n}\n.rl-hf-mock-cta-wrap {\nposition: relative;\nmargin-top: 16px;\ndisplay: inline-block;\n}\n.rl-hf-mock-btn {\ndisplay: inline-flex;\nalign-items: center;\njustify-content: center;\npadding: 8px 15px;\nborder-radius: 8px;\nbackground: #c81424;\ncolor: #ffffff;\nfont-size: 12px;\nfont-weight: 600;\n}\n.rl-hf-reticle {\nposition: absolute;\ninset: -4px;\nborder: 1.5px solid #f02e3f;\nborder-radius: 11px;\nbackground: rgba(225, 29, 46, 0.08);\nopacity: 0;\npointer-events: none;\n}\n.rl-hf-reticle-tag {\nposition: absolute;\nleft: 0;\ntop: -21px;\npadding: 2px 6px;\nborder-radius: 5px;\nbackground: #e11d2e;\ncolor: #ffffff;\nfont-family: var(--rl-font-mono);\nfont-size: 9.5px;\nfont-weight: 600;\nwhite-space: nowrap;\n}\n.rl-hf-pin-dot {\nposition: absolute;\nright: -11px;\ntop: -11px;\nwidth: 24px;\nheight: 24px;\nborder-radius: 999px;\nbackground: #e11d2e;\ncolor: #ffffff;\nborder: 2px solid #ffffff;\nbox-shadow: 0 6px 14px rgba(225, 29, 46, 0.5);\ndisplay: grid;\nplace-items: center;\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\nfont-weight: 700;\nopacity: 0;\n}\n.rl-hf-popover {\nposition: absolute;\nright: 20px;\ntop: 40px;\nwidth: 264px;\nbackground: #171a22;\nborder: 1px solid rgba(255, 255, 255, 0.14);\nborder-radius: 12px;\npadding: 12px;\nbox-shadow: 0 20px 44px rgba(0, 0, 0, 0.55);\ndisplay: flex;\nflex-direction: column;\ngap: 8px;\nopacity: 0;\n}\n.rl-hf-pop-top {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 6px;\n}\n.rl-hf-pop-kicker {\nfont-family: var(--rl-font-mono);\nfont-size: 10px;\ncolor: #ff5c6c;\nfont-weight: 600;\n}\n.rl-hf-sent-badge {\nfont-family: var(--rl-font-mono);\nfont-size: 9.5px;\nfont-weight: 600;\npadding: 2px 6px;\nborder-radius: 5px;\nbackground: rgba(34, 197, 94, 0.16);\ncolor: #4ade80;\nborder: 1px solid rgba(34, 197, 94, 0.35);\nopacity: 0;\n}\n.rl-hf-pop-input {\nmin-height: 44px;\nborder-radius: 8px;\nbackground: #101218;\nborder: 1px solid rgba(255, 255, 255, 0.1);\npadding: 8px 9px;\nfont-size: 12px;\ncolor: #f3f5f8;\nline-height: 1.4;\n}\n.rl-hf-caret {\ndisplay: inline-block;\nwidth: 1.5px;\nheight: 12px;\nbackground: #f02e3f;\nvertical-align: -2px;\nmargin-left: 2px;\n}\n.rl-hf-pop-meta {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\nfont-family: var(--rl-font-mono);\nfont-size: 10px;\ncolor: #9ba3b4;\n}\n.rl-hf-pop-send {\npadding: 3px 8px;\nborder-radius: 6px;\nbackground: #e11d2e;\ncolor: #ffffff;\nfont-weight: 600;\n}\n.rl-hf-cursor {\nposition: absolute;\nleft: 0;\ntop: 0;\ncolor: #ffffff;\nfilter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.65));\npointer-events: none;\nz-index: 5;\n}\n.rl-hf-scene-style,\n.rl-hf-scene-audit,\n.rl-hf-scene-handoff {\ndisplay: grid;\ngrid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr);\ngap: 14px;\npadding: 16px 18px;\nalign-items: stretch;\n}\n.rl-hf-style-left,\n.rl-hf-style-right,\n.rl-hf-audit-pane,\n.rl-hf-draw-pane,\n.rl-hf-dock-stage,\n.rl-hf-json-pane {\nbackground: #141720;\nborder: 1px solid rgba(255, 255, 255, 0.1);\nborder-radius: 11px;\npadding: 12px;\ndisplay: flex;\nflex-direction: column;\njustify-content: space-between;\ngap: 8px;\nmin-width: 0;\n}\n.rl-hf-mini-label,\n.rl-hf-wb-head {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 6px;\nfont-family: var(--rl-font-mono);\nfont-size: 10px;\nfont-weight: 600;\ncolor: #9ba3b4;\nletter-spacing: 0.05em;\n}\n.rl-hf-live-box {\nflex: 1;\nborder-radius: 8px;\nbackground: #f6f4ef;\ndisplay: grid;\nplace-items: center;\npadding: 10px;\n}\n.rl-hf-live-btn {\nbackground: #c81424;\ncolor: #ffffff;\nfont-size: 12.5px;\nfont-weight: 600;\nwhite-space: nowrap;\nbox-shadow: 0 8px 18px -6px rgba(200, 20, 36, 0.5);\n}\n.rl-hf-diff-card {\nborder-radius: 8px;\nbackground: #0d1016;\nborder: 1px solid rgba(255, 255, 255, 0.08);\npadding: 8px 10px;\ndisplay: flex;\nflex-direction: column;\ngap: 3px;\n}\n.rl-hf-diff-head {\nfont-family: var(--rl-font-mono);\nfont-size: 9px;\ncolor: #6f778a;\nletter-spacing: 0.05em;\n}\n.rl-hf-diff-row {\nfont-family: var(--rl-font-mono);\nfont-size: 10.5px;\ncolor: #7dd3fc;\nfont-variant-numeric: tabular-nums;\n}\n.rl-hf-scrub-pill {\npadding: 2px 6px;\nborder-radius: 5px;\nbackground: rgba(225, 29, 46, 0.16);\ncolor: #ff6b7a;\nfont-size: 9.5px;\ntransition: opacity 150ms ease;\n}\n.rl-hf-bm-margin {\nflex: 1;\nborder-radius: 9px;\nborder: 1px dashed rgba(245, 158, 11, 0.55);\nbackground: rgba(245, 158, 11, 0.09);\npadding: 8px 10px 10px;\ndisplay: flex;\nflex-direction: column;\ngap: 6px;\n}\n.rl-hf-bm-pad {\nflex: 1;\nborder-radius: 8px;\nborder: 1px solid rgba(34, 197, 94, 0.5);\nbackground: rgba(34, 197, 94, 0.11);\npadding: 8px;\ndisplay: flex;\nflex-direction: column;\njustify-content: space-between;\ngap: 6px;\n}\n.rl-hf-bm-cap {\nfont-family: var(--rl-font-mono);\nfont-size: 9px;\nfont-weight: 700;\nletter-spacing: 0.06em;\n}\n.rl-hf-bm-cap.is-amber { color: #fbbf24; }\n.rl-hf-bm-cap.is-emerald { color: #4ade80; }\n.rl-hf-bm-grid {\ndisplay: grid;\ngrid-template-columns: 1fr auto 1fr;\nalign-items: center;\njustify-items: center;\ngap: 5px;\n}\n.rl-hf-bm-val {\nmin-width: 34px;\npadding: 3px 6px;\nborder-radius: 5px;\nbackground: #10131a;\nborder: 1px solid rgba(255, 255, 255, 0.14);\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\nfont-variant-numeric: tabular-nums;\ncolor: #f3f5f8;\ntext-align: center;\n}\n.rl-hf-bm-val.is-active {\nborder-color: #f02e3f;\nbox-shadow: 0 0 0 2px rgba(225, 29, 46, 0.35);\ncolor: #ffffff;\n}\n.rl-hf-bm-core {\npadding: 5px 8px;\nborder-radius: 5px;\nbackground: #0d1016;\nborder: 1px solid rgba(56, 189, 248, 0.35);\nfont-family: var(--rl-font-mono);\nfont-size: 10.5px;\nfont-weight: 600;\nfont-variant-numeric: tabular-nums;\ncolor: #38bdf8;\n}\n.rl-hf-ratio-pill {\npadding: 2px 6px;\nborder-radius: 5px;\nfont-family: var(--rl-font-mono);\nfont-size: 9.5px;\nfont-weight: 700;\n}\n.rl-hf-ratio-pill.is-fail {\nbackground: rgba(239, 68, 68, 0.16);\ncolor: #f87171;\nborder: 1px solid rgba(239, 68, 68, 0.35);\n}\n.rl-hf-ratio-pill.is-pass {\nbackground: rgba(34, 197, 94, 0.16);\ncolor: #4ade80;\nborder: 1px solid rgba(34, 197, 94, 0.35);\n}\n.rl-hf-a11y-card {\nflex: 1;\nborder-radius: 9px;\nbackground: #ffffff;\npadding: 14px;\ndisplay: flex;\nflex-direction: column;\njustify-content: space-between;\ngap: 14px;\n}\n.rl-hf-a11y-sample {\nfont-family: var(--rl-font-display);\nfont-size: 16px;\nfont-weight: 700;\nletter-spacing: -0.02em;\n}\n.rl-hf-a11y-row {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 8px;\npadding-top: 10px;\nborder-top: 1px solid rgba(20, 22, 27, 0.1);\n}\n.rl-hf-a11y-meta {\nfont-family: var(--rl-font-mono);\nfont-size: 10px;\ncolor: #6b7280;\n}\n.rl-hf-fix-btn {\npadding: 4px 10px;\nborder-radius: 6px;\nbackground: #e11d2e;\ncolor: #ffffff;\nfont-size: 11px;\nfont-weight: 600;\ntransition: background 180ms ease;\n}\n.rl-hf-fix-btn.is-done {\nbackground: #15803d;\n}\n.rl-hf-mini-tag {\npadding: 2px 6px;\nborder-radius: 5px;\nbackground: rgba(255, 255, 255, 0.08);\ncolor: #cbd5e1;\nfont-size: 9.5px;\n}\n.rl-hf-draw-stage {\nposition: relative;\nflex: 1;\nmin-height: 146px;\nborder-radius: 9px;\nbackground: #0b0e14;\nborder: 1px solid rgba(255, 255, 255, 0.08);\noverflow: hidden;\n}\n#rl-root .rl-hf-draw-svg {\nposition: absolute;\ninset: 0;\nwidth: 100%;\nheight: 100%;\ndisplay: block;\n}\n.rl-hf-draw-guide {\nfill: none;\nstroke: #94a3b8;\nstroke-width: 1.2;\nstroke-dasharray: 4 4;\n}\n.rl-hf-draw-curve {\nfill: none;\nstroke: #e11d2e;\nstroke-width: 3.2;\nstroke-linecap: round;\n}\n.rl-hf-draw-head {\nfill: #e11d2e;\n}\n.rl-hf-handle {\nfill: #ffffff;\nstroke: #e11d2e;\nstroke-width: 2;\n}\n.rl-hf-handle.is-mid {\nfill: #fbbf24;\nstroke: #11141c;\n}\n.rl-hf-canvas-text {\nposition: absolute;\nleft: 16px;\ntop: 16px;\nfont-family: var(--rl-font-display);\nfont-size: 13px;\nfont-weight: 700;\ncolor: #ffffff;\nbackground: rgba(225, 29, 46, 0.16);\nborder: 1px dashed rgba(225, 29, 46, 0.7);\nborder-radius: 6px;\npadding: 3px 7px;\npointer-events: none;\n}\n.rl-hf-dock-stage {\nposition: relative;\noverflow: hidden;\nbackground:\nradial-gradient(rgba(255, 255, 255, 0.08) 1px, transparent 0),\n#0e1118;\nbackground-size: 14px 14px;\n}\n.rl-hf-dock-ghost {\nposition: absolute;\nleft: 108px;\ntop: 34px;\nwidth: 132px;\nheight: 30px;\nborder-radius: 10px;\nborder: 1.5px dashed rgba(240, 46, 63, 0.85);\nbackground: rgba(225, 29, 46, 0.14);\nbackdrop-filter: blur(6px);\ndisplay: grid;\nplace-items: center;\nopacity: 0;\n}\n.rl-hf-ghost-label {\nfont-family: var(--rl-font-mono);\nfont-size: 8.5px;\nfont-weight: 700;\nletter-spacing: 0.08em;\ncolor: #ff7a86;\n}\n.rl-hf-tether {\nposition: absolute;\nleft: 118px;\ntop: 64px;\nwidth: 2px;\nheight: 76px;\nborder-left: 1.5px dashed rgba(240, 46, 63, 0.7);\ntransform: rotate(22deg);\ntransform-origin: top left;\nopacity: 0;\n}\n.rl-hf-mini-dock {\nposition: absolute;\nleft: 0;\ntop: 0;\nwidth: 132px;\nheight: 30px;\nborder-radius: 10px;\nbackground: rgba(24, 28, 38, 0.96);\nborder: 1px solid rgba(255, 255, 255, 0.18);\nbox-shadow: 0 12px 26px rgba(0, 0, 0, 0.55);\npadding: 0 8px;\ndisplay: flex;\nalign-items: center;\ngap: 6px;\n}\n.rl-hf-mini-dock.is-dragging {\nborder-color: rgba(240, 46, 63, 0.85);\nbox-shadow: 0 16px 32px rgba(0, 0, 0, 0.65), 0 0 0 2px rgba(225, 29, 46, 0.25);\n}\n.rl-hf-dock-brand {\nwidth: 14px;\nheight: 14px;\nborder-radius: 4px;\nbackground: #e11d2e;\n}\n.rl-hf-dock-pill {\nflex: 1;\nheight: 12px;\nborder-radius: 4px;\nbackground: rgba(255, 255, 255, 0.1);\n}\n.rl-hf-dock-pill.is-on {\nbackground: rgba(225, 29, 46, 0.45);\n}\n.rl-hf-json-body {\nmargin: 0;\nflex: 1;\nborder-radius: 8px;\nbackground: #0b0e14;\nborder: 1px solid rgba(255, 255, 255, 0.08);\npadding: 10px 11px;\nfont-family: var(--rl-font-mono);\nfont-size: 10.5px;\nline-height: 1.65;\ncolor: #cbd5e1;\noverflow: hidden;\nwhite-space: pre-wrap;\n}\n.rl-tour-transport {\ndisplay: flex;\nalign-items: center;\ngap: 10px;\npadding: 8px 12px;\nbackground: #12151d;\nborder-top: 1px solid rgba(255, 255, 255, 0.08);\n}\n.rl-tour-play-btn {\npadding: 3px 9px;\nborder-radius: 6px;\nborder: 1px solid rgba(255, 255, 255, 0.14);\nbackground: rgba(255, 255, 255, 0.06);\ncolor: #f3f5f8;\nfont-family: var(--rl-font-mono);\nfont-size: 10.5px;\nfont-weight: 600;\ncursor: pointer;\nflex: none;\n}\n.rl-tour-play-btn:hover {\nbackground: rgba(255, 255, 255, 0.14);\n}\n.rl-tour-scrub-track {\nflex: 1;\nheight: 6px;\nborder-radius: 999px;\nbackground: rgba(255, 255, 255, 0.12);\noverflow: hidden;\ncursor: pointer;\n}\n.rl-tour-scrub-fill {\nheight: 100%;\nwidth: 0%;\nbackground: linear-gradient(90deg, #e11d2e, #ff5c6c);\nborder-radius: 999px;\n}\n.rl-tour-tabs {\ndisplay: grid;\ngrid-template-columns: repeat(4, minmax(0, 1fr));\ngap: 6px;\n}\n.rl-tour-tab {\npadding: 7px 8px;\nborder-radius: 8px;\nborder: 1px solid var(--rl-border);\nbackground: var(--rl-surface);\ncolor: var(--rl-text-dim);\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\nfont-weight: 600;\ncursor: pointer;\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\ntransition: border-color 140ms ease, background 140ms ease, color 140ms ease;\n}\n.rl-tour-tab:hover {\ncolor: var(--rl-text);\nborder-color: var(--rl-border-strong);\n}\n.rl-tour-tab.is-active {\nbackground: var(--rl-ink-soft);\nborder-color: var(--rl-ink);\ncolor: var(--rl-ink);\n}\n.rl-tour-copy {\ndisplay: flex;\nflex-direction: column;\ngap: 5px;\n}\n.rl-tour-title {\nfont-family: var(--rl-font-display);\nfont-size: 18.5px;\nfont-weight: 700;\nletter-spacing: -0.02em;\ncolor: var(--rl-text);\n}\n.rl-tour-desc {\nfont-size: 13px;\ncolor: var(--rl-text-dim);\nline-height: 1.52;\n}\n.rl-tour-footer {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\nflex-wrap: wrap;\ngap: 8px;\npadding-top: 6px;\nborder-top: 1px solid var(--rl-border);\n}\n.rl-tour-footer-left,\n.rl-tour-footer-right {\ndisplay: flex;\nalign-items: center;\ngap: 6px;\n}\n.rl-tour-try-btn {\nborder-color: var(--rl-border-strong);\n}\n@media (max-width: 680px) {\n.rl-tour-backdrop {\npadding: 12px;\n}\n.rl-tour-card {\npadding: 14px;\ngap: 10px;\n}\n.rl-hf-scene {\nheight: auto;\nmin-height: 204px;\n}\n.rl-hf-scene-pin {\nheight: 220px;\n}\n.rl-hf-mock-card {\nleft: 10px;\ntop: 12px;\nwidth: 196px;\npadding: 10px;\n}\n.rl-hf-popover {\nright: 10px;\ntop: 58px;\nwidth: 178px;\npadding: 8px;\n}\n.rl-hf-scene-style,\n.rl-hf-scene-audit,\n.rl-hf-scene-handoff {\ngrid-template-columns: 1fr;\npadding: 10px;\ngap: 8px;\n}\n.rl-hf-draw-stage {\nmin-height: 112px;\n}\n.rl-hf-style-left .rl-hf-diff-card,\n.rl-hf-dock-stage {\ndisplay: none;\n}\n.rl-tour-tabs {\ngrid-template-columns: repeat(2, minmax(0, 1fr));\n}\n}\n.rl-toast-stack {\nposition: fixed;\ntop: 18px;\nleft: 50%;\ntransform: translateX(-50%);\nz-index: 85;\npointer-events: none;\ndisplay: flex;\nflex-direction: column;\nalign-items: center;\ngap: 8px;\n}\n.rl-toast {\npointer-events: auto;\ndisplay: flex;\nalign-items: center;\ngap: 10px;\npadding: 9px 13px;\nborder-radius: 10px;\nbackground: var(--rl-bg-solid);\nborder: 1px solid var(--rl-border-strong);\nbox-shadow: var(--rl-shadow-island);\nfont-size: 12.5px;\ncolor: var(--rl-text);\nanimation: rl-enter-up 180ms var(--rl-ease);\n}\n.rl-toast-action {\npadding: 3px 8px;\nborder-radius: 6px;\nbackground: var(--rl-ink);\ncolor: var(--rl-ink-fg);\nfont-size: 11.5px;\nfont-weight: 600;\n}\n.rl-diff-layer {\nposition: fixed;\ninset: 0;\npointer-events: none;\nz-index: 60;\n}\n.rl-diff-stage {\nposition: fixed;\ntop: 0;\nleft: 0;\npointer-events: auto;\nborder-radius: 10px;\noverflow: hidden;\nborder: 1.5px solid var(--rl-ink);\nbox-shadow: 0 0 0 3px var(--rl-ink-soft), 0 18px 46px rgba(0, 0, 0, 0.38);\nuser-select: none;\ntouch-action: none;\nwill-change: transform;\ncontain: layout style;\n}\n.rl-diff-stage[data-diff-mode=\"split\"] {\ncursor: ew-resize;\n}\n.rl-diff-stage.is-scrubbing {\nbox-shadow: 0 0 0 4px var(--rl-ink-soft), 0 22px 52px rgba(0, 0, 0, 0.45);\n}\n.rl-diff-before-img,\n.rl-diff-canvas {\nposition: absolute;\ninset: 0;\nwidth: 100%;\nheight: 100%;\ndisplay: block;\nobject-fit: fill;\npointer-events: none;\nuser-select: none;\nwill-change: clip-path, opacity;\n}\n.rl-diff-el-box {\nposition: absolute;\ntop: 0;\nleft: 0;\npointer-events: none;\nborder: 1px dashed rgba(225, 29, 46, 0.52);\nborder-radius: 4px;\n}\n.rl-diff-divider {\nposition: absolute;\ntop: 0;\nbottom: 0;\nleft: 0;\nwidth: 2px;\nmargin-left: -1px;\nbackground: var(--rl-ink);\nbox-shadow: 0 0 0 1px rgba(255, 255, 255, 0.65), 0 0 14px rgba(225, 29, 46, 0.65);\npointer-events: none;\nwill-change: transform;\n}\n.rl-diff-handle {\nposition: absolute;\ntop: 50%;\nleft: 50%;\ntransform: translate(-50%, -50%);\nwidth: 30px;\nheight: 30px;\nborder-radius: 999px;\nbackground: var(--rl-ink);\ncolor: var(--rl-ink-fg);\nborder: 2px solid #ffffff;\nbox-shadow: 0 6px 18px rgba(0, 0, 0, 0.4);\ndisplay: grid;\nplace-items: center;\n}\n.rl-diff-corner {\nposition: absolute;\ntop: 5px;\npadding: 1.5px 6px;\nborder-radius: 5px;\nfont-family: var(--rl-font-mono);\nfont-size: 9px;\nfont-weight: 700;\nletter-spacing: 0.05em;\ntext-transform: uppercase;\npointer-events: none;\ntransition: opacity 110ms var(--rl-ease);\n}\n.rl-diff-corner.is-before {\nleft: 6px;\nbackground: rgba(16, 18, 24, 0.86);\ncolor: #ffffff;\nborder: 1px solid rgba(255, 255, 255, 0.16);\n}\n.rl-diff-corner.is-after {\nright: 6px;\nbackground: rgba(225, 29, 46, 0.9);\ncolor: #ffffff;\nborder: 1px solid rgba(255, 255, 255, 0.2);\n}\n.rl-diff-hud {\nposition: fixed;\ntop: 0;\nleft: 0;\npointer-events: auto;\ndisplay: flex;\nalign-items: center;\ngap: 8px;\nmax-width: calc(100vw - 24px);\npadding: 5px 8px 5px 11px;\nborder-radius: 12px;\nbackground: var(--rl-bg-solid);\nborder: 1px solid var(--rl-border-strong);\nbox-shadow: var(--rl-shadow-island);\ncolor: var(--rl-text);\nwill-change: transform;\n}\n.rl-diff-meta {\ndisplay: flex;\nalign-items: center;\ngap: 6px;\nmin-width: 0;\n}\n.rl-diff-title {\nmax-width: 165px;\nfont-family: var(--rl-font-mono);\nfont-size: 11.5px;\nfont-weight: 600;\ncolor: var(--rl-text);\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\n}\n.rl-diff-size-delta {\nflex-shrink: 0;\npadding: 1px 5px;\nborder-radius: 5px;\nfont-family: var(--rl-font-mono);\nfont-size: 10px;\nfont-variant-numeric: tabular-nums;\nbackground: rgba(245, 158, 11, 0.14);\ncolor: var(--rl-amber);\nborder: 1px solid rgba(245, 158, 11, 0.32);\n}\n.rl-diff-delta {\nflex-shrink: 0;\nfont-family: var(--rl-font-mono);\nfont-size: 10.5px;\nfont-weight: 600;\nfont-variant-numeric: tabular-nums;\npadding: 1px 6px;\nborder-radius: 5px;\ndisplay: none;\n}\n.rl-diff-delta[data-state=\"loading\"] {\ndisplay: inline-block;\ncolor: var(--rl-text-dim);\nbackground: var(--rl-recessed);\n}\n.rl-diff-delta[data-state=\"match\"] {\ndisplay: inline-block;\ncolor: var(--rl-emerald);\nbackground: rgba(16, 185, 129, 0.14);\n}\n.rl-diff-delta[data-state=\"changed\"] {\ndisplay: inline-block;\ncolor: var(--rl-amber);\nbackground: rgba(245, 158, 11, 0.14);\n}\n.rl-diff-controls {\ndisplay: flex;\nalign-items: center;\ngap: 6px;\nflex-shrink: 0;\n}\n.rl-diff-readout {\nmin-width: 38px;\ntext-align: right;\nfont-family: var(--rl-font-mono);\nfont-size: 11.5px;\nfont-weight: 600;\nfont-variant-numeric: tabular-nums;\ncolor: var(--rl-text);\n}\n.rl-diff-range {\nwidth: 82px;\nheight: 4px;\naccent-color: var(--rl-ink);\ncursor: pointer;\n}\n.rl-diff-actions {\ndisplay: flex;\nalign-items: center;\ngap: 5px;\npadding-left: 6px;\nborder-left: 1px solid var(--rl-border);\nflex-shrink: 0;\n}\n.rl-diff-accept {\nbackground: rgba(16, 185, 129, 0.16);\nborder-color: rgba(16, 185, 129, 0.38);\ncolor: var(--rl-emerald);\n}\n.rl-diff-accept:hover {\nbackground: rgba(16, 185, 129, 0.25);\nborder-color: var(--rl-emerald);\n}\n.rl-diff-hud .rl-btn.is-active {\nbackground: var(--rl-ink-soft);\nborder-color: var(--rl-ink);\ncolor: var(--rl-ink);\n}\n.rl-baseline-card {\ndisplay: flex;\ngap: 9px;\nalign-items: center;\n}\n.rl-baseline-thumb {\nwidth: 56px;\nheight: 40px;\nborder-radius: 6px;\nobject-fit: cover;\nborder: 1px solid var(--rl-border);\nbackground: var(--rl-recessed);\nflex-shrink: 0;\n}\n.rl-baseline-info {\nmin-width: 0;\nflex: 1;\ndisplay: flex;\nflex-direction: column;\ngap: 2px;\n}\n.rl-tool-btn.has-diff-ready {\nborder-color: rgba(245, 158, 11, 0.45);\n}\n.rl-tool-btn.has-diff-ready .rl-count.is-diff {\nbackground: var(--rl-amber);\ncolor: #111318;\n}\n@keyframes rl-rec-pulse {\n0%, 100% {\nopacity: 1;\ntransform: scale(1);\nbox-shadow: 0 0 0 0 rgba(225, 29, 46, 0.65);\n}\n50% {\nopacity: 0.72;\ntransform: scale(0.92);\nbox-shadow: 0 0 0 5px rgba(225, 29, 46, 0);\n}\n}\n.rl-card.is-wide {\nwidth: 396px;\n}\n.rl-rec-dot {\nwidth: 8px;\nheight: 8px;\nborder-radius: 50%;\nbackground: #ff2b43;\nflex-shrink: 0;\nanimation: rl-rec-pulse 1.1s ease-in-out infinite;\n}\n.rl-tool-btn.rl-rec-btn.is-recording {\nbackground: rgba(225, 29, 46, 0.22);\nborder-color: rgba(225, 29, 46, 0.62);\ncolor: #ffffff;\nfont-variant-numeric: tabular-nums;\n}\n#rl-root[data-theme=\"light\"] .rl-tool-btn.rl-rec-btn.is-recording {\nbackground: rgba(200, 20, 36, 0.14);\ncolor: var(--rl-ink);\n}\n.rl-ribbon.rl-repro-hud {\nflex-direction: column;\nalign-items: stretch;\ngap: 0;\npadding: 0;\noverflow: hidden;\nmax-width: min(96vw, 720px);\nbackground: var(--rl-bg-solid);\nborder-color: rgba(225, 29, 46, 0.5);\n}\n.rl-repro-hud-row {\ndisplay: flex;\nalign-items: center;\ngap: 8px;\npadding: 7px 10px;\nflex-wrap: nowrap;\n}\n.rl-repro-hud .rl-ribbon-action {\ndisplay: inline-flex;\nalign-items: center;\njustify-content: center;\ngap: 5px;\nheight: 24px;\nmargin-left: 0;\npadding: 0 9px;\nwhite-space: nowrap;\nflex-shrink: 0;\n}\n.rl-rec-indicator {\ndisplay: inline-flex;\nalign-items: center;\ngap: 5px;\nfont-family: var(--rl-font-mono);\nfont-size: 10.5px;\nfont-weight: 700;\nletter-spacing: 0.06em;\ncolor: #ff4d61;\n}\n#rl-root[data-theme=\"light\"] .rl-rec-indicator {\ncolor: var(--rl-ink);\n}\n.rl-repro-timer {\nfont-size: 11.5px;\nfont-weight: 600;\nfont-variant-numeric: tabular-nums;\ncolor: var(--rl-text);\nwhite-space: nowrap;\n}\n.rl-repro-presets {\ndisplay: inline-flex;\nalign-items: center;\ngap: 2px;\npadding: 2px;\nborder-radius: 7px;\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border);\n}\n.rl-repro-preset {\nheight: 20px;\npadding: 0 6px;\nborder-radius: 5px;\nfont-family: var(--rl-font-mono);\nfont-size: 10.5px;\nfont-weight: 600;\ncolor: var(--rl-text-dim);\ntransition: background 120ms var(--rl-ease), color 120ms var(--rl-ease);\n}\n.rl-repro-preset:hover {\ncolor: var(--rl-text);\n}\n.rl-repro-preset.is-active {\nbackground: var(--rl-ink);\ncolor: #ffffff;\n}\n.rl-repro-live-counts {\ndisplay: inline-flex;\nalign-items: center;\ngap: 5px;\nfont-size: 11px;\ncolor: var(--rl-text-dim);\nwhite-space: nowrap;\n}\n.rl-repro-live-counts .is-danger {\ncolor: var(--rl-danger);\nfont-weight: 600;\n}\n.rl-ribbon-action.is-clip-on {\nbackground: rgba(16, 185, 129, 0.16);\nborder-color: rgba(16, 185, 129, 0.42);\ncolor: var(--rl-emerald);\n}\n.rl-repro-progress-track {\nheight: 3px;\nwidth: 100%;\nbackground: var(--rl-recessed);\n}\n.rl-repro-progress-fill {\nheight: 100%;\nbackground: var(--rl-ink);\ntransition: width 80ms linear;\n}\n.rl-repro-card {\ndisplay: flex;\nflex-direction: column;\ngap: 8px;\npadding: 10px 11px;\nborder-radius: 10px;\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border);\nflex-shrink: 0;\n}\n.rl-repro-head {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 8px;\n}\n.rl-repro-title-row {\ndisplay: inline-flex;\nalign-items: center;\ngap: 7px;\nmin-width: 0;\n}\n.rl-repro-badge {\ndisplay: inline-flex;\nalign-items: center;\ngap: 5px;\nheight: 22px;\npadding: 0 8px;\nborder-radius: 6px;\nbackground: var(--rl-ink-soft);\nborder: 1px solid rgba(225, 29, 46, 0.35);\ncolor: var(--rl-ink);\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\nfont-weight: 700;\nfont-variant-numeric: tabular-nums;\n}\n.rl-repro-mode {\nfont-size: 11.5px;\nfont-weight: 600;\ncolor: var(--rl-text);\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\n}\n.rl-repro-head-actions {\ndisplay: inline-flex;\nalign-items: center;\ngap: 2px;\n}\n.rl-repro-stats {\ndisplay: flex;\nflex-wrap: wrap;\ngap: 5px;\n}\n.rl-repro-stat {\npadding: 2px 7px;\nborder-radius: 6px;\nbackground: var(--rl-surface);\nborder: 1px solid var(--rl-border);\nfont-family: var(--rl-font-mono);\nfont-size: 10.5px;\ncolor: var(--rl-text-dim);\nfont-variant-numeric: tabular-nums;\n}\n.rl-repro-stat.is-danger {\nbackground: rgba(244, 63, 94, 0.14);\nborder-color: rgba(244, 63, 94, 0.35);\ncolor: var(--rl-danger);\nfont-weight: 600;\n}\n.rl-repro-media {\ndisplay: flex;\nflex-direction: column;\ngap: 4px;\n}\n.rl-repro-video {\nwidth: 100%;\nmax-height: 170px;\nborder-radius: 8px;\nborder: 1px solid var(--rl-border);\nbackground: #0a0c10;\ndisplay: block;\n}\n.rl-repro-media-meta {\nfont-family: var(--rl-font-mono);\nfont-size: 10px;\ncolor: var(--rl-text-muted);\ntext-align: right;\n}\n.rl-repro-filmstrip-wrap {\ndisplay: flex;\nflex-direction: column;\ngap: 6px;\n}\n.rl-repro-stage-inner {\nposition: relative;\nborder-radius: 8px;\noverflow: hidden;\nborder: 1px solid var(--rl-border);\nbackground: #0a0c10;\n}\n.rl-repro-stage-inner img {\nwidth: 100%;\nmax-height: 124px;\nobject-fit: cover;\ndisplay: block;\n}\n.rl-repro-card.is-compact .rl-repro-stage-inner img {\nmax-height: 92px;\n}\n.rl-repro-stage-tag {\nposition: absolute;\nleft: 6px;\nbottom: 6px;\npadding: 2px 6px;\nborder-radius: 5px;\nbackground: rgba(11, 13, 18, 0.82);\ncolor: #f4f6fb;\nfont-family: var(--rl-font-mono);\nfont-size: 10px;\nfont-weight: 600;\n}\n.rl-repro-filmstrip {\ndisplay: flex;\ngap: 5px;\noverflow-x: auto;\npadding-bottom: 2px;\n}\n.rl-repro-thumb {\nposition: relative;\nflex: 0 0 64px;\nheight: 40px;\nborder-radius: 6px;\noverflow: hidden;\nborder: 1.5px solid var(--rl-border);\nbackground: #0b0d12;\npadding: 0;\ncursor: pointer;\ntransition: border-color 120ms var(--rl-ease), transform 120ms var(--rl-ease);\n}\n.rl-repro-thumb:hover {\nborder-color: var(--rl-border-strong);\n}\n.rl-repro-thumb.is-active {\nborder-color: var(--rl-ink);\n}\n.rl-repro-thumb img {\nwidth: 100%;\nheight: 100%;\nobject-fit: cover;\ndisplay: block;\n}\n.rl-repro-thumb-ts {\nposition: absolute;\nright: 2px;\nbottom: 2px;\npadding: 0 3px;\nborder-radius: 3px;\nbackground: rgba(11, 13, 18, 0.8);\ncolor: #ffffff;\nfont-family: var(--rl-font-mono);\nfont-size: 8.5px;\nline-height: 1.3;\n}\n.rl-repro-anomalies {\ndisplay: flex;\nflex-direction: column;\ngap: 4px;\npadding: 8px 9px;\nborder-radius: 8px;\nbackground: rgba(244, 63, 94, 0.1);\nborder: 1px solid rgba(244, 63, 94, 0.28);\n}\n#rl-root[data-theme=\"light\"] .rl-repro-anomalies {\nbackground: rgba(200, 20, 36, 0.06);\nborder-color: rgba(200, 20, 36, 0.22);\n}\n.rl-repro-anomalies-title {\nfont-family: var(--rl-font-mono);\nfont-size: 10px;\nfont-weight: 700;\ntext-transform: uppercase;\nletter-spacing: 0.05em;\ncolor: var(--rl-danger);\n}\n.rl-repro-anomaly-item {\nfont-size: 11.5px;\nline-height: 1.35;\ncolor: var(--rl-text);\n}\n.rl-repro-timeline-wrap {\ndisplay: flex;\nflex-direction: column;\ngap: 6px;\n}\n.rl-repro-filters {\ndisplay: flex;\ngap: 4px;\n}\n.rl-repro-filter {\nheight: 23px;\npadding: 0 8px;\nborder-radius: 6px;\nbackground: var(--rl-surface);\nborder: 1px solid var(--rl-border);\nfont-size: 11px;\nfont-weight: 600;\ncolor: var(--rl-text-dim);\ntransition: background 120ms var(--rl-ease), color 120ms var(--rl-ease), border-color 120ms var(--rl-ease);\n}\n.rl-repro-filter:hover {\ncolor: var(--rl-text);\n}\n.rl-repro-filter.is-active {\nbackground: var(--rl-surface-hover);\nborder-color: var(--rl-border-strong);\ncolor: var(--rl-text);\n}\n.rl-repro-list {\nmax-height: 168px;\noverflow-y: auto;\ndisplay: flex;\nflex-direction: column;\ngap: 3px;\npadding-right: 2px;\n}\n.rl-repro-card.is-compact .rl-repro-list {\nmax-height: 128px;\n}\n.rl-repro-list::-webkit-scrollbar {\nwidth: 5px;\n}\n.rl-repro-list::-webkit-scrollbar-thumb {\nbackground: var(--rl-border-strong);\nborder-radius: 5px;\n}\n.rl-repro-empty {\nfont-size: 11.5px;\ncolor: var(--rl-text-muted);\npadding: 6px 2px;\n}\n.rl-repro-ev {\ndisplay: grid;\ngrid-template-columns: 44px auto minmax(0, 1fr);\nalign-items: baseline;\ngap: 6px;\npadding: 4px 6px;\nborder-radius: 6px;\nbackground: var(--rl-surface);\nborder: 1px solid transparent;\nfont-size: 11px;\nline-height: 1.35;\n}\n.rl-repro-ev:hover {\nborder-color: var(--rl-border-strong);\n}\n.rl-repro-ev.is-error,\n.rl-repro-ev.is-net-fail {\nbackground: rgba(244, 63, 94, 0.1);\nborder-color: rgba(244, 63, 94, 0.25);\n}\n.rl-repro-ev.is-warn {\nbackground: rgba(245, 158, 11, 0.1);\nborder-color: rgba(245, 158, 11, 0.24);\n}\n.rl-repro-ts {\nfont-family: var(--rl-font-mono);\nfont-size: 10px;\ncolor: var(--rl-text-muted);\nfont-variant-numeric: tabular-nums;\n}\n.rl-repro-kind {\nfont-family: var(--rl-font-mono);\nfont-size: 9.5px;\nfont-weight: 700;\npadding: 1px 4px;\nborder-radius: 4px;\nbackground: var(--rl-recessed);\ncolor: var(--rl-text-dim);\nwhite-space: nowrap;\n}\n.rl-repro-kind.is-error,\n.rl-repro-kind.is-net-fail {\nbackground: rgba(244, 63, 94, 0.2);\ncolor: var(--rl-danger);\n}\n.rl-repro-kind.is-warn {\nbackground: rgba(245, 158, 11, 0.2);\ncolor: var(--rl-amber);\n}\n.rl-repro-kind.is-action {\nbackground: rgba(56, 189, 248, 0.16);\ncolor: var(--rl-sky);\n}\n.rl-repro-kind.is-dom {\nbackground: rgba(168, 85, 247, 0.16);\ncolor: #c084fc;\n}\n#rl-root[data-theme=\"light\"] .rl-repro-kind.is-dom {\ncolor: #7e22ce;\n}\n.rl-repro-msg {\ncolor: var(--rl-text);\noverflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;\n}\n.rl-repro-ledger-tag {\ndisplay: inline-flex;\nalign-items: center;\ngap: 5px;\nalign-self: flex-start;\npadding: 2px 7px;\nborder-radius: 6px;\nbackground: var(--rl-surface);\nborder: 1px solid var(--rl-border);\nfont-family: var(--rl-font-mono);\nfont-size: 10.5px;\ncolor: var(--rl-text-dim);\nfont-variant-numeric: tabular-nums;\n}\n.rl-repro-ledger-tag.has-issues {\nbackground: rgba(244, 63, 94, 0.12);\nborder-color: rgba(244, 63, 94, 0.3);\ncolor: var(--rl-danger);\n}\n.rl-pin.has-repro::after {\ncontent: \"\";\nposition: absolute;\ntop: -1px;\nright: -1px;\nwidth: 8px;\nheight: 8px;\nborder-radius: 50%;\nbackground: #ff2b43;\nborder: 1.5px solid #ffffff;\nbox-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);\n}\n.rl-pin-preview-repro {\nmargin-top: 4px;\npadding-top: 4px;\nborder-top: 1px solid var(--rl-border);\nfont-family: var(--rl-font-mono);\nfont-size: 10px;\ncolor: var(--rl-ink);\nfont-weight: 600;\n}\n.rl-tool-btn.has-ref-active {\nborder-color: rgba(56, 189, 248, 0.45);\n}\n.rl-ref-panel {\nwidth: min(340px, calc(100vw - 24px));\nz-index: 66;\n}\n.rl-ref-body {\ndisplay: flex;\nflex-direction: column;\ngap: 10px;\n}\n.rl-ref-dropzone {\nwidth: 100%;\npadding: 20px 14px;\nborder-radius: 10px;\nborder: 1.5px dashed var(--rl-border-strong);\nbackground: var(--rl-recessed);\ncolor: var(--rl-text);\ndisplay: flex;\nflex-direction: column;\nalign-items: center;\ntext-align: center;\ngap: 6px;\ncursor: pointer;\ntransition: border-color 140ms var(--rl-ease), background 140ms var(--rl-ease);\n}\n.rl-ref-dropzone:hover {\nborder-color: var(--rl-ink);\nbackground: var(--rl-surface);\n}\n.rl-ref-drop-icon {\nwidth: 36px;\nheight: 36px;\nborder-radius: 10px;\nbackground: var(--rl-ink-soft);\ncolor: var(--rl-ink);\ndisplay: grid;\nplace-items: center;\n}\n.rl-ref-dropzone strong {\nfont-size: 12.5px;\nfont-weight: 600;\ncolor: var(--rl-text);\n}\n.rl-ref-drop-hint {\nfont-size: 11px;\ncolor: var(--rl-text-muted);\nline-height: 1.4;\n}\n.rl-ref-samples {\ndisplay: flex;\nflex-direction: column;\ngap: 6px;\npadding-top: 4px;\nborder-top: 1px solid var(--rl-border);\n}\n.rl-ref-samples-label {\nfont-size: 11px;\nfont-weight: 600;\ncolor: var(--rl-text-dim);\n}\n.rl-ref-samples-list {\ndisplay: flex;\nflex-direction: column;\ngap: 5px;\n}\n.rl-ref-sample-btn {\njustify-content: flex-start;\nwidth: 100%;\n}\n.rl-ref-asset-bar {\ndisplay: flex;\nalign-items: center;\ngap: 9px;\npadding: 7px 8px;\nborder-radius: 9px;\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border);\n}\n.rl-ref-thumb {\nwidth: 44px;\nheight: 32px;\nborder-radius: 6px;\nobject-fit: cover;\nborder: 1px solid var(--rl-border);\nbackground: #0a0c10;\nflex-shrink: 0;\n}\n.rl-ref-asset-info {\nmin-width: 0;\nflex: 1;\ndisplay: flex;\nflex-direction: column;\ngap: 2px;\n}\n.rl-ref-asset-name {\nfont-size: 12px;\nfont-weight: 600;\ncolor: var(--rl-text);\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\n}\n.rl-ref-size-readout {\nfont-size: 10.5px;\ncolor: var(--rl-text-muted);\nfont-variant-numeric: tabular-nums;\n}\n.rl-ref-asset-actions {\ndisplay: inline-flex;\nalign-items: center;\ngap: 2px;\nflex-shrink: 0;\n}\n.rl-ref-primary-row {\ndisplay: grid;\ngrid-template-columns: 1fr;\ngap: 6px;\n}\n.rl-ref-lock-btn,\n.rl-ref-annotate-btn {\nwidth: 100%;\njustify-content: center;\npadding: 0 11px;\nfont-size: 12px;\nwhite-space: nowrap;\n}\n.rl-ref-btn-icon {\ndisplay: inline-flex;\nalign-items: center;\nflex-shrink: 0;\n}\n.rl-ref-lock-btn.is-locked {\nbackground: rgba(16, 185, 129, 0.16);\nborder-color: rgba(16, 185, 129, 0.42);\ncolor: var(--rl-emerald);\n}\n.rl-ref-ctrl {\ndisplay: flex;\nflex-direction: column;\ngap: 5px;\n}\n.rl-ref-ctrl-head {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 6px;\nfont-size: 11.5px;\nfont-weight: 600;\ncolor: var(--rl-text-dim);\n}\n.rl-ref-quick-chips {\ndisplay: inline-flex;\nalign-items: center;\ngap: 3px;\n}\n.rl-ref-mini-btn {\nheight: 20px;\npadding: 0 5px;\nborder-radius: 5px;\nbackground: var(--rl-surface);\nborder: 1px solid var(--rl-border);\nfont-family: var(--rl-font-mono);\nfont-size: 10px;\nfont-weight: 600;\ncolor: var(--rl-text-dim);\ntransition: background 120ms var(--rl-ease), color 120ms var(--rl-ease), border-color 120ms var(--rl-ease);\n}\n.rl-ref-mini-btn:hover {\nbackground: var(--rl-surface-hover);\nborder-color: var(--rl-border-strong);\ncolor: var(--rl-text);\n}\n.rl-ref-val {\nmin-width: 34px;\ntext-align: right;\nfont-size: 11px;\nfont-weight: 600;\ncolor: var(--rl-text);\nfont-variant-numeric: tabular-nums;\n}\n.rl-ref-range {\nwidth: 100%;\naccent-color: var(--rl-ink);\ncursor: pointer;\n}\n.rl-ref-compare-row {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 6px;\n}\n.rl-ref-split-btn.is-active,\n.rl-ref-anchor-btn.is-active {\nbackground: var(--rl-surface-hover);\nborder-color: var(--rl-ink);\ncolor: var(--rl-text);\n}\n.rl-ref-split-row {\ndisplay: flex;\nalign-items: center;\ngap: 8px;\npadding-top: 2px;\n}\n.rl-ref-split-label {\nfont-size: 11px;\ncolor: var(--rl-text-muted);\nwhite-space: nowrap;\n}\n.rl-ref-pos-block {\ndisplay: flex;\nflex-direction: column;\ngap: 6px;\npadding-top: 6px;\nborder-top: 1px solid var(--rl-border);\n}\n.rl-ref-xy-row {\ndisplay: grid;\ngrid-template-columns: 1fr 1fr auto;\ngap: 6px;\nalign-items: center;\n}\n.rl-ref-xy-field {\ndisplay: flex;\nalign-items: center;\ngap: 5px;\nheight: 28px;\npadding: 0 7px;\nborder-radius: 7px;\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border);\nfont-family: var(--rl-font-mono);\nfont-size: 11px;\ncolor: var(--rl-text-muted);\n}\n.rl-ref-num-input {\nwidth: 100%;\nmin-width: 0;\nbackground: transparent;\nborder: 0;\noutline: none;\ncolor: var(--rl-text);\nfont-family: var(--rl-font-mono);\nfont-size: 11.5px;\nfont-variant-numeric: tabular-nums;\n}\n.rl-ref-util-row {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 6px;\n}\n.rl-ref-nudge-hint {\nfont-size: 10.5px;\ncolor: var(--rl-text-muted);\n}\n.rl-ref-drop-overlay {\nposition: fixed;\ninset: 14px;\nz-index: 95;\nborder-radius: 16px;\nborder: 2px dashed var(--rl-ink);\nbackground: rgba(15, 17, 23, 0.72);\nbackdrop-filter: blur(8px);\ndisplay: grid;\nplace-items: center;\npointer-events: none;\n}\n.rl-ref-drop-callout {\ndisplay: inline-flex;\nalign-items: center;\ngap: 10px;\npadding: 12px 18px;\nborder-radius: 12px;\nbackground: var(--rl-bg-solid);\nborder: 1px solid var(--rl-border-strong);\ncolor: var(--rl-text);\nfont-size: 13.5px;\nfont-weight: 600;\nbox-shadow: var(--rl-shadow-card);\n}\n.rl-ref-pin-strip {\ndisplay: flex;\nflex-direction: column;\ngap: 4px;\npadding: 8px 10px;\nborder-radius: 8px;\nbackground: rgba(56, 189, 248, 0.1);\nborder: 1px solid rgba(56, 189, 248, 0.28);\n}\n#rl-root[data-theme=\"light\"] .rl-ref-pin-strip {\nbackground: rgba(3, 105, 161, 0.06);\nborder-color: rgba(3, 105, 161, 0.22);\n}\n.rl-ref-pin-strip-head {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 6px;\n}\n.rl-ref-pin-strip-title {\ndisplay: inline-flex;\nalign-items: center;\ngap: 5px;\nfont-size: 11px;\nfont-weight: 700;\ncolor: var(--rl-sky);\n}\n.rl-ref-pin-strip-meta {\nfont-size: 10.5px;\nline-height: 1.4;\ncolor: var(--rl-text);\nfont-variant-numeric: tabular-nums;\noverflow-wrap: anywhere;\n}\n.rl-ref-ledger-tag {\ndisplay: inline-flex;\nalign-items: center;\ngap: 5px;\nalign-self: flex-start;\nmax-width: 100%;\npadding: 2px 7px;\nborder-radius: 6px;\nbackground: rgba(56, 189, 248, 0.12);\nborder: 1px solid rgba(56, 189, 248, 0.28);\nfont-family: var(--rl-font-mono);\nfont-size: 10.5px;\ncolor: var(--rl-sky);\nfont-variant-numeric: tabular-nums;\n}\n.rl-ref-ledger-tag span {\noverflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;\n}\n.rl-insp-toolbar.is-stacked {\nflex-direction: column;\nalign-items: stretch;\ngap: 6px;\n}\n.rl-insp-toolbar-row {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 6px;\n}\n.rl-state-seg {\nwidth: 100%;\nmin-width: 0;\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 2px;\n}\n.rl-state-seg .rl-seg-btn {\nflex: 1 1 auto;\npadding: 0 5px;\nfont-size: 10.5px;\nfont-family: var(--rl-font-mono);\nwhite-space: nowrap;\n}\n.rl-state-diag {\ndisplay: flex;\nalign-items: center;\nflex-wrap: wrap;\ngap: 5px;\nfont-size: 11px;\ncolor: var(--rl-text-dim);\npadding: 2px 2px 0;\n}\n.rl-state-ok {\ncolor: var(--rl-emerald, #22c55e);\nfont-weight: 600;\n}\n.rl-state-warn {\ncolor: var(--rl-amber, #f59e0b);\nfont-weight: 600;\n}\n.rl-env-quick-bar {\nflex: 1;\nmin-width: 0;\ndisplay: grid;\ngrid-template-columns: repeat(3, minmax(0, 1fr));\ngap: 4px;\n}\n.rl-env-pill-btn {\nheight: 24px;\npadding: 0 7px;\nborder-radius: 6px;\nborder: 1px solid var(--rl-border);\nbackground: var(--rl-surface);\ncolor: var(--rl-text-dim);\nfont-family: var(--rl-font-mono);\nfont-size: 10.5px;\nfont-weight: 600;\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\ntransition: background 120ms var(--rl-ease), color 120ms var(--rl-ease), border-color 120ms var(--rl-ease);\n}\n.rl-env-pill-btn:hover {\nbackground: var(--rl-surface-hover);\ncolor: var(--rl-text);\n}\n.rl-env-pill-btn.is-active {\nbackground: var(--rl-ink-soft);\nborder-color: var(--rl-ink);\ncolor: var(--rl-ink);\n}\n.rl-vp-menu.is-env-studio {\nwidth: min(328px, calc(100vw - 24px));\npadding: 12px;\ngap: 10px;\nmax-height: min(74vh, 520px);\noverflow-y: auto;\n}\n.rl-env-head {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 8px;\n}\n.rl-env-title {\nfont-size: 12.5px;\nfont-weight: 700;\ncolor: var(--rl-text);\nletter-spacing: -0.01em;\n}\n.rl-env-reset-btn {\nheight: 22px;\npadding: 0 8px;\nborder-radius: 6px;\nborder: 1px solid var(--rl-border);\nbackground: var(--rl-surface);\ncolor: var(--rl-text-dim);\nfont-size: 11px;\nfont-weight: 600;\ntransition: background 120ms var(--rl-ease), color 120ms var(--rl-ease);\n}\n.rl-env-reset-btn:hover {\nbackground: var(--rl-ink-soft);\ncolor: var(--rl-ink);\nborder-color: var(--rl-ink);\n}\n.rl-env-group {\ndisplay: flex;\nflex-direction: column;\ngap: 5px;\n}\n.rl-env-label-row {\ndisplay: flex;\nalign-items: baseline;\njustify-content: space-between;\ngap: 8px;\n}\n.rl-env-label {\nfont-size: 11px;\nfont-weight: 600;\ncolor: var(--rl-text-dim);\n}\n.rl-env-meta {\nfont-size: 10px;\ncolor: var(--rl-text-muted);\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\n}\n.rl-env-seg {\ndisplay: grid;\ngrid-template-columns: repeat(3, minmax(0, 1fr));\ngap: 3px;\npadding: 3px;\nborder-radius: 9px;\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border);\n}\n.rl-env-vp-grid {\ndisplay: grid;\ngrid-template-columns: repeat(5, minmax(0, 1fr));\ngap: 3px;\npadding: 3px;\nborder-radius: 9px;\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border);\n}\n.rl-env-seg-btn {\nheight: 26px;\npadding: 0 4px;\nborder-radius: 6px;\nfont-size: 11.5px;\nfont-weight: 600;\ncolor: var(--rl-text-dim);\nwhite-space: nowrap;\nfont-variant-numeric: tabular-nums;\ntransition: background 120ms var(--rl-ease), color 120ms var(--rl-ease);\n}\n.rl-env-seg-btn:hover {\ncolor: var(--rl-text);\nbackground: var(--rl-surface);\n}\n.rl-env-seg-btn.is-active {\nbackground: var(--rl-ink);\ncolor: #ffffff;\n}\n.rl-env-toggle-row {\nwidth: 100%;\npadding: 7px 9px;\nborder-radius: 8px;\nborder: 1px solid var(--rl-border);\nbackground: var(--rl-recessed);\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 8px;\ntext-align: left;\ntransition: background 120ms var(--rl-ease), border-color 120ms var(--rl-ease);\n}\n.rl-env-toggle-row:hover {\nbackground: var(--rl-surface);\n}\n.rl-env-toggle-row.is-active {\nborder-color: var(--rl-ink);\nbackground: var(--rl-ink-soft);\n}\n.rl-env-toggle-copy {\ndisplay: flex;\nflex-direction: column;\ngap: 2px;\nmin-width: 0;\n}\n.rl-env-toggle-title {\nfont-size: 11.5px;\nfont-weight: 600;\ncolor: var(--rl-text);\n}\n.rl-env-toggle-sub {\nfont-size: 10px;\ncolor: var(--rl-text-muted);\noverflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;\n}\n.rl-env-switch {\nflex-shrink: 0;\npadding: 2px 7px;\nborder-radius: 5px;\nfont-family: var(--rl-font-mono);\nfont-size: 10.5px;\nfont-weight: 700;\nbackground: var(--rl-surface);\ncolor: var(--rl-text-dim);\n}\n.rl-env-toggle-row.is-active .rl-env-switch {\nbackground: var(--rl-ink);\ncolor: #ffffff;\n}\n.rl-env-diag {\ndisplay: flex;\nflex-direction: column;\ngap: 6px;\npadding: 8px 9px;\nborder-radius: 8px;\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border);\n}\n.rl-env-diag-head {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 8px;\n}\n.rl-env-diag-status {\nfont-size: 11px;\nfont-weight: 600;\nfont-variant-numeric: tabular-nums;\n}\n.rl-env-diag-status.is-ok {\ncolor: var(--rl-emerald, #22c55e);\n}\n.rl-env-diag-status.is-warn {\ncolor: var(--rl-amber, #f59e0b);\n}\n.rl-env-link-btn {\nfont-size: 11px;\nfont-weight: 600;\ncolor: var(--rl-sky, #38bdf8);\nwhite-space: nowrap;\n}\n.rl-env-link-btn:hover {\ntext-decoration: underline;\n}\n.rl-env-clipped-list {\ndisplay: flex;\nflex-direction: column;\ngap: 3px;\n}\n.rl-env-clipped-item {\nwidth: 100%;\npadding: 4px 7px;\nborder-radius: 6px;\nbackground: var(--rl-surface);\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 6px;\nfont-size: 10.5px;\ncolor: var(--rl-text);\ntransition: background 120ms var(--rl-ease);\n}\n.rl-env-clipped-item:hover {\nbackground: var(--rl-surface-hover);\n}\n.rl-env-clipped-lbl {\noverflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;\n}\n.rl-env-clipped-ov {\nflex-shrink: 0;\ncolor: var(--rl-amber, #f59e0b);\nfont-weight: 600;\nfont-variant-numeric: tabular-nums;\n}\n.rl-sim-pin-strip {\ndisplay: flex;\nflex-direction: column;\ngap: 3px;\npadding: 7px 9px;\nborder-radius: 8px;\nbackground: rgba(245, 158, 11, 0.1);\nborder: 1px solid rgba(245, 158, 11, 0.28);\n}\n#rl-root[data-theme=\"light\"] .rl-sim-pin-strip {\nbackground: rgba(180, 83, 9, 0.06);\nborder-color: rgba(180, 83, 9, 0.24);\n}\n.rl-sim-pin-strip-head {\ndisplay: inline-flex;\nalign-items: center;\ngap: 5px;\nfont-size: 11px;\nfont-weight: 700;\ncolor: var(--rl-amber, #f59e0b);\n}\n.rl-sim-pin-strip-meta {\nfont-size: 10.5px;\nline-height: 1.4;\ncolor: var(--rl-text);\nfont-variant-numeric: tabular-nums;\noverflow-wrap: anywhere;\n}\n.rl-sim-ledger-tag {\ndisplay: inline-flex;\nalign-items: center;\ngap: 5px;\nalign-self: flex-start;\nmax-width: 100%;\npadding: 2px 7px;\nborder-radius: 6px;\nbackground: rgba(245, 158, 11, 0.12);\nborder: 1px solid rgba(245, 158, 11, 0.28);\nfont-family: var(--rl-font-mono);\nfont-size: 10.5px;\ncolor: var(--rl-amber, #f59e0b);\nfont-variant-numeric: tabular-nums;\n}\n.rl-sim-ledger-tag span {\noverflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;\n}\n.rl-dock-wrap[data-tier=\"compact-desktop\"] .rl-dock {\ngap: 4px;\npadding: 5px 7px;\n}\n.rl-dock-wrap[data-tier=\"compact-desktop\"] .rl-tool-btn {\npadding: 0 8px;\ngap: 5px;\nfont-size: 12px;\n}\n.rl-dock-wrap[data-tier=\"compact-desktop\"] .rl-tool-btn.is-icon {\nwidth: 31px;\npadding: 0;\n}\n.rl-dock-wrap[data-tier=\"tablet\"] .rl-dock {\ngap: 4px;\npadding: 5px 7px;\n}\n.rl-dock-wrap[data-tier=\"tablet\"] .rl-seg-track {\ngap: 2px;\npadding: 2px;\n}\n.rl-dock-wrap[data-tier=\"tablet\"] .rl-tool-btn {\nheight: 34px;\npadding: 0 7px;\ngap: 4px;\nfont-size: 12px;\n}\n.rl-dock-wrap[data-tier=\"tablet\"] .rl-tool-btn.is-icon {\nwidth: 34px;\npadding: 0;\n}\n.rl-dock-wrap[data-tier=\"tablet\"] .rl-divider {\nmargin: 0 1px;\nheight: 18px;\n}\n.rl-dock-wrap[data-tier=\"mobile\"] .rl-dock {\ngap: 4px;\npadding: 5px 6px;\n}\n.rl-dock-wrap[data-tier=\"mobile\"] .rl-seg-track {\ngap: 2px;\npadding: 2px;\n}\n.rl-dock-wrap[data-tier=\"mobile\"] .rl-tool-btn {\nheight: 34px;\npadding: 0 7px;\ngap: 4px;\nfont-size: 11.5px;\nflex-shrink: 0;\n}\n.rl-dock-wrap[data-tier=\"mobile\"] .rl-tool-btn.is-icon {\nwidth: 34px;\npadding: 0;\n}\n.rl-dock-wrap[data-tier=\"mobile\"] .rl-tool-btn.has-count {\npadding: 0 7px;\n}\n.rl-dock-wrap[data-tier=\"mobile\"] .rl-brand-mark {\nwidth: 26px;\nheight: 26px;\n}\n.rl-dock-wrap[data-compact-mobile=\"1\"] .rl-dock {\ngap: 2px;\npadding: 4px 4px;\n}\n.rl-dock-wrap[data-compact-mobile=\"1\"] .rl-seg-track {\ngap: 1px;\npadding: 1px;\n}\n.rl-dock-wrap[data-compact-mobile=\"1\"] .rl-tool-btn {\nheight: 30px;\npadding: 0 4px;\ngap: 2px;\n}\n.rl-dock-wrap[data-compact-mobile=\"1\"] .rl-tool-btn.is-icon {\nwidth: 28px;\npadding: 0;\n}\n.rl-dock-wrap[data-compact-mobile=\"1\"] .rl-brand-mark {\nwidth: 22px;\nheight: 22px;\nborder-radius: 7px;\n}\n.rl-dock-wrap[data-compact-mobile=\"1\"] .rl-dock {\nflex-wrap: wrap;\njustify-content: center;\nrow-gap: 2px;\n}\n.rl-tool-dot {\nposition: absolute;\ntop: 4px;\nright: 4px;\nwidth: 6px;\nheight: 6px;\nborder-radius: 999px;\nbackground: var(--rl-ink);\nbox-shadow: 0 0 0 1.5px var(--rl-bg-solid);\npointer-events: none;\n}\n.rl-tool-dot.is-diff {\nbackground: var(--rl-amber, #f59e0b);\n}\n.rl-dock-more-menu {\nposition: fixed;\nz-index: 70;\npointer-events: auto;\npadding: 10px;\nborder-radius: 14px;\nbackground: var(--rl-bg);\nbackdrop-filter: blur(22px) saturate(165%);\nborder: 1px solid var(--rl-border-strong);\nbox-shadow: var(--rl-shadow-card), var(--rl-specular);\ndisplay: flex;\nflex-direction: column;\ngap: 9px;\nmax-height: min(64vh, 420px);\noverflow-y: auto;\nanimation: rl-pop-in 150ms var(--rl-ease);\n}\n.rl-more-head {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 8px;\npadding: 0 2px;\n}\n.rl-more-grid {\ndisplay: grid;\ngrid-template-columns: repeat(2, minmax(0, 1fr));\ngap: 6px;\n}\n.rl-more-tile {\nmin-height: 42px;\npadding: 7px 9px;\nborder-radius: 10px;\nborder: 1px solid var(--rl-border);\nbackground: var(--rl-recessed);\ncolor: var(--rl-text);\ndisplay: flex;\nalign-items: center;\ngap: 8px;\ntext-align: left;\nmin-width: 0;\ntransition: background 130ms var(--rl-ease), border-color 130ms var(--rl-ease), transform 110ms var(--rl-ease);\n}\n.rl-more-tile:hover {\nbackground: var(--rl-surface-hover);\nborder-color: var(--rl-border-strong);\n}\n.rl-more-tile:active {\ntransform: scale(0.98);\n}\n.rl-more-tile.is-active {\nbackground: var(--rl-ink);\nborder-color: transparent;\ncolor: var(--rl-ink-fg);\n}\n.rl-more-tile.is-passive {\nbackground: var(--rl-ink-soft);\nborder-color: var(--rl-ink);\n}\n.rl-more-tile-ico {\nwidth: 24px;\nheight: 24px;\nborder-radius: 7px;\nbackground: var(--rl-surface);\ndisplay: grid;\nplace-items: center;\nflex-shrink: 0;\ncolor: var(--rl-text-dim);\n}\n.rl-more-tile.is-active .rl-more-tile-ico {\nbackground: rgba(255, 255, 255, 0.18);\ncolor: var(--rl-ink-fg);\n}\n.rl-more-tile.is-passive .rl-more-tile-ico {\ncolor: var(--rl-ink);\n}\n.rl-more-tile-copy {\ndisplay: flex;\nflex-direction: column;\ngap: 1px;\nmin-width: 0;\nflex: 1;\n}\n.rl-more-tile-label {\nfont-size: 11.5px;\nfont-weight: 600;\nline-height: 1.2;\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\n}\n.rl-more-tile-sub {\nfont-size: 10px;\ncolor: var(--rl-text-muted);\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\n}\n.rl-more-tile.is-active .rl-more-tile-sub {\ncolor: rgba(255, 255, 255, 0.8);\n}\n.rl-more-tile-badge {\nflex-shrink: 0;\nmin-width: 18px;\nheight: 18px;\npadding: 0 5px;\nborder-radius: 999px;\nbackground: var(--rl-amber, #f59e0b);\ncolor: #14161b;\nfont-size: 10.5px;\nfont-weight: 700;\ndisplay: inline-flex;\nalign-items: center;\njustify-content: center;\n}\n@media (max-width: 680px) {\n.rl-ribbon {\nmax-width: calc(100% - 16px);\ngap: 6px;\npadding: 5px 8px 5px 10px;\nfont-size: 11.5px;\n}\n.rl-ribbon.rl-repro-hud {\nmax-width: calc(100% - 16px);\n}\n.rl-repro-hud-row {\nflex-wrap: wrap;\njustify-content: center;\ngap: 5px;\npadding: 6px 8px;\n}\n.rl-repro-live-counts {\ndisplay: none;\n}\n.rl-tool-btn.rl-rec-btn.is-recording {\nwidth: auto;\npadding: 0 7px;\n}\n.rl-drawer {\ntop: auto;\nleft: 10px;\nright: 10px;\nbottom: 72px;\nwidth: auto;\nmax-width: none;\nheight: min(56vh, 460px);\n}\n.rl-drawer-head {\npadding: 10px 12px 9px;\n}\n.rl-drawer-title {\nfont-size: 13.5px;\n}\n.rl-drawer-tabs {\npadding: 7px 10px;\ngap: 4px;\n}\n.rl-filter-tab {\npadding: 0 7px;\nfont-size: 11px;\n}\n.rl-drawer-body {\npadding: 8px 10px;\n}\n.rl-card,\n.rl-card.is-wide,\n.rl-card.is-workbench {\nwidth: calc(100vw - 20px);\nleft: 10px !important;\nmax-height: calc(100vh - 110px);\n}\n.rl-draw-wrap[data-dock^=\"top-\"] {\ntop: 10px;\nleft: 10px;\nright: 10px;\ntransform: none;\n}\n.rl-draw-wrap[data-dock^=\"bottom-\"] {\nbottom: 76px;\nleft: 10px;\nright: 10px;\ntransform: none;\n}\n.rl-draw-bar {\nmax-width: 100%;\nflex-wrap: wrap;\njustify-content: center;\ngap: 5px;\nrow-gap: 6px;\npadding: 6px 8px;\n}\n}\n#rl-root .rl-dock-wrap.is-dragging-dock .rl-dock-inner,\n#rl-root .rl-draw-wrap.is-dragging-dock .rl-draw-inner {\ntransition: none;\n}\n.rl-layout-overlay {\nposition: fixed;\ninset: 0;\npointer-events: none;\nz-index: 19;\n}\n.rl-lo-frame {\nposition: fixed;\ntop: 0;\nleft: 0;\npointer-events: none;\nborder-radius: 3px;\n}\n.rl-lo-frame.is-grid {\nborder: 1.5px solid #a855f7;\nbox-shadow: inset 0 0 0 1px rgba(168, 85, 247, 0.25);\n}\n.rl-lo-frame.is-flex {\nborder: 1.5px solid #0ea5e9;\nbox-shadow: inset 0 0 0 1px rgba(14, 165, 233, 0.25);\n}\n.rl-lo-track {\nposition: fixed;\ntop: 0;\nleft: 0;\npointer-events: none;\n}\n.rl-lo-track.is-col {\nborder: 1px dashed rgba(168, 85, 247, 0.65);\nbackground: rgba(168, 85, 247, 0.045);\n}\n.rl-lo-track.is-row {\nborder-top: 1px dashed rgba(168, 85, 247, 0.42);\nborder-bottom: 1px dashed rgba(168, 85, 247, 0.42);\n}\n.rl-lo-track-badge {\nposition: absolute;\nfont-family: var(--rl-font-mono);\nfont-size: 9.5px;\nfont-weight: 700;\nfont-variant-numeric: tabular-nums;\nline-height: 1;\npadding: 2px 5px;\nborder-radius: 4px;\nwhite-space: nowrap;\npointer-events: none;\n}\n.rl-lo-track-badge.is-col {\ntop: 3px;\nleft: 4px;\nbackground: rgba(126, 34, 206, 0.92);\ncolor: #ffffff;\n}\n.rl-lo-track-badge.is-row {\nbottom: 3px;\nleft: 4px;\nbackground: rgba(88, 28, 135, 0.88);\ncolor: #f3e8ff;\n}\n.rl-lo-gap {\nposition: fixed;\ntop: 0;\nleft: 0;\npointer-events: none;\ndisplay: grid;\nplace-items: center;\nfont-family: var(--rl-font-mono);\nfont-size: 9.5px;\nfont-weight: 700;\nfont-variant-numeric: tabular-nums;\n}\n.rl-lo-gap.is-grid {\nbackground: repeating-linear-gradient(\n-45deg,\nrgba(168, 85, 247, 0.24),\nrgba(168, 85, 247, 0.24) 4px,\nrgba(168, 85, 247, 0.08) 4px,\nrgba(168, 85, 247, 0.08) 8px\n);\ncolor: #f3e8ff;\ntext-shadow: 0 1px 2px rgba(0, 0, 0, 0.65);\n}\n.rl-lo-gap.is-flex {\nbackground: repeating-linear-gradient(\n-45deg,\nrgba(14, 165, 233, 0.24),\nrgba(14, 165, 233, 0.24) 4px,\nrgba(14, 165, 233, 0.07) 4px,\nrgba(14, 165, 233, 0.07) 8px\n);\ncolor: #e0f2fe;\ntext-shadow: 0 1px 2px rgba(0, 0, 0, 0.65);\n}\n.rl-lo-flex-item {\nposition: fixed;\ntop: 0;\nleft: 0;\npointer-events: none;\nborder: 1px dashed rgba(14, 165, 233, 0.55);\nbackground: rgba(14, 165, 233, 0.05);\nborder-radius: 3px;\n}\n.rl-lo-axis-line {\nposition: fixed;\ntop: 0;\nleft: 0;\npointer-events: none;\n}\n.rl-lo-axis-line.is-h {\nborder-top: 1.5px dashed rgba(56, 189, 248, 0.85);\n}\n.rl-lo-axis-line.is-v {\nborder-left: 1.5px dashed rgba(56, 189, 248, 0.85);\n}\n.rl-lo-summary {\nposition: fixed;\ntop: 0;\nleft: 0;\npointer-events: none;\npadding: 3px 7px;\nborder-radius: 5px;\nfont-family: var(--rl-font-mono);\nfont-size: 10px;\nfont-weight: 700;\nfont-variant-numeric: tabular-nums;\nletter-spacing: 0.02em;\nwhite-space: nowrap;\nbox-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);\n}\n.rl-lo-summary.is-grid {\nbackground: #7e22ce;\ncolor: #ffffff;\n}\n.rl-lo-summary.is-flex {\nbackground: #0369a1;\ncolor: #ffffff;\n}\n.rl-token-count {\nfont-size: 10px;\nfont-weight: 600;\ncolor: var(--rl-text-muted);\ntext-transform: none;\nletter-spacing: 0;\n}\n.rl-token-chip.is-active {\nborder-color: var(--rl-ink);\nbox-shadow: 0 0 0 2px var(--rl-ink-soft);\n}\n.rl-token-suggest {\ndisplay: flex;\nflex-wrap: wrap;\nalign-items: center;\ngap: 4px;\nmargin-top: 2px;\n}\n.rl-token-sug-btn {\ndisplay: inline-flex;\nalign-items: center;\ngap: 5px;\nmax-width: 100%;\npadding: 2px 7px;\nborder-radius: 6px;\nfont-size: 10.5px;\nfont-weight: 600;\ncolor: var(--rl-sky);\nbackground: var(--rl-sky-soft);\nborder: 1px solid color-mix(in srgb, var(--rl-sky) 35%, transparent);\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\ntransition: background 120ms var(--rl-ease), border-color 120ms var(--rl-ease), transform 100ms var(--rl-ease);\n}\n.rl-token-sug-btn:hover {\nbackground: color-mix(in srgb, var(--rl-sky) 26%, transparent);\nborder-color: var(--rl-sky);\n}\n.rl-token-sug-btn.is-exact {\ncolor: var(--rl-emerald);\nbackground: var(--rl-emerald-soft);\nborder-color: color-mix(in srgb, var(--rl-emerald) 38%, transparent);\n}\n.rl-token-sug-btn.is-exact:hover {\nbackground: color-mix(in srgb, var(--rl-emerald) 24%, transparent);\nborder-color: var(--rl-emerald);\n}\n.rl-token-dot {\nwidth: 9px;\nheight: 9px;\nborder-radius: 3px;\nborder: 1px solid rgba(255, 255, 255, 0.35);\nflex-shrink: 0;\n}\n.rl-token-active-pill {\ndisplay: inline-flex;\nalign-items: center;\npadding: 2px 7px;\nborder-radius: 6px;\nfont-size: 10.5px;\nfont-weight: 600;\ncolor: var(--rl-emerald);\nbackground: var(--rl-emerald-soft);\nborder: 1px solid color-mix(in srgb, var(--rl-emerald) 32%, transparent);\nmax-width: 100%;\noverflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;\n}\n.rl-quick-tokens {\ndisplay: flex;\nflex-wrap: wrap;\ngap: 4px;\nmargin-top: 2px;\n}\n.rl-quick-tok-btn {\npadding: 2px 6px;\nborder-radius: 5px;\nfont-size: 10px;\nfont-weight: 600;\ncolor: var(--rl-text-dim);\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border);\ntransition: border-color 120ms var(--rl-ease), color 120ms var(--rl-ease), background 120ms var(--rl-ease);\n}\n.rl-quick-tok-btn:hover {\ncolor: var(--rl-text);\nborder-color: var(--rl-border-strong);\nbackground: var(--rl-surface-hover);\n}\n.rl-quick-tok-btn.is-active {\ncolor: var(--rl-ink);\nborder-color: var(--rl-ink);\nbackground: var(--rl-ink-soft);\n}\n.rl-wcag-card {\ndisplay: flex;\nalign-items: center;\ngap: 9px;\npadding: 7px 9px;\nborder-radius: 9px;\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border);\n}\n.rl-wcag-sample {\nwidth: 34px;\nheight: 30px;\nborder-radius: 7px;\nborder: 1px solid var(--rl-border-strong);\ndisplay: grid;\nplace-items: center;\nfont-size: 13px;\nfont-weight: 700;\nletter-spacing: -0.02em;\nflex-shrink: 0;\n}\n.rl-wcag-meta {\nmin-width: 0;\nflex: 1;\ndisplay: flex;\nflex-direction: column;\ngap: 2px;\n}\n.rl-wcag-row {\ndisplay: flex;\nalign-items: center;\ngap: 5px;\nflex-wrap: wrap;\n}\n.rl-wcag-ratio {\nfont-size: 12px;\nfont-weight: 700;\ncolor: var(--rl-text);\n}\n.rl-wcag-size {\nfont-size: 10.5px;\ncolor: var(--rl-text-dim);\nwhite-space: nowrap;\noverflow: hidden;\ntext-overflow: ellipsis;\n}\n.rl-wcag-badge {\npadding: 1px 5px;\nborder-radius: 5px;\nfont-family: var(--rl-font-mono);\nfont-size: 10px;\nfont-weight: 700;\nline-height: 1.4;\n}\n.rl-wcag-badge.is-pass {\nbackground: var(--rl-emerald-soft);\ncolor: var(--rl-emerald);\n}\n.rl-wcag-badge.is-fail {\nbackground: rgba(244, 63, 94, 0.18);\ncolor: var(--rl-danger);\n}\n.rl-wcag-badge.is-dim {\nbackground: var(--rl-surface-hover);\ncolor: var(--rl-text-muted);\n}\n.rl-wcag-fix-btn {\nflex-shrink: 0;\nwhite-space: nowrap;\npadding: 0 9px;\nbackground: var(--rl-ink-soft);\nborder-color: color-mix(in srgb, var(--rl-ink) 45%, transparent);\ncolor: var(--rl-ink);\n}\n.rl-wcag-fix-btn:hover {\nbackground: var(--rl-ink);\ncolor: var(--rl-ink-fg);\n}\n.rl-wcag-pill {\ndisplay: inline-flex;\nalign-items: center;\npadding: 1px 6px;\nborder-radius: 5px;\nfont-size: 10px;\nfont-weight: 700;\ntext-transform: none;\nletter-spacing: 0;\n}\n.rl-wcag-pill.is-aaa,\n.rl-wcag-pill.is-aa {\nbackground: var(--rl-emerald-soft);\ncolor: var(--rl-emerald);\n}\n.rl-wcag-pill.is-fail {\nbackground: rgba(244, 63, 94, 0.18);\ncolor: var(--rl-danger);\n}\n.rl-tracks-toggle {\npadding: 2px 7px;\nborder-radius: 6px;\nfont-family: var(--rl-font-mono);\nfont-size: 10px;\nfont-weight: 700;\ntext-transform: none;\nletter-spacing: 0;\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border);\ncolor: var(--rl-text-dim);\ntransition: background 120ms var(--rl-ease), color 120ms var(--rl-ease), border-color 120ms var(--rl-ease);\n}\n.rl-tracks-toggle:hover {\ncolor: var(--rl-text);\nborder-color: var(--rl-border-strong);\n}\n.rl-tracks-toggle.is-active {\nbackground: var(--rl-sky-soft);\nborder-color: color-mix(in srgb, var(--rl-sky) 55%, transparent);\ncolor: var(--rl-sky);\n}\n.rl-layout-mode-seg {\nwidth: 100%;\ndisplay: grid;\ngrid-template-columns: repeat(5, 1fr);\n}\n.rl-flex-dir-row {\ndisplay: flex;\nalign-items: center;\ngap: 6px;\n}\n.rl-align-matrix {\ndisplay: flex;\nalign-items: center;\ngap: 2px;\npadding: 2px;\nborder-radius: 8px;\nbackground: var(--rl-recessed);\nborder: 1px solid var(--rl-border);\n}\n.rl-align-btn {\nflex: 1;\nheight: 26px;\nborder-radius: 6px;\ndisplay: grid;\nplace-items: center;\ncolor: var(--rl-text-dim);\ntransition: background 120ms var(--rl-ease), color 120ms var(--rl-ease);\n}\n.rl-align-btn:hover {\nbackground: var(--rl-surface-hover);\ncolor: var(--rl-text);\n}\n.rl-align-btn.is-active {\nbackground: var(--rl-ink-soft);\ncolor: var(--rl-ink);\nbox-shadow: inset 0 0 0 1px color-mix(in srgb, var(--rl-ink) 45%, transparent);\n}\n.rl-grid-track-readout {\nfont-size: 10px;\ncolor: var(--rl-sky);\nmax-width: 210px;\noverflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;\n}\n@media (prefers-reduced-motion: reduce) {\n#rl-root *,\n#rl-root *::before,\n#rl-root *::after {\nanimation-duration: 0.01ms !important;\ntransition-duration: 0.01ms !important;\n}\n}";
  const UI_LOCALES = {"en":{"pickHint":"Click any element to attach a prompt · Esc cancels","adjustHint":"Click an element to adjust · Esc cancels","commentTool":"Comment","commentTitle":"Comment","adjustTool":"Adjust","adjustTitle":"Adjust","composerPlaceholder":"What should change here?","sendTitle":"Save annotation (Enter)","shotOn":"Screenshot attached","composerClose":"Close and cancel the comment","pasteTooLarge":"Image too large (max 4 MB)","pasteRemove":"Remove attached image","charCountHint":"Recommended up to 300 characters","undo":"Undo","pseudoElement":"Element","cssPastedApplied":"{n} adjustments applied","cssPastedIgnored":"{n} values ignored","eyedropper":"Pick a color from the page","eyedropperPickHint":"Sample the color from the capture (approximate) · Esc cancels","eyedropperFail":"Could not capture the page to pick a color","templatesLabel":"Templates","templateAlignDesign":"Align with the design","templateReduceSpacing":"Reduce spacing","templateIncreaseContrast":"Increase contrast","templateFixOverflow":"Fix overflow","templateExplainWhy":"Explain why this is a problem","attachesTo":"attaches to the session chat","savedHint":"Saved. Use Send on the card above the composer to dispatch","saveFailed":"Failed to save: ","editComment":"Edit the comment…","saveEdit":"Save edit","resolved":"Resolve","reopen":"Reopen","del":"Delete","pinStale":"Target not found. The pin is stale. Drag the marker to re-anchor.","ambiguousSelectorWarning":"This selector matches {n} elements on the page.","ambiguousSelectorDetail":"Selector: {selector}","focusMode":"Focus","focusModeExit":"Exit focus","focusModeActive":"Focusing: {label}. Press Esc to exit.","focusModeDismiss":"Dismiss focus mode","duplicatePin":"Duplicate","duplicateHint":"Click an element to duplicate this pin. Press Esc to cancel.","duplicateDone":"Pin duplicated.","pinDimensions":"Dimensions","ancestorTrail":"Click an ancestor to re-anchor","copyCss":"Copy CSS","cssCopied":"CSS copied to clipboard","cssCopyFailed":"Could not copy CSS","copySelector":"Copy selector","selectorCopied":"Selector copied","tokenSuggestions":"Design tokens","a11yTitle":"Accessibility","imgDetails":"Image details","unitToggle":"Toggle px / rem","viewportCustomHint":"200–4000 px","viewportCustomAdd":"Save custom width","viewportCustomInvalid":"Width must be between 200 and 4000 px","dictateTitle":"Dictate the comment","dictateListening":"Listening…","dictateDenied":"Microphone access was denied","dictateError":"Dictation failed","dictateUnsupported":"Dictation is not supported in this browser","tourSkip":"Skip","tourNext":"Next","tourFinish":"Finish","tourComment":"Comment mode: point at any element and write what should change.","tourAdjust":"Adjust mode: edit styles live with undo and redo.","tourDraw":"Draw mode: sketch over the page with brush and eraser.","tourSend":"Send the comment and the pending counter appears here until the agent resolves it.","imgDetailsFormat":"Format","imgDetailsSize":"Natural → rendered","imgDetailsUpscaled":"Served smaller than displayed ({p}% larger)","imgDetailsDownscaled":"Served larger than displayed ({p}% smaller)","imgDetailsAltMissing":"Missing alt attribute","a11yContrast":"Text contrast","a11yAccessibleName":"Accessible name","a11yImgAlt":"Image alt","a11yRole":"Role","a11yTargetSize":"Target size","a11yPass":"Pass","a11yFail":"Fail","a11yWarn":"Warn","a11yUnknown":"Unknown","a11yNotApplicable":"n/a","a11yFixApply":"Apply","a11yFixDiscard":"Discard","a11yFixContrastProposal":"Contrast {before} → {after} (ratio {ratioBefore} → {ratioAfter})","a11yFixAltProposal":"Alt text: {value}","a11yFixApplied":"Fix applied.","a11yFixDiscarded":"Fix discarded.","pinDeleted":"Annotation deleted.","a11yNoAutoFix":"No automatic fix for this check.","a11yFixContrastUnavailable":"This background cannot reach a 4.5:1 contrast ratio. Change the background instead.","auditFixComment":"Accessibility fix (text contrast)","auditFixCommentAlt":"Accessibility fix (image alt text)","groupBtn":"Group","groupHint":"Click elements to group, then press Enter","groupCreated":"Group created","viewportLabel":"Preview width","viewportReset":"Full width","rulerOnTitle":"Ruler on: hold Alt to measure","rulerOffTitle":"Ruler off","rulerAria":"Ruler","rulerAnchorHint":"Hold Alt and hover to measure · C to comment · Esc to clear","rulerMeasureSuffix":"Alt to measure","rulerParent":"Parent","rulerSpacingTitle":"Don't send the spacing","rulerSpacingAria":"Remove spacing","inspectorStates":"States","quality":"Capture quality","qualityDesc":"JPEG quality and maximum size of the crops","qualityLight":"Light","qualityStandard":"Standard","qualityHigh":"High","timeout":"Capture timeout (s)","timeoutDesc":"Seconds before a slow capture falls back to a simplified crop. 0 waits forever.","captureRunning":"Capturing the page…","captureSimplified":"Capturing without images…","captureCancel":"Cancel","captureTimeoutFallback":"The capture took too long; trying without images","captureTimeoutFailed":"The capture did not finish in time","auditCancel":"Cancel","auditPartial":"Partial results; the audit was interrupted","auditLimit":"Audit element limit","auditLimitDesc":"Maximum elements checked by the page audit (50 to 2000)","drawDock":"Drawing dock position","drawDockDesc":"Where the drawing toolbar docks","drawDockLeft":"Left (vertical)","drawDockTop":"Top (horizontal)","drawDockRight":"Right (vertical)","drawDockBottom":"Bottom (above the main dock)","toolbarDock":"Toolbar position","toolbarDockDesc":"Where the main toolbar docks","toolbarHide":"Hide the main toolbar","toolbarHideDesc":"Collapse the toolbar into a small grip","mainToolbarDock":"Toolbar position","mainToolbarDockDesc":"Where the main toolbar docks","mainToolbarDockBottomLeft":"Bottom left","mainToolbarDockBottomCenter":"Bottom center","mainToolbarDockBottomRight":"Bottom right","mainToolbarDockTopLeft":"Top left","mainToolbarDockTopCenter":"Top center","mainToolbarDockTopRight":"Top right","mainToolbarHide":"Hide the main toolbar","mainToolbarHideDesc":"Collapse the toolbar into a small grip","inspectorFilterPlaceholder":"Filter properties","inspectorFilterNoResults":"No properties match this filter","inspectorFilterClear":"Clear the filter","viewPending":"View pending annotations","sendNow":"Send the annotations to the agent now","sendBtn":"Send","discard":"Discard annotations","removePin":"Remove this pin","noComment":"(no comment)","panelClose":"Close (discards the preview)","commentOptional":"Comment (optional when there are adjustments)","cancelBtn":"Cancel","confirmBtn":"✓ Confirm","resetPrefix":"Restore · ","dragHint":"drag to adjust","presets":"presets","linkOn":"Unlink values","linkOff":"Link values","rawHint":"raw value (CSS syntax)","adjustSaved":"Adjustments saved. They attach to your next prompt.","deliveredToast":"Annotations delivered to the agent with your message","secText":"Text","secFill":"Fill","secTypography":"Typography","secSize":"Size & layout","secSpacing":"Spacing","secBorder":"Border","secConstraints":"Constraints & position","secEffects":"Effects","sizeWH":"Width × Height","marginQ":"Margin","paddingQ":"Padding","radiusQ":"Border radius","styleBold":"Bold","styleItalic":"Italic","styleUnderline":"Underline","shadowSX":"Offset X","shadowSY":"Offset Y","shadowBlur":"Blur","shadowSpread":"Spread","shadowColor":"Color","shadowInset":"Inset","tfTX":"Move X","tfTY":"Move Y","tfSX":"Scale X","tfSY":"Scale Y","tfRot":"Rotate","alignL":"L","alignC":"C","alignR":"R","alignJ":"J","prop.color":"Text color","prop.background-color":"Background","prop.opacity":"Opacity","prop.font-family":"Font","prop.font-weight":"Weight","prop.font-style":"Font style","prop.font-size":"Font size","prop.line-height":"Line height","prop.letter-spacing":"Letter spacing","prop.text-align":"Alignment","prop.text-decoration":"Decoration","prop.text-transform":"Case","prop.width":"Width","prop.height":"Height","prop.min-width":"Min width","prop.max-width":"Max width","prop.min-height":"Min height","prop.max-height":"Max height","prop.display":"Display","prop.position":"Position","prop.top":"Top","prop.right":"Right","prop.bottom":"Bottom","prop.left":"Left","prop.z-index":"Layer","prop.flex-direction":"Flex direction","prop.flex-wrap":"Flex wrap","prop.justify-content":"Justify content","prop.align-items":"Align items","prop.align-content":"Align content","prop.gap":"Gap","prop.row-gap":"Row gap","prop.column-gap":"Column gap","prop.overflow":"Overflow","prop.margin-top":"Margin top","prop.margin-right":"Margin right","prop.margin-bottom":"Margin bottom","prop.margin-left":"Margin left","prop.padding-top":"Padding top","prop.padding-right":"Padding right","prop.padding-bottom":"Padding bottom","prop.padding-left":"Padding left","prop.border-width":"Border width","prop.border-style":"Border style","prop.border-color":"Border color","prop.border-radius":"Border radius","prop.box-shadow":"Shadow","prop.transform":"Transform","drawTool":"Draw","drawTitle":"Free canvas","drawHint":"Draw over the page. Esc exits.","drawBrush":"Brush","drawErase":"Erase","drawText":"Text","drawRect":"Rectangle","drawCircle":"Ellipse","drawArrow":"Arrow","drawClear":"Clear drawings","drawExit":"Exit canvas","drawBlack":"Black","drawRed":"Red, for corrections","drawBlue":"Blue, for highlights","drawGreen":"Green","drawShapes":"Shapes","drawLine":"Line","drawStep":"Step","drawUndo":"Undo","drawRedo":"Redo","adjustUndo":"Undo","adjustRedo":"Redo","drawSend":"Add to chat","drawColor":"Color","drawWidth":"Thickness","drawThin":"Thin","drawMedium":"Medium","drawThick":"Thick","drawSentHint":"Added to chat. It follows your next message.","drawShotFail":"Could not capture the screen","drawWhite":"White","eyeTitle":"Show/hide pins","statusTitle":"Live Review active","toolbarMoveTitle":"Move toolbar (drag or click to dock · double-click to reset)","toolbarMoveAria":"Move toolbar","toolbarHiddenTitle":"Show toolbar","toolbarHideTitle":"Hide toolbar","toolbarDockedToast":"Toolbar docked {position}","pendingTitle":"Annotations waiting for your next prompt in the chat","pendingCount":"{n} pending","restoredPins":"Redline: {n} pin(s) restored","a11yAuditPage":"Page accessibility audit","a11yAuditScanned":"Scanned {scanned} elements, {findings} findings","a11yAuditNoIssues":"No accessibility issues found in the scanned elements.","a11yAuditGroupContrast":"Contrast","a11yAuditGroupName":"Accessible name","a11yAuditGroupAlt":"Image alt","a11yAuditGroupRole":"Role","a11yAuditGroupTargetSize":"Target size","a11yAuditGroupOverflow":"Horizontal overflow","a11yAuditIssuesCount":"{n} issues","title":"Point at elements on the page — the agent fixes the code","lang":"Language","langDesc":"Overlay and chat card language. Auto follows this app.","auto":"Auto (follow the app)","theme":"Theme","themeDesc":"How the overlay looks on the page","themeDark":"Dark","themeLight":"Light","themeContrast":"High contrast","hotkeys":"Shortcuts","hotkeyComment":"Comment mode key","hotkeyAdjust":"Adjust mode key","hotkeyDraw":"Draw mode key","capture":"Click here and press a key","duplicateKey":"That shortcut is already used by another mode. Pick a different one.","screenshot":"Screenshot","screenshotDesc":"Attach a cropped screenshot of the marked region with each pin","pad":"Context padding (px)","links":"Project","repo":"GitHub repository","issues":"Report an issue","saveError":"The settings were not saved","notLoaded":"The settings could not be read from the service, so they were not changed","unreachable":"Redline service unreachable","savedNote":"Saved","panelDrag":"Drag to move · double-click to reset","tplTitle":"Comment templates","tplDesc":"One-click messages inserted into the comment composer. Changes apply on save.","tplAdd":"Add template","tplEdit":"Edit","tplRemove":"Remove","tplSave":"Save","tplCancel":"Cancel","tplEmpty":"No custom templates - the built-in ones are used.","tplReset":"Restore defaults","tplPlaceholder":"Template text","tourReplay":"Show the tour again","tourReplayDesc":"The intro tour returns on the next page the overlay injects.","hotkeyHidePins":"Hide pins key","reservedKey":"\"{k}\" is reserved by the browser or the app and never reaches the page.","supportTitle":"Star the project on GitHub","supportMessage":"If the overlay saves you time, a ⭐ on GitHub takes seconds and helps other people find it.","starAction":"Star on GitHub","supportThanks":"Thank you! Every star helps the project reach more people.","supportDismiss":"Dismiss","update.title":"Updates","update.checking":"Checking for updates…","update.current":"You have the latest version.","update.available":"Version {version} is available.","update.installing":"Installing {version}…","update.restart":"Version {version} is installed. Restart the harness to finish.","update.manual":"Version {version} is available. This copy was not installed from npm; update it from Settings → Plugins.","update.failed":"Update check failed: {error}","update.version":"Version {version}","update.check":"Check for updates","update.install":"Update now","update.notes":"Release notes","update.whatsNew":"What's new","whatsNew.title":"What's new in {version}","whatsNew.close":"Close","whatsNew.star":"Enjoying Redline? ","whatsNew.starLink":"Star it on GitHub","whatsNew.starDismiss":"Don't ask again","support.star":"⭐","support.thanks":"Thank you! Every star helps the project reach more people.","alignCenter":"Align center","alignJustify":"Align justify","alignLeft":"Align left","alignRight":"Align right","all":"All","annotationFallback":"Annotation","annotationPinLabel":"Annotation pin","applyFix":"Apply & Pin","attachSpacing":"Box spacing","auditCheckAlt":"Missing image alt","auditCheckContrast":"Low text contrast","auditCheckName":"Missing accessible name","auditCheckOverflow":"Horizontal overflow","auditCheckTargetSize":"Undersized touch target","auditClean":"No issues in this category","auditCleanHint":"All scanned elements passed this check.","auditFixOverflowSummary":"Constrain {excess} overflow ({after})","auditFixPropSummary":"Fix {prop}: {before} → {after}","auditFixTargetSummary":"Resize target {before} → ≥{after}","auditLiveFixComment":"A11y live fix ({check}): {detail}","auditMeasured":"Measured {val}","auditScanningProgress":"Scanning DOM… {p}%","auditTabAlt":"Alt","auditTabOverflow":"Overflow","auditTabTarget":"Target","auditTitle":"A11y & Overflow Audit","back":"Back","borderRadius":"Border & Radius","boxScrubHint":"{prop} — drag left/right to scrub, click to type","cancel":"Cancel","cancelRevert":"Cancel & Revert","capturedPinContextAlt":"Captured pin context","close":"Close","composerTitle":"New Redline Note","confirmPin":"Confirm & Pin","copiedCss":"CSS patch copied","copiedSelector":"Selector copied","cssChangesCount":"{n} CSS change(s)","delete":"Delete","deletedPinToast":"Deleted Pin #{n}","dictate":"Voice dictation","dimensions":"Dimensions","directText":"Text Content","dragDock":"Drag to move toolbar · Double-click to recenter","dragDockBrand":"Redline Atelier · Drag to move","dragDrawDock":"Drag to move draw bar · Double-click to recenter","drawColorAmber":"Amber","drawColorBlue":"Cobalt","drawColorGreen":"Emerald","drawColorPurple":"Violet","drawColorRed":"Vermilion","drawColorWhite":"Chalk","drawDockMoveAria":"Move drawing toolbar","drawSelect":"Select & adjust points","drawStudioAria":"Vector Drawing Studio","drawWidthBold":"Bold","drawWidthMed":"Medium","drawWidthThin":"Thin","duplicate":"Duplicate pin","duplicatedPinToast":"Duplicated as Pin #{n}","editNote":"Edit comment","elevationShadow":"Elevation Shadow","fixAndPin":"Fix & Pin","groupConfirm":"Comment on {n}","groupedElementsCount":"{n} elements grouped","groupNoteTitle":"Group Feedback","hintAdjust":"Click an element to inspect Box Model, Tokens & CSS","hintAudit":"Review contrast, alt text, tap targets & overflow","hintComment":"Click any element to drop a pin · Hold Alt to measure","hintDraw":"Sketch callouts · Hold Shift for 15° snap · Esc to exit","hintGroup":"Select multiple elements, then annotate them together","hintRuler":"Hover elements to inspect Margin, Padding & Flex Gaps","hintViewport":"Preview viewport width active","imgScaleDownscaled":"downscaled","imgScaleUpscaled":"upscaled","imgTelemetryLine":"Natural {nw}×{nh} · Rendered {rw}×{rh}{scale}","inspect":"Inspect","jump":"Jump","layoutFlow":"Layout & Flow","ledgerEmpty":"No pins in this view","ledgerEmptyHint":"Press C to annotate any element or V to record live CSS edits.","ledgerTitle":"Pin Ledger","linkMarginSides":"Link all margin sides","linkPaddingSides":"Link all padding sides","liveFixApplied":"Live fix applied ({prop}) · Pin #{n}","modeAdjust":"Style Workbench","modeAudit":"A11y Audit","modeComment":"Comment","modeDraw":"Draw Studio","modeGroup":"Group","next":"Next","noPropMatches":"No matching CSS properties","note":"Feedback Note","open":"Open","pastedReferenceAlt":"Pasted reference","pause":"Pause","pinAriaLabel":"Pin {n}: {label}","pinKindComment":"comment","pinKindGroup":"group","pinKindStyle":"style","pinNumberLabel":"Pin #{n}","pinSaved":"Pin #{n} sent to agent","pinWord":"Pin","pinsCount":"{n} pins","play":"Play","previewFix":"Preview fix","primaryToolsAria":"Primary Tools","redo":"Redo","removeImage":"Remove image","rescan":"Rescan","reset":"Reset","resolve":"Resolve","resolvedStatus":"Resolved","ruler":"Optical Ruler","save":"Save","scrubMarginHint":"Drag left/right to scrub all margin sides","scrubPaddingHint":"Drag left/right to scrub all padding sides","searchProps":"Filter properties (e.g. padding, radius, shadow)…","sendPin":"Send Pin","sendSketch":"Send Sketch","sketchSent":"Sketch sent to agent","skip":"Skip","spotlight":"Toggle Focus Spotlight","styleAdjustedComment":"Adjusted {n} style property(ies)","styleInspectionNote":"Style inspection note","styleNotePlaceholder":"Optional note for agent…","styleWorkbench":"Style Workbench","surfaceColor":"Color & Tokens","tabLayout":"Layout","tabTypeFx":"Type & FX","tabVisual":"Visual","tfScale":"Scale","themeChanged":"Theme: {name}","themeNameDark":"Obsidian Studio","themeNameHc":"High Contrast AAA","themeNameLight":"Alabaster Paper","tmplContrastLabel":"Fix contrast","tmplContrastText":"Increase text contrast to pass WCAG AA (4.5:1+).","tmplCopyLabel":"Refine copy","tmplCopyText":"Shorten and clarify this copy for quicker scannability.","tmplMobileLabel":"Mobile wrap","tmplMobileText":"Check mobile wrapping and prevent horizontal overflow.","tmplSpacingLabel":"Tighten spacing","tmplSpacingText":"Tighten padding and alignment here to match surrounding rhythm.","toggleOff":"Off","toggleOn":"On","toolAudit":"Page A11y & Overflow Audit","toolbarAria":"Redline Atelier Toolbar","toolGroup":"Multi-element group","toolLedger":"Pin Ledger","toolRuler":"Optical Box-Model Ruler","toolThemeCycle":"Theme: {theme} (click to cycle)","tourAgentHandoff":"AGENT HANDOFF","tourAppliedBadge":"Applied ✓","tourBoxModelStudio":"BOX-MODEL STUDIO","tourCssBeforeAfter":"CSS BEFORE → AFTER","tourDialogLabel":"Redline Atelier Product Tour","tourDomMeta":"DOM + 2x Screenshot","tourDragScrub":"Drag to scrub","tourKicker1":"01 / POINT & ANNOTATE","tourKicker2":"02 / BOX-MODEL STUDIO","tourKicker3":"03 / LIVE A11Y & 3-POINT VECTOR","tourKicker4":"04 / MAGNETIC ISLAND & HANDOFF","tourLiveAudit":"LIVE A11Y AUDIT","tourLiveElement":"LIVE ELEMENT","tourMagneticSnap":"MAGNETIC ISLAND SNAP","tourMockCta":"Upgrade Workspace","tourMockSub":"Unlimited browser redlines & diffs","tourSampleBilling":"Quarterly billing summary","tourSampleCanvasLabel":"Raise contrast AA+","tourSampleNote":"Raise button contrast & radius to 12px","tourSentBadge":"Sent to Agent","tourStart":"Start redlining","tourStep1Desc":"Press C to lock onto live DOM nodes, dictate or type feedback, and stream selector + 2× screenshot context straight to your coding agent.","tourStep1Title":"Point at any element, drop a numbered redline pin","tourStep2Desc":"Press V to open the Style Workbench—drag directly on Margin/Padding fields to scrub pixels in real time and emit exact before/after CSS diffs.","tourStep2Title":"Drag-to-scrub spacing & edit live CSS diffs","tourStep3Desc":"Click Fix & Pin in the Audit Drawer (A) to preview contrast fixes live on the page, or press D for 3-point curved arrows and direct canvas text.","tourStep3Title":"Apply live A11y fixes & sketch directly on canvas","tourStep4Desc":"Drag the floating dock with frosted landing previews to any screen edge, and manage every pin, fix, and vector sketch in the Pin Ledger (L).","tourStep4Title":"Snap the drafting island anywhere, ship clean JSON","tourSyncedBadge":"SYNCED","tourTab1":"01 Pin","tourTab2":"02 Style","tourTab3":"03 Audit & Draw","tourTab4":"04 Dock & Agent","tourTimeline":"Preview timeline","tourTryAudit":"Run A11y Audit (A)","tourTryLedger":"Open Pin Ledger (L)","tourTryPin":"Try Pin Mode (C)","tourTryStyle":"Try Style Workbench (V)","tourVectorText":"3-POINT VECTOR & TEXT","transformFx":"Transform FX","tweakStyle":"Tweak CSS","typography":"Typography","visualBoxModel":"Interactive Box Model","vpDesktop":"Desktop","vpLaptop":"Laptop","vpMobile":"Mobile","vpTablet":"Tablet","componentStack":"Component stack","copiedSource":"Source location copied","copySource":"Copy source","sourceLocation":"Source location","baselineCapturedToast":"Baseline snapshot saved","baselinesReadyToast":"{n} baseline snapshot(s) ready to compare","diffAccept":"Accept","diffAcceptTitle":"Mark fix verified and clear baseline","diffAcceptedToast":"Fix verified · baseline cleared","diffAfterLabel":"After · Live","diffBeforeAlt":"Before baseline snapshot","diffBeforeLabel":"Before","diffBlink":"Before","diffBlinkHint":"Toggle full Before snapshot (Space)","diffCompare":"Compare","diffCompareBeforeAfter":"Compare Before / After","diffComputing":"Analyzing…","diffEmptyHint":"Drop a pin or style edit to save a Before snapshot automatically. After reload, compare Before vs After live.","diffEmptyTitle":"No saved baselines yet","diffExactMatch":"0.0% match","diffFollowUp":"Note","diffFollowUpTitle":"Add follow-up note on this element","diffModeOnion":"Onion","diffModePixel":"Diff","diffModeSplit":"Split","diffModesAria":"Comparison modes","diffNoBaselines":"No saved baselines on this page yet","diffOpacityAria":"Baseline opacity","diffRescan":"Recalculate pixel diff","diffShort":"Diff","diffTabBaselines":"Diffs","diffTargetMissing":"Element not found on this page","diffTitle":"Before / After Visual Diff","toolVisualDiff":"Before / After Visual Diff ({n} baseline)","reproTool":"Repro","toolReproTitle":"Record Bug Micro-Repro (3–8s + Trace)","reproDurationAria":"Clip duration","reproLiveAct":"{n} act","reproTabClipTitle":"Optionally record browser tab video clip","reproClipOn":"Clip ON","reproAddClip":"+ Clip","reproStopAttach":"Stop & Attach","modeReproPick":"Attach Repro","hintReproPick":"Click any element to attach the captured micro-repro · Esc cancels","reproAttachBtn":"Record Repro","reproRerecord":"Record again","reproRemove":"Remove micro-repro","reproCopyTrace":"Copy repro timeline","reproCopied":"Micro-repro timeline copied","reproModeClip":"Clip + Trace","reproModeFrames":"Frames + Trace","reproModeTrace":"Trace","reproStatActions":"{n} actions","reproStatDom":"{n} DOM","reproStatErrors":"{n} err","reproStatNet":"{n} 4xx/5xx","reproKeyframeAlt":"Captured repro keyframe","reproSignalsTitle":"Detected signals","reproFilterIssues":"Errors & Net","reproFilterActions":"Actions","reproTimelineEmpty":"No events in this filter.","reproAutoComment":"Bug micro-repro ({s}s · {act} actions, {err} errors, {net} 4xx/5xx)","reproCapturedToast":"Captured {s}s repro · {act} actions, {err} err, {net} 4xx/5xx","reproPickTargetToast":"{summary} — click any element to attach","reproCancelledToast":"Micro-repro cancelled","reproClipStartedToast":"Tab video clip recording active","reproClipFallbackToast":"Tab video skipped · capturing interaction trace & keyframes","toolReference":"Figma / Reference Overlay (Onion-Skin)","modeRefSnap":"Align Mockup","hintRefSnap":"Click any element to align the reference overlay over it · Esc cancels","refTitle":"Reference Overlay","refSubtitle":"Onion-Skin · Figma / Design Mockup","refDropTitle":"Paste (Ctrl+V), drop, or choose mockup","refDropHint":"PNG, WebP, JPEG or SVG · Align pixel-by-pixel over the live page","refDropActive":"Drop design mockup to mount Onion-Skin overlay","refSamplesLabel":"Quick demo Figma specs","refInvalidImage":"Could not read image — paste or drop a PNG, JPEG, WebP, or SVG","refLoaded":"Reference loaded ({w}×{h}) · Drag or nudge with arrows","refAligned":"Mockup aligned to element","refRemoved":"Reference overlay cleared","refToggleVis":"Show / hide mockup","refReplace":"Replace image","refRemove":"Remove mockup","refLocked":"Locked (Click-Through)","refUnlocked":"Unlocked (Move / Scale)","refAnnotate":"Annotate Divergence","refAnnotateHint":"Reference locked · Click any misaligned element to drop a pin","refOpacity":"Opacity","refScale":"Scale","refFitWidth":"Fit","refModeOnion":"Onion","refModeDiff":"Diff","refModeMultiply":"Multiply","refSplit":"Split","refSplitPos":"Split position","refSplitCurtain":"Curtain","refBlendAria":"Comparison blend mode","refAnchorScroll":"Scroll-Anchored","refAnchorFixed":"Viewport-Fixed","refSnapTitle":"Click any page element to align the mockup over it","refSnapElement":"Snap to Element","refNudgeHint":"Arrows nudge 1px · Shift+Arrows 10px when unlocked","refContextLabel":"Figma / Reference Alignment","refDetachContext":"Detach reference context","refAutoComment":"Alignment divergence vs {name}: {summary}","simStatesAria":"Force interactive states","simMatchedRules":"{n} CSS rule(s) matched","simNoMatchedRules":"0 CSS rules matched","simFocusRingOk":"Focus ring","simFocusRingMissing":"No visible focus ring (WCAG 2.4.7)","simForceStateAria":"Force :{state} state","simSchemeDark":"Dark","simSchemeLight":"Light","simSchemeAuto":"Dark/Light","simSchemeAutoOpt":"Auto","simSchemeCycleHint":"Cycle page color scheme (Auto → Dark → Light)","simZoom200Short":"Zoom 200%","simZoomHint":"Test WCAG 1.4.4 Resize Text / Zoom 200%","simTextSpacingShort":"WCAG 1.4.12","simTextSpacingHint":"Test WCAG 1.4.12 Text Spacing (1.5× line, 0.12em letter, 0.16em word)","styleStateNote":"State inspection ({state})","simClippedShort":"{n} clipped","simRibbonTag":"State Sim","simStudioTitle":"States & WCAG Simulator","simColorSchemeLabel":"Page Color Scheme","simSchemeRulesApplied":"{n} native @media rule(s) active","simSchemeTokenApplied":"color-scheme & root theme active","simZoomLabel":"Zoom / Reflow","simTextSpacingTitle":"Text Spacing (WCAG 1.4.12)","simReducedMotionTitle":"Reduced Motion","simReflowIssues":"{c} clipped · {x}px horiz. overflow","simReflowClean":"Clean reflow · 0 clipped","simOpenAudit":"A11y Audit","simResetToast":"Page state simulations reset","simPinContextLabel":"Simulated State","auditCheckClipping":"Text clipped (WCAG 1.4.4 / 1.4.12)","dockMoreToolsTitle":"More Tools","wbUseTokenHint":"Replace hardcoded value with {token} ({val})","wbContrastFixedToast":"Contrast fixed → {val}","wbContrastLargeMeta":"Large text ({px}px) · AA ≥ 3.0","wbContrastNormalMeta":"Normal ({px}px) · AA ≥ 4.5","wbFixWithToken":"Fix AA ({tok})","wbFixContrastAA":"Fix AA","wbContrastLiveTitle":"Live WCAG contrast ({fg} on {bg})","wbTokensDetected":"{n} :root tokens","wbToggleTracksTitle":"Toggle live Flex / Grid tracks overlay on page","wbTracksOn":"Tracks ON","wbTracksOff":"Tracks OFF","wbWrap":"Wrap","wbFlexDirWrap":"Direction & Wrap","wbGridColumns":"Grid Columns","wbColGap":"Column gap","wbRowGap":"Row gap","wbJustifyItems":"Justify items","auditCheckFocusOrder":"Broken focus order (tabindex)","auditCheckFocusVisible":"Missing :focus-visible indicator","auditCheckHeadingOrder":"Heading hierarchy skipped","auditCheckImageCls":"Image missing width/height (CLS)","auditBatchBtn":"390 + 1440","auditBatchTitle":"Scan Mobile (390px) and Desktop (1440px) together","auditBatchPhaseMobile":"Scanning Mobile (390px)…","auditBatchPhaseDesktop":"Scanning Desktop (1440px)…","auditBatchGroupLabel":"Viewport Breakpoints","auditBpMobile":"Mobile 390px","auditBpDesktop":"Desktop 1440px","auditBpBoth":"Both","auditTabFocus":"Focus","auditTabHeadings":"Headings","auditTabMedia":"CLS / Alt","auditTabNames":"Names","auditGroupMobile":"Mobile · 390px only","auditGroupDesktop":"Desktop · 1440px only","auditGroupBoth":"Both · 390px & 1440px","auditPreviewMobile":"Preview 390px","auditResetViewport":"Reset 1440px","drawStepsPanelAria":"Linked Step Notes","drawStepNotesTitle":"Step Notes ({n})","drawRedactTitle":"Redacted Regions","drawRedactCount":"{n} blurred","drawStepNotePlaceholder":"Describe step #{n} for agent…","drawRedactHint":"Sensitive regions will be irreversibly pixelated before sending the screenshot.","drawStepArrowHint":"Numbered arrow linked to agent notes (1, 2, 3)","drawStepArrow":"Numbered arrow","drawRedactToolHint":"Blur / Redact sensitive data (click element or drag box)","drawRedactTool":"Blur / Redact","drawRedactMosaic":"Blur / Mosaic","drawRedactSolid":"Solid Blackout","drawSnapOnHint":"Smart DOM Snap ON (hold Alt to bypass)","drawSnapOffHint":"Smart DOM Snap OFF (click to enable)","drawSnapLabel":"Smart DOM Snap"}};
  for (const lang of Object.keys(UI_LOCALES)) {
    __locales[lang] = UI_LOCALES[lang];
  }
  const entry = __req("index.js");
  entry.bootRedlineOverlay({ cssText: REDLINE_CSS, locales: __locales });
})();
