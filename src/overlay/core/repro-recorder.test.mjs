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
} from "./repro-recorder.js";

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


