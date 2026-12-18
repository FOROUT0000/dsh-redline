// SPDX-License-Identifier: MIT
// Sanitized React (18/19) & Vue (2/3) dev-build component props & state snapshot extractor.
// Designed for zero layout thrash, zero secret/PII leakage, cycle safety, and compact LLM-ready notation
// (e.g., variant="ghost", size="sm", isLoading=true, items=[Array(3)]).

const MAX_DOM_ANCESTORS = 6;
const MAX_FIBER_HOPS = 28;
const MAX_VUE_HOPS = 16;
const MAX_HOOKS = 16;
const MAX_STRING_LEN = 42;
const MAX_PROPS_DEFAULT = 10;
const MAX_STATE_DEFAULT = 6;

const SKIP_PROP_KEYS = new Set([
  "children",
  "key",
  "ref",
  "style",
  "className",
  "class",
  "dangerouslySetInnerHTML",
  "suppressContentEditableWarning",
  "suppressHydrationWarning",
  "__source",
  "__self",
  "$$typeof",
]);

const INTERNAL_COMP_NAMES = new Set(
  "Fragment Suspense SuspenseList StrictMode Profiler Provider Consumer ContextProvider ContextConsumer Anonymous anonymous default Default Root ServerRoot AppRouter Router OuterLayoutRouter InnerLayoutRouter InnerScrollAndFocusHandler ScrollAndFocusHandler RenderFromTemplateContext TemplateContext SegmentBoundary SegmentViewNode LayoutRouter RedirectBoundary RedirectErrorBoundary NotFoundBoundary NotFoundErrorBoundary ErrorBoundary ErrorBoundaryHandler HotReload ReactDevOverlay PathnameContextProviderAdapter SearchParamsContextProviderAdapter GlobalError ClientSegmentRoot ServerInsertedHTMLProvider HTTPAccessFallbackBoundary HTTPAccessFallbackErrorBoundary LoadingBoundary MetadataBoundary ViewportBoundary Transition TransitionGroup KeepAlive Teleport RouterView NuxtPage NuxtLayout NuxtRoot ClientOnly".split(" ")
);

// Keys that commonly carry credentials, tokens, or PII — never emit raw values.
const SENSITIVE_KEY_RE =
  /(?:pass(?:word|wd)?|pwd|secret|token|jwt|auth(?:orization)?|api[-_]?key|private[-_]?key|access[-_]?key|client[-_]?secret|session(?:id)?|cookie|csrf|xsrf|credit[-_]?card|card[-_]?num|cvv|cvc|ssn|cpf|cnpj|tax[-_]?id|bearer|credential|signature|email|e[-_]?mail|phone|tel(?:ephone)?|mobile|street|address|dob|birth)/i;

// Sensitive value patterns (JWT, API keys, Bearer/Basic, emails, card numbers, query secrets)
const SENSITIVE_VALUE_RE =
  /(?:\b(?:Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*|\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b|\b(?:sk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{12,}|pk_(?:live|test)_[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z\-_]{20,}|gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|xox[baprs]-[A-Za-z0-9-]{10,}|dsh_(?:live|sec)_[A-Za-z0-9_-]{8,})\b|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:\b\d{4}[-\s]?){3}\d{4}\b|[?&](?:token|access_token|api_key|apikey|secret|password|auth|jwt)=[^&#\s]+)/i;

// High-signal UI branch keys prioritized first when trimming to budget
const PRIORITY_KEY_RE =
  /^(?:variant|size|state|status|mode|type|kind|theme|tone|intent|color|align|placement|position|orientation|layout|view|tab|activeTab|step|stage|env|role|plan|tier|disabled|loading|isLoading|pending|isPending|open|isOpen|expanded|isExpanded|collapsed|active|isActive|selected|isSelected|checked|isChecked|error|hasError|invalid|isInvalid|empty|isEmpty|visible|hidden|readonly|readOnly|required|multiple|compact|dense|fullWidth|items|count|total)$/i;

function safeGet(obj, key) {
  if (!obj || (typeof obj !== "object" && typeof obj !== "function")) return undefined;
  try {
    return obj[key];
  } catch {
    return undefined;
  }
}

function safeKeys(obj) {
  if (!obj || typeof obj !== "object") return [];
  try {
    return Object.keys(obj);
  } catch {
    return [];
  }
}

function isUserCompName(name) {
  if (typeof name !== "string") return false;
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 80) return false;
  if (trimmed.startsWith("_") || trimmed.startsWith("$")) return false;
  if (INTERNAL_COMP_NAMES.has(trimmed)) return false;
  if (/^(?:Proxy|Bound|Anonymous|Object|Function|Module)\b/.test(trimmed)) return false;
  if (trimmed.includes("-")) return /^[a-z][a-z0-9]*-[a-z][a-z0-9-]*$/.test(trimmed);
  return /^[A-Z][A-Za-z0-9_$]*$/.test(trimmed);
}

function unwrapReactTypeName(type) {
  if (!type) return "";
  if (typeof type === "function") return safeGet(type, "displayName") || safeGet(type, "name") || "";
  if (typeof type === "object") {
    const direct = safeGet(type, "displayName") || safeGet(type, "name");
    if (typeof direct === "string" && direct) return direct;
    const render = safeGet(type, "render");
    if (render) {
      const rName = safeGet(render, "displayName") || safeGet(render, "name");
      if (typeof rName === "string" && rName) return rName;
    }
    const inner = safeGet(type, "type");
    if (inner) return unwrapReactTypeName(inner);
  }
  return "";
}

function nextDomAncestor(node) {
  const parent = safeGet(node, "parentElement");
  if (parent) return parent;
  const getRoot = safeGet(node, "getRootNode");
  if (typeof getRoot === "function") {
    try {
      const root = getRoot.call(node);
      const host = root && root !== node ? safeGet(root, "host") : null;
      if (host && safeGet(host, "nodeType") === 1) return host;
    } catch {
      /* ignore */
    }
  }
  return null;
}

export function isSensitiveKey(key) {
  return typeof key === "string" && SENSITIVE_KEY_RE.test(key);
}

export function isSensitiveStringValue(str) {
  if (typeof str !== "string" || !str) return false;
  if (SENSITIVE_VALUE_RE.test(str)) return true;
  // Long opaque hex / base64url token (>= 36 chars, no spaces)
  const trimmed = str.trim();
  if (trimmed.length >= 36 && !/\s/.test(trimmed) && /^[A-Za-z0-9+/=_-]+$/.test(trimmed) && /\d/.test(trimmed) && /[A-Za-z]/.test(trimmed)) {
    return true;
  }
  return false;
}

function cleanInlineString(str, maxLen = MAX_STRING_LEN) {
  const flat = str.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
  if (flat.length <= maxLen) return flat;
  return `${flat.slice(0, maxLen - 1)}…`;
}

function isReactElement(val) {
  const t = safeGet(val, "$$typeof");
  if (typeof t === "symbol") {
    const desc = String(t);
    return desc.includes("react.element") || desc.includes("react.transitional.element");
  }
  return false;
}

function isDomNode(val) {
  const nt = safeGet(val, "nodeType");
  return typeof nt === "number" && (nt === 1 || nt === 3 || nt === 9 || nt === 11);
}

/**
 * Formats any JS value into a compact, safe, non-recursive display string.
 * Returns { text, redacted, skip }.
 */
export function formatSanitizedValue(rawVal, key = "", seen = new WeakSet(), depth = 0) {
  if (isSensitiveKey(key)) {
    if (rawVal === undefined || rawVal === null || rawVal === "") {
      return { text: "", redacted: false, skip: true };
    }
    return { text: '"[redacted]"', redacted: true, skip: false };
  }

  // Unwrap Vue 3 Ref/ComputedRef ({ __v_isRef: true, value })
  let val = rawVal;
  if (val && typeof val === "object" && safeGet(val, "__v_isRef") === true) {
    val = safeGet(val, "value");
  }

  if (val === undefined) return { text: "", redacted: false, skip: true };
  if (val === null) return { text: "null", redacted: false, skip: false };

  const kind = typeof val;
  if (kind === "boolean") return { text: val ? "true" : "false", redacted: false, skip: false };
  if (kind === "number") {
    if (!Number.isFinite(val)) return { text: "", redacted: false, skip: true };
    return { text: String(Number.isInteger(val) ? val : Number(val.toFixed(3))), redacted: false, skip: false };
  }
  if (kind === "bigint") return { text: `${val}n`, redacted: false, skip: false };
  if (kind === "string") {
    if (isSensitiveStringValue(val)) return { text: '"[redacted]"', redacted: true, skip: false };
    return { text: JSON.stringify(cleanInlineString(val, MAX_STRING_LEN)), redacted: false, skip: false };
  }
  if (kind === "function" || kind === "symbol") {
    return { text: "", redacted: false, skip: true };
  }

  // Object types — guard cycles
  if (seen.has(val)) return { text: "[Circular]", redacted: false, skip: false };

  if (Array.isArray(val)) {
    const len = val.length;
    if (len === 0) return { text: "[]", redacted: false, skip: false };
    return { text: `[Array(${len})]`, redacted: false, skip: false };
  }

  if (isReactElement(val)) {
    const elType = safeGet(val, "type");
    const name = typeof elType === "string" ? elType : unwrapReactTypeName(elType) || "Element";
    return { text: `<${name} />`, redacted: false, skip: false };
  }

  if (safeGet(val, "__v_isVNode") === true) {
    const elType = safeGet(val, "type");
    const name = typeof elType === "string" ? elType : safeGet(elType, "name") || safeGet(elType, "__name") || "VNode";
    return { text: `<${name} />`, redacted: false, skip: false };
  }

  if (isDomNode(val)) {
    const tag = String(safeGet(val, "tagName") || "node").toLowerCase();
    return { text: `<${tag}>`, redacted: false, skip: false };
  }

  if (val instanceof Date) {
    const iso = Number.isNaN(val.getTime()) ? "Invalid" : val.toISOString().slice(0, 10);
    return { text: `Date(${iso})`, redacted: false, skip: false };
  }
  if (val instanceof RegExp) {
    return { text: cleanInlineString(String(val), 28), redacted: false, skip: false };
  }
  if (val instanceof Map) return { text: `Map(${val.size})`, redacted: false, skip: false };
  if (val instanceof Set) return { text: `Set(${val.size})`, redacted: false, skip: false };
  if (typeof Promise === "function" && val instanceof Promise) return { text: "[Promise]", redacted: false, skip: false };
  if (val instanceof Error) {
    const msg = cleanInlineString(String(safeGet(val, "message") || "Error"), 32);
    return { text: `Error(${JSON.stringify(isSensitiveStringValue(msg) ? "[redacted]" : msg)})`, redacted: false, skip: false };
  }

  // Plain object shallow summary
  seen.add(val);
  const keys = safeKeys(val).filter((k) => !k.startsWith("__") && !k.startsWith("$"));
  if (keys.length === 0) return { text: "{}", redacted: false, skip: false };

  if (depth >= 1) {
    return { text: `{Object(${keys.length})}`, redacted: false, skip: false };
  }

  let redacted = false;
  const parts = [];
  for (let i = 0; i < keys.length && parts.length < 3; i += 1) {
    const k = keys[i];
    const sub = formatSanitizedValue(safeGet(val, k), k, seen, depth + 1);
    if (sub.redacted) redacted = true;
    if (sub.skip) continue;
    parts.push(`${k}: ${sub.text}`);
  }
  if (parts.length === 0) return { text: `{Object(${keys.length})}`, redacted, skip: false };
  const suffix = keys.length > parts.length ? ", …" : "";
  return { text: `{${parts.join(", ")}${suffix}}`, redacted, skip: false };
}

function collectSanitizedEntries(rawObj, { maxEntries, skipEventHandlers = true } = {}) {
  const keys = safeKeys(rawObj);
  if (!keys.length) return { entries: [], redactedCount: 0, totalKeys: 0 };

  const candidates = [];
  let redactedCount = 0;

  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    if (!k || k.length > 48 || k.startsWith("__") || k.startsWith("$") || SKIP_PROP_KEYS.has(k)) continue;

    // Sensitive key check BEFORE reading deeply
    if (isSensitiveKey(k)) {
      const v = safeGet(rawObj, k);
      if (v !== undefined && v !== null && v !== "") redactedCount += 1;
      continue;
    }

    const val = safeGet(rawObj, k);
    if (val === undefined) continue;
    if (skipEventHandlers && typeof val === "function") continue;
    if (skipEventHandlers && /^on[A-Z]/.test(k) && typeof val === "function") continue;

    const formatted = formatSanitizedValue(val, k, new WeakSet(), 0);
    if (formatted.redacted) {
      redactedCount += 1;
      continue;
    }
    if (formatted.skip || !formatted.text) continue;

    const priority = PRIORITY_KEY_RE.test(k) ? 0 : typeof val === "boolean" || typeof val === "number" || typeof val === "string" ? 1 : 2;
    candidates.push({ key: k, value: formatted.text, priority, order: i });
  }

  candidates.sort((a, b) => a.priority - b.priority || a.order - b.order);
  const entries = candidates.slice(0, maxEntries).map(({ key, value }) => ({ key, value }));
  return { entries, redactedCount, totalKeys: candidates.length };
}

function findReactFiberOnEl(el) {
  const keys = safeKeys(el);
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    if (k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$")) {
      return safeGet(el, k) || null;
    }
  }
  return null;
}

function isUserReactComponentFiber(fiber) {
  if (!fiber || typeof fiber !== "object") return false;
  const type = safeGet(fiber, "type");
  if (!type || typeof type === "string") return false;
  const name = unwrapReactTypeName(type);
  return isUserCompName(name);
}

function extractReactHooksState(fiber, { maxEntries }) {
  const mState = safeGet(fiber, "memoizedState");
  if (!mState || typeof mState !== "object") return { entries: [], redactedCount: 0 };

  // Class component: memoizedState is plain state object (no hook .queue/.next chain unless user named it so)
  const stateNode = safeGet(fiber, "stateNode");
  if (stateNode && typeof stateNode === "object" && typeof safeGet(stateNode, "setState") === "function") {
    return collectSanitizedEntries(mState, { maxEntries, skipEventHandlers: true });
  }

  // Function component: walk hooks linked list (memoizedState -> next)
  const debugHookTypes = Array.isArray(safeGet(fiber, "_debugHookTypes")) ? safeGet(fiber, "_debugHookTypes") : null;
  const rawStateMap = {};
  let hook = mState;
  let idx = 0;
  let stateIdx = 0;
  let redactedCount = 0;

  while (hook && typeof hook === "object" && idx < MAX_HOOKS) {
    const queue = safeGet(hook, "queue");
    const hookType = debugHookTypes ? debugHookTypes[idx] : "";
    const isStateHook =
      (queue && typeof queue === "object" && typeof safeGet(queue, "dispatch") === "function") ||
      hookType === "useState" ||
      hookType === "useReducer";

    if (isStateHook) {
      const val = safeGet(hook, "memoizedState");
      const label =
        typeof safeGet(hook, "debugLabel") === "string" && safeGet(hook, "debugLabel").trim()
          ? safeGet(hook, "debugLabel").trim().slice(0, 32)
          : "";

      if (val && typeof val === "object" && !Array.isArray(val) && !isReactElement(val) && !isDomNode(val) && !(val instanceof Date) && !(val instanceof Map) && !(val instanceof Set)) {
        // Plain object state (e.g. useReducer or form/modal state): unpack its keys directly
        const sub = collectSanitizedEntries(val, { maxEntries: maxEntries - Object.keys(rawStateMap).length });
        redactedCount += sub.redactedCount;
        for (const item of sub.entries) {
          if (!(item.key in rawStateMap)) rawStateMap[item.key] = item.value;
        }
      } else if (val !== undefined && typeof val !== "function") {
        const key = label || `state[${stateIdx}]`;
        const formatted = formatSanitizedValue(val, key, new WeakSet(), 0);
        if (formatted.redacted) {
          redactedCount += 1;
        } else if (!formatted.skip && formatted.text) {
          rawStateMap[key] = formatted.text;
        }
      }
      stateIdx += 1;
    }

    hook = safeGet(hook, "next");
    idx += 1;
  }

  const entries = Object.entries(rawStateMap)
    .slice(0, maxEntries)
    .map(([key, value]) => ({ key, value }));
  return { entries, redactedCount };
}

function extractReactComponentSnapshot(el, { maxProps, maxState }) {
  let cur = el;
  let hostFiber = null;
  for (let d = 0; cur && d < MAX_DOM_ANCESTORS; d += 1) {
    hostFiber = findReactFiberOnEl(cur);
    if (hostFiber) break;
    cur = nextDomAncestor(cur);
  }
  if (!hostFiber) return null;

  // Prefer nearest user component fiber via _debugOwner first, then fiber.return chain
  let compFiber = null;
  const dbgOwner = safeGet(hostFiber, "_debugOwner");
  if (isUserReactComponentFiber(dbgOwner)) {
    compFiber = dbgOwner;
  }
  if (!compFiber) {
    let f = safeGet(hostFiber, "return");
    for (let h = 0; f && h < MAX_FIBER_HOPS; h += 1) {
      if (isUserReactComponentFiber(f)) {
        compFiber = f;
        break;
      }
      f = safeGet(f, "return");
    }
  }
  if (!compFiber) return null;

  const compName = unwrapReactTypeName(safeGet(compFiber, "type"));
  const rawProps = safeGet(compFiber, "memoizedProps") || safeGet(compFiber, "pendingProps");
  const propsRes = rawProps && typeof rawProps === "object"
    ? collectSanitizedEntries(rawProps, { maxEntries: maxProps, skipEventHandlers: true })
    : { entries: [], redactedCount: 0, totalKeys: 0 };

  const stateRes = extractReactHooksState(compFiber, { maxEntries: maxState });

  const redactedCount = propsRes.redactedCount + stateRes.redactedCount;
  if (propsRes.entries.length === 0 && stateRes.entries.length === 0 && redactedCount === 0) {
    return null;
  }

  return {
    framework: "react",
    component: compName,
    props: propsRes.entries,
    state: stateRes.entries,
    redactedCount,
    truncatedProps: Math.max(0, propsRes.totalKeys - propsRes.entries.length),
  };
}

function extractVueComponentSnapshot(el, { maxProps, maxState }) {
  let cur = el;
  let v3 = null;
  let v2 = null;
  for (let d = 0; cur && d < MAX_DOM_ANCESTORS; d += 1) {
    const c3 = safeGet(cur, "__vueParentComponent");
    if (c3 && typeof c3 === "object") {
      v3 = c3;
      break;
    }
    const c2 = safeGet(cur, "__vue__");
    if (c2 && typeof c2 === "object") {
      v2 = c2;
      break;
    }
    cur = nextDomAncestor(cur);
  }

  if (v3) {
    let node = v3;
    let targetComp = null;
    let compName = "";
    for (let h = 0; node && h < MAX_VUE_HOPS; h += 1) {
      const type = safeGet(node, "type");
      const name = safeGet(type, "name") || safeGet(type, "__name") || safeGet(type, "displayName") || "";
      if (isUserCompName(name)) {
        targetComp = node;
        compName = name;
        break;
      }
      if (!targetComp && (safeKeys(safeGet(node, "props")).length > 0 || safeKeys(safeGet(node, "setupState")).length > 0)) {
        targetComp = node;
        compName = name || "VueComponent";
      }
      node = safeGet(node, "parent");
    }
    if (!targetComp) return null;

    const rawProps = safeGet(targetComp, "props");
    const propsRes = rawProps && typeof rawProps === "object"
      ? collectSanitizedEntries(rawProps, { maxEntries: maxProps, skipEventHandlers: true })
      : { entries: [], redactedCount: 0, totalKeys: 0 };

    // Merge Composition API setupState + Options API data (skipping keys already shown in props)
    const rawState = {};
    const propSet = new Set(propsRes.entries.map((p) => p.key));
    const setupState = safeGet(targetComp, "setupState");
    if (setupState && typeof setupState === "object") {
      for (const k of safeKeys(setupState)) {
        if (!propSet.has(k)) rawState[k] = safeGet(setupState, k);
      }
    }
    const dataObj = safeGet(targetComp, "data");
    if (dataObj && typeof dataObj === "object") {
      for (const k of safeKeys(dataObj)) {
        if (!propSet.has(k) && !(k in rawState)) rawState[k] = safeGet(dataObj, k);
      }
    }
    const stateRes = collectSanitizedEntries(rawState, { maxEntries: maxState, skipEventHandlers: true });

    const redactedCount = propsRes.redactedCount + stateRes.redactedCount;
    if (propsRes.entries.length === 0 && stateRes.entries.length === 0 && redactedCount === 0) {
      return null;
    }

    return {
      framework: "vue",
      component: compName,
      props: propsRes.entries,
      state: stateRes.entries,
      redactedCount,
      truncatedProps: Math.max(0, propsRes.totalKeys - propsRes.entries.length),
    };
  }

  if (v2) {
    const opts = safeGet(v2, "$options");
    const compName = safeGet(opts, "name") || safeGet(opts, "_componentTag") || "VueComponent";
    const rawProps = safeGet(v2, "$props") || safeGet(v2, "_props");
    const rawData = safeGet(v2, "$data") || safeGet(v2, "_data");
    const propsRes = rawProps && typeof rawProps === "object"
      ? collectSanitizedEntries(rawProps, { maxEntries: maxProps, skipEventHandlers: true })
      : { entries: [], redactedCount: 0, totalKeys: 0 };
    const stateRes = rawData && typeof rawData === "object"
      ? collectSanitizedEntries(rawData, { maxEntries: maxState, skipEventHandlers: true })
      : { entries: [], redactedCount: 0, totalKeys: 0 };
    const redactedCount = propsRes.redactedCount + stateRes.redactedCount;
    if (propsRes.entries.length === 0 && stateRes.entries.length === 0 && redactedCount === 0) {
      return null;
    }
    return {
      framework: "vue",
      component: compName,
      props: propsRes.entries,
      state: stateRes.entries,
      redactedCount,
      truncatedProps: Math.max(0, propsRes.totalKeys - propsRes.entries.length),
    };
  }

  return null;
}

/**
 * Extracts a compact, sanitized props & state snapshot from React (18/19) or Vue (2/3) dev builds.
 */
export function extractComponentSnapshot(el, { smartContextBudget = true } = {}) {
  if (!el || typeof el !== "object") return null;
  const maxProps = smartContextBudget ? 8 : MAX_PROPS_DEFAULT;
  const maxState = smartContextBudget ? 4 : MAX_STATE_DEFAULT;
  return (
    extractReactComponentSnapshot(el, { maxProps, maxState }) ||
    extractVueComponentSnapshot(el, { maxProps, maxState }) ||
    null
  );
}

export function formatSnapshotEntries(entries) {
  if (!Array.isArray(entries) || entries.length === 0) return "";
  return entries
    .filter((e) => e && typeof e.key === "string" && typeof e.value === "string" && e.key && e.value)
    .map((e) => `${e.key}=${e.value}`)
    .join(", ");
}

export function formatComponentSnapshotSummary(snap) {
  if (!snap || typeof snap !== "object") return "";
  const p = formatSnapshotEntries(snap.props);
  const s = formatSnapshotEntries(snap.state);
  if (p && s) return `${p} · state: ${s}`;
  return p || (s ? `state: ${s}` : "");
}
