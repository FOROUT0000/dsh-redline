import test from "node:test";
import assert from "node:assert/strict";
import {
  clampViewportClipRect,
  captureNativeFrame,
  attachScreenCaptureStream,
  hasActiveScreenCapture,
  stopScreenCapture,
  getNativeCaptureInfo,
  resetNativeCaptureState,
} from "./native-capture.js";
import { captureElementCrop, captureViewportWithSketch, captureViewportBackdrop } from "./capture.js";

const FAKE_JPEG = "data:image/jpeg;base64,RkFLRV9OQVRJVkVfSlBFRw==";

function installMockDom({ hostVisibility = "", bridgeSend = null, bridgeMode = "direct", html2canvasImpl = null } = {}) {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevImage = globalThis.Image;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevImageCapture = globalThis.ImageCapture;

  const hostNode = {
    id: "dsh-redline-host",
    style: { visibility: hostVisibility },
  };
  const visibilityLog = [];
  const origStyle = hostNode.style;
  hostNode.style = new Proxy(origStyle, {
    set(target, prop, value) {
      if (prop === "visibility") visibilityLog.push(value);
      target[prop] = value;
      return true;
    },
  });

  const createdCanvases = [];
  const makeCanvas = () => {
    const drawCalls = [];
    const canvas = {
      width: 0,
      height: 0,
      drawCalls,
      getContext() {
        return {
          drawImage(...args) {
            drawCalls.push(args);
          },
          getImageData(px = 0, py = 0) {
            return { data: new Uint8ClampedArray([(px * 13 + 40) & 255, (py * 7 + 80) & 255, 190, 255]) };
          },
          putImageData() {},
          fillRect() {},
          strokeRect() {},
        };
      },
      toDataURL(type) {
        return `data:${type || "image/jpeg"};base64,Q0FOVkFTX09VVA==`;
      },
    };
    createdCanvases.push(canvas);
    return canvas;
  };

  class MockImage {
    set src(val) {
      this._src = val;
      this.naturalWidth = 1440;
      this.naturalHeight = 900;
      this.width = 1440;
      this.height = 900;
      queueMicrotask(() => {
        if (typeof this.onload === "function") this.onload();
      });
    }
    get src() {
      return this._src;
    }
  }

  globalThis.Image = MockImage;
  globalThis.requestAnimationFrame = (cb) => {
    queueMicrotask(() => cb(Date.now()));
    return 1;
  };
  globalThis.document = {
    documentElement: { scrollWidth: 1440, scrollHeight: 2000 },
    body: { scrollWidth: 1440, scrollHeight: 2000 },
    getElementById(id) {
      return id === "dsh-redline-host" ? hostNode : null;
    },
    createElement(tag) {
      if (tag === "canvas") return makeCanvas();
      if (tag === "video") {
        return {
          muted: false,
          playsInline: false,
          srcObject: null,
          videoWidth: 1440,
          videoHeight: 900,
          async play() {},
          pause() {},
        };
      }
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
    __LR_BRIDGE__: bridgeSend ? { mode: bridgeMode, send: bridgeSend } : undefined,
    html2canvas: html2canvasImpl || undefined,
  };

  return {
    hostNode,
    visibilityLog,
    createdCanvases,
    restore() {
      resetNativeCaptureState();
      globalThis.window = prevWindow;
      globalThis.document = prevDocument;
      globalThis.Image = prevImage;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.ImageCapture = prevImageCapture;
    },
  };
}

test("clampViewportClipRect clamps padding boxes inside viewport and rejects off-screen rects", () => {
  assert.deepEqual(
    clampViewportClipRect({ x: -30, y: 100, width: 200, height: 150 }, { width: 1280, height: 800 }),
    { x: 0, y: 100, width: 170, height: 150 }
  );
  assert.equal(
    clampViewportClipRect({ x: 1400, y: 100, width: 120, height: 80 }, { width: 1280, height: 800 }),
    null
  );
});

test("captureNativeFrame hides overlay host during bridge capture, restores visibility, and caches unavailable probes", async () => {
  resetNativeCaptureState();
  const bridgeCalls = [];
  const env = installMockDom({
    bridgeSend: async (type, payload) => {
      bridgeCalls.push({ type, payload });
      assert.equal(env.hostNode.style.visibility, "hidden", "overlay host must be hidden while native frame is captured");
      return { ok: true, engine: "electron-capture-page", dataUrl: FAKE_JPEG, clipped: true, width: 320, height: 180 };
    },
  });

  try {
    const res = await captureNativeFrame({
      rect: { x: 100, y: 120, width: 320, height: 180 },
      viewport: { width: 1440, height: 900, dpr: 2 },
      quality: 0.85,
    });
    assert.equal(res.engine, "electron-capture-page");
    assert.equal(res.clipped, true);
    assert.equal(res.dataUrl, FAKE_JPEG);
    assert.equal(env.hostNode.style.visibility, "", "overlay host visibility must be restored after capture");
    assert.deepEqual(env.visibilityLog, ["hidden", ""]);
    assert.equal(bridgeCalls.length, 1);
    assert.equal(bridgeCalls[0].type, "capture.viewport");
    assert.equal(getNativeCaptureInfo().lastEngine, "electron-capture-page");
  } finally {
    env.restore();
  }
});

test("captureElementCrop, captureViewportWithSketch, and captureViewportBackdrop bypass html2canvas when native bridge succeeds", async () => {
  resetNativeCaptureState();
  let h2cCalled = false;
  const env = installMockDom({
    bridgeSend: async (type, payload) => {
      assert.equal(type, "capture.viewport");
      return {
        ok: true,
        engine: "cdp",
        dataUrl: FAKE_JPEG,
        clipped: Boolean(payload.rect),
        width: payload.rect ? payload.rect.width : 1440,
        height: payload.rect ? payload.rect.height : 900,
      };
    },
    html2canvasImpl: async () => {
      h2cCalled = true;
      throw new Error("html2canvas must NOT be called when native capture succeeds");
    },
  });

  try {
    const el = {
      nodeType: 1,
      parentElement: null,
      getBoundingClientRect: () => ({ left: 200, top: 150, right: 440, bottom: 230, width: 240, height: 80 }),
    };
    const crop = await captureElementCrop(el, { padding: 40 });
    assert.ok(crop);
    assert.equal(crop.engine, "cdp");
    assert.equal(crop.offsetX, 40);
    assert.equal(crop.offsetY, 40);
    assert.equal(crop.elWidth, 240);
    assert.equal(crop.elHeight, 80);
    assert.equal(h2cCalled, false);

    const drawShot = await captureViewportWithSketch(FAKE_JPEG, { preset: "balanced" });
    assert.ok(drawShot);
    assert.equal(drawShot.engine, "cdp");
    assert.equal(h2cCalled, false);

    const backdrop = await captureViewportBackdrop({ scale: 0.25 });
    assert.ok(backdrop);
    assert.equal(backdrop.engine, "cdp");
    assert.equal(backdrop.canvas.width, 360);
    assert.equal(backdrop.canvas.height, 225);
    assert.equal(h2cCalled, false);
  } finally {
    env.restore();
  }
});

test("captureElementCrop crops unclipped native viewport image strictly to padded element bounds and falls back to html2canvas when native is unavailable", async () => {
  resetNativeCaptureState();
  let h2cCalls = 0;
  let returnNative = true;
  const env = installMockDom({
    bridgeSend: async () => {
      if (returnNative) {
        return { ok: true, engine: "electron-capture-page", dataUrl: FAKE_JPEG, clipped: false, width: 1440, height: 900 };
      }
      return { ok: true, unavailable: true, engine: null };
    },
    html2canvasImpl: async () => {
      h2cCalls += 1;
      return {
        width: 320,
        height: 160,
        toDataURL: () => "data:image/jpeg;base64,SDJDX0ZBTExCQUNL",
      };
    },
  });

  try {
    const el = {
      nodeType: 1,
      parentElement: null,
      getBoundingClientRect: () => ({ left: 100, top: 120, right: 300, bottom: 200, width: 200, height: 80 }),
    };
    const nativeCropped = await captureElementCrop(el, { padding: 20 });
    assert.ok(nativeCropped);
    assert.equal(nativeCropped.engine, "electron-capture-page");
    assert.equal(h2cCalls, 0);
    // First canvas should have cropped [80, 100, 240, 120] from the 1440x900 native image
    const cropDraw = env.createdCanvases[0].drawCalls[0];
    assert.equal(cropDraw[1], 80);
    assert.equal(cropDraw[2], 100);
    assert.equal(cropDraw[3], 240);
    assert.equal(cropDraw[4], 120);

    // Now simulate native unavailable -> seamless html2canvas fallback
    resetNativeCaptureState();
    returnNative = false;
    const fallbackCrop = await captureElementCrop(el, { padding: 20 });
    assert.ok(fallbackCrop);
    assert.equal(fallbackCrop.engine, "html2canvas");
    assert.equal(h2cCalls, 1);
  } finally {
    env.restore();
  }
});

test("captureNativeFrame uses active Screen Capture stream via ImageCapture when bridge is unavailable", async () => {
  resetNativeCaptureState();
  let bitmapClosed = false;
  const env = installMockDom({
    bridgeSend: async () => ({ ok: true, unavailable: true, engine: null }),
  });

  try {
    globalThis.ImageCapture = class MockImageCapture {
      async grabFrame() {
        return {
          width: 1440,
          height: 900,
          close() {
            bitmapClosed = true;
          },
        };
      }
    };
    const mockTrack = {
      readyState: "live",
      addEventListener() {},
      stop() {
        this.readyState = "ended";
      },
    };
    const mockStream = {
      getVideoTracks: () => [mockTrack],
      getTracks: () => [mockTrack],
    };

    const attached = await attachScreenCaptureStream(mockStream, { owned: true });
    assert.equal(attached, true);
    assert.equal(hasActiveScreenCapture(), true);

    const frame = await captureNativeFrame({
      rect: { x: 50, y: 60, width: 300, height: 200 },
      viewport: { width: 1440, height: 900 },
    });
    assert.ok(frame);
    assert.equal(frame.engine, "screen-capture");
    assert.equal(frame.clipped, true);
    assert.equal(bitmapClosed, true);

    stopScreenCapture();
    assert.equal(hasActiveScreenCapture(), false);
  } finally {
    env.restore();
  }
});

test("captureNativeFrame delegates visibility to host in client bridge mode so dock never disappears across bridge queue", async () => {
  resetNativeCaptureState();
  const payloads = [];
  const env = installMockDom({
    bridgeMode: "client",
    bridgeSend: async (type, payload) => {
      assert.equal(type, "capture.viewport");
      payloads.push(payload);
      assert.equal(env.hostNode.style.visibility, "", "guest must NOT hide #dsh-redline-host in client bridge mode");
      return { ok: true, engine: "electron-capture-page", dataUrl: FAKE_JPEG, clipped: true, width: 220, height: 100 };
    },
  });

  try {
    const res = await captureNativeFrame({
      rect: { x: 40, y: 50, width: 220, height: 100 },
      viewport: { width: 1440, height: 900, dpr: 2 },
      timeoutMs: 1200,
    });
    assert.ok(res && res.dataUrl === FAKE_JPEG);
    assert.deepEqual(env.visibilityLog, []);
    assert.equal(payloads.length, 1);
    assert.equal(payloads[0].hostManagesVisibility, true);
  } finally {
    env.restore();
  }
});

test("captureNativeFrame enforces strict timeoutMs when bridge capture hangs and restores visibility", async () => {
  resetNativeCaptureState();
  const env = installMockDom({
    bridgeMode: "direct",
    bridgeSend: () => new Promise(() => {}),
  });

  try {
    const started = Date.now();
    const res = await captureNativeFrame({
      rect: { x: 10, y: 10, width: 120, height: 80 },
      viewport: { width: 1440, height: 900 },
      timeoutMs: 120,
    });
    const elapsed = Date.now() - started;
    assert.equal(res, null);
    assert.ok(elapsed < 1200, `expected bounded timeout cut-off, got ${elapsed}ms`);
    assert.equal(env.hostNode.style.visibility, "", "host visibility must be restored after timeout");
  } finally {
    env.restore();
  }
});

test("captureNativeFrame hides only overlapping shadow children when clip rect does not intersect dock", async () => {
  resetNativeCaptureState();
  const dockNode = {
    classList: { contains: (c) => c === "rl-dock" },
    style: { visibility: "" },
    getBoundingClientRect: () => ({ left: 460, top: 820, right: 980, bottom: 876, width: 520, height: 56 }),
  };
  const pinsNode = {
    classList: { contains: (c) => c === "rl-pins-layer" },
    style: { visibility: "" },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 1440, bottom: 900, width: 1440, height: 900 }),
  };
  let dockVisDuringCapture = null;
  let pinsVisDuringCapture = null;

  const env = installMockDom({
    bridgeMode: "direct",
    bridgeSend: async () => {
      dockVisDuringCapture = dockNode.style.visibility;
      pinsVisDuringCapture = pinsNode.style.visibility;
      return { ok: true, engine: "cdp", dataUrl: FAKE_JPEG, clipped: true, width: 200, height: 100 };
    },
  });
  env.hostNode.shadowRoot = {
    getElementById: (id) => (id === "rl-root" ? { children: [dockNode, pinsNode] } : null),
  };

  try {
    const res = await captureNativeFrame({
      rect: { x: 60, y: 80, width: 200, height: 100 },
      viewport: { width: 1440, height: 900 },
    });
    assert.ok(res && res.dataUrl === FAKE_JPEG);
    assert.equal(dockVisDuringCapture, "", "non-overlapping dock must stay visible during clipped capture");
    assert.equal(pinsVisDuringCapture, "hidden", "pins layer must be hidden during clipped capture");
    assert.equal(pinsNode.style.visibility, "", "pins layer must be restored after capture");
  } finally {
    env.restore();
  }
});

test("captureElementCrop with nativeOnly skips html2canvas fallback when native capture is unavailable", async () => {
  resetNativeCaptureState();
  let h2cCalled = false;
  const env = installMockDom({
    bridgeSend: async () => ({ ok: true, unavailable: true, engine: null }),
    html2canvasImpl: async () => {
      h2cCalled = true;
      return { width: 100, height: 100, toDataURL: () => FAKE_JPEG };
    },
  });

  try {
    const el = {
      nodeType: 1,
      parentElement: null,
      getBoundingClientRect: () => ({ left: 80, top: 80, right: 240, bottom: 160, width: 160, height: 80 }),
    };
    const res = await captureElementCrop(el, { nativeOnly: true, timeoutMs: 400 });
    assert.equal(res, null);
    assert.equal(h2cCalled, false, "nativeOnly must never trigger slow html2canvas fallback");
  } finally {
    env.restore();
  }
});

test("captureNativeFrame downscales ScreenCapture directly to maxEdge in a single pass for Micro-Repro keyframes", async () => {
  resetNativeCaptureState();
  const env = installMockDom({
    bridgeSend: async () => ({ ok: true, unavailable: true, engine: null }),
  });

  try {
    globalThis.ImageCapture = class MockImageCapture {
      async grabFrame() {
        return { width: 1440, height: 900, close() {} };
      }
    };
    const mockTrack = { readyState: "live", addEventListener() {}, stop() { this.readyState = "ended"; } };
    const mockStream = { getVideoTracks: () => [mockTrack], getTracks: () => [mockTrack] };
    await attachScreenCaptureStream(mockStream, { owned: true });

    const frame = await captureNativeFrame({
      viewport: { width: 1440, height: 900 },
      quality: 0.58,
      maxEdge: 360,
    });
    assert.ok(frame);
    assert.equal(frame.engine, "screen-capture");
    assert.equal(frame.width, 360);
    assert.equal(frame.height, 225);
    assert.equal(env.createdCanvases.length, 1);
    assert.equal(env.createdCanvases[0].width, 360);
    assert.equal(env.createdCanvases[0].height, 225);
  } finally {
    env.restore();
  }
});

test("captureNativeFrame with ignoreBackoff bypasses transient bridge backoff after an earlier failure", async () => {
  resetNativeCaptureState();
  let calls = 0;
  const env = installMockDom({
    bridgeMode: "client",
    bridgeSend: async () => {
      calls += 1;
      if (calls === 1) {
        return { ok: true, unavailable: true, engine: null };
      }
      return { ok: true, engine: "electron-capture-page", dataUrl: FAKE_JPEG, clipped: false, width: 1440, height: 900 };
    },
  });

  try {
    const first = await captureNativeFrame({ viewport: { width: 1440, height: 900 } });
    assert.equal(first, null, "first failing probe arms client backoff");
    assert.equal(calls, 1);

    const skipped = await captureNativeFrame({ viewport: { width: 1440, height: 900 } });
    assert.equal(skipped, null, "normal probe respects backoff window");
    assert.equal(calls, 1);

    const recovered = await captureNativeFrame({ viewport: { width: 1440, height: 900 }, ignoreBackoff: true });
    assert.ok(recovered && recovered.dataUrl === FAKE_JPEG, "explicit draw capture with ignoreBackoff must bypass backoff");
    assert.equal(calls, 2);
  } finally {
    env.restore();
  }
});

test("captureNativeFrame does not poison client-mode backoff after a transient cold-start timeout", async () => {
  resetNativeCaptureState();
  let calls = 0;
  const env = installMockDom({
    bridgeMode: "client",
    bridgeSend: async () => {
      calls += 1;
      if (calls === 1) {
        return { ok: false, timedOut: true };
      }
      return { ok: true, engine: "electron-capture-page", dataUrl: FAKE_JPEG, clipped: false, width: 1440, height: 900 };
    },
  });

  try {
    const first = await captureNativeFrame({ viewport: { width: 1440, height: 900 } });
    assert.equal(first, null);
    assert.equal(calls, 1);

    const immediateNext = await captureNativeFrame({ viewport: { width: 1440, height: 900 } });
    assert.ok(immediateNext && immediateNext.dataUrl === FAKE_JPEG, "transient client timeout must not block the very next capture");
    assert.equal(calls, 2);
  } finally {
    env.restore();
  }
});

test("captureViewportWithSketch retries past an initial uniform gray native frame and rejects uniform html2canvas fallback in client mode", async () => {
  resetNativeCaptureState();
  const FAKE_GRAY = "data:image/jpeg;base64,R1JBWV9GTEFU";
  const FAKE_REAL = "data:image/jpeg;base64,UkVBTF9QQUdF";
  let nativeCalls = 0;

  const env = installMockDom({
    bridgeMode: "client",
    bridgeSend: async () => {
      nativeCalls += 1;
      return {
        ok: true,
        engine: "electron-capture-page",
        dataUrl: nativeCalls === 1 ? FAKE_GRAY : FAKE_REAL,
        clipped: false,
        width: 1440,
        height: 900,
      };
    },
  });

  const makeRectImageData = (sx, sy, sw, sh, isReal) => {
    const w = Math.max(1, sw || 1), h = Math.max(1, sh || 1);
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const o = (y * w + x) * 4;
        if (isReal) {
          data[o] = ((sx + x) * 13) & 255;
          data[o + 1] = ((sy + y) * 7) & 255;
          data[o + 2] = 190;
          data[o + 3] = 255;
        } else {
          data[o] = 128; data[o + 1] = 128; data[o + 2] = 128; data[o + 3] = 255;
        }
      }
    }
    return { data };
  };

  // Override canvas getImageData so FAKE_GRAY renders flat gray (128,128,128) and FAKE_REAL renders varied pixels
  const origCreate = globalThis.document.createElement.bind(globalThis.document);
  globalThis.document.createElement = (tag) => {
    const node = origCreate(tag);
    if (tag === "canvas") {
      let drawnSrc = "";
      node.getContext = () => ({
        drawImage(src) {
          if (src && typeof src.src === "string") drawnSrc = src.src;
        },
        getImageData(px, py, sw, sh) {
          return makeRectImageData(px, py, sw, sh, drawnSrc === FAKE_REAL);
        },
        fillRect() {},
        strokeRect() {},
      });
    }
    return node;
  };

  try {
    const recovered = await captureViewportWithSketch("data:image/png;base64,U0tFVENI", { preset: "balanced" });
    assert.ok(recovered && recovered.engine === "electron-capture-page");
    assert.equal(nativeCalls, 2, "must retry when first cold native frame is uniform flat gray");

    // Now test uniform gray html2canvas fallback in client mode -> must return null so host enrichment runs natively
    globalThis.window.__LR_BRIDGE__ = {
      mode: "client",
      send: async () => ({ ok: true, unavailable: true, engine: null }),
    };
    globalThis.window.html2canvas = async () => ({
      width: 1440,
      height: 900,
      getContext: () => ({
        getImageData: (px, py, sw, sh) => makeRectImageData(px, py, sw, sh, false),
        drawImage() {},
      }),
      toDataURL: () => FAKE_GRAY,
    });
    const rejected = await captureViewportWithSketch("data:image/png;base64,U0tFVENI", { preset: "balanced" });
    assert.equal(rejected, null, "uniform flat gray html2canvas canvas must be rejected in client mode so host captures natively");
  } finally {
    env.restore();
  }
});

test("captureElementCrop uses fallbackRect when the commented target collapses to 0x0 while typing", async () => {
  resetNativeCaptureState();
  const capturedClips = [];
  const env = installMockDom({
    bridgeMode: "client",
    bridgeSend: async (_type, payload) => {
      capturedClips.push(payload.rect);
      return { ok: true, engine: "electron-capture-page", dataUrl: FAKE_JPEG, clipped: true, width: 300, height: 140 };
    },
  });

  try {
    const collapsedEl = {
      nodeType: 1,
      parentElement: null,
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }),
    };
    const res = await captureElementCrop(collapsedEl, {
      padding: 40,
      fallbackRect: { left: 160, top: 200, width: 220, height: 60 },
    });
    assert.ok(res && res.dataUrl, "comment crop must still succeed via fallbackRect when element unmounts/collapses");
    assert.equal(res.engine, "electron-capture-page");
    assert.equal(capturedClips.length, 1);
    assert.equal(capturedClips[0].x, 120);
    assert.equal(capturedClips[0].y, 160);
    assert.equal(capturedClips[0].width, 300);
    assert.equal(capturedClips[0].height, 140);
  } finally {
    env.restore();
  }
});

test("captureViewportWithSketch rejects persistent uniform flat-gray native frames on final attempt and falls back to real html2canvas page + sketch", async () => {
  resetNativeCaptureState();
  const FAKE_GRAY = "data:image/jpeg;base64,R1JBWV9GTEFU";
  const FAKE_SKETCH = "data:image/png;base64,U0tFVENI";
  const FAKE_REAL_H2C = "data:image/jpeg;base64,UkVBTF9IMkNfUEFHRQ==";
  const bridgePayloads = [];
  const h2cDrawnOverlays = [];

  const env = installMockDom({
    bridgeMode: "client",
    bridgeSend: async (_type, payload) => {
      bridgePayloads.push(payload);
      return {
        ok: true,
        engine: "electron-capture-page",
        dataUrl: FAKE_GRAY,
        clipped: false,
        width: 1440,
        height: 900,
      };
    },
  });

  const origCreate = globalThis.document.createElement.bind(globalThis.document);
  globalThis.document.createElement = (tag) => {
    const node = origCreate(tag);
    if (tag === "canvas") {
      node.getContext = () => ({
        drawImage() {},
        getImageData: (_px, _py, sw, sh) => {
          const data = new Uint8ClampedArray(Math.max(1, sw || 1) * Math.max(1, sh || 1) * 4);
          for (let i = 0; i < data.length; i += 4) {
            data[i] = 128; data[i + 1] = 128; data[i + 2] = 128; data[i + 3] = 255;
          }
          return { data };
        },
        fillRect() {},
        strokeRect() {},
      });
    }
    return node;
  };

  globalThis.window.html2canvas = async () => ({
    width: 1440,
    height: 900,
    getContext: () => ({
      getImageData: (px, py, sw, sh) => {
        const w = Math.max(1, sw || 1), h = Math.max(1, sh || 1);
        const data = new Uint8ClampedArray(w * h * 4);
        for (let y = 0; y < h; y += 1) {
          for (let x = 0; x < w; x += 1) {
            const o = (y * w + x) * 4;
            data[o] = ((px + x) * 19) & 255;
            data[o + 1] = ((py + y) * 11) & 255;
            data[o + 2] = 210;
            data[o + 3] = 255;
          }
        }
        return { data };
      },
      drawImage(img) {
        if (img && typeof img.src === "string") h2cDrawnOverlays.push(img.src);
      },
    }),
    toDataURL: () => FAKE_REAL_H2C,
  });

  try {
    const shot = await captureViewportWithSketch(FAKE_SKETCH, { preset: "balanced" });
    assert.equal(bridgePayloads.length, 2, "must attempt native capture twice before falling back");
    assert.equal(bridgePayloads[0].rejectUniform, true, "draw capture must set rejectUniform: true on capture.viewport");
    assert.equal(bridgePayloads[1].rejectUniform, true);
    assert.ok(shot && shot.dataUrl, "must fall back to real html2canvas render instead of returning uniform gray");
    assert.equal(shot.engine, "html2canvas", "must NOT return uniform flat-gray native frame on final attempt");
    assert.deepEqual(h2cDrawnOverlays, [FAKE_SKETCH], "sketch overlay must be composited onto real html2canvas page canvas");
  } finally {
    env.restore();
  }
});



