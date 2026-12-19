import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import {
  createReactStub,
  fakeClientCtx,
  findByClass,
  flush,
  freePort,
  jsonResponse,
  loadClientModule,
  makeLocalStorage,
  renderOnce,
  waitFor,
  withIsolatedHome,
} from "../tools/lib/harness.mjs";

import {
  apply,
  startServer,
  pendingBySession,
  globalPending,
  formatContext,
  annotationPins,
  attachPending,
  toStrictJsonValue,
  findNonJsonSerializablePath,
  clearMediaSyncCache,
  clearDeliveredPinHistory,
} from "./index.js";
import { createMediaSyncState } from "../src/overlay/core/media-sync.js";

import {
  computeElementGroupRect,
  computeCropBounds,
  sanitizeCssTextForHtml2Canvas,
  isDrawAnnotation,
  resolveViewportShotForPins,
} from "../src/overlay/core/capture.js";

import { normalizeSettingsPatch, DEFAULT_SETTINGS, settingsEqual } from "../src/overlay/core/store.js";

const TINY_JPEG_DATA_URL =
  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";
const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const TINY_PNG_DATA_URL_2 =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

function resetPendingState() {
  pendingBySession.clear();
  globalPending.snapshotId = null;
  globalPending.context = null;
  globalPending.sections = null;
  globalPending.snapshot = null;
  globalPending.at = 0;
  clearDeliveredPinHistory();
}

test("toStrictJsonValue strips undefined own properties and normalizes non-finite numbers", () => {
  const dirty = {
    ok: true,
    missing: undefined,
    nan: Number.NaN,
    inf: Number.POSITIVE_INFINITY,
    nested: {
      keep: "yes",
      drop: undefined,
      arr: [1, undefined, Number.NaN, { a: 2, b: undefined }],
    },
  };
  assert.notEqual(findNonJsonSerializablePath(dirty), null);
  const clean = toStrictJsonValue(dirty);
  assert.equal(findNonJsonSerializablePath(clean), null);
  assert.equal("missing" in clean, false);
  assert.equal(clean.nan, null);
  assert.equal(clean.inf, null);
  assert.equal("drop" in clean.nested, false);
  assert.deepEqual(clean.nested.arr, [1, null, null, { a: 2 }]);
});

test("annotationPins never emits undefined own keys and preserves screenshotPath, afterShotPath, pastedShotPath", () => {
  const projected = annotationPins([
    {
      id: "p-comment",
      tag: "button",
      selector: "#buy-now",
      comment: "Adjust padding",
      screenshotPath: "/tmp/attachments/1700000001-crop.jpg",
      afterShotPath: "/tmp/attachments/1700000002-after.jpg",
      pastedShotPath: "/tmp/attachments/1700000003-pasted.png",
      fixes: [{ check: "contrast", prop: "color", before: "#888", after: "#222" }],
    },
    {
      id: "p-draw",
      tag: "canvas",
      selector: "canvas:drawing",
      comment: "Flow sketch",
      stepNotes: [{ step: 1, note: "Click CTA", selector: "#buy-now", label: "button", anchor: "center" }],
      redactionCount: 2,
      screenshotPath: "/tmp/attachments/1700000004-sketch.jpg",
    },
  ]);

  assert.equal(projected.length, 2);
  assert.equal(findNonJsonSerializablePath(projected), null);

  const first = projected[0];
  assert.equal("stepNotes" in first, false, "normal pin must not carry stepNotes: undefined");
  assert.equal("redactionCount" in first, false, "normal pin must not carry redactionCount: undefined");
  assert.equal(first.screenshotPath, "1700000001-crop.jpg");
  assert.equal(first.afterShotPath, "1700000002-after.jpg");
  assert.equal(first.pastedShotPath, "1700000003-pasted.png");
  assert.deepEqual(first.fixes, [{ check: "contrast", prop: "color", before: "#888", after: "#222" }]);

  const second = projected[1];
  assert.equal(second.redactionCount, 2);
  assert.equal(second.stepNotes.length, 1);
  assert.equal(second.stepNotes[0].step, 1);
});

test("resolveViewportShotForPins sends full viewport screenshot ONLY in Draw mode (never in Comment/Adjust/Group)", () => {
  assert.equal(isDrawAnnotation({ kind: "comment", tag: "button", selector: "#cta" }), false);
  assert.equal(isDrawAnnotation({ kind: "style", tag: "h1", selector: "h1.hero" }), false);
  assert.equal(isDrawAnnotation({ kind: "group", tag: "div", selector: ".cards" }), false);
  assert.equal(isDrawAnnotation({ kind: "draw", tag: "canvas", selector: "canvas:drawing" }), true);

  // Comment & Adjust modes must NEVER emit a viewport screenshot even if explicitViewportShot is passed
  assert.equal(
    resolveViewportShotForPins(
      [
        { kind: "comment", tag: "button", selector: "#cta", screenshot: TINY_PNG_DATA_URL },
        { kind: "style", tag: "h1", selector: "h1.hero", screenshot: TINY_PNG_DATA_URL, afterShot: TINY_PNG_DATA_URL_2 },
      ],
      { shotsEnabled: true, explicitViewportShot: TINY_JPEG_DATA_URL }
    ),
    null
  );

  // Draw mode emits the full viewport sketch screenshot
  assert.equal(
    resolveViewportShotForPins(
      [{ kind: "draw", tag: "canvas", selector: "canvas:drawing", screenshot: TINY_JPEG_DATA_URL }],
      { shotsEnabled: true }
    ),
    TINY_JPEG_DATA_URL
  );

  // Mixed batch containing a draw pin emits the draw pin's full viewport screenshot
  assert.equal(
    resolveViewportShotForPins(
      [
        { kind: "comment", tag: "button", selector: "#cta", screenshot: TINY_PNG_DATA_URL },
        { kind: "draw", tag: "canvas", selector: "canvas:drawing", screenshot: TINY_JPEG_DATA_URL },
      ],
      { shotsEnabled: true }
    ),
    TINY_JPEG_DATA_URL
  );

  // When screenshots are disabled in host settings, even draw mode returns null
  assert.equal(
    resolveViewportShotForPins(
      [{ kind: "draw", tag: "canvas", selector: "canvas:drawing", screenshot: TINY_JPEG_DATA_URL }],
      { shotsEnabled: false }
    ),
    null
  );
});

test("Comment/Adjust end-to-end submit -> attachPending -> user/message sends ONLY per-pin crops (no viewport screenshot)", async () => {
  resetPendingState();
  const server = await startServer({ port: 0 });
  const base = `http://127.0.0.1:${server.port}`;

  try {
    const submitRes = await fetch(`${base}/.lr/bridge`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({
        type: "annotations.submit",
        payload: {
          pageUrl: "http://127.0.0.1:3000/demo",
          pageTitle: "Checkout Demo",
          screenshot: null,
          viewport: { w: 1440, h: 900, scrollX: 0, scrollY: 120 },
          annotations: [
            {
              id: "pin-1",
              kind: "comment",
              tag: "button",
              label: "button.cta",
              selector: "main button.cta",
              comment: "Fix button spacing and contrast",
              shot: TINY_PNG_DATA_URL,
              pastedShot: TINY_PNG_DATA_URL_2,
              // Attempted forgery must be stripped by server:
              screenshotPath: "/etc/passwd",
              pastedShotPath: "/etc/shadow",
              afterShotPath: "/etc/hosts",
            },
            {
              id: "pin-2",
              kind: "style",
              tag: "h1",
              label: "h1.hero",
              selector: "main h1.hero",
              comment: "Style live tweak",
              shot: TINY_PNG_DATA_URL,
              afterShot: TINY_PNG_DATA_URL_2,
              changes: [{ prop: "font-size", before: "32px", after: "40px" }],
            },
          ],
        },
      }),
    });

    assert.equal(submitRes.status, 200);
    const submitJson = await submitRes.json();
    assert.equal(submitJson.ok, true);
    assert.equal(submitJson.count, 2);

    // Trigger attachPending exactly as DeepSeek Harness agent/pre-step does
    const userMsg = { id: "u-1", role: "user", source: { kind: "user", rpcId: "rpc-1" }, content: [{ type: "text", text: "Apply fixes" }] };
    const entered = await attachPending({ id: "sess-dsh-1" }, undefined, [userMsg], async () => ({
      kind: "enter",
      messages: [userMsg],
    }));

    assert.equal(entered.kind, "enter");
    assert.equal(entered.messages.length, 2);

    const annotation = entered.messages[1];
    assert.equal(annotation.role, "user");
    assert.equal(annotation.source.kind, "dsh-redline");
    assert.equal(annotation.source.pageTitle, "Checkout Demo");

    // STRICT JSON-SERIALIZABILITY INVARIANT (prevents DSH 'carries non-JSON-serializable data' failure)
    const badPath = findNonJsonSerializablePath(annotation);
    assert.equal(badPath, null, `annotation must be strictly JSON-serializable, found issue at ${badPath}`);

    // Comment/Adjust mode: NO viewport screenshot; per-pin crops preserved and forged paths ignored
    assert.equal(annotation.source.screenshotPath, "");
    assert.equal(annotation.source.pins.length, 2);

    const [p1, p2] = annotation.source.pins;
    assert.equal(p1.tag, "button");
    assert.match(p1.screenshotPath, /^[0-9]+-[a-f0-9]+\.png$/);
    assert.match(p1.pastedShotPath, /^[0-9]+-[a-f0-9]+\.png$/);
    assert.notEqual(p1.screenshotPath, "passwd");
    assert.notEqual(p1.pastedShotPath, "shadow");
    assert.equal(p1.afterShotPath, "");
    assert.equal("stepNotes" in p1, false);
    assert.equal("redactionCount" in p1, false);

    assert.equal(p2.tag, "h1");
    assert.match(p2.screenshotPath, /^[0-9]+-[a-f0-9]+\.png$/);
    assert.match(p2.afterShotPath, /^[0-9]+-[a-f0-9]+\.png$/);

    // Context text omits Viewport screenshot and includes pin crops + afterShot + pastedShot
    const promptText = annotation.content[0].text;
    assert.equal(promptText.includes("Viewport screenshot:"), false);
    assert.ok(promptText.includes("Screenshot (cropped around the target):"));
    assert.ok(promptText.includes("After screenshot (cropped around the target):"));
    assert.ok(promptText.includes("User-provided image:"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    resetPendingState();
  }
});

test("/redline-send attaches ONLY pin crop in Comment/Adjust mode and attaches full viewport screenshot in Draw mode", async () => {
  resetPendingState();
  const registeredCommands = new Map();
  const savedImages = [];
  const followups = [];
  const cleanups = [];

  const registeredRoutes = new Map();
  const mockCtx = {
    agents: null,
    effect(fn) {
      cleanups.push(fn);
    },
    connection: {
      fetch: {
        register(route) {
          if (route && route.path) registeredRoutes.set(route.path, route);
        },
      },
    },
    systemPrompt: { section() {} },
    on() {},
    commands: {
      register(cmd) {
        registeredCommands.set(cmd.name, cmd);
      },
    },
    attachments: {
      async saveImage(img) {
        savedImages.push(img);
        return { id: `att-${savedImages.length}`, name: img.name, mediaType: img.mediaType };
      },
    },
  };

  await apply(mockCtx);
  try {
    const cmd = registeredCommands.get("redline-send");
    assert.ok(cmd, "redline-send command must be registered");

    const server = await startServer({ port: 0 });
    const base = `http://127.0.0.1:${server.port}`;
    try {
      // 1) Comment mode: screenshot is null, only pin crop is attached
      const commentSubmit = await fetch(`${base}/.lr/bridge`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: base },
        body: JSON.stringify({
          type: "annotations.submit",
          payload: {
            pageUrl: "http://127.0.0.1:3000/test",
            pageTitle: "Comment Page",
            screenshot: null,
            annotations: [
              {
                id: "send-comment-1",
                kind: "comment",
                tag: "section",
                selector: "section.pricing",
                comment: "Align pricing cards",
                shot: TINY_PNG_DATA_URL,
              },
            ],
          },
        }),
      });
      assert.equal(commentSubmit.status, 200);

      const commentRes = await cmd.handler({
        agent: {
          id: "sess-cmd-comment",
          followup(msg) {
            followups.push(msg);
          },
        },
        rawInput: "Please prioritize mobile",
      });
      assert.equal(commentRes.kind, "success");
      assert.equal(followups.length, 1);
      const commentMsg = followups[0];
      assert.equal(findNonJsonSerializablePath(commentMsg), null);
      assert.equal(commentMsg.source.screenshotPath, "");
      assert.match(commentMsg.source.pins[0].screenshotPath, /^[0-9]+-[a-f0-9]+\.png$/);
      const commentImageParts = commentMsg.content.filter((c) => c.type === "image");
      assert.equal(commentImageParts.length, 1);
      assert.equal(commentImageParts[0].attachment.name, "live-review-pin-1.png");

      // 2) Draw mode: full viewport sketch screenshot is sent and deduplicated cleanly
      const drawSubmit = await fetch(`${base}/.lr/bridge`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: base },
        body: JSON.stringify({
          type: "annotations.submit",
          payload: {
            pageUrl: "http://127.0.0.1:3000/test",
            pageTitle: "Draw Page",
            screenshot: TINY_JPEG_DATA_URL,
            annotations: [
              {
                id: "send-draw-1",
                kind: "draw",
                tag: "canvas",
                selector: "canvas:drawing",
                comment: "Move CTA left",
                shot: TINY_JPEG_DATA_URL,
              },
            ],
          },
        }),
      });
      assert.equal(drawSubmit.status, 200);

      const drawRes = await cmd.handler({
        agent: {
          id: "sess-cmd-draw",
          followup(msg) {
            followups.push(msg);
          },
        },
        rawInput: "",
      });
      assert.equal(drawRes.kind, "success");
      assert.equal(followups.length, 2);
      const drawMsg = followups[1];
      assert.equal(findNonJsonSerializablePath(drawMsg), null);
      assert.match(drawMsg.source.screenshotPath, /^[0-9]+-[a-f0-9]+\.jpg$/);
      assert.ok(drawMsg.content[0].text.includes("Viewport screenshot:"));
      assert.equal(drawMsg.content[0].text.includes("Screenshot (cropped around the target):"), false);
      const drawImageParts = drawMsg.content.filter((c) => c.type === "image");
      assert.equal(drawImageParts.length, 1);
      assert.equal(drawImageParts[0].attachment.name, "live-review-viewport.jpg");

      // 3) WebP screenshot: persisted with .webp, served as image/webp, and attached as image/webp
      const TINY_WEBP_DATA_URL =
        "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=";
      const webpSubmit = await fetch(`${base}/.lr/bridge`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: base },
        body: JSON.stringify({
          type: "annotations.submit",
          payload: {
            pageUrl: "http://127.0.0.1:3000/test",
            pageTitle: "WebP Page",
            screenshot: null,
            annotations: [
              {
                id: "send-webp-1",
                kind: "comment",
                tag: "button",
                selector: "button.cta",
                comment: "Verify WebP crop attachment",
                shot: TINY_WEBP_DATA_URL,
              },
            ],
          },
        }),
      });
      assert.equal(webpSubmit.status, 200);

      const webpRes = await cmd.handler({
        agent: {
          id: "sess-cmd-webp",
          followup(msg) {
            followups.push(msg);
          },
        },
        rawInput: "",
      });
      assert.equal(webpRes.kind, "success");
      const webpMsg = followups[2];
      const webpFile = webpMsg.source.pins[0].screenshotPath;
      assert.match(webpFile, /^[0-9]+-[a-f0-9]+\.webp$/);
      const webpImageParts = webpMsg.content.filter((c) => c.type === "image");
      assert.equal(webpImageParts.length, 1);
      assert.equal(webpImageParts[0].attachment.name, "live-review-pin-1.webp");
      assert.equal(webpImageParts[0].attachment.mediaType, "image/webp");
      const secretRoute = registeredRoutes.get("/api/dsh-redline.secret");
      const secretRes = typeof secretRoute?.fetch === "function" ? await secretRoute.fetch() : null;
      const secretPayload = secretRes ? await secretRes.json() : null;
      const attRes = await fetch(`${base}/.lr/attachments/${webpFile}`, {
        headers: secretPayload?.secret ? { "x-dsh-redline-secret": secretPayload.secret } : {},
      });
      assert.equal(attRes.status, 200);
      assert.equal(attRes.headers.get("content-type"), "image/webp");
      assert.equal(attRes.headers.get("cache-control"), "private, max-age=3600, immutable");
      assert.equal(attRes.headers.get("x-content-type-options"), "nosniff");
      const attBytes = new Uint8Array(await attRes.arrayBuffer());
      assert.ok(attBytes.byteLength > 0);
      assert.equal(Number(attRes.headers.get("content-length")), attBytes.byteLength);
      const attEtag = attRes.headers.get("etag");
      assert.ok(attEtag && attEtag.length > 2);

      // Conditional ETag returns 304 Not Modified without body
      const notModRes = await fetch(`${base}/.lr/attachments/${webpFile}`, {
        headers: {
          ...(secretPayload?.secret ? { "x-dsh-redline-secret": secretPayload.secret } : {}),
          "if-none-match": attEtag,
        },
      });
      assert.equal(notModRes.status, 304);
      assert.equal(notModRes.headers.get("cache-control"), "private, max-age=3600, immutable");
      assert.equal((await notModRes.arrayBuffer()).byteLength, 0);

      // HEAD returns full headers and empty body
      const headRes = await fetch(`${base}/.lr/attachments/${webpFile}`, {
        method: "HEAD",
        headers: secretPayload?.secret ? { "x-dsh-redline-secret": secretPayload.secret } : {},
      });
      assert.equal(headRes.status, 200);
      assert.equal(headRes.headers.get("content-type"), "image/webp");
      assert.equal(Number(headRes.headers.get("content-length")), attBytes.byteLength);
      assert.equal(headRes.headers.get("cache-control"), "private, max-age=3600, immutable");
      assert.equal((await headRes.arrayBuffer()).byteLength, 0);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    for (const fn of cleanups) {
      try {
        const stop = fn();
        if (typeof stop === "function") stop();
      } catch {}
    }
    resetPendingState();
  }
});

test("capture helpers compute union group rects, scrolled crop bounds, and sanitize modern CSS color functions", () => {
  const elA = { getBoundingClientRect: () => ({ left: 100, top: 200, right: 260, bottom: 260, width: 160, height: 60 }) };
  const elB = { getBoundingClientRect: () => ({ left: 220, top: 240, right: 420, bottom: 340, width: 200, height: 100 }) };
  const union = computeElementGroupRect([elA, elB]);
  assert.deepEqual(union, { left: 100, top: 200, right: 420, bottom: 340, width: 320, height: 140 });

  const bounds = computeCropBounds(
    union,
    { width: 1440, height: 900, scrollX: 0, scrollY: 500, docWidth: 1440, docHeight: 2400 },
    { padding: 72 }
  );
  assert.equal(bounds.cropX, 28);
  assert.equal(bounds.cropY, 628);
  assert.equal(bounds.cropW, 464);
  assert.equal(bounds.cropH, 284);
  assert.equal(bounds.offsetX, 72);
  assert.equal(bounds.offsetY, 72);
  assert.deepEqual(bounds.viewportRect, { x: 100, y: 200, w: 320, h: 140, padding: 72 });

  const modernCss = "background: oklch(0.65 0.21 25); color: color-mix(in oklch, oklch(0.9 0.05 240) 80%, transparent);";
  const sanitized = sanitizeCssTextForHtml2Canvas(modernCss);
  assert.equal(/\b(?:oklch|color-mix)\s*\(/i.test(sanitized), false);
});

test("overlay store normalizes host capture settings (screenshot, cropPad, captureQuality, captureTimeout)", () => {
  const patched = normalizeSettingsPatch(DEFAULT_SETTINGS, {
    screenshot: false,
    cropPad: 120,
    captureQuality: "alta",
    captureTimeout: 25,
  });
  assert.equal(patched.screenshot, false);
  assert.equal(patched.cropPad, 120);
  assert.equal(patched.captureQuality, "alta");
  assert.equal(patched.capturePreset, "crisp");
  assert.equal(patched.captureTimeout, 25);

  const clamped = normalizeSettingsPatch(DEFAULT_SETTINGS, {
    cropPad: 999,
    captureTimeout: -5,
    captureQuality: "leve",
  });
  assert.equal(clamped.cropPad, 200);
  assert.equal(clamped.captureTimeout, 0);
  assert.equal(clamped.capturePreset, "fast");
  assert.equal(settingsEqual(patched, clamped), false);
});

test("lib/client.js preserves DeepSeek Harness card & bridge contracts and gates viewport capture to Draw mode", async () => {
  const rootDir = path.dirname(fileURLToPath(import.meta.url));
  const clientSrc = await readFile(path.join(rootDir, "client.js"), "utf8");
  assert.ok(clientSrc.includes("function RedlineAnnotationsCard"), "RedlineAnnotationsCard must remain intact");
  assert.ok(clientSrc.includes("function redlineNodeDefinition"), "redlineNodeDefinition must remain intact");
  assert.ok(clientSrc.includes("function captureWebviewNativeFrame"), "native webview.capturePage bridge handler must be wired");
  assert.ok(clientSrc.includes('message?.type === "capture.viewport"'), "drainBridge must intercept capture.viewport natively");
  assert.ok(clientSrc.includes("function enrichSubmitWithNativeCapture"), "native webview capturePage enrichment must be wired");
  assert.ok(clientSrc.includes("const needsViewport = hasDrawPin &&"), "native viewport capture must only run for Draw mode");
  assert.ok(clientSrc.includes("pin.screenshotPath !== viewportName"), "RedlineAnnotationsCard must avoid duplicating draw viewport shot");
  assert.ok(clientSrc.includes("afterShotPath"), "RedlineAnnotationsCard must support afterShotPath");
  assert.ok(clientSrc.includes("payload.deferShotEnrich === true"), "optimistic submit must bypass blocking native enrichment");
  assert.ok(clientSrc.includes("notifyPendingChanged()"), "bridge submits must notify PendingCommentsCard immediately");
});

test("formatContext never renders 'Target selector: undefined' or empty 'Target: <>' for normalized pins", () => {
  const ctxWithValidPin = formatContext({
    pageUrl: "http://127.0.0.1:3000/demo",
    pageTitle: "Demo",
    pins: [
      {
        index: 1,
        kind: "comment",
        tag: "button",
        selector: "main > section > button.cta",
        comment: "Fix padding",
      },
    ],
  });
  assert.ok(ctxWithValidPin.text.includes("Target: <button>"));
  assert.ok(ctxWithValidPin.text.includes("Target selector: main > section > button.cta"));
  assert.equal(ctxWithValidPin.text.includes("Target selector: undefined"), false);

  const ctxWithMissingSelector = formatContext({
    pageUrl: "http://127.0.0.1:3000/demo",
    pageTitle: "Demo",
    pins: [
      {
        index: 2,
        kind: "style",
        tag: "",
        selector: undefined,
        comment: "Tweak margin",
      },
    ],
  });
  assert.equal(ctxWithMissingSelector.text.includes("Target selector: undefined"), false);
  assert.equal(ctxWithMissingSelector.text.includes("undefined"), false);
});

test("/.lr/bridge handles capture.viewport gracefully (HTTP 200) and still rejects unknown bridge types", async () => {
  const server = await startServer({ port: 0 });
  const base = `http://127.0.0.1:${server.port}`;
  try {
    const capRes = await fetch(`${base}/.lr/bridge`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({
        type: "capture.viewport",
        payload: {
          pageUrl: `${base}/demo`,
          rect: { x: 10, y: 10, width: 200, height: 100 },
          viewport: { width: 1280, height: 800, dpr: 1 },
          quality: 84,
          timeoutMs: 800,
        },
      }),
    });
    assert.equal(capRes.status, 200);
    const capJson = await capRes.json();
    assert.equal(capJson.ok, true);
    assert.equal(findNonJsonSerializablePath(capJson), null);

    const badRes = await fetch(`${base}/.lr/bridge`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ type: "nosuch.message", payload: {} }),
    });
    assert.equal(badRes.status, 400);
    const badJson = await badRes.json();
    assert.equal(badJson.ok, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("DeepSeek Harness client mode: sequential features (style -> submit + did-start-loading re-injection -> repro -> audit -> draw) all load cleanly", async () => {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const clientPath = path.join(rootDir, "lib", "client.js");
  const overlaySrc = await readFile(path.join(rootDir, "lib", "overlay.js"), "utf8");
  const bridgeSrc = await readFile(path.join(rootDir, "lib", "bridge.js"), "utf8");
  const chunkSources = {
    style: await readFile(path.join(rootDir, "lib", "chunks", "style.js"), "utf8"),
    repro: await readFile(path.join(rootDir, "lib", "chunks", "repro.js"), "utf8"),
    audit: await readFile(path.join(rootDir, "lib", "chunks", "audit.js"), "utf8"),
    draw: await readFile(path.join(rootDir, "lib", "chunks", "draw.js"), "utf8"),
  };

  // Simulated guest page with a live runtime + mounted #dsh-redline-host after initial boot
  const registeredMods = Object.create(null);
  const registeredChunks = new Set();
  const initialRuntime = {
    register(name, modMap) {
      if (modMap) Object.assign(registeredMods, modMap);
      registeredChunks.add(name);
    },
    hasChunk: (name) => registeredChunks.has(name),
    hasModule: (id) => Boolean(registeredMods[id]),
    req: (id) => registeredMods[id],
    loadedChunks: registeredChunks,
    locales: Object.create(null),
  };

  const guestWindow = { __LR__: {} };
  let hostMounted = false;
  const guestSandbox = {
    window: guestWindow,
    document: {
      readyState: "complete",
      getElementById(id) {
        return id === "dsh-redline-host" && hostMounted ? { id } : null;
      },
    },
    localStorage: makeLocalStorage(),
    setTimeout,
    clearTimeout,
    console: { log() {}, warn() {}, error() {}, info() {} },
  };
  guestSandbox.globalThis = guestSandbox;
  vm.createContext(guestSandbox);

  const listeners = {};
  let bundleExecutions = 0;
  class FakeWebview {}
  const webview = new FakeWebview();
  webview.dataset = { liveReviewWired: undefined };
  webview.getAttribute = (name) => (name === "src" ? "https://app.example/" : null);
  webview.getURL = () => "https://app.example/";
  webview.addEventListener = (type, handler) => {
    listeners[type] = handler;
  };
  webview.executeJavaScript = async (code) => {
    if (code.includes("window.__LR__ = Object.assign")) {
      bundleExecutions += 1;
      if (bundleExecutions === 1) {
        // First injection: execute prefix + real bridge.js, then simulate live mounted overlay + runtime
        const overlayOffset = code.indexOf("(function () {\n  \"use strict\";");
        const prefixAndBridge = overlayOffset > 0 ? code.slice(0, overlayOffset) : code;
        vm.runInContext(prefixAndBridge, guestSandbox, { filename: "initial-bridge.js" });
        guestWindow.__LR_LOADED__ = true;
        guestSandbox.__LR_RUNTIME__ = initialRuntime;
        hostMounted = true;
        return null;
      }
      // Subsequent re-injections execute the FULL real bundle (prefix + bridge.js + built overlay.js)
      vm.runInContext(code, guestSandbox, { filename: `reinject-${bundleExecutions}.js` });
      return null;
    }
    return vm.runInContext(code, guestSandbox, { filename: "guest-eval.js" });
  };

  const documentStub = {
    createElement: () => ({ style: {}, dataset: {}, setAttribute() {}, appendChild() {}, remove() {} }),
    head: { appendChild() {} },
    body: { appendChild() {} },
    documentElement: {},
    readyState: "complete",
    querySelector: () => null,
    querySelectorAll: (selector) => (typeof selector === "string" && selector.includes("webview") ? [webview] : []),
    addEventListener() {},
    removeEventListener() {},
  };

  const intervals = [];
  const { module } = loadClientModule(clientPath, {
    react: createReactStub().React,
    localStorage: makeLocalStorage(),
    document: documentStub,
    sandbox: {
      Element: FakeWebview,
      MutationObserver: class { observe() {} },
      setInterval: (fn, ms) => {
        const id = setInterval(fn, ms);
        intervals.push(id);
        return id;
      },
      clearInterval,
    },
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    fetch: async (url) => {
      const target = String(url);
      if (target.includes("/api/dsh-redline.secret")) return jsonResponse({ ok: true, secret: "s".repeat(64) });
      if (target.endsWith("/.lr/health")) return jsonResponse({ ok: true, name: "dsh-redline", port: 47477 });
      if (target.endsWith("/.lr/settings")) return jsonResponse({ ok: true, settings: { lang: "pt", screenshot: true } });
      if (target.endsWith("/.lr/overlay.js")) return new Response(overlaySrc, { status: 200, headers: { "content-type": "text/javascript" } });
      if (target.endsWith("/.lr/bridge.js")) return new Response(bridgeSrc, { status: 200, headers: { "content-type": "text/javascript" } });
      for (const [name, src] of Object.entries(chunkSources)) {
        if (target.endsWith(`/.lr/chunks/${name}.js`)) {
          return new Response(src, { status: 200, headers: { "content-type": "text/javascript" } });
        }
      }
      if (target.endsWith("/.lr/bridge")) return jsonResponse({ ok: true, count: 1 });
      return jsonResponse({ ok: true });
    },
  });

  try {
    const client = fakeClientCtx({});
    module.apply(client.ctx);
    client.resolve();
    listeners["dom-ready"]?.();
    await waitFor(() => bundleExecutions >= 1 && guestWindow.__LR_BRIDGE__?.mode === "client", 4000);

    // 1. User opens Style Workbench ("ajustar") and submits a card
    const styleRes = await guestWindow.__LR_BRIDGE__.send("chunk.load", { name: "style" });
    assert.equal(styleRes.ok, true);
    assert.equal(initialRuntime.hasChunk("style"), true);
    assert.equal(initialRuntime.hasModule("ui/style-inspector.js"), true);

    const submitRes = await guestWindow.__LR_BRIDGE__.send("annotations.submit", {
      pageUrl: "https://app.example/",
      annotations: [{ id: "pin-1", kind: "style", selector: "button.cta" }],
    });
    assert.equal(submitRes.ok, true);

    // 2. Simulate Electron subframe / html2canvas iframe firing did-start-loading -> recovery re-injection
    listeners["did-start-loading"]?.();
    await waitFor(() => bundleExecutions >= 2, 4000);
    assert.equal(
      guestSandbox.__LR_RUNTIME__,
      initialRuntime,
      "recovery re-injection must preserve the live __LR_RUNTIME__ instance"
    );

    // 3. User now opens Repro, A11y Audit, and Draw Studio sequentially — ALL must succeed
    const reproRes = await guestWindow.__LR_BRIDGE__.send("chunk.load", { name: "repro" });
    assert.equal(reproRes.ok, true);
    assert.equal(initialRuntime.hasChunk("repro"), true);
    assert.equal(initialRuntime.hasModule("core/repro-recorder.js"), true);

    const auditRes = await guestWindow.__LR_BRIDGE__.send("chunk.load", { name: "audit" });
    assert.equal(auditRes.ok, true);
    assert.equal(initialRuntime.hasChunk("audit"), true);
    assert.equal(initialRuntime.hasModule("ui/audit-drawer.js"), true);

    const drawRes = await guestWindow.__LR_BRIDGE__.send("chunk.load", { name: "draw" });
    assert.equal(drawRes.ok, true);
    assert.equal(initialRuntime.hasChunk("draw"), true);
    assert.equal(initialRuntime.hasModule("ui/draw-studio.js"), true);
  } finally {
    for (const id of intervals) clearInterval(id);
  }
});

test("startup race: PendingCommentsCard mounts before resolveApiBase finishes, receives overlay cards, and delivers to agent", async () => {
  resetPendingState();
  const rootDir = path.dirname(fileURLToPath(import.meta.url));
  const clientPath = path.join(rootDir, "client.js");
  const bridgeSrc = await readFile(path.join(rootDir, "bridge.js"), "utf8");
  const hostModuleUrl = new URL("./index.js", import.meta.url).href;

  const host = await withIsolatedHome(async (home) => {
    const mod = await import(`${hostModuleUrl}?startupRace=${Date.now()}`);
    const server = await mod.startServer({ port: await freePort() });
    const secret = readFileSync(path.join(home, ".dsh", "profiles", "desktop", "dsh-redline", "instance.secret"), "utf8").trim();
    return {
      mod,
      server,
      base: `http://127.0.0.1:${server.port}`,
      secret,
      close: () => server.close(),
    };
  });

  const intervals = [];
  let releaseHealth;
  const healthGate = new Promise((resolve) => {
    releaseHealth = resolve;
  });

  try {
    const guestWindow = {
      location: { href: "https://guest.example/dashboard", origin: "https://guest.example" },
      localStorage: makeLocalStorage(),
    };
    const guestSandbox = {
      window: guestWindow,
      globalThis: null,
      localStorage: guestWindow.localStorage,
      document: {
        readyState: "complete",
        getElementById: (id) => (id === "dsh-redline-host" ? { id } : null),
      },
      setTimeout,
      clearTimeout,
      console: { log() {}, warn() {}, error() {}, info() {} },
    };
    guestSandbox.globalThis = guestSandbox;
    vm.createContext(guestSandbox);

    class FakeWebview {}
    const webview = new FakeWebview();
    webview.dataset = { liveReviewWired: undefined };
    webview.getAttribute = (name) => (name === "src" ? "https://guest.example/dashboard" : null);
    webview.getURL = () => "https://guest.example/dashboard";
    webview.addEventListener = () => {};
    webview.executeJavaScript = async (code) => {
      if (code.includes("window.__LR__ = Object.assign")) {
        const idx = code.indexOf("(function () {\n  \"use strict\";");
        const prefixAndBridge = idx > 0 ? code.slice(0, idx) : code;
        vm.runInContext(prefixAndBridge, guestSandbox, { filename: "startup-race-bridge.js" });
        guestWindow.__LR_LOADED__ = true;
        return null;
      }
      return vm.runInContext(code, guestSandbox, { filename: "startup-race-eval.js" });
    };

    const stub = createReactStub();
    const submittedSessions = [];
    const clientApi = fakeClientCtx({
      conversation: {
        input: {
          shell(sid) {
            return {
              snapshot: { draft: "Fix the cards please" },
              actions: {
                submit() {
                  submittedSessions.push(sid);
                },
              },
            };
          },
        },
      },
    });

    const documentStub = {
      createElement: () => ({ style: {}, dataset: {}, setAttribute() {}, appendChild() {}, remove() {} }),
      head: { appendChild() {} },
      body: { appendChild() {} },
      documentElement: {},
      readyState: "complete",
      querySelector: () => null,
      querySelectorAll: (selector) => (typeof selector === "string" && selector.includes("webview") ? [webview] : []),
      addEventListener() {},
      removeEventListener() {},
    };

    const { module } = loadClientModule(clientPath, {
      react: stub.React,
      localStorage: makeLocalStorage(),
      document: documentStub,
      sandbox: {
        Element: FakeWebview,
        MutationObserver: class { observe() {} },
        setInterval: (fn, ms) => {
          const id = setInterval(fn, ms);
          intervals.push(id);
          return id;
        },
        clearInterval,
      },
      console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
      fetch: async (url, options) => {
        const target = String(url);
        if (target === "/api/dsh-redline.secret") {
          return jsonResponse({ ok: true, secret: host.secret });
        }
        if (target.endsWith("/.lr/health")) {
          await healthGate;
          if (target === "http://127.0.0.1:47477/.lr/health") {
            return jsonResponse({ ok: true, name: "dsh-redline", port: 47477 });
          }
          return jsonResponse({ ok: false }, 404);
        }
        if (target.endsWith("/.lr/overlay.js")) {
          return new Response("/* overlay stub */", { status: 200, headers: { "content-type": "text/javascript" } });
        }
        if (target.endsWith("/.lr/bridge.js")) {
          return new Response(bridgeSrc, { status: 200, headers: { "content-type": "text/javascript" } });
        }
        const hostUrl = /^http:\/\/127\.0\.0\.1:\d+\//.test(target)
          ? target.replace(/^http:\/\/127\.0\.0\.1:\d+/, host.base)
          : `${host.base}${target}`;
        return await fetch(hostUrl, options);
      },
    });

    module.apply(clientApi.ctx);
    clientApi.resolve();
    await flush(2);

    // Mount PendingCommentsCard BEFORE resolveApiBase() completes (simulates real DSH startup race)
    const dockSlot = clientApi.slots.find((slot) => slot.spec.id === "dsh-redline" && slot.spec.name === "conversation.input.dock");
    assert.ok(dockSlot, "PendingCommentsCard must register in conversation.input.dock");
    const renderDock = () => renderOnce(stub, dockSlot.component, { sessionId: "sess-startup" });
    const initialRender = renderDock();
    for (const effect of initialRender.effects) effect();
    assert.equal(initialRender.tree, null, "dock starts hidden with 0 pins");

    // Now unblock resolveApiBase() — startup view ping must replay and webview must inject
    releaseHealth();
    await waitFor(() => guestWindow.__LR_BRIDGE__?.mode === "client", 4000);

    // Submit a card from the overlay via the client-mode bridge
    const submitRes = await guestWindow.__LR_BRIDGE__.send("annotations.submit", {
      pageUrl: "https://guest.example/dashboard",
      pageTitle: "Dashboard",
      annotations: [
        { id: "card-1", kind: "comment", tag: "button", selector: "#buy-now", comment: "Increase button padding" },
      ],
    });
    assert.equal(submitRes.ok, true, "overlay annotations.submit must succeed");

    // PendingCommentsCard must render the composer card immediately (not stay null!)
    await waitFor(() => findByClass(renderDock().tree, "lr-summary").length === 1, 4000);
    const liveTree = renderDock().tree;
    const sendBtn = findByClass(liveTree, "lr-send")[0];
    assert.ok(sendBtn, "composer dock card must expose Send button");

    // Clicking Send triggers deliverPending -> submits the composer shell for sess-startup
    await sendBtn.props.onClick();
    assert.deepEqual(submittedSessions, ["sess-startup"], "deliverPending must submit to the active composer session");

    // Host attachPending attaches the pending card snapshot to the agent turn
    const entered = await host.mod.attachPending(
      { id: "sess-startup" },
      undefined,
      [{ id: "msg-1", source: { kind: "user", rpcId: "rpc-1" } }],
      async () => ({ kind: "enter", messages: [{ id: "msg-1", role: "user", content: [{ type: "text", text: "Fix the cards please" }] }] })
    );
    assert.equal(entered.kind, "enter");
    assert.equal(entered.messages.length, 2, "attachPending must append the Redline snapshot message for the agent");
    assert.equal(entered.messages[1].source.kind, "dsh-redline");
    assert.equal(entered.messages[1].source.pins.length, 1);
    assert.equal(entered.messages[1].source.pins[0].comment, "Increase button padding");
  } finally {
    for (const id of intervals) clearInterval(id);
    host.close();
  }
});

test("preloaded cross-origin direct bridge upgrades to client mode inside DSH webview and forwards cards to host", async () => {
  const rootDir = path.dirname(fileURLToPath(import.meta.url));
  const clientPath = path.join(rootDir, "client.js");
  const bridgeSrc = await readFile(path.join(rootDir, "bridge.js"), "utf8");

  let directFetchCalls = 0;
  const hostBridgeCalls = [];

  const guestWindow = {
    location: { href: "http://localhost:3000/", origin: "http://localhost:3000" },
    localStorage: makeLocalStorage(),
    __LR__: { apiBase: "" },
  };
  const guestSandbox = {
    window: guestWindow,
    globalThis: null,
    localStorage: guestWindow.localStorage,
    fetch: async () => {
      directFetchCalls += 1;
      return jsonResponse({ ok: true });
    },
    document: {
      readyState: "complete",
      getElementById: (id) => (id === "dsh-redline-host" ? { id } : null),
    },
    setTimeout,
    clearTimeout,
    console: { log() {}, warn() {}, error() {}, info() {} },
  };
  guestSandbox.globalThis = guestSandbox;
  vm.createContext(guestSandbox);

  // Page preloaded its own bridge.js in "direct" mode pointing at http://localhost:3000
  vm.runInContext(bridgeSrc, guestSandbox, { filename: "preloaded-direct-bridge.js" });
  assert.equal(guestWindow.__LR_BRIDGE__.mode, "direct");
  assert.equal(guestWindow.__LR_BRIDGE_DRAIN__, undefined);

  class FakeWebview {}
  const webview = new FakeWebview();
  webview.dataset = { liveReviewWired: undefined };
  webview.getAttribute = (name) => (name === "src" ? "http://localhost:3000/" : null);
  webview.getURL = () => "http://localhost:3000/";
  webview.addEventListener = () => {};
  webview.executeJavaScript = async (code) => {
    if (code.includes("window.__LR__ = Object.assign")) {
      const idx = code.indexOf("(function () {\n  \"use strict\";");
      const prefixAndBridge = idx > 0 ? code.slice(0, idx) : code;
      vm.runInContext(prefixAndBridge, guestSandbox, { filename: "upgrade-bridge.js" });
      guestWindow.__LR_LOADED__ = true;
      return null;
    }
    return vm.runInContext(code, guestSandbox, { filename: "upgrade-eval.js" });
  };

  const intervals = [];
  const { module } = loadClientModule(clientPath, {
    react: createReactStub().React,
    localStorage: makeLocalStorage(),
    document: {
      createElement: () => ({ style: {}, dataset: {}, setAttribute() {}, appendChild() {}, remove() {} }),
      head: { appendChild() {} },
      body: { appendChild() {} },
      documentElement: {},
      readyState: "complete",
      querySelector: () => null,
      querySelectorAll: (selector) => (typeof selector === "string" && selector.includes("webview") ? [webview] : []),
      addEventListener() {},
      removeEventListener() {},
    },
    sandbox: {
      Element: FakeWebview,
      MutationObserver: class { observe() {} },
      setInterval: (fn, ms) => {
        const id = setInterval(fn, ms);
        intervals.push(id);
        return id;
      },
      clearInterval,
    },
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    fetch: async (url, options) => {
      const target = String(url);
      if (target === "/api/dsh-redline.secret") return jsonResponse({ ok: true, secret: "s".repeat(64) });
      if (target.endsWith("/.lr/health")) return jsonResponse({ ok: true, name: "dsh-redline", port: 47477 });
      if (target.endsWith("/.lr/settings")) return jsonResponse({ ok: true, settings: { lang: "pt", screenshot: true } });
      if (target.endsWith("/.lr/overlay.js")) return new Response("/* overlay stub */", { status: 200, headers: { "content-type": "text/javascript" } });
      if (target.endsWith("/.lr/bridge.js")) return new Response(bridgeSrc, { status: 200, headers: { "content-type": "text/javascript" } });
      if (target.endsWith("/.lr/bridge")) {
        hostBridgeCalls.push(JSON.parse(String(options?.body ?? "{}")));
        return jsonResponse({ ok: true, count: 1 });
      }
      return jsonResponse({ ok: true });
    },
  });

  try {
    const clientApi = fakeClientCtx({});
    module.apply(clientApi.ctx);
    clientApi.resolve();
    await waitFor(() => guestWindow.__LR_BRIDGE__.mode === "client" && typeof guestWindow.__LR_BRIDGE_DRAIN__ === "function", 4000);

    const res = await guestWindow.__LR_BRIDGE__.send("annotations.submit", {
      pageUrl: "http://localhost:3000/",
      annotations: [{ id: "upgrade-1", kind: "comment", selector: "h1", comment: "Route via DSH bridge" }],
    });
    assert.equal(res.ok, true);
    assert.equal(directFetchCalls, 0, "upgraded bridge must NOT post to localhost:3000 direct fetch");
    assert.equal(hostBridgeCalls.length, 1, "upgraded bridge must deliver annotations.submit to DSH host");
    assert.equal(hostBridgeCalls[0].type, "annotations.submit");
  } finally {
    for (const id of intervals) clearInterval(id);
  }
});

test("GET /.lr/pending adopts unowned globalPending for active session without leaking across sessions", async () => {
  const hostModuleUrl = new URL("./index.js", import.meta.url).href;
  const host = await withIsolatedHome(async (home) => {
    const mod = await import(`${hostModuleUrl}?adopt=${Date.now()}`);
    const server = await mod.startServer({ port: await freePort() });
    const secret = readFileSync(path.join(home, ".dsh", "profiles", "desktop", "dsh-redline", "instance.secret"), "utf8").trim();
    return {
      mod,
      server,
      base: `http://127.0.0.1:${server.port}`,
      secret,
      close: () => server.close(),
    };
  });

  try {
    const auth = { "x-dsh-redline-secret": host.secret, "content-type": "application/json" };
    // Submit before any view ping -> stored in unowned globalPending
    const submitRes = await fetch(`${host.base}/.lr/bridge`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({
        type: "annotations.submit",
        payload: {
          pageUrl: "https://app.example/",
          pageTitle: "App",
          annotations: [{ id: "g-1", tag: "button", selector: ".cta", comment: "Align icon" }],
        },
      }),
    });
    assert.equal(submitRes.status, 200);
    assert.notEqual(host.mod.globalPending.context, null);

    // Session alpha polls /.lr/pending?sessionId=sess-alpha -> adopts globalPending
    const alphaPending = await (await fetch(`${host.base}/.lr/pending?sessionId=sess-alpha`, { headers: auth })).json();
    assert.equal(alphaPending.ok, true);
    assert.equal(alphaPending.count, 1);
    assert.equal(alphaPending.pins[0].id, "g-1");
    assert.equal(host.mod.globalPending.context, null, "globalPending must be moved to sess-alpha");

    // Session beta polls -> must NOT see or steal sess-alpha's pending pins
    const betaPending = await (await fetch(`${host.base}/.lr/pending?sessionId=sess-beta`, { headers: auth })).json();
    assert.equal(betaPending.ok, true);
    assert.equal(betaPending.count, 0);

    // Deliver for sess-alpha preserves sessionId and reports hasPending: true
    const deliverRes = await (await fetch(`${host.base}/.lr/deliver`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ sessionId: "sess-alpha" }),
    })).json();
    assert.equal(deliverRes.ok, true);
    assert.equal(deliverRes.hasPending, true);
    assert.equal(deliverRes.sessionId, "sess-alpha");
  } finally {
    host.close();
  }
});

test("DSH client pre-warms chunk sources, executes batch chunk.load in one executeJavaScript call, and delivers cards", async () => {
  const rootDir = path.dirname(fileURLToPath(import.meta.url));
  const clientPath = path.join(rootDir, "client.js");
  const bridgeSrc = await readFile(path.join(rootDir, "bridge.js"), "utf8");

  const fetchedChunks = [];
  const hostBridgeCalls = [];
  const chunkExecBatches = [];
  const loadedChunks = new Set();

  const guestWindow = {
    location: { href: "https://preview.example/", origin: "https://preview.example" },
    localStorage: makeLocalStorage(),
  };
  const guestSandbox = {
    window: guestWindow,
    globalThis: null,
    localStorage: guestWindow.localStorage,
    __LR_RUNTIME__: {
      register(name) {
        loadedChunks.add(name);
      },
      hasChunk(name) {
        return loadedChunks.has(name);
      },
    },
    document: {
      readyState: "complete",
      getElementById: (id) => (id === "dsh-redline-host" ? { id } : null),
    },
    setTimeout,
    clearTimeout,
    console: { log() {}, warn() {}, error() {}, info() {} },
  };
  guestSandbox.globalThis = guestSandbox;
  vm.createContext(guestSandbox);

  class FakeWebview {}
  const webview = new FakeWebview();
  webview.dataset = { liveReviewWired: undefined };
  webview.getAttribute = (name) => (name === "src" ? "https://preview.example/" : null);
  webview.getURL = () => "https://preview.example/";
  webview.addEventListener = () => {};
  webview.executeJavaScript = async (code) => {
    if (code.includes("window.__LR__ = Object.assign")) {
      const idx = code.indexOf("/* overlay stub */");
      const prefixAndBridge = idx > 0 ? code.slice(0, idx) : code;
      vm.runInContext(prefixAndBridge, guestSandbox, { filename: "batch-inject.js" });
      guestWindow.__LR_LOADED__ = true;
      return null;
    }
    if (code.includes("__LR_RUNTIME__.register(")) {
      chunkExecBatches.push(code);
    }
    return vm.runInContext(code, guestSandbox, { filename: "batch-eval.js" });
  };

  const intervals = [];
  const { module } = loadClientModule(clientPath, {
    react: createReactStub().React,
    localStorage: makeLocalStorage(),
    document: {
      createElement: () => ({ style: {}, dataset: {}, setAttribute() {}, appendChild() {}, remove() {} }),
      head: { appendChild() {} },
      body: { appendChild() {} },
      documentElement: {},
      readyState: "complete",
      querySelector: () => null,
      querySelectorAll: (selector) => (typeof selector === "string" && selector.includes("webview") ? [webview] : []),
      addEventListener() {},
      removeEventListener() {},
    },
    sandbox: {
      Element: FakeWebview,
      MutationObserver: class { observe() {} },
      setInterval: (fn, ms) => {
        const id = setInterval(fn, ms);
        intervals.push(id);
        return id;
      },
      clearInterval,
    },
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    fetch: async (url, options) => {
      const target = String(url);
      if (target === "/api/dsh-redline.secret") return jsonResponse({ ok: true, secret: "s".repeat(64) });
      if (target.endsWith("/.lr/health")) return jsonResponse({ ok: true, name: "dsh-redline", port: 47477 });
      if (target.endsWith("/.lr/settings")) return jsonResponse({ ok: true, settings: { lang: "en", screenshot: true } });
      if (target.endsWith("/.lr/overlay.js")) return new Response("/* overlay stub */", { status: 200 });
      if (target.endsWith("/.lr/bridge.js")) return new Response(bridgeSrc, { status: 200 });
      const chunkMatch = target.match(/\/\.lr\/chunks\/([a-z0-9-]+)\.js$/);
      if (chunkMatch) {
        const name = chunkMatch[1];
        fetchedChunks.push(name);
        return new Response(`globalThis.__LR_RUNTIME__.register(${JSON.stringify(name)});`, { status: 200 });
      }
      if (target.endsWith("/.lr/bridge")) {
        hostBridgeCalls.push(JSON.parse(String(options?.body ?? "{}")));
        return jsonResponse({ ok: true, count: 1 });
      }
      return jsonResponse({ ok: true });
    },
  });

  try {
    const clientApi = fakeClientCtx({});
    module.apply(clientApi.ctx);
    clientApi.resolve();
    await waitFor(() => typeof guestWindow.__LR_BRIDGE_DRAIN__ === "function", 4000);

    // Wait briefly for post-inject host source warming
    await waitFor(() => fetchedChunks.includes("audit") && fetchedChunks.includes("reference"), 2000);

    const batchRes = await guestWindow.__LR_BRIDGE__.send("chunk.load", {
      names: ["audit", "reference", "style", "repro", "draw", "diff"],
    });
    assert.equal(batchRes.ok, true);
    assert.deepEqual(Array.from(batchRes.names), ["audit", "reference", "style", "repro", "draw", "diff"]);
    assert.equal(chunkExecBatches.length, 1, "all 6 chunks must execute in a single executeJavaScript IPC");
    for (const name of ["audit", "reference", "style", "repro", "draw", "diff"]) {
      assert.equal(loadedChunks.has(name), true, `chunk "${name}" must be registered`);
    }

    // Verify card submission still flows cleanly right after batch chunk loading
    const submitRes = await guestWindow.__LR_BRIDGE__.send("annotations.submit", {
      pageUrl: "https://preview.example/",
      annotations: [{ id: "fast-card-1", kind: "comment", selector: "button.cta", comment: "Fast card after warm" }],
    });
    assert.equal(submitRes.ok, true);
    assert.equal(hostBridgeCalls.length, 1);
    assert.equal(hostBridgeCalls[0].type, "annotations.submit");
  } finally {
    for (const id of intervals) clearInterval(id);
  }
});

test("client bridge pump uses the cached guest URL instead of a synchronous getURL() per tick", async () => {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const clientPath = path.join(rootDir, "lib", "client.js");
  const overlaySrc = await readFile(path.join(rootDir, "lib", "overlay.js"), "utf8");
  const bridgeSrc = await readFile(path.join(rootDir, "lib", "bridge.js"), "utf8");
  let urlCalls = 0;
  let pageUrl = "https://review.example/page";
  const listeners = {};
  class FakeWebview {}
  const webview = new FakeWebview();
  webview.dataset = { liveReviewWired: undefined };
  webview.getAttribute = (name) => (name === "src" ? "about:blank#lease-1" : null);
  webview.getURL = () => { urlCalls += 1; return pageUrl; };
  webview.addEventListener = (type, handler) => { listeners[type] = handler; };
  const executed = [];
  webview.executeJavaScript = async (code) => {
    executed.push(code);
    if (code.includes("lrMountState")) return "present";
    if (code.includes("__LR_BRIDGE_DRAIN__")) return "[]";
    return undefined;
  };
  const documentStub = {
    createElement: () => ({ style: {}, dataset: {}, setAttribute() {}, appendChild() {}, remove() {} }),
    head: { appendChild() {} },
    body: { appendChild() {} },
    documentElement: {},
    readyState: "complete",
    querySelector: () => null,
    querySelectorAll: (selector) => (typeof selector === "string" && selector.includes("webview") ? [webview] : []),
    addEventListener() {},
    removeEventListener() {}
  };
  const intervals = [];
  const timeouts = new Set();
  const trackTimeout = (fn, ms, ...args) => {
    const id = setTimeout(() => {
      timeouts.delete(id);
      fn(...args);
    }, ms);
    timeouts.add(id);
    return id;
  };
  const untrackTimeout = (id) => {
    timeouts.delete(id);
    clearTimeout(id);
  };
  const observers = [];
  const { module } = loadClientModule(clientPath, {
    react: createReactStub().React,
    localStorage: makeLocalStorage(),
    document: documentStub,
    setTimeout: trackTimeout,
    clearTimeout: untrackTimeout,
    sandbox: {
      Element: FakeWebview,
      MutationObserver: class {
        constructor(callback) { this.callback = callback; observers.push(this); }
        observe() {}
      },
      setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
      clearInterval() {},
      setTimeout: trackTimeout,
      clearTimeout: untrackTimeout
    },
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    fetch: async (url) => {
      const target = String(url);
      if (target.includes("/api/dsh-redline.secret")) return jsonResponse({ ok: true, secret: "a".repeat(64) });
      if (target.endsWith("/.lr/health")) return jsonResponse({ ok: true, name: "dsh-redline", port: 47477 });
      if (target.endsWith("/.lr/overlay.js")) return new Response(overlaySrc, { status: 200, headers: { "content-type": "text/javascript" } });
      if (target.endsWith("/.lr/bridge.js")) return new Response(bridgeSrc, { status: 200, headers: { "content-type": "text/javascript" } });
      return jsonResponse({});
    }
  });
  try {
    const client = fakeClientCtx({});
    module.apply(client.ctx);
    client.resolve();
    assert.equal(await waitFor(() => urlCalls >= 1, 2000), true, "initial wireWebview must read getURL()");
    assert.equal(await waitFor(() => executed.some((code) => code.includes("window.__LR__ = Object.assign")), 4000), true, "overlay must be injected");
    assert.equal(intervals.filter((interval) => interval.ms === 28).length, 0, "bridge pump must use adaptive setTimeout instead of a fixed 28ms setInterval");
    assert.equal(await waitFor(() => executed.filter((code) => code.includes("__LR_BRIDGE_DRAIN__")).length >= 3, 2000), true, "adaptive bridge pump must run drain ticks");
    const before = urlCalls;
    const drainsBefore = executed.filter((code) => code.includes("__LR_BRIDGE_DRAIN__")).length;
    assert.equal(await waitFor(() => executed.filter((code) => code.includes("__LR_BRIDGE_DRAIN__")).length >= drainsBefore + 3, 2000), true, "adaptive pump must continue draining");
    assert.equal(urlCalls, before, "bridge pump ticks must not call webview.getURL()");

    for (const observer of observers) observer.callback();
    assert.equal(urlCalls, before, "repeated MutationObserver scans must not re-call webview.getURL() on wired webviews");

    pageUrl = "https://review.example/next";
    listeners["did-navigate"]?.();
    assert.equal(urlCalls, before + 1, "did-navigate must refresh the cached guest URL once");
    const afterNavigate = urlCalls;
    await new Promise((resolve) => setTimeout(resolve, 180));
    assert.equal(urlCalls, afterNavigate, "subsequent pump ticks must still use the cached URL");

    pageUrl = "https://review.example/next#section";
    listeners["did-navigate-in-page"]?.();
    assert.equal(urlCalls, afterNavigate + 1, "did-navigate-in-page must refresh the cached guest URL once");
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(urlCalls, afterNavigate + 1, "scheduled work after navigation must use the cache, not getURL() again");
  } finally {
    for (const id of timeouts) clearTimeout(id);
  }
});

test("cached guest URL handles pre-dom-ready getURL() throws, event.url, subframe navigations, and blank resets", async () => {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const clientPath = path.join(rootDir, "lib", "client.js");
  const overlaySrc = await readFile(path.join(rootDir, "lib", "overlay.js"), "utf8");
  const bridgeSrc = await readFile(path.join(rootDir, "lib", "bridge.js"), "utf8");
  let urlCalls = 0;
  let domReady = false;
  let pageUrl = "";
  let srcAttr = "about:blank#lease-1";
  const listeners = {};
  class FakeWebview {}
  const webview = new FakeWebview();
  webview.dataset = { liveReviewWired: undefined };
  webview.getAttribute = (name) => (name === "src" ? srcAttr : null);
  webview.getURL = () => {
    urlCalls += 1;
    if (!domReady) throw new Error("The WebView must be attached to the DOM and the dom-ready event emitted before this method can be called.");
    return pageUrl;
  };
  webview.addEventListener = (type, handler) => { listeners[type] = handler; };
  const executed = [];
  webview.executeJavaScript = async (code) => {
    executed.push(code);
    if (code.includes("lrMountState")) return "present";
    if (code.includes("__LR_BRIDGE_DRAIN__")) return "[]";
    return undefined;
  };
  const documentStub = {
    createElement: () => ({ style: {}, dataset: {}, setAttribute() {}, appendChild() {}, remove() {} }),
    head: { appendChild() {} },
    body: { appendChild() {} },
    documentElement: {},
    readyState: "complete",
    querySelector: () => null,
    querySelectorAll: (selector) => (selector === "webview" ? [webview] : []),
    addEventListener() {},
    removeEventListener() {}
  };
  const intervals = [];
  const timeouts = new Set();
  const trackTimeout = (fn, ms, ...args) => {
    const id = setTimeout(() => {
      timeouts.delete(id);
      fn(...args);
    }, ms);
    timeouts.add(id);
    return id;
  };
  const untrackTimeout = (id) => {
    timeouts.delete(id);
    clearTimeout(id);
  };
  const { module } = loadClientModule(clientPath, {
    react: createReactStub().React,
    localStorage: makeLocalStorage(),
    document: documentStub,
    setTimeout: trackTimeout,
    clearTimeout: untrackTimeout,
    sandbox: {
      Element: FakeWebview,
      MutationObserver: class { observe() {} },
      setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
      clearInterval() {},
      setTimeout: trackTimeout,
      clearTimeout: untrackTimeout
    },
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    fetch: async (url) => {
      const target = String(url);
      if (target.includes("/api/dsh-redline.secret")) return jsonResponse({ ok: true, secret: "a".repeat(64) });
      if (target.endsWith("/.lr/health")) return jsonResponse({ ok: true, name: "dsh-redline", port: 47477 });
      if (target.endsWith("/.lr/overlay.js")) return new Response(overlaySrc, { status: 200, headers: { "content-type": "text/javascript" } });
      if (target.endsWith("/.lr/bridge.js")) return new Response(bridgeSrc, { status: 200, headers: { "content-type": "text/javascript" } });
      return jsonResponse({});
    }
  });
  try {
    const client = fakeClientCtx({});
    module.apply(client.ctx);
    client.resolve();
    assert.equal(await waitFor(() => urlCalls >= 1, 2000), true, "initial wireWebview must attempt getURL()");
    assert.equal(intervals.filter((interval) => interval.ms === 28).length, 0, "bridge pump must not install a fixed 28ms setInterval");

    const preReadyCalls = urlCalls;
    await new Promise((resolve) => setTimeout(resolve, 140));
    assert.equal(urlCalls, preReadyCalls, "pump ticks before dom-ready must not retry throwing getURL()");
    assert.equal(executed.length, 0, "must not inject while cached URL is about:blank#lease-1");

    domReady = true;
    pageUrl = "https://review.example/dom-ready-only";
    listeners["dom-ready"]?.();
    assert.equal(urlCalls, preReadyCalls + 1, "dom-ready must refresh cached URL once via getURL()");
    assert.equal(await waitFor(() => executed.some((code) => code.includes("window.__LR__ = Object.assign")), 4000), true, "dom-ready recovery must inject overlay");
    await flush();

    const afterDomReady = urlCalls;
    pageUrl = "https://review.example/app";
    listeners["did-navigate"]?.({ url: pageUrl });
    assert.equal(urlCalls, afterDomReady, "did-navigate with event.url must update cache without sync getURL()");
    const injectCountBeforeNav = executed.filter((code) => code.includes("window.__LR__ = Object.assign")).length;
    assert.equal(await waitFor(() => executed.filter((code) => code.includes("window.__LR__ = Object.assign")).length > injectCountBeforeNav, 4000), true, "did-navigate must re-inject overlay");
    await flush();

    const beforeSubframe = urlCalls;
    const drainBeforeSubframe = executed.filter((code) => code.includes("__LR_BRIDGE_DRAIN__")).length;
    listeners["did-navigate-in-page"]?.({ url: "about:blank", isMainFrame: false });
    await flush();
    assert.equal(urlCalls, beforeSubframe, "subframe did-navigate-in-page must not call getURL()");
    assert.equal(
      await waitFor(() => executed.filter((code) => code.includes("__LR_BRIDGE_DRAIN__")).length > drainBeforeSubframe, 1500),
      true,
      "subframe about:blank must not overwrite main-frame cached URL"
    );

    listeners["did-navigate"]?.({ url: "about:blank" });
    await flush();
    assert.equal(urlCalls, beforeSubframe, "did-navigate to about:blank with event.url must not call getURL()");
    const execCountBlank = executed.length;
    await new Promise((resolve) => setTimeout(resolve, 160));
    assert.equal(executed.length, execCountBlank, "pump must skip webviews after navigating back to about:blank");

    listeners["did-navigate"]?.({ url: "https://review.example/again" });
    assert.equal(await waitFor(() => executed.length > execCountBlank, 4000), true, "navigating back to real page must resume injection");
    await flush();
    srcAttr = "";
    pageUrl = "";
    listeners["dom-ready"]?.();
    await flush();
    assert.equal(urlCalls, beforeSubframe + 1, "dom-ready without event.url refreshes once via getURL()");
    const execCountEmpty = executed.length;
    await new Promise((resolve) => setTimeout(resolve, 160));
    assert.equal(urlCalls, beforeSubframe + 1, "empty-string cache hit must still avoid pump getURL() IPC");
    assert.equal(executed.length, execCountEmpty, "empty getURL() must clear stale page URL so pump skips injection");
  } finally {
    for (const id of timeouts) clearTimeout(id);
  }
});

test("incremental pin media delta sync reuses host attachments by mediaId, strips transport IDs, and recovers after cache eviction", async () => {
  resetPendingState();
  clearMediaSyncCache();
  const server = await startServer({ port: 0 });
  const base = `http://127.0.0.1:${server.port}`;
  const TINY_WEBP_A =
    "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=";
  const TINY_WEBP_B =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const TINY_VIDEO =
    "data:video/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwH/////////";
  const sync = createMediaSyncState();

  try {
    const rawSubmit1 = {
      pageUrl: "http://127.0.0.1:3000/delta",
      pageTitle: "Delta Sync Page",
      screenshot: TINY_JPEG_DATA_URL,
      annotations: [
        {
          id: "delta-pin-1",
          index: 1,
          kind: "comment",
          tag: "button",
          selector: "button.save",
          comment: "Original comment",
          resolved: false,
          shot: TINY_WEBP_A,
          afterShot: TINY_PNG_DATA_URL,
          pastedShot: TINY_WEBP_B,
          repro: {
            id: "rep-delta-1",
            durationMs: 3200,
            captureMode: "trace+clip",
            events: [{ tMs: 100, kind: "click", selector: "button.save" }],
            summary: { durationMs: 3200, totalEvents: 1, interactions: 1, consoleErrors: 0, failedRequests: 0, mutations: 0, anomalies: [] },
            clip: { mimeType: "video/webm", durationMs: 3200, sizeBytes: 48, dataUrl: TINY_VIDEO },
          },
        },
      ],
    };

    const enc1 = sync.encodePayload(rawSubmit1);
    const res1 = await fetch(`${base}/.lr/bridge`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ type: "annotations.submit", payload: enc1.payload }),
    });
    assert.equal(res1.status, 200);
    const body1 = await res1.json();
    assert.equal(body1.ok, true);
    assert.equal(typeof body1.mediaEpoch, "string");
    assert.ok(body1.mediaEpoch.length >= 8);
    assert.equal(body1.ackMediaIds.length, 5, "host must acknowledge all 5 uploaded media IDs");
    assert.equal(body1.missingMediaIds, undefined);

    const snap1 = globalPending.snapshot;
    assert.ok(snap1.screenshotPath, "viewport screenshot saved");
    const snap1Pin = snap1.pins[0];
    assert.ok(snap1Pin.screenshotPath, "pin crop saved");
    assert.ok(snap1Pin.afterShotPath, "afterShot saved");
    assert.ok(snap1Pin.pastedShotPath, "pastedShot saved");
    assert.ok(snap1Pin.repro?.clip?.clipPath, "repro clip saved");
    assert.equal("shotId" in snap1Pin, false, "transport shotId must be stripped from stored pin");
    assert.equal("afterShotId" in snap1Pin, false);
    assert.equal("pastedShotId" in snap1Pin, false);
    assert.equal("clipId" in snap1Pin.repro.clip, false);

    // Reconcile on client and submit an edited pin (delta only — zero base64 blobs!)
    const rec1 = sync.reconcileResponse(body1);
    assert.equal(rec1.needsRetry, false);

    const rawSubmit2 = {
      ...rawSubmit1,
      annotations: [
        {
          ...rawSubmit1.annotations[0],
          comment: "Edited comment after toggling resolved",
          resolved: true,
        },
      ],
    };
    const enc2 = sync.encodePayload(rawSubmit2);
    assert.equal(enc2.stats.sentFull, 0);
    assert.equal(enc2.stats.sentRefs, 5);
    assert.equal("screenshot" in enc2.payload, false);
    assert.equal("shot" in enc2.payload.annotations[0], false);
    assert.equal("afterShot" in enc2.payload.annotations[0], false);
    assert.equal("pastedShot" in enc2.payload.annotations[0], false);
    assert.equal("dataUrl" in enc2.payload.annotations[0].repro.clip, false);

    const res2 = await fetch(`${base}/.lr/bridge`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ type: "annotations.submit", payload: enc2.payload }),
    });
    assert.equal(res2.status, 200);
    const body2 = await res2.json();
    assert.equal(body2.ok, true);
    assert.equal(body2.mediaEpoch, body1.mediaEpoch);
    assert.equal(body2.ackMediaIds.length, 5);
    assert.equal(body2.missingMediaIds, undefined);

    // Host must preserve the exact same on-disk attachment paths and updated metadata
    const snap2 = globalPending.snapshot;
    assert.equal(snap2.screenshotPath, snap1.screenshotPath);
    assert.equal(snap2.pins[0].comment, "Edited comment after toggling resolved");
    assert.equal(snap2.pins[0].status, "resolvido");
    assert.equal(snap2.pins[0].screenshotPath, snap1Pin.screenshotPath);
    assert.equal(snap2.pins[0].afterShotPath, snap1Pin.afterShotPath);
    assert.equal(snap2.pins[0].pastedShotPath, snap1Pin.pastedShotPath);
    assert.equal(snap2.pins[0].repro.clip.clipPath, snap1Pin.repro.clip.clipPath);

    // Simulate host cache eviction / restart: delta-only submit reports missingMediaIds
    clearMediaSyncCache();
    const res3 = await fetch(`${base}/.lr/bridge`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ type: "annotations.submit", payload: enc2.payload }),
    });
    assert.equal(res3.status, 200);
    const body3 = await res3.json();
    assert.equal(body3.ok, true);
    assert.equal(body3.missingMediaIds.length, 5, "evicted media IDs must be reported for self-healing retry");

    // Client reconciles missingMediaIds and retries once with full base64 restored
    const rec3 = sync.reconcileResponse(body3);
    assert.equal(rec3.needsRetry, true);
    const encRetry = sync.encodePayload(rawSubmit2);
    assert.equal(encRetry.stats.sentFull, 5);
    const resRetry = await fetch(`${base}/.lr/bridge`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ type: "annotations.submit", payload: encRetry.payload }),
    });
    const bodyRetry = await resRetry.json();
    assert.equal(bodyRetry.ok, true);
    assert.equal(bodyRetry.missingMediaIds, undefined);
    assert.equal(bodyRetry.ackMediaIds.length, 5);
    assert.ok(globalPending.snapshot.pins[0].screenshotPath, "recovered screenshot path after 1-shot retry");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    resetPendingState();
    clearMediaSyncCache();
  }
});

test("client.js enrichSubmitWithNativeCapture skips webview.capturePage when delta shotId/screenshotId is present", async () => {
  const clientSrc = await readFile(new URL("./client.js", import.meta.url), "utf8");
  assert.match(clientSrc, /typeof payload\.screenshotId === "string" && payload\.screenshotId !== ""/);
  assert.match(clientSrc, /typeof pin\.shotId === "string" && pin\.shotId !== ""/);
});

test("stale late annotations.submit for already-delivered draw pin never resurrects pending composer card", async () => {
  resetPendingState();
  const server = await startServer({ port: 0 });
  const base = `http://127.0.0.1:${server.port}`;

  try {
    const firstSubmit = await fetch(`${base}/.lr/bridge`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({
        type: "annotations.submit",
        payload: {
          pageUrl: "http://127.0.0.1:3000/demo",
          pageTitle: "Draw Race Test",
          screenshot: TINY_JPEG_DATA_URL,
          annotations: [
            {
              id: "pin-draw-race-1",
              kind: "draw",
              tag: "canvas",
              selector: "canvas:drawing",
              comment: "Move CTA button",
              shot: TINY_JPEG_DATA_URL,
            },
          ],
        },
      }),
    });
    assert.equal(firstSubmit.status, 200);
    const firstJson = await firstSubmit.json();
    assert.equal(firstJson.ok, true);
    assert.equal(firstJson.count, 1);

    const userMsg = { id: "u-race", role: "user", source: { kind: "user", rpcId: "rpc-race" }, content: [{ type: "text", text: "Apply sketch" }] };
    const entered = await attachPending({ id: "sess-race" }, undefined, [userMsg], async () => ({
      kind: "enter",
      messages: [userMsg],
    }));
    assert.equal(entered.messages.length, 2);
    assert.equal(pendingBySession.size, 0);
    assert.equal(globalPending.context, null);

    const staleSubmit = await fetch(`${base}/.lr/bridge`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({
        type: "annotations.submit",
        payload: {
          pageUrl: "http://127.0.0.1:3000/demo",
          pageTitle: "Draw Race Test",
          screenshot: TINY_PNG_DATA_URL,
          annotations: [
            {
              id: "pin-draw-race-1",
              kind: "draw",
              tag: "canvas",
              selector: "canvas:drawing",
              comment: "Move CTA button",
              shot: TINY_PNG_DATA_URL,
            },
          ],
        },
      }),
    });
    assert.equal(staleSubmit.status, 200);
    const staleJson = await staleSubmit.json();
    assert.equal(staleJson.ok, true);
    assert.equal(staleJson.kind, "already-delivered");
    assert.equal(staleJson.count, 0);
    assert.deepEqual(staleJson.skippedDeliveredIds, ["pin-draw-race-1"]);
    assert.equal(pendingBySession.size, 0, "pendingBySession must stay empty after stale re-submit");
    assert.equal(globalPending.context, null, "globalPending must stay empty after stale re-submit");

    const freshSubmit = await fetch(`${base}/.lr/bridge`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({
        type: "annotations.submit",
        payload: {
          pageUrl: "http://127.0.0.1:3000/demo",
          pageTitle: "Draw Race Test",
          screenshot: TINY_JPEG_DATA_URL,
          annotations: [
            {
              id: "pin-draw-race-1",
              kind: "draw",
              tag: "canvas",
              selector: "canvas:drawing",
              comment: "Stale pin mixed with new pin",
              shot: TINY_JPEG_DATA_URL,
            },
            {
              id: "pin-draw-race-2",
              kind: "draw",
              tag: "canvas",
              selector: "canvas:drawing",
              comment: "Brand new sketch",
              shot: TINY_JPEG_DATA_URL,
            },
          ],
        },
      }),
    });
    assert.equal(freshSubmit.status, 200);
    const freshJson = await freshSubmit.json();
    assert.equal(freshJson.ok, true);
    assert.equal(freshJson.count, 1, "only the brand-new pin must be stored");
    assert.deepEqual(freshJson.skippedDeliveredIds, ["pin-draw-race-1"]);
    assert.equal(globalPending.snapshot.pins.length, 1);
    assert.equal(globalPending.snapshot.pins[0].id, "pin-draw-race-2");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    resetPendingState();
  }
});

test("client.js enrichSubmitWithNativeCapture composites sketchOverlay onto native webview.capturePage frame when guest capture missed", async () => {
  const rootDir = path.dirname(fileURLToPath(import.meta.url));
  const clientPath = path.join(rootDir, "client.js");
  const bridgeSrc = await readFile(path.join(rootDir, "bridge.js"), "utf8");

  const hostBridgeCalls = [];
  const drawnSources = [];
  let capturePageCalls = 0;

  const guestWindow = {
    location: { href: "https://guest.example/draw", origin: "https://guest.example" },
    localStorage: makeLocalStorage(),
  };
  const guestSandbox = {
    window: guestWindow,
    globalThis: null,
    localStorage: guestWindow.localStorage,
    document: {
      readyState: "complete",
      getElementById: (id) => (id === "dsh-redline-host" ? { id, style: {}, dataset: {} } : null),
    },
    requestAnimationFrame: (cb) => {
      queueMicrotask(() => cb(Date.now()));
      return 1;
    },
    setTimeout,
    clearTimeout,
    console: { log() {}, warn() {}, error() {}, info() {} },
  };
  guestSandbox.globalThis = guestSandbox;
  vm.createContext(guestSandbox);

  class FakeWebview {}
  const webview = new FakeWebview();
  webview.dataset = { liveReviewWired: undefined };
  webview.getAttribute = (name) => (name === "src" ? "https://guest.example/draw" : null);
  webview.getURL = () => "https://guest.example/draw";
  webview.addEventListener = () => {};
  webview.capturePage = async () => {
    capturePageCalls += 1;
    return {
      isEmpty: () => false,
      toDataURL: () => TINY_JPEG_DATA_URL,
    };
  };
  webview.executeJavaScript = async (code) => {
    if (code.includes("window.__LR__ = Object.assign")) {
      const idx = code.indexOf("(function () {\n  \"use strict\";");
      const prefixAndBridge = idx > 0 ? code.slice(0, idx) : code;
      vm.runInContext(prefixAndBridge, guestSandbox, { filename: "draw-enrich-bridge.js" });
      guestWindow.__LR_LOADED__ = true;
      return null;
    }
    return vm.runInContext(code, guestSandbox, { filename: "draw-enrich-eval.js" });
  };

  class MockClientImage {
    set src(val) {
      this._src = val;
      this.naturalWidth = 1280;
      this.naturalHeight = 720;
      this.width = 1280;
      this.height = 720;
      queueMicrotask(() => this.onload?.());
    }
    get src() {
      return this._src;
    }
  }

  const intervals = [];
  const { module } = loadClientModule(clientPath, {
    react: createReactStub().React,
    localStorage: makeLocalStorage(),
    document: {
      createElement: (tag) => {
        if (tag === "canvas") {
          return {
            width: 0,
            height: 0,
            getContext: () => ({
              drawImage(img) {
                drawnSources.push(img.src);
              },
            }),
            toDataURL: () => "data:image/jpeg;base64,Q09NUE9TSVRFRF9TS0VUQ0g=",
          };
        }
        return { style: {}, dataset: {}, setAttribute() {}, appendChild() {}, remove() {} };
      },
      head: { appendChild() {} },
      body: { appendChild() {} },
      documentElement: {},
      readyState: "complete",
      querySelector: () => null,
      querySelectorAll: (selector) => (typeof selector === "string" && selector.includes("webview") ? [webview] : []),
      addEventListener() {},
      removeEventListener() {},
    },
    sandbox: {
      Element: FakeWebview,
      Image: MockClientImage,
      MutationObserver: class { observe() {} },
      setInterval: (fn, ms) => {
        const id = setInterval(fn, ms);
        intervals.push(id);
        return id;
      },
      clearInterval,
    },
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    fetch: async (url, options) => {
      const target = String(url);
      if (target === "/api/dsh-redline.secret") return jsonResponse({ ok: true, secret: "s".repeat(64) });
      if (target.endsWith("/.lr/health")) return jsonResponse({ ok: true, name: "dsh-redline", port: 47477 });
      if (target.endsWith("/.lr/settings")) return jsonResponse({ ok: true, settings: { lang: "pt", screenshot: true } });
      if (target.endsWith("/.lr/overlay.js")) return new Response("/* overlay stub */", { status: 200, headers: { "content-type": "text/javascript" } });
      if (target.endsWith("/.lr/bridge.js")) return new Response(bridgeSrc, { status: 200, headers: { "content-type": "text/javascript" } });
      if (target.endsWith("/.lr/bridge")) {
        hostBridgeCalls.push(JSON.parse(String(options?.body ?? "{}")));
        return jsonResponse({ ok: true, count: 1 });
      }
      return jsonResponse({ ok: true });
    },
  });

  try {
    const clientApi = fakeClientCtx({});
    module.apply(clientApi.ctx);
    clientApi.resolve();
    await waitFor(() => guestWindow.__LR_BRIDGE__?.mode === "client", 4000);

    const res = await guestWindow.__LR_BRIDGE__.send("annotations.submit", {
      pageUrl: "https://guest.example/draw",
      screenshot: null,
      sketchOverlay: TINY_PNG_DATA_URL,
      sketchFallback: TINY_PNG_DATA_URL_2,
      viewport: { w: 1280, h: 720 },
      annotations: [{ id: "draw-fallback-1", kind: "draw", tag: "canvas", selector: "canvas:drawing", comment: "Highlight header" }],
    });
    assert.equal(res.ok, true);
    assert.equal(capturePageCalls, 1, "host client must capture native webview frame when guest draw capture failed");
    assert.deepEqual(drawnSources, [TINY_JPEG_DATA_URL, TINY_PNG_DATA_URL], "host client must composite sketchOverlay on top of captured page frame");
    assert.equal(hostBridgeCalls.length, 1);
    const forwardedPayload = hostBridgeCalls[0].payload;
    assert.equal(forwardedPayload.screenshot, "data:image/jpeg;base64,Q09NUE9TSVRFRF9TS0VUQ0g=");
    assert.equal(forwardedPayload.annotations[0].shot, "data:image/jpeg;base64,Q09NUE9TSVRFRF9TS0VUQ0g=");
    assert.equal("sketchOverlay" in forwardedPayload, false, "transport-only sketchOverlay must be stripped");
    assert.equal("sketchFallback" in forwardedPayload, false, "transport-only sketchFallback must be stripped");
  } finally {
    for (const id of intervals) clearInterval(id);
  }
});

test("formatContext includes Reference Overlay pixel match fidelity and heatmap blend mode", () => {
  const out = formatContext({
    pageUrl: "http://localhost:3000/pricing",
    pins: [
      {
        index: 1,
        id: "ref-fid-1",
        kind: "comment",
        tag: "section",
        selector: "section.pricing-card",
        comment: "Card padding diverges from Figma",
        reference: {
          name: "figma-pricing.png",
          naturalWidth: 1200,
          naturalHeight: 800,
          displayWidth: 600,
          displayHeight: 400,
          x: 120,
          y: 240,
          scale: 0.5,
          opacity: 0.65,
          blendMode: "heatmap",
          scrollAnchored: true,
          delta: { dx: 2, dy: 0, dw: -4, dh: 0 },
          fidelity: { matchPercent: 94.2, changedPercent: 5.8, threshold: 22 },
        },
      },
    ],
  });
  assert.match(out.text, /Figma \/ Reference Overlay comparison \(figma-pricing\.png/);
  assert.match(out.text, /blend heatmap/);
  assert.match(out.text, /Pixel match fidelity: 94\.2% aligned \(5\.8% pixels diverged\)/);
  assert.match(out.text, /Element vs reference offset: Δx \+2px, Δy 0px · size delta: Δw -4px, Δh 0px/);
});

test("client drainBridge prioritizes capture.viewport ahead of queued multi-chunk idle warm batches and retries uniform cold-start frames", async () => {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const clientPath = path.join(rootDir, "lib", "client.js");
  const bridgeSrc = await readFile(path.join(rootDir, "lib", "bridge.js"), "utf8");

  const execOrder = [];
  let captureAttempts = 0;
  const flatGrayBitmap = Buffer.alloc(64 * 64 * 4);
  for (let i = 0; i < flatGrayBitmap.length; i += 4) {
    flatGrayBitmap[i] = 128;
    flatGrayBitmap[i + 1] = 128;
    flatGrayBitmap[i + 2] = 128;
    flatGrayBitmap[i + 3] = 255;
  }
  const realPageBitmap = Buffer.alloc(64 * 64 * 4);
  for (let y = 0; y < 64; y += 1) {
    for (let x = 0; x < 64; x += 1) {
      const idx = (y * 64 + x) * 4;
      realPageBitmap[idx] = (x * 4) & 255;
      realPageBitmap[idx + 1] = (y * 4) & 255;
      realPageBitmap[idx + 2] = 200;
      realPageBitmap[idx + 3] = 255;
    }
  }

  const guestWindow = {
    location: { href: "https://guest.example/cold", origin: "https://guest.example" },
    localStorage: makeLocalStorage(),
    addEventListener() {},
    removeEventListener() {},
  };
  const guestSandbox = {
    window: guestWindow,
    globalThis: null,
    localStorage: guestWindow.localStorage,
    document: {
      readyState: "complete",
      documentElement: { style: {} },
      getElementById: (id) => (id === "dsh-redline-host" ? { id, style: {}, dataset: {} } : null),
    },
    requestAnimationFrame: (cb) => {
      queueMicrotask(() => cb(Date.now()));
      return 1;
    },
    setTimeout,
    clearTimeout,
    console: { log() {}, warn() {}, error() {}, info() {} },
  };
  guestSandbox.globalThis = guestSandbox;
  vm.createContext(guestSandbox);

  class FakeWebview {}
  const webview = new FakeWebview();
  webview.dataset = { liveReviewWired: undefined };
  webview.getAttribute = (name) => (name === "src" ? "https://guest.example/cold" : null);
  webview.getURL = () => "https://guest.example/cold";
  webview.addEventListener = () => {};
  webview.capturePage = async (clipRect) => {
    captureAttempts += 1;
    execOrder.push(clipRect ? "capture:clip" : "capture:full");
    // 1st attempt: clipped call hangs (simulating cold clipped capturePage timeout)
    if (clipRect) {
      return await new Promise(() => {});
    }
    // 2nd attempt: full-page returns uniform flat gray cold-start compositor frame
    if (captureAttempts === 2) {
      return {
        isEmpty: () => false,
        getSize: () => ({ width: 64, height: 64 }),
        toBitmap: () => flatGrayBitmap,
        toDataURL: () => TINY_JPEG_DATA_URL,
      };
    }
    // 3rd attempt: real painted frame
    return {
      isEmpty: () => false,
      getSize: () => ({ width: 64, height: 64 }),
      toBitmap: () => realPageBitmap,
      toDataURL: () => TINY_PNG_DATA_URL,
    };
  };
  webview.executeJavaScript = async (code) => {
    if (code.includes("window.__LR__ = Object.assign")) {
      const idx = code.indexOf('(function () {\n  "use strict";');
      const prefixAndBridge = idx > 0 ? code.slice(0, idx) : code;
      vm.runInContext(prefixAndBridge, guestSandbox, { filename: "prio-bridge.js" });
      guestWindow.__LR_LOADED__ = true;
      return null;
    }
    if (code.includes("/* fake-chunk */")) {
      execOrder.push("chunk:warm");
    }
    return vm.runInContext(code, guestSandbox, { filename: "prio-eval.js" });
  };

  const intervals = [];
  const { module } = loadClientModule(clientPath, {
    react: createReactStub().React,
    localStorage: makeLocalStorage(),
    document: {
      createElement: () => ({ style: {}, dataset: {}, setAttribute() {}, appendChild() {}, remove() {} }),
      head: { appendChild() {} },
      body: { appendChild() {} },
      documentElement: {},
      readyState: "complete",
      querySelector: () => null,
      querySelectorAll: (selector) => (typeof selector === "string" && selector.includes("webview") ? [webview] : []),
      addEventListener() {},
      removeEventListener() {},
    },
    sandbox: {
      Element: FakeWebview,
      MutationObserver: class { observe() {} },
      setInterval: (fn, ms) => {
        const id = setInterval(fn, ms);
        intervals.push(id);
        return id;
      },
      clearInterval,
    },
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    fetch: async (url) => {
      const target = String(url);
      if (target === "/api/dsh-redline.secret") return jsonResponse({ ok: true, secret: "s".repeat(64) });
      if (target.endsWith("/.lr/health")) return jsonResponse({ ok: true, name: "dsh-redline", port: 47477 });
      if (target.endsWith("/.lr/settings")) return jsonResponse({ ok: true, settings: { lang: "en", screenshot: true } });
      if (target.endsWith("/.lr/overlay.js")) return new Response("/* overlay stub */", { status: 200 });
      if (target.endsWith("/.lr/bridge.js")) return new Response(bridgeSrc, { status: 200 });
      if (target.includes("/.lr/chunks/")) return new Response("/* fake-chunk */", { status: 200 });
      return jsonResponse({ ok: true });
    },
  });

  try {
    const clientApi = fakeClientCtx({});
    module.apply(clientApi.ctx);
    clientApi.resolve();
    await waitFor(() => guestWindow.__LR_BRIDGE__?.mode === "client", 4000);

    // Enqueue speculative warm chunk batch FIRST, then immediately enqueue capture.viewport in the same tick
    const warmPromise = guestWindow.__LR_BRIDGE__.send("chunk.load", { names: ["audit", "tour"] });
    const capturePromise = guestWindow.__LR_BRIDGE__.send("capture.viewport", {
      pageUrl: "https://guest.example/cold",
      rect: { x: 20, y: 20, width: 120, height: 80 },
      viewport: { width: 1280, height: 720, dpr: 1 },
      timeoutMs: 900,
    });

    const [capRes, warmRes] = await Promise.all([capturePromise, warmPromise]);
    assert.equal(capRes.ok, true);
    assert.equal(capRes.dataUrl, TINY_PNG_DATA_URL, "must skip flat-gray cold frame and return real painted frame after clip fallback");
    assert.equal(capRes.clipped, false, "must fall back cleanly to unclipped viewport capture when clipped capture times out");
    assert.equal(warmRes.ok, true);
    assert.equal(execOrder[0], "capture:clip", "capture.viewport must run BEFORE queued speculative multi-chunk warm batch");
    assert.ok(execOrder.indexOf("capture:full") < execOrder.indexOf("chunk:warm"), "full capture recovery must finish before idle chunk warm");
  } finally {
    for (const id of intervals) clearInterval(id);
  }
});

test("host storeAnnotations preserves existing pending pin screenshotPath when a subsequent submit omits already-saved shots", async () => {
  resetPendingState();
  const server = await startServer({ port: 0 });
  const base = `http://127.0.0.1:${server.port}`;
  const headers = { "content-type": "application/json", origin: base };
  try {
    // Submit #1: comment pin #1 arrives with a real screenshot
    const r1 = await fetch(`${base}/.lr/bridge`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        type: "annotations.submit",
        payload: {
          sessionId: "sess-preserve",
          pageUrl: "http://localhost:3000/page",
          viewport: { w: 1280, h: 720 },
          annotations: [
            { id: "pin-keep-shot", kind: "comment", tag: "button", selector: "#cta", comment: "Fix spacing", shot: TINY_PNG_DATA_URL },
          ],
        },
      }),
    });
    assert.equal(r1.status, 200);
    assert.ok(globalPending.snapshot && globalPending.snapshot.pins.length === 1);
    const savedShotPath = globalPending.snapshot.pins[0].screenshotPath;
    assert.ok(savedShotPath && savedShotPath.length > 0, "first submit must save screenshot on disk");

    // Submit #2: user adds pin #2 while pin #1's payload has shot: null (e.g. host-enriched earlier or stripped)
    const r2 = await fetch(`${base}/.lr/bridge`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        type: "annotations.submit",
        payload: {
          pageUrl: "http://localhost:3000/page",
          viewport: { w: 1280, h: 720 },
          annotations: [
            { id: "pin-keep-shot", kind: "comment", tag: "button", selector: "#cta", comment: "Fix spacing", shot: null },
            { id: "pin-second", kind: "comment", tag: "h1", selector: "h1.hero", comment: "Tighten tracking", shot: TINY_PNG_DATA_URL_2 },
          ],
        },
      }),
    });
    assert.equal(r2.status, 200);
    assert.ok(globalPending.snapshot && globalPending.snapshot.pins.length === 2);
    assert.equal(
      globalPending.snapshot.pins[0].screenshotPath,
      savedShotPath,
      "subsequent submit must preserve pin #1's already-saved screenshotPath instead of wiping it"
    );
    assert.ok(
      globalPending.snapshot.pins[1].screenshotPath && globalPending.snapshot.pins[1].screenshotPath.length > 0,
      "second pin must also have its saved screenshotPath"
    );
  } finally {
    await server.close();
    resetPendingState();
  }
});

test("bridge pump uses adaptive backoff (28ms -> 60 -> 120 -> 240 -> 400ms), skips per-tick querySelectorAll, and snaps to 16ms burst on drain", async () => {
  const rootDir = path.dirname(fileURLToPath(import.meta.url));
  const clientPath = path.join(rootDir, "client.js");
  const bridgeSrc = await readFile(path.join(rootDir, "bridge.js"), "utf8");

  let virtualNow = 10_000;
  let nextTimerId = 1;
  const activeTimers = new Map();
  const recordedDelays = [];
  const intervals = [];
  let webviewQueryCount = 0;
  let drainQueue = [];
  let drainCalls = 0;

  class FakeDate extends Date {
    constructor(...args) {
      super(...(args.length === 0 ? [virtualNow] : args));
    }
    static now() {
      return virtualNow;
    }
  }

  const fakeSetTimeout = (fn, ms = 0, ...args) => {
    const id = nextTimerId++;
    const delay = Number(ms) || 0;
    const entry = { id, fn: () => fn(...args), delay, due: virtualNow + delay };
    activeTimers.set(id, entry);
    recordedDelays.push(delay);
    return {
      __id: id,
      unref() {},
    };
  };
  const fakeClearTimeout = (handle) => {
    const id = typeof handle === "object" && handle !== null ? handle.__id : handle;
    activeTimers.delete(id);
  };

  async function fireNextTimer(maxDue = Number.POSITIVE_INFINITY) {
    let earliest = null;
    for (const entry of activeTimers.values()) {
      if (entry.due <= maxDue && (earliest === null || entry.due < earliest.due)) {
        earliest = entry;
      }
    }
    if (!earliest) return null;
    activeTimers.delete(earliest.id);
    if (earliest.due > virtualNow) virtualNow = earliest.due;
    earliest.fn();
    await flush(6);
    return earliest.delay;
  }

  class FakeWebview {}
  const webview = new FakeWebview();
  webview.isConnected = true;
  webview.dataset = { liveReviewWired: undefined };
  webview.getAttribute = (name) => (name === "src" ? "https://adaptive.example/" : null);
  webview.getURL = () => "https://adaptive.example/";
  webview.addEventListener = () => {};
  webview.executeJavaScript = async (code) => {
    if (code.includes("lrMountState")) return "present";
    if (code.includes("__LR_BRIDGE_DRAIN__")) {
      drainCalls += 1;
      const batch = drainQueue.splice(0, 20);
      return JSON.stringify(batch);
    }
    return undefined;
  };

  const documentStub = {
    hidden: false,
    visibilityState: "visible",
    createElement: () => ({ style: {}, dataset: {}, setAttribute() {}, appendChild() {}, remove() {} }),
    head: { appendChild() {} },
    body: { appendChild() {} },
    documentElement: {},
    readyState: "complete",
    querySelector: () => null,
    querySelectorAll: (selector) => {
      if (typeof selector === "string" && selector.includes("webview")) {
        webviewQueryCount += 1;
        return [webview];
      }
      return [];
    },
    addEventListener() {},
    removeEventListener() {},
  };

  const { module } = loadClientModule(clientPath, {
    react: createReactStub().React,
    localStorage: makeLocalStorage(),
    document: documentStub,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    sandbox: {
      Date: FakeDate,
      Element: FakeWebview,
      MutationObserver: class { observe() {} },
      setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
      clearInterval() {},
      setTimeout: fakeSetTimeout,
      clearTimeout: fakeClearTimeout,
    },
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    fetch: async (url) => {
      const target = String(url);
      if (target === "/api/dsh-redline.secret") return jsonResponse({ ok: true, secret: "a".repeat(64) });
      if (target.endsWith("/.lr/health")) return jsonResponse({ ok: true, name: "dsh-redline", port: 47477 });
      if (target.endsWith("/.lr/settings")) return jsonResponse({ ok: true, settings: { lang: "en", screenshot: false } });
      if (target.endsWith("/.lr/overlay.js")) return new Response("/* overlay */", { status: 200 });
      if (target.endsWith("/.lr/bridge.js")) return new Response(bridgeSrc, { status: 200 });
      if (target.endsWith("/.lr/bridge")) return jsonResponse({ ok: true });
      return jsonResponse({ ok: true });
    },
  });

  const client = fakeClientCtx({});
  module.apply(client.ctx);
  client.resolve();
  await flush(10);

  assert.equal(intervals.filter((i) => i.ms === 28).length, 0, "must never install a fixed 28ms setInterval");

  // Run initial post-inject immediate drain (0ms) so overlay is injected & tracked
  await fireNextTimer(virtualNow + 100);
  const queriesAfterBoot = webviewQueryCount;

  // Advance past the 1200ms active interaction window and step empty ticks to observe adaptive backoff
  virtualNow += 1500;
  recordedDelays.length = 0;
  for (let i = 0; i < 12; i += 1) {
    await fireNextTimer();
    if (recordedDelays[recordedDelays.length - 1] === 400) break;
  }
  assert.equal(webviewQueryCount, queriesAfterBoot, "steady-state bridge pump ticks must use tracked webviews without re-running querySelectorAll");
  assert.ok(recordedDelays.includes(28), `expected active 28ms grace ticks, got ${JSON.stringify(recordedDelays)}`);
  assert.ok(recordedDelays.includes(60), `expected 60ms backoff step, got ${JSON.stringify(recordedDelays)}`);
  assert.ok(recordedDelays.includes(120), `expected 120ms backoff step, got ${JSON.stringify(recordedDelays)}`);
  assert.ok(recordedDelays.includes(240), `expected 240ms backoff step, got ${JSON.stringify(recordedDelays)}`);
  assert.equal(recordedDelays[recordedDelays.length - 1], 400, `expected idle ceiling of 400ms, got ${JSON.stringify(recordedDelays)}`);

  // Queue a real message -> next drain must snap to 16ms burst follow-up and reset back to 28ms active cadence
  drainQueue.push({ id: "msg-1", type: "state.get", payload: {} });
  recordedDelays.length = 0;
  for (let i = 0; i < 6; i += 1) {
    await fireNextTimer();
    if (recordedDelays.includes(16)) break;
  }
  assert.ok(recordedDelays.includes(16), `expected 16ms burst follow-up after draining messages, got ${JSON.stringify(recordedDelays)}`);
  recordedDelays.length = 0;
  await fireNextTimer();
  assert.equal(recordedDelays[0], 28, `expected 28ms active cadence right after burst, got ${JSON.stringify(recordedDelays)}`);
  assert.ok(drainCalls >= 10, "expected real drain cycles to have run");
});

test("bridge pump pauses completely when document.hidden is true and resumes immediately on visibilitychange with pending wakes", async () => {
  const rootDir = path.dirname(fileURLToPath(import.meta.url));
  const clientPath = path.join(rootDir, "client.js");
  const bridgeSrc = await readFile(path.join(rootDir, "bridge.js"), "utf8");

  let virtualNow = 20_000;
  let nextTimerId = 1;
  const activeTimers = new Map();
  const docListeners = new Map();
  const webviewListeners = {};
  let drainCalls = 0;
  let queued = [];

  class FakeDate extends Date {
    constructor(...args) {
      super(...(args.length === 0 ? [virtualNow] : args));
    }
    static now() {
      return virtualNow;
    }
  }
  const fakeSetTimeout = (fn, ms = 0, ...args) => {
    const id = nextTimerId++;
    const delay = Number(ms) || 0;
    activeTimers.set(id, { id, fn: () => fn(...args), delay, due: virtualNow + delay });
    return { __id: id, unref() {} };
  };
  const fakeClearTimeout = (handle) => {
    const id = typeof handle === "object" && handle !== null ? handle.__id : handle;
    activeTimers.delete(id);
  };
  async function fireAllPumpTimers(maxDelay = 500) {
    let fired = 0;
    for (const entry of [...activeTimers.values()].sort((a, b) => a.due - b.due)) {
      if (entry.delay <= maxDelay) {
        activeTimers.delete(entry.id);
        if (entry.due > virtualNow) virtualNow = entry.due;
        entry.fn();
        await flush(6);
        fired += 1;
        break;
      }
    }
    return fired;
  }

  class FakeWebview {}
  const webview = new FakeWebview();
  webview.isConnected = true;
  webview.dataset = { liveReviewWired: undefined };
  webview.getAttribute = (name) => (name === "src" ? "https://hidden.example/" : null);
  webview.getURL = () => "https://hidden.example/";
  webview.addEventListener = (type, handler) => { webviewListeners[type] = handler; };
  webview.executeJavaScript = async (code) => {
    if (code.includes("lrMountState")) return "present";
    if (code.includes("__LR_BRIDGE_DRAIN__")) {
      drainCalls += 1;
      return JSON.stringify(queued.splice(0, 20));
    }
    return undefined;
  };

  const documentStub = {
    hidden: false,
    visibilityState: "visible",
    createElement: () => ({ style: {}, dataset: {}, setAttribute() {}, appendChild() {}, remove() {} }),
    head: { appendChild() {} },
    body: { appendChild() {} },
    documentElement: {},
    readyState: "complete",
    querySelector: () => null,
    querySelectorAll: (selector) => (typeof selector === "string" && selector.includes("webview") ? [webview] : []),
    addEventListener(type, fn) { docListeners.set(type, fn); },
    removeEventListener(type, fn) { if (docListeners.get(type) === fn) docListeners.delete(type); },
  };

  const { module } = loadClientModule(clientPath, {
    react: createReactStub().React,
    localStorage: makeLocalStorage(),
    document: documentStub,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    sandbox: {
      Date: FakeDate,
      Element: FakeWebview,
      MutationObserver: class { observe() {} },
      setInterval: () => 0,
      clearInterval() {},
      setTimeout: fakeSetTimeout,
      clearTimeout: fakeClearTimeout,
    },
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    fetch: async (url) => {
      const target = String(url);
      if (target === "/api/dsh-redline.secret") return jsonResponse({ ok: true, secret: "a".repeat(64) });
      if (target.endsWith("/.lr/health")) return jsonResponse({ ok: true, name: "dsh-redline", port: 47477 });
      if (target.endsWith("/.lr/settings")) return jsonResponse({ ok: true, settings: { lang: "en", screenshot: false } });
      if (target.endsWith("/.lr/overlay.js")) return new Response("/* overlay */", { status: 200 });
      if (target.endsWith("/.lr/bridge.js")) return new Response(bridgeSrc, { status: 200 });
      if (target.endsWith("/.lr/bridge")) return jsonResponse({ ok: true });
      return jsonResponse({ ok: true });
    },
  });

  const client = fakeClientCtx({});
  module.apply(client.ctx);
  client.resolve();
  await flush(10);
  await fireAllPumpTimers();

  // Hide document -> pending pump timer must be cancelled and 0 drains may run while hidden
  documentStub.hidden = true;
  documentStub.visibilityState = "hidden";
  docListeners.get("visibilitychange")?.();
  await flush(4);
  const drainsWhenHidden = drainCalls;

  const pumpTimersWhileHidden = [...activeTimers.values()].filter((t) => t.delay <= 500 && t.delay !== 400);
  assert.equal(pumpTimersWhileHidden.length, 0, "bridge pump timer must be cleared when document becomes hidden");

  // Push wake arriving while hidden must NOT execute IPC while hidden, only mark pending wake
  queued.push({ id: "hidden-msg-1", type: "state.get", payload: {} });
  webviewListeners["console-message"]?.({ message: "__LR_BRIDGE_WAKE__" });
  await flush(4);
  assert.equal(drainCalls, drainsWhenHidden, "push wake while hidden must not execute webview IPC");

  // Restore visibility -> must schedule immediate 0ms drain and deliver the queued message
  documentStub.hidden = false;
  documentStub.visibilityState = "visible";
  docListeners.get("visibilitychange")?.();
  const immediateTimers = [...activeTimers.values()].filter((t) => t.delay === 0);
  assert.equal(immediateTimers.length, 1, "returning to visible with pending wake must schedule immediate 0ms drain");
  await fireAllPumpTimers(0);
  assert.equal(drainCalls, drainsWhenHidden + 1, "visible resume must drain queued message immediately");
  assert.equal(queued.length, 0, "queued message must be drained on visibility resume");
});

test("bridge.js emits edge-triggered wakeup and client performs targeted single-webview drain on console-message/ipc-message with flood protection", async () => {
  const rootDir = path.dirname(fileURLToPath(import.meta.url));
  const clientPath = path.join(rootDir, "client.js");
  const bridgeSrc = await readFile(path.join(rootDir, "bridge.js"), "utf8");

  // 1) Verify edge-triggered signaling in lib/bridge.js (console.debug fallback & ipcRenderer.sendToHost preference)
  const debugSignals = [];
  const guestWin1 = { localStorage: makeLocalStorage(), __LR_BRIDGE_MODE__: "client" };
  const guestBox1 = {
    window: guestWin1,
    localStorage: guestWin1.localStorage,
    console: { debug: (m) => debugSignals.push(m), log() {}, warn() {}, error() {}, info() {} },
    setTimeout: () => 1,
    clearTimeout() {},
  };
  vm.createContext(guestBox1);
  vm.runInContext(bridgeSrc, guestBox1, { filename: "bridge-wake-console.js" });

  // Burst of 3 sends -> must emit ONLY 1 wake signal until drained!
  void guestWin1.__LR_BRIDGE__.send("state.get", { n: 1 });
  void guestWin1.__LR_BRIDGE__.send("state.get", { n: 2 });
  void guestWin1.__LR_BRIDGE__.send("state.get", { n: 3 });
  assert.deepEqual(debugSignals, ["__LR_BRIDGE_WAKE__"], "burst sends must emit only a single edge-triggered console.debug wake");

  // Partial drain (2 of 3) keeps wake armed-suppressed; emptying queue re-arms wake
  JSON.parse(guestWin1.__LR_BRIDGE_DRAIN__(2));
  void guestWin1.__LR_BRIDGE__.send("state.get", { n: 4 });
  assert.equal(debugSignals.length, 1, "partial drain with remaining items must not emit redundant wake");
  JSON.parse(guestWin1.__LR_BRIDGE_DRAIN__(20));
  void guestWin1.__LR_BRIDGE__.send("state.get", { n: 5 });
  assert.equal(debugSignals.length, 2, "emptying the queue must re-arm edge-triggered wake for the next send");

  // Verify ipcRenderer.sendToHost preference when preload exposes it (0 console.debug noise)
  const ipcSignals = [];
  const debugSignals2 = [];
  const guestWin2 = {
    localStorage: makeLocalStorage(),
    __LR_BRIDGE_MODE__: "client",
    electron: { ipcRenderer: { sendToHost: (ch) => ipcSignals.push(ch) } },
  };
  const guestBox2 = {
    window: guestWin2,
    localStorage: guestWin2.localStorage,
    console: { debug: (m) => debugSignals2.push(m), log() {}, warn() {}, error() {}, info() {} },
    setTimeout: () => 1,
    clearTimeout() {},
  };
  vm.createContext(guestBox2);
  vm.runInContext(bridgeSrc, guestBox2, { filename: "bridge-wake-ipc.js" });
  void guestWin2.__LR_BRIDGE__.send("state.get", {});
  assert.deepEqual(ipcSignals, ["__LR_BRIDGE_WAKE__"], "must prefer ipcRenderer.sendToHost when available");
  assert.equal(debugSignals2.length, 0, "must not fall back to console.debug when ipcRenderer.sendToHost succeeded");

  // 2) Verify targeted single-webview drain + spurious push flood protection + interaction wake + dispose cleanup in lib/client.js
  let virtualNow = 30_000;
  let nextTimerId = 1;
  const activeTimers = new Map();
  const windowListeners = new Map();
  const docListeners = new Map();
  const wv1Listeners = {};
  const wv2Listeners = {};
  let wv1Drains = 0;
  let wv2Drains = 0;
  let wv1Queue = [];

  class FakeDate extends Date {
    constructor(...args) {
      super(...(args.length === 0 ? [virtualNow] : args));
    }
    static now() {
      return virtualNow;
    }
  }
  const fakeSetTimeout = (fn, ms = 0, ...args) => {
    const id = nextTimerId++;
    const delay = Number(ms) || 0;
    activeTimers.set(id, { id, fn: () => fn(...args), delay, due: virtualNow + delay });
    return { __id: id, unref() {} };
  };
  const fakeClearTimeout = (handle) => {
    const id = typeof handle === "object" && handle !== null ? handle.__id : handle;
    activeTimers.delete(id);
  };
  async function fireEarliestTimer() {
    let earliest = null;
    for (const entry of activeTimers.values()) {
      if (earliest === null || entry.due < earliest.due) earliest = entry;
    }
    if (!earliest) return null;
    activeTimers.delete(earliest.id);
    if (earliest.due > virtualNow) virtualNow = earliest.due;
    earliest.fn();
    await flush(6);
    return earliest.delay;
  }

  class FakeWebview {}
  const makeWebview = (url, listenersOut, onDrain) => {
    const wv = new FakeWebview();
    wv.isConnected = true;
    wv.dataset = { liveReviewWired: undefined };
    wv.getAttribute = (name) => (name === "src" ? url : null);
    wv.getURL = () => url;
    wv.addEventListener = (type, fn) => { listenersOut[type] = fn; };
    wv.executeJavaScript = async (code) => {
      if (code.includes("lrMountState")) return "present";
      if (code.includes("__LR_BRIDGE_DRAIN__")) return onDrain();
      return undefined;
    };
    return wv;
  };
  const wv1 = makeWebview("https://tab1.example/", wv1Listeners, () => {
    wv1Drains += 1;
    return JSON.stringify(wv1Queue.splice(0, 20));
  });
  const wv2 = makeWebview("https://tab2.example/", wv2Listeners, () => {
    wv2Drains += 1;
    return "[]";
  });

  const documentStub = {
    hidden: false,
    visibilityState: "visible",
    createElement: () => ({ style: {}, dataset: {}, setAttribute() {}, appendChild() {}, remove() {} }),
    head: { appendChild() {} },
    body: { appendChild() {} },
    documentElement: {},
    readyState: "complete",
    querySelector: () => null,
    querySelectorAll: (selector) => (typeof selector === "string" && selector.includes("webview") ? [wv1, wv2] : []),
    addEventListener(type, fn) { docListeners.set(type, fn); },
    removeEventListener(type, fn) { if (docListeners.get(type) === fn) docListeners.delete(type); },
  };

  const { module } = loadClientModule(clientPath, {
    react: createReactStub().React,
    localStorage: makeLocalStorage(),
    document: documentStub,
    window: {
      addEventListener(type, fn) { windowListeners.set(type, fn); },
      removeEventListener(type, fn) { if (windowListeners.get(type) === fn) windowListeners.delete(type); },
    },
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    sandbox: {
      Date: FakeDate,
      Element: FakeWebview,
      MutationObserver: class { observe() {} },
      setInterval: () => 0,
      clearInterval() {},
      setTimeout: fakeSetTimeout,
      clearTimeout: fakeClearTimeout,
    },
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    fetch: async (url) => {
      const target = String(url);
      if (target === "/api/dsh-redline.secret") return jsonResponse({ ok: true, secret: "a".repeat(64) });
      if (target.endsWith("/.lr/health")) return jsonResponse({ ok: true, name: "dsh-redline", port: 47477 });
      if (target.endsWith("/.lr/settings")) return jsonResponse({ ok: true, settings: { lang: "en", screenshot: false } });
      if (target.endsWith("/.lr/overlay.js")) return new Response("/* overlay */", { status: 200 });
      if (target.endsWith("/.lr/bridge.js")) return new Response(bridgeSrc, { status: 200 });
      if (target.endsWith("/.lr/bridge")) return jsonResponse({ ok: true });
      return jsonResponse({ ok: true });
    },
  });

  const cleanups = [];
  const client = fakeClientCtx({});
  const origEffect = client.ctx.effect;
  client.ctx.effect = (fn, label) => {
    const res = fn();
    if (typeof res === "function") cleanups.push(res);
    return origEffect?.(fn, label);
  };
  module.apply(client.ctx);
  client.resolve();
  await flush(30);
  // Let initial boot + pump-recovery finish injecting both webviews before testing idle backoff
  for (let i = 0; i < 4; i += 1) {
    await fireEarliestTimer();
  }

  async function advanceToIdle400() {
    for (let i = 0; i < 4; i += 1) {
      const hasImmediate = [...activeTimers.values()].some((t) => t.delay === 0 || t.delay === 16);
      if (!hasImmediate) break;
      await fireEarliestTimer();
    }
    virtualNow += 2000;
    for (let i = 0; i < 20; i += 1) {
      await fireEarliestTimer();
      const delays = [...activeTimers.values()].map((t) => t.delay);
      if (delays.includes(400) && !delays.includes(28) && !delays.includes(60) && !delays.includes(120) && !delays.includes(240) && !delays.includes(0) && !delays.includes(16)) {
        return;
      }
    }
  }

  // Advance into 400ms idle state
  await advanceToIdle400();
  const idleDelayBeforeWake = [...activeTimers.values()].map((t) => t.delay).find((d) => d === 400);
  assert.equal(idleDelayBeforeWake, 400, "both webviews should be backed off to 400ms idle");

  // Push wake on wv1 via console-message -> must schedule 0ms targeted drain on wv1 ONLY (wv2 untouched!)
  const wv1Before = wv1Drains;
  const wv2Before = wv2Drains;
  wv1Queue.push({ id: "push-1", type: "state.get", payload: {} });
  wv1Listeners["console-message"]?.({ message: "__LR_BRIDGE_WAKE__" });
  const pushDelay = await fireEarliestTimer();
  assert.equal(pushDelay, 0, "console-message push wake must schedule immediate 0ms drain");
  assert.equal(wv1Drains, wv1Before + 1, "targeted wake must drain wv1");
  assert.equal(wv2Drains, wv2Before, "targeted wake must NOT poll unrelated idle wv2");

  // Push wake via ipc-message also wakes immediately
  await advanceToIdle400();
  const wv1BeforeIpc = wv1Drains;
  wv1Queue.push({ id: "ipc-1", type: "state.get", payload: {} });
  wv1Listeners["ipc-message"]?.({ channel: "__LR_BRIDGE_WAKE__" });
  const ipcDelay = await fireEarliestTimer();
  assert.equal(ipcDelay, 0, "ipc-message push wake must schedule immediate 0ms drain");
  assert.equal(wv1Drains, wv1BeforeIpc + 1, "ipc-message wake must drain wv1");

  // Spurious empty push flood while idle must NOT reset backoff back to 28ms
  await advanceToIdle400();
  wv2Listeners["console-message"]?.({ message: "__LR_BRIDGE_WAKE__" });
  await fireEarliestTimer();
  const afterSpuriousDelays = [...activeTimers.values()].map((t) => t.delay);
  assert.ok(afterSpuriousDelays.includes(400), `spurious empty push wake must keep 400ms idle backoff, got ${JSON.stringify(afterSpuriousDelays)}`);

  // Host interaction (pointerdown) accelerates idle 400ms timer back to 28ms active cadence
  windowListeners.get("pointerdown")?.();
  const afterInteractDelays = [...activeTimers.values()].map((t) => t.delay);
  assert.ok(afterInteractDelays.includes(28), `host pointerdown must accelerate idle pump back to 28ms, got ${JSON.stringify(afterInteractDelays)}`);

  // Dispose effect cleanly stops timers and removes visibilitychange & host interaction listeners
  for (const cleanup of cleanups) cleanup();
  assert.equal(docListeners.has("visibilitychange"), false, "dispose must remove visibilitychange listener");
  assert.equal(windowListeners.has("pointerdown"), false, "dispose must remove pointerdown listener");
  assert.equal(windowListeners.has("keydown"), false, "dispose must remove keydown listener");
  assert.equal(windowListeners.has("focus"), false, "dispose must remove focus listener");
});

test("host MutationObserver ignores chat-streaming mutations without document.querySelectorAll, wires added/nested webviews incrementally, prunes removals, coalesces fallback scans, and disconnects on dispose", async () => {
  const rootDir = path.dirname(fileURLToPath(import.meta.url));
  const clientPath = path.join(rootDir, "client.js");
  const bridgeSrc = await readFile(path.join(rootDir, "bridge.js"), "utf8");

  let virtualNow = 40_000;
  let nextTimerId = 1;
  const activeTimers = new Map();
  const scheduledTimeouts = [];
  let webviewQueryAllCalls = 0;
  let observerDisconnectCalls = 0;
  const observers = [];

  class FakeDate extends Date {
    constructor(...args) {
      super(...(args.length === 0 ? [virtualNow] : args));
    }
    static now() {
      return virtualNow;
    }
  }
  const fakeSetTimeout = (fn, ms = 0, ...args) => {
    const id = nextTimerId++;
    const delay = Number(ms) || 0;
    const entry = { id, fn: () => fn(...args), delay, due: virtualNow + delay };
    activeTimers.set(id, entry);
    scheduledTimeouts.push(delay);
    return { __id: id, unref() {} };
  };
  const fakeClearTimeout = (handle) => {
    const id = typeof handle === "object" && handle !== null ? handle.__id : handle;
    activeTimers.delete(id);
  };
  async function fireEarliestTimer() {
    let earliest = null;
    for (const entry of activeTimers.values()) {
      if (earliest === null || entry.due < earliest.due) earliest = entry;
    }
    if (!earliest) return null;
    activeTimers.delete(earliest.id);
    if (earliest.due > virtualNow) virtualNow = earliest.due;
    earliest.fn();
    await flush(8);
    return earliest.delay;
  }

  class FakeElement {}
  const makeWebview = (url) => {
    const wv = new FakeElement();
    wv.nodeType = 1;
    wv.tagName = "WEBVIEW";
    wv.isConnected = true;
    wv.dataset = { liveReviewWired: undefined };
    wv.listeners = {};
    wv.executed = [];
    wv.getAttribute = (name) => (name === "src" ? url : null);
    wv.getURL = () => url;
    wv.addEventListener = (type, fn) => { wv.listeners[type] = fn; };
    wv.executeJavaScript = async (code) => {
      wv.executed.push(code);
      if (code.includes("lrMountState")) return "present";
      if (code.includes("__LR_BRIDGE_DRAIN__")) return "[]";
      return undefined;
    };
    return wv;
  };

  const initialWebview = makeWebview("https://initial.example/");
  const liveWebviews = [initialWebview];

  const documentStub = {
    hidden: false,
    visibilityState: "visible",
    createElement: () => ({ style: {}, dataset: {}, setAttribute() {}, appendChild() {}, remove() {} }),
    head: { appendChild() {} },
    body: { appendChild() {} },
    documentElement: {},
    readyState: "complete",
    querySelector: () => null,
    querySelectorAll: (selector) => {
      if (selector === "webview") {
        webviewQueryAllCalls += 1;
        return [...liveWebviews];
      }
      if (typeof selector === "string" && selector.includes("webview")) {
        return [...liveWebviews];
      }
      return [];
    },
    addEventListener() {},
    removeEventListener() {},
  };

  const { module } = loadClientModule(clientPath, {
    react: createReactStub().React,
    localStorage: makeLocalStorage(),
    document: documentStub,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    sandbox: {
      Date: FakeDate,
      Element: FakeElement,
      MutationObserver: class {
        constructor(cb) {
          this.callback = cb;
          observers.push(this);
        }
        observe() {}
        disconnect() {
          observerDisconnectCalls += 1;
        }
      },
      setInterval: () => 0,
      clearInterval() {},
      setTimeout: fakeSetTimeout,
      clearTimeout: fakeClearTimeout,
    },
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    fetch: async (url) => {
      const target = String(url);
      if (target === "/api/dsh-redline.secret") return jsonResponse({ ok: true, secret: "a".repeat(64) });
      if (target.endsWith("/.lr/health")) return jsonResponse({ ok: true, name: "dsh-redline", port: 47477 });
      if (target.endsWith("/.lr/settings")) return jsonResponse({ ok: true, settings: { lang: "en", screenshot: false } });
      if (target.endsWith("/.lr/overlay.js")) return new Response("/* overlay */", { status: 200 });
      if (target.endsWith("/.lr/bridge.js")) return new Response(bridgeSrc, { status: 200 });
      return jsonResponse({ ok: true });
    },
  });

  const cleanups = [];
  const client = fakeClientCtx({});
  const origEffect = client.ctx.effect;
  client.ctx.effect = (fn, label) => {
    const res = fn();
    if (typeof res === "function") cleanups.push(res);
    return origEffect?.(fn, label);
  };
  module.apply(client.ctx);
  client.resolve();
  await flush(25);
  assert.equal(observers.length, 1, "host MutationObserver must be installed once");
  const obs = observers[0];

  // 1) Simulate 200 rapid chat-streaming token mutations (text nodes, leaf spans, non-webview containers)
  const queryCallsBeforeStream = webviewQueryAllCalls;
  scheduledTimeouts.length = 0;
  let leafSubtreeQueries = 0;
  for (let i = 0; i < 200; i += 1) {
    const textNode = { nodeType: 3, nodeName: "#text" };
    const leafSpan = {
      nodeType: 1,
      tagName: "SPAN",
      firstElementChild: null,
      getElementsByTagName() { leafSubtreeQueries += 1; return []; },
      querySelectorAll() { leafSubtreeQueries += 1; return []; },
    };
    const msgBox = {
      nodeType: 1,
      tagName: "DIV",
      firstElementChild: leafSpan,
      getElementsByTagName: () => [],
    };
    obs.callback([{ addedNodes: [textNode, leafSpan, msgBox], removedNodes: [] }]);
  }
  assert.equal(webviewQueryAllCalls, queryCallsBeforeStream, "200 chat-streaming mutations must trigger 0 document.querySelectorAll('webview') calls");
  assert.equal(leafSubtreeQueries, 0, "leaf elements (firstElementChild === null) must short-circuit in O(1) without subtree queries");
  assert.equal(scheduledTimeouts.length, 0, "non-webview chat streaming must not schedule or reset reportScan timers");

  // 2) Direct <webview> added in MutationRecord -> wired immediately with 0 document.querySelectorAll calls and scheduled once (not starved by subsequent streaming!)
  const directWv = makeWebview("https://direct-added.example/");
  liveWebviews.push(directWv);
  scheduledTimeouts.length = 0;
  obs.callback([{ addedNodes: [directWv], removedNodes: [] }]);
  assert.equal(directWv.dataset.liveReviewWired, "1", "direct added <webview> must be wired immediately");
  assert.equal(webviewQueryAllCalls, queryCallsBeforeStream, "direct added <webview> must NOT call document.querySelectorAll('webview')");
  const reportTimersAfterAdd = scheduledTimeouts.filter((d) => d === 200).length;
  assert.equal(reportTimersAfterAdd, 1, "adding a <webview> must schedule one coalesced reportScan timer");

  // Streaming right after adding a webview must NOT reset or duplicate the pending reportScan timer
  for (let i = 0; i < 20; i += 1) {
    obs.callback([{ addedNodes: [{ nodeType: 3, nodeName: "#text" }], removedNodes: [] }]);
  }
  assert.equal(scheduledTimeouts.filter((d) => d === 200).length, 1, "chat streaming must not starve or reset pending reportScan");

  // 3) Nested <webview> mounted inside a container panel -> discovered via container.getElementsByTagName and wired with 0 document.querySelectorAll calls
  const nestedWv = makeWebview("https://nested-panel.example/");
  liveWebviews.push(nestedWv);
  const browserPane = {
    nodeType: 1,
    tagName: "DIV",
    firstElementChild: nestedWv,
    getElementsByTagName: (tag) => (tag === "webview" ? [nestedWv] : []),
  };
  obs.callback([{ addedNodes: [browserPane], removedNodes: [] }]);
  assert.equal(nestedWv.dataset.liveReviewWired, "1", "nested <webview> inside mounted container must be wired immediately");
  assert.equal(webviewQueryAllCalls, queryCallsBeforeStream, "nested <webview> mount must NOT call document.querySelectorAll('webview')");

  // Fire scheduled reportScan timer -> must inject directWv and nestedWv without calling document.querySelectorAll
  for (let i = 0; i < 8; i += 1) {
    await fireEarliestTimer();
    if (
      directWv.executed.some((c) => c.includes("window.__LR__ = Object.assign")) &&
      nestedWv.executed.some((c) => c.includes("window.__LR__ = Object.assign"))
    ) break;
  }
  assert.equal(directWv.executed.some((c) => c.includes("window.__LR__ = Object.assign")), true, "direct added <webview> must be injected");
  assert.equal(nestedWv.executed.some((c) => c.includes("window.__LR__ = Object.assign")), true, "nested added <webview> must be injected");
  assert.equal(webviewQueryAllCalls, queryCallsBeforeStream, "incremental reportScan must reuse trackedWebviews without document.querySelectorAll");

  // 4) Removing a <webview> prunes it from trackedWebviews with 0 document.querySelectorAll calls
  nestedWv.isConnected = false;
  obs.callback([{ addedNodes: [], removedNodes: [nestedWv] }]);
  const nestedExecsAfterRemove = nestedWv.executed.length;
  for (let i = 0; i < 4; i += 1) await fireEarliestTimer();
  assert.equal(nestedWv.executed.length, nestedExecsAfterRemove, "removed <webview> must be pruned and never polled again");
  assert.equal(webviewQueryAllCalls, queryCallsBeforeStream, "pruning removed <webview> must NOT call document.querySelectorAll");

  // 5) Legacy/unstructured callback() burst (records === undefined) coalesces into a single deferred scan at 200ms
  const queriesBeforeBurst = webviewQueryAllCalls;
  for (let i = 0; i < 25; i += 1) obs.callback();
  assert.equal(webviewQueryAllCalls, queriesBeforeBurst, "unstructured MutationObserver callback burst must not synchronously call querySelectorAll");
  for (let i = 0; i < 10; i += 1) {
    await fireEarliestTimer();
    if (webviewQueryAllCalls > queriesBeforeBurst) break;
  }
  assert.equal(webviewQueryAllCalls, queriesBeforeBurst + 1, "25 unstructured observer callbacks must coalesce into exactly 1 scan");

  // 6) Plugin dispose disconnects the MutationObserver and clears pending scan timers
  obs.callback(); // arm a pending coalescedScanTimer
  for (const cleanup of cleanups) cleanup();
  assert.equal(observerDisconnectCalls, 1, "dispose must disconnect the host MutationObserver");
  const queriesAfterDispose = webviewQueryAllCalls;
  for (let i = 0; i < 10; i += 1) await fireEarliestTimer();
  assert.equal(webviewQueryAllCalls, queriesAfterDispose, "dispose must cancel pending coalesced scan timers");
});

test("client.js captureWebviewNativeFrame rejects HiDPI uniform gray when rejectUniform is true and recovers via viewport rect", async () => {
  const rootDir = path.dirname(fileURLToPath(import.meta.url));
  const clientPath = path.join(rootDir, "client.js");
  const bridgeSrc = await readFile(path.join(rootDir, "bridge.js"), "utf8");

  const makeBitmap = (w, h, dpr, uniform) => {
    const bw = w * dpr;
    const bh = h * dpr;
    const buf = new Uint8Array(bw * bh * 4);
    for (let y = 0; y < bh; y += 1) {
      for (let x = 0; x < bw; x += 1) {
        const i = (y * bw + x) * 4;
        if (uniform) {
          buf[i] = 128; buf[i + 1] = 128; buf[i + 2] = 128; buf[i + 3] = 255;
        } else {
          const varied = x > bw / 2 && y > bh / 2;
          buf[i] = varied ? 220 : 128;
          buf[i + 1] = varied ? 40 : 128;
          buf[i + 2] = varied ? 20 : 128;
          buf[i + 3] = 255;
        }
      }
    }
    return {
      isEmpty: () => false,
      getSize: () => ({ width: w, height: h }),
      toBitmap: () => buf,
      toDataURL: () => (uniform ? "data:image/jpeg;base64,R1JBWV9GTEFU" : TINY_JPEG_DATA_URL),
    };
  };

  let captureMode = "recover-via-rect";
  const captureArgs = [];

  const guestWindow = {
    location: { href: "https://guest.example/draw-gray", origin: "https://guest.example" },
    localStorage: makeLocalStorage(),
  };
  const guestSandbox = {
    window: guestWindow,
    globalThis: null,
    localStorage: guestWindow.localStorage,
    document: {
      readyState: "complete",
      documentElement: { offsetHeight: 800 },
      getElementById: (id) => (id === "dsh-redline-host" ? { id, style: {}, dataset: {} } : null),
    },
    requestAnimationFrame: (cb) => { queueMicrotask(() => cb(Date.now())); return 1; },
    setTimeout,
    clearTimeout,
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
  };
  guestSandbox.globalThis = guestSandbox;
  vm.createContext(guestSandbox);

  class FakeWebview {}
  const webview = new FakeWebview();
  webview.isConnected = true;
  webview.dataset = { liveReviewWired: undefined };
  webview.getAttribute = (name) => (name === "src" ? "https://guest.example/draw-gray" : null);
  webview.getURL = () => "https://guest.example/draw-gray";
  webview.addEventListener = () => {};
  webview.capturePage = async (rectArg) => {
    captureArgs.push(rectArg ?? null);
    if (captureMode === "recover-via-rect" && rectArg && rectArg.width === 64 && rectArg.height === 48) {
      return makeBitmap(64, 48, 2, false);
    }
    return makeBitmap(64, 48, 2, true);
  };
  webview.executeJavaScript = async (code) => {
    if (code.includes("window.__LR__ = Object.assign")) {
      const idx = code.indexOf("(function () {\n  \"use strict\";");
      const prefixAndBridge = idx > 0 ? code.slice(0, idx) : code;
      vm.runInContext(prefixAndBridge, guestSandbox, { filename: "gray-check-bridge.js" });
      guestWindow.__LR_LOADED__ = true;
      return null;
    }
    return vm.runInContext(code, guestSandbox, { filename: "gray-check-eval.js" });
  };

  const intervals = [];
  const { module } = loadClientModule(clientPath, {
    react: createReactStub().React,
    localStorage: makeLocalStorage(),
    document: {
      createElement: () => ({ style: {}, dataset: {}, setAttribute() {}, appendChild() {}, remove() {} }),
      head: { appendChild() {} },
      body: { appendChild() {} },
      documentElement: {},
      readyState: "complete",
      querySelector: () => null,
      querySelectorAll: (sel) => (typeof sel === "string" && sel.includes("webview") ? [webview] : []),
      addEventListener() {},
      removeEventListener() {},
    },
    sandbox: {
      Element: FakeWebview,
      MutationObserver: class { observe() {} },
      setInterval: (fn, ms) => { const id = setInterval(fn, ms); intervals.push(id); return id; },
      clearInterval,
    },
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    fetch: async (url) => {
      const target = String(url);
      if (target === "/api/dsh-redline.secret") return jsonResponse({ ok: true, secret: "s".repeat(64) });
      if (target.endsWith("/.lr/health")) return jsonResponse({ ok: true, name: "dsh-redline", port: 47477 });
      if (target.endsWith("/.lr/settings")) return jsonResponse({ ok: true, settings: { lang: "pt", screenshot: true } });
      if (target.endsWith("/.lr/overlay.js")) return new Response("/* overlay stub */", { status: 200, headers: { "content-type": "text/javascript" } });
      if (target.endsWith("/.lr/bridge.js")) return new Response(bridgeSrc, { status: 200, headers: { "content-type": "text/javascript" } });
      return jsonResponse({ ok: true });
    },
  });

  try {
    const clientApi = fakeClientCtx({});
    module.apply(clientApi.ctx);
    clientApi.resolve();
    await waitFor(() => guestWindow.__LR_BRIDGE__?.mode === "client", 4000);

    const recovered = await guestWindow.__LR_BRIDGE__.send("capture.viewport", {
      pageUrl: "https://guest.example/draw-gray",
      rect: null,
      viewport: { width: 64, height: 48, dpr: 2 },
      quality: 84,
      timeoutMs: 3000,
      rejectUniform: true,
    });
    assert.equal(recovered.ok, true);
    assert.equal(recovered.dataUrl, TINY_JPEG_DATA_URL, "must recover real page frame via explicit viewport rect retry");
    assert.ok(captureArgs.some((a) => a && a.width === 64 && a.height === 48), "retry must try explicit viewport rect");

    captureMode = "always-gray";
    const rejected = await guestWindow.__LR_BRIDGE__.send("capture.viewport", {
      pageUrl: "https://guest.example/draw-gray",
      rect: null,
      viewport: { width: 64, height: 48, dpr: 2 },
      quality: 84,
      timeoutMs: 3000,
      rejectUniform: true,
    });
    assert.equal(rejected.ok, true);
    assert.equal(rejected.unavailable, true, "rejectUniform: true must refuse to return a uniform gray image");
    assert.equal(rejected.dataUrl, undefined);
  } finally {
    for (const id of intervals) clearInterval(id);
  }
});

test("Deduplication: storeAnnotations, removePendingPin, formatContext, and attachPending never emit duplicate screenshots", async () => {
  const hostModuleUrl = new URL("./index.js", import.meta.url).href;
  const host = await withIsolatedHome(async (home) => {
    const mod = await import(`${hostModuleUrl}?dedup=${Date.now()}`);
    const server = await mod.startServer({ port: await freePort() });
    const secret = readFileSync(path.join(home, ".dsh", "profiles", "desktop", "dsh-redline", "instance.secret"), "utf8").trim();
    return { mod, server, base: `http://127.0.0.1:${server.port}`, secret };
  });

  try {
    const auth = { "x-dsh-redline-secret": host.secret, "content-type": "application/json" };
    const res1 = await fetch(`${host.base}/.lr/bridge`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({
        type: "annotations.submit",
        payload: {
          pageUrl: "http://127.0.0.1:3000/dedup",
          pageTitle: "Dedup Page",
          screenshot: null,
          annotations: [
            {
              id: "pin-dedup-1",
              kind: "style",
              tag: "button",
              selector: "button.save",
              comment: "No duplicate shots",
              shot: TINY_PNG_DATA_URL,
              afterShot: TINY_PNG_DATA_URL,
              pastedShot: TINY_PNG_DATA_URL,
            },
          ],
        },
      }),
    });
    assert.equal(res1.status, 200);
    assert.equal(host.mod.globalPending.snapshot.pins.length, 1);
    const p1 = host.mod.globalPending.snapshot.pins[0];
    assert.ok(p1.screenshotPath, "primary screenshotPath preserved");
    assert.equal(p1.afterShotPath, undefined, "identical afterShot must be deduplicated");
    assert.equal(p1.pastedShotPath, undefined, "identical pastedShot must be deduplicated");

    const res2 = await fetch(`${host.base}/.lr/bridge`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({
        type: "annotations.submit",
        payload: {
          pageUrl: "http://127.0.0.1:3000/dedup",
          pageTitle: "Dedup Page",
          screenshot: TINY_JPEG_DATA_URL,
          annotations: [
            {
              id: "pin-draw-1",
              kind: "draw",
              tag: "canvas",
              selector: "canvas:drawing",
              comment: "Sketch",
              shot: TINY_JPEG_DATA_URL,
            },
            {
              id: "pin-comment-2",
              kind: "comment",
              tag: "h2",
              selector: "h2.title",
              comment: "Check spacing",
              shot: TINY_PNG_DATA_URL_2,
            },
          ],
        },
      }),
    });
    assert.equal(res2.status, 200);
    assert.ok(host.mod.globalPending.snapshot.screenshotPath, "draw batch has viewport screenshotPath");

    const resSync = await fetch(`${host.base}/.lr/bridge`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({
        type: "annotations.submit",
        payload: {
          pageUrl: "http://127.0.0.1:3000/dedup",
          pageTitle: "Dedup Page",
          screenshot: TINY_PNG_DATA_URL,
          annotations: [
            {
              id: "pin-draw-1",
              kind: "draw",
              tag: "canvas",
              selector: "canvas:drawing",
              comment: "Sketch updated",
            },
            {
              id: "pin-comment-2",
              kind: "comment",
              tag: "h2",
              selector: "h2.title",
              comment: "Check spacing",
              shot: TINY_PNG_DATA_URL_2,
            },
          ],
        },
      }),
    });
    assert.equal(resSync.status, 200);
    const syncedDraw = host.mod.globalPending.snapshot.pins.find((p) => p.id === "pin-draw-1");
    assert.equal(syncedDraw.screenshotPath, host.mod.globalPending.snapshot.screenshotPath, "single draw pin must stay synced with snapshot.screenshotPath");

    const rmRes = await fetch(`${host.base}/.lr/pending/remove-pin`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ sessionId: "", pinId: "pin-draw-1" }),
    });
    assert.equal(rmRes.status, 200);
    assert.equal(host.mod.globalPending.snapshot.screenshotPath, null, "removing the last draw pin must clear stale snapshot.screenshotPath");

    const userMsg = { id: "u-dedup", role: "user", source: { kind: "user" }, content: [{ type: "text", text: "Fix" }] };
    const entered = await host.mod.attachPending({ id: "sess-dedup" }, undefined, [userMsg], async () => ({
      kind: "enter",
      messages: [userMsg],
    }));
    const ann = entered.messages[1];
    assert.equal(ann.source.screenshotPath, "", "attached message must have no stale viewport screenshot after draw pin removal");
    assert.equal(ann.source.pins.length, 1);
    assert.ok(ann.source.pins[0].screenshotPath !== "", "remaining comment pin keeps its single crop screenshot");
    assert.equal(ann.content[0].text.includes("Viewport screenshot:"), false, "context text must not include removed draw viewport screenshot");
  } finally {
    await new Promise((resolve) => host.server.close(resolve));
  }
});









