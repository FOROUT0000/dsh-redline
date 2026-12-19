import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { brotliCompressSync, constants as zlibConstants, gzipSync } from "node:zlib";
import { compactJs, minifyCss, splitChunkedCss } from "./lib/overlay-minifier.mjs";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.join(ROOT, "src", "overlay");
const CHUNKS_DIR = path.join(ROOT, "lib", "chunks");

// Lightweight core loaded upfront: dock + reticle + pins + composer + chunk loader + tiny metadata shims
const CORE_MODULES = [
  "core/chunk-loader.js",
  "core/hotkeys.js",
  "core/i18n.js",
  "core/component-source.js",
  "core/dom.js",
  "core/cssom-index.js",
  "core/telemetry-bus.js",
  "core/handoff-context.js",
  "core/geometry.js",
  "core/state-simulator-meta.js",
  "core/native-capture.js",
  "core/capture.js",
  "core/media-sync.js",
  "core/repro-meta.js",
  "core/instant-replay.js",
  "core/baseline-diff-meta.js",
  "core/reference-overlay-meta.js",
  "core/animation-meta.js",
  "core/store.js",
  "core/dock-layout.js",
  "core/raf.js",
  "core/layout-cache.js",
  "ui/icons.js",
  "ui/dom-builder.js",
  "ui/toasts.js",
  "ui/reticle.js",
  "ui/magnetic-dock.js",
  "ui/dock.js",
  "ui/pins.js",
  "ui/composer.js",
  "index.js",
];

// Shared lazy chunks deduplicated across multiple feature chunks (auto-loaded via __LR_RUNTIME__.chunkDeps)
const SHARED_CHUNKS = {
  "shared-a11y": [
    "core/color-a11y.js",
    "core/css-patch.js",
  ],
  "shared-diff": [
    "core/baseline-diff.js",
  ],
};

// Heavy feature modules & their chunk CSS loaded strictly on demand when activated
const FEATURE_CHUNKS = {
  pins: [
    "core/component-props.js",
    "ui/pin-ledger.js",
    "ui/pin-inspector.js",
  ],
  draw: [
    "core/draw-snap.js",
    "core/draw-engine.js",
    "core/draw-surface.js",
    "ui/draw-studio.js",
  ],
  audit: [
    "core/audit-engine.js",
    "core/token-drift.js",
    "core/time-slice.js",
    "ui/audit-drawer.js",
  ],
  tour: [
    "core/hyperframes.js",
    "ui/tour.js",
  ],
  style: [
    "core/css-engine.js",
    "core/state-simulator.js",
    "core/workbench-engine.js",
    "core/tailwind-diff.js",
    "ui/style-inspector.js",
  ],
  repro: [
    "core/repro-playwright.js",
    "core/repro-recorder.js",
    "ui/repro-card.js",
  ],
  diff: [
    "ui/visual-diff.js",
  ],
  reference: [
    "core/reference-overlay.js",
    "ui/reference-overlay.js",
  ],
  motion: [
    "core/animation-inspector.js",
    "ui/animation-studio.js",
  ],
};


const LOCALE_MAP = [
  ["en", "locale/en.json"],
  ["pt", "locale/pt-BR.json"],
  ["es", "locale/es.json"],
  ["fr", "locale/fr.json"],
  ["de", "locale/de.json"],
  ["ja", "locale/ja.json"],
  ["zh", "locale/zh-CN.json"],
  ["ru", "locale/ru.json"],
];

function resolveId(fromId, spec) {
  const baseDir = path.posix.dirname(fromId);
  return path.posix.normalize(path.posix.join(baseDir, spec));
}

function parseExportSpecifierList(rawList) {
  return rawList
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((part) => {
      const m = /^([A-Za-z0-9_$]+)\s+as\s+([A-Za-z0-9_$]+)$/.exec(part);
      return m ? { local: m[1], exported: m[2] } : { local: part, exported: part };
    });
}

function transformModule(id, source) {
  let code = source.replace(/\r\n/g, "\n");
  const exported = [];
  const deps = [];

  // Re-exports: `export { a, b as c } from "./other.js";`
  code = code.replace(
    /^export\s*\{([\s\S]*?)\}\s*from\s*["']([^"']+)["'];?/gm,
    (_match, names, spec) => {
      const targetId = resolveId(id, spec);
      deps.push(targetId);
      const specs = parseExportSpecifierList(names);
      const lines = [`const __reexp_${deps.length} = __req(${JSON.stringify(targetId)});`];
      for (const s of specs) {
        lines.push(`exports.${s.exported} = __reexp_${deps.length}.${s.local};`);
      }
      return lines.join("\n");
    }
  );

  // Named imports: `import { a, b as c } from "./other.js";`
  code = code.replace(
    /^import\s*\{([\s\S]*?)\}\s*from\s*["']([^"']+)["'];?/gm,
    (_match, names, spec) => {
      const targetId = resolveId(id, spec);
      deps.push(targetId);
      const destructured = names
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((part) => part.replace(/\s+as\s+/g, ": "))
        .join(", ");
      return `const { ${destructured} } = __req(${JSON.stringify(targetId)});`;
    }
  );

  // Local re-export lists: `export { a, b as c };`
  code = code.replace(/^export\s*\{([\s\S]*?)\};?/gm, (_match, names) => {
    const specs = parseExportSpecifierList(names);
    for (const s of specs) {
      exported.push(s);
    }
    return "";
  });

  code = code.replace(/^export\s+(async\s+)?function\s+([A-Za-z0-9_$]+)\s*\(/gm, (_m, asyncKw, name) => {
    exported.push({ local: name, exported: name });
    return `${asyncKw || ""}function ${name}(`;
  });

  code = code.replace(/^export\s+(const|let)\s+([A-Za-z0-9_$]+)\s*=/gm, (_m, kw, name) => {
    exported.push({ local: name, exported: name });
    return `${kw} ${name} =`;
  });

  const seenExports = new Set();
  const exportProps = [];
  for (const item of exported) {
    if (seenExports.has(item.exported)) continue;
    seenExports.add(item.exported);
    exportProps.push(item.exported === item.local ? item.local : `${item.exported}:${item.local}`);
  }
  const exportFooter = exportProps.length ? `Object.assign(exports,{${exportProps.join(",")}});` : "";
  return {
    id,
    deps,
    body: `__mods[${JSON.stringify(id)}]=function(__req,exports){\n${code}\n${exportFooter}\n};`,
  };
}

function loadLocaleDict(relPath) {
  const raw = JSON.parse(readFileSync(path.join(ROOT, relPath), "utf8"));
  const cleaned = { ...raw };
  delete cleaned.meta;
  return cleaned;
}

function buildModuleSetWithDeps(moduleIds, allowedDepsSet, label) {
  const transformed = moduleIds.map((id) => {
    const fullPath = path.join(SRC_ROOT, ...id.split("/"));
    const src = readFileSync(fullPath, "utf8");
    return transformModule(id, src);
  });

  const externalDeps = new Set();
  for (const mod of transformed) {
    for (const dep of mod.deps) {
      if (!allowedDepsSet.has(dep)) {
        throw new Error(`Invalid dependency in ${label}: "${mod.id}" imports "${dep}" which is not in ${label}, shared chunks, or core.`);
      }
      externalDeps.add(dep);
    }
  }

  return {
    body: transformed.map((m) => m.body).join("\n\n"),
    deps: externalDeps,
  };
}

function measureCompressed(text) {
  const buf = Buffer.from(text, "utf8");
  const br = brotliCompressSync(buf, {
    params: {
      [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
      [zlibConstants.BROTLI_PARAM_QUALITY]: 5,
    },
  });
  const gz = gzipSync(buf, { level: 6 });
  return { raw: buf.length, br: br.length, gz: gz.length };
}

// Enforce zero module duplication across core, shared chunks, and feature chunks
const moduleOwner = new Map();
function claimModules(owner, ids) {
  for (const id of ids) {
    if (moduleOwner.has(id)) {
      throw new Error(`Duplicate module "${id}" claimed by both "${moduleOwner.get(id)}" and "${owner}".`);
    }
    moduleOwner.set(id, owner);
  }
}
claimModules("core", CORE_MODULES);
const sharedOwnerByModule = new Map();
for (const [sharedName, moduleIds] of Object.entries(SHARED_CHUNKS)) {
  claimModules(`shared:${sharedName}`, moduleIds);
  for (const id of moduleIds) {
    sharedOwnerByModule.set(id, sharedName);
  }
}
for (const [chunkName, moduleIds] of Object.entries(FEATURE_CHUNKS)) {
  claimModules(`chunk:${chunkName}`, moduleIds);
}

const rawStylesheet = readFileSync(path.join(SRC_ROOT, "styles", "redline.css"), "utf8");
const splitCss = splitChunkedCss(rawStylesheet, Object.keys(FEATURE_CHUNKS));
const coreCss = minifyCss(splitCss.coreCss);
const chunkCssMap = Object.create(null);
for (const chunkName of Object.keys(FEATURE_CHUNKS)) {
  const rawPart = splitCss.chunkCss[chunkName] || "";
  chunkCssMap[chunkName] = rawPart ? minifyCss(rawPart) : "";
}

const coreSet = new Set(CORE_MODULES);
const sharedModuleIds = Array.from(sharedOwnerByModule.keys());
const bundledCoreModules = buildModuleSetWithDeps(CORE_MODULES, coreSet, "core").body;

// Pre-build shared and feature chunks so CHUNK_DEPS is derived from actual imports and embedded in __LR_RUNTIME__
const builtSharedChunks = [];
for (const [sharedName, moduleIds] of Object.entries(SHARED_CHUNKS)) {
  const allowedDeps = new Set([...CORE_MODULES, ...moduleIds]);
  const { body } = buildModuleSetWithDeps(moduleIds, allowedDeps, `shared:${sharedName}`);
  builtSharedChunks.push({ chunkName: sharedName, body });
}

const CHUNK_DEPS = Object.create(null);
const builtFeatureChunks = [];
for (const [chunkName, moduleIds] of Object.entries(FEATURE_CHUNKS)) {
  const allowedDeps = new Set([...CORE_MODULES, ...sharedModuleIds, ...moduleIds]);
  const { body, deps } = buildModuleSetWithDeps(moduleIds, allowedDeps, `chunk:${chunkName}`);
  const neededShared = [];
  for (const depId of deps) {
    const sharedOwner = sharedOwnerByModule.get(depId);
    if (sharedOwner && !neededShared.includes(sharedOwner)) {
      neededShared.push(sharedOwner);
    }
  }
  if (neededShared.length > 0) {
    CHUNK_DEPS[chunkName] = neededShared;
  }
  builtFeatureChunks.push({ chunkName, body, chunkCss: chunkCssMap[chunkName] || "" });
}

const enEntry = LOCALE_MAP.find(([k]) => k === "en");
const coreLocales = { en: loadLocaleDict(enEntry[1]) };

const rawCoreBody = `  if (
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
  const __styles = Object.create(null);
  const __styleListeners = new Set();
  const __chunkDeps = ${JSON.stringify(CHUNK_DEPS)};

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
    if (extra && typeof extra.css === "string" && extra.css && typeof chunkName === "string" && chunkName !== "") {
      __styles[chunkName] = extra.css;
      for (const listener of __styleListeners) {
        try {
          listener(chunkName, extra.css);
        } catch {
        }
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
    chunkDeps: __chunkDeps,
    locales: __locales,
    styles: __styles,
    onStyle(listener) {
      if (typeof listener !== "function") return () => {};
      __styleListeners.add(listener);
      for (const name of Object.keys(__styles)) {
        try {
          listener(name, __styles[name]);
        } catch {
        }
      }
      return () => {
        __styleListeners.delete(listener);
      };
    },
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

${bundledCoreModules}

  const REDLINE_CSS = ${JSON.stringify(coreCss)};
  const UI_LOCALES = ${JSON.stringify(coreLocales)};
  for (const lang of Object.keys(UI_LOCALES)) {
    __locales[lang] = UI_LOCALES[lang];
  }
  const entry = __req("index.js");
  entry.bootRedlineOverlay({ cssText: REDLINE_CSS, locales: __locales });`;

const coreOutput = `(function () {\n  "use strict";\n${compactJs(rawCoreBody)}})();\n`;
new vm.Script(coreOutput, { filename: "lib/overlay.js" });

mkdirSync(CHUNKS_DIR, { recursive: true });
const outPath = path.join(ROOT, "lib", "overlay.js");
writeFileSync(outPath, coreOutput, "utf8");

const chunkSummary = [];

function emitJsChunk(chunkName, bundledChunk, chunkCss = "") {
  const extraLiteral = chunkCss ? `, { css: ${JSON.stringify(chunkCss)} }` : "";
  const rawChunkOutput = `(function () {
  "use strict";
  const __mods = Object.create(null);

${bundledChunk}

  const __rt = globalThis.__LR_RUNTIME__;
  if (__rt && typeof __rt.register === "function") {
    __rt.register(${JSON.stringify(chunkName)}, __mods${extraLiteral});
  } else {
    (globalThis.__LR_PENDING_CHUNKS__ = globalThis.__LR_PENDING_CHUNKS__ || []).push([${JSON.stringify(chunkName)}, __mods${extraLiteral}]);
  }
})();
`;
  const chunkOutput = compactJs(rawChunkOutput);
  const relFile = `lib/chunks/${chunkName}.js`;
  new vm.Script(chunkOutput, { filename: relFile });
  writeFileSync(path.join(CHUNKS_DIR, `${chunkName}.js`), chunkOutput, "utf8");
  const stats = measureCompressed(chunkOutput);
  chunkSummary.push(
    `${chunkName}=${(stats.raw / 1024).toFixed(1)}KB(br:${(stats.br / 1024).toFixed(1)}KB,css:${(chunkCss.length / 1024).toFixed(1)}KB)`
  );
}

for (const { chunkName, body } of builtSharedChunks) {
  emitJsChunk(chunkName, body, "");
}

for (const { chunkName, body, chunkCss } of builtFeatureChunks) {
  emitJsChunk(chunkName, body, chunkCss);
}

for (const [lang, relPath] of LOCALE_MAP) {
  if (lang === "en") continue;
  const chunkName = `locale-${lang}`;
  const dict = loadLocaleDict(relPath);
  const rawLocaleOutput = `(function () {
  "use strict";
  const __locales = ${JSON.stringify({ [lang]: dict })};
  const __rt = globalThis.__LR_RUNTIME__;
  if (__rt && typeof __rt.register === "function") {
    __rt.register(${JSON.stringify(chunkName)}, null, { locales: __locales });
  } else {
    (globalThis.__LR_PENDING_CHUNKS__ = globalThis.__LR_PENDING_CHUNKS__ || []).push([${JSON.stringify(chunkName)}, null, { locales: __locales }]);
  }
})();
`;
  const chunkOutput = compactJs(rawLocaleOutput);
  const relFile = `lib/chunks/${chunkName}.js`;
  new vm.Script(chunkOutput, { filename: relFile });
  writeFileSync(path.join(CHUNKS_DIR, `${chunkName}.js`), chunkOutput, "utf8");
  chunkSummary.push(`${chunkName}=${(chunkOutput.length / 1024).toFixed(1)}KB`);
}

const coreStats = measureCompressed(coreOutput);
const totalChunkCssBytes = Object.values(chunkCssMap).reduce((sum, s) => sum + s.length, 0);
console.log(
  `lib/overlay.js core built: ${coreStats.raw}B (${(coreStats.raw / 1024).toFixed(1)}KB raw · ${(coreStats.br / 1024).toFixed(1)}KB br · ${(coreStats.gz / 1024).toFixed(1)}KB gz | ${CORE_MODULES.length} core modules | core css ${(coreCss.length / 1024).toFixed(1)}KB, lazy css ${(totalChunkCssBytes / 1024).toFixed(1)}KB)`
);
console.log(`lib/chunks built (${chunkSummary.length} chunks): ${chunkSummary.join(", ")}`);

// Build minified lib/client.js + lazy client locale JSON chunks from src/client/
const CLIENT_SRC_PATH = path.join(ROOT, "src", "client", "index.js");
const CLIENT_LOCALES_DIR = path.join(ROOT, "src", "client", "locales");
const CLIENT_LOCALE_LANGS = ["pt", "es", "fr", "de", "ja", "zh", "ru"];

function minifyClientCssLiterals(source) {
  let code = source.replace(/\r\n/g, "\n");
  // Minify static `const BAR_CSS = `...`;` template literal
  code = code.replace(/const BAR_CSS = `([\s\S]*?)`;/m, (_match, rawCss) => {
    return `const BAR_CSS = ${JSON.stringify(minifyCss(rawCss))};`;
  });
  // Minify static CSS array joins (`UPDATE_STYLES`, `WHATS_NEW_STYLES`, `SETTINGS_STYLES`, `SUPPORT_STYLES`)
  const chevronMatch = /const SELECT_CHEVRON = ("(?:[^"\\]|\\.)*");/.exec(code);
  const selectChevron = chevronMatch ? JSON.parse(chevronMatch[1]) : "";
  for (const constName of ["UPDATE_STYLES", "WHATS_NEW_STYLES", "SETTINGS_STYLES", "SUPPORT_STYLES"]) {
    const re = new RegExp(`const ${constName} = (\\[[\\s\\S]*?\\]\\.join\\("\\\\n"\\));`);
    code = code.replace(re, (_match, expr) => {
      const evaluated = vm.runInNewContext(`(${expr})`, { SELECT_CHEVRON: selectChevron });
      return `const ${constName} = ${JSON.stringify(minifyCss(evaluated))};`;
    });
  }
  return code;
}

const rawClientSrc = readFileSync(CLIENT_SRC_PATH, "utf8");
const cssMinifiedClientSrc = minifyClientCssLiterals(rawClientSrc);
const clientOutput = `// SPDX-License-Identifier: MIT\n${compactJs(cssMinifiedClientSrc)}`;
new vm.Script(clientOutput, { filename: "lib/client.js" });
writeFileSync(path.join(ROOT, "lib", "client.js"), clientOutput, "utf8");

const clientLocaleSummary = [];
for (const lang of CLIENT_LOCALE_LANGS) {
  const srcJsonPath = path.join(CLIENT_LOCALES_DIR, `${lang}.json`);
  const parsed = JSON.parse(readFileSync(srcJsonPath, "utf8"));
  const compactJson = JSON.stringify(parsed);
  const outName = `client-locale-${lang}.json`;
  writeFileSync(path.join(CHUNKS_DIR, outName), compactJson, "utf8");
  clientLocaleSummary.push(`${lang}=${(Buffer.byteLength(compactJson) / 1024).toFixed(1)}KB`);
}

const clientStats = measureCompressed(clientOutput);
console.log(
  `lib/client.js built: ${clientStats.raw}B (${(clientStats.raw / 1024).toFixed(1)}KB raw · ${(clientStats.br / 1024).toFixed(1)}KB br · ${(clientStats.gz / 1024).toFixed(1)}KB gz | lazy locales: ${clientLocaleSummary.join(", ")})`
);

