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
} from "./telemetry-bus.js";
import { createPassiveErrorMonitor } from "./handoff-context.js";
import { createReproRecorder } from "./repro-recorder.js";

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

