import test from "node:test";
import assert from "node:assert/strict";
import {
  createTelemetryBus,
  getTelemetryBus,
  isInternalRedlineRequest,
  redactSensitiveText,
  scrubTelemetryUrl,
  formatConsoleArgs,
  detectSilentPayloadError,
  readBoundedResponseText,
  MAX_SILENT_INSPECT_BYTES,
} from "./telemetry-bus.js";
import { createPassiveErrorMonitor } from "./handoff-context.js";
import { createReproRecorder } from "./repro-recorder.js";
import { createInstantReplayBuffer } from "./instant-replay.js";

function createFakeEnv() {
  const listeners = new Map();
  const rawConsoleErrors = [];
  const rawConsoleWarns = [];
  const rawFetchCalls = [];

  const origConsoleError = function origError(...args) {
    rawConsoleErrors.push(args);
  };
  const origConsoleWarn = function origWarn(...args) {
    rawConsoleWarns.push(args);
  };

  const fakeConsole = {
    error: origConsoleError,
    warn: origConsoleWarn,
  };

  const origFetch = async function origFetchImpl(input, init) {
    const url = typeof input === "string" ? input : input?.url || "";
    rawFetchCalls.push({ url, method: init?.method || "GET" });
    if (url.includes("/.lr/")) {
      return { ok: false, status: 500, statusText: "Internal", url };
    }
    if (url.includes("/api/fail-body")) {
      const body = "Gateway error: Bearer tok_super_secret_888 api_key=sk-live-abcdef1234567890";
      return {
        ok: false,
        status: 502,
        statusText: "Bad Gateway",
        url,
        clone() {
          return {
            async text() {
              return body;
            },
          };
        },
      };
    }
    if (url.includes("/api/ok-orders")) {
      return { ok: true, status: 200, statusText: "OK", url };
    }
    if (url.includes("/api/throw")) {
      throw new Error("Socket closed with password=hunter2");
    }
    return { ok: true, status: 200, statusText: "OK", url };
  };

  const fakeWindow = {
    location: { origin: "http://127.0.0.1:3000" },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    fetch: origFetch,
  };

  class FakeXHR {
    constructor() {
      this._listeners = new Map();
      this.status = 200;
      this.statusText = "OK";
      this.responseURL = "";
      this.responseText = "";
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    open(method, url) {
      this._method = method;
      this._url = url;
    }
    send() {
      this.responseURL = this._url;
      for (const fn of [...(this._listeners.get("loadend") || [])]) fn();
    }
    abort() {
      this.status = 0;
      for (const fn of [...(this._listeners.get("abort") || [])]) fn();
      for (const fn of [...(this._listeners.get("loadend") || [])]) fn();
    }
  }

  const origXhrOpen = FakeXHR.prototype.open;
  const origXhrSend = FakeXHR.prototype.send;

  return {
    listeners,
    rawConsoleErrors,
    rawConsoleWarns,
    rawFetchCalls,
    fakeWindow,
    fakeConsole,
    FakeXHR,
    origConsoleError,
    origConsoleWarn,
    origFetch,
    origXhrOpen,
    origXhrSend,
  };
}

test("telemetry-bus: shared bus wraps fetch/XHR/console ONCE across passive monitor and Micro-Repro and lazily patches console.warn", async () => {
  const env = createFakeEnv();
  const busOpts = {
    targetWindow: env.fakeWindow,
    targetConsole: env.fakeConsole,
    targetXhrProto: env.FakeXHR.prototype,
  };

  const bus = getTelemetryBus(busOpts);
  const monitor = createPassiveErrorMonitor({ ...busOpts, now: () => 50_000 });

  // After passive monitor subscribes: console.error, fetch, XHR patched ONCE; console.warn UNTOUCHED!
  assert.notEqual(env.fakeConsole.error, env.origConsoleError);
  assert.equal(env.fakeConsole.warn, env.origConsoleWarn, "console.warn must stay untouched while only errorMonitor is subscribed");
  assert.notEqual(env.fakeWindow.fetch, env.origFetch);
  assert.notEqual(env.FakeXHR.prototype.open, env.origXhrOpen);
  assert.notEqual(env.FakeXHR.prototype.send, env.origXhrSend);
  assert.equal(env.listeners.get("error").size, 1);
  assert.equal(env.listeners.get("unhandledrejection").size, 1);

  const wrappedConsoleErrRef = env.fakeConsole.error;
  const wrappedFetchRef = env.fakeWindow.fetch;
  const wrappedXhrOpenRef = env.FakeXHR.prototype.open;
  const wrappedXhrSendRef = env.FakeXHR.prototype.send;

  // Start Micro-Repro on the same environment
  const recorder = createReproRecorder(busOpts);
  const reproEvents = [];
  await recorder.start({
    maxDurationMs: 5000,
    onEvent: (ev) => reproEvents.push(ev),
  });

  // Zero wrapper stacking: EXACT same function references for shared APIs!
  assert.equal(env.fakeConsole.error, wrappedConsoleErrRef, "console.error must NOT be double-wrapped");
  assert.equal(env.fakeWindow.fetch, wrappedFetchRef, "fetch must NOT be double-wrapped");
  assert.equal(env.FakeXHR.prototype.open, wrappedXhrOpenRef, "XHR.open must NOT be double-wrapped");
  assert.equal(env.FakeXHR.prototype.send, wrappedXhrSendRef, "XHR.send must NOT be double-wrapped");
  assert.equal(env.listeners.get("error").size, 1, "window error listener must NOT be duplicated");
  assert.equal(env.listeners.get("unhandledrejection").size, 1, "unhandledrejection listener must NOT be duplicated");
  // console.warn IS lazily patched now that Micro-Repro subscribed
  assert.notEqual(env.fakeConsole.warn, env.origConsoleWarn);

  const statsDuringRepro = bus.getStats();
  assert.equal(statsDuringRepro.wrapInstallCounts.consoleError, 1);
  assert.equal(statsDuringRepro.wrapInstallCounts.fetch, 1);
  assert.equal(statsDuringRepro.wrapInstallCounts.xhr, 1);
  assert.equal(statsDuringRepro.wrapInstallCounts.consoleWarn, 1);
  assert.equal(statsDuringRepro.subscribers.network, 2);
  assert.equal(statsDuringRepro.subscribers.networkDetail, 1);

  // Emit console.error + console.warn + fetch 502 (with secret body) + fetch 200 API + XHR 503 (with secret responseText)
  env.fakeConsole.error("Failed auth with Bearer super_secret_tok_123");
  env.fakeConsole.warn("Deprecated endpoint with api_key=sk-live-secret1234567890");
  await env.fakeWindow.fetch("/api/fail-body?token=tok_query_999", { method: "POST" });
  await env.fakeWindow.fetch("/api/ok-orders", { method: "GET" });
  await assert.rejects(() => env.fakeWindow.fetch("/api/throw", { method: "DELETE" }));

  const xhr = new env.FakeXHR();
  xhr.status = 503;
  xhr.statusText = "Service Unavailable";
  xhr.responseText = "Upstream failed with eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.sig123456";
  xhr.open("POST", "/api/inventory?secret=my_xhr_secret");
  xhr.send();

  // Wait one microtask flush for cloned fetch error body detail
  await new Promise((r) => setTimeout(r, 15));

  // Verify passive monitor captured redacted failures (and NOT warn or 200 OK)
  const passiveErrors = monitor.getRecentErrors(50_500);
  assert.equal(passiveErrors.some((e) => e.kind === "console" && !e.message.includes("super_secret_tok_123") && e.message.includes("Bearer [redacted]")), true);
  assert.equal(passiveErrors.some((e) => e.kind === "network" && e.status === 502 && !e.url.includes("tok_query_999")), true);
  assert.equal(passiveErrors.some((e) => e.kind === "network" && e.status === 0 && !e.message.includes("hunter2")), true);
  assert.equal(passiveErrors.some((e) => e.kind === "network" && e.status === 503 && !e.url.includes("my_xhr_secret")), true);
  assert.equal(passiveErrors.some((e) => e.url && e.url.includes("/api/ok-orders")), false);

  // Verify Micro-Repro captured console.error, console.warn, 502 with redacted cloned body, 200 API, fetch throw, and XHR 503 with redacted responseText
  assert.equal(reproEvents.some((e) => e.kind === "console" && e.level === "error" && e.detail.includes("Bearer [redacted]") && !e.detail.includes("super_secret_tok_123")), true);
  assert.equal(reproEvents.some((e) => e.kind === "console" && e.level === "warn" && e.detail.includes("[redacted") && !e.detail.includes("sk-live-secret1234567890")), true);
  const repro502 = reproEvents.find((e) => e.kind === "network" && e.status === 502);
  assert.ok(repro502, "Micro-Repro must receive 502 fetch failure");
  assert.ok(repro502.detail.includes("Gateway error"), "Micro-Repro must receive cloned response body detail");
  assert.equal(repro502.detail.includes("tok_super_secret_888"), false, "Micro-Repro body detail must be redacted");
  assert.equal(repro502.detail.includes("sk-live-abcdef"), false, "Micro-Repro body detail must redact API keys");
  assert.equal(reproEvents.some((e) => e.kind === "network" && e.status === 200 && e.url.includes("/api/ok-orders")), true);
  const reproXhr = reproEvents.find((e) => e.kind === "network" && e.status === 503);
  assert.ok(reproXhr);
  assert.ok(reproXhr.detail.includes("[redacted-jwt]"));
  assert.equal(reproXhr.detail.includes("eyJhbGciOi"), false);

  // Cancel Micro-Repro -> console.warn MUST restore immediately while errorMonitor stays patched and active!
  await recorder.cancel();
  assert.equal(env.fakeConsole.warn, env.origConsoleWarn, "console.warn must restore immediately when Micro-Repro stops");
  assert.equal(env.fakeConsole.error, wrappedConsoleErrRef, "console.error must stay wrapped for errorMonitor");
  assert.equal(env.fakeWindow.fetch, wrappedFetchRef, "fetch must stay wrapped for errorMonitor");

  // Passive monitor still receives errors after Micro-Repro stops
  env.fakeConsole.error("Post-repro passive error");
  assert.equal(monitor.getRecentErrors(50_600).some((e) => e.message.includes("Post-repro passive error")), true);

  // Destroy passive monitor -> ALL globals restored to exact originals!
  monitor.destroy();
  assert.equal(env.fakeConsole.error, env.origConsoleError);
  assert.equal(env.fakeConsole.warn, env.origConsoleWarn);
  assert.equal(env.fakeWindow.fetch, env.origFetch);
  assert.equal(env.FakeXHR.prototype.open, env.origXhrOpen);
  assert.equal(env.FakeXHR.prototype.send, env.origXhrSend);
  assert.equal(env.listeners.get("error").size, 0);
  assert.equal(env.listeners.get("unhandledrejection").size, 0);
});

test("telemetry-bus: out-of-order teardown (errorMonitor.destroy BEFORE reproRecorder.destroy) leaves ZERO leaked wrappers", async () => {
  const env = createFakeEnv();
  const busOpts = {
    targetWindow: env.fakeWindow,
    targetConsole: env.fakeConsole,
    targetXhrProto: env.FakeXHR.prototype,
  };

  // Exact teardown order in src/overlay/index.js: errorMonitor boots first, repro starts, errorMonitor destroys BEFORE repro!
  const monitor = createPassiveErrorMonitor(busOpts);
  const recorder = createReproRecorder(busOpts);
  const reproEvents = [];
  await recorder.start({
    maxDurationMs: 5000,
    onEvent: (ev) => reproEvents.push(ev),
  });

  // Destroy errorMonitor FIRST while Micro-Repro is still recording!
  monitor.destroy();

  // Micro-Repro MUST still receive events uninterrupted
  env.fakeConsole.error("Error after errorMonitor destroyed");
  assert.equal(reproEvents.some((e) => e.kind === "console" && e.detail.includes("Error after errorMonitor destroyed")), true);

  // Now destroy Micro-Repro -> EVERY global API MUST be restored to exact original function (no leaked wrappers!)
  await recorder.cancel();
  assert.equal(env.fakeConsole.error, env.origConsoleError, "console.error must be restored on out-of-order teardown");
  assert.equal(env.fakeConsole.warn, env.origConsoleWarn, "console.warn must be restored on out-of-order teardown");
  assert.equal(env.fakeWindow.fetch, env.origFetch, "fetch must be restored on out-of-order teardown");
  assert.equal(env.FakeXHR.prototype.open, env.origXhrOpen, "XHR.open must be restored on out-of-order teardown");
  assert.equal(env.FakeXHR.prototype.send, env.origXhrSend, "XHR.send must be restored on out-of-order teardown");
  assert.equal(env.listeners.get("error").size, 0);
  assert.equal(env.listeners.get("unhandledrejection").size, 0);
});

test("telemetry-bus: preserves external third-party wrappers installed after the bus and never double-emits on resubscribe", async () => {
  const env = createFakeEnv();
  const bus = createTelemetryBus({
    targetWindow: env.fakeWindow,
    targetConsole: env.fakeConsole,
    targetXhrProto: env.FakeXHR.prototype,
  });

  const seen1 = [];
  const unsub1 = bus.subscribe({
    consoleError: true,
    network: true,
    onEvent: (ev) => seen1.push(ev),
  });

  // Third-party host app wraps console.error and fetch ON TOP of our bus!
  const busConsoleErr = env.fakeConsole.error;
  let thirdPartyConsoleCalls = 0;
  const thirdPartyConsoleErr = function hostConsoleErr(...args) {
    thirdPartyConsoleCalls += 1;
    return busConsoleErr.apply(this, args);
  };
  env.fakeConsole.error = thirdPartyConsoleErr;

  const busFetch = env.fakeWindow.fetch;
  let thirdPartyFetchCalls = 0;
  const thirdPartyFetch = function hostFetch(...args) {
    thirdPartyFetchCalls += 1;
    return busFetch.apply(this, args);
  };
  env.fakeWindow.fetch = thirdPartyFetch;

  // Unsubscribe our first subscriber -> MUST NOT clobber thirdParty wrappers!
  unsub1();
  assert.equal(env.fakeConsole.error, thirdPartyConsoleErr, "must not clobber third-party console.error wrapper");
  assert.equal(env.fakeWindow.fetch, thirdPartyFetch, "must not clobber third-party fetch wrapper");

  // While 0 subscribers: pass-through only
  env.fakeConsole.error("Ignored while unsubscribed");
  assert.equal(thirdPartyConsoleCalls, 1);
  assert.equal(seen1.length, 0);

  // Resubscribe a new subscriber -> MUST reuse existing inner wrapper without double-wrapping or double-emitting!
  const seen2 = [];
  const unsub2 = bus.subscribe({
    consoleError: true,
    network: true,
    onEvent: (ev) => seen2.push(ev),
  });
  assert.equal(env.fakeConsole.error, thirdPartyConsoleErr, "resubscribing must not wrap on top of third-party wrapper");
  assert.equal(env.fakeWindow.fetch, thirdPartyFetch, "resubscribing must not double-wrap fetch");

  env.fakeConsole.error("Captured exactly once");
  await env.fakeWindow.fetch("/api/fail-body", { method: "GET" });

  assert.equal(thirdPartyConsoleCalls, 2);
  assert.equal(thirdPartyFetchCalls, 1);
  assert.equal(seen2.filter((e) => e.channel === "console").length, 1, "must emit console.error exactly once (no double wrap)");
  assert.equal(seen2.filter((e) => e.channel === "network").length, 1, "must emit fetch error exactly once (no double wrap)");

  unsub2();
});

test("telemetry-bus: sanitizers scrub secrets, internal /.lr/ routes, and console arguments cleanly", () => {
  assert.equal(isInternalRedlineRequest("/.lr/bridge"), true);
  assert.equal(isInternalRedlineRequest("http://localhost:3000/.lr/events?id=1"), true);
  assert.equal(isInternalRedlineRequest("/api/users"), false);

  const scrubbed = scrubTelemetryUrl("https://api.example.com/v1/pay?api_key=abc&plan=pro&jwt=xyz", "https://api.example.com");
  assert.equal(scrubbed.includes("abc"), false);
  assert.equal(scrubbed.includes("xyz"), false);
  assert.ok(scrubbed.includes("plan=pro"));

  const formatted = formatConsoleArgs(["Oops", new TypeError("Bad token Bearer abc123xyz"), { status: 500 }]);
  assert.ok(formatted.includes("TypeError: Bad token Bearer [redacted]"));
  assert.equal(formatted.includes("abc123xyz"), false);
  assert.ok(formatted.includes("500"));

  assert.equal(redactSensitiveText("Authorization: Basic dXNlcjpwYXNz").includes("dXNlcjpwYXNz"), false);
});

test("telemetry-bus: detectSilentPayloadError catches GraphQL HTTP 200 errors, batched GraphQL, and JSON-RPC errors without false positives", () => {
  // Healthy HTTP 200 JSON must NOT trigger
  assert.equal(detectSilentPayloadError('{"data":{"user":{"id":1,"name":"Ada"}}}', { contentType: "application/json" }), null);
  assert.equal(detectSilentPayloadError('{"data":{"ok":true},"errors":[]}', { contentType: "application/json" }), null);
  assert.equal(detectSilentPayloadError('{"ok":true,"error":null}', { contentType: "application/json" }), null);
  assert.equal(detectSilentPayloadError('<html><body>"errors":[1]</body></html>', { contentType: "text/html" }), null);

  // GraphQL single error with code + path + secret redaction
  const gql = detectSilentPayloadError(
    JSON.stringify({
      data: null,
      errors: [
        {
          message: "Insufficient stock for Bearer secret_tok_999",
          path: ["checkout", "reserveItem"],
          extensions: { code: "OUT_OF_STOCK" },
        },
        { message: "Secondary warning" },
      ],
    }),
    { contentType: "application/graphql-response+json" }
  );
  assert.ok(gql);
  assert.equal(gql.errorKind, "graphql");
  assert.equal(gql.count, 2);
  assert.ok(gql.detail.includes("[OUT_OF_STOCK]"));
  assert.ok(gql.detail.includes("checkout.reserveItem"));
  assert.ok(gql.detail.includes("(+1 more)"));
  assert.equal(gql.detail.includes("secret_tok_999"), false, "must redact tokens inside GraphQL errors");

  // Batched GraphQL array
  const batch = detectSilentPayloadError(
    JSON.stringify([{ data: { ok: true } }, { errors: [{ message: "Rate limit exceeded" }] }]),
    { contentType: "application/json" }
  );
  assert.ok(batch);
  assert.equal(batch.errorKind, "graphql");
  assert.ok(batch.detail.includes("Rate limit exceeded"));

  // JSON-RPC 2.0 error object
  const rpc = detectSilentPayloadError(
    JSON.stringify({ jsonrpc: "2.0", id: 7, error: { code: -32602, message: "Invalid params" } }),
    { contentType: "application/json" }
  );
  assert.ok(rpc);
  assert.equal(rpc.errorKind, "rpc");
  assert.ok(rpc.detail.includes("[-32602] Invalid params"));
});

test("telemetry-bus: fetch and XHR HTTP 200 silent GraphQL/RPC errors emit as failed network events while healthy 200 emits success", async () => {
  const env = createFakeEnv();
  env.fakeWindow.fetch = async (url) => {
    const u = String(url);
    if (u.includes("/graphql-fail")) {
      const body = JSON.stringify({ data: null, errors: [{ message: "Mutation rejected", extensions: { code: "FORBIDDEN" } }] });
      return {
        status: 200,
        statusText: "OK",
        url: u,
        headers: { get: (k) => (k.toLowerCase() === "content-type" ? "application/json; charset=utf-8" : null) },
        clone: () => ({ text: async () => body }),
      };
    }
    const okBody = JSON.stringify({ data: { viewer: { id: "u1" } } });
    return {
      status: 200,
      statusText: "OK",
      url: u,
      headers: { get: (k) => (k.toLowerCase() === "content-type" ? "application/json" : null) },
      clone: () => ({ text: async () => okBody }),
    };
  };

  const bus = createTelemetryBus({
    targetWindow: env.fakeWindow,
    targetConsole: env.fakeConsole,
    targetXhrProto: env.FakeXHR.prototype,
  });

  const events = [];
  const unsub = bus.subscribe({
    network: true,
    networkDetail: true,
    networkSuccessApi: true,
    networkSilentErrors: true,
    onEvent: (ev) => events.push(ev),
  });

  await env.fakeWindow.fetch("/graphql-fail", { method: "POST" });
  await env.fakeWindow.fetch("/api/graphql-ok", { method: "POST" });

  // Also test XHR HTTP 200 with JSON-RPC error payload
  const xhr = new env.FakeXHR();
  xhr.open("POST", "/rpc/billing");
  xhr.getResponseHeader = (k) => (k.toLowerCase() === "content-type" ? "application/json" : null);
  xhr.status = 200;
  xhr.responseText = JSON.stringify({ jsonrpc: "2.0", error: { code: 4001, message: "Card declined" } });
  xhr.send();

  await new Promise((r) => setTimeout(r, 20));

  const gqlFail = events.find((e) => e.url.includes("/graphql-fail"));
  assert.ok(gqlFail, "must emit silent GraphQL HTTP 200 error");
  assert.equal(gqlFail.failed, true);
  assert.equal(gqlFail.status, 200);
  assert.equal(gqlFail.errorKind, "graphql");
  assert.ok(gqlFail.detail.includes("[FORBIDDEN] Mutation rejected"));

  const okApi = events.find((e) => e.url.includes("/api/graphql-ok"));
  assert.ok(okApi, "healthy HTTP 200 GraphQL response must emit on networkSuccessApi");
  assert.equal(okApi.failed, false);

  const rpcXhr = events.find((e) => e.url.includes("/rpc/billing"));
  assert.ok(rpcXhr, "must emit silent XHR JSON-RPC HTTP 200 error");
  assert.equal(rpcXhr.failed, true);
  assert.equal(rpcXhr.status, 200);
  assert.equal(rpcXhr.errorKind, "rpc");
  assert.ok(rpcXhr.detail.includes("[4001] Card declined"));

  unsub();
});

function createTrackedChunkStream(chunks) {
  let index = 0;
  let reads = 0;
  let cancelled = false;
  let released = false;
  const body = {
    getReader() {
      return {
        async read() {
          reads += 1;
          if (cancelled || index >= chunks.length) return { done: true, value: undefined };
          return { done: false, value: chunks[index++] };
        },
        async cancel() {
          cancelled = true;
        },
        releaseLock() {
          released = true;
        },
      };
    },
  };
  return {
    body,
    get reads() {
      return reads;
    },
    get pulledChunks() {
      return index;
    },
    get cancelled() {
      return cancelled;
    },
    get released() {
      return released;
    },
  };
}

test("telemetry-bus: silent 2xx inspection is OFF at boot (passive monitor + instantReplay) and activates on demand during Micro-Repro", async () => {
  const env = createFakeEnv();
  let fetchCloneCount = 0;
  env.fakeWindow.fetch = async (url) => {
    const u = String(url);
    const body = JSON.stringify({ data: null, errors: [{ message: "Checkout blocked", extensions: { code: "BLOCKED" } }] });
    return {
      status: 200,
      statusText: "OK",
      url: u,
      headers: { get: (k) => (k.toLowerCase() === "content-type" ? "application/json" : null) },
      clone() {
        fetchCloneCount += 1;
        return { text: async () => body };
      },
    };
  };

  const busOpts = {
    targetWindow: env.fakeWindow,
    targetConsole: env.fakeConsole,
    targetXhrProto: env.FakeXHR.prototype,
  };
  const bus = getTelemetryBus(busOpts);
  const monitor = createPassiveErrorMonitor(busOpts);
  const replay = createInstantReplayBuffer({
    windowMs: 10_000,
    targetDocument: null,
    targetWindow: env.fakeWindow,
    targetConsole: env.fakeConsole,
    targetXhrProto: env.FakeXHR.prototype,
  });
  replay.start();

  assert.equal(bus.getStats().subscribers.network, 2);
  assert.equal(bus.getStats().subscribers.networkSilentErrors, 0, "boot subscribers must not enable 2xx body cloning");

  // 2xx GraphQL fetch & XHR while idle -> ZERO clone() calls and ZERO responseText reads!
  await env.fakeWindow.fetch("/graphql", { method: "POST" });
  let xhrResponseTextReads = 0;
  const idleXhr = new env.FakeXHR();
  Object.defineProperty(idleXhr, "responseText", {
    get() {
      xhrResponseTextReads += 1;
      return JSON.stringify({ jsonrpc: "2.0", error: { code: 500, message: "Idle" } });
    },
  });
  idleXhr.open("POST", "/rpc/checkout");
  idleXhr.getResponseHeader = (k) => (k.toLowerCase() === "content-type" ? "application/json" : null);
  idleXhr.status = 200;
  idleXhr.send();

  await new Promise((r) => setTimeout(r, 15));
  assert.equal(fetchCloneCount, 0, "must NOT call res.clone() on 2xx responses while no silent-error subscriber is active");
  assert.equal(xhrResponseTextReads, 0, "must NOT touch xhr.responseText on 2xx responses while no silent-error subscriber is active");

  // Start Micro-Repro -> enables silent-error inspection on demand!
  const recorder = createReproRecorder(busOpts);
  const reproEvents = [];
  await recorder.start({ maxDurationMs: 5000, onEvent: (ev) => reproEvents.push(ev) });
  assert.equal(bus.getStats().subscribers.networkSilentErrors, 1);

  await env.fakeWindow.fetch("/graphql", { method: "POST" });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(fetchCloneCount, 1, "active Micro-Repro must inspect matching GraphQL 2xx response");
  assert.equal(reproEvents.some((e) => e.kind === "network" && e.failed && e.errorKind === "graphql"), true);

  // Stop Micro-Repro -> immediately disables silent-error inspection again!
  await recorder.cancel();
  assert.equal(bus.getStats().subscribers.networkSilentErrors, 0);

  await env.fakeWindow.fetch("/graphql", { method: "POST" });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(fetchCloneCount, 1, "stopping Micro-Repro must stop 2xx res.clone() immediately");

  replay.destroy();
  monitor.destroy();
});

test("telemetry-bus: skips res.clone() and xhr.responseText on endpoints outside SILENT_ERR_URL_RE and ineligible headers/statuses", async () => {
  const env = createFakeEnv();
  const clonedUrls = [];
  env.fakeWindow.fetch = async (url, init) => {
    const u = String(url);
    const status = u.includes("/api/empty-204") ? 204 : 200;
    const ct = u.includes("/api/binary") ? "image/png" : "application/json";
    const cl = u.includes("/api/huge-cl") ? String(MAX_SILENT_INSPECT_BYTES + 1) : u.includes("/api/zero-cl") ? "0" : null;
    return {
      status,
      statusText: "OK",
      type: u.includes("/api/opaque") ? "opaque" : "basic",
      bodyUsed: u.includes("/api/used"),
      url: u,
      headers: {
        get: (k) => {
          const lk = k.toLowerCase();
          if (lk === "content-type") return ct;
          if (lk === "content-length") return cl;
          return null;
        },
      },
      clone() {
        clonedUrls.push(`${init?.method || "GET"} ${u}`);
        return { text: async () => '{"data":{"ok":true}}' };
      },
    };
  };

  const bus = createTelemetryBus({
    targetWindow: env.fakeWindow,
    targetConsole: env.fakeConsole,
    targetXhrProto: env.FakeXHR.prototype,
  });
  const unsub = bus.subscribe({
    network: true,
    networkSilentErrors: true,
    networkSuccessApi: true,
    onEvent: () => {},
  });

  // Endpoints NOT matching SILENT_ERR_URL_RE (even with application/json) must NEVER call res.clone()!
  await env.fakeWindow.fetch("/locales/en.json", { method: "GET" });
  await env.fakeWindow.fetch("/manifest.json", { method: "GET" });
  await env.fakeWindow.fetch("/static/catalog.json", { method: "GET" });
  await env.fakeWindow.fetch("/users/profile", { method: "POST" });

  // Ineligible methods / statuses / headers / response types on /api/ must NEVER call res.clone()!
  await env.fakeWindow.fetch("/api/health", { method: "HEAD" });
  await env.fakeWindow.fetch("/api/cors", { method: "OPTIONS" });
  await env.fakeWindow.fetch("/api/empty-204", { method: "POST" });
  await env.fakeWindow.fetch("/api/binary", { method: "GET" });
  await env.fakeWindow.fetch("/api/huge-cl", { method: "GET" });
  await env.fakeWindow.fetch("/api/zero-cl", { method: "GET" });
  await env.fakeWindow.fetch("/api/opaque", { method: "GET" });
  await env.fakeWindow.fetch("/api/used", { method: "GET" });

  // Matching API JSON endpoint DOES get cloned when active
  await env.fakeWindow.fetch("/api/orders", { method: "GET" });

  // XHR pre-filtering: non-matching URL, non-JSON content-type, oversized Content-Length must NOT read responseText!
  let xhrReads = 0;
  for (const cfg of [
    { url: "/locales/pt.json", ct: "application/json", cl: null },
    { url: "/api/image", ct: "image/webp", cl: null },
    { url: "/api/export", ct: "application/json", cl: String(MAX_SILENT_INSPECT_BYTES + 100) },
    { url: "/api/ping", method: "HEAD", ct: "application/json", cl: null },
  ]) {
    const xhr = new env.FakeXHR();
    Object.defineProperty(xhr, "responseText", {
      get() {
        xhrReads += 1;
        return '{"error":"should not be read"}';
      },
    });
    xhr.open(cfg.method || "GET", cfg.url);
    xhr.getResponseHeader = (k) => {
      const lk = k.toLowerCase();
      if (lk === "content-type") return cfg.ct;
      if (lk === "content-length") return cfg.cl;
      return null;
    };
    xhr.status = 200;
    xhr.send();
  }

  await new Promise((r) => setTimeout(r, 15));
  assert.deepEqual(clonedUrls, ["GET /api/orders"], "only eligible SILENT_ERR_URL_RE JSON endpoints may call res.clone()");
  assert.equal(xhrReads, 0, "ineligible XHR 2xx responses must never touch xhr.responseText");

  unsub();
});

test("telemetry-bus: chunked ReadableStream without Content-Length stops & cancels immediately past MAX_SILENT_INSPECT_BYTES or on non-JSON start", async () => {
  const env = createFakeEnv();
  const encoder = new TextEncoder();

  // 1) Multi-MB chunked JSON response (NO Content-Length header!): 10 chunks of 100KB each (~1 MB total)
  const chunk100k = encoder.encode('{"data":"' + "a".repeat(100_000 - 9));
  const hugeStream = createTrackedChunkStream(Array.from({ length: 10 }, () => chunk100k));

  // 2) Chunked non-JSON response (missing Content-Type) on /api/stream: starts with HTML
  const nonJsonStream = createTrackedChunkStream([
    encoder.encode("  <!DOCTYPE html><html>"),
    encoder.encode("<body>huge html body that must never be pulled</body></html>"),
  ]);

  // 3) Chunked valid GraphQL silent error with UTF-8 BOM + split multi-byte char across chunks
  const validJsonBytes = encoder.encode(
    JSON.stringify({ data: null, errors: [{ message: "Preço inválido €", extensions: { code: "BAD_PRICE" } }] })
  );
  const bomPlusStart = new Uint8Array(3 + 25);
  bomPlusStart.set([0xef, 0xbb, 0xbf], 0);
  bomPlusStart.set(validJsonBytes.subarray(0, 25), 3);
  const validRest = validJsonBytes.subarray(25);
  const validStream = createTrackedChunkStream([bomPlusStart, validRest]);

  // 4) Huge chunked 502 error body for networkDetail: must truncate & cancel instead of buffering full stream
  const errChunk = encoder.encode("Gateway timeout detail Bearer secret_999 " + "x".repeat(6000));
  const hugeErrStream = createTrackedChunkStream(Array.from({ length: 10 }, () => errChunk));

  env.fakeWindow.fetch = async (url) => {
    const u = String(url);
    if (u.includes("/api/chunked-huge")) {
      return {
        status: 200,
        statusText: "OK",
        url: u,
        headers: { get: (k) => (k.toLowerCase() === "content-type" ? "application/json" : null) }, // NO content-length (chunked!)
        clone: () => ({ body: hugeStream.body }),
      };
    }
    if (u.includes("/api/chunked-html")) {
      return {
        status: 200,
        statusText: "OK",
        url: u,
        headers: { get: () => null },
        clone: () => ({ body: nonJsonStream.body }),
      };
    }
    if (u.includes("/graphql/chunked-err")) {
      return {
        status: 200,
        statusText: "OK",
        url: u,
        headers: { get: (k) => (k.toLowerCase() === "content-type" ? "application/graphql-response+json" : null) },
        clone: () => ({ body: validStream.body }),
      };
    }
    if (u.includes("/api/chunked-502")) {
      return {
        status: 502,
        statusText: "Bad Gateway",
        url: u,
        headers: { get: (k) => (k.toLowerCase() === "content-type" ? "text/plain" : null) },
        clone: () => ({ body: hugeErrStream.body }),
      };
    }
    return { status: 200, statusText: "OK", url: u };
  };

  const bus = createTelemetryBus({
    targetWindow: env.fakeWindow,
    targetConsole: env.fakeConsole,
    targetXhrProto: env.FakeXHR.prototype,
  });
  const events = [];
  const unsub = bus.subscribe({
    network: true,
    networkDetail: true,
    networkSuccessApi: true,
    networkSilentErrors: true,
    onEvent: (ev) => events.push(ev),
  });

  await env.fakeWindow.fetch("/api/chunked-huge", { method: "GET" });
  await env.fakeWindow.fetch("/api/chunked-html", { method: "GET" });
  await env.fakeWindow.fetch("/graphql/chunked-err", { method: "POST" });
  await env.fakeWindow.fetch("/api/chunked-502", { method: "POST" });

  await new Promise((r) => setTimeout(r, 25));

  // Chunked 1MB payload: 100k + 100k = 200k <= 256k; 3rd chunk crosses 256k -> cancels immediately at chunk 3 of 10!
  assert.equal(hugeStream.cancelled, true, "chunked stream exceeding MAX_SILENT_INSPECT_BYTES must be cancelled");
  assert.equal(hugeStream.released, true, "reader lock must always be released");
  assert.equal(hugeStream.pulledChunks, 3, "must stop reading on the exact chunk that exceeds MAX_SILENT_INSPECT_BYTES (3 of 10)");
  const hugeOk = events.find((e) => e.url.includes("/api/chunked-huge"));
  assert.ok(hugeOk, "oversized chunked 200 API response must still emit networkSuccessApi");
  assert.equal(hugeOk.failed, false);

  // Non-JSON chunked response: cancelled on chunk 1 of 2!
  assert.equal(nonJsonStream.cancelled, true, "non-JSON chunked stream must cancel immediately");
  assert.equal(nonJsonStream.pulledChunks, 1, "must cancel on chunk 1 without pulling chunk 2");

  // Valid chunked UTF-8 BOM + multi-byte GraphQL error detected cleanly!
  const gqlErr = events.find((e) => e.url.includes("/graphql/chunked-err"));
  assert.ok(gqlErr, "valid chunked GraphQL error within byte limit must be detected");
  assert.equal(gqlErr.failed, true);
  assert.equal(gqlErr.errorKind, "graphql");
  assert.ok(gqlErr.detail.includes("[BAD_PRICE] Preço inválido €"), "UTF-8 chunks must decode cleanly across boundaries");
  assert.equal(validStream.cancelled, false);

  // Huge chunked 502 error detail: cancels after 2nd chunk (~8KB cap) and still delivers redacted snippet!
  assert.equal(hugeErrStream.cancelled, true, "huge chunked 502 detail stream must cancel after detail byte cap");
  assert.equal(hugeErrStream.pulledChunks, 2, "502 detail stream must stop at chunk 2 of 10");
  const err502 = events.find((e) => e.url.includes("/api/chunked-502"));
  assert.ok(err502 && err502.failed && err502.status === 502);
  assert.ok(err502.detail.includes("Gateway timeout detail Bearer [redacted]"));
  assert.equal(err502.detail.includes("secret_999"), false);

  // Direct unit check on readBoundedResponseText with shouldAbort
  let aborted = false;
  const abortStream = createTrackedChunkStream([encoder.encode('{"a":1}'), encoder.encode(',"b":2}')]);
  const abortRes = await readBoundedResponseText({ body: abortStream.body }, 1024, {
    requireJsonStart: true,
    shouldAbort: () => {
      if (!aborted) {
        aborted = true;
        return false;
      }
      return true;
    },
  });
  assert.equal(abortRes, null);
  assert.equal(abortStream.cancelled, true);
  assert.equal(abortStream.pulledChunks, 1);

  unsub();
});


