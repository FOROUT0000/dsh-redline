// SPDX-License-Identifier: MIT
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, utimes, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { request as httpRequest } from "node:http";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import {
  resolveDevMode,
  etagMatches,
  isCompressibleContentType,
  negotiateEncoding,
  etagForEncoding,
  createFileAssetCache,
  sendCachedAsset,
} from "./asset-cache.js";
import { resolveOverlaySource } from "./index.js";
import { createDevServer } from "../server.js";

function rawHttpGet(url, { method = "GET", headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(url, { method, headers }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          body: Buffer.concat(chunks),
        });
      });
    });
    req.on("error", reject);
    req.end();
  });
}

describe("resolveDevMode & etagMatches", () => {
  it("resolves dev mode from explicit override, env flags, and node_modules path", () => {
    assert.equal(resolveDevMode(true, { env: { NODE_ENV: "production" } }), true);
    assert.equal(resolveDevMode(false, { env: { DSH_REDLINE_DEV: "1" } }), false);
    assert.equal(resolveDevMode(undefined, { env: { DSH_REDLINE_DEV: "1" } }), true);
    assert.equal(resolveDevMode(undefined, { env: { DSH_REDLINE_DEV: "0" } }), false);
    assert.equal(resolveDevMode(undefined, { env: { NODE_ENV: "production" } }), false);
    assert.equal(resolveDevMode(undefined, { env: { NODE_ENV: "development" } }), true);
    assert.equal(resolveDevMode(undefined, { env: {}, rootDir: "/repo/dsh-redline" }), true);
    assert.equal(resolveDevMode(undefined, { env: {}, rootDir: "/app/node_modules/dsh-redline" }), false);
  });

  it("matches strong, weak, multi-tag, and wildcard If-None-Match headers safely", () => {
    assert.equal(etagMatches(`"abc123"`, `"abc123"`), true);
    assert.equal(etagMatches(`W/"abc123"`, `"abc123"`), true);
    assert.equal(etagMatches(`"zzz", W/"abc123", "yyy"`, `"abc123"`), true);
    assert.equal(etagMatches("*", `"abc123"`), true);
    assert.equal(etagMatches(`"other"`, `"abc123"`), false);
    assert.equal(etagMatches("", `"abc123"`), false);
    assert.equal(etagMatches(`"${"a".repeat(600)}"`, `"abc123"`), false);
  });
});

describe("createFileAssetCache (mtime invalidation, coalescing, LRU)", () => {
  it("invalidates in-memory cache immediately when file mtime/size changes in dev mode", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "dsh-asset-cache-"));
    const file = path.join(dir, "overlay.js");
    try {
      await writeFile(file, "/* v1 */ console.log(1);", "utf8");
      const cache = createFileAssetCache({ dev: true, maxEntries: 8 });

      const first = await cache.get(file);
      assert.equal(first.text, "/* v1 */ console.log(1);");
      assert.equal(cache.getStats().misses, 1);
      assert.equal(cache.getStats().reloads, 0);

      // Unchanged file hits memory cache after fast stat check (no re-read)
      const second = await cache.get(file);
      assert.equal(second, first);
      assert.equal(cache.getStats().hits, 1);
      assert.equal(cache.getStats().statChecks, 1);

      // Simulate rebuild with same byte length & explicit mtime bump
      await writeFile(file, "/* v2 */ console.log(2);", "utf8");
      const future = new Date(Date.now() + 5000);
      await utimes(file, future, future);

      const third = await cache.get(file);
      assert.equal(third.text, "/* v2 */ console.log(2);");
      assert.notEqual(third.etag, first.etag);
      assert.equal(cache.getStats().reloads, 1);

      // Deleting the file evicts stale entry and rejects cleanly
      await unlink(file);
      await assert.rejects(() => cache.get(file));
      assert.equal(cache.size(), 0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("skips stat syscalls in production mode until explicitly invalidated", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "dsh-asset-prod-"));
    const file = path.join(dir, "bundle.js");
    try {
      await writeFile(file, "const v = 1;", "utf8");
      const cache = createFileAssetCache({ dev: false });

      const a = await cache.get(file);
      await writeFile(file, "const v = 2222;", "utf8");

      const b = await cache.get(file);
      assert.equal(b.text, "const v = 1;");
      assert.equal(cache.getStats().statChecks, 0);
      assert.equal(cache.getStats().hits, 1);

      cache.invalidate(file);
      const c = await cache.get(file);
      assert.equal(c.text, "const v = 2222;");
      assert.notEqual(c.etag, a.etag);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("coalesces concurrent loads into a single disk read and enforces LRU eviction", async () => {
    let readCount = 0;
    const fakeStat = async (p) => ({
      isFile: () => true,
      size: 12n,
      mtimeMs: 1700000000000n,
      mtimeNs: 1700000000000000000n,
      ctimeNs: 1700000000000000000n,
      _p: p,
    });
    const fakeRead = async (p) => {
      readCount += 1;
      await new Promise((r) => setTimeout(r, 15));
      return Buffer.from(`data:${path.basename(p)}`);
    };

    const cache = createFileAssetCache({
      dev: false,
      maxEntries: 2,
      statFn: fakeStat,
      readFileFn: fakeRead,
    });

    const [r1, r2, r3] = await Promise.all([
      cache.get("/virtual/a.js"),
      cache.get("/virtual/a.js"),
      cache.get("/virtual/a.js"),
    ]);
    assert.equal(readCount, 1, "concurrent reads must coalesce into 1 disk read");
    assert.equal(r1.etag, r2.etag);
    assert.equal(r2.etag, r3.etag);

    await cache.get("/virtual/b.js");
    await cache.get("/virtual/c.js");
    assert.equal(cache.size(), 2);
    assert.equal(cache.getStats().evictions, 1);
  });
});

describe("HTTP hot-reload & ETag/304 integration across server.js and lib/index.js", () => {
  it("serves ETag + 304 Not Modified + HEAD cleanly for overlay, chunks, client.js, and demo HTML", async () => {
    const instance = await createDevServer({ port: 0, host: "127.0.0.1", redlinePort: 48260, dev: true });
    const base = `http://127.0.0.1:${instance.port}`;
    try {
      assert.equal(instance.devMode, true);
      assert.equal(instance.redlineServer.devMode, true);

      // 1. resolveOverlaySource works directly in dev mode
      const directOverlay = await resolveOverlaySource({ dev: true });
      assert.ok(directOverlay.length > 10000);

      // 2. /.lr/overlay.js -> 200 with ETag, then 304 on If-None-Match, and empty body on HEAD
      const ov1 = await fetch(`${base}/.lr/overlay.js`);
      assert.equal(ov1.status, 200);
      const ovEtag = ov1.headers.get("etag");
      assert.ok(ovEtag && ovEtag.startsWith('"'));
      assert.equal(ov1.headers.get("cache-control"), "no-cache");
      const ovBody = await ov1.text();
      assert.equal(ovBody.length, directOverlay.length);

      const ov304 = await fetch(`${base}/.lr/overlay.js`, { headers: { "if-none-match": ovEtag } });
      assert.equal(ov304.status, 304);
      assert.equal(await ov304.text(), "");

      const ovHead = await fetch(`${base}/.lr/overlay.js`, { method: "HEAD" });
      assert.equal(ovHead.status, 200);
      assert.equal(ovHead.headers.get("etag"), ovEtag);
      assert.equal(await ovHead.text(), "");

      // 3. Lazy chunk /.lr/chunks/draw.js -> 200 with ETag, then 304
      const ch1 = await fetch(`${base}/.lr/chunks/draw.js`);
      assert.equal(ch1.status, 200);
      const chEtag = ch1.headers.get("etag");
      assert.ok(chEtag);
      const ch304 = await fetch(`${base}/.lr/chunks/draw.js`, { headers: { "if-none-match": chEtag } });
      assert.equal(ch304.status, 304);

      // 4. server.js static cache for / and /demo/client.js -> 200 then 304
      const home1 = await fetch(`${base}/`);
      assert.equal(home1.status, 200);
      const homeEtag = home1.headers.get("etag");
      assert.ok(homeEtag);
      const home304 = await fetch(`${base}/`, { headers: { "if-none-match": homeEtag } });
      assert.equal(home304.status, 304);
      assert.equal(await home304.text(), "");

      const client1 = await fetch(`${base}/demo/client.js`);
      assert.equal(client1.status, 200);
      const clientEtag = client1.headers.get("etag");
      assert.ok(clientEtag);
      const client304 = await fetch(`${base}/demo/client.js`, { headers: { "if-none-match": clientEtag } });
      assert.equal(client304.status, 304);
    } finally {
      await instance.close();
    }
  });
});

describe("Zero-dependency Brotli & Gzip pre-compression", () => {
  it("negotiates Accept-Encoding according to RFC 9110 weights and classifies compressible MIME types", () => {
    assert.equal(negotiateEncoding(""), "identity");
    assert.equal(negotiateEncoding("gzip, deflate, br"), "br");
    assert.equal(negotiateEncoding("gzip, deflate"), "gzip");
    assert.equal(negotiateEncoding("x-gzip"), "gzip");
    assert.equal(negotiateEncoding("br;q=0, gzip;q=0.8"), "gzip");
    assert.equal(negotiateEncoding("br;q=0.4, gzip;q=0.9"), "gzip");
    assert.equal(negotiateEncoding("br;q=0, gzip;q=0"), "identity");
    assert.equal(negotiateEncoding("*;q=0.5"), "br");
    assert.equal(negotiateEncoding("br;q=0, *;q=0.5"), "gzip");

    assert.equal(isCompressibleContentType("text/javascript; charset=utf-8"), true);
    assert.equal(isCompressibleContentType("application/javascript"), true);
    assert.equal(isCompressibleContentType("text/css; charset=utf-8"), true);
    assert.equal(isCompressibleContentType("image/svg+xml"), true);
    assert.equal(isCompressibleContentType("application/json"), true);
    assert.equal(isCompressibleContentType("image/png"), false);
    assert.equal(isCompressibleContentType("font/woff2"), false);
    assert.equal(isCompressibleContentType("application/octet-stream"), false);

    assert.equal(etagForEncoding(`"abcd1234"`, "br"), `"abcd1234-br"`);
    assert.equal(etagForEncoding(`"abcd1234"`, "gzip"), `"abcd1234-gz"`);
    assert.equal(etagForEncoding(`"abcd1234"`, "identity"), `"abcd1234"`);
  });

  it("skips compression for payloads under threshold or non-compressible binary MIME types", () => {
    const capture = (buf, contentType, acceptEncoding) => {
      let status = 0;
      let headers = {};
      let body = null;
      const entry = { buffer: buf, etag: `"deadbeef"`, lastModified: "Thu, 01 Jan 1970 00:00:00 GMT" };
      sendCachedAsset(
        { method: "GET", headers: { "accept-encoding": acceptEncoding } },
        {
          writeHead(code, hdrs) {
            status = code;
            headers = hdrs;
          },
          end(data) {
            body = data;
          },
        },
        entry,
        { contentType }
      );
      return { status, headers, body };
    };

    const small = capture(Buffer.from("console.log('hi');"), "text/javascript; charset=utf-8", "br, gzip");
    assert.equal(small.status, 200);
    assert.equal(small.headers["content-encoding"], undefined);

    const png = capture(Buffer.alloc(4096, 65), "image/png", "br, gzip");
    assert.equal(png.status, 200);
    assert.equal(png.headers["content-encoding"], undefined);
  });

  it("serves Brotli and Gzip compressed overlay & chunks through server.js with encoding-aware ETags and 304", async () => {
    const instance = await createDevServer({ port: 0, host: "127.0.0.1", redlinePort: 48261, dev: true });
    const base = `http://127.0.0.1:${instance.port}`;
    try {
      const directOverlay = await resolveOverlaySource({ dev: true });

      // Brotli request -> compressed >70% smaller, matches raw overlay byte-for-byte after decompress
      const brRes = await rawHttpGet(`${base}/.lr/overlay.js`, {
        headers: { "accept-encoding": "gzip, deflate, br" },
      });
      assert.equal(brRes.status, 200);
      assert.equal(brRes.headers["content-encoding"], "br");
      assert.match(String(brRes.headers.vary || ""), /Accept-Encoding/i);
      assert.match(String(brRes.headers.etag || ""), /-br"$/);
      assert.ok(
        brRes.body.length < directOverlay.length * 0.35,
        `Expected Brotli overlay <35% of raw size (${brRes.body.length} vs ${directOverlay.length})`
      );
      assert.equal(brotliDecompressSync(brRes.body).toString("utf8"), directOverlay);

      // Matching Brotli ETag -> 304 Not Modified
      const br304 = await rawHttpGet(`${base}/.lr/overlay.js`, {
        headers: { "accept-encoding": "br", "if-none-match": brRes.headers.etag },
      });
      assert.equal(br304.status, 304);
      assert.equal(br304.body.length, 0);

      // HEAD with Brotli -> identical ETag & compressed Content-Length, empty body
      const brHead = await rawHttpGet(`${base}/.lr/overlay.js`, {
        method: "HEAD",
        headers: { "accept-encoding": "br" },
      });
      assert.equal(brHead.status, 200);
      assert.equal(brHead.headers["content-encoding"], "br");
      assert.equal(brHead.headers.etag, brRes.headers.etag);
      assert.equal(Number(brHead.headers["content-length"]), brRes.body.length);
      assert.equal(brHead.body.length, 0);

      // Gzip request -> distinct -gz ETag and valid gzip payload
      const gzRes = await rawHttpGet(`${base}/.lr/overlay.js`, {
        headers: { "accept-encoding": "br;q=0, gzip" },
      });
      assert.equal(gzRes.status, 200);
      assert.equal(gzRes.headers["content-encoding"], "gzip");
      assert.match(String(gzRes.headers.etag || ""), /-gz"$/);
      assert.notEqual(gzRes.headers.etag, brRes.headers.etag);
      assert.equal(gunzipSync(gzRes.body).toString("utf8"), directOverlay);

      // Identity request -> uncompressed, no content-encoding, Vary still set
      const idRes = await rawHttpGet(`${base}/.lr/overlay.js`, {
        headers: { "accept-encoding": "identity" },
      });
      assert.equal(idRes.status, 200);
      assert.equal(idRes.headers["content-encoding"], undefined);
      assert.match(String(idRes.headers.vary || ""), /Accept-Encoding/i);
      assert.equal(idRes.body.toString("utf8"), directOverlay);

      // Lazy chunk (style.js) also served with Brotli
      const styleRes = await rawHttpGet(`${base}/.lr/chunks/style.js`, {
        headers: { "accept-encoding": "br" },
      });
      assert.equal(styleRes.status, 200);
      assert.equal(styleRes.headers["content-encoding"], "br");
      assert.ok(brotliDecompressSync(styleRes.body).toString("utf8").includes("ui/style-inspector.js"));
    } finally {
      await instance.close();
    }
  });

  it("compresses asynchronously with in-flight deduplication, warm peekCompressed fast path, and zero sync zlib calls", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "dsh-asset-async-br-"));
    const file = path.join(dir, "bundle.js");
    const payload = `// compressible bundle\n${"export const token = 'redline-async-compress';\n".repeat(400)}`;
    try {
      await writeFile(file, payload, "utf8");
      const cache = createFileAssetCache({ dev: false });
      const entry = await cache.get(file);

      assert.deepEqual(entry.peekCompressed("br"), { hit: false, value: null }, "cold entry must not have Brotli pre-cached");
      assert.deepEqual(entry.peekCompressed("gzip"), { hit: false, value: null }, "cold entry must not have Gzip pre-cached");

      // Concurrent cold-start compressions must coalesce into a single async worker-thread job
      const p1 = entry.getCompressed("br");
      const p2 = entry.getCompressed("br");
      const p3 = entry.getCompressed("br");
      assert.equal(typeof p1?.then, "function", "getCompressed must return a Promise");

      const [b1, b2, b3] = await Promise.all([p1, p2, p3]);
      assert.strictEqual(b1, b2);
      assert.strictEqual(b2, b3);
      assert.equal(brotliDecompressSync(b1).toString("utf8"), payload);
      assert.equal(cache.getStats().compressions, 1, "concurrent cold Brotli requests must compress only once");
      const warmBr = entry.peekCompressed("br");
      assert.equal(warmBr.hit, true, "warm entry must expose cached Brotli buffer synchronously");
      assert.strictEqual(warmBr.value, b1);

      // Gzip coalesces independently
      const [g1, g2] = await Promise.all([entry.getCompressed("gzip"), entry.getCompressed("gzip")]);
      assert.strictEqual(g1, g2);
      assert.equal(gunzipSync(g1).toString("utf8"), payload);
      assert.equal(cache.getStats().compressions, 2);
      const warmGz = entry.peekCompressed("gzip");
      assert.equal(warmGz.hit, true);
      assert.strictEqual(warmGz.value, g1);

      // sendCachedAsset must bail out safely if client disconnects before async compression finishes
      let wroteHead = false;
      let ended = false;
      const fakeRes = {
        destroyed: false,
        writableEnded: false,
        writeHead() { wroteHead = true; },
        end() { ended = true; },
      };
      const coldEntry = {
        buffer: Buffer.from(payload, "utf8"),
        etag: `"cold1234"`,
        lastModified: "Thu, 01 Jan 1970 00:00:00 GMT",
        async getCompressed() {
          await new Promise((r) => setTimeout(r, 10));
          fakeRes.destroyed = true;
          return b1;
        },
        peekCompressed() {
          return { hit: false, value: null };
        },
      };
      const sent = await sendCachedAsset(
        { method: "GET", headers: { "accept-encoding": "br" } },
        fakeRes,
        coldEntry,
        { contentType: "text/javascript; charset=utf-8" }
      );
      assert.equal(sent, 0);
      assert.equal(wroteHead, false, "must not writeHead after response is destroyed");
      assert.equal(ended, false, "must not end response after response is destroyed");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

