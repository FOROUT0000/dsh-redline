const SENSITIVE_QUERY_RE =
  /^(?:token|access_token|refresh_token|id_token|key|apikey|api_key|secret|client_secret|auth|authorization|password|passwd|pwd|session|sessionid|sig|signature|jwt|code)$|token|secret|password|apikey/i;
const INTERNAL_URL_RE = /(?:^|\/)\.lr(?:\/|$|\?)/;
const API_URL_RE = /\/api\/|\.json(\?|$)/i;
const SILENT_URL_RE = /graphql|\/gql(?:\b|\/|\?)|\/rpc(?:\b|\/|\?)|\/trpc(?:\b|\/|\?)|\/api\//i;
const SILENT_CT_RE = /\bjson\b|graphql/i;
const MAX_SIL = 256_000;
const MAX_DET = 8_192;
export const MAX_SILENT_INSPECT_BYTES = MAX_SIL;

const RE_AUTH = /\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*/gi;
const RE_KEY =
  /\b(sk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{12,}|pk_(?:live|test)_[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z\-_]{20,}|gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|xox[baprs]-[A-Za-z0-9-]{10,}|dsh_(?:live|sec)_[A-Za-z0-9_-]{10,})\b/g;
const RE_JWT = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}\b/g;
const RE_QS =
  /([?&](?:token|access_token|refresh_token|id_token|key|apikey|api_key|secret|client_secret|auth|authorization|password|passwd|pwd|session|sessionid|sig|signature|jwt)=)[^&#\s]+/gi;
const RE_KV =
  /(\b(?:authorization|api[-_]?key|secret|password|passwd|access[-_]?token|refresh[-_]?token)\b\s*[:=]\s*["']?)([^\s"',;}{]+)/gi;

const isFn = (v) => typeof v === "function";
const isStr = (v) => typeof v === "string";
const isFin = (v) => Number.isFinite(v);

export function isInternalRedlineRequest(u) {
  return isStr(u) && u.length > 0 && INTERNAL_URL_RE.test(u);
}

export function redactSensitiveText(s, max = 320) {
  if (!isStr(s) || !s) return "";
  const o = s
    .replace(RE_AUTH, "$1 [redacted]")
    .replace(RE_KEY, "[redacted-key]")
    .replace(RE_JWT, "[redacted-jwt]")
    .replace(RE_QS, "$1[redacted]")
    .replace(RE_KV, "$1[redacted]")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  return max > 0 && o.length > max ? `${o.slice(0, Math.max(0, max - 1))}…` : o;
}
const red = redactSensitiveText;

function inspectObj(o) {
  if (!o || typeof o !== "object" || Array.isArray(o)) return null;
  if (Array.isArray(o.errors) && o.errors.length) {
    const f = o.errors.find((x) => x != null);
    if (f === undefined) return null;
    const isO = f && typeof f === "object";
    const c = isO ? (f.extensions?.code ?? f.code) : undefined;
    const raw = isStr(f) ? f : isO && isStr(f.message) ? f.message : (() => { try { return JSON.stringify(f); } catch { return String(f); } })();
    const p = isO && Array.isArray(f.path) && f.path.length ? ` (at ${f.path.slice(0, 6).join(".")})` : "";
    const d = red(`${c != null && c !== "" ? `[${c}] ` : ""}${raw || "GraphQL error"}${p}${o.errors.length > 1 ? ` (+${o.errors.length - 1} more)` : ""}`, 180);
    return { errorKind: "graphql", count: o.errors.length, detail: d, message: red(`GraphQL Error (HTTP 200): ${d}`, 280) };
  }
  const e = o.error;
  if (!e) return null;
  const isO = typeof e === "object" && !Array.isArray(e);
  if (!isStr(e) && !(isO && (isStr(e.message) || e.code !== undefined || isStr(e.name) || isStr(e.data)))) return null;
  const d = red(`${isO && e.code != null && e.code !== "" ? `[${e.code}] ` : ""}${isStr(e) ? e : (e.message || e.name || e.data || "RPC error")}`, 180);
  return { errorKind: "rpc", count: 1, detail: d, message: red(`RPC Error (HTTP 200): ${d}`, 280) };
}

export function detectSilentPayloadError(txt, opts = {}) {
  if (!isStr(txt) || txt.length < 10 || txt.length > MAX_SIL) return null;
  if (!txt.includes('"error') && !txt.includes("'error")) return null;
  const tr = txt.trimStart();
  if (!tr || (tr[0] !== "{" && tr[0] !== "[")) return null;
  const ct = isStr(opts.contentType) ? opts.contentType : "";
  if (ct && !/\bjson\b|graphql|javascript|text\/plain/i.test(ct)) return null;
  let p;
  try { p = JSON.parse(tr); } catch { return null; }
  if (Array.isArray(p)) {
    for (const x of p.slice(0, 12)) { const h = inspectObj(x); if (h) return h; }
    return null;
  }
  return inspectObj(p);
}

function canSilent(u, m, ct, cl) {
  if (m === "HEAD" || m === "OPTIONS" || !isStr(u) || !u || !SILENT_URL_RE.test(u)) return false;
  if (ct && !SILENT_CT_RE.test(ct)) return false;
  if (cl != null) {
    const s = String(cl).trim();
    if (s !== "") {
      const n = Number(s);
      if (isFin(n) && (n <= 0 || n > MAX_SIL)) return false;
    }
  }
  return true;
}

const decB = (d, b, st) => (d ? d.decode(b, { stream: st }) : String.fromCharCode(...b));

export async function readBoundedResponseText(res, max = MAX_SIL, opts = {}) {
  if (!res) return null;
  const lim = isFin(Number(max)) && Number(max) > 0 ? Math.floor(Number(max)) : MAX_SIL;
  const trunc = opts.truncateOnLimit === true;
  const abortFn = isFn(opts.shouldAbort) ? opts.shouldAbort : null;
  const body = res.body;
  if (body && isFn(body.getReader)) {
    let r = null;
    try { r = body.getReader(); } catch {}
    if (r) {
      const dec = isFn(globalThis.TextDecoder) ? new TextDecoder("utf-8", { fatal: false }) : null;
      let used = 0;
      let text = "";
      let ok = opts.requireJsonStart !== true;
      let cancel = false;
      try {
        while (true) {
          if (abortFn && abortFn()) { cancel = true; return null; }
          const st = await r.read();
          if (!st || st.done) break;
          const v = st.value;
          if (v == null) continue;
          const s = isStr(v);
          const vw = s ? null : v instanceof Uint8Array ? v : ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : v instanceof ArrayBuffer ? new Uint8Array(v) : null;
          const len = s ? v.length : vw ? vw.byteLength : 0;
          if (!len) continue;
          const rem = lim - used;
          if (len > rem) {
            cancel = true;
            if (!trunc) return null;
            if (rem > 0) text += s ? v.slice(0, rem) : decB(dec, vw.subarray(0, rem), false);
            else if (dec) text += dec.decode();
            return text;
          }
          const ch = s ? v : decB(dec, vw, true);
          if (!ok) {
            const t = ch.trimStart();
            if (t) { if (t[0] !== "{" && t[0] !== "[") { cancel = true; return null; } ok = true; }
          }
          used += len;
          text += ch;
        }
        if (dec) text += dec.decode();
        return text;
      } catch {
        cancel = true;
        return null;
      } finally {
        if (cancel) { try { await Promise.resolve(r.cancel()).catch(() => {}); } catch {} }
        try { r.releaseLock(); } catch {}
      }
    }
  }
  if (isFn(res.text)) {
    try {
      const t = await res.text();
      return !isStr(t) ? null : t.length > lim ? (trunc ? t.slice(0, lim) : null) : t;
    } catch {}
  }
  return null;
}
const readBound = readBoundedResponseText;

export function scrubTelemetryUrl(raw, base = "", max = 240) {
  if (!isStr(raw) || !raw.trim()) return "";
  const lim = isFin(Number(max)) && Number(max) > 0 ? Number(max) : 240;
  try {
    const u = new URL(raw, base || (typeof window !== "undefined" && window.location?.origin) || "http://localhost");
    const ps = new URLSearchParams(u.search);
    let mod = false;
    for (const k of Array.from(ps.keys())) if (SENSITIVE_QUERY_RE.test(k)) { ps.set(k, "[redacted]"); mod = true; }
    const qs = mod ? (ps.toString() ? `?${ps.toString()}` : "") : u.search;
    return `${base && u.origin === base ? "" : u.origin}${u.pathname}${qs}`.slice(0, lim);
  } catch {
    return red(raw, lim);
  }
}
const scrub = scrubTelemetryUrl;

export function formatConsoleArgs(args, max = 280) {
  const out = [];
  for (const x of Array.isArray(args) ? args : [args]) {
    if (x == null) out.push(String(x));
    else if (x instanceof Error) out.push(`${x.name || "Error"}: ${x.message || ""}`.trim());
    else if (typeof x === "object") { try { out.push(JSON.stringify(x)); } catch { out.push(Object.prototype.toString.call(x)); } }
    else out.push(String(x));
  }
  return red(out.join(" "), max);
}
const fmtArgs = formatConsoleArgs;

const nowMs = () => (typeof performance !== "undefined" && isFn(performance.now) ? performance.now() : Date.now());

function resolveEnv(o = {}) {
  return {
    win: o.targetWindow !== undefined ? o.targetWindow : (typeof window !== "undefined" ? window : null),
    cons: o.targetConsole !== undefined ? o.targetConsole : (typeof console !== "undefined" ? console : null),
    xhr: o.targetXhrProto !== undefined ? o.targetXhrProto : (typeof XMLHttpRequest !== "undefined" ? XMLHttpRequest.prototype : null),
    base: isStr(o.baseOrigin) ? o.baseOrigin : "",
  };
}

function patchFn(t, k, build, onIns) {
  let orig = null;
  let wrap = null;
  let on = false;
  return {
    isPatched: () => on,
    ensure() {
      if (on) return true;
      if (!t || !isFn(t[k])) return false;
      if (wrap && orig) { on = true; return true; }
      orig = t[k];
      wrap = build((c, a) => orig.apply(c, a));
      try { t[k] = wrap; on = true; if (onIns) onIns(); return true; } catch { orig = wrap = null; return false; }
    },
    release() {
      if (!on) return;
      if (t && orig && t[k] === wrap) { try { t[k] = orig; orig = wrap = null; } catch {} }
      on = false;
    },
  };
}

export function createTelemetryBus(options = {}) {
  const { win, cons, xhr, base } = resolveEnv(options);
  const orig = () => base || win?.location?.origin || "";

  const sWin = new Set(), sErr = new Set(), sWarn = new Set(), sNet = new Set(), sDet = new Set(), sOk = new Set(), sSil = new Set();
  const cnt = { windowListeners: 0, consoleError: 0, consoleWarn: 0, fetch: 0, xhr: 0 };
  const xMeta = new WeakMap();
  let wOn = false;

  const emit = (set, ev) => { for (const s of set) { try { s.handler(ev); } catch {} } };

  function emitNet(ev, dp) {
    if (!sNet.size) return;
    if (!dp) { emit(sNet, ev); return; }
    for (const s of sNet) if (!s.d) { try { s.handler(ev); } catch {} }
    dp.then((d) => { if (sDet.size) emit(sDet, d && d !== ev.detail ? { ...ev, detail: d } : ev); });
  }

  function failNet(tr, m, u, st, msg, det, sp, ab, dp, ex = null) {
    const ep = nowMs();
    emitNet({
      channel: "network", transport: tr, method: m, url: scrub(u, orig(), 240), status: st, failed: true,
      ...(ab ? { aborted: true } : {}), ...(ex || {}),
      startPerf: sp, endPerf: ep, durationMs: Math.max(0, Math.round(ep - sp)), message: msg, detail: det,
    }, dp);
  }

  const onErr = (ev) => {
    if (!sWin.size || !ev) return;
    const msg = red(String(ev.message || ev.error?.message || "Uncaught runtime error"), 280);
    const eMsg = ev.error ? fmtArgs([ev.error], 280) : msg;
    const src = ev.filename ? red(`${scrub(ev.filename, orig(), 240)}${ev.lineno ? `:${ev.lineno}` : ""}`, 140) : "window.error";
    emit(sWin, { channel: "runtime", subtype: "error", perfNow: nowMs(), message: msg, errorMessage: eMsg, source: src });
  };

  const onRej = (ev) => {
    if (!sWin.size || !ev) return;
    const r = ev.reason;
    const raw = r instanceof Error ? `${r.name || "Error"}: ${r.message || ""}`.trim() : isStr(r) ? r : r === undefined ? "" : fmtArgs([r], 260);
    const rt = red(String(raw || ""), 260);
    emit(sWin, {
      channel: "runtime", subtype: "unhandledrejection", perfNow: nowMs(), reasonText: rt,
      message: rt ? `Unhandled rejection: ${rt}` : "Unhandled rejection: Promise rejected", source: "unhandledrejection",
    });
  };

  const mkCons = (lvl, set, key) =>
    patchFn(cons, lvl, (call) => function patchedConsole(...a) {
      if (set.size) {
        try {
          const msg = fmtArgs(a, 280);
          if (msg) emit(set, { channel: "console", level: lvl, perfNow: nowMs(), message: msg, isInternal: msg.includes("[dsh-redline]"), source: `console.${lvl}` });
        } catch {}
      }
      return call(this, a);
    }, () => { cnt[key] += 1; });

  const eP = mkCons("error", sErr, "consoleError");
  const wP = mkCons("warn", sWarn, "consoleWarn");

  const fP = patchFn(win, "fetch", (call) => function patchedFetch(inp, init) {
    if (!sNet.size) return call(this, arguments);
    const rawUrl = isStr(inp) ? inp : isStr(inp?.url) ? inp.url : (typeof URL !== "undefined" && inp instanceof URL ? inp.href : "");
    if (isInternalRedlineRequest(rawUrl)) return call(this, arguments);
    const m = String(init?.method || (inp && typeof inp === "object" && inp.method) || "GET").toUpperCase().slice(0, 12);
    const sp = nowMs();
    let p;
    try { p = call(this, arguments); } catch (e) {
      const msg = red(String(e?.message || e || "Network request failed"), 280);
      failNet("fetch", m, rawUrl, 0, msg, msg.slice(0, 140), sp, false, null);
      throw e;
    }
    if (p && isFn(p.then)) {
      p.then((res) => {
        if (!sNet.size || !res) return;
        const st = Number(res.status);
        const fu = res.url || rawUrl;
        if (isFin(st) && st >= 400) {
          const stx = isStr(res.statusText) ? res.statusText : "";
          const bd = red(stx, 140);
          let dp = null;
          if (sDet.size && res.bodyUsed !== true && isFn(res.clone)) {
            try {
              const cl = res.clone();
              if (cl && (cl.body || isFn(cl.text))) dp = readBound(cl, MAX_DET, { truncateOnLimit: true }).then((t) => (t ? red(t, 140) : bd)).catch(() => bd);
            } catch {}
          }
          failNet("fetch", m, fu, st, red(`HTTP ${st}${stx ? ` ${stx}` : ""}`, 280), bd, sp, false, dp);
        } else {
          const okSt = isFin(st) ? st : 200;
          const emitOk = () => {
            if (!sOk.size) return;
            const u = scrub(fu, orig(), 240);
            if (!(API_URL_RE.test(u) || m !== "GET")) return;
            const ep = nowMs();
            emit(sOk, { channel: "network", transport: "fetch", method: m, url: u, status: okSt, failed: false, startPerf: sp, endPerf: ep, durationMs: Math.max(0, Math.round(ep - sp)), message: "", detail: "" });
          };
          if (sSil.size && okSt >= 200 && okSt < 300 && okSt !== 204 && okSt !== 205 && res.type !== "opaque" && res.type !== "opaqueredirect" && res.bodyUsed !== true && isFn(res.clone)) {
            const h = res.headers;
            const ct = h && isFn(h.get) ? String(h.get("content-type") || "") : "";
            if (canSilent(fu, m, ct, h && isFn(h.get) ? h.get("content-length") : null)) {
              try {
                const cl = res.clone();
                if (cl && (cl.body || isFn(cl.text))) {
                  readBound(cl, MAX_SIL, { requireJsonStart: true, shouldAbort: () => !sSil.size }).then((txt) => {
                    if (!sNet.size) return;
                    const hit = txt && sSil.size ? detectSilentPayloadError(txt, { contentType: ct, url: fu }) : null;
                    if (hit) failNet("fetch", m, fu, okSt, hit.message, hit.detail, sp, false, null, { errorKind: hit.errorKind });
                    else emitOk();
                  }).catch(emitOk);
                  return;
                }
              } catch {}
            }
          }
          emitOk();
        }
      }, (e) => {
        if (!sNet.size) return;
        const msg = red(String(e?.message || e || "Network request failed"), 280);
        failNet("fetch", m, rawUrl, 0, msg, msg.slice(0, 140), sp, false, null);
      });
    }
    return p;
  }, () => { cnt.fetch += 1; });

  const xO = patchFn(xhr, "open", (call) => function patchedXhrOpen(m, u) {
    if (sNet.size) xMeta.set(this, { m: String(m || "GET").toUpperCase().slice(0, 12), u: String(u || "") });
    return call(this, arguments);
  });

  const xS = patchFn(xhr, "send", (call) => function patchedXhrSend() {
    const meta = xMeta.get(this);
    if (sNet.size && meta && !isInternalRedlineRequest(meta.u) && isFn(this.addEventListener)) {
      const sp = nowMs();
      let ab = false;
      const onAb = () => { ab = true; };
      const onEnd = () => {
        if (isFn(this.removeEventListener)) { this.removeEventListener("loadend", onEnd); this.removeEventListener("abort", onAb); }
        if (!sNet.size) return;
        const st = isFin(Number(this.status)) ? Number(this.status) : 0;
        const fu = this.responseURL || meta.u;
        if (st === 0 || st >= 400) {
          const stx = isStr(this.statusText) ? this.statusText : "";
          let det = red(stx, 140);
          if (sDet.size) { try { if (isStr(this.responseText) && this.responseText) det = red(this.responseText, 140); } catch {} }
          failNet("xhr", meta.m, fu, st, st >= 400 ? red(`HTTP ${st}${stx ? ` ${stx}` : ""}`, 280) : "XHR network failure", det, sp, ab, null);
        } else if (sSil.size && st >= 200 && st < 300 && st !== 204 && st !== 205) {
          try {
            const rt = this.responseType || "";
            if (rt === "" || rt === "text") {
              const g = isFn(this.getResponseHeader);
              const ct = g ? String(this.getResponseHeader("content-type") || "") : "";
              if (canSilent(fu, meta.m, ct, g ? this.getResponseHeader("content-length") : null)) {
                const txt = this.responseText;
                if (isStr(txt) && txt.length >= 10 && txt.length <= MAX_SIL) {
                  const hit = detectSilentPayloadError(txt, { contentType: ct, url: fu });
                  if (hit) failNet("xhr", meta.m, fu, st, hit.message, hit.detail, sp, ab, null, { errorKind: hit.errorKind });
                }
              }
            }
          } catch {}
        }
      };
      this.addEventListener("abort", onAb);
      this.addEventListener("loadend", onEnd);
    }
    return call(this, arguments);
  }, () => { cnt.xhr += 1; });

  function subscribe(opts) {
    if (!opts || !isFn(opts.onEvent)) return () => {};
    const wWin = opts.windowError === true, wErr = opts.consoleError === true, wWarn = opts.consoleWarn === true;
    const wNet = opts.network === true, wDet = wNet && opts.networkDetail === true, wOk = wNet && opts.networkSuccessApi === true, wSil = wNet && opts.networkSilentErrors === true;
    const rec = { handler: opts.onEvent, d: wDet };

    if (wWin) {
      sWin.add(rec);
      if (!wOn && win && isFn(win.addEventListener)) {
        win.addEventListener("error", onErr, true);
        win.addEventListener("unhandledrejection", onRej, true);
        wOn = true;
        cnt.windowListeners += 1;
      }
    }
    if (wErr) { sErr.add(rec); eP.ensure(); }
    if (wWarn) { sWarn.add(rec); wP.ensure(); }
    if (wNet) {
      sNet.add(rec);
      if (wDet) sDet.add(rec);
      if (wOk) sOk.add(rec);
      if (wSil) sSil.add(rec);
      fP.ensure();
      if (xO.ensure() && !xS.ensure()) xO.release();
    }

    let on = true;
    return function unsubscribe() {
      if (!on) return;
      on = false;
      if (wWin) {
        sWin.delete(rec);
        if (wOn && !sWin.size) {
          try { win.removeEventListener("error", onErr, true); win.removeEventListener("unhandledrejection", onRej, true); } catch {}
          wOn = false;
        }
      }
      if (wErr) { sErr.delete(rec); if (!sErr.size) eP.release(); }
      if (wWarn) { sWarn.delete(rec); if (!sWarn.size) wP.release(); }
      if (wNet) {
        sNet.delete(rec);
        if (wDet) sDet.delete(rec);
        if (wOk) sOk.delete(rec);
        if (wSil) sSil.delete(rec);
        if (!sNet.size) { fP.release(); xO.release(); xS.release(); }
      }
    };
  }

  return {
    subscribe,
    matchesEnv: (cWin, cCons, cXhr, cBase) => cWin === win && cCons === cons && cXhr === xhr && (cBase || "") === base,
    getStats: () => ({
      subscribers: { windowError: sWin.size, consoleError: sErr.size, consoleWarn: sWarn.size, network: sNet.size, networkDetail: sDet.size, networkSuccessApi: sOk.size, networkSilentErrors: sSil.size },
      patched: { windowListeners: wOn, consoleError: eP.isPatched(), consoleWarn: wP.isPatched(), fetch: fP.isPatched(), xhr: xO.isPatched() && xS.isPatched() },
      wrapInstallCounts: { ...cnt },
    }),
  };
}

const BUS_BY_ENV = new WeakMap();

export function getTelemetryBus(options = {}) {
  if (options?.bus && isFn(options.bus.subscribe)) return options.bus;
  const e = resolveEnv(options);
  const k = (e.win && typeof e.win === "object" ? e.win : null) || (e.cons && typeof e.cons === "object" ? e.cons : null) || (e.xhr && typeof e.xhr === "object" ? e.xhr : null);
  if (!k) return createTelemetryBus(options);
  let b = BUS_BY_ENV.get(k);
  if (!b) { b = []; BUS_BY_ENV.set(k, b); }
  for (const x of b) if (x.matchesEnv(e.win, e.cons, e.xhr, e.base)) return x;
  const bus = createTelemetryBus(options);
  b.push(bus);
  return bus;
}
