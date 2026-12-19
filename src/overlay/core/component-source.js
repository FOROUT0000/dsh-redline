// SPDX-License-Identifier: MIT
// Direct component & source-file mapping engine for React 18/19, Next.js (App/Pages/RSC),
// Vue 2/3 (Vite/Nuxt), Svelte 4/5 (SvelteKit), Astro, Web Components, and test/source attributes.
// Uses a WeakMap hover cache and bounded traversal for zero-layout, sub-millisecond hover sweeps.

const SOURCE_CACHE = typeof WeakMap === "function" ? new WeakMap() : null;
const DOC_FW_CACHE = typeof WeakMap === "function" ? new WeakMap() : null;
const SOURCE_ATTR_SELECTOR =
  "[data-astro-source-file],[data-inspector-relative-path],[data-source-file],[data-source],[data-source-loc],[data-loc],[data-component],[data-component-name]";

const MAX_ANC = 6;
const MAX_FIBER_HOPS = 28;
const MAX_VUE_HOPS = 16;
const MAX_SVELTE_HOPS = 12;
const MAX_ANGULAR_HOPS = 12;
const MAX_SOLID_HOPS = 20;
const MAX_STK = 4;

const TEST_ID_ATTRS = ["data-testid", "data-test-id", "data-cy", "data-qa"];

const INTERNAL_COMPONENT_NAMES = new Set(
  "Fragment Suspense SuspenseList StrictMode Profiler Provider Consumer ContextProvider ContextConsumer Anonymous anonymous default Default Root ServerRoot AppRouter Router OuterLayoutRouter InnerLayoutRouter InnerScrollAndFocusHandler ScrollAndFocusHandler RenderFromTemplateContext TemplateContext SegmentBoundary SegmentViewNode LayoutRouter RedirectBoundary RedirectErrorBoundary NotFoundBoundary NotFoundErrorBoundary ErrorBoundary ErrorBoundaryHandler HotReload ReactDevOverlay PathnameContextProviderAdapter SearchParamsContextProviderAdapter GlobalError ClientSegmentRoot ServerInsertedHTMLProvider HTTPAccessFallbackBoundary HTTPAccessFallbackErrorBoundary LoadingBoundary MetadataBoundary ViewportBoundary Transition TransitionGroup KeepAlive Teleport RouterView NuxtPage NuxtLayout NuxtRoot ClientOnly NgIf NgForOf NgSwitch RouterOutlet Show For Index Switch Match Portal Dynamic".split(" ")
);

const mkSrc = (framework, component, file = "", line = null, column = null, stack = component ? [component] : [], rawUrl = "", rsc = false) => ({
  framework, component, file, line, column, rawUrl, rsc, stack,
});

function mkStack() {
  const stack = [];
  const seen = new Set();
  return {
    stack,
    component: "",
    push(name) {
      if (!isCompName(name) || seen.has(name)) return;
      seen.add(name);
      if (!this.component) this.component = name;
      if (stack.length < MAX_STK) stack.push(name);
    },
  };
}

function frameworkFromExt(file) {
  if (file.endsWith(".vue")) return "vue";
  if (file.endsWith(".svelte")) return "svelte";
  if (file.endsWith(".astro")) return "astro";
  return /\.[jt]sx$/.test(file) ? "react" : "dom";
}

const INTERNAL_PATH_RE =
  /(?:^|\/)(?:node_modules|@vite|@react-refresh|@id|__vite-browser-external|webpack\/runtime|next\/dist|react-dom|react\/cjs|scheduler\/cjs)\//i;

const SRC_ROOT_RE = /^.*\/(src\/.+)$/;
const TOP_ROOT_RE = /^.*\/((?:app|pages|routes|packages|apps)\/.+)$/;
const SUB_ROOT_RE = /(?:^|\/)((?:components|views|layouts|features|modules|widgets|sections|screens|islands|lib)\/.+)$/;

function sg(obj, key) {
  if (!obj || (typeof obj !== "object" && typeof obj !== "function")) return undefined;
  try {
    return obj[key];
  } catch {
    return undefined;
  }
}

function sa(el, name) {
  const getter = sg(el, "getAttribute");
  if (typeof getter !== "function") return "";
  try {
    const val = getter.call(el, name);
    return typeof val === "string" ? val.trim() : "";
  } catch {
    return "";
  }
}

function upDom(node) {
  const parent = sg(node, "parentElement");
  if (parent) return parent;
  const getRoot = sg(node, "getRootNode");
  if (typeof getRoot === "function") {
    try {
      const root = getRoot.call(node);
      if (root && root !== node) {
        const host = sg(root, "host");
        if (host && sg(host, "nodeType") === 1) return host;
      }
    } catch {
      /* ignore */
    }
  }
  return null;
}

function toPosInt(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.floor(num);
}

function isCompName(name) {
  if (typeof name !== "string") return false;
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 80) return false;
  if (trimmed.startsWith("_") || trimmed.startsWith("$")) return false;
  if (INTERNAL_COMPONENT_NAMES.has(trimmed)) return false;
  if (/^(?:Proxy|Bound|Anonymous|Object|Function|Module)\b/.test(trimmed)) return false;
  if (trimmed.includes("-")) return /^[a-z][a-z0-9]*-[a-z][a-z0-9-]*$/.test(trimmed); // Web component / kebab component
  return /^[A-Z][A-Za-z0-9_$]*$/.test(trimmed);
}

export function componentNameFromFile(filePath) {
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
  return isCompName(normalized) ? normalized : "";
}

export function normalizeSourcePath(rawPath) {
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

export function basenameOfPath(filePath) {
  if (typeof filePath !== "string" || !filePath) return "";
  const clean = filePath.replace(/\\/g, "/");
  const idx = clean.lastIndexOf("/");
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

export function parseLocationString(raw) {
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
export function parseDebugStack(debugStack) {
  const stackText =
    typeof debugStack === "string"
      ? debugStack
      : typeof sg(debugStack, "stack") === "string"
        ? sg(debugStack, "stack")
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
      component: isCompName(cleanFn) ? cleanFn : "",
      rawUrl,
    };
  }
  return null;
}

function unwrapReactTypeName(type) {
  if (!type) return "";
  if (typeof type === "function") {
    return sg(type, "displayName") || sg(type, "name") || "";
  }
  if (typeof type === "object") {
    const direct = sg(type, "displayName") || sg(type, "name");
    if (typeof direct === "string" && direct) return direct;
    // React.forwardRef -> type.render
    const render = sg(type, "render");
    if (render) {
      const rName = sg(render, "displayName") || sg(render, "name");
      if (typeof rName === "string" && rName) return rName;
    }
    // React.memo -> type.type
    const inner = sg(type, "type");
    if (inner) return unwrapReactTypeName(inner);
  }
  return "";
}

function readFiberDebugLocation(fiber) {
  if (!fiber || typeof fiber !== "object") return null;
  for (const k of ["_debugSource", "debugLocation"]) {
    const d = sg(fiber, k);
    if (d && typeof d === "object") {
      const rawFile = sg(d, "fileName") || sg(d, "file");
      const file = normalizeSourcePath(rawFile);
      if (file) {
        return {
          file,
          line: toPosInt(sg(d, "lineNumber") ?? sg(d, "line")),
          column: toPosInt(sg(d, "columnNumber") ?? sg(d, "column")),
          rawUrl: typeof rawFile === "string" ? rawFile : "",
        };
      }
    }
  }
  const dbgStack = sg(fiber, "_debugStack") || sg(fiber, "debugStack");
  return dbgStack ? parseDebugStack(dbgStack) : null;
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
      return sg(el, k) || null;
    }
  }
  return null;
}

function extractReactSource(el, win) {
  let cur = el;
  let hostFiber = null;
  for (let d = 0; cur && d < MAX_ANC; d += 1) {
    hostFiber = findReactFiberOnElement(cur);
    if (hostFiber) break;
    cur = upDom(cur);
  }
  if (!hostFiber) return null;

  let location = readFiberDebugLocation(hostFiber);
  let rsc = false;
  const sc = mkStack();

  // First follow _debugOwner chain (captures exact logical author component + React 19 RSC ReactComponentInfo)
  let owner = sg(hostFiber, "_debugOwner");
  let ownerHops = 0;
  while (owner && ownerHops < MAX_FIBER_HOPS) {
    const env = sg(owner, "env");
    if (typeof env === "string" && /server/i.test(env)) rsc = true;

    const ownerName =
      unwrapReactTypeName(sg(owner, "type")) ||
      (typeof sg(owner, "name") === "string" ? sg(owner, "name") : "");
    sc.push(ownerName);

    if (!location) {
      const ownerLoc = readFiberDebugLocation(owner);
      if (ownerLoc) location = ownerLoc;
    }

    owner = sg(owner, "_debugOwner") || sg(owner, "owner");
    ownerHops += 1;
  }

  // Then walk fiber.return chain to fill any missing component/location/stack context
  let fiber = sg(hostFiber, "return");
  let hops = 0;
  while (fiber && hops < MAX_FIBER_HOPS) {
    const env = sg(fiber, "env");
    if (typeof env === "string" && /server/i.test(env)) rsc = true;

    sc.push(unwrapReactTypeName(sg(fiber, "type")));

    if (!location) {
      const fibLoc = readFiberDebugLocation(fiber);
      if (fibLoc) location = fibLoc;
    }

    if (sc.stack.length >= MAX_STK && location) break;
    fiber = sg(fiber, "return");
    hops += 1;
  }

  if (!sc.component && location?.component) sc.push(location.component);
  if (!sc.component && location?.file) sc.push(componentNameFromFile(location.file));

  if (!sc.component && !location) return null;

  const fw = isNextRuntimeHint(location?.rawUrl, location?.file, rsc, win) ? "next" : "react";
  return mkSrc(fw, sc.component, location?.file || "", location?.line ?? null, location?.column ?? null, sc.stack, typeof location?.rawUrl === "string" ? location.rawUrl : "", rsc);
}

function extractVueSource(el) {
  let cur = el;
  let comp = null;
  let vue2 = null;
  let inspectorAttr = "";
  let vnodeLoc = null;

  for (let d = 0; cur && d < MAX_ANC; d += 1) {
    if (!inspectorAttr) {
      inspectorAttr = sa(cur, "data-v-inspector");
    }
    if (!vnodeLoc) {
      const vnode = sg(cur, "__vnode") || sg(cur, "_vnode");
      const start = sg(sg(vnode, "loc"), "start");
      if (start && toPosInt(sg(start, "line"))) {
        vnodeLoc = {
          line: toPosInt(sg(start, "line")),
          column: toPosInt(sg(start, "column")),
        };
      }
    }
    const v3 = sg(cur, "__vueParentComponent");
    if (v3 && typeof v3 === "object") {
      comp = v3;
      break;
    }
    const v2 = sg(cur, "__vue__");
    if (v2 && typeof v2 === "object") {
      vue2 = v2;
      break;
    }
    cur = upDom(cur);
  }

  if (!comp && !vue2 && !inspectorAttr) return null;

  let file = "";
  let line = vnodeLoc?.line ?? null;
  let column = vnodeLoc?.column ?? null;
  const sc = mkStack();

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
      const type = sg(node, "type");
      const normFile = normalizeSourcePath(sg(type, "__file"));
      if (!file && normFile) file = normFile;
      if (!line) {
        const start = sg(sg(sg(node, "vnode"), "loc"), "start");
        const l = toPosInt(sg(start, "line"));
        if (l) {
          line = l;
          column = toPosInt(sg(start, "column"));
        }
      }
      sc.push(sg(type, "name") || sg(type, "__name") || sg(type, "displayName") || componentNameFromFile(normFile));
      if (sc.stack.length >= MAX_STK && file) break;
      node = sg(node, "parent");
      hops += 1;
    }
  } else if (vue2) {
    let node = vue2;
    let hops = 0;
    while (node && hops < MAX_VUE_HOPS) {
      const opts = sg(node, "$options");
      const normFile = normalizeSourcePath(sg(opts, "__file"));
      if (!file && normFile) file = normFile;
      sc.push(sg(opts, "name") || sg(opts, "_componentTag") || componentNameFromFile(normFile));
      if (sc.stack.length >= MAX_STK && file) break;
      node = sg(node, "$parent");
      hops += 1;
    }
  }

  if (!sc.component && file) sc.push(componentNameFromFile(file));
  if (!sc.component && !file) return null;

  return mkSrc("vue", sc.component, file, line, column, sc.stack);
}

function extractSvelteSource(el) {
  let cur = el;
  let meta = null;
  for (let d = 0; cur && d < MAX_ANC; d += 1) {
    const candidate = sg(cur, "__svelte_meta");
    if (candidate && typeof candidate === "object") {
      meta = candidate;
      break;
    }
    cur = upDom(cur);
  }
  if (!meta) return null;

  let file = "";
  let line = null;
  let column = null;
  const sc = mkStack();

  let node = meta;
  let hops = 0;
  while (node && hops < MAX_SVELTE_HOPS) {
    const loc = sg(node, "loc");
    const normFile = normalizeSourcePath(sg(loc, "file"));
    if (!file && normFile) {
      file = normFile;
      const rawLine = sg(loc, "line");
      if (typeof rawLine === "number" && Number.isFinite(rawLine) && rawLine >= 0) {
        line = rawLine === 0 ? 1 : Math.floor(rawLine);
      }
      const rawCol = sg(loc, "column");
      if (typeof rawCol === "number" && Number.isFinite(rawCol) && rawCol >= 0) {
        column = rawCol === 0 ? 1 : Math.floor(rawCol);
      }
    }
    sc.push(componentNameFromFile(normFile));
    if (sc.stack.length >= MAX_STK && file) break;
    node = sg(node, "parent");
    hops += 1;
  }

  if (!sc.component && !file) return null;
  return mkSrc("svelte", sc.component, file, line, column, sc.stack);
}

function readAngularInstanceInfo(inst) {
  if (!inst || typeof inst !== "object") return null;
  const ctor = sg(inst, "constructor");
  const dbg = sg(sg(ctor, "ɵcmp"), "debugInfo");
  const rawName = String(sg(dbg, "className") || sg(ctor, "name") || "").replace(/^_+/, "");
  const name = isCompName(rawName) ? rawName : "";
  const rawUrl = typeof sg(dbg, "filePath") === "string" ? sg(dbg, "filePath") : "";
  const file = normalizeSourcePath(rawUrl);
  return name || file ? { name, file, line: toPosInt(sg(dbg, "lineNumber")), rawUrl } : null;
}

function extractAngularSource(el, win) {
  const ng = sg(win, "ng");
  const getComp = typeof sg(ng, "getComponent") === "function" ? ng.getComponent : null;
  const getOwner = typeof sg(ng, "getOwningComponent") === "function" ? ng.getOwningComponent : null;
  const getHost = typeof sg(ng, "getHostElement") === "function" ? ng.getHostElement : null;

  let cur = el, inst = null, hostEl = null;
  for (let d = 0; cur && d < MAX_ANC; d += 1) {
    if (getComp || getOwner) {
      try { inst = (getComp && getComp.call(ng, cur)) || (getOwner && getOwner.call(ng, cur)) || null; } catch { inst = null; }
      if (inst && typeof inst === "object") { hostEl = cur; break; }
    }
    const ctx = sg(cur, "__ngContext__");
    if (Array.isArray(ctx)) {
      const cand = (ctx[8] && sg(sg(ctx[8], "constructor"), "ɵcmp") ? ctx[8] : null) ||
        ctx.find((x) => x && typeof x === "object" && sg(sg(x, "constructor"), "ɵcmp"));
      if (cand) { inst = cand; hostEl = cur; break; }
    }
    cur = upDom(cur);
  }
  if (!inst) return null;

  let file = "", line = null, rawUrl = "";
  const sc = mkStack(), visited = new Set();
  for (let h = 0; inst && h < MAX_ANGULAR_HOPS && !visited.has(inst); h += 1) {
    visited.add(inst);
    const info = readAngularInstanceInfo(inst);
    if (info) {
      sc.push(info.name);
      if (!file && info.file) { file = info.file; line = info.line; rawUrl = info.rawUrl || ""; }
    }
    if ((sc.stack.length >= MAX_STK && file) || !getOwner) break;
    let next = null;
    try {
      const resolved = (getHost && getHost.call(ng, inst)) || hostEl;
      next = resolved ? getOwner.call(ng, resolved) : null;
      hostEl = resolved;
    } catch { next = null; }
    inst = next && next !== inst ? next : null;
  }
  if (!sc.component && file) sc.push(componentNameFromFile(file));
  return sc.component || file ? mkSrc("angular", sc.component, file, line, null, sc.stack, rawUrl) : null;
}

function readSolidOwnerLocation(owner) {
  const locStr = sg(owner, "location");
  if (typeof locStr === "string" && locStr.trim()) {
    const p = parseLocationString(locStr);
    if (p) return { ...p, rawUrl: locStr.trim() };
  }
  const src = sg(owner, "source") || sg(owner, "sourceMap");
  if (src && typeof src === "object") {
    const rawUrl = sg(src, "fileName") || sg(src, "file");
    const file = normalizeSourcePath(rawUrl);
    if (file) return { file, line: toPosInt(sg(src, "lineNumber") ?? sg(src, "line")), column: toPosInt(sg(src, "columnNumber") ?? sg(src, "column")), rawUrl: typeof rawUrl === "string" ? rawUrl : "" };
  }
  return null;
}

function extractSolidSource(el) {
  let cur = el, node = null;
  for (let d = 0; cur && d < MAX_ANC; d += 1) {
    const c = sg(cur, "_$owner") || sg(cur, "$owner") || sg(cur, "__solidOwner");
    if (c && typeof c === "object") { node = c; break; }
    cur = upDom(cur);
  }
  if (!node) return null;

  let loc = null;
  const sc = mkStack(), visited = new Set();
  for (let h = 0; node && typeof node === "object" && h < MAX_SOLID_HOPS && !visited.has(node); h += 1) {
    visited.add(node);
    const raw = String(sg(node, "componentName") || sg(node, "name") || "").trim();
    sc.push(/^[A-Z][A-Za-z0-9_$]*-\d+$/.test(raw) ? raw.replace(/-\d+$/, "") : raw);
    if (!loc) loc = readSolidOwnerLocation(node);
    if (sc.stack.length >= MAX_STK && loc) break;
    node = sg(node, "owner");
  }
  if (!sc.component && loc?.file) sc.push(componentNameFromFile(loc.file));
  return sc.component || loc ? mkSrc("solid", sc.component, loc?.file || "", loc?.line ?? null, loc?.column ?? null, sc.stack, loc?.rawUrl || "") : null;
}

function parseQwikQrl(qrl) {
  const first = String(qrl || "").trim().split(/\r?\n/)[0].trim();
  if (!first) return null;
  const hashIdx = first.indexOf("#");
  const rawUrl = (hashIdx >= 0 ? first.slice(0, hashIdx) : first).replace(/\[[^\]]*\]$/, "").trim();
  const sym = hashIdx >= 0 ? first.slice(hashIdx + 1).replace(/\[[^\]]*\]$/, "").trim() : "";
  let component = "";
  if (sym) {
    const s = sym.replace(/_(?:component|on[A-Za-z0-9]+|s|h|ctx)_[A-Za-z0-9_$]+$/i, "").replace(/_[A-Za-z0-9]{8,}$/, "");
    const cand = s.split("_").find(isCompName) || s;
    if (isCompName(cand)) component = cand;
  }
  let file = "";
  if (rawUrl && /\.(?:[jt]sx?|mjs|cjs)(?:[?#].*)?$/i.test(rawUrl)) {
    const norm = normalizeSourcePath(rawUrl);
    if (norm && !/^q-[A-Za-z0-9_-]+\.js$/i.test(basenameOfPath(norm))) file = norm;
  }
  if (!component && file) component = componentNameFromFile(file);
  return component || file || rawUrl ? { component, file, rawUrl } : null;
}

function extractQwikSource(el) {
  let cur = el, isQwik = false, file = "", line = null, column = null, rawUrl = "";
  const sc = mkStack();

  for (let d = 0; cur && d < MAX_ANC; d += 1) {
    const qSrc = sa(cur, "q:source") || sa(cur, "data-qwik-source");
    if (qSrc) {
      isQwik = true;
      const p = parseLocationString(qSrc);
      if (p && !file) { file = p.file; line = p.line; column = p.column; rawUrl = qSrc; }
    }
    for (const a of ["q:renderFn", "q:renderfn", "on:click", "on:input", "on:submit", "on:change"]) {
      const v = sa(cur, a);
      if (!v) continue;
      isQwik = true;
      const p = parseQwikQrl(v);
      if (p) {
        if (p.component) sc.push(p.component);
        if (!file && p.file) file = p.file;
        if (!rawUrl && p.rawUrl) rawUrl = p.rawUrl;
      }
    }
    if (sa(cur, "q:id") || sa(cur, "q:container") || sa(cur, "q:sstyle") || sg(cur, "_qprops_")) isQwik = true;
    for (let sib = sg(cur, "previousSibling"), k = 0; sib && k < 6; sib = sg(sib, "previousSibling"), k += 1) {
      if (sg(sib, "nodeType") === 8) {
        const data = String(sg(sib, "data") || "").trim();
        if (data.startsWith("qv ")) {
          isQwik = true;
          const m = /\bq:key=([^\s]+)/.exec(data);
          if (m) sc.push(m[1].split(":")[0].replace(/[^A-Za-z0-9_$]/g, ""));
          break;
        }
      }
    }
    if (isQwik && sc.stack.length >= MAX_STK && file) break;
    cur = upDom(cur);
  }
  if (!isQwik) return null;
  if (!sc.component && file) sc.push(componentNameFromFile(file));
  return sc.component || file ? mkSrc("qwik", sc.component, file, line, column, sc.stack, rawUrl) : null;
}

function extractAttributeSource(el, customOnly = false) {
  let cur = el;
  for (let d = 0; cur && d < MAX_ANC; d += 1) {
    if (!customOnly) {
      const astroFile = sa(cur, "data-astro-source-file");
      if (astroFile) {
        const file = normalizeSourcePath(astroFile);
        const [lStr, cStr] = (sa(cur, "data-astro-source-loc") || "").split(":");
        return mkSrc("astro", sa(cur, "data-component") || componentNameFromFile(file), file, toPosInt(lStr), toPosInt(cStr));
      }
      const insp = sa(cur, "data-inspector-relative-path") || sa(cur, "data-source-file");
      if (insp) {
        const file = normalizeSourcePath(insp);
        const line = toPosInt(sa(cur, "data-inspector-line") || sa(cur, "data-source-line"));
        const col = toPosInt(sa(cur, "data-inspector-column") || sa(cur, "data-source-column"));
        const comp = sa(cur, "data-component") || sa(cur, "data-component-name") || componentNameFromFile(file);
        return mkSrc(frameworkFromExt(file), comp, file, line, col);
      }
      const combined = sa(cur, "data-source") || sa(cur, "data-source-loc") || sa(cur, "data-loc");
      if (combined) {
        const p = parseLocationString(combined);
        if (p) {
          const comp = sa(cur, "data-component") || sa(cur, "data-component-name") || componentNameFromFile(p.file);
          return mkSrc(frameworkFromExt(p.file), comp, p.file, p.line, p.column);
        }
      }
      const explicitComp = sa(cur, "data-component") || sa(cur, "data-component-name");
      if (explicitComp) return mkSrc("dom", explicitComp.slice(0, 80));
    }
    const tag = typeof sg(cur, "tagName") === "string" ? sg(cur, "tagName").toLowerCase() : "";
    if (tag.includes("-")) return mkSrc("web-component", tag);
    cur = upDom(cur);
  }
  return null;
}

function extractTestId(el) {
  if (!el) return { testId: "", testIdAttr: "" };
  for (let i = 0; i < TEST_ID_ATTRS.length; i += 1) {
    const attr = TEST_ID_ATTRS[i];
    const val = sa(el, attr);
    if (val) {
      return { testId: val.slice(0, 120), testIdAttr: attr };
    }
  }
  return { testId: "", testIdAttr: "" };
}

export function formatSourceLocation(file, line = null, column = null, { includeColumn = false } = {}) {
  if (!file) return "";
  if (Number.isFinite(line) && line > 0) {
    if (includeColumn && Number.isFinite(column) && column > 0) {
      return `${file}:${line}:${column}`;
    }
    return `${file}:${line}`;
  }
  return file;
}

const FRAMEWORK_LABELS = {
  vue: "Vue",
  svelte: "Svelte",
  angular: "Angular",
  solid: "SolidJS",
  qwik: "Qwik",
  astro: "Astro",
  "web-component": "Web Component",
};

export function frameworkDisplayName(framework, rsc = false) {
  if (framework === "next") return rsc ? "Next.js · RSC" : "Next.js";
  if (framework === "react") return rsc ? "React · RSC" : "React";
  return FRAMEWORK_LABELS[framework] || "";
}

export function formatSourceSummary(source) {
  if (!source || typeof source !== "object") return "";
  const comp = source.component ? `<${source.component}>` : "";
  const loc = source.shortLocation || source.location || "";
  if (comp && loc) return `${comp} · ${loc}`;
  if (loc) return loc;
  if (comp) return comp;
  if (source.testId) return `[${source.testIdAttr || "data-testid"}="${source.testId}"]`;
  return "";
}

export function hasSourceInfo(source) {
  if (!source || typeof source !== "object") return false;
  return Boolean(source.component || source.file || source.testId);
}

export function clearSourceCache(el = null) {
  if (!SOURCE_CACHE) return;
  if (el && typeof el === "object") {
    SOURCE_CACHE.delete(el);
    if (DOC_FW_CACHE) DOC_FW_CACHE.delete(el);
  }
}

function hasReactKeyOn(node) {
  if (!node || typeof node !== "object") return false;
  try {
    return Object.keys(node).some((k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$") || k.startsWith("__reactContainer$"));
  } catch {
    return false;
  }
}

const FW_PROBES = [
  ["react", ["__REACT_DEVTOOLS_GLOBAL_HOOK__", "__NEXT_DATA__", "__next_f", "React"], "[data-reactroot]", hasReactKeyOn, extractReactSource],
  ["vue", ["__VUE__", "__VUE_DEVTOOLS_GLOBAL_HOOK__", "__NUXT__", "Vue"], "[data-v-app],[data-v-inspector]", (n) => sg(n, "__vue_app__") || sg(n, "__vueParentComponent") || sg(n, "__vue__"), extractVueSource],
  ["svelte", ["__SVELTE__"], "", (n) => sg(n, "__svelte_meta"), extractSvelteSource],
  ["angular", ["getAllAngularRootElements"], "[ng-version]", (n) => sg(n, "__ngContext__"), extractAngularSource],
  ["solid", ["__SOLID_DEV__", "_$HY"], "", (n) => sg(n, "_$owner"), extractSolidSource],
  ["qwik", ["qwikloader", "qwikevents"], "[q\\:container]", (n) => sa(n, "q:id") || sa(n, "q:container"), extractQwikSource],
  ["attrs", [], SOURCE_ATTR_SELECTOR, null, null],
];

function probeDocumentFrameworks(doc, win) {
  if (!doc || typeof doc !== "object" || typeof doc.querySelector !== "function") return null;
  if (DOC_FW_CACHE && DOC_FW_CACHE.has(doc)) return DOC_FW_CACHE.get(doc);

  const active = new Set();
  const qs = (sel) => { try { return Boolean(sel && doc.querySelector(sel)); } catch { return false; } };
  const roots = [doc.body, doc.documentElement, doc.body?.firstElementChild, doc.getElementById?.("root"), doc.getElementById?.("__next"), doc.getElementById?.("app")];
  for (const [fw, wKeys, sel, nodeFn] of FW_PROBES) {
    if (wKeys.some((k) => sg(win, k)) || qs(sel) || (nodeFn && roots.some((n) => n && nodeFn(n)))) active.add(fw);
  }
  if (typeof sg(sg(win, "ng"), "getComponent") === "function") active.add("angular");
  if (DOC_FW_CACHE) DOC_FW_CACHE.set(doc, active);
  return active;
}

export function inspectElementSource(el, { fresh = false, win = typeof window !== "undefined" ? window : null } = {}) {
  if (!el || typeof el !== "object") return null;
  if (!fresh && SOURCE_CACHE && SOURCE_CACHE.has(el)) return SOURCE_CACHE.get(el);

  const doc = sg(el, "ownerDocument");
  const elWin = sg(doc, "defaultView") || win;
  if (fresh && doc && DOC_FW_CACHE) DOC_FW_CACHE.delete(doc);
  const active = probeDocumentFrameworks(doc, elWin);

  let detected = null;
  for (const [fw, , , nodeFn, extractFn] of FW_PROBES) {
    if (!extractFn) continue;
    // O(1) self-promotion catches lazy islands / micro-frontends mounted after initial probe
    if (active && !active.has(fw)) {
      if (nodeFn && nodeFn(el)) active.add(fw);
      else continue;
    }
    detected = extractFn(el, elWin);
    if (detected) break;
  }
  if (!detected) detected = extractAttributeSource(el, Boolean(active && !active.has("attrs")));

  const { testId, testIdAttr } = extractTestId(el);
  if (!detected && !testId) {
    if (SOURCE_CACHE) SOURCE_CACHE.set(el, null);
    return null;
  }

  const file = detected?.file || "";
  const shortFile = basenameOfPath(file);
  const line = detected?.line ?? null;
  const column = detected?.column ?? null;
  const rawUrl = typeof detected?.rawUrl === "string" && detected.rawUrl.trim() ? detected.rawUrl.trim().slice(0, 600) : "";

  const result = {
    framework: detected?.framework || "dom",
    component: detected?.component || "",
    file,
    shortFile,
    line,
    column,
    location: formatSourceLocation(file, line, column, { includeColumn: false }),
    shortLocation: formatSourceLocation(shortFile, line, column, { includeColumn: false }),
    ...(rawUrl ? { rawUrl } : {}),
    testId,
    testIdAttr,
    rsc: Boolean(detected?.rsc),
    stack: Array.isArray(detected?.stack) ? detected.stack.slice(0, MAX_STK) : [],
  };

  if (SOURCE_CACHE) SOURCE_CACHE.set(el, result);
  return result;
}
