// SPDX-License-Identifier: MIT
// Zero-dependency ECMA-426 Source Map v3 resolver (VLQ + indexed sections + LRU cache)
// with strict workspace path confinement and loopback-only dev-server safety.

import { readFile, stat } from "node:fs/promises";
import { realpathSync } from "node:fs";
import path from "node:path";

const MAX_MAP_BYTES = 10 * 1024 * 1024;
const MAX_JS_BYTES = 16 * 1024 * 1024;
const MAX_CACHE_ENTRIES = 48;
const URL_CACHE_TTL_MS = 30_000;
const FETCH_TIMEOUT_MS = 800;

const INTERNAL_PATH_RE =
  /(?:^|\/)(?:node_modules|@vite|@react-refresh|@id|__vite-browser-external|webpack\/runtime|next\/dist|react-dom|react\/cjs|scheduler\/cjs)\//i;
const SRC_ROOT_RE = /^.*\/(src\/.+)$/;
const TOP_ROOT_RE = /^.*\/((?:app|pages|routes|packages|apps)\/.+)$/;
const SUB_ROOT_RE = /(?:^|\/)((?:components|views|layouts|features|modules|widgets|sections|screens|islands|lib)\/.+)$/;

const B64_LOOKUP = (() => {
  const table = new Int8Array(128).fill(-1);
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (let i = 0; i < chars.length; i += 1) {
    table[chars.charCodeAt(i)] = i;
  }
  return table;
})();

const MAP_CACHE = new Map();

function cacheGet(key, ttlMs = 0) {
  const entry = MAP_CACHE.get(key);
  if (!entry) return undefined;
  if (ttlMs > 0 && Date.now() - entry.at > ttlMs) {
    MAP_CACHE.delete(key);
    return undefined;
  }
  MAP_CACHE.delete(key);
  MAP_CACHE.set(key, entry);
  return entry.value;
}

function cacheSet(key, value) {
  if (MAP_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldest = MAP_CACHE.keys().next().value;
    if (oldest !== undefined) MAP_CACHE.delete(oldest);
  }
  MAP_CACHE.set(key, { value, at: Date.now() });
}

export function clearSourceMapCache() {
  MAP_CACHE.clear();
}

function decodeVlqValue(str, state) {
  let result = 0;
  let shift = 0;
  while (state.idx < str.length) {
    const code = str.charCodeAt(state.idx);
    state.idx += 1;
    const digit = code < 128 ? B64_LOOKUP[code] : -1;
    if (digit === -1) return null;
    const cont = digit & 32;
    result += (digit & 31) << shift;
    shift += 5;
    if (!cont) {
      const neg = (result & 1) === 1;
      const val = result >> 1;
      return neg ? -val : val;
    }
    if (shift > 30) return null;
  }
  return null;
}

export function decodeVlqMappings(mappings) {
  if (typeof mappings !== "string" || !mappings) return [];
  const lines = [];
  let curLine = [];
  let genCol = 0;
  let srcIdx = 0;
  let origLine = 0;
  let origCol = 0;
  let nameIdx = 0;
  const state = { idx: 0 };
  const len = mappings.length;

  while (state.idx < len) {
    const ch = mappings.charCodeAt(state.idx);
    if (ch === 59) {
      // ';'
      lines.push(curLine);
      curLine = [];
      genCol = 0;
      state.idx += 1;
      continue;
    }
    if (ch === 44) {
      // ','
      state.idx += 1;
      continue;
    }
    const dGenCol = decodeVlqValue(mappings, state);
    if (dGenCol === null) break;
    genCol += dGenCol;

    if (state.idx >= len || mappings.charCodeAt(state.idx) === 44 || mappings.charCodeAt(state.idx) === 59) {
      curLine.push([genCol, -1, -1, -1, -1]);
      continue;
    }
    const dSrc = decodeVlqValue(mappings, state);
    const dOrigLine = decodeVlqValue(mappings, state);
    const dOrigCol = decodeVlqValue(mappings, state);
    if (dSrc === null || dOrigLine === null || dOrigCol === null) break;
    srcIdx += dSrc;
    origLine += dOrigLine;
    origCol += dOrigCol;

    let segName = -1;
    if (state.idx < len && mappings.charCodeAt(state.idx) !== 44 && mappings.charCodeAt(state.idx) !== 59) {
      const dName = decodeVlqValue(mappings, state);
      if (dName !== null) {
        nameIdx += dName;
        segName = nameIdx;
      }
    }
    curLine.push([genCol, srcIdx, origLine, origCol, segName]);
  }
  lines.push(curLine);
  return lines;
}

export function parseSourceMap(raw) {
  let obj = raw;
  if (typeof raw === "string") {
    const cleaned = raw.startsWith(")]}'") ? raw.slice(raw.indexOf("\n") + 1) : raw;
    try {
      obj = JSON.parse(cleaned);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== "object") return null;

  if (Array.isArray(obj.sections)) {
    const sections = [];
    for (const sec of obj.sections) {
      if (!sec || typeof sec !== "object" || !sec.offset || !sec.map) continue;
      const line = Number(sec.offset.line);
      const column = Number(sec.offset.column);
      if (!Number.isInteger(line) || line < 0 || !Number.isInteger(column) || column < 0) continue;
      const parsedChild = parseSourceMap(sec.map);
      if (parsedChild) sections.push({ line, column, map: parsedChild });
    }
    if (!sections.length) return null;
    sections.sort((a, b) => (a.line !== b.line ? a.line - b.line : a.column - b.column));
    return { version: 3, indexed: true, sections };
  }

  if (typeof obj.mappings !== "string" || !Array.isArray(obj.sources)) return null;
  return {
    version: Number(obj.version) || 3,
    indexed: false,
    sourceRoot: typeof obj.sourceRoot === "string" ? obj.sourceRoot : "",
    sources: obj.sources.map((s) => (typeof s === "string" ? s : "")),
    names: Array.isArray(obj.names) ? obj.names.map((n) => (typeof n === "string" ? n : "")) : [],
    lines: decodeVlqMappings(obj.mappings),
  };
}

export function normalizeMappedSourcePath(rawSource, sourceRoot = "") {
  if (typeof rawSource !== "string") return "";
  let joined = rawSource.trim();
  if (!joined) return "";
  if (sourceRoot && typeof sourceRoot === "string" && !/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(joined)) {
    const base = sourceRoot.replace(/\/+$/, "");
    joined = `${base}/${joined.replace(/^\.\//, "")}`;
  }
  let s = joined.replace(/[?#].*$/, "").replace(/\\/g, "/");
  s = s
    .replace(/^rsc:\/\/React\/[^/]+\//i, "")
    .replace(/^webpack-internal:\/\/\/(?:\([^)]*\)\/)?/i, "")
    .replace(/^webpack:\/\/[^/]*\//i, "")
    .replace(/^turbopack:\/\/\/(?:\[[^\]]+\]\/)?/i, "")
    .replace(/^vite-fs:\//i, "")
    .replace(/^file:\/\/\/?/i, "")
    .replace(/^https?:\/\/[^/]+\//i, "")
    .replace(/^\/?@fs\//i, "")
    .replace(/^\[project\]\//i, "")
    .replace(/^\(app-pages-browser\)\//i, "")
    .replace(/^\(ssr\)\//i, "")
    .replace(/^\(rsc\)\//i, "")
    .replace(/^(?:\.\.\/)+/, "")
    .replace(/^\.\//, "");

  try {
    if (s.includes("%")) s = decodeURIComponent(s);
  } catch {
    /* keep raw */
  }
  s = s.replace(/\/{2,}/g, "/").replace(/^\/+/, "");
  if (!s || INTERNAL_PATH_RE.test(s)) return "";

  const prefixed = `/${s}`;
  const srcMatch = SRC_ROOT_RE.exec(prefixed);
  if (srcMatch) return srcMatch[1];
  const topMatch = TOP_ROOT_RE.exec(prefixed);
  if (topMatch) return topMatch[1];
  const subMatch = SUB_ROOT_RE.exec(s);
  if (subMatch) return subMatch[1];

  s = s.replace(/^[A-Za-z]:\//, "");
  const segments = s.split("/").filter((seg) => seg && seg !== "." && seg !== "..");
  if (segments.length > 4) return segments.slice(-3).join("/");
  return segments.join("/");
}

function basenameOf(filePath) {
  const clean = String(filePath || "").replace(/\\/g, "/");
  const idx = clean.lastIndexOf("/");
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

export function originalPositionFor(parsedMap, line, column = 1) {
  if (!parsedMap || !Number.isInteger(line) || line <= 0) return null;
  const genLine = line - 1;
  const genCol = Number.isInteger(column) && column > 0 ? column - 1 : 0;

  if (parsedMap.indexed) {
    let chosen = null;
    for (const sec of parsedMap.sections) {
      if (sec.line < genLine || (sec.line === genLine && sec.column <= genCol)) {
        chosen = sec;
      } else {
        break;
      }
    }
    if (!chosen) return null;
    const relLine = genLine - chosen.line + 1;
    const relCol = genLine === chosen.line ? genCol - chosen.column + 1 : genCol + 1;
    return originalPositionFor(chosen.map, relLine, relCol);
  }

  const segs = parsedMap.lines[genLine];
  if (!Array.isArray(segs) || segs.length === 0) return null;

  // Binary search for greatest segment with seg[0] <= genCol
  let lo = 0;
  let hi = segs.length - 1;
  let bestIdx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (segs[mid][0] <= genCol) {
      bestIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (bestIdx < 0) bestIdx = 0;

  // Pick nearest mapped segment (srcIdx >= 0)
  let seg = segs[bestIdx];
  if (seg[1] < 0) {
    seg = segs.find((s) => s[1] >= 0) || null;
  }
  if (!seg || seg[1] < 0) return null;

  const rawSource = parsedMap.sources[seg[1]] || "";
  const file = normalizeMappedSourcePath(rawSource, parsedMap.sourceRoot);
  if (!file) return null;

  const origLine = seg[2] >= 0 ? seg[2] + 1 : null;
  const origCol = seg[3] >= 0 ? seg[3] + 1 : null;
  const name = seg[4] >= 0 && parsedMap.names[seg[4]] ? parsedMap.names[seg[4]] : "";

  return {
    file,
    shortFile: basenameOf(file),
    line: origLine,
    column: origCol,
    name,
    rawSource,
  };
}

export function extractSourceMappingUrl(jsCode) {
  if (typeof jsCode !== "string" || !jsCode) return "";
  // Scan from the last 16KB for external refs, or last 4MB if an inline data: URI sits at EOF
  const markerIdx = jsCode.lastIndexOf("sourceMappingURL=");
  if (markerIdx < 0) return "";
  const lineStart = Math.max(0, jsCode.lastIndexOf("\n", markerIdx) + 1);
  const lineEnd = jsCode.indexOf("\n", markerIdx);
  const line = (lineEnd >= 0 ? jsCode.slice(lineStart, lineEnd) : jsCode.slice(lineStart)).trim();
  const match = /^(?:\/\/|\/\*)[@#]\s*sourceMappingURL=([^\s*]+)(?:\s*\*\/)?$/.exec(line);
  return match ? match[1].trim() : "";
}

function decodeInlineSourceMap(dataUri) {
  if (typeof dataUri !== "string" || !dataUri.startsWith("data:")) return null;
  const match = /^data:application\/json(?:;[^;,]+)*?(;base64)?,(.+)$/i.exec(dataUri);
  if (!match) return null;
  const isBase64 = Boolean(match[1]);
  const payload = match[2];
  if (payload.length > Math.ceil(MAX_MAP_BYTES * 1.4)) return null;
  try {
    const jsonText = isBase64 ? Buffer.from(payload, "base64").toString("utf8") : decodeURIComponent(payload);
    if (Buffer.byteLength(jsonText, "utf8") > MAX_MAP_BYTES) return null;
    return parseSourceMap(jsonText);
  } catch {
    return null;
  }
}

export function isLoopbackHttpUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return false;
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
  } catch {
    return false;
  }
}

function confineToRoot(rootDir, targetPath) {
  if (!rootDir || !targetPath || targetPath.includes("\0")) return null;
  const resolvedRoot = path.resolve(rootDir);
  const resolved = path.resolve(resolvedRoot, targetPath);
  if (resolved !== resolvedRoot && !resolved.startsWith(resolvedRoot + path.sep)) {
    return null;
  }
  return { resolvedRoot, resolved };
}

function verifyRealpathInsideRoot(resolvedRoot, candidatePath) {
  try {
    const realRoot = realpathSync(resolvedRoot);
    const realFile = realpathSync(candidatePath);
    if (realFile !== realRoot && !realFile.startsWith(realRoot + path.sep)) return null;
    return realFile;
  } catch {
    return null;
  }
}

async function readSafeFileText(resolvedRoot, candidatePath, maxBytes) {
  const realFile = verifyRealpathInsideRoot(resolvedRoot, candidatePath);
  if (!realFile) return null;
  try {
    const st = await stat(realFile);
    if (!st.isFile() || st.size <= 0 || st.size > maxBytes) return null;
    const text = await readFile(realFile, "utf8");
    return { realFile, mtimeMs: st.mtimeMs, text };
  } catch {
    return null;
  }
}

function extractRelativeCandidates(rawUrl, file) {
  const rels = new Set();
  const addFromPath = (rawPath) => {
    if (typeof rawPath !== "string" || !rawPath.trim()) return;
    let p = rawPath.trim();
    if (/^https?:\/\//i.test(p)) {
      try {
        p = new URL(p).pathname;
      } catch {
        return;
      }
    }
    p = p.replace(/[?#].*$/, "").replace(/\\/g, "/");
    try {
      if (p.includes("%")) p = decodeURIComponent(p);
    } catch {
      return;
    }
    if (p.includes("\0")) return;
    p = p.replace(/^\/+/, "");
    if (!p || p.startsWith("../") || p.includes("/../") || p === ".." || /^[A-Za-z]:/.test(p)) return;

    rels.add(p);
    if (p.startsWith("_next/")) {
      rels.add(`.next/${p.slice("_next/".length)}`);
    }
    if (!p.startsWith("dist/")) rels.add(`dist/${p}`);
    if (!p.startsWith("build/")) rels.add(`build/${p}`);
    if (!p.startsWith("out/")) rels.add(`out/${p}`);
    if (!p.startsWith("public/")) rels.add(`public/${p}`);
    if (!p.startsWith(".output/public/")) rels.add(`.output/public/${p}`);
  };

  addFromPath(rawUrl);
  addFromPath(file);
  return [...rels];
}

async function loadMapFromDisk(rawUrl, file, roots) {
  const candidates = extractRelativeCandidates(rawUrl, file);
  if (!candidates.length) return null;

  for (const rootDir of roots) {
    for (const rel of candidates) {
      // 1. Direct sibling <rel>.map
      const mapConfined = confineToRoot(rootDir, `${rel}.map`);
      if (mapConfined) {
        const realMap = verifyRealpathInsideRoot(mapConfined.resolvedRoot, mapConfined.resolved);
        if (realMap) {
          try {
            const st = await stat(realMap);
            if (st.isFile() && st.size > 0 && st.size <= MAX_MAP_BYTES) {
              const cacheKey = `disk:${realMap}:${st.mtimeMs}`;
              const cached = cacheGet(cacheKey);
              if (cached !== undefined) return cached;
              const parsed = parseSourceMap(await readFile(realMap, "utf8"));
              cacheSet(cacheKey, parsed);
              if (parsed) return parsed;
            }
          } catch {
            /* continue */
          }
        }
      }

      // 2. Inspect compiled JS file for inline or relative //# sourceMappingURL=
      const jsConfined = confineToRoot(rootDir, rel);
      if (!jsConfined) continue;
      const jsData = await readSafeFileText(jsConfined.resolvedRoot, jsConfined.resolved, MAX_JS_BYTES);
      if (!jsData) continue;

      const jsCacheKey = `js:${jsData.realFile}:${jsData.mtimeMs}`;
      const cachedFromJs = cacheGet(jsCacheKey);
      if (cachedFromJs !== undefined) {
        if (cachedFromJs) return cachedFromJs;
        continue;
      }

      const smu = extractSourceMappingUrl(jsData.text);
      if (!smu) {
        cacheSet(jsCacheKey, null);
        continue;
      }
      if (smu.startsWith("data:")) {
        const parsed = decodeInlineSourceMap(smu);
        cacheSet(jsCacheKey, parsed);
        if (parsed) return parsed;
        continue;
      }
      if (/^[a-z][a-z0-9+.-]*:/i.test(smu)) {
        cacheSet(jsCacheKey, null);
        continue;
      }
      const refClean = smu.replace(/[?#].*$/, "");
      let decodedRef = refClean;
      try {
        if (decodedRef.includes("%")) decodedRef = decodeURIComponent(decodedRef);
      } catch {
        cacheSet(jsCacheKey, null);
        continue;
      }
      const refPath = path.resolve(path.dirname(jsData.realFile), decodedRef);
      const refConfined = confineToRoot(jsConfined.resolvedRoot, refPath);
      if (!refConfined) {
        cacheSet(jsCacheKey, null);
        continue;
      }
      const mapData = await readSafeFileText(refConfined.resolvedRoot, refConfined.resolved, MAX_MAP_BYTES);
      const parsed = mapData ? parseSourceMap(mapData.text) : null;
      cacheSet(jsCacheKey, parsed);
      if (parsed) return parsed;
    }
  }
  return null;
}

async function fetchBoundedText(url, maxBytes, fetchImpl) {
  if (!isLoopbackHttpUrl(url)) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      redirect: "error",
      signal: ctrl.signal,
      headers: { accept: "application/json, text/javascript, */*;q=0.1" },
    });
    if (!res || !res.ok) return null;
    const cl = Number(res.headers?.get?.("content-length"));
    if (Number.isFinite(cl) && cl > maxBytes) return null;
    const text = await res.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) return null;
    return text;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function loadMapFromLoopbackUrl(rawUrl, fetchImpl) {
  if (!isLoopbackHttpUrl(rawUrl) || typeof fetchImpl !== "function") return null;
  const cleanUrl = rawUrl.replace(/#.*$/, "");
  const cacheKey = `url:${cleanUrl}`;
  const cached = cacheGet(cacheKey, URL_CACHE_TTL_MS);
  if (cached !== undefined) return cached;

  let parsed = null;
  const baseNoQuery = cleanUrl.replace(/\?.*$/, "");
  const directMapUrl = `${baseNoQuery}.map`;
  const directText = await fetchBoundedText(directMapUrl, MAX_MAP_BYTES, fetchImpl);
  if (directText) {
    parsed = parseSourceMap(directText);
  }

  if (!parsed) {
    const jsText = await fetchBoundedText(cleanUrl, MAX_JS_BYTES, fetchImpl);
    if (jsText) {
      const smu = extractSourceMappingUrl(jsText);
      if (smu.startsWith("data:")) {
        parsed = decodeInlineSourceMap(smu);
      } else if (smu) {
        try {
          const resolvedUrl = new URL(smu, cleanUrl).toString();
          if (isLoopbackHttpUrl(resolvedUrl)) {
            const refText = await fetchBoundedText(resolvedUrl, MAX_MAP_BYTES, fetchImpl);
            if (refText) parsed = parseSourceMap(refText);
          }
        } catch {
          /* ignore */
        }
      }
    }
  }

  cacheSet(cacheKey, parsed);
  return parsed;
}

export function isLikelyCompiledSource(source) {
  if (!source || typeof source !== "object") return false;
  if (!Number.isInteger(source.line) || source.line <= 0) return false;
  const raw = typeof source.rawUrl === "string" ? source.rawUrl : "";
  const file = typeof source.file === "string" ? source.file : "";
  const probe = raw || file;
  if (!probe) return false;
  const clean = probe.replace(/[?#].*$/, "");
  if (/\.(?:js|mjs|cjs)$/i.test(clean)) return true;
  if (/(?:^|\/)(?:_next\/static\/chunks|assets|dist|build)\//i.test(clean)) return true;
  if (/[?&](?:v|t)=/.test(raw) && !/\.(?:css|html?)$/i.test(clean)) return true;
  return false;
}

export async function resolveSourceMetaViaMap(
  source,
  {
    roots = [process.cwd()],
    allowLoopbackFetch = true,
    fetchImpl = typeof globalThis.fetch === "function" ? globalThis.fetch : null,
  } = {}
) {
  if (!isLikelyCompiledSource(source)) return source;

  const validRoots = (Array.isArray(roots) ? roots : [roots]).filter(
    (r) => typeof r === "string" && r.trim() !== ""
  );

  let parsedMap = null;
  if (validRoots.length) {
    parsedMap = await loadMapFromDisk(source.rawUrl || "", source.file || "", validRoots);
  }
  if (!parsedMap && allowLoopbackFetch && source.rawUrl) {
    parsedMap = await loadMapFromLoopbackUrl(source.rawUrl, fetchImpl);
  }
  if (!parsedMap) return source;

  const mapped = originalPositionFor(parsedMap, source.line, source.column || 1);
  if (!mapped || !mapped.file) return source;

  const nextLine = mapped.line ?? source.line;
  const nextCol = mapped.column ?? source.column ?? null;
  const nextLoc = nextLine ? `${mapped.file}:${nextLine}` : mapped.file;
  const nextShortLoc = nextLine ? `${mapped.shortFile}:${nextLine}` : mapped.shortFile;

  return {
    ...source,
    file: mapped.file,
    shortFile: mapped.shortFile,
    line: nextLine,
    column: nextCol,
    location: nextLoc,
    shortLocation: nextShortLoc,
    sourceMapped: true,
  };
}
