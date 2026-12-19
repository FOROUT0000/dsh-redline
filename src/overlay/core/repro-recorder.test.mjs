import test from "node:test";
import assert from "node:assert/strict";
import {
  MIN_REPRO_MS,
  MAX_REPRO_MS,
  DEFAULT_REPRO_MS,
  clampReproDuration,
  formatReproOffset,
  isInternalRedlineUrl,
  scrubUrl,
  formatConsoleArgs,
  coalesceReproEvents,
  detectReproAnomalies,
  summarizeRepro,
  formatReproEventLine,
  formatReproMarkdown,
  serializeReproForTransport,
  captureKeyframeThumb,
  waitForIdleSlice,
  generatePlaywrightReproTest,
  buildRetroactiveRepro,
} from "./repro-recorder.js";
import { createInstantReplayBuffer } from "./instant-replay.js";

test("repro-recorder: clamps duration strictly to 3-8s window and formats offsets", () => {
  assert.equal(clampReproDuration(1000), MIN_REPRO_MS);
  assert.equal(clampReproDuration(3000), 3000);
  assert.equal(clampReproDuration(5000), 5000);
  assert.equal(clampReproDuration(12000), MAX_REPRO_MS);
  assert.equal(clampReproDuration("not-a-number"), DEFAULT_REPRO_MS);

  assert.equal(formatReproOffset(0), "+0.00s");
  assert.equal(formatReproOffset(1450), "+1.45s");
  assert.equal(formatReproOffset(-50), "+0.00s");
});

test("repro-recorder: scrubs sensitive query parameters and filters internal /.lr/ routes", () => {
  assert.equal(isInternalRedlineUrl("/.lr/bridge"), true);
  assert.equal(isInternalRedlineUrl("http://127.0.0.1:47477/.lr/health"), true);
  assert.equal(isInternalRedlineUrl("/api/demo/checkout"), false);

  const scrubbed = scrubUrl("http://localhost:3000/api/orders?token=abc123&page=2&api_key=xyz", "http://localhost:3000");
  assert.ok(scrubbed.includes("page=2"));
  assert.ok(!scrubbed.includes("abc123"));
  assert.ok(!scrubbed.includes("xyz"));
  assert.ok(scrubbed.includes("redacted"));

  const msg = formatConsoleArgs(["Failed:", new TypeError("Cannot read 'id'"), { code: 503 }]);
  assert.ok(msg.includes("TypeError: Cannot read 'id'"));
  assert.ok(msg.includes("503"));
});

test("repro-recorder: coalesces scroll bursts & hover jitter while preserving errors on cap", () => {
  const raw = [
    { tMs: 100, kind: "scroll", scrollX: 0, scrollY: 40 },
    { tMs: 180, kind: "scroll", scrollX: 0, scrollY: 160 },
    { tMs: 260, kind: "scroll", scrollX: 0, scrollY: 320 },
    { tMs: 400, kind: "hover", selector: "#cta", label: "button#cta", dwellMs: 150 },
    { tMs: 520, kind: "hover", selector: "#cta", label: "button#cta", dwellMs: 190 },
    { tMs: 700, kind: "click", selector: "#cta", label: "button#cta" },
    { tMs: 850, kind: "network", method: "POST", url: "/api/checkout", status: 503, durationMs: 140, failed: true },
    { tMs: 860, kind: "console", level: "error", detail: "Checkout failed: 503" },
  ];

  const coalesced = coalesceReproEvents(raw, 20);
  assert.equal(coalesced.filter((e) => e.kind === "scroll").length, 1);
  assert.equal(coalesced[0].deltaY, 280);
  assert.ok(coalesced[0].detail.includes("down 280px"));
  assert.equal(coalesced.filter((e) => e.kind === "hover").length, 1);
  assert.equal(coalesced.length, 5);

  // Cap test: priority-preserving trim must keep error & 5xx even when flooded by hovers
  const flood = [];
  for (let i = 0; i < 30; i += 1) {
    flood.push({ tMs: i * 400, kind: "hover", selector: `#item-${i}`, label: `#item-${i}` });
  }
  flood.push({ tMs: 1200, kind: "network", method: "POST", url: "/api/pay", status: 422, failed: true });
  flood.push({ tMs: 1220, kind: "console", level: "error", detail: "Validation failed" });
  const trimmed = coalesceReproEvents(flood, 10);
  assert.equal(trimmed.length, 10);
  assert.equal(trimmed.some((e) => e.kind === "network" && e.status === 422), true);
  assert.equal(trimmed.some((e) => e.kind === "console" && e.level === "error"), true);
});

test("repro-recorder: detects race conditions, rapid repeat clicks, click-to-5xx, and DOM flicker", () => {
  const events = [
    { tMs: 200, kind: "click", selector: "#submit-btn", label: "button#submit-btn", component: "CheckoutBtn" },
    { tMs: 340, kind: "click", selector: "#submit-btn", label: "button#submit-btn", component: "CheckoutBtn" },
    { tMs: 420, startMs: 210, endMs: 420, kind: "network", method: "POST", url: "/api/checkout", status: 200, durationMs: 210, failed: false },
    { tMs: 490, startMs: 350, endMs: 490, kind: "network", method: "POST", url: "/api/checkout", status: 503, durationMs: 140, failed: true, detail: "Race lock conflict" },
    { tMs: 510, kind: "console", level: "error", detail: "TypeError: Cannot read properties of undefined (reading 'orderId')" },
    { tMs: 600, kind: "mutation", selector: "#modal", detail: 'data-state="open"' },
    { tMs: 750, kind: "mutation", selector: "#modal", detail: 'data-state="closed"' },
    { tMs: 920, kind: "mutation", selector: "#modal", detail: 'data-state="open"' },
  ];

  const anomalies = detectReproAnomalies(events);
  assert.ok(anomalies.some((a) => a.includes("Rapid repeat click")));
  assert.ok(anomalies.some((a) => a.includes("Overlapping concurrent requests")));
  assert.ok(anomalies.some((a) => a.includes("HTTP 503")));
  assert.ok(anomalies.some((a) => a.includes("oscillation")));

  const summary = summarizeRepro(events, 4200);
  assert.equal(summary.clicks, 2);
  assert.equal(summary.failedRequests, 1);
  assert.equal(summary.consoleErrors, 1);
  assert.equal(summary.mutations, 3);
  assert.equal(summary.primaryTarget?.selector, "#submit-btn");
  assert.equal(summary.primaryTarget?.component, "CheckoutBtn");

  const md = formatReproMarkdown({ durationMs: 4200, captureMode: "trace+keyframes", events, summary });
  assert.ok(md.includes("4.2s"));
  assert.ok(md.includes("[NET HTTP 503] POST /api/checkout"));
  assert.ok(md.includes("[CONSOLE.ERROR]"));
  assert.ok(formatReproEventLine(events[3]).includes("+0.49s"));
});

test("repro-recorder: serializes cleanly for transport and strips ephemeral blobUrl", () => {
  const payload = serializeReproForTransport({
    id: "repro_1",
    durationMs: 3420,
    maxDurationMs: 5000,
    captureMode: "trace+clip",
    startedAt: "2026-12-11T10:00:00.000Z",
    events: [{ tMs: 120, kind: "click", selector: "#go", label: "button#go" }],
    keyframes: [{ tMs: 0, reason: "start", label: "Start", thumbUrl: "data:image/jpeg;base64,AAAA" }],
    clip: {
      mimeType: "video/webm;codecs=vp9",
      durationMs: 3420,
      sizeBytes: 12000,
      blobUrl: "blob:http://localhost:3000/123",
      dataUrl: "data:video/webm;base64,GkXfoA==",
    },
  });

  assert.equal(payload.durationMs, 3420);
  assert.equal(payload.events.length, 1);
  assert.equal(payload.keyframes.length, 1);
  assert.equal(payload.clip.blobUrl, undefined);
  assert.equal(payload.clip.dataUrl, "data:video/webm;base64,GkXfoA==");
});

test("repro-recorder: captureKeyframeThumb prioritizes captureNativeFrame with fast downscale and never loads html2canvas", async () => {
  let h2cCalls = 0;
  let idleCalls = 0;
  let downscaleArgs = null;
  let capturedMeta = null;

  const thumb = await captureKeyframeThumb("", {
    nativeCapture: async (opts) => {
      assert.equal(opts.maxEdge, 360);
      return {
        dataUrl: "data:image/jpeg;base64,FULLFRAME",
        engine: "electron-capture-page",
        width: 1440,
        height: 900,
      };
    },
    downscaleDataUrl: async (url, opts) => {
      downscaleArgs = { url, opts };
      return "data:image/webp;base64,SMALL360";
    },
    html2canvasLoader: async () => {
      h2cCalls += 1;
      return () => null;
    },
    waitForIdle: async () => {
      idleCalls += 1;
      return true;
    },
    onCaptureMeta: (meta) => {
      capturedMeta = meta;
    },
  });

  assert.equal(thumb, "data:image/webp;base64,SMALL360");
  assert.equal(h2cCalls, 0, "html2canvas must never be loaded when native capture succeeds");
  assert.equal(idleCalls, 0, "native capture must not wait for idle slice");
  assert.equal(downscaleArgs.url, "data:image/jpeg;base64,FULLFRAME");
  assert.equal(downscaleArgs.opts.maxEdge, 360);
  assert.equal(capturedMeta.engine, "electron-capture-page");
  assert.equal(capturedMeta.deferred, false);
});

test("repro-recorder: captureKeyframeThumb skips downscale when native frame is already <= maxEdge", async () => {
  let downscaleCalls = 0;
  let h2cCalls = 0;

  const thumb = await captureKeyframeThumb("", {
    nativeCapture: async () => ({
      dataUrl: "data:image/webp;base64,ALREADY360",
      engine: "screen-capture",
      width: 360,
      height: 225,
    }),
    downscaleDataUrl: async () => {
      downscaleCalls += 1;
      return "data:image/webp;base64,SHOULD_NOT_RUN";
    },
    html2canvasLoader: async () => {
      h2cCalls += 1;
      return () => null;
    },
  });

  assert.equal(thumb, "data:image/webp;base64,ALREADY360");
  assert.equal(downscaleCalls, 0, "already-sized native frame must avoid redundant decode/re-encode");
  assert.equal(h2cCalls, 0);
});

test("repro-recorder: captureKeyframeThumb defers html2canvas fallback via waitForIdle and aborts cleanly when recording stops", async () => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  globalThis.window = { innerWidth: 1280, innerHeight: 800, scrollX: 0, scrollY: 0, devicePixelRatio: 1 };
  globalThis.document = { body: { nodeType: 1 } };

  try {
    // 1) Active recording: native returns null -> waits for idle slice before html2canvas
    const order = [];
    let meta = null;
    const fakeCanvas = {
      width: 320,
      height: 200,
      toDataURL: (mime) => (mime === "image/webp" ? "data:image/webp;base64,H2CFALLBACK" : "data:image/jpeg;base64,H2C"),
    };
    const thumb = await captureKeyframeThumb("", {
      immediate: false,
      nativeCapture: async () => {
        order.push("native");
        return null;
      },
      waitForIdle: async () => {
        order.push("idle");
        return true;
      },
      html2canvasLoader: async () => {
        order.push("h2c");
        return async () => fakeCanvas;
      },
      onCaptureMeta: (m) => {
        meta = m;
      },
    });
    assert.equal(thumb, "data:image/webp;base64,H2CFALLBACK");
    assert.deepEqual(order, ["native", "idle", "h2c"]);
    assert.equal(meta.engine, "html2canvas");
    assert.equal(meta.deferred, true);

    // 2) Recording aborted during idle wait -> html2canvas is NEVER invoked
    let aborted = false;
    let h2cAbortedCalls = 0;
    const empty = await captureKeyframeThumb("", {
      immediate: false,
      isAborted: () => aborted,
      nativeCapture: async () => null,
      waitForIdle: async () => {
        aborted = true;
        return false;
      },
      html2canvasLoader: async () => {
        h2cAbortedCalls += 1;
        return async () => fakeCanvas;
      },
    });
    assert.equal(empty, "");
    assert.equal(h2cAbortedCalls, 0, "aborted recording must skip html2canvas completely");

    // 3) Immediate closing frame (stop) -> skips idle wait
    let immediateIdleCalls = 0;
    let endMeta = null;
    const endThumb = await captureKeyframeThumb("", {
      immediate: true,
      nativeCapture: async () => null,
      waitForIdle: async () => {
        immediateIdleCalls += 1;
        return true;
      },
      html2canvasLoader: async () => async () => fakeCanvas,
      onCaptureMeta: (m) => {
        endMeta = m;
      },
    });
    assert.equal(endThumb, "data:image/webp;base64,H2CFALLBACK");
    assert.equal(immediateIdleCalls, 0);
    assert.equal(endMeta.deferred, false);
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
});

test("repro-recorder: waitForIdleSlice uses requestIdleCallback when available and cancels cleanly", async () => {
  const prevRic = globalThis.requestIdleCallback;
  const prevCic = globalThis.cancelIdleCallback;
  let scheduled = false;
  let cancelled = false;
  globalThis.requestIdleCallback = (cb) => {
    scheduled = true;
    const id = setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 12 }), 10);
    return id;
  };
  globalThis.cancelIdleCallback = (id) => {
    cancelled = true;
    clearTimeout(id);
  };
  try {
    const ok = await waitForIdleSlice(100);
    assert.equal(scheduled, true);
    assert.equal(ok, true);
    assert.equal(cancelled, true);

    const skipped = await waitForIdleSlice(100, () => true);
    assert.equal(skipped, false);
  } finally {
    if (prevRic === undefined) delete globalThis.requestIdleCallback;
    else globalThis.requestIdleCallback = prevRic;
    if (prevCic === undefined) delete globalThis.cancelIdleCallback;
    else globalThis.cancelIdleCallback = prevCic;
  }
});

test("repro-recorder: captureKeyframeThumb grabs directly from active tab MediaStream before bridge or html2canvas", async () => {
  const prevDoc = globalThis.document;
  const prevIC = globalThis.ImageCapture;
  let closed = false;
  let nativeCalls = 0;
  let h2cCalls = 0;
  let meta = null;

  globalThis.document = {
    createElement(tag) {
      if (tag === "canvas") {
        return {
          width: 0,
          height: 0,
          getContext: () => ({ drawImage() {} }),
          toDataURL: () => "data:image/webp;base64,TABSTREAM360",
        };
      }
      return {};
    },
  };
  globalThis.ImageCapture = class MockIC {
    async grabFrame() {
      return {
        width: 1280,
        height: 720,
        close() {
          closed = true;
        },
      };
    }
  };

  try {
    const fakeStream = { getVideoTracks: () => [{ readyState: "live" }] };
    const thumb = await captureKeyframeThumb("", {
      tabStream: fakeStream,
      nativeCapture: async () => {
        nativeCalls += 1;
        return null;
      },
      html2canvasLoader: async () => {
        h2cCalls += 1;
        return () => null;
      },
      onCaptureMeta: (m) => {
        meta = m;
      },
    });
    assert.equal(thumb, "data:image/webp;base64,TABSTREAM360");
    assert.equal(closed, true, "ImageBitmap must be closed to avoid GPU memory leaks");
    assert.equal(nativeCalls, 0);
    assert.equal(h2cCalls, 0);
    assert.equal(meta.engine, "tab-stream");
    assert.equal(meta.deferred, false);
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevIC === undefined) delete globalThis.ImageCapture;
    else globalThis.ImageCapture = prevIC;
  }
});

test("repro-recorder: detects GraphQL HTTP 200 errors and Web Vitals (CLS, LONGTASK, INP) in summary, anomalies, formatting, and transport", () => {
  const events = coalesceReproEvents([
    { tMs: 120, kind: "click", selector: "#buy-btn", label: "button#buy-btn" },
    { tMs: 260, kind: "network", method: "POST", url: "/graphql", status: 200, failed: true, errorKind: "graphql", durationMs: 92, detail: "[OUT_OF_STOCK] Insufficient inventory" },
    { tMs: 310, kind: "perf", metric: "CLS", value: 0.08, level: "warn", selector: "#promo-banner", label: "div#promo-banner", detail: "layout shift CLS 0.080" },
    { tMs: 440, kind: "perf", metric: "CLS", value: 0.09, level: "warn", selector: "#promo-banner", label: "div#promo-banner", detail: "layout shift CLS 0.090" },
    { tMs: 650, kind: "perf", metric: "INP", durationMs: 285, level: "error", selector: "#buy-btn", label: "button#buy-btn", detail: "click latency 285ms" },
    { tMs: 900, kind: "perf", metric: "LONGTASK", durationMs: 240, level: "error", detail: "main thread blocked 240ms" },
  ]);

  // Coalesced the two CLS micro-shifts within 300ms on #promo-banner into 0.170
  const clsEvents = events.filter((e) => e.kind === "perf" && e.metric === "CLS");
  assert.equal(clsEvents.length, 1);
  assert.equal(clsEvents[0].value, 0.17);
  assert.equal(clsEvents[0].level, "error");

  const summary = summarizeRepro(events, 1200);
  assert.equal(summary.failedRequests, 1);
  assert.equal(summary.graphqlErrors, 1);
  assert.equal(summary.perfIssues, 3);
  assert.equal(summary.totalCls, 0.17);
  assert.equal(summary.maxJankMs, 285);
  assert.ok(summary.anomalies.some((a) => /GraphQL error \(HTTP 200\)/i.test(a)));
  assert.ok(summary.anomalies.some((a) => /CLS 0\.17/i.test(a)));
  assert.ok(summary.anomalies.some((a) => /INP 285ms/i.test(a)));

  const gqlLine = formatReproEventLine(events.find((e) => e.kind === "network"));
  assert.ok(gqlLine.includes("[NET HTTP 200·GQL]"));
  const clsLine = formatReproEventLine(clsEvents[0]);
  assert.ok(clsLine.includes("[PERF CLS 0.170]"));
  const inpLine = formatReproEventLine(events.find((e) => e.metric === "INP"));
  assert.ok(inpLine.includes("[PERF INP 285ms]"));

  const serialized = serializeReproForTransport({
    id: "repro_gql_perf",
    durationMs: 1200,
    captureMode: "replay",
    retroactive: true,
    viewport: { width: 1280, height: 720 },
    events,
  });
  assert.equal(serialized.retroactive, true);
  assert.equal(serialized.summary.graphqlErrors, 1);
  assert.equal(serialized.summary.perfIssues, 3);
  assert.ok(serialized.playwrightTest.includes('import { test, expect } from "@playwright/test"'));
  assert.ok(serialized.playwrightTest.includes('page.locator("#buy-btn").first().click()'));
  assert.ok(serialized.playwrightTest.includes("body?.errors"));
  assert.ok(serialized.playwrightTest.includes("CLS=0.170"));
});

test("repro-playwright: generates clean runnable Playwright snippet with safe escaping and assertions", () => {
  const code = generatePlaywrightReproTest(
    {
      viewport: { width: 1440, height: 900 },
      summary: { primaryTarget: { selector: 'button[data-id="pay"]', label: 'Pay "Now"' } },
      events: [
        { tMs: 100, kind: "input", selector: "#email", label: "email", detail: "value length=14" },
        { tMs: 220, kind: "input", selector: "#password", label: "password", detail: "edited secret field" },
        { tMs: 340, kind: "click", selector: 'button[data-id="pay"]', label: 'Pay "Now"' },
        { tMs: 420, kind: "key", selector: 'button[data-id="pay"]', detail: "Enter" },
        { tMs: 520, kind: "scroll", scrollX: 0, scrollY: 480 },
        { tMs: 700, kind: "network", method: "POST", url: "/api/checkout", status: 500, failed: true, detail: "Internal error" },
      ],
    },
    { pageUrl: "http://localhost:3000/checkout" }
  );

  assert.ok(code.includes('await page.setViewportSize({ width: 1440, height: 900 });'));
  assert.ok(code.includes('await page.goto("http://localhost:3000/checkout"'));
  assert.ok(code.includes('await page.locator("#email").first().fill("test@example.com");'));
  assert.ok(code.includes("// Replace with test fixture credential"));
  assert.ok(code.includes('await page.locator("button[data-id=\\"pay\\"]").first().click();'));
  assert.ok(code.includes('await page.locator("button[data-id=\\"pay\\"]").first().press("Enter");'));
  assert.ok(code.includes("window.scrollTo(0, 480)"));
  assert.ok(code.includes('expect(consoleErrors, "Expected zero console/runtime errors").toEqual([]);'));
  assert.ok(code.includes('expect(failedRequests, "Expected zero failed HTTP/GraphQL/RPC responses").toEqual([]);'));

  const md = formatReproMarkdown({
    durationMs: 2100,
    captureMode: "replay",
    retroactive: true,
    events: [{ tMs: 100, kind: "click", selector: "#go", label: "Go" }],
    playwrightTest: code,
  });
  assert.ok(md.includes("Instant Replay"));
  assert.ok(md.includes("```ts"));
  assert.ok(md.includes("Playwright E2E test:"));
});

test("instant-replay: ShadowPlay ring buffer retains last 8-10s, prunes older entries, captures PerformanceObserver Web Vitals, and builds retroactive repro", async () => {
  let fakeClock = 1000;
  const observedCallbacks = new Map();
  class FakePerfObserver {
    constructor(cb) {
      this.cb = cb;
      this.disconnected = false;
    }
    observe(cfg) {
      observedCallbacks.set(cfg.type, this);
    }
    disconnect() {
      this.disconnected = true;
    }
  }

  const statusUpdates = [];
  const ring = createInstantReplayBuffer({
    windowMs: 10_000,
    now: () => fakeClock,
    targetDocument: null,
    targetWindow: { location: { href: "http://localhost:3000/cart" }, addEventListener() {}, removeEventListener() {} },
    PerformanceObserver: FakePerfObserver,
    onStatusChange: (st) => statusUpdates.push(st),
  });
  ring.start();

  // Event at t=1000ms (will be pruned when clock advances to 13,500ms)
  ring.recordSyntheticEvent({ kind: "click", selector: "#old-btn", label: "Old" }, 1000);

  // Events inside last 8s window (clock ends at 13,500ms; 8s window starts at 5,500ms)
  fakeClock = 8000;
  ring.recordSyntheticEvent({ kind: "click", selector: "#apply-coupon", label: "Apply Coupon" }, 8000);

  fakeClock = 9200;
  observedCallbacks.get("layout-shift").cb({
    getEntries: () => [{ hadRecentInput: false, value: 0.14, sources: [] }],
  });

  fakeClock = 10500;
  observedCallbacks.get("longtask").cb({
    getEntries: () => [{ duration: 260 }],
  });

  fakeClock = 11200;
  ring.recordSyntheticEvent(
    { kind: "network", method: "POST", url: "/graphql", status: 200, failed: true, errorKind: "graphql", durationMs: 85, detail: "Coupon expired" },
    11200
  );

  // Paused events must be ignored (e.g. while active recording runs)
  ring.setPaused(true);
  ring.recordSyntheticEvent({ kind: "click", selector: "#ignored", label: "Ignored" }, 12000);
  ring.setPaused(false);

  fakeClock = 13500;
  const status = ring.getStatus();
  assert.equal(status.eventCount, 4, "old t=1000ms event must be pruned and paused event ignored");
  assert.equal(status.issueCount, 3, "CLS >= 0.1, LONGTASK >= 200ms, and GraphQL 200 error count as issues");
  assert.ok(statusUpdates.length > 0);

  const snap = ring.snapshot(8000);
  assert.equal(snap.events.length, 4);
  assert.equal(snap.events[0].tMs, 0, "snapshot must rebase timestamps relative to oldest in-window event");
  assert.equal(snap.events[1].tMs, 1200);
  assert.equal(snap.events[2].tMs, 2500);
  assert.equal(snap.events[3].tMs, 3200);

  const built = await buildRetroactiveRepro(snap, { captureKeyframe: false });
  assert.equal(built.repro.retroactive, true);
  assert.equal(built.repro.captureMode, "replay");
  assert.equal(built.repro.summary.graphqlErrors, 1);
  assert.equal(built.repro.summary.perfIssues, 2);
  assert.equal(built.repro.summary.totalCls, 0.14);
  assert.equal(built.repro.summary.maxJankMs, 260);
  assert.ok(built.repro.playwrightTest.includes('page.locator("#apply-coupon").first().click()'));

  ring.destroy();
  for (const obs of observedCallbacks.values()) {
    assert.equal(obs.disconnected, true, "PerformanceObservers must disconnect on destroy()");
  }
});

test("instant-replay: excludes class from MutationObserver, defers cssPath/inspectElementSource until snapshot(), coalesces inputs, and supports setMutationsActive", () => {
  let fakeClock = 1000;
  let queryCalls = 0;
  let fiberLookups = 0;
  const docListeners = new Map();
  const mutInstances = [];

  class FakeMutObserver {
    constructor(cb) {
      this.cb = cb;
      this.observeCalls = [];
      this.disconnected = false;
      mutInstances.push(this);
    }
    observe(target, config) {
      this.observeCalls.push({ target, config });
    }
    disconnect() {
      this.disconnected = true;
    }
  }

  const fakeBody = { nodeType: 1, tagName: "BODY", children: [] };
  const fakeDoc = {
    body: fakeBody,
    hidden: false,
    addEventListener(type, fn) {
      docListeners.set(type, fn);
    },
    removeEventListener(type) {
      docListeners.delete(type);
    },
    querySelectorAll() {
      queryCalls += 1;
      return [targetInput];
    },
  };

  const targetInput = {
    nodeType: 1,
    tagName: "INPUT",
    id: "checkout-email",
    name: "email",
    type: "email",
    value: "a",
    isConnected: true,
    ownerDocument: fakeDoc,
    parentElement: fakeBody,
    getAttribute(attr) {
      if (attr === "id") return targetInput.id;
      if (attr === "aria-label") return "Email";
      if (attr === "data-state") return "open";
      return null;
    },
    closest() {
      return null;
    },
  };
  fakeBody.children.push(targetInput);
  Object.defineProperty(targetInput, "__reactFiber$test", {
    enumerable: true,
    get() {
      fiberLookups += 1;
      return {
        type: "input",
        return: {
          type: function CheckoutEmailField() {},
          return: null,
        },
      };
    },
  });

  const prevDoc = globalThis.document;
  globalThis.document = fakeDoc;
  try {
    const ring = createInstantReplayBuffer({
      windowMs: 10_000,
      maxEvents: 40,
      now: () => fakeClock,
      targetDocument: fakeDoc,
      targetWindow: { location: { href: "http://localhost:3000/checkout" }, addEventListener() {}, removeEventListener() {} },
      MutationObserver: FakeMutObserver,
      PerformanceObserver: null,
    });
    ring.start();

    // 1) MutationObserver must NOT observe "class" by default
    assert.equal(mutInstances.length, 1);
    const attrFilter = mutInstances[0].observeCalls[0].config.attributeFilter;
    assert.equal(attrFilter.includes("class"), false, "class must be excluded from MutationObserver attributeFilter by default");
    assert.equal(attrFilter.includes("data-state"), true);

    // 2) Click + 10 rapid keystrokes + semantic mutation must do ZERO cssPath / inspectElementSource work
    docListeners.get("click")({ type: "click", target: targetInput });
    for (let i = 1; i <= 10; i += 1) {
      fakeClock += 30;
      targetInput.value = "a".repeat(i);
      docListeners.get("input")({ target: targetInput });
    }
    fakeClock += 50;
    mutInstances[0].cb([{ target: targetInput, attributeName: "data-state" }]);

    assert.equal(queryCalls, 0, "cssPath/querySelectorAll must NOT run during click/input/mutation recording");
    assert.equal(fiberLookups, 0, "inspectElementSource must NOT run during click/input/mutation recording");

    // Rapid keystrokes on same field coalesced into 1 input entry (click + 1 input + 1 mutation = 3)
    assert.equal(ring.getStatus().eventCount, 3, "rapid keystrokes on the same field must coalesce in-place");

    // Hidden document skips mutations completely
    fakeDoc.hidden = true;
    fakeClock += 50;
    mutInstances[0].cb([{ target: targetInput, attributeName: "data-state" }]);
    assert.equal(ring.getStatus().eventCount, 3, "mutations while document.hidden must be ignored");
    fakeDoc.hidden = false;

    // setMutationsActive(false) disconnects MutationObserver cleanly; true reattaches
    ring.setMutationsActive(false);
    assert.equal(mutInstances[0].disconnected, true);
    ring.setMutationsActive(true);
    assert.equal(mutInstances.length, 2);

    // 3) snapshot() resolves selector + component lazily ONCE per unique live node
    const snap = ring.snapshot(8000);
    assert.equal(snap.events.length, 3);
    assert.equal(snap.events[0].selector, "#checkout-email");
    assert.equal(snap.events[0].component, "CheckoutEmailField");
    assert.equal(snap.events[1].kind, "input");
    assert.equal(snap.events[1].detail, "value length=10");
    assert.equal(snap.events[2].kind, "mutation");
    assert.equal(snap.events[2].detail, 'data-state="open"');
    assert.equal(fiberLookups, 1, "snapshot() must memoize inspectElementSource per unique element");

    // 4) Detached element falls back cleanly to O(1) captured selector/label
    targetInput.isConnected = false;
    const snapDetached = ring.snapshot(8000);
    assert.equal(snapDetached.events[0].selector, "#checkout-email");
    assert.equal(snapDetached.anchorTarget, null);

    ring.destroy();
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test("instant-replay: O(1) circular ring buffer wraps cleanly without shift(), tracks issueCount accurately, and preserves chronological order", () => {
  let fakeClock = 1000;
  const ring = createInstantReplayBuffer({
    windowMs: 10_000,
    maxEvents: 40,
    now: () => fakeClock,
    targetDocument: null,
    targetWindow: { location: { href: "http://localhost:3000/" }, addEventListener() {}, removeEventListener() {} },
    MutationObserver: null,
    PerformanceObserver: null,
  });
  ring.start();

  // Push 100 events into a 40-slot circular buffer (wrapping 2.5x); every 10th is an error
  for (let i = 1; i <= 100; i += 1) {
    fakeClock = 1000 + i * 20;
    if (i % 10 === 0) {
      ring.recordSyntheticEvent({ kind: "error", level: "error", detail: `err-${i}` }, fakeClock);
    } else {
      ring.recordSyntheticEvent({ kind: "click", selector: `#b${i}`, label: `Btn ${i}` }, fakeClock);
    }
  }

  // Remaining events must be #61..#100 (40 events total; errors at 70, 80, 90, 100 = 4 issues)
  const st = ring.getStatus(fakeClock);
  assert.equal(st.eventCount, 40);
  assert.equal(st.issueCount, 4);

  const snap = ring.snapshot(8000);
  assert.equal(snap.events.length, 40);
  assert.equal(snap.events[0].selector, "#b61");
  assert.equal(snap.events[39].detail, "err-100");

  // Advance clock past windowMs -> all entries pruned cleanly and issueCount drops to 0
  fakeClock += 15_000;
  const empty = ring.getStatus(fakeClock);
  assert.equal(empty.eventCount, 0);
  assert.equal(empty.issueCount, 0);
  assert.equal(empty.ready, false);

  ring.destroy();
});




