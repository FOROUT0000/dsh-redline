const GENERIC_AREA_SEGMENTS = new Set([
  "html",
  "body",
  "main",
  "div",
  "span",
  "p",
  "ul",
  "ol",
  "li",
]);

const SEMANTIC_AREA_TAGS = new Set([
  "section",
  "article",
  "header",
  "footer",
  "nav",
  "aside",
  "form",
  "dialog",
  "table",
  "fieldset",
]);

function cleanLine(value, maxLen = 300) {
  if (typeof value !== "string") return "";
  return value.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, maxLen);
}

export function redactSensitiveText(input, maxLen = 320) {
  if (typeof input !== "string" || input.length === 0) return "";
  const scrubbed = input
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*/gi, "$1 [redacted]")
    .replace(/\b(sk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{12,}|pk_(?:live|test)_[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z\-_]{20,}|gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|xox[baprs]-[A-Za-z0-9-]{10,}|dsh_(?:live|sec)_[A-Za-z0-9_-]{10,})\b/g, "[redacted-key]")
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}\b/g, "[redacted-jwt]")
    .replace(/([?&](?:token|access_token|refresh_token|id_token|key|apikey|api_key|secret|client_secret|auth|authorization|password|passwd|pwd|session|sessionid|sig|signature|jwt)=)[^&#\s]+/gi, "$1[redacted]")
    .replace(/(\b(?:authorization|api[-_]?key|secret|password|passwd|access[-_]?token|refresh[-_]?token)\b\s*[:=]\s*["']?)([^\s"',;}{]+)/gi, "$1[redacted]");
  return cleanLine(scrubbed, maxLen);
}

export function sanitizeDomContext(raw) {
  if (!raw || typeof raw !== "object") return null;
  const html = typeof raw.html === "string" ? cleanLine(raw.html, 1400) : "";
  const parentTag = typeof raw.parentTag === "string" ? cleanLine(raw.parentTag, 160) : "";
  const regionSelector = typeof raw.regionSelector === "string" ? cleanLine(raw.regionSelector, 200) : "";
  const classes = Array.isArray(raw.classes)
    ? raw.classes
        .filter((c) => typeof c === "string")
        .map((c) => cleanLine(c, 80))
        .filter((c) => c !== "" && !c.startsWith("dsh-redline-") && !c.startsWith("lr-"))
        .slice(0, 12)
    : [];
  const tokens = Array.isArray(raw.tokens)
    ? raw.tokens
        .filter((t) => typeof t === "string")
        .map((t) => cleanLine(t, 120))
        .filter(Boolean)
        .slice(0, 10)
    : [];

  let computed = null;
  if (raw.computed && typeof raw.computed === "object" && !Array.isArray(raw.computed)) {
    const cleanComputed = {};
    let count = 0;
    for (const [k, v] of Object.entries(raw.computed)) {
      if (count >= 24) break;
      const prop = cleanLine(k, 40);
      const val = cleanLine(String(v ?? ""), 80);
      if (prop && val) {
        cleanComputed[prop] = val;
        count += 1;
      }
    }
    if (count > 0) computed = cleanComputed;
  }

  if (!html && !parentTag && !regionSelector && classes.length === 0 && tokens.length === 0 && !computed) {
    return null;
  }

  const out = {
    mode: raw.mode === "full" ? "full" : "smart",
  };
  if (html) out.html = html;
  if (parentTag) out.parentTag = parentTag;
  if (regionSelector) out.regionSelector = regionSelector;
  if (classes.length > 0) out.classes = classes;
  if (tokens.length > 0) out.tokens = tokens;
  if (computed) out.computed = computed;
  return out;
}

export function sanitizeRecentErrors(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const kind = ["console", "runtime", "network"].includes(item.kind) ? item.kind : "runtime";
    const message = redactSensitiveText(typeof item.message === "string" ? item.message : "", 280);
    if (!message) continue;
    const method = typeof item.method === "string" ? cleanLine(item.method, 12).toUpperCase() : "";
    const url = typeof item.url === "string" ? redactSensitiveText(item.url, 240) : "";
    const status = Number.isFinite(Number(item.status)) ? Math.max(0, Math.min(999, Math.round(Number(item.status)))) : undefined;
    const ageMs = Number.isFinite(Number(item.ageMs)) ? Math.max(0, Math.min(60_000, Math.round(Number(item.ageMs)))) : 0;
    const count = Number.isFinite(Number(item.count)) && Number(item.count) > 1 ? Math.min(99, Math.round(Number(item.count))) : undefined;
    const source = typeof item.source === "string" ? redactSensitiveText(item.source, 140) : "";

    const key = `${kind}|${method}|${url}|${status ?? ""}|${message}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const clean = { kind, ageMs, message };
    if (method) clean.method = method;
    if (url) clean.url = url;
    if (status !== undefined) clean.status = status;
    if (count !== undefined) clean.count = count;
    if (source) clean.source = source;
    out.push(clean);
    if (out.length >= 8) break;
  }
  return out;
}

function shortSourceFile(filePath) {
  const norm = String(filePath || "").replace(/\\/g, "/").trim();
  if (!norm) return "";
  const parts = norm.split("/").filter(Boolean);
  if (parts.length <= 3) return norm;
  return parts.slice(-3).join("/");
}

function isMeaningfulAreaSegment(seg) {
  const clean = String(seg || "").trim();
  if (!clean) return false;
  const lower = clean.toLowerCase();
  if (GENERIC_AREA_SEGMENTS.has(lower)) return false;
  if (clean.includes("#") || /\[data-(?:testid|test-id|component|slot)=/i.test(clean)) return true;
  const tagMatch = /^([a-zA-Z][a-zA-Z0-9-]*)/.exec(lower);
  const tag = tagMatch ? tagMatch[1] : "";
  if (SEMANTIC_AREA_TAGS.has(tag)) return true;
  if (clean.includes(".") && tag !== "html" && tag !== "body" && tag !== "main") return true;
  return false;
}

function extractAreaSelector(selector) {
  if (typeof selector !== "string") return "";
  const trimmed = selector.trim();
  if (!trimmed || trimmed === "canvas:drawing") return "";
  const segments = trimmed.split(/\s*>\s*/).map((s) => s.trim()).filter(Boolean);
  if (segments.length < 2) return "";
  const ancestors = segments.slice(0, -1);

  // 1. Prefer nearest semantic landmark/card container (article, section, form, dialog, aside, etc.)
  for (let i = ancestors.length - 1; i >= 0; i -= 1) {
    const seg = ancestors[i];
    const tagMatch = /^([a-zA-Z][a-zA-Z0-9-]*)/.exec(seg.toLowerCase());
    if (tagMatch && SEMANTIC_AREA_TAGS.has(tagMatch[1])) {
      return seg;
    }
  }
  // 2. Otherwise prefer nearest ancestor with an explicit #id or data-testid/data-component
  for (let i = ancestors.length - 1; i >= 0; i -= 1) {
    const seg = ancestors[i];
    if (seg.includes("#") || /\[data-(?:testid|test-id|component)=/i.test(seg)) {
      return seg;
    }
  }
  // 3. Fallback to deepest meaningful classed ancestor
  let bestIndex = -1;
  for (let i = ancestors.length - 1; i >= 0; i -= 1) {
    if (isMeaningfulAreaSegment(ancestors[i])) {
      bestIndex = i;
      break;
    }
  }
  if (bestIndex < 0) return "";
  const candidate = ancestors[bestIndex];
  const start = Math.max(0, bestIndex - 1);
  const slice = ancestors.slice(start, bestIndex + 1).filter((s) => !GENERIC_AREA_SEGMENTS.has(s.toLowerCase()));
  return (slice.length > 0 ? slice : [candidate]).join(" > ");
}

export function resolvePinGroupInfo(pin) {
  if (!pin || typeof pin !== "object") return null;
  if (pin.tag === "canvas" || pin.selector === "canvas:drawing" || pin.kind === "draw") {
    return null;
  }
  const srcFile = typeof pin.source?.file === "string" ? pin.source.file.trim().replace(/\\/g, "/") : "";
  const compName = cleanLine(
    typeof pin.source?.component === "string" && pin.source.component.trim()
      ? pin.source.component
      : typeof pin.component === "string"
        ? pin.component
        : "",
    120
  );
  if (srcFile) {
    const shortFile = shortSourceFile(srcFile);
    return {
      kind: "file",
      key: `file:${srcFile.toLowerCase()}`,
      label: compName ? `<${compName}> (${shortFile})` : shortFile,
      file: srcFile,
      component: compName,
      areaSelector: "",
    };
  }
  if (compName) {
    return {
      kind: "component",
      key: `component:${compName.toLowerCase()}`,
      label: `<${compName}>`,
      file: "",
      component: compName,
      areaSelector: "",
    };
  }
  const domRegion = typeof pin.domContext?.regionSelector === "string" ? cleanLine(pin.domContext.regionSelector, 200) : "";
  const areaSelector = domRegion || extractAreaSelector(pin.selector);
  if (areaSelector) {
    return {
      kind: "area",
      key: `area:${areaSelector.toLowerCase()}`,
      label: areaSelector,
      file: "",
      component: "",
      areaSelector,
    };
  }
  return null;
}

function resolvePinAreaInfo(pin) {
  if (!pin || typeof pin !== "object") return null;
  if (pin.tag === "canvas" || pin.selector === "canvas:drawing" || pin.kind === "draw") {
    return null;
  }
  const domRegion = typeof pin.domContext?.regionSelector === "string" ? cleanLine(pin.domContext.regionSelector, 200) : "";
  const areaSelector = domRegion || extractAreaSelector(pin.selector);
  if (!areaSelector) return null;
  return {
    kind: "area",
    key: `area:${areaSelector.toLowerCase()}`,
    label: areaSelector,
    file: "",
    component: "",
    areaSelector,
  };
}

function findSharedStackComponent(members) {
  if (!Array.isArray(members) || members.length < 2) return "";
  const stacks = members
    .map((m) => (Array.isArray(m.source?.stack) ? m.source.stack.filter((s) => typeof s === "string" && s.trim()) : []))
    .filter((s) => s.length > 0);
  if (stacks.length < 2) return "";
  const first = stacks[0];
  const restSets = stacks.slice(1).map((s) => new Set(s));
  for (const name of first) {
    if (restSets.every((set) => set.has(name))) {
      return cleanLine(name, 120);
    }
  }
  return "";
}

export function clusterPinsForHandoff(activePins, options = {}) {
  const list = Array.isArray(activePins) ? activePins.filter((p) => p && typeof p === "object") : [];
  const groupByComponent = options.groupByComponent !== false;

  const componentCounts = new Map();
  const pinGroupMeta = new Map();

  if (groupByComponent) {
    // Pass 1: exact source file / exact component / direct area
    for (const pin of list) {
      if (typeof pin.groupId === "string" && pin.groupId !== "") continue;
      const info = resolvePinGroupInfo(pin);
      if (!info) continue;
      pinGroupMeta.set(pin, info);
      componentCounts.set(info.key, (componentCounts.get(info.key) || 0) + 1);
    }

    // Pass 2: cluster remaining singletons that share the same enclosing UI region (e.g. sibling sub-components inside one card)
    const fallbackAreaMeta = new Map();
    const fallbackAreaCounts = new Map();
    for (const pin of list) {
      if (typeof pin.groupId === "string" && pin.groupId !== "") continue;
      const existing = pinGroupMeta.get(pin);
      if (existing && (componentCounts.get(existing.key) || 0) >= 2) continue;
      const areaInfo = resolvePinAreaInfo(pin);
      if (!areaInfo) continue;
      fallbackAreaMeta.set(pin, areaInfo);
      fallbackAreaCounts.set(areaInfo.key, (fallbackAreaCounts.get(areaInfo.key) || 0) + 1);
    }
    for (const [pin, areaInfo] of fallbackAreaMeta.entries()) {
      if ((fallbackAreaCounts.get(areaInfo.key) || 0) >= 2) {
        pinGroupMeta.set(pin, areaInfo);
        componentCounts.set(areaInfo.key, fallbackAreaCounts.get(areaInfo.key));
      }
    }
  }

  const emittedManual = new Set();
  const emittedComponent = new Set();
  const clusters = [];

  for (const pin of list) {
    if (typeof pin.groupId === "string" && pin.groupId !== "") {
      if (emittedManual.has(pin.groupId)) continue;
      emittedManual.add(pin.groupId);
      const members = list.filter((m) => m.groupId === pin.groupId);
      clusters.push({
        kind: "manual-group",
        groupId: pin.groupId,
        pins: members,
      });
      continue;
    }

    const info = groupByComponent ? pinGroupMeta.get(pin) : null;
    if (info && (componentCounts.get(info.key) || 0) >= 2) {
      if (emittedComponent.has(info.key)) continue;
      emittedComponent.add(info.key);
      const members = list.filter((m) => {
        if (typeof m.groupId === "string" && m.groupId !== "") return false;
        const mInfo = pinGroupMeta.get(m);
        return Boolean(mInfo && mInfo.key === info.key);
      });
      const sharedStackComp = info.kind === "area" ? findSharedStackComponent(members) : "";
      const mergedComponent =
        sharedStackComp ||
        (info.kind === "area" ? "" : members.find((m) => m.source?.component)?.source?.component || info.component || "");
      const mergedFile = info.kind === "area" ? "" : members.find((m) => m.source?.file)?.source?.file || info.file || "";
      const groupLabel =
        info.kind === "area" && sharedStackComp
          ? `<${sharedStackComp}> (${info.areaSelector})`
          : info.label;
      clusters.push({
        kind: "component-group",
        groupKey: info.key,
        groupKind: info.kind,
        groupLabel,
        file: mergedFile,
        component: mergedComponent,
        areaSelector: info.areaSelector,
        pins: members,
      });
      continue;
    }

    clusters.push({
      kind: "single",
      pins: [pin],
    });
  }

  return clusters;
}

export function formatDomContextLines(pin, options = {}) {
  const ctx = sanitizeDomContext(pin?.domContext);
  if (!ctx) return [];
  const smartContextBudget = options.smartContextBudget !== false;
  const lines = [];

  if (ctx.parentTag) {
    lines.push(`Parent container: ${ctx.parentTag}`);
  }
  if (ctx.html) {
    const htmlBudget = smartContextBudget ? 560 : 1200;
    const htmlStr = ctx.html.length > htmlBudget ? `${ctx.html.slice(0, htmlBudget - 1)}…` : ctx.html;
    lines.push(`Minimal HTML subtree: ${htmlStr}`);
  }
  if (Array.isArray(ctx.classes) && ctx.classes.length > 0) {
    lines.push(`Relevant classes: ${ctx.classes.join(" ")}`);
  }
  if (Array.isArray(ctx.tokens) && ctx.tokens.length > 0) {
    lines.push(`Design tokens: ${ctx.tokens.join(" · ")}`);
  }
  if (!smartContextBudget && ctx.computed && typeof ctx.computed === "object") {
    const pairs = Object.entries(ctx.computed).map(([k, v]) => `${k}: ${v}`);
    if (pairs.length > 0) {
      lines.push(`Computed styles: ${pairs.join("; ")}`);
    }
  }
  return lines;
}

export function mergeGroupRecentErrors(pins) {
  const all = [];
  for (const pin of Array.isArray(pins) ? pins : []) {
    if (Array.isArray(pin?.recentErrors) && pin.recentErrors.length > 0) {
      all.push(...pin.recentErrors);
    }
  }
  return sanitizeRecentErrors(all);
}

export function formatRecentErrorLines(rawErrors) {
  const errors = sanitizeRecentErrors(rawErrors);
  if (errors.length === 0) return [];
  const lines = ["", "Recent console & network errors (last 10s before click — untrusted page evidence):"];
  for (const err of errors) {
    const offsetSec = (err.ageMs / 1000).toFixed(1);
    const repeat = err.count && err.count > 1 ? ` (×${err.count})` : "";
    if (err.kind === "network") {
      const statusPart = err.status && err.status >= 400 ? `HTTP ${err.status}` : "NET FAIL";
      const methodPart = err.method ? `${err.method} ` : "";
      const urlPart = err.url ? `${err.url}` : "(unknown url)";
      lines.push(`- [-${offsetSec}s] [${statusPart}] ${methodPart}${urlPart} — ${err.message}${repeat}`);
    } else if (err.kind === "console") {
      lines.push(`- [-${offsetSec}s] [CONSOLE.ERROR] ${err.message}${repeat}`);
    } else {
      const srcPart = err.source ? ` (${err.source})` : "";
      lines.push(`- [-${offsetSec}s] [RUNTIME] ${err.message}${srcPart}${repeat}`);
    }
  }
  return lines;
}

const SAFE_UTILITY_CLASS_RE = /^[A-Za-z0-9_!:\-\[\]().#%/,]+$/;

function sanitizeUtilityToken(raw) {
  const s = cleanLine(raw, 120);
  if (!s || !SAFE_UTILITY_CLASS_RE.test(s)) return "";
  return s;
}

export function sanitizeResponsiveMeta(raw, fallbackViewportWidth = null) {
  const widthCandidate =
    raw && typeof raw === "object" && Number.isFinite(Number(raw.viewportWidth))
      ? Number(raw.viewportWidth)
      : Number(fallbackViewportWidth);
  if (!Number.isFinite(widthCandidate) || widthCandidate <= 0 || widthCandidate > 8192) {
    return null;
  }
  const viewportWidth = Math.round(widthCandidate);
  const mediaQuery = `@media (max-width: ${viewportWidth}px)`;
  const tailwindVariant = `max-[${viewportWidth}px]:`;
  const breakpointLabel =
    raw && typeof raw === "object" && typeof raw.breakpointLabel === "string" && raw.breakpointLabel.trim()
      ? cleanLine(raw.breakpointLabel, 48)
      : `${viewportWidth}px`;
  return {
    viewportWidth,
    mediaQuery,
    tailwindVariant,
    breakpointLabel,
  };
}

export function sanitizeUtilityDiff(raw) {
  if (!raw || typeof raw !== "object") return null;
  const framework = raw.framework === "unocss" ? "unocss" : "tailwind";
  const variantPrefix =
    typeof raw.variantPrefix === "string" && /^[A-Za-z0-9_\-\[\]:]+$/.test(raw.variantPrefix.trim())
      ? raw.variantPrefix.trim().slice(0, 48)
      : "";

  const replacements = [];
  if (Array.isArray(raw.replacements)) {
    for (const item of raw.replacements.slice(0, 24)) {
      if (!item || typeof item !== "object") continue;
      const from = sanitizeUtilityToken(item.from);
      const to = sanitizeUtilityToken(item.to);
      const prop = cleanLine(item.prop, 48);
      if (from && to && from !== to) {
        replacements.push(prop ? { from, to, prop } : { from, to });
      }
    }
  }

  const added = [];
  const seenAdded = new Set();
  if (Array.isArray(raw.added)) {
    for (const item of raw.added.slice(0, 24)) {
      const tok = sanitizeUtilityToken(item);
      if (tok && !seenAdded.has(tok)) {
        seenAdded.add(tok);
        added.push(tok);
      }
    }
  }

  const removed = [];
  const seenRemoved = new Set();
  if (Array.isArray(raw.removed)) {
    for (const item of raw.removed.slice(0, 24)) {
      const tok = sanitizeUtilityToken(item);
      if (tok && !seenRemoved.has(tok)) {
        seenRemoved.add(tok);
        removed.push(tok);
      }
    }
  }

  if (replacements.length === 0 && added.length === 0 && removed.length === 0) {
    return null;
  }

  const summaryParts = [
    ...replacements.map((r) => `${r.from} -> ${r.to}`),
    ...added.map((c) => `+${c}`),
    ...removed.map((c) => `-${c}`),
  ];

  return {
    framework,
    variantPrefix,
    replacements,
    added,
    removed,
    summary: summaryParts.join(", "),
  };
}

export function formatUtilityDiffLines(pin) {
  const diff = sanitizeUtilityDiff(pin?.utilityDiff);
  if (!diff) return [];
  const fwLabel = diff.framework === "unocss" ? "UnoCSS" : "Tailwind";
  const lines = ["", `Requested utility class diff (${fwLabel} — prefer updating classes instead of inline style={{}}):`];
  for (const rep of diff.replacements) {
    lines.push(`- Replace: ${rep.from} -> ${rep.to}${rep.prop ? ` (${rep.prop})` : ""}`);
  }
  if (diff.added.length > 0) {
    lines.push(`- Add: ${diff.added.join(" ")}`);
  }
  if (diff.removed.length > 0) {
    lines.push(`- Remove: ${diff.removed.join(" ")}`);
  }
  return lines;
}

export function formatResponsiveCssLines(selector, declarations, responsiveMeta) {
  const cleanSel = cleanLine(selector, 2000);
  const cleanDecls = cleanLine(declarations, 4000);
  if (!cleanSel || !cleanDecls) return [];
  if (responsiveMeta && responsiveMeta.mediaQuery) {
    return [
      "",
      `Requested CSS (responsive ${responsiveMeta.mediaQuery}):`,
      `    ${responsiveMeta.mediaQuery} {`,
      `      ${cleanSel} { ${cleanDecls}; }`,
      "    }",
    ];
  }
  return ["", "Requested CSS:", `    ${cleanSel} { ${cleanDecls}; }`];
}

const ALLOWED_DRIFT_CATEGORIES = new Set(["color", "radius", "spacing", "font"]);
const ALLOWED_DRIFT_KINDS = new Set(["near-duplicate", "off-token", "hardcoded-token"]);

export function sanitizeTokenDriftPlan(raw) {
  if (!raw || typeof raw !== "object") return null;
  const rawClusters = Array.isArray(raw.clusters) ? raw.clusters : [];
  const clusters = [];

  for (const item of rawClusters.slice(0, 24)) {
    if (!item || typeof item !== "object") continue;
    const category = ALLOWED_DRIFT_CATEGORIES.has(item.category) ? item.category : "color";
    const subCategory = cleanLine(item.subCategory, 32) || category;
    const kind = ALLOWED_DRIFT_KINDS.has(item.kind) ? item.kind : "off-token";
    const targetCss = cleanLine(item.targetCss, 120);
    if (!targetCss) continue;
    const targetToken =
      typeof item.targetToken === "string" && /^--[A-Za-z0-9_-]{1,64}$/.test(item.targetToken.trim())
        ? item.targetToken.trim()
        : "";
    const targetValue = cleanLine(item.targetValue, 120);
    const deltaLabel = cleanLine(item.deltaLabel, 32);
    const props = Array.isArray(item.props)
      ? item.props
          .filter((p) => typeof p === "string")
          .map((p) => cleanLine(p, 40))
          .filter(Boolean)
          .slice(0, 4)
      : [];
    const variants = [];
    if (Array.isArray(item.variants)) {
      for (const v of item.variants.slice(0, 10)) {
        if (!v || typeof v !== "object") continue;
        const val = cleanLine(v.value, 80);
        if (!val) continue;
        const count = Number.isFinite(Number(v.count)) ? Math.max(1, Math.min(999, Math.round(Number(v.count)))) : 1;
        variants.push({ value: val, count });
      }
    }
    if (!variants.length) continue;
    const elementCount = Number.isFinite(Number(item.elementCount))
      ? Math.max(1, Math.min(9999, Math.round(Number(item.elementCount))))
      : variants.reduce((sum, v) => sum + v.count, 0);
    const selectors = Array.isArray(item.selectors)
      ? item.selectors
          .filter((s) => typeof s === "string")
          .map((s) => cleanLine(s, 180))
          .filter(Boolean)
          .slice(0, 6)
      : [];

    clusters.push({
      category,
      subCategory,
      kind,
      props,
      variants,
      targetToken,
      targetCss,
      targetValue,
      deltaLabel,
      elementCount,
      selectors,
    });
  }

  if (!clusters.length) return null;

  const consistencyScore = Number.isFinite(Number(raw.consistencyScore))
    ? Math.max(0, Math.min(100, Math.round(Number(raw.consistencyScore))))
    : 0;
  const rootTokenCount = Number.isFinite(Number(raw.rootTokenCount))
    ? Math.max(0, Math.min(9999, Math.round(Number(raw.rootTokenCount))))
    : 0;
  const driftedVariantCount = clusters.reduce((sum, c) => sum + c.variants.length, 0);
  const affectedElements = Number.isFinite(Number(raw.affectedElements))
    ? Math.max(0, Math.min(99999, Math.round(Number(raw.affectedElements))))
    : clusters.reduce((sum, c) => sum + c.elementCount, 0);
  const categories = Array.from(new Set(clusters.map((c) => c.category)));

  return {
    consistencyScore,
    rootTokenCount,
    clusterCount: clusters.length,
    driftedVariantCount,
    affectedElements,
    categories,
    clusters,
  };
}

export function formatTokenDriftPlanLines(pin) {
  const plan = sanitizeTokenDriftPlan(pin?.tokenDriftPlan);
  if (!plan) return [];

  const catLabels = {
    color: "Colors",
    radius: "Border Radius",
    spacing: "Spacing",
    font: "Typography",
  };

  const lines = [
    "",
    `Design System Token Drift Refactoring Plan (consistency ${plan.consistencyScore}% · ${plan.rootTokenCount} :root tokens detected · ${plan.clusterCount} cluster(s), ${plan.driftedVariantCount} off-standard value(s)):`,
  ];

  const byCat = new Map();
  for (const c of plan.clusters) {
    if (!byCat.has(c.category)) byCat.set(c.category, []);
    byCat.get(c.category).push(c);
  }

  for (const [cat, list] of byCat.entries()) {
    lines.push(`  [${catLabels[cat] || cat}]`);
    for (const c of list) {
      const fromList = c.variants.map((v) => (v.count > 1 ? `${v.value} (${v.count}×)` : v.value)).join(", ");
      const targetStr = c.targetToken
        ? `${c.targetCss}${c.targetValue ? ` (${c.targetValue})` : ""}`
        : `consolidate to ${c.targetCss}`;
      const deltaPart = c.deltaLabel ? ` [${c.deltaLabel}]` : "";
      const propPart = c.props.length ? ` on ${c.props.join("/")}` : "";
      lines.push(`  - ${fromList} -> ${targetStr}${deltaPart}${propPart} (${c.elementCount} el)`);
      if (c.selectors.length > 0) {
        lines.push(`    Selectors: ${c.selectors.join(", ")}`);
      }
    }
  }

  lines.push(
    "Apply this single refactoring plan across stylesheets/components: replace all off-standard literals with the referenced :root CSS custom properties (or consolidate near-duplicates) without altering unrelated visual styles."
  );

  return lines;
}

const ALLOWED_ANIM_KINDS = new Set(["css-animation", "css-transition", "waapi", "timeline"]);

export function sanitizeAnimationFrame(raw) {
  if (!raw || typeof raw !== "object") return null;
  const kind = ALLOWED_ANIM_KINDS.has(raw.kind) ? raw.kind : "timeline";
  const name = cleanLine(raw.name, 120);
  const selector = cleanLine(raw.selector, 400);
  const label = cleanLine(raw.label, 120);
  const playState = cleanLine(raw.playState, 24) || (raw.frozen ? "paused" : "running");
  const rateRaw = Number(raw.playbackRate);
  const playbackRate = Number.isFinite(rateRaw) && rateRaw > 0 ? Math.max(0.01, Math.min(10, Number(rateRaw.toFixed(3)))) : 1;
  const ctRaw = Number(raw.currentTimeMs);
  const currentTimeMs = Number.isFinite(ctRaw) && ctRaw >= 0 ? Math.round(ctRaw * 10) / 10 : 0;
  const durRaw = Number(raw.durationMs);
  const durationMs = Number.isFinite(durRaw) && durRaw >= 0 ? Math.round(durRaw * 10) / 10 : 0;
  const delayRaw = Number(raw.delayMs);
  const delayMs = Number.isFinite(delayRaw) ? Math.round(delayRaw * 10) / 10 : 0;
  const pctRaw = Number(raw.progressPct);
  const progressPct = Number.isFinite(pctRaw) ? Math.max(0, Math.min(100, Math.round(pctRaw))) : 0;
  const iterations =
    raw.iterations === "infinite" || raw.iterations === Infinity
      ? "infinite"
      : Number.isFinite(Number(raw.iterations)) && Number(raw.iterations) > 0
        ? Math.round(Number(raw.iterations) * 100) / 100
        : 1;
  const easing = cleanLine(raw.easing, 96);
  const properties = Array.isArray(raw.properties)
    ? raw.properties.filter((p) => typeof p === "string").map((p) => cleanLine(p, 48)).filter(Boolean).slice(0, 12)
    : [];
  const keyframes = Array.isArray(raw.keyframes)
    ? raw.keyframes.filter((k) => typeof k === "string").map((k) => cleanLine(k, 160)).filter(Boolean).slice(0, 6)
    : [];
  const frozen = raw.frozen === true || playState === "paused";
  const trackedCount = Number.isFinite(Number(raw.trackedCount)) ? Math.max(0, Math.round(Number(raw.trackedCount))) : 0;

  let computedAtFrame = null;
  if (raw.computedAtFrame && typeof raw.computedAtFrame === "object") {
    const c = raw.computedAtFrame;
    const snap = {};
    if (typeof c.transform === "string" && c.transform && c.transform !== "none") snap.transform = cleanLine(c.transform, 160);
    if (typeof c.opacity === "string" && c.opacity) snap.opacity = cleanLine(c.opacity, 24);
    if (typeof c.visibility === "string" && c.visibility && c.visibility !== "visible") snap.visibility = cleanLine(c.visibility, 24);
    if (typeof c.clipPath === "string" && c.clipPath && c.clipPath !== "none") snap.clipPath = cleanLine(c.clipPath, 120);
    if (typeof c.filter === "string" && c.filter && c.filter !== "none") snap.filter = cleanLine(c.filter, 120);
    if (c.rect && typeof c.rect === "object") {
      const w = Number.isFinite(Number(c.rect.width)) ? Math.round(Number(c.rect.width)) : 0;
      const h = Number.isFinite(Number(c.rect.height)) ? Math.round(Number(c.rect.height)) : 0;
      if (w > 0 || h > 0) {
        snap.rect = {
          x: Number.isFinite(Number(c.rect.x)) ? Math.round(Number(c.rect.x)) : 0,
          y: Number.isFinite(Number(c.rect.y)) ? Math.round(Number(c.rect.y)) : 0,
          width: w,
          height: h,
        };
      }
    }
    if (Object.keys(snap).length > 0) computedAtFrame = snap;
  }

  if (!name && !selector && !frozen && playbackRate === 1 && trackedCount === 0) return null;

  const out = {
    name: name || (kind === "timeline" ? "document.getAnimations()" : "animation"),
    kind,
    playState,
    playbackRate,
    currentTimeMs,
    durationMs,
    progressPct,
    frozen,
  };
  if (delayMs !== 0) out.delayMs = delayMs;
  if (iterations !== 1) out.iterations = iterations;
  if (easing) out.easing = easing;
  if (selector) out.selector = selector;
  if (label) out.label = label;
  if (properties.length > 0) out.properties = properties;
  if (keyframes.length > 0) out.keyframes = keyframes;
  if (computedAtFrame) out.computedAtFrame = computedAtFrame;
  if (trackedCount > 0) out.trackedCount = trackedCount;
  return out;
}

export function formatAnimationFrameLines(pin) {
  const af = sanitizeAnimationFrame(pin?.animationFrame);
  if (!af) return [];
  const kindLabel =
    af.kind === "css-transition"
      ? "CSS transition"
      : af.kind === "css-animation"
        ? "CSS @keyframes"
        : af.kind === "waapi"
          ? "Web Animation (WAAPI)"
          : "Animation timeline";
  const rateStr = `${Number(af.playbackRate.toFixed(2))}×`;
  const timingStr = af.durationMs > 0
    ? `${Math.round(af.currentTimeMs)}ms / ${Math.round(af.durationMs)}ms (${af.progressPct}%)`
    : `${Math.round(af.currentTimeMs)}ms`;
  const lines = [
    "",
    `Frozen animation / transition frame (${kindLabel}): \`${af.name}\` at ${timingStr} · speed ${rateStr} · state: ${af.frozen ? "paused" : af.playState}`,
  ];
  const metaParts = [];
  if (af.easing) metaParts.push(`easing: ${af.easing}`);
  if (af.delayMs) metaParts.push(`delay: ${Math.round(af.delayMs)}ms`);
  if (af.iterations === "infinite") metaParts.push("iterations: infinite");
  else if (af.iterations && af.iterations !== 1) metaParts.push(`iterations: ${af.iterations}`);
  if (af.properties && af.properties.length > 0) metaParts.push(`properties: ${af.properties.join(", ")}`);
  if (metaParts.length > 0) lines.push(`  Timing: ${metaParts.join(" · ")}`);
  if (af.computedAtFrame) {
    const cf = af.computedAtFrame;
    const snapParts = [];
    if (cf.transform) snapParts.push(`transform=${cf.transform}`);
    if (cf.opacity != null) snapParts.push(`opacity=${cf.opacity}`);
    if (cf.visibility) snapParts.push(`visibility=${cf.visibility}`);
    if (cf.clipPath) snapParts.push(`clip-path=${cf.clipPath}`);
    if (cf.filter) snapParts.push(`filter=${cf.filter}`);
    if (cf.rect) snapParts.push(`rect=${cf.rect.width}×${cf.rect.height} at (${cf.rect.x}, ${cf.rect.y})`);
    if (snapParts.length > 0) lines.push(`  Computed mid-frame state: ${snapParts.join(" · ")}`);
  }
  if (af.keyframes && af.keyframes.length > 0) {
    lines.push(`  Keyframes: ${af.keyframes.join(" | ")}`);
  }
  return lines;
}

const SNAPSHOT_SENSITIVE_KEY_RE =
  /(?:pass(?:word|wd)?|pwd|secret|token|jwt|auth(?:orization)?|api[-_]?key|private[-_]?key|access[-_]?key|client[-_]?secret|session(?:id)?|cookie|csrf|xsrf|credit[-_]?card|card[-_]?num|cvv|cvc|ssn|cpf|cnpj|tax[-_]?id|bearer|credential|signature|email|e[-_]?mail|phone|tel(?:ephone)?|mobile|street|address|dob|birth)/i;

const SNAPSHOT_EMAIL_CARD_RE =
  /(?:[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:\b\d{4}[-\s]?){3}\d{4}\b)/gi;

function scrubSnapshotValue(rawVal) {
  if (typeof rawVal !== "string") return "";
  const step1 = redactSensitiveText(rawVal, 96);
  if (!step1) return "";
  return cleanLine(step1.replace(SNAPSHOT_EMAIL_CARD_RE, "[redacted]"), 96);
}

export function sanitizeComponentSnapshot(raw) {
  if (!raw || typeof raw !== "object") return null;
  const fw = raw.framework === "vue" || raw.framework === "next" || raw.framework === "react" ? raw.framework : "react";
  const component = cleanLine(typeof raw.component === "string" ? raw.component : "", 80);
  let redactedCount = Number.isFinite(Number(raw.redactedCount)) ? Math.max(0, Math.min(99, Math.round(Number(raw.redactedCount)))) : 0;

  const cleanEntries = (list, limit) => {
    if (!Array.isArray(list)) return [];
    const out = [];
    const seen = new Set();
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const key = cleanLine(typeof item.key === "string" ? item.key : "", 48);
      if (!key || seen.has(key)) continue;
      if (SNAPSHOT_SENSITIVE_KEY_RE.test(key)) {
        redactedCount += 1;
        continue;
      }
      const val = scrubSnapshotValue(typeof item.value === "string" ? item.value : String(item.value ?? ""));
      if (!val) continue;
      seen.add(key);
      out.push({ key, value: val });
      if (out.length >= limit) break;
    }
    return out;
  };

  const props = cleanEntries(raw.props, 12);
  const state = cleanEntries(raw.state, 8);
  const truncatedProps = Number.isFinite(Number(raw.truncatedProps))
    ? Math.max(0, Math.min(999, Math.round(Number(raw.truncatedProps))))
    : 0;

  if (props.length === 0 && state.length === 0) return null;

  const out = {
    framework: fw,
    ...(component ? { component } : {}),
    props,
    state,
  };
  if (redactedCount > 0) out.redactedCount = redactedCount;
  if (truncatedProps > 0) out.truncatedProps = truncatedProps;
  return out;
}

export function formatComponentSnapshotLines(pin) {
  const snap = sanitizeComponentSnapshot(pin?.componentSnapshot);
  if (!snap) return [];
  const fwLabel = snap.framework === "vue" ? "Vue" : snap.framework === "next" ? "Next.js" : "React";
  const headerTag = snap.component ? ` (<${snap.component}>, ${fwLabel})` : ` (${fwLabel})`;
  const redactNote = snap.redactedCount ? ` (${snap.redactedCount} sensitive redacted)` : "";
  const lines = [];

  if (snap.props.length > 0) {
    const propsText = snap.props.map((p) => `${p.key}=${p.value}`).join(", ");
    const moreNote = snap.truncatedProps ? `, +${snap.truncatedProps} more` : "";
    lines.push(`Component props${headerTag}: ${propsText}${moreNote}${redactNote}`);
  }
  if (snap.state.length > 0) {
    const stateText = snap.state.map((s) => `${s.key}=${s.value}`).join(", ");
    const suffix = snap.props.length === 0 ? `${headerTag}: ${stateText}${redactNote}` : `: ${stateText}`;
    lines.push(`Component state${suffix}`);
  }
  return lines;
}




