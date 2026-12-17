import { roundPx } from "./geometry.js";
import { buildCssPatch } from "./css-patch.js";
import { getCssomIndex, walkDocumentStyleSheets, matchesMediaConds } from "./cssom-index.js";
import { recordOriginalStyleProp, recordOriginalText } from "./baseline-diff-meta.js";
export { buildCssPatch };

export const EDITABLE_PROPS = Object.freeze([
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
  "backdrop-filter",
  "transform",
]);

const EDITABLE_SET = new Set(EDITABLE_PROPS);

export const FONT_OPTIONS = Object.freeze([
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

export const FORCE_STATE_CLASSES = Object.freeze({
  hover: "lr-force-hover",
  focus: "lr-force-focus",
  active: "lr-force-active",
});

const UNSAFE_CSS_RE = /url\s*\(|expression\s*\(|@import|behavior\s*:|javascript\s*:|-moz-binding|<\/style|[{}]/i;

export function isSafeCssValue(raw) {
  if (raw == null) return false;
  const s = String(raw).trim();
  if (!s || s.length > 400) return false;
  if (s.includes(";")) return false;
  return !UNSAFE_CSS_RE.test(s);
}

export function parseNumeric(raw) {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const m = s.match(/^(-?\d+(?:\.\d+)?)\s*(px|rem|em|%|vw|vh|deg|ch|fr)?$/i);
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num)) return null;
  return { num, unit: (m[2] || "").toLowerCase() };
}

export function formatNumeric(num, unit = "px") {
  if (!Number.isFinite(num)) return "";
  const rounded = Math.abs(num) < 1e-6 ? 0 : Math.round(num * 1000) / 1000;
  return `${rounded}${unit}`;
}

export function rootFontSizePx(doc = globalThis.document) {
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

export function pxToRem(px, rootPx = 16) {
  const base = Number.isFinite(rootPx) && rootPx > 0 ? rootPx : 16;
  return Math.round((px / base) * 1000) / 1000;
}

export function remToPx(rem, rootPx = 16) {
  const base = Number.isFinite(rootPx) && rootPx > 0 ? rootPx : 16;
  return Math.round(rem * base * 100) / 100;
}

export function splitCssList(input, delimiter = ",") {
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

export function parseCssDeclarations(text) {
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

export function cssPasteEntries(text) {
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

export function parseSimpleShadow(raw) {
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

export function serializeSimpleShadow(sh) {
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

export function parseSimpleTransform(raw) {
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

export function serializeSimpleTransform(t) {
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

export function collectCustomProps(el, doc = globalThis.document) {
  const colorTokens = [];
  const tokens = [];
  if (!doc) return { colorTokens, tokens };
  const { customProps } = getCssomIndex(doc);

  const target = el || doc.documentElement;
  const cs = target && doc.defaultView ? doc.defaultView.getComputedStyle(target) : null;

  for (const [name, rawVal] of customProps.entries()) {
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

export function editableTextNode(el) {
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

export function createLivePatch(el) {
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
    recordOriginalStyleProp(el, prop);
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
      recordOriginalText(el, textNode);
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

const FORCE_STATE_MAP = {
  hover: { pseudo: ":hover", cls: `.${FORCE_STATE_CLASSES.hover}` },
  focus: { pseudo: ":focus", cls: `.${FORCE_STATE_CLASSES.focus}` },
  active: { pseudo: ":active", cls: `.${FORCE_STATE_CLASSES.active}` },
};

function getIndexedForceRules(doc) {
  const index = getCssomIndex(doc);
  if (index.pseudoRules) return index.pseudoRules;
  const byState = { hover: [], focus: [], active: [] };
  walkDocumentStyleSheets(doc, (rule, mediaConds) => {
    const cssText = rule.style?.cssText;
    if (!cssText || !rule.selectorText) return;
    const selText = rule.selectorText;
    let hasAny = false;
    for (const st of ["hover", "focus", "active"]) {
      if (selText.includes(FORCE_STATE_MAP[st].pseudo)) {
        hasAny = true;
        break;
      }
    }
    if (!hasAny) return;
    const selectors = splitCssList(selText, ",");
    for (const st of ["hover", "focus", "active"]) {
      const cfg = FORCE_STATE_MAP[st];
      if (!selText.includes(cfg.pseudo)) continue;
      const pairs = [];
      for (const sel of selectors) {
        if (!sel.includes(cfg.pseudo)) continue;
        const base = sel.replaceAll(cfg.pseudo, "").trim();
        if (!base) continue;
        pairs.push({ base, rewritten: sel.replaceAll(cfg.pseudo, cfg.cls) });
      }
      if (pairs.length) {
        byState[st].push({ pairs, cssText, mediaConds });
      }
    }
  });
  index.pseudoRules = byState;
  return byState;
}

export function buildForceRules(el, activeStates, doc = globalThis.document) {
  if (!el || !doc || !activeStates || !activeStates.length) return "";
  const byState = getIndexedForceRules(doc);
  const win = doc.defaultView || (typeof window !== "undefined" ? window : null);
  const cssOut = [];

  for (const st of activeStates) {
    const entries = byState[st];
    if (!entries || !entries.length) continue;
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (!matchesMediaConds(entry.mediaConds, win)) continue;
      const matched = [];
      for (let j = 0; j < entry.pairs.length; j += 1) {
        const pair = entry.pairs[j];
        try {
          if (el.matches(pair.base)) {
            matched.push(pair.rewritten);
          }
        } catch {
          // Invalid compound selector skipped
        }
      }
      if (matched.length) {
        cssOut.push(`${matched.join(", ")} { ${entry.cssText} }`);
      }
    }
  }
  return cssOut.join("\n");
}

export function createHistoryStack(initial) {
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

export function roundMetric(n) {
  return roundPx(n);
}
