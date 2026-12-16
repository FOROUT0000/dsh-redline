import test from "node:test";
import assert from "node:assert/strict";
import {
  CDP_WS_IDLE_TTL_MS,
  parseCdpEndpoints,
  isLoopbackWebSocketUrl,
  pickBestCdpTarget,
  clampCdpClipRect,
  captureViaCdp,
  closeCdpPool,
  resetCdpProbeCache,
} from "./cdp-capture.js";
import { rewriteHtml, COMPILED_REWRITE_ATTRS } from "./index.js";

test("parseCdpEndpoints enforces loopback-only SSRF protection and preserves priority", () => {
  const endpoints = parseCdpEndpoints({
    DSH_CDP_URL: "http://evil.example.com:9222, http://127.0.0.1:9333, ws://localhost:9444",
    REDLINE_CDP_PORT: "9555",
  });

  assert.equal(endpoints.some((u) => u.includes("evil.example.com")), false);
  assert.equal(endpoints[0], "http://127.0.0.1:9333");
  assert.equal(endpoints[1], "http://localhost:9444");
  assert.equal(endpoints[2], "http://127.0.0.1:9555");
  assert.ok(endpoints.includes("http://127.0.0.1:9222"));
  assert.ok(endpoints.includes("http://127.0.0.1:9223"));
});

test("isLoopbackWebSocketUrl accepts only loopback ws/wss URLs", () => {
  assert.equal(isLoopbackWebSocketUrl("ws://127.0.0.1:9222/devtools/page/1"), true);
  assert.equal(isLoopbackWebSocketUrl("ws://localhost:9222/devtools/page/1"), true);
  assert.equal(isLoopbackWebSocketUrl("wss://[::1]:9222/devtools/page/1"), true);
  assert.equal(isLoopbackWebSocketUrl("ws://10.0.0.5:9222/devtools/page/1"), false);
  assert.equal(isLoopbackWebSocketUrl("http://127.0.0.1:9222/devtools/page/1"), false);
  assert.equal(isLoopbackWebSocketUrl("not-a-url"), false);
});

test("pickBestCdpTarget prioritizes exact URL, then pathname, then origin, ignoring extensions and non-loopback targets", () => {
  const targets = [
    { type: "page", url: "devtools://devtools/bundled/inspector.html", webSocketDebuggerUrl: "ws://127.0.0.1:9222/devtools/page/dt" },
    { type: "page", url: "http://127.0.0.1:3000/demo", webSocketDebuggerUrl: "ws://evil.com:9222/devtools/page/ssrf" },
    { type: "page", url: "http://127.0.0.1:3000/other", webSocketDebuggerUrl: "ws://127.0.0.1:9222/devtools/page/origin" },
    { type: "page", url: "http://127.0.0.1:3000/demo?a=1", webSocketDebuggerUrl: "ws://127.0.0.1:9222/devtools/page/path" },
    { type: "page", url: "http://127.0.0.1:3000/demo?a=2", webSocketDebuggerUrl: "ws://127.0.0.1:9222/devtools/page/exact" },
  ];

  assert.equal(pickBestCdpTarget(targets, "http://127.0.0.1:3000/demo?a=2")?.webSocketDebuggerUrl, "ws://127.0.0.1:9222/devtools/page/exact");
  assert.equal(pickBestCdpTarget(targets, "http://127.0.0.1:3000/demo?a=99")?.webSocketDebuggerUrl, "ws://127.0.0.1:9222/devtools/page/path");
  assert.equal(pickBestCdpTarget(targets, "http://127.0.0.1:3000/missing")?.webSocketDebuggerUrl, "ws://127.0.0.1:9222/devtools/page/origin");
});

test("clampCdpClipRect stays strictly inside viewport bounds and rejects degenerate rects", () => {
  assert.equal(clampCdpClipRect({ x: 0, y: 0, width: 2, height: 10 }, { width: 1280, height: 800 }), null);
  const clamped = clampCdpClipRect({ x: -20, y: 798, width: 300, height: 200, scale: 3 }, { width: 1280, height: 800 });
  assert.deepEqual(clamped, { x: 0, y: 796, width: 300, height: 4, scale: 2 });
});

test("captureViaCdp pools WebSocket across sequential & concurrent captures, skips repeated /json/list, and caches negative probes", async () => {
  resetCdpProbeCache();
  assert.ok(CDP_WS_IDLE_TTL_MS >= 15_000 && CDP_WS_IDLE_TTL_MS <= 30_000);

  const sentCommands = [];
  let wsOpenCount = 0;
  let wsClosedCount = 0;

  class MockWebSocket {
    constructor(url) {
      wsOpenCount += 1;
      this.url = url;
      this.readyState = 0;
      this.listeners = new Map();
      queueMicrotask(() => {
        if (this.readyState === 0) {
          this.readyState = 1;
          for (const fn of this.listeners.get("open") || []) fn();
        }
      });
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    send(payload) {
      const parsed = JSON.parse(payload);
      sentCommands.push(parsed);
      queueMicrotask(() => {
        for (const fn of this.listeners.get("message") || []) {
          fn({ data: JSON.stringify({ id: parsed.id, result: { data: `RkFLRV9KUEVH_${parsed.id}` } }) });
        }
      });
    }
    close() {
      if (this.readyState === 3) return;
      this.readyState = 3;
      wsClosedCount += 1;
      for (const fn of this.listeners.get("close") || []) fn();
    }
  }

  let fetchCalls = 0;
  const mockFetch = async (url) => {
    fetchCalls += 1;
    assert.equal(url, "http://127.0.0.1:9222/json/list");
    return {
      ok: true,
      async json() {
        return [
          {
            type: "page",
            url: "http://127.0.0.1:3000/app",
            webSocketDebuggerUrl: "ws://127.0.0.1:9222/devtools/page/abc",
          },
        ];
      },
    };
  };

  // 1st capture: discovers via /json/list and opens 1 pooled WebSocket
  const shot1 = await captureViaCdp({
    pageUrl: "http://127.0.0.1:3000/app",
    rect: { x: 40, y: 50, width: 220, height: 120, scale: 1.5 },
    viewport: { width: 1440, height: 900, dpr: 2 },
    quality: 86,
    endpoints: ["http://127.0.0.1:9222"],
    fetchImpl: mockFetch,
    WebSocketImpl: MockWebSocket,
    now: 10_000,
  });

  assert.equal(shot1.ok, true);
  assert.equal(shot1.engine, "cdp");
  assert.equal(shot1.clipped, true);
  assert.equal(shot1.width, 220);
  assert.equal(shot1.height, 120);
  assert.equal(shot1.dataUrl, "data:image/jpeg;base64,RkFLRV9KUEVH_1");
  assert.equal(wsOpenCount, 1);
  assert.equal(wsClosedCount, 0, "pooled WebSocket stays warm for reuse");
  assert.equal(fetchCalls, 1);
  assert.equal(sentCommands[0].method, "Page.captureScreenshot");
  assert.deepEqual(sentCommands[0].params.clip, { x: 40, y: 50, width: 220, height: 120, scale: 1.5 });

  // 2nd sequential capture within idle TTL: reuses exact same WS & skips /json/list!
  const shot2 = await captureViaCdp({
    pageUrl: "http://127.0.0.1:3000/app",
    rect: { x: 10, y: 10, width: 100, height: 60 },
    viewport: { width: 1440, height: 900 },
    endpoints: ["http://127.0.0.1:9222"],
    fetchImpl: mockFetch,
    WebSocketImpl: MockWebSocket,
    now: 15_000,
  });
  assert.equal(shot2.ok, true);
  assert.equal(shot2.dataUrl, "data:image/jpeg;base64,RkFLRV9KUEVH_2");
  assert.equal(wsOpenCount, 1, "must NOT open a second WebSocket");
  assert.equal(fetchCalls, 1, "must NOT re-query /json/list while target & WS are warm");

  // Concurrent captures multiplex cleanly on the same pooled socket with unique command IDs
  const [shot3, shot4] = await Promise.all([
    captureViaCdp({
      pageUrl: "http://127.0.0.1:3000/app",
      endpoints: ["http://127.0.0.1:9222"],
      fetchImpl: mockFetch,
      WebSocketImpl: MockWebSocket,
      now: 16_000,
    }),
    captureViaCdp({
      pageUrl: "http://127.0.0.1:3000/app",
      endpoints: ["http://127.0.0.1:9222"],
      fetchImpl: mockFetch,
      WebSocketImpl: MockWebSocket,
      now: 16_000,
    }),
  ]);
  assert.equal(shot3.ok, true);
  assert.equal(shot4.ok, true);
  assert.notEqual(shot3.dataUrl, shot4.dataUrl);
  assert.equal(wsOpenCount, 1);
  assert.equal(fetchCalls, 1);

  // closeCdpPool() immediately closes warm sockets
  closeCdpPool();
  assert.equal(wsClosedCount, 1);

  // Verify negative-probe TTL cache prevents repeated network hits when CDP is down
  resetCdpProbeCache();
  let failCalls = 0;
  const failingFetch = async () => {
    failCalls += 1;
    throw new Error("ECONNREFUSED");
  };
  const firstMiss = await captureViaCdp({
    env: {},
    fetchImpl: failingFetch,
    WebSocketImpl: MockWebSocket,
    now: 1000,
  });
  assert.equal(firstMiss.ok, false);
  assert.equal(firstMiss.unavailable, true);
  const callsAfterFirst = failCalls;
  assert.ok(callsAfterFirst >= 1);

  const cachedMiss = await captureViaCdp({
    env: {},
    fetchImpl: failingFetch,
    WebSocketImpl: MockWebSocket,
    now: 5000,
  });
  assert.equal(cachedMiss.ok, false);
  assert.equal(cachedMiss.error, "cdp-unavailable-cached");
  assert.equal(failCalls, callsAfterFirst, "negative cache must avoid re-probing within TTL");
  resetCdpProbeCache();
});

test("captureViaCdp auto-closes idle WebSocket after idleTtlMs and transparently recovers from stale sockets", async () => {
  resetCdpProbeCache();
  const instances = [];
  let targetSeq = 0;

  class MockWebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      this.closed = false;
      this.failNextSend = false;
      this.listeners = new Map();
      instances.push(this);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    send(payload) {
      if (this.failNextSend) {
        throw new Error("socket write EPIPE");
      }
      const parsed = JSON.parse(payload);
      queueMicrotask(() => {
        for (const fn of this.listeners.get("message") || []) {
          fn({ data: JSON.stringify({ id: parsed.id, result: { data: "T0s=" } }) });
        }
      });
    }
    close() {
      if (this.closed) return;
      this.closed = true;
      this.readyState = 3;
      for (const fn of this.listeners.get("close") || []) fn();
    }
  }

  let fetchCalls = 0;
  const mockFetch = async () => {
    fetchCalls += 1;
    targetSeq += 1;
    return {
      ok: true,
      async json() {
        return [
          {
            type: "page",
            url: "http://127.0.0.1:3000/live",
            webSocketDebuggerUrl: `ws://127.0.0.1:9222/devtools/page/t${targetSeq}`,
          },
        ];
      },
    };
  };

  // 1) Auto-close after short idleTtlMs (45ms)
  const first = await captureViaCdp({
    pageUrl: "http://127.0.0.1:3000/live",
    endpoints: ["http://127.0.0.1:9222"],
    fetchImpl: mockFetch,
    WebSocketImpl: MockWebSocket,
    idleTtlMs: 45,
  });
  assert.equal(first.ok, true);
  assert.equal(instances.length, 1);
  assert.equal(instances[0].closed, false);

  await new Promise((r) => setTimeout(r, 85));
  assert.equal(instances[0].closed, true, "idle timer must automatically close inactive CDP WebSocket");

  // 2) Stale socket transparent recovery: simulate send failure on warm socket
  const second = await captureViaCdp({
    pageUrl: "http://127.0.0.1:3000/live",
    endpoints: ["http://127.0.0.1:9222"],
    fetchImpl: mockFetch,
    WebSocketImpl: MockWebSocket,
    idleTtlMs: 5000,
  });
  assert.equal(second.ok, true);
  assert.equal(instances.length, 2);
  const fetchBeforeStale = fetchCalls;

  // Simulate remote tab dying right before next capture
  instances[1].failNextSend = true;
  const recovered = await captureViaCdp({
    pageUrl: "http://127.0.0.1:3000/live",
    endpoints: ["http://127.0.0.1:9222"],
    fetchImpl: mockFetch,
    WebSocketImpl: MockWebSocket,
    idleTtlMs: 5000,
  });
  assert.equal(recovered.ok, true, "must transparently re-discover & retry when warm socket goes stale");
  assert.equal(instances[1].closed, true);
  assert.equal(instances.length, 3);
  assert.equal(fetchCalls, fetchBeforeStale + 1);
  resetCdpProbeCache();
});

test("rewriteHtml uses precompiled REWRITE_ATTRS regexes cleanly with zero regressions across repeated calls", () => {
  assert.equal(COMPILED_REWRITE_ATTRS.length, 16);
  for (const entry of COMPILED_REWRITE_ATTRS) {
    assert.ok(entry.quoted instanceof RegExp);
    assert.ok(entry.unquoted instanceof RegExp);
    assert.equal(entry.quoted.flags.includes("g"), true);
    assert.equal(entry.unquoted.flags.includes("g"), true);
  }

  const sampleHtml = [
    "<!doctype html><html><head>",
    '<meta http-equiv="Content-Security-Policy" content="default-src self">',
    '<meta http-equiv="refresh" content="5;url=/other">',
    '<link rel="stylesheet" href="/css/app.css">',
    '<style>.hero{background:url("/bg.png");color:#111}</style>',
    "</head><body>",
    '<a href="/next">Next</a>',
    '<a href="#local">Hash</a>',
    '<a href="javascript:void(0)">JS</a>',
    '<img src="/logo.png" srcset="/a.png 1x, /b.png 2x">',
    "<img src=/unquoted.webp>",
    '<img src="data:image/png;base64,AA==">',
    '<script src="/bundle.js"></script>',
    '<div style="background-image:url(\'/inline.jpg\')"></div>',
    '<form action="/submit"><iframe src="/embed"></iframe></form>',
    "</body></html>",
  ].join("");

  const out1 = rewriteHtml(sampleHtml, "http://127.0.0.1:4000/page", "http://127.0.0.1:43123");
  const out2 = rewriteHtml(sampleHtml, "http://127.0.0.1:4000/page", "http://127.0.0.1:43123");

  // Reused global regexes must produce identical deterministic output across repeated requests
  assert.equal(out1, out2);

  // CSP and refresh meta stripped
  assert.equal(out1.includes("Content-Security-Policy"), false);
  assert.equal(out1.includes('http-equiv="refresh"'), false);

  // Quoted, unquoted, srcset, CSS url(), and page vs res proxy routes all rewritten
  assert.ok(out1.includes('/.lr/proxy/'), "resource attributes & CSS url() rewritten to proxy");
  assert.ok(out1.includes('/p/'), "page links/forms/iframes rewritten to /p/");
  assert.equal(out1.includes('href="/next"'), false);
  assert.equal(out1.includes('src="/logo.png"'), false);
  assert.equal(out1.includes('src=/unquoted.webp'), false);
  assert.equal(out1.includes('url("/bg.png")'), false);
  assert.equal(out1.includes("url('/inline.jpg')"), false);

  // Safe non-proxied values preserved verbatim
  assert.ok(out1.includes('href="#local"'));
  assert.ok(out1.includes('href="javascript:void(0)"'));
  assert.ok(out1.includes('src="data:image/png;base64,AA=="'));

  // Overlay + bridge scripts injected into <head>
  assert.ok(out1.includes('<script src="/.lr/overlay.js" defer></script>'));
  assert.ok(out1.includes('<script src="/.lr/bridge.js" defer></script>'));
});
