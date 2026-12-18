// Lightweight ShadowPlay-style retroactive ring buffer (core bundle — last 8-10s before pressing B)
import { isOverlayNode, cssPath, quickLabel, captureViewport } from "./dom.js";
import { inspectElementSource } from "./component-source.js";
import { getTelemetryBus } from "./telemetry-bus.js";

const NAV_KEYS = new Set(["Enter", "Escape", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", " "]);
const STATE_ATTRS = ["class", "open", "hidden", "aria-expanded", "aria-hidden", "aria-modal", "data-state", "data-open"];
const isIssueEv = (e) =>
  e.kind === "error" ||
  (e.kind === "console" && e.level === "error") ||
  (e.kind === "network" && e.failed) ||
  (e.kind === "perf" && e.level === "error");

export function createInstantReplayBuffer(opts = {}) {
  const windowMs = Math.max(4000, Math.min(15_000, Number(opts.windowMs) || 10_000));
  const maxEvents = Math.max(40, Math.min(240, Number(opts.maxEvents) || 140));
  const nowFn =
    typeof opts.now === "function"
      ? opts.now
      : () => (typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now());
  const doc = opts.targetDocument !== undefined ? opts.targetDocument : (typeof document !== "undefined" ? document : null);
  const win = opts.targetWindow !== undefined ? opts.targetWindow : (typeof window !== "undefined" ? window : null);
  const PerfObs = opts.PerformanceObserver || (typeof globalThis.PerformanceObserver === "function" ? globalThis.PerformanceObserver : null);
  const MutObs = opts.MutationObserver || (typeof globalThis.MutationObserver === "function" ? globalThis.MutationObserver : null);
  const onStatus = typeof opts.onStatusChange === "function" ? opts.onStatusChange : null;

  const ring = [];
  let running = false;
  let paused = false;
  let lastTarget = null;
  let lastScroll = -1000;
  let lastEmit = -1000;
  let unsubBus = null;
  let mutObs = null;
  let perfObs = [];

  const prune = (now) => {
    const cut = now - windowMs;
    while (ring.length && ring[0].perfNow < cut) ring.shift();
    if (ring.length > maxEvents) ring.splice(0, ring.length - maxEvents);
  };

  const metaOf = (node) =>
    node && node.nodeType === 1 && !isOverlayNode(node)
      ? { selector: cssPath(node), label: quickLabel(node), component: inspectElementSource(node)?.component || "" }
      : null;

  const notify = (now, force) => {
    if (!onStatus || (!force && now - lastEmit < 450)) return;
    lastEmit = now;
    try {
      onStatus(getStatus(now));
    } catch {
    }
  };

  const push = (ev, customNow) => {
    if (!running || paused) return;
    const t = Number.isFinite(customNow) ? customNow : nowFn();
    ring.push({ perfNow: t, ev });
    prune(t);
    notify(t, isIssueEv(ev));
  };

  const onClick = (e) => {
    const node = e?.target?.nodeType === 1 ? e.target : null;
    const m = metaOf(node);
    if (!m) return;
    lastTarget = node;
    push({ kind: e.type === "dblclick" ? "dblclick" : "click", ...m });
  };

  const onInput = (e) => {
    const node = e?.target?.nodeType === 1 ? e.target : null;
    const m = metaOf(node);
    if (!m) return;
    const secret = String(node.type || "").toLowerCase() === "password" || /pass|secret|token|card|cvv/i.test(`${node.name || ""} ${node.id || ""}`);
    push({ kind: "input", ...m, detail: secret ? "edited secret field" : `value length=${typeof node.value === "string" ? node.value.length : 0}` });
  };

  const onKey = (e) => {
    if (!e || isOverlayNode(e.target) || !NAV_KEYS.has(String(e.key || ""))) return;
    const m = e.target?.nodeType === 1 ? metaOf(e.target) : null;
    push({ kind: "key", ...(m || { selector: "", label: "", component: "" }), detail: e.key === " " ? "Space" : String(e.key) });
  };

  const onScroll = () => {
    const t = nowFn();
    if (t - lastScroll < 220) return;
    lastScroll = t;
    const sx = win ? Math.round(win.scrollX || 0) : 0;
    const sy = win ? Math.round(win.scrollY || 0) : 0;
    push({ kind: "scroll", scrollX: sx, scrollY: sy, detail: `scroll (y=${sy})` }, t);
  };

  const onTelemetry = (ev) => {
    if (!ev || paused) return;
    if (ev.channel === "runtime") {
      const msg = ev.subtype === "unhandledrejection" ? `UnhandledRejection: ${ev.reasonText || "Promise rejected"}` : String(ev.errorMessage || ev.message || "Uncaught error");
      push({ kind: "error", level: "error", detail: msg.slice(0, 260) }, ev.perfNow);
    } else if (ev.channel === "console" && !ev.isInternal && ev.message) {
      push({ kind: "console", level: ev.level === "warn" ? "warn" : "error", detail: ev.message }, ev.perfNow);
    } else if (ev.channel === "network" && !(ev.transport === "xhr" && ev.aborted)) {
      const dur = Number.isFinite(ev.durationMs) ? ev.durationMs : 0;
      if (ev.failed) {
        const st = Number.isFinite(ev.status) ? ev.status : 0;
        const silent = ev.errorKind === "graphql" || ev.errorKind === "rpc";
        push({ kind: "network", level: st >= 500 || st === 0 || silent ? "error" : "warn", method: ev.method || "GET", url: ev.url || "", status: st, durationMs: dur, failed: true, ...(silent ? { errorKind: ev.errorKind } : {}), detail: ev.detail || ev.message || "" }, ev.endPerf);
      } else if (ev.transport === "fetch") {
        push({ kind: "network", level: "info", method: ev.method || "GET", url: ev.url || "", status: ev.status, durationMs: dur, failed: false }, ev.endPerf);
      }
    }
  };

  function start() {
    if (running) return;
    running = true;
    if (doc?.addEventListener) {
      doc.addEventListener("click", onClick, true);
      doc.addEventListener("dblclick", onClick, true);
      doc.addEventListener("input", onInput, true);
      doc.addEventListener("keydown", onKey, true);
    }
    win?.addEventListener?.("scroll", onScroll, { passive: true, capture: true });
    const bus = getTelemetryBus(opts.telemetryOptions || (opts.targetWindow ? { targetWindow: opts.targetWindow, targetConsole: opts.targetConsole, targetXhrProto: opts.targetXhrProto } : undefined));
    unsubBus = bus.subscribe({ windowError: true, consoleError: true, consoleWarn: true, network: true, networkDetail: true, networkSuccessApi: true, networkSilentErrors: opts.inspectSilentErrors === true, onEvent: onTelemetry });

    if (MutObs && doc?.body) {
      let burst = 0;
      let winStart = nowFn();
      mutObs = new MutObs((recs) => {
        if (!running || paused) return;
        const t = nowFn();
        if (t - winStart > 450) { winStart = t; burst = 0; }
        for (const r of recs) {
          if (burst >= 4) break;
          const m = metaOf(r.target);
          if (!m || !r.attributeName) continue;
          const v = r.target.getAttribute(r.attributeName);
          const desc = r.attributeName === "class" ? `class -> .${String(r.target.className || "").trim().split(/\s+/).slice(0, 2).join(".")}` : v === null ? `removed [${r.attributeName}]` : `${r.attributeName}="${String(v).slice(0, 36)}"`;
          burst += 1;
          push({ kind: "mutation", ...m, detail: desc }, t);
        }
      });
      try { mutObs.observe(doc.body, { subtree: true, attributes: true, attributeFilter: STATE_ATTRS }); } catch {}
    }

    if (PerfObs) {
      const addObs = (cfg, fn) => {
        try {
          const obs = new PerfObs((list) => { if (running && !paused) for (const e of list?.getEntries?.() || []) fn(e); });
          obs.observe(cfg);
          perfObs.push(obs);
        } catch {}
      };
      addObs({ type: "layout-shift", buffered: false }, (e) => {
        if (!e || e.hadRecentInput || !(Number(e.value) >= 0.05)) return;
        const val = Math.round(Number(e.value) * 1000) / 1000;
        const src = Array.isArray(e.sources) ? e.sources.find((s) => s?.node?.nodeType === 1 && !isOverlayNode(s.node))?.node : null;
        push({ kind: "perf", metric: "CLS", value: val, level: val >= 0.1 ? "error" : "warn", ...(metaOf(src) || {}), detail: `layout shift CLS ${val.toFixed(3)}` });
      });
      addObs({ type: "longtask", buffered: false }, (e) => {
        const dur = Math.round(Number(e?.duration) || 0);
        if (dur >= 50) push({ kind: "perf", metric: "LONGTASK", durationMs: dur, level: dur >= 200 ? "error" : "warn", detail: `main thread blocked ${dur}ms` });
      });
      addObs({ type: "event", durationThreshold: 200, buffered: false }, (e) => {
        const dur = Math.round(Number(e?.duration) || 0);
        if (dur >= 200) push({ kind: "perf", metric: "INP", durationMs: dur, level: "error", ...(metaOf(e.target) || {}), detail: `${e.name || "interaction"} latency ${dur}ms` });
      });
    }
  }

  function getStatus(nowOverride) {
    const now = Number.isFinite(nowOverride) ? nowOverride : nowFn();
    prune(now);
    let issueCount = 0;
    for (const item of ring) if (isIssueEv(item.ev)) issueCount += 1;
    return { eventCount: ring.length, issueCount, windowMs, ready: ring.length > 0 };
  }

  function snapshot(sliceMs = 8000) {
    const span = Math.max(1000, Math.min(windowMs, Number(sliceMs) || 8000));
    const now = nowFn();
    prune(now);
    const recent = ring.filter((x) => x.perfNow >= now - span);
    const base = recent.length ? Math.min(recent[0].perfNow, now - 100) : Math.max(0, now - span);
    const durationMs = recent.length ? Math.max(250, Math.min(span, Math.round(now - base))) : span;
    return {
      durationMs,
      windowMs: span,
      startedAt: new Date(Date.now() - durationMs).toISOString(),
      pageUrl: win?.location?.href || "",
      viewport: captureViewport(),
      events: recent.map((x) => ({ ...x.ev, tMs: Math.max(0, Math.round(x.perfNow - base)) })),
      anchorTarget: lastTarget?.isConnected ? lastTarget : null,
    };
  }

  function destroy() {
    if (!running) return;
    running = false;
    ring.length = 0;
    lastTarget = null;
    if (doc?.removeEventListener) {
      doc.removeEventListener("click", onClick, true);
      doc.removeEventListener("dblclick", onClick, true);
      doc.removeEventListener("input", onInput, true);
      doc.removeEventListener("keydown", onKey, true);
    }
    win?.removeEventListener?.("scroll", onScroll, { capture: true });
    unsubBus?.();
    unsubBus = null;
    try { mutObs?.disconnect(); } catch {}
    mutObs = null;
    for (const o of perfObs) try { o.disconnect(); } catch {}
    perfObs = [];
  }

  return {
    start,
    snapshot,
    getStatus,
    setPaused: (v) => { paused = Boolean(v); },
    clear: () => { ring.length = 0; lastTarget = null; notify(nowFn(), true); },
    destroy,
    recordSyntheticEvent: push,
  };
}
