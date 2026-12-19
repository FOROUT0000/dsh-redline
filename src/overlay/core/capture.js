import { isOverlayNode, getSameOriginFrameDocument, getViewportRect, OVERLAY_HOST_ID } from "./dom.js";
import { captureNativeFrame, clampViewportClipRect } from "./native-capture.js";

function resolveRedactionPainter(options) {
  if (typeof options?.applyRedactions === "function") return options.applyRedactions;
  const rt = globalThis.__LR_RUNTIME__;
  if (rt && typeof rt.hasModule === "function" && rt.hasModule("core/draw-snap.js")) {
    const mod = rt.req("core/draw-snap.js");
    if (typeof mod?.applyRedactionsToCanvas === "function") return mod.applyRedactionsToCanvas;
  }
  return null;
}

export const CAPTURE_PRESETS = Object.freeze({
  fast: { name: "fast", scale: 1, quality: 0.72, maxEdge: 900 },
  balanced: { name: "balanced", scale: 1.5, quality: 0.84, maxEdge: 1280 },
  crisp: { name: "crisp", scale: 2, quality: 0.92, maxEdge: 1680 },
});

export const SHOT_THUMB_EDGE = 420;

export function capturePresetOf(name) {
  return CAPTURE_PRESETS[name] || CAPTURE_PRESETS.balanced;
}

export function shrinkScale(w, h, maxEdge) {
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return 1;
  if (!Number.isFinite(maxEdge) || maxEdge <= 0) return 1;
  const longest = Math.max(w, h);
  return longest > maxEdge ? maxEdge / longest : 1;
}

export function bufferToBase64(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  if (typeof globalThis.btoa === "function") {
    return globalThis.btoa(binary);
  }
  return Buffer.from(bytes).toString("base64");
}

const PREFERRED_LOSSY_MIME = "image/webp";
const FALLBACK_LOSSY_MIME = "image/jpeg";
const PASTE_WORKER_IDLE_MS = 30000;
const PASTE_WORKER_TIMEOUT_MS = 8000;

let cachedPreferredMime = null;
let pasteWorker = null;
let pasteWorkerDisabled = false;
let pasteWorkerSeq = 0;
let pasteWorkerIdleTimer = null;
const pasteWorkerPending = new Map();

export function getPreferredImageMime() {
  return cachedPreferredMime || PREFERRED_LOSSY_MIME;
}

export function resetPreferredImageMime() {
  cachedPreferredMime = null;
}

export function terminatePasteWorker() {
  if (pasteWorkerIdleTimer) {
    clearTimeout(pasteWorkerIdleTimer);
    pasteWorkerIdleTimer = null;
  }
  if (pasteWorker) {
    try {
      pasteWorker.terminate();
    } catch {
      // Ignore already-terminated worker
    }
    pasteWorker = null;
  }
  if (pasteWorkerPending.size > 0) {
    for (const entry of pasteWorkerPending.values()) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.reject(new Error("Paste worker terminated"));
    }
    pasteWorkerPending.clear();
  }
}

export function resetCaptureEncoderState() {
  cachedPreferredMime = null;
  pasteWorkerDisabled = false;
  pasteWorkerSeq = 0;
  cCache.clear();
  cCtx = null;
  terminatePasteWorker();
}

export function encodeCanvasToDataUrl(canvas, quality = 0.84, preferredMime = null) {
  if (!canvas || typeof canvas.toDataURL !== "function") {
    return { dataUrl: "", mime: FALLBACK_LOSSY_MIME };
  }
  const want = preferredMime || cachedPreferredMime || PREFERRED_LOSSY_MIME;
  if (want === PREFERRED_LOSSY_MIME) {
    try {
      const out = canvas.toDataURL(PREFERRED_LOSSY_MIME, quality);
      if (typeof out === "string" && out.startsWith("data:image/webp;")) {
        if (!preferredMime) cachedPreferredMime = PREFERRED_LOSSY_MIME;
        return { dataUrl: out, mime: PREFERRED_LOSSY_MIME };
      }
      if (typeof out === "string" && out.startsWith("data:image/jpeg;")) {
        return { dataUrl: out, mime: FALLBACK_LOSSY_MIME };
      }
    } catch {
      // Fall back to JPEG below
    }
    if (!preferredMime) cachedPreferredMime = FALLBACK_LOSSY_MIME;
    const jpegUrl = canvas.toDataURL(FALLBACK_LOSSY_MIME, quality);
    return { dataUrl: jpegUrl, mime: FALLBACK_LOSSY_MIME };
  }
  const out = canvas.toDataURL(want, quality);
  return { dataUrl: out, mime: want };
}

function drawResizedCanvas(source, srcW, srcH, maxEdge, cropRect = null, readback = false) {
  if (!source || typeof globalThis.document === "undefined") return null;
  const effW = cropRect ? cropRect.sw : srcW;
  const effH = cropRect ? cropRect.sh : srcH;
  if (effW <= 0 || effH <= 0) return null;
  const scale = maxEdge > 0 ? shrinkScale(effW, effH, maxEdge) : 1;
  const dw = Math.max(1, Math.round(effW * scale));
  const dh = Math.max(1, Math.round(effH * scale));
  if (!cropRect && typeof source.toDataURL === "function" && dw === srcW && dh === srcH) {
    return source;
  }
  const canvas = document.createElement("canvas");
  canvas.width = dw;
  canvas.height = dh;
  const ctx = readback ? canvas.getContext("2d", { willReadFrequently: true }) : canvas.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if (cropRect) {
    ctx.drawImage(source, cropRect.sx, cropRect.sy, cropRect.sw, cropRect.sh, 0, 0, dw, dh);
  } else {
    ctx.drawImage(source, 0, 0, dw, dh);
  }
  return canvas;
}

export function encodeCanvasSingle(sourceCanvas, { maxEdge = 0, quality = 0.84, mime = null } = {}) {
  if (!sourceCanvas) return { dataUrl: "", width: 0, height: 0, mime: FALLBACK_LOSSY_MIME };
  const srcW = Number(sourceCanvas.width) || 0;
  const srcH = Number(sourceCanvas.height) || 0;
  const targetCanvas =
    srcW > 0 && srcH > 0 && maxEdge > 0 && shrinkScale(srcW, srcH, maxEdge) < 1
      ? drawResizedCanvas(sourceCanvas, srcW, srcH, maxEdge) || sourceCanvas
      : sourceCanvas;
  const encoded = encodeCanvasToDataUrl(targetCanvas, quality, mime);
  return {
    dataUrl: encoded.dataUrl,
    width: Number(targetCanvas.width) || srcW,
    height: Number(targetCanvas.height) || srcH,
    mime: encoded.mime,
  };
}

export function encodeCanvasPair(
  sourceCanvas,
  {
    maxEdge = 0,
    quality = 0.84,
    thumbEdge = SHOT_THUMB_EDGE,
    thumbQuality = 0.78,
    mime = null,
  } = {}
) {
  if (!sourceCanvas) {
    return { dataUrl: "", thumbUrl: "", width: 0, height: 0, mime: FALLBACK_LOSSY_MIME };
  }
  const srcW = Number(sourceCanvas.width) || 0;
  const srcH = Number(sourceCanvas.height) || 0;
  const fullCanvas =
    srcW > 0 && srcH > 0 && maxEdge > 0 && shrinkScale(srcW, srcH, maxEdge) < 1
      ? drawResizedCanvas(sourceCanvas, srcW, srcH, maxEdge) || sourceCanvas
      : sourceCanvas;
  const full = encodeCanvasToDataUrl(fullCanvas, quality, mime);
  const fw = Number(fullCanvas.width) || srcW;
  const fh = Number(fullCanvas.height) || srcH;
  let thumbUrl = full.dataUrl;
  if (thumbEdge > 0 && Math.max(fw, fh) > thumbEdge) {
    const thumbCanvas = drawResizedCanvas(fullCanvas, fw, fh, thumbEdge);
    if (thumbCanvas) {
      thumbUrl = encodeCanvasToDataUrl(thumbCanvas, thumbQuality, full.mime).dataUrl;
    }
  }
  return {
    dataUrl: full.dataUrl,
    thumbUrl,
    width: fw,
    height: fh,
    mime: full.mime,
  };
}

function encodeImageSourcePair(
  source,
  srcW,
  srcH,
  {
    maxEdge = 0,
    quality = 0.84,
    thumbEdge = SHOT_THUMB_EDGE,
    thumbQuality = 0.78,
    cropRect = null,
    mime = null,
  } = {}
) {
  const fullCanvas = drawResizedCanvas(source, srcW, srcH, maxEdge, cropRect);
  if (!fullCanvas) return null;
  return encodeCanvasPair(fullCanvas, {
    maxEdge: 0,
    quality,
    thumbEdge,
    thumbQuality,
    mime,
  });
}

export function pasteWorkerSource() {
  return `const encodeOffscreen=async(c,m,q=0.84)=>{const w=m||"image/webp";if(w==="image/webp"){try{const b=await c.convertToBlob({type:"image/webp",quality:q});if(b&&b.type==="image/webp")return{blob:b,mime:"image/webp"}}catch{}}const fm=w==="image/webp"?"image/jpeg":w;const o=await c.convertToBlob({type:fm,quality:q});return{blob:o,mime:(o&&o.type)||fm}};self.onmessage=async(ev)=>{const msg=ev.data||{};const id=msg.id;let bmp=null;try{const{blob,maxEdge,quality,thumbEdge,thumbQuality,preferredMime}=msg;bmp=await createImageBitmap(blob);const longest=Math.max(bmp.width,bmp.height);const scale=maxEdge>0&&longest>maxEdge?maxEdge/longest:1;const w=Math.max(1,Math.round(bmp.width*scale));const h=Math.max(1,Math.round(bmp.height*scale));const fc=new OffscreenCanvas(w,h);const fctx=fc.getContext("2d");fctx.imageSmoothingEnabled=true;fctx.imageSmoothingQuality="high";fctx.drawImage(bmp,0,0,w,h);bmp.close();bmp=null;const full=await encodeOffscreen(fc,preferredMime,quality||0.84);const fullBuf=await full.blob.arrayBuffer();const tEdge=Number(thumbEdge)||0;if(tEdge>0&&Math.max(w,h)>tEdge){const ts=tEdge/Math.max(w,h);const tw=Math.max(1,Math.round(w*ts));const th=Math.max(1,Math.round(h*ts));const tc=new OffscreenCanvas(tw,th);const tctx=tc.getContext("2d");tctx.imageSmoothingEnabled=true;tctx.imageSmoothingQuality="high";tctx.drawImage(fc,0,0,tw,th);const thumb=await encodeOffscreen(tc,full.mime,thumbQuality||0.78);const thumbBuf=await thumb.blob.arrayBuffer();self.postMessage({id,ok:true,width:w,height:h,mime:full.mime,buffer:fullBuf,thumbBuffer:thumbBuf,sameAsFull:false},[fullBuf,thumbBuf]);}else{self.postMessage({id,ok:true,width:w,height:h,mime:full.mime,buffer:fullBuf,sameAsFull:true},[fullBuf]);}}catch(err){if(bmp&&typeof bmp.close==="function"){try{bmp.close()}catch{}}self.postMessage({id,ok:false,error:String(err&&err.message||err)});}};`;
}

function canUsePasteWorker() {
  return (
    !pasteWorkerDisabled &&
    typeof globalThis.Worker === "function" &&
    typeof globalThis.OffscreenCanvas === "function" &&
    typeof globalThis.createImageBitmap === "function" &&
    typeof globalThis.Blob === "function" &&
    typeof globalThis.URL !== "undefined" &&
    typeof globalThis.URL.createObjectURL === "function"
  );
}

function schedulePasteWorkerIdleTeardown() {
  if (pasteWorkerIdleTimer) {
    clearTimeout(pasteWorkerIdleTimer);
    pasteWorkerIdleTimer = null;
  }
  if (!pasteWorker || pasteWorkerPending.size > 0) return;
  pasteWorkerIdleTimer = setTimeout(() => {
    pasteWorkerIdleTimer = null;
    if (pasteWorkerPending.size === 0) {
      terminatePasteWorker();
    }
  }, PASTE_WORKER_IDLE_MS);
  if (pasteWorkerIdleTimer && typeof pasteWorkerIdleTimer.unref === "function") {
    pasteWorkerIdleTimer.unref();
  }
}

function ensurePasteWorker() {
  if (pasteWorker) return pasteWorker;
  if (!canUsePasteWorker()) return null;
  let blobUrl = "";
  try {
    const blob = new Blob([pasteWorkerSource()], { type: "application/javascript" });
    blobUrl = URL.createObjectURL(blob);
    const worker = new Worker(blobUrl);
    if (typeof URL.revokeObjectURL === "function") {
      try {
        URL.revokeObjectURL(blobUrl);
      } catch {
        // Ignore revoke failure
      }
      blobUrl = "";
    }
    worker.onmessage = (ev) => {
      const data = ev && ev.data ? ev.data : {};
      const entry = pasteWorkerPending.get(data.id);
      if (!entry) return;
      pasteWorkerPending.delete(data.id);
      if (entry.timer) clearTimeout(entry.timer);
      if (data.ok) {
        entry.resolve(data);
      } else {
        entry.reject(new Error(data.error || "Worker image decode failed"));
      }
      schedulePasteWorkerIdleTeardown();
    };
    worker.onerror = (err) => {
      pasteWorkerDisabled = true;
      const reason = new Error(String((err && err.message) || "Paste worker runtime error"));
      for (const entry of pasteWorkerPending.values()) {
        if (entry.timer) clearTimeout(entry.timer);
        entry.reject(reason);
      }
      pasteWorkerPending.clear();
      terminatePasteWorker();
    };
    pasteWorker = worker;
    return worker;
  } catch {
    if (blobUrl && typeof URL.revokeObjectURL === "function") {
      try {
        URL.revokeObjectURL(blobUrl);
      } catch {
        // Ignore revoke failure
      }
    }
    pasteWorkerDisabled = true;
    return null;
  }
}

export async function decodePastedImageInWorker(
  blob,
  {
    maxEdge = 1280,
    quality = 0.84,
    thumbEdge = SHOT_THUMB_EDGE,
    thumbQuality = 0.78,
    timeoutMs = PASTE_WORKER_TIMEOUT_MS,
  } = {}
) {
  const worker = ensurePasteWorker();
  if (!worker) return null;
  if (pasteWorkerIdleTimer) {
    clearTimeout(pasteWorkerIdleTimer);
    pasteWorkerIdleTimer = null;
  }
  const id = ++pasteWorkerSeq;
  const res = await new Promise((resolve, reject) => {
    const timer =
      Number.isFinite(timeoutMs) && timeoutMs > 0
        ? setTimeout(() => {
            pasteWorkerPending.delete(id);
            terminatePasteWorker();
            reject(new Error("Paste worker timeout"));
          }, timeoutMs)
        : null;
    pasteWorkerPending.set(id, { resolve, reject, timer });
    try {
      worker.postMessage({
        id,
        blob,
        maxEdge,
        quality,
        thumbEdge,
        thumbQuality,
        preferredMime: getPreferredImageMime(),
      });
    } catch (err) {
      pasteWorkerPending.delete(id);
      if (timer) clearTimeout(timer);
      reject(err);
    }
  });
  const mime = res.mime || FALLBACK_LOSSY_MIME;
  if (mime === PREFERRED_LOSSY_MIME || mime === FALLBACK_LOSSY_MIME) {
    cachedPreferredMime = mime;
  }
  const dataUrl = `data:${mime};base64,${bufferToBase64(res.buffer)}`;
  const thumbUrl =
    res.sameAsFull || !res.thumbBuffer
      ? dataUrl
      : `data:${mime};base64,${bufferToBase64(res.thumbBuffer)}`;
  return {
    dataUrl,
    thumbUrl,
    width: res.width,
    height: res.height,
    mime,
  };
}

export async function raceWithTimeout(promise, ms = 4500) {
  let timer = null;
  try {
    const timeoutPromise = new Promise((resolve) => {
      timer = setTimeout(() => resolve({ status: "timeout", value: null }), ms);
    });
    const workPromise = Promise.resolve(promise)
      .then((value) => ({ status: "ok", value }))
      .catch((error) => ({ status: "error", value: null, error }));
    return await Promise.race([workPromise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function readBlobAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("FileReader failed"));
    reader.readAsDataURL(blob);
  });
}

export function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image decode failed"));
    img.src = src;
  });
}

export async function shrinkShot(dataUrl, maxEdge = SHOT_THUMB_EDGE, quality = 0.82) {
  if (!dataUrl || typeof globalThis.document === "undefined") return dataUrl || "";
  try {
    const img = await loadImageElement(dataUrl);
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    const canvas = drawResizedCanvas(img, natW, natH, maxEdge);
    if (!canvas) return dataUrl;
    return encodeCanvasToDataUrl(canvas, quality).dataUrl || dataUrl;
  } catch {
    return dataUrl;
  }
}

function dataUrlToBlob(dataUrl) {
  if (typeof dataUrl !== "string" || typeof globalThis.Blob !== "function") return null;
  const comma = dataUrl.indexOf(",");
  if (comma === -1) return null;
  const header = dataUrl.slice(0, comma);
  if (!header.includes(";base64")) return null;
  const mimeMatch = /^data:([^;]+);base64$/i.exec(header);
  const mime = mimeMatch ? mimeMatch[1] : "image/jpeg";
  const b64 = dataUrl.slice(comma + 1);
  try {
    const binary =
      typeof globalThis.atob === "function"
        ? globalThis.atob(b64)
        : Buffer.from(b64, "base64").toString("binary");
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

export async function downscaleDataUrlToThumb(
  dataUrl,
  { maxEdge = 360, quality = 0.58, timeoutMs = 450 } = {}
) {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) return "";
  if (canUsePasteWorker()) {
    const blob = dataUrlToBlob(dataUrl);
    if (blob) {
      try {
        const res = await decodePastedImageInWorker(blob, {
          maxEdge,
          quality,
          thumbEdge: 0,
          timeoutMs,
        });
        if (res && typeof res.dataUrl === "string" && res.dataUrl.startsWith("data:image/")) {
          return res.dataUrl;
        }
      } catch {
        // Fall through cleanly to main-thread single-pass downscale
      }
    }
  }
  return shrinkShot(dataUrl, maxEdge, quality);
}

export async function decodePastedImage(fileOrBlob, maxEdge = 1280, quality = 0.84) {
  if (!fileOrBlob) return null;

  // Prefer off-main-thread OffscreenCanvas + createImageBitmap Worker (skips FileReader + main-thread decode/encode)
  const isSvg = typeof fileOrBlob.type === "string" && fileOrBlob.type.toLowerCase().includes("svg");
  if (!isSvg && canUsePasteWorker()) {
    try {
      const workerResult = await decodePastedImageInWorker(fileOrBlob, {
        maxEdge,
        quality,
        thumbEdge: SHOT_THUMB_EDGE,
        thumbQuality: 0.78,
      });
      if (workerResult && workerResult.dataUrl) return workerResult;
    } catch {
      // Fall through cleanly to single-pass main-thread decode
    }
  }

  // Main-thread fast path via createImageBitmap (avoids FileReader base64 allocation on large PNGs)
  if (!isSvg && typeof globalThis.document !== "undefined" && typeof globalThis.createImageBitmap === "function") {
    let bmp = null;
    try {
      bmp = await createImageBitmap(fileOrBlob);
      const encoded = encodeImageSourcePair(bmp, bmp.width, bmp.height, {
        maxEdge,
        quality,
        thumbEdge: SHOT_THUMB_EDGE,
        thumbQuality: 0.78,
      });
      if (encoded && encoded.dataUrl) return encoded;
    } catch {
      // Fall through to FileReader + Image
    } finally {
      if (bmp && typeof bmp.close === "function") {
        try {
          bmp.close();
        } catch {
          // Ignore close failure
        }
      }
    }
  }

  const rawDataUrl = await readBlobAsDataUrl(fileOrBlob);
  if (typeof globalThis.document === "undefined") {
    return { dataUrl: rawDataUrl, thumbUrl: rawDataUrl, width: 0, height: 0, mime: fileOrBlob.type || "image/png" };
  }
  const img = await loadImageElement(rawDataUrl);
  const w0 = img.naturalWidth || img.width;
  const h0 = img.naturalHeight || img.height;
  const encoded = encodeImageSourcePair(img, w0, h0, {
    maxEdge,
    quality,
    thumbEdge: SHOT_THUMB_EDGE,
    thumbQuality: 0.78,
  });
  if (!encoded || !encoded.dataUrl) {
    return { dataUrl: rawDataUrl, thumbUrl: rawDataUrl, width: w0, height: h0, mime: fileOrBlob.type || "image/png" };
  }
  return encoded;
}

export function releasePinShots(pins) {
  if (!Array.isArray(pins) || typeof URL === "undefined" || typeof URL.revokeObjectURL !== "function") return;
  for (const pin of pins) {
    for (const key of ["screenshot", "afterShot", "pastedShot", "thumb", "attachment"]) {
      const val = pin?.[key];
      if (typeof val === "string" && val.startsWith("blob:")) {
        try {
          URL.revokeObjectURL(val);
        } catch {
        }
      }
    }
  }
}

let h2cLoader = null;

export function loadHtml2Canvas(apiBase = "") {
  if (typeof globalThis.window === "undefined") return Promise.resolve(null);
  if (typeof globalThis.window.html2canvas === "function") {
    return Promise.resolve(globalThis.window.html2canvas);
  }
  if (h2cLoader) return h2cLoader;

  const loaderPromise = (async () => {
    // Prefer CSP-safe client bridge injection in Electron webview guests
    const bridge = globalThis.window.__LR_BRIDGE__;
    if (bridge && bridge.mode === "client" && typeof bridge.send === "function") {
      try {
        const res = await bridge.send("chunk.load", { name: "html2canvas" });
        if (res && res.ok !== false && typeof globalThis.window.html2canvas === "function") {
          return globalThis.window.html2canvas;
        }
      } catch {
        // Fall through to script tag fallback
      }
    }

    return await new Promise((resolve) => {
      const base = String(apiBase || "").replace(/\/+$/, "");
      const script = document.createElement("script");
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (script.parentNode) {
          try {
            script.parentNode.removeChild(script);
          } catch {}
        }
        resolve(value);
      };
      const timer = setTimeout(() => finish(null), 6000);
      script.src = `${base}/.lr/vendor/html2canvas.min.js`;
      script.async = true;
      script.onload = () => {
        finish(typeof window.html2canvas === "function" ? window.html2canvas : null);
      };
      script.onerror = () => {
        finish(null);
      };
      const parent = document.head || document.documentElement;
      if (!parent || typeof parent.appendChild !== "function") {
        finish(null);
        return;
      }
      parent.appendChild(script);
    });
  })().then((loaded) => {
    if (typeof loaded !== "function") {
      if (h2cLoader === loaderPromise) h2cLoader = null;
      return null;
    }
    return loaded;
  });
  h2cLoader = loaderPromise;
  return h2cLoader;
}

export function computeElementGroupRect(targets) {
  const list = Array.isArray(targets) ? targets : targets ? [targets] : [];
  let minLeft = Infinity;
  let minTop = Infinity;
  let maxRight = -Infinity;
  let maxBottom = -Infinity;
  let validCount = 0;

  for (const node of list) {
    if (!node || typeof node.getBoundingClientRect !== "function") continue;
    const r = getViewportRect(node);
    if (!r || !Number.isFinite(r.left) || !Number.isFinite(r.top)) continue;
    const w = Number.isFinite(r.width) ? r.width : 0;
    const h = Number.isFinite(r.height) ? r.height : 0;
    if (w <= 0 && h <= 0) continue;
    minLeft = Math.min(minLeft, r.left);
    minTop = Math.min(minTop, r.top);
    maxRight = Math.max(maxRight, r.right ?? r.left + w);
    maxBottom = Math.max(maxBottom, r.bottom ?? r.top + h);
    validCount += 1;
  }

  if (validCount === 0 || !Number.isFinite(minLeft) || !Number.isFinite(minTop)) return null;
  const width = Math.max(1, maxRight - minLeft);
  const height = Math.max(1, maxBottom - minTop);
  return {
    left: minLeft,
    top: minTop,
    right: minLeft + width,
    bottom: minTop + height,
    width,
    height,
  };
}

export function computeCropBounds(rect, viewport = {}, options = {}) {
  if (!rect || !Number.isFinite(rect.left) || !Number.isFinite(rect.top)) return null;
  const vw = Math.max(1, Number(viewport.width) || 1280);
  const vh = Math.max(1, Number(viewport.height) || 800);
  const scrollX = Number.isFinite(Number(viewport.scrollX)) ? Number(viewport.scrollX) : 0;
  const scrollY = Number.isFinite(Number(viewport.scrollY)) ? Number(viewport.scrollY) : 0;
  const docW = Math.max(vw, Number(viewport.docWidth) || vw + scrollX);
  const docH = Math.max(vh, Number(viewport.docHeight) || vh + scrollY);
  const padding = Number.isFinite(Number(options.padding)) ? Math.max(0, Math.min(240, Math.round(Number(options.padding)))) : 72;
  const match = options.matchBaseline && typeof options.matchBaseline === "object" ? options.matchBaseline : null;

  const elDocLeft = rect.left + scrollX;
  const elDocTop = rect.top + scrollY;
  const elWidth = Math.max(1, Math.round(Number(rect.width) || 1));
  const elHeight = Math.max(1, Math.round(Number(rect.height) || 1));

  let cropX;
  let cropY;
  let cropW;
  let cropH;
  if (match && Number.isFinite(match.width) && Number.isFinite(match.height) && match.width >= 24 && match.height >= 24) {
    const offX = Number.isFinite(match.offsetX) ? match.offsetX : padding;
    const offY = Number.isFinite(match.offsetY) ? match.offsetY : padding;
    cropX = Math.max(0, Math.floor(elDocLeft - offX));
    cropY = Math.max(0, Math.floor(elDocTop - offY));
    cropW = Math.max(24, Math.min(vw, Math.ceil(match.width)));
    cropH = Math.max(24, Math.min(vh, Math.ceil(match.height)));
  } else {
    cropX = Math.max(0, Math.floor(elDocLeft - padding));
    cropY = Math.max(0, Math.floor(elDocTop - padding));
    const desiredRight = Math.min(docW, Math.ceil(elDocLeft + elWidth + padding));
    const desiredBottom = Math.min(docH, Math.ceil(elDocTop + elHeight + padding));
    cropW = Math.max(24, Math.min(vw, Math.max(desiredRight - cropX, elWidth)));
    cropH = Math.max(24, Math.min(vh, Math.max(desiredBottom - cropY, elHeight)));
  }

  if (cropX + cropW > docW) cropX = Math.max(0, docW - cropW);
  if (cropY + cropH > docH) cropY = Math.max(0, docH - cropH);

  return {
    cropX,
    cropY,
    cropW,
    cropH,
    offsetX: Math.round(elDocLeft - cropX),
    offsetY: Math.round(elDocTop - cropY),
    elWidth,
    elHeight,
    padding,
    viewportRect: {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      w: elWidth,
      h: elHeight,
      padding,
    },
  };
}

const UNSUPPORTED_H2C_COLOR_RE = /\b(?:oklch|oklab|lch|lab|color-mix|light-dark|color)\s*\(/i;
const H2C_COLOR_G_RE = new RegExp(UNSUPPORTED_H2C_COLOR_RE.source, "gi");

let cCtx = null;
const cCache = new Map();

export function normalizeCssColorToRgba(value) {
  if (typeof value !== "string") return "";
  const k = value.trim();
  if (!k) return "";
  if (!UNSUPPORTED_H2C_COLOR_RE.test(k)) return value;
  const hit = cCache.get(k);
  if (hit !== undefined) return hit;
  if (typeof globalThis.document === "undefined") return "rgb(128, 128, 128)";
  try {
    if (!cCtx) {
      const c = document.createElement("canvas");
      c.width = c.height = 1;
      cCtx = c.getContext("2d", { willReadFrequently: true });
    }
    if (!cCtx) return "rgb(128, 128, 128)";
    cCtx.clearRect(0, 0, 1, 1);
    cCtx.fillStyle = "rgba(0, 0, 0, 0)";
    cCtx.fillStyle = k;
    cCtx.fillRect(0, 0, 1, 1);
    const d = cCtx.getImageData(0, 0, 1, 1).data;
    const a = Math.round((d[3] / 255) * 1000) / 1000;
    const res = a >= 1 ? `rgb(${d[0]}, ${d[1]}, ${d[2]})` : `rgba(${d[0]}, ${d[1]}, ${d[2]}, ${a})`;
    if (cCache.size >= 2048) cCache.clear();
    cCache.set(k, res);
    return res;
  } catch {
    return "rgb(128, 128, 128)";
  }
}

export function sanitizeCssTextForHtml2Canvas(cssText) {
  if (typeof cssText !== "string") return cssText;
  H2C_COLOR_G_RE.lastIndex = 0;
  let m = H2C_COLOR_G_RE.exec(cssText);
  if (!m) return cssText;
  const out = [], len = cssText.length;
  let i = 0;
  while (m) {
    const s = m.index;
    if (s > i) out.push(cssText.slice(i, s));
    let p = s + m[0].length, d = 1;
    while (p < len && d > 0) {
      const ch = cssText[p++];
      if (ch === "(") d++; else if (ch === ")") d--;
    }
    out.push(normalizeCssColorToRgba(cssText.slice(s, p)) || "rgba(0, 0, 0, 0)");
    i = H2C_COLOR_G_RE.lastIndex = p;
    m = H2C_COLOR_G_RE.exec(cssText);
  }
  if (i < len) out.push(cssText.slice(i));
  return out.join("");
}

function sanitizeClonedDocumentForHtml2Canvas(doc) {
  if (!doc) return;
  try {
    for (const el of doc.querySelectorAll("style")) {
      const r = el.textContent, n = r && sanitizeCssTextForHtml2Canvas(r);
      if (n && n !== r) el.textContent = n;
    }
    for (const el of doc.querySelectorAll("[style]")) {
      const r = el.getAttribute("style"), n = r && sanitizeCssTextForHtml2Canvas(r);
      if (n && n !== r) el.setAttribute("style", n);
    }
  } catch {}
}

function resolvePageBackgroundColor() {
  try {
    const bodyBg = window.getComputedStyle(document.body)?.backgroundColor;
    if (bodyBg && bodyBg !== "rgba(0, 0, 0, 0)" && bodyBg !== "transparent") {
      return UNSUPPORTED_H2C_COLOR_RE.test(bodyBg) ? normalizeCssColorToRgba(bodyBg) : bodyBg;
    }
    const docBg = window.getComputedStyle(document.documentElement)?.backgroundColor;
    if (docBg && docBg !== "rgba(0, 0, 0, 0)" && docBg !== "transparent") {
      return UNSUPPORTED_H2C_COLOR_RE.test(docBg) ? normalizeCssColorToRgba(docBg) : docBg;
    }
  } catch {
  }
  return "#ffffff";
}

function runRenderTask(renderTask, timeoutMs) {
  if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
    return raceWithTimeout(renderTask, timeoutMs);
  }
  return Promise.resolve(renderTask)
    .then((value) => ({ status: "ok", value }))
    .catch((error) => ({ status: "error", value: null, error }));
}

function resolveUnstuckLayoutPosition(el) {
  let left = 0;
  let top = 0;
  let cur = el;
  let guard = 0;
  while (cur && guard < 40) {
    left += Number(cur.offsetLeft) || 0;
    top += Number(cur.offsetTop) || 0;
    cur = cur.offsetParent;
    guard += 1;
  }
  return { left, top };
}

export function resolveHtml2CanvasTargetRect(elOrElements, rawRect, scrollX = 0, scrollY = 0) {
  if (!rawRect) return null;
  const primary = Array.isArray(elOrElements) ? elOrElements[0] : elOrElements;
  if (!primary || typeof globalThis.window === "undefined" || typeof window.getComputedStyle !== "function") {
    return { left: rawRect.left, top: rawRect.top, width: rawRect.width, height: rawRect.height, scrollX, scrollY };
  }
  let cur = primary;
  let guard = 0;
  while (cur && cur !== document.documentElement && guard < 25) {
    let pos = "";
    try {
      pos = window.getComputedStyle(cur)?.position || "";
    } catch {
      pos = "";
    }
    if (pos === "fixed") {
      return { left: rawRect.left, top: rawRect.top, width: rawRect.width, height: rawRect.height, scrollX: 0, scrollY: 0 };
    }
    if (pos === "sticky") {
      const unstuck = resolveUnstuckLayoutPosition(primary);
      return {
        left: unstuck.left,
        top: unstuck.top,
        width: rawRect.width,
        height: rawRect.height,
        scrollX: 0,
        scrollY: 0,
      };
    }
    cur = cur.parentElement;
    guard += 1;
  }
  return { left: rawRect.left, top: rawRect.top, width: rawRect.width, height: rawRect.height, scrollX, scrollY };
}

async function encodeDataUrlPair(dataUrl, { maxEdge, quality, thumbEdge = SHOT_THUMB_EDGE, thumbQuality = 0.78 } = {}) {
  if (!dataUrl || typeof globalThis.document === "undefined") return null;
  const img = await loadImageElement(dataUrl);
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (natW <= 0 || natH <= 0) return null;
  return encodeImageSourcePair(img, natW, natH, {
    maxEdge,
    quality,
    thumbEdge,
    thumbQuality,
  });
}

async function cropNativeImageToViewportRect(dataUrl, clipRect, viewport, preset) {
  if (!dataUrl || typeof globalThis.document === "undefined") return null;
  const img = await loadImageElement(dataUrl);
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (natW <= 0 || natH <= 0) return null;

  const vw = Math.max(1, Number(viewport?.width) || natW);
  const vh = Math.max(1, Number(viewport?.height) || natH);
  const scaleX = natW / vw;
  const scaleY = natH / vh;
  const sx = Math.max(0, Math.min(natW - 1, Math.floor(clipRect.x * scaleX)));
  const sy = Math.max(0, Math.min(natH - 1, Math.floor(clipRect.y * scaleY)));
  const sw = Math.max(1, Math.min(natW - sx, Math.ceil(clipRect.width * scaleX)));
  const sh = Math.max(1, Math.min(natH - sy, Math.ceil(clipRect.height * scaleY)));

  return encodeImageSourcePair(img, natW, natH, {
    maxEdge: preset.maxEdge,
    quality: preset.quality,
    thumbEdge: SHOT_THUMB_EDGE,
    thumbQuality: 0.78,
    cropRect: { sx, sy, sw, sh },
  });
}

async function renderDataUrlToCanvas(dataUrl, maxEdge = 0, readback = false) {
  if (!dataUrl || typeof globalThis.document === "undefined") return null;
  const img = await loadImageElement(dataUrl);
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  return w > 0 && h > 0 ? drawResizedCanvas(img, w, h, maxEdge, null, readback) : null;
}

export function isUniformCanvas(c) {
  try {
    const w = +c?.width || 0, h = +c?.height || 0;
    if (w < 32 || h < 32) return false;
    const ctx = c.getContext?.("2d", { willReadFrequently: true });
    if (!ctx?.getImageData) return false;
    const d = ctx.getImageData(0, 0, w, h)?.data;
    if (!d || d.length < w * h * 4) return false;
    let r = -1, g = 0, b = 0;
    for (let y = 0; y < 5; y++) {
      const row = Math.min(h - 1, ((y + 0.5) * h / 5) | 0) * w;
      for (let x = 0; x < 5; x++) {
        const o = (row + Math.min(w - 1, ((x + 0.5) * w / 5) | 0)) * 4;
        if (r < 0) { r = d[o]; g = d[o + 1]; b = d[o + 2]; }
        else if (Math.abs(d[o] - r) > 2 || Math.abs(d[o + 1] - g) > 2 || Math.abs(d[o + 2] - b) > 2) return false;
      }
    }
    return true;
  } catch { return false; }
}

export function trimClipAwayFromDrawer(c, r, vp, dr = null) {
  if (!c || !r) return c;
  if (!dr && typeof document !== "undefined") dr = document.getElementById(OVERLAY_HOST_ID)?.shadowRoot?.querySelector?.(".rl-drawer")?.getBoundingClientRect?.();
  if (!dr || dr.width <= 0 || dr.height <= 0) return c;
  const g = 10, cR = c.x + c.width, vw = Number(vp?.width) || 0;
  if (c.y >= dr.bottom + g || c.y + c.height <= dr.top - g || c.x >= dr.right + g || cR <= dr.left - g || (vw > 0 && dr.left <= vw * 0.45)) return c;
  const mR = Math.floor(dr.left - g), w = Math.min(cR, mR) - c.x;
  return (r.right <= mR || r.left < dr.left - 80) && w >= 24 ? { ...c, width: w } : c;
}

export async function captureElementCrop(elOrElements, options = {}) {
  if (typeof globalThis.window === "undefined" || typeof globalThis.document === "undefined") return null;
  if (!elOrElements && !options.fallbackRect) return null;
  const preset = capturePresetOf(options.preset || "balanced");
  const apiBase = options.apiBase || "";
  const padding = Number.isFinite(options.padding) ? options.padding : 72;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 12000;

  const fb = options.fallbackRect;
  const rawRect = computeElementGroupRect(elOrElements) || (
    fb && +fb.width > 0 && +fb.height > 0
      ? { left: +fb.left || 0, top: +fb.top || 0, width: +fb.width, height: +fb.height, right: (+fb.left || 0) + +fb.width, bottom: (+fb.top || 0) + +fb.height }
      : null
  );
  if (!rawRect) return null;

  const docEl = document.documentElement;
  const body = document.body;
  const rawScrollX = window.scrollX || 0;
  const rawScrollY = window.scrollY || 0;
  const adjusted = resolveHtml2CanvasTargetRect(elOrElements, rawRect, rawScrollX, rawScrollY);
  const viewport = {
    width: window.innerWidth || 1280,
    height: window.innerHeight || 800,
    scrollX: adjusted.scrollX,
    scrollY: adjusted.scrollY,
    docWidth: Math.max(window.innerWidth || 0, docEl?.scrollWidth || 0, body?.scrollWidth || 0),
    docHeight: Math.max(window.innerHeight || 0, docEl?.scrollHeight || 0, body?.scrollHeight || 0),
  };

  const bounds = computeCropBounds(
    {
      left: adjusted.left,
      top: adjusted.top,
      width: adjusted.width,
      height: adjusted.height,
    },
    viewport,
    {
      padding,
      matchBaseline: options.matchBaseline,
    }
  );
  if (!bounds) return null;

  // Always preserve real viewport-relative rect for native webview.capturePage() cropping
  bounds.viewportRect = {
    x: Math.round(rawRect.left),
    y: Math.round(rawRect.top),
    w: Math.max(1, Math.round(rawRect.width)),
    h: Math.max(1, Math.round(rawRect.height)),
    padding: bounds.padding,
  };

  // Tier 1 / Tier 2: Native capture via Electron bridge, CDP, or active Screen Capture
  const intersectsViewport =
    rawRect.right > 0 &&
    rawRect.left < viewport.width &&
    rawRect.bottom > 0 &&
    rawRect.top < viewport.height;

  if (intersectsViewport && !options.forceHtml2Canvas) {
    let baseClip =
      options.matchBaseline &&
      Number.isFinite(options.matchBaseline.offsetX) &&
      Number.isFinite(options.matchBaseline.offsetY) &&
      Number.isFinite(options.matchBaseline.width) &&
      Number.isFinite(options.matchBaseline.height)
        ? {
            x: rawRect.left - options.matchBaseline.offsetX,
            y: rawRect.top - options.matchBaseline.offsetY,
            width: options.matchBaseline.width,
            height: options.matchBaseline.height,
          }
        : {
            x: rawRect.left - bounds.padding,
            y: rawRect.top - bounds.padding,
            width: rawRect.width + bounds.padding * 2,
            height: rawRect.height + bounds.padding * 2,
          };

    if (!options.matchBaseline) {
      baseClip = trimClipAwayFromDrawer(baseClip, rawRect, viewport);
    }

    const nativeClip = clampViewportClipRect(baseClip, {
      width: viewport.width,
      height: viewport.height,
    });

    if (nativeClip) {
      const nativeBudget = timeoutMs > 0 ? Math.min(timeoutMs, 3500) : 3500;
      const native = await captureNativeFrame({
        rect: nativeClip,
        viewport: {
          width: viewport.width,
          height: viewport.height,
          dpr: Math.min(preset.scale, window.devicePixelRatio || 1.5),
        },
        quality: preset.quality,
        timeoutMs: nativeBudget,
        ignoreBackoff: options.ignoreBackoff === true || globalThis.window?.__LR_BRIDGE__?.mode === "client",
        flushPaint: options.flushPaint === true,
      });
      if (native && native.dataUrl) {
        try {
          const encoded = native.clipped
            ? await encodeDataUrlPair(native.dataUrl, {
                maxEdge: preset.maxEdge,
                quality: preset.quality,
                thumbEdge: SHOT_THUMB_EDGE,
                thumbQuality: 0.78,
              })
            : await cropNativeImageToViewportRect(
                native.dataUrl,
                nativeClip,
                viewport,
                preset
              );
          const dataUrl = encoded?.dataUrl || "";
          const thumbUrl = encoded?.thumbUrl || "";
          if (dataUrl) {
            return {
              dataUrl,
              thumbUrl,
              width: nativeClip.width,
              height: nativeClip.height,
              offsetX: Math.max(0, Math.round(rawRect.left - nativeClip.x)),
              offsetY: Math.max(0, Math.round(rawRect.top - nativeClip.y)),
              elWidth: Math.max(1, Math.round(rawRect.width)),
              elHeight: Math.max(1, Math.round(rawRect.height)),
              padding: bounds.padding,
              viewportRect: bounds.viewportRect,
              engine: native.engine,
            };
          }
        } catch {
          // Fall through cleanly to html2canvas fallback
        }
      }
    }
  }

  if (options.nativeOnly) return null;

  const canvas = await renderViewportViaHtml2Canvas({
    apiBase,
    target: docEl || body,
    x: bounds.cropX,
    y: bounds.cropY,
    w: bounds.cropW,
    h: bounds.cropH,
    width: viewport.width,
    height: viewport.height,
    scale: Math.min(preset.scale, window.devicePixelRatio || 1.5),
    timeoutMs,
  });
  if (!canvas) return null;

  try {
    const { dataUrl, thumbUrl } = encodeCanvasPair(canvas, {
      maxEdge: preset.maxEdge,
      quality: preset.quality,
      thumbEdge: SHOT_THUMB_EDGE,
      thumbQuality: 0.78,
    });
    return {
      dataUrl,
      thumbUrl,
      width: bounds.cropW,
      height: bounds.cropH,
      offsetX: bounds.offsetX,
      offsetY: bounds.offsetY,
      elWidth: bounds.elWidth,
      elHeight: bounds.elHeight,
      padding: bounds.padding,
      viewportRect: bounds.viewportRect,
      engine: "html2canvas",
    };
  } catch {
    return null;
  }
}

export function isDrawAnnotation(pin) {
  if (!pin || typeof pin !== "object") return false;
  return pin.kind === "draw" || pin.selector === "canvas:drawing" || pin.tag === "canvas";
}

export function resolveViewportShotForPins(pins, { shotsEnabled = true, explicitViewportShot = null } = {}) {
  if (!shotsEnabled || !Array.isArray(pins) || pins.length === 0) return null;
  let hasDraw = false;
  let latestDrawShot = null;
  for (let i = pins.length - 1; i >= 0; i -= 1) {
    const pin = pins[i];
    if (!isDrawAnnotation(pin)) continue;
    hasDraw = true;
    const candidate =
      typeof pin.screenshot === "string" && pin.screenshot !== ""
        ? pin.screenshot
        : typeof pin.shot === "string" && pin.shot !== ""
          ? pin.shot
          : null;
    if (candidate) {
      latestDrawShot = candidate;
      break;
    }
  }
  if (!hasDraw) return null;
  if (typeof explicitViewportShot === "string" && explicitViewportShot !== "") {
    return explicitViewportShot;
  }
  return latestDrawShot;
}

async function renderViewportViaHtml2Canvas({ apiBase, target, x, y, w, h, scrollX, scrollY, width, height, scale, timeoutMs, useRace = false }) {
  const h2c = await loadHtml2Canvas(apiBase);
  if (!h2c) return null;
  const renderTask = h2c(target || document.documentElement || document.body, {
    x: x ?? scrollX,
    y: y ?? scrollY,
    width: w ?? width,
    height: h ?? height,
    windowWidth: width,
    windowHeight: height,
    scrollX: 0,
    scrollY: 0,
    scale,
    useCORS: true,
    allowTaint: false,
    logging: false,
    backgroundColor: resolvePageBackgroundColor(),
    onclone: sanitizeClonedDocumentForHtml2Canvas,
    ignoreElements: isOverlayNode,
  });
  const outcome = await (useRace ? raceWithTimeout : runRenderTask)(renderTask, timeoutMs);
  return outcome.status === "ok" && outcome.value ? outcome.value : null;
}

function paintRedactionsIfAny(canvas, options, viewportW) {
  if (Array.isArray(options.redactions) && options.redactions.length > 0 && viewportW > 0) {
    const paintRedactions = resolveRedactionPainter(options);
    if (paintRedactions) paintRedactions(canvas, options.redactions, canvas.width / viewportW);
  }
}

async function captureViewportInternal(sketchDataUrl, options, nativeCapMs) {
  if (typeof globalThis.window === "undefined" || typeof globalThis.document === "undefined") return null;
  const preset = capturePresetOf(options.preset || "balanced");
  const apiBase = options.apiBase || "";
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 12000;
  const width = window.innerWidth;
  const height = window.innerHeight;
  const scrollX = window.scrollX || 0;
  const scrollY = window.scrollY || 0;
  if (width <= 0 || height <= 0) return null;

  const hasSketch = typeof sketchDataUrl === "string" && sketchDataUrl !== "";
  const hasRedactions = Array.isArray(options.redactions) && options.redactions.length > 0;
  const pairOpts = { maxEdge: preset.maxEdge, quality: preset.quality, thumbEdge: SHOT_THUMB_EDGE, thumbQuality: 0.78 };
  const isClientBridge = globalThis.window?.__LR_BRIDGE__?.mode === "client";

  const finalizeCanvas = async (canvas, engine, alreadyResized = false) => {
    paintRedactionsIfAny(canvas, options, width);
    if (hasSketch) {
      const sketch = await loadImageElement(sketchDataUrl);
      if ((sketch.naturalWidth || sketch.width) > 0 && (sketch.naturalHeight || sketch.height) > 0) {
        canvas.getContext("2d").drawImage(sketch, 0, 0, canvas.width, canvas.height);
      }
    }
    const { dataUrl, thumbUrl } = encodeCanvasPair(canvas, alreadyResized ? { ...pairOpts, maxEdge: 0 } : pairOpts);
    return { dataUrl, thumbUrl, width, height, engine };
  };

  let uniformFallback = null;
  if (!options.forceHtml2Canvas) {
    const nativeAttempts = hasSketch ? 2 : 1;
    for (let attempt = 0; attempt < nativeAttempts; attempt += 1) {
      if (attempt > 0) {
        await new Promise((resolve) => setTimeout(resolve, 160));
      }
      const native = await captureNativeFrame({
        rect: null,
        viewport: { width, height, dpr: Math.min(preset.scale, window.devicePixelRatio || 1.5) },
        quality: preset.quality,
        timeoutMs: timeoutMs > 0 ? Math.min(timeoutMs, nativeCapMs) : nativeCapMs,
        ignoreBackoff: options.ignoreBackoff === true || attempt > 0,
        rejectUniform: hasSketch,
      });
      if (!native || !native.dataUrl) {
        if (!isClientBridge) break;
        continue;
      }
      try {
        if (!hasSketch && !hasRedactions) {
          const encoded = await encodeDataUrlPair(native.dataUrl, pairOpts);
          if (encoded && encoded.dataUrl) {
            return { dataUrl: encoded.dataUrl, thumbUrl: encoded.thumbUrl, width, height, engine: native.engine };
          }
        } else {
          const canvas = await renderDataUrlToCanvas(native.dataUrl, preset.maxEdge, hasSketch);
          if (canvas) {
            if (hasSketch && isUniformCanvas(canvas)) {
              uniformFallback = { canvas, engine: native.engine };
              if (attempt + 1 < nativeAttempts) continue;
              break;
            }
            return await finalizeCanvas(canvas, native.engine, true);
          }
        }
      } catch {
      }
    }
  }

  const canvas = await renderViewportViaHtml2Canvas({
    apiBase,
    scrollX,
    scrollY,
    width,
    height,
    scale: Math.min(preset.scale, window.devicePixelRatio || 1.5),
    timeoutMs,
  });
  if (!canvas) {
    if (uniformFallback && !isClientBridge) {
      return await finalizeCanvas(uniformFallback.canvas, uniformFallback.engine, true);
    }
    return null;
  }
  if (hasSketch && isClientBridge && isUniformCanvas(canvas)) {
    return null;
  }

  try {
    return await finalizeCanvas(canvas, "html2canvas", false);
  } catch {
    return null;
  }
}

export function captureViewportShot(options = {}) {
  return captureViewportInternal(null, options, 5000);
}

export function captureViewportWithSketch(sketchDataUrl, options = {}) {
  return captureViewportInternal(sketchDataUrl, options, 4500);
}

export async function captureViewportBackdrop(options = {}) {
  if (typeof globalThis.window === "undefined" || typeof globalThis.document === "undefined") return null;
  const apiBase = options.apiBase || "";
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 2500;

  const width = window.innerWidth;
  const height = window.innerHeight;
  const scrollX = window.scrollX || 0;
  const scrollY = window.scrollY || 0;
  if (width <= 0 || height <= 0) return null;

  const targetScale = Number.isFinite(options.scale) ? options.scale : 0.35;

  if (!options.forceHtml2Canvas) {
    const native = await captureNativeFrame({
      rect: null,
      viewport: { width, height, dpr: 1 },
      quality: 0.78,
      timeoutMs: timeoutMs > 0 ? Math.min(timeoutMs, 1800) : 1800,
    });
    if (native && native.dataUrl) {
      try {
        const img = await loadImageElement(native.dataUrl);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(width * targetScale));
        canvas.height = Math.max(1, Math.round(height * targetScale));
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          return {
            canvas,
            scrollX,
            scrollY,
            width,
            height,
            scale: canvas.width / width,
            engine: native.engine,
          };
        }
      } catch {
        // Fall through to html2canvas
      }
    }
  }

  const canvas = await renderViewportViaHtml2Canvas({
    apiBase,
    target: document.body,
    scrollX,
    scrollY,
    width,
    height,
    scale: targetScale,
    timeoutMs,
    useRace: true,
  });
  if (!canvas) return null;
  return {
    canvas,
    scrollX,
    scrollY,
    width,
    height,
    scale: canvas.width / width,
    engine: "html2canvas",
  };
}

function pointsFromRoot(root, x, y) {
  if (!root) return [];
  try {
    if (typeof root.elementsFromPoint === "function") {
      const list = root.elementsFromPoint(x, y);
      if (Array.isArray(list) && list.length) return list;
    }
    if (typeof root.elementFromPoint === "function") {
      const one = root.elementFromPoint(x, y);
      return one ? [one] : [];
    }
  } catch {
    /* ignore */
  }
  return [];
}

function piercePoint(x, y, root, depth, skipHost = null) {
  if (!root || depth > 12) return null;
  const list = pointsFromRoot(root, x, y);
  for (const el of list) {
    if (!el || el === skipHost) continue;
    if (el === root.documentElement || el === root.body) continue;
    if (isOverlayNode(el)) continue;

    if (el.shadowRoot) {
      const shadowHit = piercePoint(x, y, el.shadowRoot, depth + 1, el);
      if (shadowHit) return shadowHit;
    }

    const frameDoc = getSameOriginFrameDocument(el);
    if (frameDoc && typeof el.getBoundingClientRect === "function") {
      try {
        const fr = el.getBoundingClientRect();
        const lx = x - fr.left - (el.clientLeft || 0);
        const ly = y - fr.top - (el.clientTop || 0);
        const cw = el.clientWidth || fr.width;
        const ch = el.clientHeight || fr.height;
        if (lx >= 0 && ly >= 0 && lx <= cw && ly <= ch) {
          const frameHit = piercePoint(lx, ly, frameDoc, depth + 1, null);
          if (frameHit) return frameHit;
        }
      } catch {
        /* cross-origin or detached iframe */
      }
    }

    return el;
  }
  return null;
}

export function pickPointAt(x, y, doc = globalThis.document) {
  if (!doc) return null;
  return piercePoint(x, y, doc, 0, null);
}
