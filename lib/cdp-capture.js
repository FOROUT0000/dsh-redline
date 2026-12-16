// SPDX-License-Identifier: MIT
// Lightweight zero-dependency Chrome DevTools Protocol (CDP) native viewport capture.
// Uses Node's built-in fetch + WebSocket (Node 22+) with loopback-only SSRF protection,
// short-lived pooled WebSocket sessions (20s idle TTL) to skip repeated /json/list + WS
// handshakes, and fast negative-probe caching so non-CDP sessions pay near-zero overhead.

const DEFAULT_CDP_PORTS = [9222, 9223];
const NEGATIVE_PROBE_TTL_MS = 15_000;
const DISCOVERY_TIMEOUT_MS = 350;
const CAPTURE_DEFAULT_TIMEOUT_MS = 4000;
export const CDP_WS_IDLE_TTL_MS = 20_000;
const CDP_POOL_MAX_CONNECTIONS = 4;

let cachedUnavailableUntil = 0;
let cachedEndpointBase = "";

// Short-lived pool of open CDP WebSocket sessions keyed by wsUrl.
const wsPool = new Map();
// Target discovery cache keyed by `${endpointsKey}\0${pageUrl}` -> { wsUrl, expiresAt }.
const targetCache = new Map();

function isLoopbackHostname(hostname) {
  const host = String(hostname || "").trim().toLowerCase();
  return host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
}

function normalizeLoopbackCdpBase(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^wss?:\/\//i.test(trimmed)
      ? trimmed.replace(/^ws/i, "http")
      : `http://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (!isLoopbackHostname(parsed.hostname)) return null;
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}

export function parseCdpEndpoints(env = process.env) {
  const seen = new Set();
  const list = [];
  const push = (raw) => {
    const base = normalizeLoopbackCdpBase(raw);
    if (base && !seen.has(base)) {
      seen.add(base);
      list.push(base);
    }
  };
  if (env && typeof env === "object") {
    for (const key of ["DSH_CDP_URL", "REDLINE_CDP_URL", "CHROME_CDP_URL"]) {
      const value = env[key];
      if (typeof value === "string" && value.trim() !== "") {
        for (const part of value.split(",")) push(part);
      }
    }
    const rawPort = env.DSH_CDP_PORT ?? env.REDLINE_CDP_PORT ?? env.CHROME_CDP_PORT;
    if (rawPort !== undefined) {
      const port = Math.round(Number(rawPort));
      if (Number.isInteger(port) && port >= 1 && port <= 65535) {
        push(`http://127.0.0.1:${port}`);
      }
    }
  }
  for (const port of DEFAULT_CDP_PORTS) {
    push(`http://127.0.0.1:${port}`);
  }
  return list;
}

export function isLoopbackWebSocketUrl(raw) {
  if (typeof raw !== "string" || raw.trim() === "") return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") return false;
    return isLoopbackHostname(parsed.hostname);
  } catch {
    return false;
  }
}

function safeOriginPath(urlStr) {
  try {
    const u = new URL(urlStr);
    return { origin: u.origin, pathname: u.pathname, href: u.href };
  } catch {
    return null;
  }
}

export function pickBestCdpTarget(targets, pageUrl = "") {
  if (!Array.isArray(targets) || targets.length === 0) return null;
  const pages = targets.filter(
    (t) =>
      t !== null &&
      typeof t === "object" &&
      t.type === "page" &&
      isLoopbackWebSocketUrl(t.webSocketDebuggerUrl) &&
      !String(t.url || "").startsWith("devtools://") &&
      !String(t.url || "").startsWith("chrome-extension://")
  );
  if (pages.length === 0) return null;

  const wanted = safeOriginPath(pageUrl);
  if (wanted) {
    const exact = pages.find((t) => t.url === wanted.href);
    if (exact) return exact;
    const samePath = pages.find((t) => {
      const parsed = safeOriginPath(t.url);
      return parsed !== null && parsed.origin === wanted.origin && parsed.pathname === wanted.pathname;
    });
    if (samePath) return samePath;
    const sameOrigin = pages.find((t) => {
      const parsed = safeOriginPath(t.url);
      return parsed !== null && parsed.origin === wanted.origin;
    });
    if (sameOrigin) return sameOrigin;
  }
  return pages[0];
}

export function clampCdpClipRect(rect, viewport = null) {
  if (!rect || typeof rect !== "object") return null;
  const x = Number(rect.x);
  const y = Number(rect.y);
  const width = Number(rect.width ?? rect.w);
  const height = Number(rect.height ?? rect.h);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height)) {
    return null;
  }
  if (width < 4 || height < 4) return null;
  const maxW = Number.isFinite(Number(viewport?.width ?? viewport?.w)) ? Math.max(16, Number(viewport.width ?? viewport.w)) : 16384;
  const maxH = Number.isFinite(Number(viewport?.height ?? viewport?.h)) ? Math.max(16, Number(viewport.height ?? viewport.h)) : 16384;
  const clampedX = Math.max(0, Math.min(maxW - 4, Math.floor(x)));
  const clampedY = Math.max(0, Math.min(maxH - 4, Math.floor(y)));
  const clampedW = Math.max(4, Math.min(maxW - clampedX, Math.ceil(width)));
  const clampedH = Math.max(4, Math.min(maxH - clampedY, Math.ceil(height)));
  const rawScale = Number(rect.scale ?? viewport?.dpr);
  const scale = Number.isFinite(rawScale) ? Math.max(0.5, Math.min(2, rawScale)) : 1;
  return {
    x: clampedX,
    y: clampedY,
    width: clampedW,
    height: clampedH,
    scale
  };
}

function purgeTargetCacheByWsUrl(wsUrl) {
  for (const [key, entry] of targetCache.entries()) {
    if (entry.wsUrl === wsUrl) targetCache.delete(key);
  }
}

function evictIdlePoolOverflow() {
  if (wsPool.size < CDP_POOL_MAX_CONNECTIONS) return;
  let oldestIdle = null;
  for (const session of wsPool.values()) {
    if (session.pending.size === 0 && (!oldestIdle || session.lastUsedAt < oldestIdle.lastUsedAt)) {
      oldestIdle = session;
    }
  }
  if (oldestIdle) {
    oldestIdle.close("pool-evicted", false);
  }
}

function createPooledCdpSession(wsUrl, WebSocketImpl, idleTtlMs) {
  let ws = null;
  let openedOnce = false;
  let closed = false;
  let idleTimer = null;
  let nextId = 1;
  let resolveReady = null;
  const pending = new Map();

  const ready = new Promise((resolve) => {
    resolveReady = resolve;
  });

  const session = {
    wsUrl,
    WebSocketImpl,
    pending,
    idleTtlMs,
    lastUsedAt: Date.now(),
    isAlive() {
      return !closed && ws !== null && (ws.readyState === 0 || ws.readyState === 1);
    },
    armIdleTimer(ttl = session.idleTtlMs) {
      if (idleTimer !== null) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
      if (closed || pending.size > 0) return;
      if (ttl <= 0) {
        session.close("idle-zero", false);
        return;
      }
      idleTimer = setTimeout(() => {
        idleTimer = null;
        if (pending.size === 0) {
          session.close("idle-timeout", false);
        }
      }, ttl);
      idleTimer.unref?.();
    },
    close(reason = "cdp-socket-closed", unavailable = false) {
      if (closed) return;
      closed = true;
      if (idleTimer !== null) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
      if (wsPool.get(wsUrl) === session) {
        wsPool.delete(wsUrl);
      }
      purgeTargetCacheByWsUrl(wsUrl);
      if (resolveReady) {
        const r = resolveReady;
        resolveReady = null;
        r({ ok: false, unavailable, stale: openedOnce, error: reason });
      }
      for (const [id, entry] of pending.entries()) {
        clearTimeout(entry.timer);
        pending.delete(id);
        entry.resolve({ ok: false, unavailable, stale: openedOnce, error: reason });
      }
      try {
        if (ws && (ws.readyState === 0 || ws.readyState === 1)) {
          ws.close();
        }
      } catch {
      }
      ws = null;
    },
    async sendCapture(params, timeoutMs) {
      if (closed) {
        return { ok: false, unavailable: false, stale: true, error: "cdp-socket-closed" };
      }
      if (idleTimer !== null) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
      session.lastUsedAt = Date.now();

      const waitBudget = Math.max(400, Math.min(15_000, Number(timeoutMs) || CAPTURE_DEFAULT_TIMEOUT_MS));
      const openState = await Promise.race([
        ready,
        new Promise((resolve) => {
          const t = setTimeout(() => resolve({ ok: false, unavailable: false, stale: openedOnce, error: "cdp-timeout" }), waitBudget);
          t.unref?.();
        }),
      ]);
      if (!openState.ok) {
        if (openState.error === "cdp-timeout") {
          session.close("cdp-timeout", false);
        }
        return openState;
      }
      if (closed || !ws || ws.readyState !== 1) {
        session.close("cdp-socket-closed", false);
        return { ok: false, unavailable: false, stale: true, error: "cdp-socket-closed" };
      }

      return new Promise((resolve) => {
        const id = nextId++;
        const timer = setTimeout(() => {
          if (!pending.has(id)) return;
          pending.delete(id);
          resolve({ ok: false, unavailable: false, stale: false, error: "cdp-timeout" });
          // Close hung CDP session so future captures re-establish a clean connection.
          session.close("cdp-timeout", false);
        }, waitBudget);
        timer.unref?.();

        pending.set(id, {
          resolve,
          timer,
          format: params.format,
        });

        try {
          ws.send(JSON.stringify({ id, method: "Page.captureScreenshot", params }));
        } catch (error) {
          clearTimeout(timer);
          pending.delete(id);
          const msg = String(error?.message ?? error).slice(0, 120);
          session.close(msg, false);
          resolve({ ok: false, unavailable: false, stale: true, error: msg });
        }
      });
    },
  };

  try {
    ws = new WebSocketImpl(wsUrl);
  } catch (error) {
    session.close(String(error?.message ?? error).slice(0, 120), true);
    return session;
  }

  const markOpen = () => {
    openedOnce = true;
    if (resolveReady) {
      const r = resolveReady;
      resolveReady = null;
      r({ ok: true });
    }
  };

  const onMessage = (ev) => {
    try {
      const raw = typeof ev?.data === "string" ? ev.data : String(ev?.data ?? "");
      const msg = JSON.parse(raw);
      if (typeof msg?.id !== "number") return;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      clearTimeout(entry.timer);
      session.lastUsedAt = Date.now();
      if (pending.size === 0) {
        session.armIdleTimer();
      }
      if (msg.error) {
        entry.resolve({ ok: false, unavailable: false, error: String(msg.error.message || "cdp-command-error").slice(0, 120) });
        return;
      }
      const b64 = msg?.result?.data;
      if (typeof b64 !== "string" || b64.length === 0) {
        entry.resolve({ ok: false, unavailable: false, error: "cdp-empty-frame" });
        return;
      }
      const mime = entry.format === "png" ? "image/png" : entry.format === "webp" ? "image/webp" : "image/jpeg";
      entry.resolve({ ok: true, engine: "cdp", dataUrl: `data:${mime};base64,${b64}` });
    } catch {
      // Ignore malformed or unrelated CDP events
    }
  };

  const onError = () => session.close("cdp-socket-error", !openedOnce);
  const onClose = () => session.close("cdp-socket-closed", false);

  if (typeof ws.addEventListener === "function") {
    ws.addEventListener("open", markOpen);
    ws.addEventListener("message", onMessage);
    ws.addEventListener("error", onError);
    ws.addEventListener("close", onClose);
  } else {
    ws.onopen = markOpen;
    ws.onmessage = onMessage;
    ws.onerror = onError;
    ws.onclose = onClose;
  }

  // Some WebSocket mocks start synchronously in OPEN state (readyState === 1).
  if (ws.readyState === 1) {
    markOpen();
  }

  return session;
}

function acquirePooledSession(wsUrl, WebSocketImpl, idleTtlMs) {
  const existing = wsPool.get(wsUrl);
  if (existing && existing.WebSocketImpl === WebSocketImpl && existing.isAlive()) {
    existing.idleTtlMs = idleTtlMs;
    return { session: existing, reused: true };
  }
  if (existing) {
    existing.close("cdp-session-replaced", false);
  }
  evictIdlePoolOverflow();
  const session = createPooledCdpSession(wsUrl, WebSocketImpl, idleTtlMs);
  if (session.isAlive()) {
    wsPool.set(wsUrl, session);
  }
  return { session, reused: false };
}

function sendCdpCaptureCommand(
  wsUrl,
  params,
  { timeoutMs = CAPTURE_DEFAULT_TIMEOUT_MS, idleTtlMs = CDP_WS_IDLE_TTL_MS, WebSocketImpl = globalThis.WebSocket } = {}
) {
  if (typeof WebSocketImpl !== "function") {
    return Promise.resolve({ ok: false, unavailable: true, error: "websocket-unavailable" });
  }
  if (!isLoopbackWebSocketUrl(wsUrl)) {
    return Promise.resolve({ ok: false, unavailable: true, error: "non-loopback-cdp-target" });
  }
  const normalizedIdleTtl = Number.isFinite(Number(idleTtlMs)) ? Math.max(0, Math.min(60_000, Number(idleTtlMs))) : CDP_WS_IDLE_TTL_MS;
  const { session } = acquirePooledSession(wsUrl, WebSocketImpl, normalizedIdleTtl);
  return session.sendCapture(params, timeoutMs);
}

async function discoverCdpTarget({ pageUrl = "", endpoints, fetchImpl = globalThis.fetch, now = Date.now() }) {
  if (typeof fetchImpl !== "function") return null;
  const ordered = [];
  if (cachedEndpointBase !== "" && endpoints.includes(cachedEndpointBase)) {
    ordered.push(cachedEndpointBase);
  }
  for (const ep of endpoints) {
    if (!ordered.includes(ep)) ordered.push(ep);
  }

  for (const base of ordered) {
    try {
      const response = await fetchImpl(`${base}/json/list`, {
        signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
        headers: { accept: "application/json" }
      });
      if (!response.ok) continue;
      const targets = await response.json().catch(() => null);
      const picked = pickBestCdpTarget(targets, pageUrl);
      if (picked) {
        cachedEndpointBase = base;
        cachedUnavailableUntil = 0;
        return picked;
      }
    } catch {
      // Loopback port closed or timed out; try next candidate
    }
  }
  cachedEndpointBase = "";
  cachedUnavailableUntil = now + NEGATIVE_PROBE_TTL_MS;
  return null;
}

export function closeCdpPool() {
  for (const session of Array.from(wsPool.values())) {
    session.close("cdp-pool-closed", false);
  }
  wsPool.clear();
  targetCache.clear();
}

export function resetCdpProbeCache() {
  cachedUnavailableUntil = 0;
  cachedEndpointBase = "";
  closeCdpPool();
}

export async function captureViaCdp(options = {}) {
  const now = typeof options.now === "number" ? options.now : Date.now();
  const explicitEndpoints = Array.isArray(options.endpoints) ? options.endpoints : null;
  if (!explicitEndpoints && cachedUnavailableUntil > now) {
    return { ok: false, unavailable: true, error: "cdp-unavailable-cached" };
  }

  const endpoints = explicitEndpoints
    ? explicitEndpoints.map(normalizeLoopbackCdpBase).filter(Boolean)
    : parseCdpEndpoints(options.env ?? process.env);

  if (endpoints.length === 0) {
    return { ok: false, unavailable: true, error: "cdp-no-endpoints" };
  }

  const pageUrl = typeof options.pageUrl === "string" ? options.pageUrl : "";
  const WebSocketImpl = options.WebSocketImpl ?? globalThis.WebSocket;
  const timeoutMs = options.timeoutMs ?? CAPTURE_DEFAULT_TIMEOUT_MS;
  const idleTtlMs = Number.isFinite(Number(options.idleTtlMs))
    ? Math.max(0, Math.min(60_000, Number(options.idleTtlMs)))
    : CDP_WS_IDLE_TTL_MS;

  const quality = Number.isFinite(Number(options.quality))
    ? Math.max(40, Math.min(98, Math.round(Number(options.quality))))
    : 84;
  const clip = clampCdpClipRect(options.rect, options.viewport);
  const format = options.format === "png" || options.format === "webp" ? options.format : "jpeg";
  const params = {
    format,
    ...(format !== "png" ? { quality } : {}),
    fromSurface: true,
    ...(clip ? { clip } : {})
  };

  const targetKey = `${endpoints.join(",")}\0${pageUrl}`;

  // Fast path: reuse warm pooled WebSocket + cached target without /json/list or WS handshake.
  if (idleTtlMs > 0) {
    const cachedTarget = targetCache.get(targetKey);
    if (cachedTarget && cachedTarget.expiresAt > now) {
      const warm = wsPool.get(cachedTarget.wsUrl);
      if (warm && warm.WebSocketImpl === WebSocketImpl && warm.isAlive()) {
        warm.idleTtlMs = idleTtlMs;
        const warmResult = await warm.sendCapture(params, timeoutMs);
        if (warmResult.ok) {
          cachedTarget.expiresAt = now + idleTtlMs;
          return {
            ok: true,
            engine: "cdp",
            dataUrl: warmResult.dataUrl,
            clipped: Boolean(clip),
            width: clip ? clip.width : (Number(options.viewport?.width ?? options.viewport?.w) || null),
            height: clip ? clip.height : (Number(options.viewport?.height ?? options.viewport?.h) || null)
          };
        }
        // If warm socket went stale (tab reloaded/closed), evict and transparently fall through to fresh discovery.
        targetCache.delete(targetKey);
        if (!warmResult.stale) {
          return warmResult;
        }
      } else {
        targetCache.delete(targetKey);
      }
    } else if (cachedTarget) {
      targetCache.delete(targetKey);
    }
  }

  const target = await discoverCdpTarget({
    pageUrl,
    endpoints,
    fetchImpl: options.fetchImpl ?? globalThis.fetch,
    now
  });
  if (!target) {
    return { ok: false, unavailable: true, error: "cdp-unavailable" };
  }

  const result = await sendCdpCaptureCommand(target.webSocketDebuggerUrl, params, {
    timeoutMs,
    idleTtlMs,
    WebSocketImpl
  });
  if (!result.ok) {
    return result;
  }

  if (idleTtlMs > 0) {
    targetCache.set(targetKey, {
      wsUrl: target.webSocketDebuggerUrl,
      expiresAt: now + idleTtlMs,
    });
  }

  return {
    ok: true,
    engine: "cdp",
    dataUrl: result.dataUrl,
    clipped: Boolean(clip),
    width: clip ? clip.width : (Number(options.viewport?.width ?? options.viewport?.w) || null),
    height: clip ? clip.height : (Number(options.viewport?.height ?? options.viewport?.h) || null)
  };
}
