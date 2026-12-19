// SPDX-License-Identifier: MIT
// Smart mtime/size-validated in-memory file cache with strong content ETags,
// zero-dependency Brotli/Gzip pre-compression, in-flight read deduplication,
// bounded LRU eviction, and HTTP 304 support.

import { readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { brotliCompress, constants as zlibConstants, gzip } from "node:zlib";

const brotliCompressAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);

const MAX_IF_NONE_MATCH_LENGTH = 512;
const MAX_ACCEPT_ENCODING_LENGTH = 256;
export const DEFAULT_MIN_COMPRESS_BYTES = 1024;

const BROTLI_OPTIONS = Object.freeze({
  params: {
    [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
    [zlibConstants.BROTLI_PARAM_QUALITY]: 5,
  },
});

const GZIP_OPTIONS = Object.freeze({ level: 6 });

const COMPRESSIBLE_EXACT_TYPES = new Set([
  "application/javascript",
  "application/x-javascript",
  "application/ecmascript",
  "application/json",
  "application/manifest+json",
  "application/xml",
  "application/xhtml+xml",
  "application/wasm",
  "image/svg+xml",
]);

export function resolveDevMode(explicit, opts = {}) {
  if (typeof explicit === "boolean") return explicit;
  const env = opts.env ?? process.env;
  const flag = typeof env?.DSH_REDLINE_DEV === "string" ? env.DSH_REDLINE_DEV.trim().toLowerCase() : "";
  if (flag === "1" || flag === "true" || flag === "yes") return true;
  if (flag === "0" || flag === "false" || flag === "no") return false;

  const nodeEnv = typeof env?.NODE_ENV === "string" ? env.NODE_ENV.trim().toLowerCase() : "";
  if (nodeEnv === "production") return false;
  if (nodeEnv === "development" || nodeEnv === "test") return true;

  let resolvedPath = "";
  if (typeof opts.rootDir === "string" && opts.rootDir !== "") {
    resolvedPath = path.resolve(opts.rootDir);
  } else if (typeof opts.moduleUrl === "string" && opts.moduleUrl !== "") {
    try {
      resolvedPath = fileURLToPath(opts.moduleUrl);
    } catch {
      resolvedPath = "";
    }
  }
  if (resolvedPath !== "") {
    const segments = resolvedPath.split(path.sep);
    return !segments.includes("node_modules");
  }
  return false;
}

export function computeWeakOrStrongEtag(buffer) {
  const digest = createHash("sha256").update(buffer).digest("hex").slice(0, 16);
  return `"${digest}"`;
}

export function isCompressibleContentType(contentType) {
  if (typeof contentType !== "string" || contentType === "") return false;
  const mime = contentType.split(";")[0].trim().toLowerCase();
  if (!mime) return false;
  if (mime.startsWith("text/")) return true;
  if (COMPRESSIBLE_EXACT_TYPES.has(mime)) return true;
  return mime.endsWith("+json") || mime.endsWith("+xml");
}

export function negotiateEncoding(acceptEncodingHeader) {
  if (typeof acceptEncodingHeader !== "string" || acceptEncodingHeader.trim() === "") {
    return "identity";
  }
  const raw = acceptEncodingHeader.slice(0, MAX_ACCEPT_ENCODING_LENGTH);
  const explicit = new Map();
  let wildcardQ = null;

  for (const part of raw.split(",")) {
    const segments = part.trim().split(";");
    const token = (segments[0] || "").trim().toLowerCase();
    if (!token) continue;
    let q = 1;
    for (let i = 1; i < segments.length; i += 1) {
      const param = segments[i].trim().toLowerCase();
      if (param.startsWith("q=")) {
        const parsed = Number(param.slice(2).trim());
        q = Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : 0;
      }
    }
    const normalized = token === "x-gzip" ? "gzip" : token;
    if (normalized === "*") {
      wildcardQ = wildcardQ === null ? q : Math.max(wildcardQ, q);
    } else if (normalized === "br" || normalized === "gzip" || normalized === "identity") {
      const prev = explicit.get(normalized);
      explicit.set(normalized, prev === undefined ? q : Math.max(prev, q));
    }
  }

  const qFor = (enc, fallback) => {
    if (explicit.has(enc)) return explicit.get(enc);
    if (wildcardQ !== null) return wildcardQ;
    return fallback;
  };

  const brQ = qFor("br", 0);
  const gzipQ = qFor("gzip", 0);
  const identityQ = qFor("identity", 0.0001);

  if (brQ > 0 && brQ >= gzipQ && brQ >= identityQ) return "br";
  if (gzipQ > 0 && gzipQ >= identityQ) return "gzip";
  return "identity";
}

export function etagForEncoding(baseEtag, encoding) {
  if (typeof baseEtag !== "string" || baseEtag === "") return baseEtag;
  const suffix = encoding === "br" ? "-br" : encoding === "gzip" ? "-gz" : "";
  if (!suffix) return baseEtag;
  if (baseEtag.endsWith('"')) {
    return `${baseEtag.slice(0, -1)}${suffix}"`;
  }
  return `${baseEtag}${suffix}`;
}

function mergeVaryHeader(existingVary, token) {
  if (typeof existingVary !== "string" || existingVary.trim() === "") return token;
  const items = existingVary
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (items.some((s) => s === "*" || s.toLowerCase() === token.toLowerCase())) {
    return items.join(", ");
  }
  items.push(token);
  return items.join(", ");
}

async function compressBufferAsync(buffer, encoding) {
  if (encoding === "br") {
    const out = await brotliCompressAsync(buffer, BROTLI_OPTIONS);
    return out.length < buffer.length ? out : null;
  }
  if (encoding === "gzip") {
    const out = await gzipAsync(buffer, GZIP_OPTIONS);
    return out.length < buffer.length ? out : null;
  }
  return null;
}

function normalizeEtagToken(token) {
  const trimmed = token.trim();
  if (trimmed.startsWith("W/") || trimmed.startsWith("w/")) {
    return trimmed.slice(2).trim();
  }
  return trimmed;
}

export function etagMatches(ifNoneMatchHeader, etag) {
  if (typeof ifNoneMatchHeader !== "string" || typeof etag !== "string") return false;
  if (ifNoneMatchHeader === "" || etag === "" || ifNoneMatchHeader.length > MAX_IF_NONE_MATCH_LENGTH) {
    return false;
  }
  const trimmed = ifNoneMatchHeader.trim();
  if (trimmed === "*") return true;
  const target = normalizeEtagToken(etag);
  const parts = trimmed.split(",");
  for (let i = 0; i < parts.length; i += 1) {
    if (normalizeEtagToken(parts[i]) === target) return true;
  }
  return false;
}

export function createFileAssetCache(options = {}) {
  const defaultDev = resolveDevMode(options.dev, {
    env: options.env,
    moduleUrl: options.moduleUrl,
    rootDir: options.rootDir,
  });
  const maxEntries = Number.isInteger(options.maxEntries) && options.maxEntries > 0 ? options.maxEntries : 64;
  const statFn = typeof options.statFn === "function" ? options.statFn : stat;
  const readFileFn = typeof options.readFileFn === "function" ? options.readFileFn : readFile;

  const entries = new Map();
  const inFlight = new Map();
  const stats = {
    hits: 0,
    misses: 0,
    reloads: 0,
    statChecks: 0,
    evictions: 0,
    compressions: 0,
  };

  function touchLru(key, entry) {
    entries.delete(key);
    entries.set(key, entry);
    while (entries.size > maxEntries) {
      const oldestKey = entries.keys().next().value;
      if (oldestKey === undefined) break;
      entries.delete(oldestKey);
      stats.evictions += 1;
    }
  }

  function makeEntry(buffer, info) {
    let cachedText = null;
    const compressedCache = Object.create(null);
    const compressedInFlight = Object.create(null);
    const mtimeMs = Number(info.mtimeMs);
    return {
      buffer,
      get text() {
        if (cachedText === null) cachedText = buffer.toString("utf8");
        return cachedText;
      },
      peekCompressed(encoding) {
        if (encoding !== "br" && encoding !== "gzip") return { hit: true, value: null };
        if (Object.prototype.hasOwnProperty.call(compressedCache, encoding)) {
          return { hit: true, value: compressedCache[encoding] };
        }
        return { hit: false, value: null };
      },
      async getCompressed(encoding) {
        if (encoding !== "br" && encoding !== "gzip") return null;
        if (Object.prototype.hasOwnProperty.call(compressedCache, encoding)) {
          return compressedCache[encoding];
        }
        if (Object.prototype.hasOwnProperty.call(compressedInFlight, encoding)) {
          return compressedInFlight[encoding];
        }
        const pending = compressBufferAsync(buffer, encoding)
          .then((out) => {
            compressedCache[encoding] = out;
            stats.compressions += 1;
            return out;
          })
          .finally(() => {
            if (compressedInFlight[encoding] === pending) {
              delete compressedInFlight[encoding];
            }
          });
        compressedInFlight[encoding] = pending;
        return pending;
      },
      size: info.size,
      mtimeMs,
      mtimeNs: info.mtimeNs,
      ctimeNs: info.ctimeNs,
      etag: computeWeakOrStrongEtag(buffer),
      lastModified: new Date(Number.isFinite(mtimeMs) ? mtimeMs : Date.now()).toUTCString(),
    };
  }

  async function loadFromDisk(key, hadExisting) {
    const existingPromise = inFlight.get(key);
    if (existingPromise !== undefined) return existingPromise;

    const promise = (async () => {
      const info = await statFn(key, { bigint: true });
      if (typeof info.isFile === "function" && !info.isFile()) {
        const err = new Error(`EISDIR: not a regular file: ${key}`);
        err.code = "EISDIR";
        throw err;
      }
      const buffer = await readFileFn(key);
      const entry = makeEntry(Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer), info);
      touchLru(key, entry);
      if (hadExisting) {
        stats.reloads += 1;
      } else {
        stats.misses += 1;
      }
      return entry;
    })();

    inFlight.set(key, promise);
    try {
      return await promise;
    } finally {
      if (inFlight.get(key) === promise) {
        inFlight.delete(key);
      }
    }
  }

  async function get(filePath, reqOptions = {}) {
    const key = path.resolve(filePath);
    const checkMtime = typeof reqOptions.dev === "boolean" ? reqOptions.dev : defaultDev;
    const cached = entries.get(key);

    if (cached !== undefined) {
      if (!checkMtime) {
        touchLru(key, cached);
        stats.hits += 1;
        return cached;
      }
      stats.statChecks += 1;
      let info;
      try {
        info = await statFn(key, { bigint: true });
      } catch (error) {
        entries.delete(key);
        throw error;
      }
      if (
        info.mtimeNs === cached.mtimeNs &&
        info.size === cached.size &&
        info.ctimeNs === cached.ctimeNs
      ) {
        touchLru(key, cached);
        stats.hits += 1;
        return cached;
      }
      return loadFromDisk(key, true);
    }

    return loadFromDisk(key, false);
  }

  async function getText(filePath, reqOptions = {}) {
    const entry = await get(filePath, reqOptions);
    return entry.text;
  }

  function invalidate(filePath) {
    if (typeof filePath !== "string" || filePath === "") return false;
    return entries.delete(path.resolve(filePath));
  }

  function clear() {
    entries.clear();
  }

  return {
    get,
    getText,
    invalidate,
    clear,
    isDev: () => defaultDev,
    size: () => entries.size,
    getStats: () => ({ ...stats }),
  };
}

export async function sendCachedAsset(req, res, entry, opts = {}) {
  const contentType = typeof opts.contentType === "string" ? opts.contentType : "application/octet-stream";
  const cacheControl = typeof opts.cacheControl === "string" ? opts.cacheControl : "no-cache";
  const extraHeaders = opts.extraHeaders && typeof opts.extraHeaders === "object" ? opts.extraHeaders : {};
  const ifNoneMatch = typeof req?.headers?.["if-none-match"] === "string" ? req.headers["if-none-match"] : "";
  const compressEnabled = opts.compress !== false;
  const minCompressBytes =
    Number.isFinite(opts.minCompressBytes) && opts.minCompressBytes >= 0
      ? opts.minCompressBytes
      : DEFAULT_MIN_COMPRESS_BYTES;

  const canCompress =
    compressEnabled &&
    entry.buffer.length >= minCompressBytes &&
    isCompressibleContentType(contentType);

  let payload = entry.buffer;
  let activeEncoding = "identity";

  if (canCompress) {
    const negotiated = negotiateEncoding(req?.headers?.["accept-encoding"]);
    if (negotiated === "br" || negotiated === "gzip") {
      let compressed = null;
      const peek = typeof entry.peekCompressed === "function" ? entry.peekCompressed(negotiated) : null;
      if (peek !== null && peek.hit) {
        compressed = peek.value;
      } else {
        compressed =
          typeof entry.getCompressed === "function"
            ? await entry.getCompressed(negotiated)
            : await compressBufferAsync(entry.buffer, negotiated);
      }
      if (compressed !== null) {
        payload = compressed;
        activeEncoding = negotiated;
      }
    }
  }

  if (res.writableEnded || res.destroyed) return 0;

  const selectedEtag = etagForEncoding(entry.etag, activeEncoding);
  const baseHeaders = {
    etag: selectedEtag,
    "last-modified": entry.lastModified,
    "cache-control": cacheControl,
    ...extraHeaders,
  };

  if (canCompress) {
    const existingVary = baseHeaders.vary ?? baseHeaders.Vary;
    delete baseHeaders.Vary;
    baseHeaders.vary = mergeVaryHeader(existingVary, "Accept-Encoding");
  }
  if (activeEncoding !== "identity") {
    baseHeaders["content-encoding"] = activeEncoding;
  }

  if ((req?.method === "GET" || req?.method === "HEAD") && etagMatches(ifNoneMatch, selectedEtag)) {
    res.writeHead(304, baseHeaders);
    res.end();
    return 304;
  }

  res.writeHead(200, {
    "content-type": contentType,
    "content-length": String(payload.length),
    ...baseHeaders,
  });
  res.end(req?.method === "HEAD" ? undefined : payload);
  return 200;
}
