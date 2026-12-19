import { isOverlayNode, cssPath, quickLabel, captureViewport } from "./dom.js";
import { inspectElementSource } from "./component-source.js";
import { getTelemetryBus } from "./telemetry-bus.js";

const NAV_KEYS = new Set(["Enter", "Escape", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", " "]);
const STATE_ATTRS = "open hidden aria-expanded aria-hidden aria-modal data-state data-open".split(" ");
const hasWR = typeof WeakRef === "function";
const clamp = (v, lo, hi, fb) => Math.max(lo, Math.min(hi, Number(v) || fb));
const rnd = (v) => Math.round(Number(v) || 0);
const isIssueEv = (e) => e.kind === "error" || (e.kind === "console" && e.level === "error") || (e.kind === "network" && e.failed) || (e.kind === "perf" && e.level === "error");

function refOf(n) {
  if (!n || n.nodeType !== 1 || isOverlayNode(n)) return null;
  const tag = String(n.tagName || "").toLowerCase(), id = typeof n.id === "string" && n.id ? `#${n.id}` : "",
    tid = !id && n.getAttribute ? n.getAttribute("data-testid") || n.getAttribute("data-test-id") || "" : "",
    selector = id || (tid ? `[data-testid="${tid}"]` : tag);
  return { ref: hasWR ? new WeakRef(n) : { deref: () => n }, fb: { selector, label: String(n.getAttribute?.("aria-label") || n.name || "").trim().slice(0, 48) || selector } };
}

export function createInstantReplayBuffer(opts = {}) {
  const windowMs = clamp(opts.windowMs, 4000, 15_000, 10_000), maxEvents = clamp(opts.maxEvents, 40, 240, 140);
  const nowFn = typeof opts.now === "function" ? opts.now : () => (typeof performance?.now === "function" ? performance.now() : Date.now());
  const doc = opts.targetDocument !== undefined ? opts.targetDocument : typeof document !== "undefined" ? document : null;
  const win = opts.targetWindow !== undefined ? opts.targetWindow : typeof window !== "undefined" ? window : null;
  const PerfObs = opts.PerformanceObserver || (typeof globalThis.PerformanceObserver === "function" ? globalThis.PerformanceObserver : null);
  const MutObs = opts.MutationObserver || (typeof globalThis.MutationObserver === "function" ? globalThis.MutationObserver : null);
  const onStatus = typeof opts.onStatusChange === "function" ? opts.onStatusChange : null;

  const buf = new Array(maxEvents);
  let head = 0, size = 0, issueCount = 0, running = false, paused = false, mutActive = opts.observeMutations !== false;
  let lastRef = null, lastScroll = -1000, lastEmit = -1000, unsubBus = null, mutObs = null, perfObs = [];

  const popHead = () => {
    const o = buf[head];
    buf[head] = undefined;
    if (o && isIssueEv(o.ev)) issueCount -= 1;
    head = (head + 1) % maxEvents;
    size -= 1;
  };
  const prune = (now) => { const cut = now - windowMs; while (size > 0 && buf[head].perfNow < cut) popHead(); };
  const resetBuf = () => { buf.fill(undefined); head = size = issueCount = 0; lastRef = null; };
  const notify = (now, force) => {
    if (!onStatus || (!force && now - lastEmit < 450)) return;
    lastEmit = now;
    try { onStatus(getStatus(now)); } catch {}
  };
  const push = (ev, customNow, tr = null) => {
    if (!running || paused) return;
    const t = Number.isFinite(customNow) ? customNow : nowFn();
    prune(t);
    if (size === maxEvents) popHead();
    buf[(head + size) % maxEvents] = tr ? { perfNow: t, ev, ref: tr.ref, fb: tr.fb } : { perfNow: t, ev };
    size += 1;
    if (isIssueEv(ev)) issueCount += 1;
    notify(t, isIssueEv(ev));
  };

  const onClick = (e) => {
    const tr = refOf(e?.target);
    if (!tr) return;
    lastRef = tr.ref;
    push({ kind: e.type === "dblclick" ? "dblclick" : "click" }, undefined, tr);
  };
  const onInput = (e) => {
    const n = e?.target, tr = refOf(n);
    if (!tr) return;
    const secret = String(n.type || "").toLowerCase() === "password" || /pass|secret|token|card|cvv/i.test(`${n.name || ""} ${n.id || ""}`);
    const detail = secret ? "edited secret field" : `value length=${typeof n.value === "string" ? n.value.length : 0}`, t = nowFn();
    const last = size > 0 ? buf[(head + size - 1) % maxEvents] : null;
    if (last && last.ev.kind === "input" && last.ref?.deref() === n && t - last.perfNow < 600) {
      last.perfNow = t;
      last.ev.detail = detail;
      prune(t);
      return notify(t, false);
    }
    push({ kind: "input", detail }, t, tr);
  };
  const onKey = (e) => {
    if (!e || isOverlayNode(e.target) || !NAV_KEYS.has(String(e.key || ""))) return;
    const tr = refOf(e.target);
    push({ kind: "key", detail: e.key === " " ? "Space" : String(e.key), ...(tr ? {} : { selector: "", label: "", component: "" }) }, undefined, tr);
  };
  const onScroll = () => {
    const t = nowFn();
    if (t - lastScroll < 220) return;
    lastScroll = t;
    const sx = rnd(win?.scrollX), sy = rnd(win?.scrollY);
    push({ kind: "scroll", scrollX: sx, scrollY: sy, detail: `scroll (y=${sy})` }, t);
  };
  const docEvs = [["click", onClick], ["dblclick", onClick], ["input", onInput], ["keydown", onKey]];

  const onTelemetry = (ev) => {
    if (!ev || paused) return;
    if (ev.channel === "runtime") push({ kind: "error", level: "error", detail: (ev.subtype === "unhandledrejection" ? `UnhandledRejection: ${ev.reasonText || "Promise rejected"}` : String(ev.errorMessage || ev.message || "Uncaught error")).slice(0, 260) }, ev.perfNow);
    else if (ev.channel === "console" && !ev.isInternal && ev.message) push({ kind: "console", level: ev.level === "warn" ? "warn" : "error", detail: ev.message }, ev.perfNow);
    else if (ev.channel === "network" && !(ev.transport === "xhr" && ev.aborted)) {
      const base = { kind: "network", method: ev.method || "GET", url: ev.url || "", durationMs: Number.isFinite(ev.durationMs) ? ev.durationMs : 0 };
      if (ev.failed) {
        const st = Number.isFinite(ev.status) ? ev.status : 0, silent = ev.errorKind === "graphql" || ev.errorKind === "rpc";
        push({ ...base, level: st >= 500 || st === 0 || silent ? "error" : "warn", status: st, failed: true, ...(silent ? { errorKind: ev.errorKind } : {}), detail: ev.detail || ev.message || "" }, ev.endPerf);
      } else if (ev.transport === "fetch") push({ ...base, level: "info", status: ev.status, failed: false }, ev.endPerf);
    }
  };

  function syncMutObs() {
    if (!running || !mutActive) {
      if (mutObs) { try { mutObs.disconnect(); } catch {} mutObs = null; }
      return;
    }
    if (mutObs || !MutObs || !doc?.body) return;
    let burst = 0, winStart = nowFn();
    mutObs = new MutObs((recs) => {
      if (!running || paused || !mutActive || doc.hidden) return;
      const t = nowFn();
      if (t - winStart > 450) { winStart = t; burst = 0; }
      for (const r of recs) {
        if (burst >= 4) break;
        const a = r.attributeName, tr = a ? refOf(r.target) : null;
        if (!tr) continue;
        const v = r.target.getAttribute?.(a);
        burst += 1;
        push({ kind: "mutation", detail: v == null ? `removed [${a}]` : `${a}="${String(v).slice(0, 36)}"` }, t, tr);
      }
    });
    try { mutObs.observe(doc.body, { subtree: true, attributes: true, attributeFilter: STATE_ATTRS }); } catch {}
  }

  function start() {
    if (running) return;
    running = true;
    if (doc?.addEventListener) for (const [ev, fn] of docEvs) doc.addEventListener(ev, fn, true);
    win?.addEventListener?.("scroll", onScroll, { passive: true, capture: true });
    const bus = getTelemetryBus(opts.telemetryOptions || (opts.targetWindow ? { targetWindow: opts.targetWindow, targetConsole: opts.targetConsole, targetXhrProto: opts.targetXhrProto } : undefined));
    unsubBus = bus.subscribe({ windowError: true, consoleError: true, consoleWarn: true, network: true, networkDetail: true, networkSuccessApi: true, networkSilentErrors: opts.inspectSilentErrors === true, onEvent: onTelemetry });
    syncMutObs();
    if (PerfObs) {
      const addObs = (cfg, fn) => { try { const obs = new PerfObs((l) => { if (running && !paused) for (const e of l?.getEntries?.() || []) fn(e); }); obs.observe(cfg); perfObs.push(obs); } catch {} };
      addObs({ type: "layout-shift", buffered: false }, (e) => {
        if (!e || e.hadRecentInput || !(Number(e.value) >= 0.05)) return;
        const val = Math.round(Number(e.value) * 1000) / 1000;
        const src = Array.isArray(e.sources) ? e.sources.find((s) => s?.node?.nodeType === 1 && !isOverlayNode(s.node))?.node : null;
        push({ kind: "perf", metric: "CLS", value: val, level: val >= 0.1 ? "error" : "warn", detail: `layout shift CLS ${val.toFixed(3)}` }, undefined, refOf(src));
      });
      addObs({ type: "longtask", buffered: false }, (e) => {
        const d = rnd(e?.duration);
        if (d >= 50) push({ kind: "perf", metric: "LONGTASK", durationMs: d, level: d >= 200 ? "error" : "warn", detail: `main thread blocked ${d}ms` });
      });
      addObs({ type: "event", durationThreshold: 200, buffered: false }, (e) => {
        const d = rnd(e?.duration);
        if (d >= 200) push({ kind: "perf", metric: "INP", durationMs: d, level: "error", detail: `${e.name || "interaction"} latency ${d}ms` }, undefined, refOf(e.target));
      });
    }
  }

  function getStatus(nowOverride) {
    prune(Number.isFinite(nowOverride) ? nowOverride : nowFn());
    return { eventCount: size, issueCount, windowMs, ready: size > 0 };
  }

  function snapshot(sliceMs = 8000) {
    const span = clamp(sliceMs, 1000, windowMs, 8000), now = nowFn(), minT = now - span, recent = [];
    prune(now);
    for (let i = 0; i < size; i += 1) {
      const it = buf[(head + i) % maxEvents];
      if (it && it.perfNow >= minT) recent.push(it);
    }
    const base = recent.length ? Math.min(recent[0].perfNow, now - 100) : Math.max(0, minT);
    const durationMs = recent.length ? clamp(rnd(now - base), 250, span, span) : span;
    const memo = new Map();
    const resolve = (x) => {
      if (!x.ref) return null;
      const el = x.ref.deref();
      if (!el) return { selector: x.fb.selector, label: x.fb.label, component: "" };
      let m = memo.get(el);
      if (!m) memo.set(el, (m = { selector: el.isConnected !== false ? cssPath(el) : x.fb.selector, label: quickLabel(el) || x.fb.label, component: inspectElementSource(el)?.component || "" }));
      return m;
    };
    const anchor = lastRef?.deref() || null;
    return {
      durationMs, windowMs: span, startedAt: new Date(Date.now() - durationMs).toISOString(), pageUrl: win?.location?.href || "", viewport: captureViewport(),
      events: recent.map((x) => ({ ...(resolve(x) || {}), ...x.ev, tMs: Math.max(0, rnd(x.perfNow - base)) })),
      anchorTarget: anchor?.isConnected ? anchor : null,
    };
  }

  function destroy() {
    if (!running) return;
    running = false;
    resetBuf();
    if (doc?.removeEventListener) for (const [ev, fn] of docEvs) doc.removeEventListener(ev, fn, true);
    win?.removeEventListener?.("scroll", onScroll, { capture: true });
    unsubBus?.();
    unsubBus = null;
    syncMutObs();
    for (const o of perfObs) try { o.disconnect(); } catch {}
    perfObs = [];
  }

  return {
    start, snapshot, getStatus,
    setPaused: (v) => { paused = Boolean(v); },
    setMutationsActive: (v) => { const n = Boolean(v); if (mutActive !== n) { mutActive = n; syncMutObs(); } },
    clear: () => { resetBuf(); notify(nowFn(), true); },
    destroy, recordSyntheticEvent: push,
  };
}
