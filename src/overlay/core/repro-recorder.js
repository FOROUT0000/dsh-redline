import { isOverlayNode, cssPath, quickLabel, captureViewport } from "./dom.js";
import { inspectElementSource } from "./component-source.js";
import { captureNativeFrame } from "./native-capture.js";
import { loadHtml2Canvas, raceWithTimeout, encodeCanvasSingle, downscaleDataUrlToThumb } from "./capture.js";

export const MIN_REPRO_MS = 3000;
export const MAX_REPRO_MS = 8000;
export const DEFAULT_REPRO_MS = 5000;
export const REPRO_DURATION_PRESETS = Object.freeze([3000, 5000, 8000]);
export const MAX_REPRO_EVENTS = 120;
export const MAX_REPRO_KEYFRAMES = 6;
export const MAX_CLIP_BYTES = 1_200_000;

const SENSITIVE_QUERY_KEYS = new Set([
  "token",
  "access_token",
  "refresh_token",
  "id_token",
  "key",
  "apikey",
  "api_key",
  "secret",
  "auth",
  "authorization",
  "password",
  "passwd",
  "pwd",
  "session",
  "sessionid",
  "sig",
  "signature",
  "code",
]);

const INTERACTIVE_HOVER_TAGS = new Set([
  "A",
  "BUTTON",
  "SUMMARY",
  "SELECT",
  "INPUT",
  "LABEL",
  "DIALOG",
  "DETAILS",
]);

const MODAL_OR_STATE_ATTRS = new Set([
  "open",
  "hidden",
  "aria-expanded",
  "aria-hidden",
  "aria-modal",
  "aria-selected",
  "aria-invalid",
  "data-state",
  "data-open",
  "class",
]);

export function clampReproDuration(ms) {
  const num = Math.round(Number(ms));
  if (!Number.isFinite(num)) return DEFAULT_REPRO_MS;
  return Math.max(MIN_REPRO_MS, Math.min(MAX_REPRO_MS, num));
}

export function formatReproOffset(tMs) {
  const safe = Math.max(0, Number.isFinite(Number(tMs)) ? Number(tMs) : 0);
  return `+${(safe / 1000).toFixed(2)}s`;
}

export function isInternalRedlineUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl) return false;
  return /(?:^|\/)\.lr(?:\/|$|\?)/.test(rawUrl);
}

export function scrubUrl(rawUrl, baseOrigin = "") {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return "";
  try {
    const base = baseOrigin || (typeof window !== "undefined" && window.location ? window.location.origin : "http://localhost");
    const parsed = new URL(rawUrl, base);
    const params = new URLSearchParams(parsed.search);
    let mutated = false;
    for (const key of Array.from(params.keys())) {
      const lower = key.toLowerCase();
      if (SENSITIVE_QUERY_KEYS.has(lower) || lower.includes("token") || lower.includes("secret") || lower.includes("password")) {
        params.set(key, "[redacted]");
        mutated = true;
      }
    }
    const qs = mutated ? (params.toString() ? `?${params.toString()}` : "") : parsed.search;
    if (baseOrigin && parsed.origin === baseOrigin) {
      return `${parsed.pathname}${qs}`.slice(0, 260);
    }
    return `${parsed.origin}${parsed.pathname}${qs}`.slice(0, 260);
  } catch {
    return String(rawUrl).replace(/([?&](?:token|key|apikey|api_key|secret|auth|password|sig)=)[^&#]+/gi, "$1[redacted]").slice(0, 260);
  }
}

export function formatConsoleArgs(args) {
  const parts = [];
  for (const item of Array.isArray(args) ? args : [args]) {
    if (item === null) {
      parts.push("null");
    } else if (item === undefined) {
      parts.push("undefined");
    } else if (item instanceof Error) {
      parts.push(`${item.name || "Error"}: ${item.message || ""}`.trim());
    } else if (typeof item === "string") {
      parts.push(item);
    } else if (typeof item === "number" || typeof item === "boolean") {
      parts.push(String(item));
    } else if (typeof item === "object") {
      try {
        parts.push(JSON.stringify(item));
      } catch {
        parts.push(Object.prototype.toString.call(item));
      }
    } else {
      parts.push(String(item));
    }
  }
  return parts.join(" ").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 280);
}

function eventPriority(ev) {
  if (!ev || typeof ev !== "object") return 0;
  if (ev.kind === "error" || (ev.kind === "console" && ev.level === "error")) return 5;
  if (ev.kind === "network" && ev.failed) return 5;
  if (ev.kind === "click" || ev.kind === "dblclick") return 4;
  if (ev.kind === "console" && ev.level === "warn") return 3;
  if (ev.kind === "mutation" || ev.kind === "input" || ev.kind === "key") return 2;
  return 1;
}

export function coalesceReproEvents(rawEvents, maxEvents = MAX_REPRO_EVENTS) {
  if (!Array.isArray(rawEvents) || rawEvents.length === 0) return [];
  const sorted = [...rawEvents]
    .filter((ev) => ev && typeof ev === "object" && typeof ev.kind === "string")
    .sort((a, b) => (a.tMs || 0) - (b.tMs || 0));

  const merged = [];
  for (const ev of sorted) {
    const prev = merged.length > 0 ? merged[merged.length - 1] : null;
    if (
      prev &&
      ev.kind === "scroll" &&
      prev.kind === "scroll" &&
      Math.abs((ev.tMs || 0) - (prev.endMs ?? prev.tMs ?? 0)) <= 220
    ) {
      const startX = Number.isFinite(prev.fromX) ? prev.fromX : (prev.scrollX || 0);
      const startY = Number.isFinite(prev.fromY) ? prev.fromY : (prev.scrollY || 0);
      const nextX = Number.isFinite(ev.scrollX) ? ev.scrollX : startX;
      const nextY = Number.isFinite(ev.scrollY) ? ev.scrollY : startY;
      const dx = Math.round(nextX - startX);
      const dy = Math.round(nextY - startY);
      prev.fromX = startX;
      prev.fromY = startY;
      prev.scrollX = nextX;
      prev.scrollY = nextY;
      prev.endMs = ev.tMs || prev.tMs;
      prev.deltaX = dx;
      prev.deltaY = dy;
      const dir = Math.abs(dy) >= Math.abs(dx)
        ? dy >= 0 ? `down ${Math.abs(dy)}px` : `up ${Math.abs(dy)}px`
        : dx >= 0 ? `right ${Math.abs(dx)}px` : `left ${Math.abs(dx)}px`;
      prev.detail = `scroll ${dir} (y=${Math.round(nextY)})`;
      continue;
    }

    if (
      prev &&
      ev.kind === "hover" &&
      prev.kind === "hover" &&
      ev.selector &&
      ev.selector === prev.selector &&
      (ev.tMs || 0) - (prev.tMs || 0) <= 280
    ) {
      prev.dwellMs = Math.max(prev.dwellMs || 0, ev.dwellMs || 0);
      continue;
    }

    if (
      prev &&
      ev.kind === "mutation" &&
      prev.kind === "mutation" &&
      ev.selector &&
      ev.selector === prev.selector &&
      ev.detail === prev.detail &&
      (ev.tMs || 0) - (prev.tMs || 0) <= 180
    ) {
      continue;
    }

    merged.push({ ...ev });
  }

  if (merged.length <= maxEvents) return merged;

  // Priority-preserving trim: always keep errors, 4xx/5xx failures, and clicks before trimming noisy low-priority events
  const indexed = merged.map((ev, idx) => ({ ev, idx, prio: eventPriority(ev) }));
  const keepIndices = new Set();
  const byPrioDesc = [...indexed].sort((a, b) => b.prio - a.prio || a.idx - b.idx);
  for (const item of byPrioDesc) {
    if (keepIndices.size >= maxEvents) break;
    keepIndices.add(item.idx);
  }
  return indexed.filter((item) => keepIndices.has(item.idx)).map((item) => item.ev);
}

export function detectReproAnomalies(events) {
  if (!Array.isArray(events) || events.length === 0) return [];
  const anomalies = [];
  const seenKeys = new Set();
  const pushUnique = (key, msg) => {
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    anomalies.push(msg);
  };

  // 1. Rapid repeat clicks / rage clicks on same selector (double-submit or modal toggle race)
  const lastClickBySel = new Map();
  for (const ev of events) {
    if (ev.kind !== "click" && ev.kind !== "dblclick") continue;
    const sel = ev.selector || ev.label || "";
    if (!sel) continue;
    const prev = lastClickBySel.get(sel);
    if (prev && (ev.tMs - prev.tMs) <= 350) {
      const gap = Math.max(1, Math.round(ev.tMs - prev.tMs));
      pushUnique(
        `rapid-click:${sel}`,
        `Rapid repeat click on ${ev.label || sel} (${gap}ms apart)`
      );
    }
    lastClickBySel.set(sel, ev);
  }

  // 2. Overlapping concurrent requests to the same method + endpoint (classic race condition)
  const netEvents = events.filter((ev) => ev.kind === "network" && ev.url);
  for (let i = 0; i < netEvents.length; i += 1) {
    const a = netEvents[i];
    const aStart = Number.isFinite(a.startMs) ? a.startMs : (a.tMs - (a.durationMs || 0));
    const aEnd = Number.isFinite(a.endMs) ? a.endMs : a.tMs;
    const aKey = `${a.method || "GET"} ${a.url}`;
    for (let j = i + 1; j < netEvents.length; j += 1) {
      const b = netEvents[j];
      const bKey = `${b.method || "GET"} ${b.url}`;
      if (aKey !== bKey) continue;
      const bStart = Number.isFinite(b.startMs) ? b.startMs : (b.tMs - (b.durationMs || 0));
      if (bStart <= aEnd && bStart >= aStart) {
        pushUnique(
          `race-net:${aKey}`,
          `Overlapping concurrent requests: ${aKey} (potential race condition)`
        );
      }
    }
  }

  // 3. Failed 4xx/5xx or network error correlated with a recent click
  const clicks = events.filter((ev) => ev.kind === "click" || ev.kind === "dblclick");
  for (const ev of netEvents) {
    if (!ev.failed) continue;
    const trigger = [...clicks].reverse().find((c) => c.tMs <= ev.tMs && ev.tMs - c.tMs <= 1600);
    const statusPart = ev.status ? `HTTP ${ev.status}` : "network failure";
    if (trigger) {
      pushUnique(
        `click-net:${ev.method}:${ev.url}:${ev.status}`,
        `${statusPart} on ${ev.method || "GET"} ${ev.url} (+${Math.round(ev.tMs - trigger.tMs)}ms after clicking ${trigger.label || trigger.selector})`
      );
    } else {
      pushUnique(
        `net-fail:${ev.method}:${ev.url}:${ev.status}`,
        `${statusPart} on ${ev.method || "GET"} ${ev.url}`
      );
    }
  }

  // 4. Console error / runtime exception correlated with interaction
  for (const ev of events) {
    if (ev.kind !== "error" && !(ev.kind === "console" && ev.level === "error")) continue;
    const trigger = [...clicks].reverse().find((c) => c.tMs <= ev.tMs && ev.tMs - c.tMs <= 1500);
    const snippet = String(ev.detail || "Runtime error").slice(0, 96);
    if (trigger) {
      pushUnique(
        `click-err:${snippet}`,
        `Error "${snippet}" (+${Math.round(ev.tMs - trigger.tMs)}ms after clicking ${trigger.label || trigger.selector})`
      );
    }
  }

  // 5. DOM / animation / hover state oscillation (flicker loop)
  const mutBySel = new Map();
  for (const ev of events) {
    if (ev.kind !== "mutation" || !ev.selector) continue;
    const list = mutBySel.get(ev.selector) || [];
    list.push(ev.tMs || 0);
    mutBySel.set(ev.selector, list);
  }
  for (const [sel, times] of mutBySel.entries()) {
    if (times.length >= 3) {
      for (let i = 0; i <= times.length - 3; i += 1) {
        if (times[i + 2] - times[i] <= 800) {
          pushUnique(
            `flicker:${sel}`,
            `Rapid DOM state oscillation on ${sel} (${times.length} mutations in ${Math.round(times[times.length - 1] - times[0])}ms)`
          );
          break;
        }
      }
    }
  }

  return anomalies.slice(0, 6);
}

export function summarizeRepro(events, durationMs = 0) {
  const list = Array.isArray(events) ? events : [];
  let clicks = 0;
  let hovers = 0;
  let scrolls = 0;
  let mutations = 0;
  let inputs = 0;
  let keys = 0;
  let consoleErrors = 0;
  let consoleWarns = 0;
  let failedRequests = 0;

  let firstFailureMs = Infinity;
  for (const ev of list) {
    if (ev.kind === "click" || ev.kind === "dblclick") clicks += 1;
    else if (ev.kind === "hover") hovers += 1;
    else if (ev.kind === "scroll") scrolls += 1;
    else if (ev.kind === "mutation") mutations += 1;
    else if (ev.kind === "input") inputs += 1;
    else if (ev.kind === "key") keys += 1;
    else if (ev.kind === "error") {
      consoleErrors += 1;
      firstFailureMs = Math.min(firstFailureMs, ev.tMs || 0);
    } else if (ev.kind === "console") {
      if (ev.level === "error") {
        consoleErrors += 1;
        firstFailureMs = Math.min(firstFailureMs, ev.tMs || 0);
      } else if (ev.level === "warn") {
        consoleWarns += 1;
      }
    } else if (ev.kind === "network" && ev.failed) {
      failedRequests += 1;
      firstFailureMs = Math.min(firstFailureMs, ev.tMs || 0);
    }
  }

  // Pick highest-signal primary target: last click before first failure, else first click, else first hover/mutation
  const clickable = list.filter((ev) => (ev.kind === "click" || ev.kind === "dblclick") && ev.selector);
  let primary = null;
  if (clickable.length > 0) {
    if (Number.isFinite(firstFailureMs)) {
      const beforeFail = [...clickable].reverse().find((ev) => (ev.tMs || 0) <= firstFailureMs);
      primary = beforeFail || clickable[0];
    } else {
      primary = clickable[0];
    }
  } else {
    primary = list.find((ev) => (ev.kind === "hover" || ev.kind === "input" || ev.kind === "mutation") && ev.selector) || null;
  }

  const anomalies = detectReproAnomalies(list);
  const interactions = clicks + hovers + scrolls + inputs + keys;

  return {
    durationMs: Math.max(0, Math.round(durationMs)),
    totalEvents: list.length,
    interactions,
    clicks,
    hovers,
    scrolls,
    mutations,
    inputs,
    keys,
    consoleErrors,
    consoleWarns,
    failedRequests,
    anomalies,
    primaryTarget: primary
      ? {
          selector: primary.selector || "",
          label: primary.label || primary.selector || "",
          component: primary.component || "",
        }
      : null,
  };
}

export function formatReproEventLine(ev) {
  const ts = formatReproOffset(ev.tMs);
  if (ev.kind === "network") {
    const status = ev.status ? `HTTP ${ev.status}` : "ERR";
    const dur = Number.isFinite(ev.durationMs) ? ` (${Math.round(ev.durationMs)}ms)` : "";
    const detail = ev.detail ? ` — ${ev.detail}` : "";
    return `${ts} [NET ${status}] ${ev.method || "GET"} ${ev.url || ""}${dur}${detail}`;
  }
  if (ev.kind === "console" || ev.kind === "error") {
    const tag = ev.kind === "error" ? "EXCEPTION" : ev.level === "warn" ? "CONSOLE.WARN" : "CONSOLE.ERROR";
    return `${ts} [${tag}] ${ev.detail || ""}`;
  }
  if (ev.kind === "scroll") {
    return `${ts} [SCROLL] ${ev.detail || `y=${Math.round(ev.scrollY || 0)}`}`;
  }
  if (ev.kind === "mutation") {
    const target = ev.selector ? ` on ${ev.selector}` : "";
    return `${ts} [DOM] ${ev.detail || "state changed"}${target}`;
  }
  const target = ev.label || ev.selector || "";
  const comp = ev.component ? ` <${ev.component}>` : "";
  const extra = ev.detail ? ` · ${ev.detail}` : "";
  const sel = ev.selector && ev.selector !== ev.label ? ` (${ev.selector})` : "";
  return `${ts} [${String(ev.kind || "event").toUpperCase()}] ${target}${comp}${sel}${extra}`;
}

export function formatReproMarkdown(repro) {
  if (!repro || typeof repro !== "object") return "";
  const durSec = ((repro.durationMs || 0) / 1000).toFixed(1);
  const sum = repro.summary || summarizeRepro(repro.events || [], repro.durationMs || 0);
  const lines = [
    `### Micro-Repro Trace (${durSec}s · ${repro.captureMode || "trace"})`,
    `Summary: ${sum.interactions} interaction(s), ${sum.consoleErrors} console error(s), ${sum.failedRequests} failed 4xx/5xx request(s), ${sum.mutations} DOM mutation(s).`,
  ];
  if (Array.isArray(sum.anomalies) && sum.anomalies.length > 0) {
    lines.push("", "Detected signals:");
    for (const signal of sum.anomalies) {
      lines.push(`- ${signal}`);
    }
  }
  const events = Array.isArray(repro.events) ? repro.events : [];
  if (events.length > 0) {
    lines.push("", "Timeline:");
    for (const ev of events.slice(0, 60)) {
      lines.push(`- ${formatReproEventLine(ev)}`);
    }
  }
  return lines.join("\n");
}

export function serializeReproForTransport(repro) {
  if (!repro || typeof repro !== "object") return null;
  const events = (Array.isArray(repro.events) ? repro.events : []).slice(0, MAX_REPRO_EVENTS).map((ev) => ({
    tMs: Math.max(0, Math.round(Number(ev.tMs) || 0)),
    kind: String(ev.kind || "event").slice(0, 24),
    ...(ev.level ? { level: String(ev.level).slice(0, 16) } : {}),
    ...(ev.selector ? { selector: String(ev.selector).slice(0, 320) } : {}),
    ...(ev.label ? { label: String(ev.label).slice(0, 120) } : {}),
    ...(ev.component ? { component: String(ev.component).slice(0, 80) } : {}),
    ...(ev.detail ? { detail: String(ev.detail).slice(0, 280) } : {}),
    ...(ev.method ? { method: String(ev.method).slice(0, 16) } : {}),
    ...(ev.url ? { url: String(ev.url).slice(0, 260) } : {}),
    ...(Number.isFinite(ev.status) ? { status: Math.round(ev.status) } : {}),
    ...(Number.isFinite(ev.durationMs) ? { durationMs: Math.round(ev.durationMs) } : {}),
    ...(ev.failed ? { failed: true } : {}),
    ...(Number.isFinite(ev.dwellMs) ? { dwellMs: Math.round(ev.dwellMs) } : {}),
    ...(Number.isFinite(ev.scrollY) ? { scrollY: Math.round(ev.scrollY) } : {}),
    ...(Number.isFinite(ev.deltaY) ? { deltaY: Math.round(ev.deltaY) } : {}),
  }));

  const summary = summarizeRepro(events, repro.durationMs || 0);
  const clip =
    repro.clip && typeof repro.clip === "object"
      ? {
          mimeType: String(repro.clip.mimeType || "video/webm").slice(0, 64),
          durationMs: Math.max(0, Math.round(Number(repro.clip.durationMs) || 0)),
          sizeBytes: Math.max(0, Math.round(Number(repro.clip.sizeBytes) || 0)),
          ...(typeof repro.clip.dataUrl === "string" &&
          repro.clip.dataUrl.startsWith("data:video/") &&
          repro.clip.sizeBytes <= MAX_CLIP_BYTES
            ? { dataUrl: repro.clip.dataUrl }
            : {}),
        }
      : null;

  const keyframes = (Array.isArray(repro.keyframes) ? repro.keyframes : [])
    .slice(0, MAX_REPRO_KEYFRAMES)
    .filter((kf) => kf && typeof kf.thumbUrl === "string" && kf.thumbUrl.startsWith("data:image/"))
    .map((kf) => ({
      tMs: Math.max(0, Math.round(Number(kf.tMs) || 0)),
      reason: String(kf.reason || "frame").slice(0, 24),
      label: String(kf.label || "").slice(0, 100),
      thumbUrl: kf.thumbUrl,
    }));

  return {
    id: String(repro.id || `repro_${Date.now()}`).slice(0, 64),
    durationMs: Math.max(0, Math.round(Number(repro.durationMs) || 0)),
    maxDurationMs: clampReproDuration(repro.maxDurationMs || DEFAULT_REPRO_MS),
    captureMode: String(repro.captureMode || "trace").slice(0, 32),
    startedAt: typeof repro.startedAt === "string" ? repro.startedAt.slice(0, 40) : new Date().toISOString(),
    viewport: repro.viewport || null,
    summary,
    events,
    keyframes,
    clip,
  };
}

export function releaseReproMedia(item) {
  if (typeof URL === "undefined" || typeof URL.revokeObjectURL !== "function") return;
  const list = Array.isArray(item) ? item : [item];
  for (const entry of list) {
    const repro = entry?.repro || entry;
    const blobUrl = repro?.clip?.blobUrl;
    if (typeof blobUrl === "string" && blobUrl.startsWith("blob:")) {
      try {
        URL.revokeObjectURL(blobUrl);
      } catch {
      }
    }
  }
}

export function pickSupportedVideoMime() {
  if (typeof globalThis.MediaRecorder === "undefined" || typeof globalThis.MediaRecorder.isTypeSupported !== "function") {
    return "";
  }
  const candidates = [
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
    "video/mp4",
  ];
  for (const mime of candidates) {
    try {
      if (globalThis.MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
    }
  }
  return "";
}

export function supportsTabVideoCapture() {
  return (
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices) &&
    typeof navigator.mediaDevices.getDisplayMedia === "function" &&
    typeof globalThis.MediaRecorder !== "undefined"
  );
}

function readBlobAsDataUrl(blob) {
  return new Promise((resolve) => {
    try {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => resolve("");
      reader.readAsDataURL(blob);
    } catch {
      resolve("");
    }
  });
}

function isInterestingHoverTarget(el) {
  if (!el || el.nodeType !== 1 || el === document.body || el === document.documentElement) return false;
  if (INTERACTIVE_HOVER_TAGS.has(el.tagName)) return true;
  if (el.getAttribute("role") || el.getAttribute("data-testid") || el.getAttribute("aria-haspopup") || el.getAttribute("aria-expanded") !== null) {
    return true;
  }
  if (el.classList && el.classList.length > 0) {
    try {
      const cs = window.getComputedStyle(el);
      if (cs.cursor === "pointer") return true;
      if (cs.transitionDuration && cs.transitionDuration !== "0s") return true;
    } catch {
    }
  }
  return false;
}

function describeMutation(record) {
  if (!record || !record.target || record.target.nodeType !== 1) return null;
  const el = record.target;
  if (record.type === "attributes") {
    const attr = record.attributeName || "";
    if (!MODAL_OR_STATE_ATTRS.has(attr)) return null;
    if (attr === "class") {
      const cls = String(el.className || "").trim();
      const shortCls = cls ? `.${cls.split(/\s+/).slice(0, 3).join(".")}` : "(cleared)";
      return `class -> ${shortCls}`;
    }
    const val = el.getAttribute(attr);
    return val === null ? `removed [${attr}]` : `${attr}="${String(val).slice(0, 48)}"`;
  }
  if (record.type === "childList") {
    const added = Array.from(record.addedNodes || []).filter((n) => n.nodeType === 1 && !isOverlayNode(n));
    const removed = Array.from(record.removedNodes || []).filter((n) => n.nodeType === 1 && !isOverlayNode(n));
    const notable = added.find((n) => n.tagName === "DIALOG" || n.getAttribute("role") === "dialog" || n.getAttribute("role") === "alert" || n.getAttribute("role") === "tooltip" || /modal|dialog|drawer|toast|popover|menu/i.test(String(n.className || n.id || "")));
    if (notable) return `mounted ${quickLabel(notable)}`;
    const gone = removed.find((n) => n.tagName === "DIALOG" || n.getAttribute("role") === "dialog" || /modal|dialog|drawer|toast|popover|menu/i.test(String(n.className || n.id || "")));
    if (gone) return `unmounted ${quickLabel(gone)}`;
  }
  return null;
}

const KEYFRAME_MAX_EDGE = 360;
const KEYFRAME_QUALITY = 0.58;
const KEYFRAME_NATIVE_TIMEOUT_MS = 650;
const KEYFRAME_IDLE_TIMEOUT_MS = 650;
const KEYFRAME_H2C_TIMEOUT_MS = 550;
const KEYFRAME_SLOW_H2C_MS = 220;
const KEYFRAME_BASE_COOLDOWN_MS = 900;
const KEYFRAME_MAX_FALLBACK_COOLDOWN_MS = 2400;

export function waitForIdleSlice(timeoutMs = KEYFRAME_IDLE_TIMEOUT_MS, isAborted = null) {
  if (typeof isAborted === "function" && isAborted()) return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    let idleId = null;
    let timerId = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (idleId !== null && typeof globalThis.cancelIdleCallback === "function") {
        try {
          globalThis.cancelIdleCallback(idleId);
        } catch {
        }
      }
      if (timerId !== null) clearTimeout(timerId);
      resolve(!(typeof isAborted === "function" && isAborted()));
    };
    if (typeof globalThis.requestIdleCallback === "function") {
      idleId = globalThis.requestIdleCallback(finish, { timeout: Math.max(80, Number(timeoutMs) || KEYFRAME_IDLE_TIMEOUT_MS) });
      // Guard against environments where requestIdleCallback never fires on hidden tabs
      timerId = setTimeout(finish, Math.max(120, (Number(timeoutMs) || KEYFRAME_IDLE_TIMEOUT_MS) + 60));
    } else {
      timerId = setTimeout(finish, Math.min(120, Math.max(40, Number(timeoutMs) || 80)));
    }
  });
}

async function grabTabStreamThumb(stream, { maxEdge = KEYFRAME_MAX_EDGE, quality = KEYFRAME_QUALITY } = {}) {
  if (!stream || typeof stream.getVideoTracks !== "function") return "";
  if (typeof globalThis.document === "undefined" || typeof globalThis.ImageCapture !== "function") return "";
  const track = stream.getVideoTracks().find((tr) => tr && tr.readyState === "live");
  if (!track) return "";
  let bmp = null;
  try {
    const ic = new globalThis.ImageCapture(track);
    if (typeof ic.grabFrame !== "function") return "";
    const grabbed = await raceWithTimeout(ic.grabFrame(), 250);
    if (grabbed.status !== "ok" || !grabbed.value || grabbed.value.width <= 0 || grabbed.value.height <= 0) {
      return "";
    }
    bmp = grabbed.value;
    const longest = Math.max(bmp.width, bmp.height);
    const scale = maxEdge > 0 && longest > maxEdge ? maxEdge / longest : 1;
    const dw = Math.max(1, Math.round(bmp.width * scale));
    const dh = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = dw;
    canvas.height = dh;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, 0, 0, dw, dh);
    return encodeCanvasSingle(canvas, { maxEdge: 0, quality }).dataUrl || "";
  } catch {
    return "";
  } finally {
    if (bmp && typeof bmp.close === "function") {
      try {
        bmp.close();
      } catch {
      }
    }
  }
}

export async function captureKeyframeThumb(apiBase, options = {}) {
  const {
    maxEdge = KEYFRAME_MAX_EDGE,
    quality = KEYFRAME_QUALITY,
    immediate = false,
    allowDomFallback = true,
    nativeTimeoutMs = KEYFRAME_NATIVE_TIMEOUT_MS,
    idleTimeoutMs = KEYFRAME_IDLE_TIMEOUT_MS,
    tabStream = null,
    isAborted = null,
    onCaptureMeta = null,
    // Dependency hooks for deterministic unit testing
    nativeCapture = captureNativeFrame,
    downscaleDataUrl = downscaleDataUrlToThumb,
    html2canvasLoader = loadHtml2Canvas,
    waitForIdle = waitForIdleSlice,
  } = options;

  const aborted = () => typeof isAborted === "function" && isAborted();
  if (aborted()) return "";

  const perfNow = () => (typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now());

  // Tier 0: Grab directly from active Micro-Repro tab MediaStream (zero DOM clone, zero IPC)
  if (tabStream) {
    const t0 = perfNow();
    const streamThumb = await grabTabStreamThumb(tabStream, { maxEdge, quality });
    if (aborted()) return "";
    if (streamThumb) {
      if (typeof onCaptureMeta === "function") {
        onCaptureMeta({ engine: "tab-stream", durationMs: Math.round(perfNow() - t0), deferred: false });
      }
      return streamThumb;
    }
  }

  // Tier 1: Native compositor capture (Electron webview.capturePage / CDP / ScreenCapture)
  if (typeof nativeCapture === "function") {
    const t0 = perfNow();
    try {
      const vp = typeof window !== "undefined"
        ? { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1 }
        : { width: 1280, height: 800, dpr: 1 };
      const nativeOut = await raceWithTimeout(
        nativeCapture({
          viewport: vp,
          quality: Math.max(0.6, quality),
          timeoutMs: nativeTimeoutMs,
          maxEdge,
        }),
        nativeTimeoutMs + 120
      );
      if (aborted()) return "";
      const frame = nativeOut.status === "ok" ? nativeOut.value : null;
      if (frame && typeof frame.dataUrl === "string" && frame.dataUrl.startsWith("data:image/")) {
        const alreadySmall =
          Number(frame.width) > 0 &&
          Number(frame.height) > 0 &&
          Math.max(Number(frame.width), Number(frame.height)) <= maxEdge;
        const thumbUrl = alreadySmall
          ? frame.dataUrl
          : await downscaleDataUrl(frame.dataUrl, { maxEdge, quality, timeoutMs: nativeTimeoutMs });
        if (aborted()) return "";
        if (thumbUrl) {
          if (typeof onCaptureMeta === "function") {
            onCaptureMeta({
              engine: frame.engine || "native",
              durationMs: Math.round(perfNow() - t0),
              deferred: false,
            });
          }
          return thumbUrl;
        }
      }
    } catch {
      // Fall through cleanly to idle-deferred html2canvas fallback
    }
  }

  // Tier 2: Idle-deferred html2canvas last-resort fallback (never blocks active click/race/animation frame)
  if (!allowDomFallback || typeof window === "undefined" || typeof document === "undefined") return "";
  if (!immediate) {
    const okToProceed = await waitForIdle(idleTimeoutMs, isAborted);
    if (!okToProceed || aborted()) return "";
  }

  const tDom = perfNow();
  try {
    const h2c = await raceWithTimeout(html2canvasLoader(apiBase), 700);
    if (aborted()) return "";
    if (h2c.status !== "ok" || typeof h2c.value !== "function") return "";
    const width = window.innerWidth;
    const height = window.innerHeight;
    const task = h2c.value(document.body, {
      x: window.scrollX || 0,
      y: window.scrollY || 0,
      width,
      height,
      windowWidth: width,
      windowHeight: height,
      scrollX: 0,
      scrollY: 0,
      scale: 0.32,
      useCORS: true,
      allowTaint: false,
      logging: false,
      ignoreElements: (node) => isOverlayNode(node),
    });
    const out = await raceWithTimeout(task, KEYFRAME_H2C_TIMEOUT_MS);
    if (aborted()) return "";
    if (out.status !== "ok" || !out.value) return "";
    const encoded = encodeCanvasSingle(out.value, { maxEdge, quality }).dataUrl;
    if (encoded && typeof onCaptureMeta === "function") {
      onCaptureMeta({
        engine: "html2canvas",
        durationMs: Math.round(perfNow() - tDom),
        deferred: !immediate,
      });
    }
    return encoded;
  } catch {
    return "";
  }
}

export function createReproRecorder() {
  let active = false;
  let startedAtPerf = 0;
  let startedAtIso = "";
  let maxDurationMs = DEFAULT_REPRO_MS;
  let recordingId = "";
  let apiBase = "";
  let events = [];
  let keyframes = [];
  let keyframeBusy = false;
  let lastKeyframeAt = -10000;
  let fallbackCooldownMs = KEYFRAME_BASE_COOLDOWN_MS;
  let lastKeyframeWasDomFallback = false;
  let captureGen = 0;
  let tickTimer = null;
  let autoStopTimer = null;
  let startFrameTimer = null;
  let hoverTimer = null;
  let pendingHoverEl = null;
  let onTickCb = null;
  let onEventCb = null;
  let onStopCb = null;
  let anchorTargetRef = null;
  let lastClickedElement = null;
  let firstClickedElement = null;

  // Cleanup handles
  let restoreConsoleError = null;
  let restoreConsoleWarn = null;
  let restoreFetch = null;
  let restoreXhrOpen = null;
  let restoreXhrSend = null;
  let mutationObserver = null;
  let mediaStream = null;
  let mediaRecorder = null;
  let videoChunks = [];
  let videoMime = "";
  let videoClipReady = false;
  let listenersAttached = false;

  const nowOffset = () => Math.max(0, Math.round(performance.now() - startedAtPerf));

  function liveCounts() {
    let interactions = 0;
    let errors = 0;
    let failedNet = 0;
    for (const ev of events) {
      if (ev.kind === "click" || ev.kind === "dblclick" || ev.kind === "hover" || ev.kind === "scroll" || ev.kind === "input" || ev.kind === "key") {
        interactions += 1;
      } else if (ev.kind === "error" || (ev.kind === "console" && ev.level === "error")) {
        errors += 1;
      } else if (ev.kind === "network" && ev.failed) {
        failedNet += 1;
      }
    }
    return {
      elapsedMs: active ? Math.min(maxDurationMs, nowOffset()) : 0,
      maxDurationMs,
      interactions,
      errors,
      failedNet,
      totalEvents: events.length,
      hasTabClip: Boolean(mediaRecorder && mediaRecorder.state === "recording"),
    };
  }

  function pushEvent(ev, { requestFrame = false, frameReason = "event", frameLabel = "" } = {}) {
    if (!active) return;
    const entry = {
      tMs: Number.isFinite(ev.tMs) ? Math.max(0, Math.round(ev.tMs)) : nowOffset(),
      ...ev,
    };
    events.push(entry);
    if (events.length > MAX_REPRO_EVENTS * 2) {
      events = coalesceReproEvents(events, MAX_REPRO_EVENTS);
    }
    if (onEventCb) {
      try {
        onEventCb(entry, liveCounts());
      } catch {
      }
    }
    if (requestFrame) {
      void maybeCaptureKeyframe(frameReason, frameLabel, entry.tMs);
    }
  }

  async function maybeCaptureKeyframe(reason, label, tMs) {
    if (!active || keyframeBusy || keyframes.length >= MAX_REPRO_KEYFRAMES - 1) return;
    const now = performance.now();
    const minGap = lastKeyframeWasDomFallback ? fallbackCooldownMs : KEYFRAME_BASE_COOLDOWN_MS;
    if (reason !== "start" && now - lastKeyframeAt < minGap) return;
    const myGen = captureGen;
    keyframeBusy = true;
    lastKeyframeAt = now;
    try {
      const thumbUrl = await captureKeyframeThumb(apiBase, {
        immediate: false,
        tabStream: mediaStream,
        isAborted: () => !active || myGen !== captureGen,
        onCaptureMeta: (meta) => {
          if (meta && meta.engine === "html2canvas") {
            lastKeyframeWasDomFallback = true;
            if (meta.durationMs > KEYFRAME_SLOW_H2C_MS) {
              fallbackCooldownMs = Math.min(
                KEYFRAME_MAX_FALLBACK_COOLDOWN_MS,
                Math.max(fallbackCooldownMs, Math.round(meta.durationMs * 6))
              );
            }
          } else {
            lastKeyframeWasDomFallback = false;
            fallbackCooldownMs = KEYFRAME_BASE_COOLDOWN_MS;
          }
        },
      });
      if (thumbUrl && active && myGen === captureGen) {
        keyframes.push({
          tMs: Math.max(0, Math.round(tMs)),
          reason,
          label: String(label || reason).slice(0, 100),
          thumbUrl,
        });
      }
    } finally {
      keyframeBusy = false;
    }
  }

  function elementMeta(node) {
    if (!node || node.nodeType !== 1 || isOverlayNode(node)) return null;
    const selector = cssPath(node);
    const label = quickLabel(node);
    const source = inspectElementSource(node);
    return {
      selector,
      label,
      component: source?.component || "",
    };
  }

  function onClick(ev) {
    if (!active || isOverlayNode(ev.target)) return;
    const target = ev.target && ev.target.nodeType === 1 ? ev.target : null;
    if (!target) return;
    const meta = elementMeta(target);
    if (!meta) return;
    if (!firstClickedElement) firstClickedElement = target;
    lastClickedElement = target;
    pushEvent(
      {
        kind: ev.type === "dblclick" ? "dblclick" : "click",
        ...meta,
        x: Math.round(ev.clientX || 0),
        y: Math.round(ev.clientY || 0),
      },
      { requestFrame: true, frameReason: "click", frameLabel: meta.label }
    );
  }

  function onPointerOver(ev) {
    if (!active || isOverlayNode(ev.target)) return;
    const raw = ev.target && ev.target.nodeType === 1 ? ev.target : null;
    if (!raw) return;
    const candidate = raw.closest ? raw.closest("button, a, [role='button'], [data-testid], summary, details, .feature-row, .card") || raw : raw;
    if (!candidate || isOverlayNode(candidate) || !isInterestingHoverTarget(candidate)) return;
    if (pendingHoverEl === candidate) return;
    if (hoverTimer) {
      clearTimeout(hoverTimer);
      hoverTimer = null;
    }
    pendingHoverEl = candidate;
    const enteredAt = performance.now();
    hoverTimer = setTimeout(() => {
      hoverTimer = null;
      if (!active || pendingHoverEl !== candidate) return;
      const meta = elementMeta(candidate);
      if (!meta) return;
      pushEvent({
        kind: "hover",
        ...meta,
        dwellMs: Math.round(performance.now() - enteredAt),
      });
    }, 140);
  }

  function onPointerOut(ev) {
    if (pendingHoverEl && ev.target && pendingHoverEl.contains(ev.target)) {
      if (hoverTimer) {
        clearTimeout(hoverTimer);
        hoverTimer = null;
      }
      pendingHoverEl = null;
    }
  }

  function onScroll() {
    if (!active) return;
    pushEvent({
      kind: "scroll",
      scrollX: Math.round(window.scrollX || 0),
      scrollY: Math.round(window.scrollY || 0),
      detail: `scroll (y=${Math.round(window.scrollY || 0)})`,
    });
  }

  function onKeyDown(ev) {
    if (!active || isOverlayNode(ev.target)) return;
    const key = String(ev.key || "");
    if (!["Enter", "Escape", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", " "].includes(key)) {
      return;
    }
    const target = ev.target && ev.target.nodeType === 1 ? ev.target : null;
    const meta = target ? elementMeta(target) : { selector: "", label: "", component: "" };
    pushEvent({
      kind: "key",
      ...meta,
      detail: key === " " ? "Space" : key,
    });
  }

  function onInput(ev) {
    if (!active || isOverlayNode(ev.target)) return;
    const target = ev.target && ev.target.nodeType === 1 ? ev.target : null;
    if (!target) return;
    const meta = elementMeta(target);
    if (!meta) return;
    const inputType = String(target.type || "").toLowerCase();
    const isSecret = inputType === "password" || /pass|secret|token|card|cvv/i.test(`${target.name || ""} ${target.id || ""}`);
    const len = typeof target.value === "string" ? target.value.length : 0;
    pushEvent({
      kind: "input",
      ...meta,
      detail: isSecret ? "edited secret field" : `value length=${len}`,
    });
  }

  function onWindowError(ev) {
    if (!active) return;
    const msg = ev?.error ? formatConsoleArgs([ev.error]) : String(ev?.message || "Uncaught error").slice(0, 260);
    pushEvent(
      {
        kind: "error",
        level: "error",
        detail: msg,
      },
      { requestFrame: true, frameReason: "error", frameLabel: msg.slice(0, 48) }
    );
  }

  function onUnhandledRejection(ev) {
    if (!active) return;
    const msg = formatConsoleArgs([ev?.reason || "Unhandled promise rejection"]);
    pushEvent(
      {
        kind: "error",
        level: "error",
        detail: `UnhandledRejection: ${msg}`.slice(0, 280),
      },
      { requestFrame: true, frameReason: "error", frameLabel: "UnhandledRejection" }
    );
  }

  function installInterceptors() {
    if (listenersAttached) return;
    listenersAttached = true;

    document.addEventListener("click", onClick, true);
    document.addEventListener("dblclick", onClick, true);
    document.addEventListener("pointerover", onPointerOver, true);
    document.addEventListener("pointerout", onPointerOut, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("input", onInput, true);
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    window.addEventListener("error", onWindowError, true);
    window.addEventListener("unhandledrejection", onUnhandledRejection, true);

    // Console error / warn interception
    const origError = console.error;
    const origWarn = console.warn;
    restoreConsoleError = () => {
      if (console.error === wrappedError) console.error = origError;
    };
    restoreConsoleWarn = () => {
      if (console.warn === wrappedWarn) console.warn = origWarn;
    };
    function wrappedError(...args) {
      try {
        if (active) {
          const msg = formatConsoleArgs(args);
          if (msg) {
            pushEvent(
              { kind: "console", level: "error", detail: msg },
              { requestFrame: true, frameReason: "error", frameLabel: msg.slice(0, 48) }
            );
          }
        }
      } catch {
      }
      return origError.apply(console, args);
    }
    function wrappedWarn(...args) {
      try {
        if (active) {
          const msg = formatConsoleArgs(args);
          if (msg) {
            pushEvent({ kind: "console", level: "warn", detail: msg });
          }
        }
      } catch {
      }
      return origWarn.apply(console, args);
    }
    console.error = wrappedError;
    console.warn = wrappedWarn;

    // Fetch interception (non-invasive, clones body only on 4xx/5xx)
    if (typeof window.fetch === "function") {
      const origFetch = window.fetch;
      const baseOrigin = window.location?.origin || "";
      const wrappedFetch = async function patchedFetch(input, init) {
        const rawUrl = typeof input === "string" ? input : input?.url || "";
        const method = String(init?.method || (typeof input === "object" && input?.method) || "GET").toUpperCase();
        if (!active || isInternalRedlineUrl(rawUrl)) {
          return origFetch.apply(this, arguments);
        }
        const startMs = nowOffset();
        const cleanUrl = scrubUrl(rawUrl, baseOrigin);
        try {
          const res = await origFetch.apply(this, arguments);
          const endMs = nowOffset();
          if (active && res && res.status >= 400) {
            let detail = res.statusText || "";
            try {
              const cloned = res.clone();
              const text = await cloned.text();
              if (text) detail = text.replace(/\s+/g, " ").trim().slice(0, 140);
            } catch {
            }
            pushEvent(
              {
                tMs: endMs,
                startMs,
                endMs,
                kind: "network",
                level: res.status >= 500 ? "error" : "warn",
                method,
                url: cleanUrl,
                status: res.status,
                durationMs: Math.max(0, endMs - startMs),
                failed: true,
                detail,
              },
              { requestFrame: true, frameReason: "network", frameLabel: `${res.status} ${cleanUrl}` }
            );
          } else if (active && res) {
            // Track successful slow/overlapping API requests subtly only if we want race detection on non-asset fetches
            const isApi = /\/api\/|\.json(\?|$)/i.test(cleanUrl) || method !== "GET";
            if (isApi) {
              pushEvent({
                tMs: endMs,
                startMs,
                endMs,
                kind: "network",
                level: "info",
                method,
                url: cleanUrl,
                status: res.status,
                durationMs: Math.max(0, endMs - startMs),
                failed: false,
              });
            }
          }
          return res;
        } catch (err) {
          const endMs = nowOffset();
          if (active) {
            pushEvent(
              {
                tMs: endMs,
                startMs,
                endMs,
                kind: "network",
                level: "error",
                method,
                url: cleanUrl,
                status: 0,
                durationMs: Math.max(0, endMs - startMs),
                failed: true,
                detail: String(err?.message || err || "Network error").slice(0, 140),
              },
              { requestFrame: true, frameReason: "network", frameLabel: `ERR ${cleanUrl}` }
            );
          }
          throw err;
        }
      };
      restoreFetch = () => {
        if (window.fetch === wrappedFetch) window.fetch = origFetch;
      };
      window.fetch = wrappedFetch;
    }

    // XHR interception
    if (typeof window.XMLHttpRequest === "function") {
      const proto = window.XMLHttpRequest.prototype;
      const origOpen = proto.open;
      const origSend = proto.send;
      const baseOrigin = window.location?.origin || "";
      const wrappedOpen = function patchedOpen(method, url) {
        this.__rlReproMeta = { method: String(method || "GET").toUpperCase(), url: String(url || "") };
        return origOpen.apply(this, arguments);
      };
      const wrappedSend = function patchedSend() {
        const meta = this.__rlReproMeta;
        if (active && meta && !isInternalRedlineUrl(meta.url)) {
          const startMs = nowOffset();
          const cleanUrl = scrubUrl(meta.url, baseOrigin);
          const onDone = () => {
            if (!active) return;
            const endMs = nowOffset();
            const status = Number(this.status) || 0;
            if (status >= 400 || status === 0) {
              let detail = this.statusText || "";
              try {
                if (typeof this.responseText === "string" && this.responseText) {
                  detail = this.responseText.replace(/\s+/g, " ").trim().slice(0, 140);
                }
              } catch {
              }
              pushEvent(
                {
                  tMs: endMs,
                  startMs,
                  endMs,
                  kind: "network",
                  level: status >= 500 || status === 0 ? "error" : "warn",
                  method: meta.method,
                  url: cleanUrl,
                  status,
                  durationMs: Math.max(0, endMs - startMs),
                  failed: true,
                  detail,
                },
                { requestFrame: true, frameReason: "network", frameLabel: `${status || "ERR"} ${cleanUrl}` }
              );
            }
          };
          this.addEventListener("load", onDone, { once: true });
          this.addEventListener("error", onDone, { once: true });
          this.addEventListener("timeout", onDone, { once: true });
        }
        return origSend.apply(this, arguments);
      };
      restoreXhrOpen = () => {
        if (proto.open === wrappedOpen) proto.open = origOpen;
      };
      restoreXhrSend = () => {
        if (proto.send === wrappedSend) proto.send = origSend;
      };
      proto.open = wrappedOpen;
      proto.send = wrappedSend;
    }

    // Targeted MutationObserver for modal/animation/state changes
    if (typeof MutationObserver === "function" && document.body) {
      let mutBurst = 0;
      let mutWindowStart = performance.now();
      mutationObserver = new MutationObserver((records) => {
        if (!active) return;
        const now = performance.now();
        if (now - mutWindowStart > 400) {
          mutWindowStart = now;
          mutBurst = 0;
        }
        for (const rec of records) {
          if (mutBurst >= 6) break;
          const node = rec.target;
          if (!node || node.nodeType !== 1 || isOverlayNode(node)) continue;
          const desc = describeMutation(rec);
          if (!desc) continue;
          mutBurst += 1;
          const meta = elementMeta(node);
          if (!meta) continue;
          pushEvent({
            kind: "mutation",
            ...meta,
            detail: desc,
          });
        }
      });
      try {
        mutationObserver.observe(document.body, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ["class", "open", "hidden", "aria-expanded", "aria-hidden", "aria-modal", "data-state", "data-open"],
        });
      } catch {
      }
    }
  }

  function teardownInterceptors() {
    if (hoverTimer) {
      clearTimeout(hoverTimer);
      hoverTimer = null;
    }
    pendingHoverEl = null;
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    if (autoStopTimer) {
      clearTimeout(autoStopTimer);
      autoStopTimer = null;
    }
    if (startFrameTimer) {
      clearTimeout(startFrameTimer);
      startFrameTimer = null;
    }
    if (listenersAttached) {
      listenersAttached = false;
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("dblclick", onClick, true);
      document.removeEventListener("pointerover", onPointerOver, true);
      document.removeEventListener("pointerout", onPointerOut, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("input", onInput, true);
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("error", onWindowError, true);
      window.removeEventListener("unhandledrejection", onUnhandledRejection, true);
    }
    if (restoreConsoleError) {
      restoreConsoleError();
      restoreConsoleError = null;
    }
    if (restoreConsoleWarn) {
      restoreConsoleWarn();
      restoreConsoleWarn = null;
    }
    if (restoreFetch) {
      restoreFetch();
      restoreFetch = null;
    }
    if (restoreXhrOpen) {
      restoreXhrOpen();
      restoreXhrOpen = null;
    }
    if (restoreXhrSend) {
      restoreXhrSend();
      restoreXhrSend = null;
    }
    if (mutationObserver) {
      try {
        mutationObserver.disconnect();
      } catch {
      }
      mutationObserver = null;
    }
  }

  async function attachTabVideoStream() {
    if (!active || !supportsTabVideoCapture()) return false;
    if (mediaRecorder && mediaRecorder.state === "recording") return true;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 15, max: 20 } },
        audio: false,
        preferCurrentTab: true,
        selfBrowserSurface: "include",
      });
      if (!active) {
        stream.getTracks().forEach((tr) => tr.stop());
        return false;
      }
      mediaStream = stream;
      videoChunks = [];
      videoMime = pickSupportedVideoMime();
      const opts = { videoBitsPerSecond: 600_000 };
      if (videoMime) opts.mimeType = videoMime;
      mediaRecorder = new MediaRecorder(stream, opts);
      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) videoChunks.push(ev.data);
      };
      const [track] = stream.getVideoTracks();
      if (track) {
        track.addEventListener("ended", () => {
          if (active) void stop();
        }, { once: true });
      }
      mediaRecorder.start(250);
      videoClipReady = true;
      if (onTickCb) onTickCb(liveCounts());
      return true;
    } catch {
      return false;
    }
  }

  async function finalizeVideoClip(durationMs) {
    const rec = mediaRecorder;
    const stream = mediaStream;
    mediaRecorder = null;
    mediaStream = null;

    let clip = null;
    if (rec && rec.state !== "inactive") {
      await new Promise((resolve) => {
        const done = () => resolve();
        rec.addEventListener("stop", done, { once: true });
        try {
          rec.stop();
        } catch {
          resolve();
        }
        setTimeout(resolve, 600);
      });
    }
    if (stream) {
      try {
        stream.getTracks().forEach((tr) => tr.stop());
      } catch {
      }
    }

    if (videoChunks.length > 0) {
      const type = videoMime || videoChunks[0]?.type || "video/webm";
      const blob = new Blob(videoChunks, { type });
      videoChunks = [];
      if (blob.size > 0) {
        const blobUrl = typeof URL !== "undefined" && typeof URL.createObjectURL === "function" ? URL.createObjectURL(blob) : "";
        const dataUrl = blob.size <= MAX_CLIP_BYTES ? await readBlobAsDataUrl(blob) : "";
        clip = {
          mimeType: type,
          durationMs: Math.round(durationMs),
          sizeBytes: blob.size,
          blobUrl,
          dataUrl,
        };
      }
    } else {
      videoChunks = [];
    }
    return clip;
  }

  function scheduleAutoStop() {
    if (autoStopTimer) {
      clearTimeout(autoStopTimer);
      autoStopTimer = null;
    }
    if (!active) return;
    const remaining = Math.max(80, maxDurationMs - nowOffset());
    autoStopTimer = setTimeout(() => {
      if (active) void stop({ autoStopped: true });
    }, remaining);
  }

  async function start(options = {}) {
    if (active) return false;
    maxDurationMs = clampReproDuration(options.maxDurationMs ?? DEFAULT_REPRO_MS);
    apiBase = options.apiBase || "";
    onTickCb = typeof options.onTick === "function" ? options.onTick : null;
    onEventCb = typeof options.onEvent === "function" ? options.onEvent : null;
    onStopCb = typeof options.onStop === "function" ? options.onStop : null;
    anchorTargetRef = options.anchorTarget || null;
    lastClickedElement = null;
    firstClickedElement = null;
    events = [];
    keyframes = [];
    videoChunks = [];
    videoClipReady = false;
    keyframeBusy = false;
    lastKeyframeAt = -10000;
    fallbackCooldownMs = KEYFRAME_BASE_COOLDOWN_MS;
    lastKeyframeWasDomFallback = false;
    captureGen += 1;

    recordingId = `repro_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    startedAtPerf = performance.now();
    startedAtIso = new Date().toISOString();
    active = true;

    installInterceptors();

    if (options.captureTabClip) {
      await attachTabVideoStream();
    }

    // Defer start keyframe slightly so recording begins with 0ms main-thread lag
    startFrameTimer = setTimeout(() => {
      startFrameTimer = null;
      if (active) void maybeCaptureKeyframe("start", "Start", nowOffset());
    }, 180);

    tickTimer = setInterval(() => {
      if (!active) return;
      if (onTickCb) {
        try {
          onTickCb(liveCounts());
        } catch {
        }
      }
    }, 80);

    scheduleAutoStop();
    if (onTickCb) onTickCb(liveCounts());
    return true;
  }

  function setDuration(nextMs) {
    maxDurationMs = clampReproDuration(nextMs);
    if (active) {
      scheduleAutoStop();
      if (onTickCb) onTickCb(liveCounts());
    }
    return maxDurationMs;
  }

  async function stop({ cancelled = false, autoStopped = false } = {}) {
    if (!active) return null;
    active = false;
    captureGen += 1;
    const durationMs = Math.max(100, Math.min(maxDurationMs, nowOffset()));
    teardownInterceptors();

    const clip = cancelled ? (await finalizeVideoClip(0), null) : await finalizeVideoClip(durationMs);

    if (cancelled) {
      events = [];
      keyframes = [];
      if (onStopCb) {
        try {
          onStopCb(null, { cancelled: true, autoStopped });
        } catch {
        }
      }
      return null;
    }

    // Grab an optional quick closing keyframe if we don't have a video clip
    if (!clip && keyframes.length < MAX_REPRO_KEYFRAMES) {
      const endThumb = await captureKeyframeThumb(apiBase, { immediate: true });
      if (endThumb) {
        keyframes.push({
          tMs: Math.round(durationMs),
          reason: "end",
          label: "End",
          thumbUrl: endThumb,
        });
      }
    }

    const normalizedEvents = coalesceReproEvents(events, MAX_REPRO_EVENTS);
    const summary = summarizeRepro(normalizedEvents, durationMs);
    const captureMode = clip
      ? "trace+clip"
      : keyframes.length > 0
        ? "trace+keyframes"
        : "trace";

    const repro = {
      id: recordingId,
      durationMs: Math.round(durationMs),
      maxDurationMs,
      captureMode,
      startedAt: startedAtIso,
      viewport: captureViewport(),
      events: normalizedEvents,
      keyframes: keyframes.slice(0, MAX_REPRO_KEYFRAMES),
      clip,
      summary,
      autoStopped: Boolean(autoStopped),
    };

    let primaryTargetEl = null;
    if (summary.primaryTarget?.selector && typeof document !== "undefined") {
      try {
        const matched = document.querySelector(summary.primaryTarget.selector);
        if (matched && matched.isConnected && !isOverlayNode(matched)) {
          primaryTargetEl = matched;
        }
      } catch {
      }
    }

    const inferredEl =
      anchorTargetRef && anchorTargetRef.isConnected
        ? anchorTargetRef
        : primaryTargetEl
          ? primaryTargetEl
          : lastClickedElement && lastClickedElement.isConnected
            ? lastClickedElement
            : firstClickedElement && firstClickedElement.isConnected
              ? firstClickedElement
              : null;

    if (onStopCb) {
      try {
        onStopCb(repro, { cancelled: false, autoStopped, targetElement: inferredEl });
      } catch {
      }
    }
    return { repro, targetElement: inferredEl };
  }

  return {
    start,
    stop,
    cancel: () => stop({ cancelled: true }),
    setDuration,
    enableTabClip: attachTabVideoStream,
    isRecording: () => active,
    hasTabClip: () => videoClipReady,
    getLiveState: liveCounts,
    destroy: () => {
      if (active) {
        void stop({ cancelled: true });
      } else {
        teardownInterceptors();
      }
    },
  };
}
