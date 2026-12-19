import { OVERLAY_HOST_ID } from "./dom.js";

const BRIDGE_NEGATIVE_TTL_MS = 15_000;
const BRIDGE_CLIENT_BACKOFF_MS = 800;

let bridgeUnavailableUntil = 0;
let lastNativeEngine = null;
let screenStream = null;
let screenVideo = null;
let screenStreamOwned = false;

function waitFrames(count = 1) {
  if (typeof globalThis.requestAnimationFrame !== "function") {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let remaining = Math.max(1, count);
    const step = () => {
      remaining -= 1;
      if (remaining <= 0) resolve();
      else globalThis.requestAnimationFrame(step);
    };
    globalThis.requestAnimationFrame(step);
  });
}

function raceBridgeTimeout(promise, ms) {
  let timer = null;
  const budget = Math.max(400, Number(ms) || 2200);
  return Promise.race([
    Promise.resolve(promise),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve({ ok: false, timedOut: true }), budget);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function rectsOverlap(a, b) {
  if (!a || !b) return true;
  return !(
    a.right <= b.x ||
    a.left >= b.x + b.width ||
    a.bottom <= b.y ||
    a.top >= b.y + b.height
  );
}

async function withOverlayHidden(task, { clip = null } = {}) {
  const host = typeof globalThis.document !== "undefined" ? document.getElementById(OVERLAY_HOST_ID) : null;
  const hiddenNodes = [];

  if (host && host.style) {
    const shadowRoot = host.shadowRoot || null;
    const rlRoot = shadowRoot && typeof shadowRoot.getElementById === "function" ? shadowRoot.getElementById("rl-root") : null;
    if (clip && rlRoot && rlRoot.children && rlRoot.children.length > 0) {
      for (const child of Array.from(rlRoot.children)) {
        if (!child || !child.style) continue;
        const cls = typeof child.className === "string" ? child.className : "";
        const alwaysHide =
          cls.includes("rl-reticle-layer") ||
          cls.includes("rl-pins-layer") ||
          cls.includes("rl-draw-canvas") ||
          cls.includes("rl-ref-overlay") ||
          cls.includes("rl-diff-layer");
        let shouldHide = alwaysHide;
        if (!shouldHide && typeof child.getBoundingClientRect === "function") {
          const r = child.getBoundingClientRect();
          if (r && r.width > 0 && r.height > 0 && rectsOverlap(r, clip)) {
            shouldHide = true;
          }
        }
        if (shouldHide && child.style.visibility !== "hidden") {
          hiddenNodes.push({ node: child, prev: child.style.visibility });
          child.style.visibility = "hidden";
        }
      }
    } else if (host.style.visibility !== "hidden") {
      hiddenNodes.push({ node: host, prev: host.style.visibility });
      host.style.visibility = "hidden";
    }
  }

  try {
    if (hiddenNodes.length > 0) {
      await waitFrames(1);
    }
    return await task();
  } finally {
    for (const entry of hiddenNodes) {
      if (entry.node && entry.node.style) {
        entry.node.style.visibility = entry.prev || "";
      }
    }
  }
}

export function clampViewportClipRect(rect, viewport = {}) {
  if (!rect || typeof rect !== "object") return null;
  const vw = Math.max(1, Math.round(Number(viewport.width ?? viewport.w) || (typeof globalThis.window !== "undefined" ? window.innerWidth : 1280)));
  const vh = Math.max(1, Math.round(Number(viewport.height ?? viewport.h) || (typeof globalThis.window !== "undefined" ? window.innerHeight : 800)));
  const rx = Number(rect.x ?? rect.left);
  const ry = Number(rect.y ?? rect.top);
  const rw = Number(rect.width ?? rect.w);
  const rh = Number(rect.height ?? rect.h);
  if (!Number.isFinite(rx) || !Number.isFinite(ry) || !Number.isFinite(rw) || !Number.isFinite(rh)) return null;
  if (rw <= 0 || rh <= 0) return null;

  const x0 = Math.max(0, Math.min(vw - 1, Math.floor(rx)));
  const y0 = Math.max(0, Math.min(vh - 1, Math.floor(ry)));
  const x1 = Math.max(x0 + 1, Math.min(vw, Math.ceil(rx + rw)));
  const y1 = Math.max(y0 + 1, Math.min(vh, Math.ceil(ry + rh)));
  const width = x1 - x0;
  const height = y1 - y0;
  if (width < 4 || height < 4) return null;
  return { x: x0, y: y0, width, height };
}

export function isScreenCaptureSupported() {
  return (
    typeof globalThis.navigator !== "undefined" &&
    Boolean(navigator.mediaDevices) &&
    typeof navigator.mediaDevices.getDisplayMedia === "function"
  );
}

function getActiveVideoTrack(stream) {
  if (!stream || typeof stream.getVideoTracks !== "function") return null;
  const tracks = stream.getVideoTracks();
  return tracks.find((tr) => tr && tr.readyState === "live") || null;
}

export function hasActiveScreenCapture() {
  const external = typeof globalThis.window !== "undefined" ? window.__LR_NATIVE_CAPTURE_STREAM__ : null;
  if (getActiveVideoTrack(external)) return true;
  return Boolean(getActiveVideoTrack(screenStream));
}

export function stopScreenCapture() {
  if (screenStream && screenStreamOwned) {
    try {
      for (const tr of screenStream.getTracks()) tr.stop();
    } catch {
    }
  }
  screenStream = null;
  screenStreamOwned = false;
  if (screenVideo) {
    try {
      screenVideo.pause();
      screenVideo.srcObject = null;
    } catch {
    }
    screenVideo = null;
  }
}

export async function attachScreenCaptureStream(stream, { owned = false } = {}) {
  const track = getActiveVideoTrack(stream);
  if (!track) return false;
  if (screenStream && screenStream !== stream) {
    stopScreenCapture();
  }
  screenStream = stream;
  screenStreamOwned = Boolean(owned);
  track.addEventListener(
    "ended",
    () => {
      if (screenStream === stream) {
        screenStream = null;
        screenStreamOwned = false;
        if (screenVideo) {
          try {
            screenVideo.srcObject = null;
          } catch {
          }
          screenVideo = null;
        }
      }
    },
    { once: true }
  );

  if (typeof globalThis.document !== "undefined" && typeof document.createElement === "function") {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    try {
      await video.play();
    } catch {
    }
    screenVideo = video;
  }
  return true;
}

export async function enableScreenCapture() {
  if (hasActiveScreenCapture()) return true;
  if (!isScreenCaptureSupported()) return false;
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { displaySurface: "browser" },
      audio: false,
      preferCurrentTab: true,
      selfBrowserSurface: "include",
    });
    return await attachScreenCaptureStream(stream, { owned: true });
  } catch {
    return false;
  }
}

async function grabFromScreenCapture({ rect = null, viewport = {}, quality = 0.84, maxEdge = 0 } = {}) {
  const external = typeof globalThis.window !== "undefined" ? window.__LR_NATIVE_CAPTURE_STREAM__ : null;
  const activeStream = getActiveVideoTrack(external) ? external : getActiveVideoTrack(screenStream) ? screenStream : null;
  if (!activeStream) return null;
  const track = getActiveVideoTrack(activeStream);
  if (!track) return null;

  if (typeof globalThis.document === "undefined") return null;
  const hideClip = rect ? clampViewportClipRect(rect, viewport) : null;

  return withOverlayHidden(async () => {
    let source = null;
    let srcW = 0;
    let srcH = 0;
    let closeBitmap = null;

    if (typeof globalThis.ImageCapture === "function") {
      try {
        const ic = new globalThis.ImageCapture(track);
        if (typeof ic.grabFrame === "function") {
          const bmp = await ic.grabFrame();
          if (bmp && bmp.width > 0 && bmp.height > 0) {
            source = bmp;
            srcW = bmp.width;
            srcH = bmp.height;
            closeBitmap = () => {
              try {
                bmp.close?.();
              } catch {
              }
            };
          }
        }
      } catch {
        source = null;
      }
    }

    if (!source) {
      if (activeStream !== screenStream || !screenVideo) {
        await attachScreenCaptureStream(activeStream, { owned: false });
      }
      if (screenVideo && screenVideo.videoWidth > 0 && screenVideo.videoHeight > 0) {
        if (typeof screenVideo.requestVideoFrameCallback === "function") {
          await new Promise((resolve) => {
            const t = setTimeout(resolve, 120);
            screenVideo.requestVideoFrameCallback(() => {
              clearTimeout(t);
              resolve();
            });
          });
        }
        source = screenVideo;
        srcW = screenVideo.videoWidth;
        srcH = screenVideo.videoHeight;
      }
    }

    if (!source || srcW <= 0 || srcH <= 0) return null;

    try {
      const vw = Math.max(1, Number(viewport.width ?? viewport.w) || (typeof globalThis.window !== "undefined" ? window.innerWidth : srcW));
      const vh = Math.max(1, Number(viewport.height ?? viewport.h) || (typeof globalThis.window !== "undefined" ? window.innerHeight : srcH));
      const clip = clampViewportClipRect(rect, { width: vw, height: vh });

      let sx = 0;
      let sy = 0;
      let sw = srcW;
      let sh = srcH;
      if (clip) {
        const scaleX = srcW / vw;
        const scaleY = srcH / vh;
        sx = Math.max(0, Math.floor(clip.x * scaleX));
        sy = Math.max(0, Math.floor(clip.y * scaleY));
        sw = Math.max(1, Math.min(srcW - sx, Math.ceil(clip.width * scaleX)));
        sh = Math.max(1, Math.min(srcH - sy, Math.ceil(clip.height * scaleY)));
      }

      const limit = Number(maxEdge) > 0 ? Number(maxEdge) : 0;
      const longest = Math.max(sw, sh);
      const downscale = limit > 0 && longest > limit ? limit / longest : 1;
      const dw = Math.max(1, Math.round(sw * downscale));
      const dh = Math.max(1, Math.round(sh * downscale));

      const canvas = document.createElement("canvas");
      canvas.width = dw;
      canvas.height = dh;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      if (downscale < 1) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
      }
      ctx.drawImage(source, sx, sy, sw, sh, 0, 0, dw, dh);
      let dataUrl = canvas.toDataURL("image/webp", quality);
      if (typeof dataUrl !== "string" || (!dataUrl.startsWith("data:image/webp;") && !dataUrl.startsWith("data:image/jpeg;"))) {
        dataUrl = canvas.toDataURL("image/jpeg", quality);
      }
      lastNativeEngine = "screen-capture";
      return {
        dataUrl,
        engine: "screen-capture",
        clipped: Boolean(clip),
        width: downscale < 1 ? dw : clip ? clip.width : vw,
        height: downscale < 1 ? dh : clip ? clip.height : vh,
      };
    } finally {
      if (closeBitmap) closeBitmap();
    }
  }, { clip: hideClip });
}

async function grabFromBridge({ rect = null, viewport = {}, quality = 0.84, timeoutMs = 2200, pageUrl = "", ignoreBackoff = false, flushPaint = false, rejectUniform = false } = {}) {
  const bridge = typeof globalThis.window !== "undefined" ? window.__LR_BRIDGE__ : null;
  if (!bridge || typeof bridge.send !== "function") return null;

  const now = Date.now();
  if (!ignoreBackoff && bridgeUnavailableUntil > now) return null;

  const vw = Math.max(1, Number(viewport.width ?? viewport.w) || (typeof globalThis.window !== "undefined" ? window.innerWidth : 1280));
  const vh = Math.max(1, Number(viewport.height ?? viewport.h) || (typeof globalThis.window !== "undefined" ? window.innerHeight : 800));
  const dpr = Number(viewport.dpr) || (typeof globalThis.window !== "undefined" ? window.devicePixelRatio || 1 : 1);
  const clip = clampViewportClipRect(rect, { width: vw, height: vh });
  const jpegQ = Math.max(40, Math.min(98, Math.round((Number(quality) || 0.84) * 100)));
  const url = pageUrl || (typeof globalThis.window !== "undefined" ? window.__LR__?.pageUrl || window.location?.href || "" : "");
  const effectiveTimeoutMs = Math.max(500, Math.min(5000, Number(timeoutMs) || 2200));
  const clientManagedVisibility = bridge.mode === "client";

  const sendCapture = async () => {
    try {
      const response = await raceBridgeTimeout(
        bridge.send("capture.viewport", {
          pageUrl: url,
          rect: clip ? { ...clip, scale: Math.min(2, dpr) } : null,
          viewport: { width: vw, height: vh, dpr },
          quality: jpegQ,
          timeoutMs: effectiveTimeoutMs,
          hostManagesVisibility: clientManagedVisibility,
          flushPaint: Boolean(flushPaint),
          rejectUniform: Boolean(rejectUniform),
        }),
        effectiveTimeoutMs + 600
      );
      if (
        response &&
        response.ok === true &&
        typeof response.dataUrl === "string" &&
        response.dataUrl.startsWith("data:image/")
      ) {
        bridgeUnavailableUntil = 0;
        const engine = typeof response.engine === "string" && response.engine !== "" ? response.engine : "bridge";
        lastNativeEngine = engine;
        return {
          dataUrl: response.dataUrl,
          engine,
          clipped: Boolean(response.clipped),
          width: Number(response.width) || (response.clipped && clip ? clip.width : vw),
          height: Number(response.height) || (response.clipped && clip ? clip.height : vh),
        };
      }
      if (!(clientManagedVisibility && response?.timedOut === true)) {
        const ttl = clientManagedVisibility ? BRIDGE_CLIENT_BACKOFF_MS : BRIDGE_NEGATIVE_TTL_MS;
        bridgeUnavailableUntil = Date.now() + ttl;
      }
      return null;
    } catch {
      const ttl = clientManagedVisibility ? BRIDGE_CLIENT_BACKOFF_MS : BRIDGE_NEGATIVE_TTL_MS;
      bridgeUnavailableUntil = Date.now() + ttl;
      return null;
    }
  };

  // In DeepSeek Harness client mode, lib/client.js hides only overlapping overlay nodes
  // strictly around webview.capturePage() (~20-40ms), avoiding dock disappearance across bridge waits.
  if (clientManagedVisibility) {
    return sendCapture();
  }
  return withOverlayHidden(sendCapture, { clip });
}

export async function captureNativeFrame(options = {}) {
  const viaBridge = await grabFromBridge(options);
  if (viaBridge && viaBridge.dataUrl) {
    return viaBridge;
  }

  if (hasActiveScreenCapture()) {
    const viaScreen = await grabFromScreenCapture(options);
    if (viaScreen && viaScreen.dataUrl) {
      return viaScreen;
    }
  }

  return null;
}

export function getNativeCaptureInfo() {
  return {
    lastEngine: lastNativeEngine,
    screenCaptureActive: hasActiveScreenCapture(),
    screenCaptureSupported: isScreenCaptureSupported(),
  };
}

export function resetNativeCaptureState() {
  bridgeUnavailableUntil = 0;
  lastNativeEngine = null;
  stopScreenCapture();
}
