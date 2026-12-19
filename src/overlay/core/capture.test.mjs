import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {
  SHOT_THUMB_EDGE,
  pasteWorkerSource,
  encodeCanvasToDataUrl,
  encodeCanvasSingle,
  encodeCanvasPair,
  decodePastedImage,
  captureElementCrop,
  trimClipAwayFromDrawer,
  captureViewportShot,
  captureViewportWithSketch,
  loadHtml2Canvas,
  normalizeCssColorToRgba,
  sanitizeCssTextForHtml2Canvas,
  isUniformCanvas,
  getPreferredImageMime,
  resetCaptureEncoderState,
  terminatePasteWorker,
} from "./capture.js";
import { resetNativeCaptureState } from "./native-capture.js";

function installCaptureTestEnv({
  webpSupported = true,
  imageWidth = 1600,
  imageHeight = 1000,
  bridgeSend = null,
  html2canvasImpl = null,
  workerImpl = null,
  enableOffscreen = false,
  enableCreateImageBitmap = false,
} = {}) {
  const prev = {
    window: globalThis.window,
    document: globalThis.document,
    Image: globalThis.Image,
    FileReader: globalThis.FileReader,
    Worker: globalThis.Worker,
    OffscreenCanvas: globalThis.OffscreenCanvas,
    createImageBitmap: globalThis.createImageBitmap,
    URL: globalThis.URL,
    requestAnimationFrame: globalThis.requestAnimationFrame,
  };

  let imageDecodeCount = 0;
  let toDataUrlCalls = [];
  let createdCanvases = [];
  let bitmapDecodeCount = 0;
  let bitmapClosedCount = 0;
  let revokedUrls = [];

  const makeCanvas = (w = 0, h = 0) => {
    const drawCalls = [];
    const canvas = {
      width: w,
      height: h,
      drawCalls,
      getContext() {
        return {
          imageSmoothingEnabled: false,
          imageSmoothingQuality: "low",
          drawImage(...args) {
            drawCalls.push(args);
          },
          fillRect() {},
          strokeRect() {},
        };
      },
      toDataURL(type, quality) {
        toDataUrlCalls.push({ type, quality, width: canvas.width, height: canvas.height });
        if (type === "image/webp" && !webpSupported) {
          return "data:image/png;base64,UE5HX0ZBTExCQUNL";
        }
        const resolved = type || "image/jpeg";
        return `data:${resolved};base64,Q0FOVkFTX09VVA==`;
      },
    };
    createdCanvases.push(canvas);
    return canvas;
  };

  class MockImage {
    set src(val) {
      imageDecodeCount += 1;
      this._src = val;
      this.naturalWidth = imageWidth;
      this.naturalHeight = imageHeight;
      this.width = imageWidth;
      this.height = imageHeight;
      queueMicrotask(() => {
        if (typeof this.onload === "function") this.onload();
      });
    }
    get src() {
      return this._src;
    }
  }

  class MockFileReader {
    readAsDataURL(blob) {
      this.result = `data:${blob?.type || "image/png"};base64,RkFLRV9QTkc=`;
      queueMicrotask(() => {
        if (typeof this.onload === "function") this.onload();
      });
    }
  }

  globalThis.Image = MockImage;
  globalThis.FileReader = MockFileReader;
  globalThis.requestAnimationFrame = (cb) => {
    queueMicrotask(() => cb(Date.now()));
    return 1;
  };
  globalThis.document = {
    documentElement: { scrollWidth: 1440, scrollHeight: 2000 },
    body: { scrollWidth: 1440, scrollHeight: 2000 },
    getElementById() {
      return null;
    },
    createElement(tag) {
      if (tag === "canvas") return makeCanvas();
      return { style: {} };
    },
  };
  globalThis.window = {
    innerWidth: 1440,
    innerHeight: 900,
    scrollX: 0,
    scrollY: 0,
    devicePixelRatio: 2,
    location: { href: "http://127.0.0.1:3000/demo" },
    getComputedStyle() {
      return { position: "static", backgroundColor: "rgb(255, 255, 255)" };
    },
    __LR_BRIDGE__: bridgeSend ? { mode: "direct", send: bridgeSend } : undefined,
    html2canvas: html2canvasImpl || undefined,
  };

  if (workerImpl) {
    globalThis.Worker = workerImpl;
  } else {
    globalThis.Worker = undefined;
  }

  if (enableOffscreen) {
    globalThis.OffscreenCanvas = class MockOffscreenCanvas {
      constructor(w, h) {
        this.width = w;
        this.height = h;
      }
      getContext() {
        return { drawImage() {} };
      }
    };
  } else {
    globalThis.OffscreenCanvas = undefined;
  }

  if (enableCreateImageBitmap) {
    globalThis.createImageBitmap = async () => {
      bitmapDecodeCount += 1;
      return {
        width: imageWidth,
        height: imageHeight,
        close() {
          bitmapClosedCount += 1;
        },
      };
    };
  } else {
    globalThis.createImageBitmap = undefined;
  }

  globalThis.URL = {
    createObjectURL() {
      return "blob:test-worker-url";
    },
    revokeObjectURL(url) {
      revokedUrls.push(url);
    },
  };

  resetCaptureEncoderState();
  resetNativeCaptureState();

  return {
    makeCanvas,
    stats: () => ({
      imageDecodeCount,
      toDataUrlCalls: [...toDataUrlCalls],
      createdCanvases,
      bitmapDecodeCount,
      bitmapClosedCount,
      revokedUrls: [...revokedUrls],
    }),
    restore() {
      resetCaptureEncoderState();
      resetNativeCaptureState();
      globalThis.window = prev.window;
      globalThis.document = prev.document;
      globalThis.Image = prev.Image;
      globalThis.FileReader = prev.FileReader;
      globalThis.Worker = prev.Worker;
      globalThis.OffscreenCanvas = prev.OffscreenCanvas;
      globalThis.createImageBitmap = prev.createImageBitmap;
      globalThis.URL = prev.URL;
      globalThis.requestAnimationFrame = prev.requestAnimationFrame;
    },
  };
}

test("pasteWorkerSource compiles as valid JS and executes single-pass WebP + JPEG fallback in worker sandbox", async () => {
  const src = pasteWorkerSource();
  // Validate syntax via vm.Script
  const script = new vm.Script(src);

  const runWorkerScript = async ({ bmpW, bmpH, webpSupported }) => {
    const messages = [];
    const transfers = [];
    let closed = false;
    const convertCalls = [];

    class FakeOffscreenCanvas {
      constructor(w, h) {
        this.width = w;
        this.height = h;
      }
      getContext() {
        return {
          imageSmoothingEnabled: false,
          imageSmoothingQuality: "low",
          drawImage() {},
        };
      }
      async convertToBlob({ type, quality }) {
        convertCalls.push({ type, quality, width: this.width, height: this.height });
        const actualType = type === "image/webp" && !webpSupported ? "image/png" : type;
        const payload = new Uint8Array([1, 2, 3, 4]);
        return {
          type: actualType,
          async arrayBuffer() {
            return payload.buffer.slice(0);
          },
        };
      }
    }

    const sandbox = {
      self: {
        postMessage(data, transfer) {
          messages.push(data);
          transfers.push(transfer || []);
        },
      },
      OffscreenCanvas: FakeOffscreenCanvas,
      createImageBitmap: async () => ({
        width: bmpW,
        height: bmpH,
        close() {
          closed = true;
        },
      }),
    };
    vm.createContext(sandbox);
    script.runInContext(sandbox);
    await sandbox.self.onmessage({
      data: {
        id: 7,
        blob: { type: "image/png" },
        maxEdge: 1280,
        quality: 0.84,
        thumbEdge: SHOT_THUMB_EDGE,
        thumbQuality: 0.78,
        preferredMime: "image/webp",
      },
    });
    return { msg: messages[0], transfer: transfers[0], closed, convertCalls };
  };

  // Large image with WebP support: 1 full + 1 thumb convertToBlob, both transferred zero-copy
  const webpRun = await runWorkerScript({ bmpW: 2560, bmpH: 1440, webpSupported: true });
  assert.equal(webpRun.closed, true, "ImageBitmap must be closed immediately after draw");
  assert.equal(webpRun.msg.ok, true);
  assert.equal(webpRun.msg.id, 7);
  assert.equal(webpRun.msg.mime, "image/webp");
  assert.equal(webpRun.msg.width, 1280);
  assert.equal(webpRun.msg.height, 720);
  assert.equal(webpRun.msg.sameAsFull, false);
  assert.equal(webpRun.transfer.length, 2, "must transfer both full and thumb ArrayBuffers");
  assert.equal(webpRun.convertCalls.length, 2, "must encode exactly once for full and once for thumb");
  assert.equal(webpRun.convertCalls[0].width, 1280);
  assert.equal(webpRun.convertCalls[1].width, SHOT_THUMB_EDGE);

  // Small image (<= thumbEdge): reuses full buffer with 1 convertToBlob call total
  const smallRun = await runWorkerScript({ bmpW: 320, bmpH: 200, webpSupported: true });
  assert.equal(smallRun.msg.ok, true);
  assert.equal(smallRun.msg.sameAsFull, true);
  assert.equal(smallRun.transfer.length, 1);
  assert.equal(smallRun.convertCalls.length, 1);

  // Unsupported WebP falls back cleanly to image/jpeg
  const jpegRun = await runWorkerScript({ bmpW: 800, bmpH: 600, webpSupported: false });
  assert.equal(jpegRun.msg.ok, true);
  assert.equal(jpegRun.msg.mime, "image/jpeg");
  assert.equal(jpegRun.convertCalls[0].type, "image/webp");
  assert.equal(jpegRun.convertCalls[1].type, "image/jpeg");
  assert.equal(jpegRun.convertCalls[2].type, "image/jpeg", "thumb must skip WebP once JPEG fallback was chosen");
});

test("encodeCanvasToDataUrl prefers image/webp and caches automatic image/jpeg fallback when unsupported", () => {
  const envWebp = installCaptureTestEnv({ webpSupported: true });
  try {
    const c = envWebp.makeCanvas(300, 200);
    const out = encodeCanvasToDataUrl(c, 0.84);
    assert.equal(out.mime, "image/webp");
    assert.ok(out.dataUrl.startsWith("data:image/webp;base64,"));
    assert.equal(getPreferredImageMime(), "image/webp");
    assert.equal(envWebp.stats().toDataUrlCalls.length, 1);
  } finally {
    envWebp.restore();
  }

  const envNoWebp = installCaptureTestEnv({ webpSupported: false });
  try {
    const c = envNoWebp.makeCanvas(300, 200);
    const first = encodeCanvasToDataUrl(c, 0.84);
    assert.equal(first.mime, "image/jpeg");
    assert.ok(first.dataUrl.startsWith("data:image/jpeg;base64,"));
    assert.equal(getPreferredImageMime(), "image/jpeg");

    // Second call goes straight to image/jpeg without re-probing WebP
    const second = encodeCanvasToDataUrl(c, 0.84);
    assert.equal(second.mime, "image/jpeg");
    const calls = envNoWebp.stats().toDataUrlCalls;
    assert.equal(calls.length, 3);
    assert.equal(calls[2].type, "image/jpeg");
  } finally {
    envNoWebp.restore();
  }
});

test("encodeCanvasPair and encodeCanvasSingle perform direct canvas-to-canvas downscale with zero Image re-decodes", () => {
  const env = installCaptureTestEnv({ webpSupported: true });
  try {
    const src = env.makeCanvas(2000, 1000);
    const pair = encodeCanvasPair(src, { maxEdge: 1000, quality: 0.84, thumbEdge: 400, thumbQuality: 0.78 });
    assert.equal(pair.width, 1000);
    assert.equal(pair.height, 500);
    assert.equal(pair.mime, "image/webp");
    assert.ok(pair.dataUrl.startsWith("data:image/webp;base64,"));
    assert.ok(pair.thumbUrl.startsWith("data:image/webp;base64,"));

    const stats = env.stats();
    assert.equal(stats.imageDecodeCount, 0, "must never decode encoded output back through Image");
    assert.equal(stats.toDataUrlCalls.length, 2, "exactly 1 full encode + 1 thumb encode");
    assert.equal(stats.toDataUrlCalls[0].width, 1000);
    assert.equal(stats.toDataUrlCalls[1].width, 400);

    // Small canvas (<= thumbEdge): 0 copies, 1 single encode shared by dataUrl & thumbUrl
    const tiny = env.makeCanvas(300, 180);
    const tinyPair = encodeCanvasPair(tiny, { maxEdge: 1280, quality: 0.84, thumbEdge: 420 });
    assert.equal(tinyPair.dataUrl, tinyPair.thumbUrl);
    assert.equal(env.stats().toDataUrlCalls.length, 3);

    // Single output helper (used by repro keyframes)
    const keyframe = encodeCanvasSingle(src, { maxEdge: 360, quality: 0.58 });
    assert.equal(keyframe.width, 360);
    assert.equal(keyframe.height, 180);
    assert.equal(env.stats().toDataUrlCalls.length, 4);
    assert.equal(env.stats().imageDecodeCount, 0);
  } finally {
    env.restore();
  }
});

test("captureElementCrop eliminates double/triple re-encoding across both native and html2canvas tiers", async () => {
  const FAKE_NATIVE = "data:image/jpeg;base64,RkFLRV9OQVRJVkU=";

  // Tier 1/2 native clipped: 1 single Image decode (was 2), 1 full + 1 thumb encode
  const envNative = installCaptureTestEnv({
    webpSupported: true,
    imageWidth: 1600,
    imageHeight: 900,
    bridgeSend: async () => ({
      ok: true,
      engine: "cdp",
      dataUrl: FAKE_NATIVE,
      clipped: true,
      width: 800,
      height: 450,
    }),
  });
  try {
    const el = {
      nodeType: 1,
      parentElement: null,
      getBoundingClientRect: () => ({ left: 100, top: 100, right: 500, bottom: 300, width: 400, height: 200 }),
    };
    const res = await captureElementCrop(el, { preset: "balanced" });
    assert.ok(res);
    assert.ok(res.dataUrl.startsWith("data:image/webp;base64,"));
    assert.ok(res.thumbUrl.startsWith("data:image/webp;base64,"));
    const st = envNative.stats();
    assert.equal(st.imageDecodeCount, 1, "clipped native capture must decode input dataUrl exactly once");
    assert.equal(st.toDataUrlCalls.length, 2, "must encode once for full and once for thumb");
  } finally {
    envNative.restore();
  }

  // Tier 3 html2canvas: 0 Image decodes (was 2!), 1 full + 1 thumb encode (was 3!)
  let h2cCanvas = null;
  const envH2c = installCaptureTestEnv({
    webpSupported: true,
    bridgeSend: async () => ({ ok: true, unavailable: true, engine: null }),
    html2canvasImpl: async () => {
      h2cCanvas = envH2c.makeCanvas(1800, 900);
      return h2cCanvas;
    },
  });
  try {
    const el = {
      nodeType: 1,
      parentElement: null,
      getBoundingClientRect: () => ({ left: 100, top: 100, right: 600, bottom: 400, width: 500, height: 300 }),
    };
    const res = await captureElementCrop(el, { preset: "balanced", forceHtml2Canvas: true });
    assert.ok(res);
    assert.equal(res.engine, "html2canvas");
    assert.ok(res.dataUrl.startsWith("data:image/webp;base64,"));
    assert.ok(res.thumbUrl.startsWith("data:image/webp;base64,"));
    const st = envH2c.stats();
    assert.equal(st.imageDecodeCount, 0, "html2canvas capture must perform ZERO Image decodes");
    assert.equal(st.toDataUrlCalls.length, 2, "html2canvas capture must perform exactly 1 full + 1 thumb encode");
    assert.equal(st.toDataUrlCalls[0].width, 1280);
    assert.equal(st.toDataUrlCalls[1].width, SHOT_THUMB_EDGE);
  } finally {
    envH2c.restore();
  }
});

test("captureViewportShot and captureViewportWithSketch avoid redundant re-encoding", async () => {
  const env = installCaptureTestEnv({
    webpSupported: true,
    imageWidth: 1440,
    imageHeight: 900,
    bridgeSend: async () => ({ ok: true, unavailable: true, engine: null }),
    html2canvasImpl: async () => env.makeCanvas(1440, 900),
  });
  try {
    const vp = await captureViewportShot({ preset: "balanced", forceHtml2Canvas: true });
    assert.ok(vp && vp.dataUrl.startsWith("data:image/webp;base64,"));
    assert.equal(env.stats().imageDecodeCount, 0);
    assert.equal(env.stats().toDataUrlCalls.length, 2);

    const sketchShot = await captureViewportWithSketch("data:image/png;base64,U0tFVENI", {
      preset: "balanced",
      forceHtml2Canvas: true,
    });
    assert.ok(sketchShot && sketchShot.dataUrl.startsWith("data:image/webp;base64,"));
    // Exactly 1 Image decode (for the sketch overlay itself), never for re-encoding the composited canvas
    assert.equal(env.stats().imageDecodeCount, 1);
    assert.equal(env.stats().toDataUrlCalls.length, 4);
  } finally {
    env.restore();
  }
});

test("decodePastedImage activates pooled OffscreenCanvas Worker and falls back cleanly on CSP errors", async () => {
  const posted = [];
  let workerConstructed = 0;

  class MockWorker {
    constructor(url) {
      workerConstructed += 1;
      this.url = url;
    }
    postMessage(msg) {
      posted.push(msg);
      queueMicrotask(() => {
        if (typeof this.onmessage === "function") {
          const fullBytes = new Uint8Array([82, 73, 70, 70]);
          const thumbBytes = new Uint8Array([87, 69, 66, 80]);
          this.onmessage({
            data: {
              id: msg.id,
              ok: true,
              width: 1280,
              height: 720,
              mime: "image/webp",
              buffer: fullBytes.buffer,
              thumbBuffer: thumbBytes.buffer,
              sameAsFull: false,
            },
          });
        }
      });
    }
    terminate() {}
  }

  const envWorker = installCaptureTestEnv({
    webpSupported: true,
    workerImpl: MockWorker,
    enableOffscreen: true,
    enableCreateImageBitmap: true,
  });
  try {
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });
    const first = await decodePastedImage(blob, 1280, 0.84);
    const second = await decodePastedImage(blob, 1280, 0.84);
    assert.equal(workerConstructed, 1, "worker must be reused across sequential pastes");
    assert.equal(posted.length, 2);
    assert.equal(posted[0].thumbEdge, SHOT_THUMB_EDGE);
    assert.equal(first.mime, "image/webp");
    assert.equal(first.width, 1280);
    assert.equal(first.height, 720);
    assert.ok(first.dataUrl.startsWith("data:image/webp;base64,"));
    assert.ok(first.thumbUrl.startsWith("data:image/webp;base64,"));
    assert.notEqual(first.dataUrl, first.thumbUrl);
    assert.equal(second.mime, "image/webp");
    assert.equal(envWorker.stats().imageDecodeCount, 0, "main-thread Image must not run when Worker succeeds");
    assert.equal(envWorker.stats().toDataUrlCalls.length, 0, "main-thread canvas must not run when Worker succeeds");
    assert.deepEqual(envWorker.stats().revokedUrls, ["blob:test-worker-url"]);
    terminatePasteWorker();
  } finally {
    envWorker.restore();
  }

  // CSP-blocked Worker falls back cleanly to single-pass main-thread createImageBitmap + canvas-to-canvas
  class BlockedWorker {
    constructor() {
      throw new Error("Refused to create a worker from 'blob:...' because it violates CSP");
    }
  }
  const envCsp = installCaptureTestEnv({
    webpSupported: true,
    imageWidth: 1600,
    imageHeight: 900,
    workerImpl: BlockedWorker,
    enableOffscreen: true,
    enableCreateImageBitmap: true,
  });
  try {
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });
    const res = await decodePastedImage(blob, 1280, 0.84);
    assert.ok(res);
    assert.equal(res.mime, "image/webp");
    assert.equal(res.width, 1280);
    assert.equal(res.height, 720);
    assert.ok(res.dataUrl.startsWith("data:image/webp;base64,"));
    assert.ok(res.thumbUrl.startsWith("data:image/webp;base64,"));
    const st = envCsp.stats();
    assert.equal(st.bitmapDecodeCount, 1, "fallback uses createImageBitmap once without FileReader");
    assert.equal(st.bitmapClosedCount, 1, "fallback closes ImageBitmap");
    assert.equal(st.imageDecodeCount, 0, "fallback never decodes encoded output back through Image");
    assert.equal(st.toDataUrlCalls.length, 2, "1 full encode + 1 thumb encode");
  } finally {
    envCsp.restore();
  }
});

test("loadHtml2Canvas resets its cached promise when script load resolves null so later retries succeed", async () => {
  const env = installCaptureTestEnv({ webpSupported: true });
  let scriptAttempts = 0;
  globalThis.document.head = {
    appendChild(script) {
      scriptAttempts += 1;
      queueMicrotask(() => {
        if (scriptAttempts === 2) {
          globalThis.window.html2canvas = async () => env.makeCanvas(640, 400);
        }
        script.onload?.();
      });
    },
  };
  try {
    const first = await loadHtml2Canvas("http://127.0.0.1:3000");
    assert.equal(first, null, "first attempt without window.html2canvas returns null");
    const second = await loadHtml2Canvas("http://127.0.0.1:3000");
    assert.equal(typeof second, "function", "second attempt must retry instead of latching null");
    assert.equal(scriptAttempts, 2);
  } finally {
    env.restore();
  }
});

test("captureViewportWithSketch draws sketch overlay onto exact full canvas bounds", async () => {
  const env = installCaptureTestEnv({
    webpSupported: true,
    imageWidth: 1200,
    imageHeight: 800,
    bridgeSend: async () => ({ ok: true, unavailable: true, engine: null }),
    html2canvasImpl: async () => env.makeCanvas(1440, 900),
  });
  try {
    const shot = await captureViewportWithSketch("data:image/png;base64,U0tFVENI", {
      preset: "balanced",
      forceHtml2Canvas: true,
    });
    assert.ok(shot && shot.dataUrl);
    const pageCanvas = env.stats().createdCanvases[0];
    assert.equal(pageCanvas.drawCalls.length, 1);
    const [, dx, dy, dw, dh] = pageCanvas.drawCalls[0];
    assert.equal(dx, 0);
    assert.equal(dy, 0);
    assert.equal(dw, 1440);
    assert.equal(dh, 900);
  } finally {
    env.restore();
  }
});

test("trimClipAwayFromDrawer keeps element crop padding clear of right-docked .rl-drawer without clipping drawer-covered targets", () => {
  const viewport = { width: 1280, height: 800 };
  const drawerRect = { left: 848, top: 16, right: 1264, bottom: 716, width: 416, height: 700 };

  // Element cleanly left of drawer, but 72px crop padding encroaches into drawer -> trim right edge 10px clear
  const nearRaw = { left: 600, top: 200, right: 810, bottom: 240, width: 210, height: 40 };
  const nearClip = { x: 528, y: 128, width: 354, height: 184 }; // right = 882 > 848
  const trimmedNear = trimClipAwayFromDrawer(nearClip, nearRaw, viewport, drawerRect);
  assert.equal(trimmedNear.x, 528);
  assert.equal(trimmedNear.x + trimmedNear.width, 838, "trimmed clip must stop 10px before drawer left");

  // Full-width header extending under drawer -> trims right tail so drawer stays visible
  const wideRaw = { left: 20, top: 24, right: 1260, bottom: 88, width: 1240, height: 64 };
  const wideClip = { x: 0, y: 0, width: 1280, height: 160 };
  const trimmedWide = trimClipAwayFromDrawer(wideClip, wideRaw, viewport, drawerRect);
  assert.equal(trimmedWide.x + trimmedWide.width, 838);

  // Small button completely underneath the drawer -> keep original clip untouched so target is captured
  const coveredRaw = { left: 960, top: 200, right: 1080, bottom: 240, width: 120, height: 40 };
  const coveredClip = { x: 888, y: 128, width: 264, height: 184 };
  const untouchedCovered = trimClipAwayFromDrawer(coveredClip, coveredRaw, viewport, drawerRect);
  assert.deepEqual(untouchedCovered, coveredClip);
});

test("normalizeCssColorToRgba memoizes repeated colors and sanitizeCssTextForHtml2Canvas runs O(L) without repeated slicing", () => {
  const prevDoc = globalThis.document;
  resetCaptureEncoderState();

  const ctxOpts = [];
  let imageDataCalls = 0;
  let currentFill = "rgba(0, 0, 0, 0)";
  const palette = new Map([
    ["oklch(0.65 0.21 25)", [220, 48, 36, 255]],
    ["color-mix(in oklch, oklch(0.9 0.05 240) 80%, transparent)", [190, 210, 240, 204]],
  ]);

  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, "canvas");
      return {
        width: 0,
        height: 0,
        getContext(kind, opts) {
          ctxOpts.push({ kind, opts });
          return {
            clearRect() {},
            set fillStyle(v) { currentFill = v; },
            get fillStyle() { return currentFill; },
            fillRect() {},
            getImageData() {
              imageDataCalls += 1;
              const rgba = palette.get(currentFill) || [128, 128, 128, 255];
              return { data: new Uint8ClampedArray(rgba) };
            },
          };
        },
      };
    },
  };

  try {
    // Plain supported CSS returns exact same reference without touching canvas
    const plain = ".card { color: rgb(20, 22, 27); background: #fff; }";
    assert.equal(sanitizeCssTextForHtml2Canvas(plain), plain);
    assert.equal(imageDataCalls, 0);

    // Large Tailwind v4-scale stylesheet (~180KB) with 1,000 repeated oklch() + nested color-mix()
    const chunk = ".u { color: oklch(0.65 0.21 25); background: color-mix(in oklch, oklch(0.9 0.05 240) 80%, transparent); border: 1px solid #eee; }\n";
    const hugeCss = chunk.repeat(1000);
    const t0 = performance.now();
    const out = sanitizeCssTextForHtml2Canvas(hugeCss);
    const elapsedMs = performance.now() - t0;

    assert.ok(elapsedMs < 150, `expected linear O(L) sanitization < 150ms, took ${elapsedMs.toFixed(1)}ms`);
    assert.equal(/\b(?:oklch|color-mix)\s*\(/i.test(out), false);
    assert.ok(out.includes("color: rgb(220, 48, 36);"));
    assert.ok(out.includes("background: rgba(190, 210, 240, 0.8);"));
    // Memoization guarantees only 2 getImageData calls across 2,000 total modern color occurrences!
    assert.equal(imageDataCalls, 2, `expected 2 cached getImageData calls, got ${imageDataCalls}`);
    assert.deepEqual(ctxOpts[0], { kind: "2d", opts: { willReadFrequently: true } });

    // Direct repeated calls hit the Map cache
    assert.equal(normalizeCssColorToRgba("oklch(0.65 0.21 25)"), "rgb(220, 48, 36)");
    assert.equal(normalizeCssColorToRgba("  oklch(0.65 0.21 25)  "), "rgb(220, 48, 36)");
    assert.equal(imageDataCalls, 2);
  } finally {
    resetCaptureEncoderState();
    globalThis.document = prevDoc;
  }
});

test("isUniformCanvas uses { willReadFrequently: true } and 1 single getImageData(0, 0, w, h) readback", () => {
  const makePixelCanvas = (w, h, paintFn) => {
    const buf = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const [r, g, b, a] = paintFn(x, y);
        const o = (y * w + x) * 4;
        buf[o] = r; buf[o + 1] = g; buf[o + 2] = b; buf[o + 3] = a;
      }
    }
    const calls = [];
    const ctxOpts = [];
    return {
      width: w,
      height: h,
      calls,
      ctxOpts,
      getContext(kind, opts) {
        ctxOpts.push({ kind, opts });
        return {
          getImageData(sx, sy, sw, sh) {
            calls.push({ sx, sy, sw, sh });
            return { data: buf };
          },
        };
      },
    };
  };

  // Uniform gray canvas (within +/-2 tolerance)
  const uniform = makePixelCanvas(100, 80, (x) => [128 + (x % 2), 128, 128, 255]);
  assert.equal(isUniformCanvas(uniform), true);
  assert.deepEqual(uniform.ctxOpts, [{ kind: "2d", opts: { willReadFrequently: true } }]);
  assert.deepEqual(uniform.calls, [{ sx: 0, sy: 0, sw: 100, sh: 80 }]);

  // Non-uniform canvas (distinct pixel at center probe point (50, 40))
  const varied = makePixelCanvas(100, 80, (x, y) => (x === 50 && y === 40 ? [20, 180, 90, 255] : [255, 255, 255, 255]));
  assert.equal(isUniformCanvas(varied), false);
  assert.equal(varied.calls.length, 1, "must perform exactly 1 full getImageData readback");

  // Canvas smaller than 32px skips readback completely
  const tiny = makePixelCanvas(16, 16, () => [128, 128, 128, 255]);
  assert.equal(isUniformCanvas(tiny), false);
  assert.equal(tiny.calls.length, 0);
});
