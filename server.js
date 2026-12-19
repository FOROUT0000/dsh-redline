// SPDX-License-Identifier: MIT
import { createServer, request as httpRequest } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startServer, globalPending } from "./lib/index.js";
import { createFileAssetCache, resolveDevMode, sendCachedAsset } from "./lib/asset-cache.js";
import {
  contentTypeFor,
  isSameOriginAsHost,
  resolveStaticPath,
  rewriteProxiedApiBase
} from "./lib/dev-server-helpers.js";

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DOCS_DIR = path.join(ROOT_DIR, "docs");

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function forwardToRedline(req, res, redlinePort) {
  const incomingHost = typeof req.headers.host === "string" ? req.headers.host : "";
  const incomingOrigin = typeof req.headers.origin === "string" ? req.headers.origin : undefined;
  const loopbackHost = `127.0.0.1:${redlinePort}`;

  const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
  const isRedlineStaticAsset = pathname.startsWith("/.lr/");
  const shouldRewriteHtml =
    !isRedlineStaticAsset &&
    (pathname.startsWith("/p/") || (typeof req.headers.cookie === "string" && req.headers.cookie.includes("lr_session=")));

  const headers = {};
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();
    if (lower === "host" || lower === "origin" || lower === "connection") continue;
    if (lower === "accept-encoding" && shouldRewriteHtml) continue;
    headers[key] = value;
  }
  headers.host = loopbackHost;
  if (incomingOrigin !== undefined) {
    headers.origin = isSameOriginAsHost(incomingOrigin, incomingHost)
      ? `http://${loopbackHost}`
      : incomingOrigin;
  }

  const upstream = httpRequest(
    {
      hostname: "127.0.0.1",
      port: redlinePort,
      method: req.method,
      path: req.url ?? "/",
      headers
    },
    async (upstreamRes) => {
      try {
        const body = await readBody(upstreamRes);
        const statusCode = upstreamRes.statusCode ?? 502;
        const contentType = String(upstreamRes.headers["content-type"] ?? "");
        const outHeaders = { ...upstreamRes.headers };
        delete outHeaders["transfer-encoding"];

        if (statusCode === 304 || req.method === "HEAD") {
          if (statusCode === 304) delete outHeaders["content-length"];
          res.writeHead(statusCode, outHeaders);
          res.end();
          return;
        }

        delete outHeaders["content-length"];
        let payload = body;
        if (shouldRewriteHtml && /text\/html/i.test(contentType)) {
          payload = Buffer.from(rewriteProxiedApiBase(body.toString("utf8"), redlinePort), "utf8");
        }
        outHeaders["content-length"] = String(payload.length);
        res.writeHead(statusCode, outHeaders);
        res.end(payload);
      } catch (error) {
        if (!res.headersSent) {
          res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
        }
        res.end(`Proxy error: ${String(error?.message ?? error)}`);
      }
    }
  );

  upstream.on("error", (error) => {
    if (!res.headersSent) {
      res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
    }
    res.end(`Upstream error: ${String(error?.message ?? error)}`);
  });

  req.pipe(upstream);
}

export async function createDevServer(options = {}) {
  const listenPort = Number.isInteger(options.port) ? options.port : Number(process.env.PORT || 3000);
  const listenHost = typeof options.host === "string" ? options.host : "0.0.0.0";
  const redlinePortOpt = Number.isInteger(options.redlinePort)
    ? options.redlinePort
    : process.env.DSH_REDLINE_PORT
      ? Number(process.env.DSH_REDLINE_PORT)
      : undefined;

  const devMode = resolveDevMode(typeof options.dev === "boolean" ? options.dev : true, {
    moduleUrl: import.meta.url
  });
  const staticCache = createFileAssetCache({
    dev: devMode,
    maxEntries: 64
  });

  const redlineServer = await startServer({
    ...(Number.isInteger(redlinePortOpt) ? { port: redlinePortOpt } : {}),
    dev: devMode
  });

  let lastDemoCheckoutAt = 0;

  const server = createServer(async (req, res) => {
    try {
      const parsed = new URL(req.url ?? "/", "http://127.0.0.1");
      const pathname = parsed.pathname;

      if (pathname.startsWith("/.lr/") || pathname === "/.lr" || pathname.startsWith("/p/")) {
        forwardToRedline(req, res, redlineServer.port);
        return;
      }

      if (pathname === "/api/demo/checkout" && req.method === "POST") {
        const now = Date.now();
        const isRace = now - lastDemoCheckoutAt < 750;
        lastDemoCheckoutAt = now;
        await readBody(req).catch(() => Buffer.alloc(0));
        const delayMs = isRace ? 190 : 120;
        await new Promise((r) => setTimeout(r, delayMs));
        const status = isRace ? 503 : 422;
        const payload = JSON.stringify(
          isRace
            ? { ok: false, code: "RACE_LOCK_TIMEOUT", error: "Concurrent checkout request rejected (lock held by previous submit)" }
            : { ok: false, code: "COUPON_INVALID", error: "Promo code REDLINE26 expired or incompatible with active bundle" }
        );
        res.writeHead(status, {
          "content-type": "application/json; charset=utf-8",
          "content-length": String(Buffer.byteLength(payload)),
          "cache-control": "no-store"
        });
        res.end(payload);
        return;
      }

      if (pathname === "/api/demo/handoff-preview" && req.method === "GET") {
        const payload = JSON.stringify({
          ok: true,
          context: typeof globalPending.context === "string" ? globalPending.context : "",
          sections: Array.isArray(globalPending.sections) ? globalPending.sections : [],
          pinCount: Array.isArray(globalPending.snapshot?.pins) ? globalPending.snapshot.pins.length : 0,
        });
        res.writeHead(200, {
          "content-type": "application/json; charset=utf-8",
          "content-length": String(Buffer.byteLength(payload)),
          "cache-control": "no-store"
        });
        res.end(payload);
        return;
      }

      if (pathname === "/api/demo/slow-fail" && req.method === "GET") {
        await new Promise((r) => setTimeout(r, 150));
        const payload = JSON.stringify({
          ok: false,
          code: "PRICING_UPSTREAM_503",
          error: "Live pricing quote service timed out"
        });
        res.writeHead(503, {
          "content-type": "application/json; charset=utf-8",
          "content-length": String(Buffer.byteLength(payload)),
          "cache-control": "no-store"
        });
        res.end(payload);
        return;
      }

      if (req.method === "GET" || req.method === "HEAD") {
        if (pathname === "/demo/client.js") {
          const clientPath = path.join(ROOT_DIR, "lib", "client.js");
          const entry = await staticCache.get(clientPath);
          await sendCachedAsset(req, res, entry, {
            contentType: "text/javascript; charset=utf-8"
          });
          return;
        }
        const filePath = resolveStaticPath(pathname, DOCS_DIR);
        if (filePath !== null) {
          try {
            const entry = await staticCache.get(filePath);
            await sendCachedAsset(req, res, entry, {
              contentType: contentTypeFor(filePath)
            });
            return;
          } catch {
            // File not found under docs/; fall through to session proxy or 404
          }
        }
      }

      if (typeof req.headers.cookie === "string" && req.headers.cookie.includes("lr_session=")) {
        forwardToRedline(req, res, redlineServer.port);
        return;
      }

      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
    } catch (error) {
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      }
      res.end(`Internal error: ${String(error?.message ?? error)}`);
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(listenPort, listenHost, () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  const address = server.address();
  const actualPort = typeof address === "object" && address !== null ? address.port : listenPort;

  return {
    server,
    redlineServer,
    port: actualPort,
    redlinePort: redlineServer.port,
    devMode,
    staticCache,
    async close() {
      staticCache.clear();
      await new Promise((resolve) => server.close(resolve));
      await new Promise((resolve) => redlineServer.close(resolve));
    }
  };
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  const instance = await createDevServer();
  console.log(`dsh-redline dev server listening on http://0.0.0.0:${instance.port} (redline loopback :${instance.redlinePort})`);

  const shutdown = async () => {
    await instance.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
