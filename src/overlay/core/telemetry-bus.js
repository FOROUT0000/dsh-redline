const SENSITIVE_QUERY_RE =
  /^(?:token|access_token|refresh_token|id_token|key|apikey|api_key|secret|client_secret|auth|authorization|password|passwd|pwd|session|sessionid|sig|signature|jwt|code)$|token|secret|password|apikey/i;
const INTERNAL_URL_RE = /(?:^|\/)\.lr(?:\/|$|\?)/;
const API_URL_RE = /\/api\/|\.json(\?|$)/i;
const SILENT_ERR_URL_RE = /graphql|\/gql(?:\b|\/|\?)|\/rpc(?:\b|\/|\?)|\/trpc(?:\b|\/|\?)|\/api\//i;
const MAX_SILENT_INSPECT_BYTES = 256_000;

const RE_AUTH = /\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*/gi;
const RE_KEY =
  /\b(sk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{12,}|pk_(?:live|test)_[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z\-_]{20,}|gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|xox[baprs]-[A-Za-z0-9-]{10,}|dsh_(?:live|sec)_[A-Za-z0-9_-]{10,})\b/g;
const RE_JWT = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}\b/g;
const RE_QS =
  /([?&](?:token|access_token|refresh_token|id_token|key|apikey|api_key|secret|client_secret|auth|authorization|password|passwd|pwd|session|sessionid|sig|signature|jwt)=)[^&#\s]+/gi;
const RE_KV =
  /(\b(?:authorization|api[-_]?key|secret|password|passwd|access[-_]?token|refresh[-_]?token)\b\s*[:=]\s*["']?)([^\s"',;}{]+)/gi;

export function isInternalRedlineRequest(rawUrl) {
  return typeof rawUrl === "string" && rawUrl.length > 0 && INTERNAL_URL_RE.test(rawUrl);
}

export function redactSensitiveText(input, maxLen = 320) {
  if (typeof input !== "string" || !input) return "";
  const out = input
    .replace(RE_AUTH, "$1 [redacted]")
    .replace(RE_KEY, "[redacted-key]")
    .replace(RE_JWT, "[redacted-jwt]")
    .replace(RE_QS, "$1[redacted]")
    .replace(RE_KV, "$1[redacted]")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  return maxLen > 0 && out.length > maxLen ? `${out.slice(0, Math.max(0, maxLen - 1))}…` : out;
}

function inspectSilentErrorObject(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  if (Array.isArray(obj.errors) && obj.errors.length > 0) {
    const first = obj.errors.find((x) => x !== null && x !== undefined);
    if (first === undefined) return null;
    const isObj = first && typeof first === "object";
    const code = isObj ? (first.extensions?.code ?? first.code) : undefined;
    const rawMsg = typeof first === "string"
      ? first
      : isObj && typeof first.message === "string"
        ? first.message
        : (() => { try { return JSON.stringify(first); } catch { return String(first); } })();
    const pathStr = isObj && Array.isArray(first.path) && first.path.length ? ` (at ${first.path.slice(0, 6).join(".")})` : "";
    const more = obj.errors.length > 1 ? ` (+${obj.errors.length - 1} more)` : "";
    const prefix = code !== undefined && code !== null && code !== "" ? `[${code}] ` : "";
    const detail = redactSensitiveText(`${prefix}${rawMsg || "GraphQL error"}${pathStr}${more}`, 180);
    return { errorKind: "graphql", count: obj.errors.length, detail, message: redactSensitiveText(`GraphQL Error (HTTP 200): ${detail}`, 280) };
  }
  const e = obj.error;
  if (!e) return null;
  const isObj = typeof e === "object" && !Array.isArray(e);
  if (typeof e !== "string" && !(isObj && (typeof e.message === "string" || e.code !== undefined || typeof e.name === "string" || typeof e.data === "string"))) {
    return null;
  }
  const prefix = isObj && e.code !== undefined && e.code !== null && e.code !== "" ? `[${e.code}] ` : "";
  const rawMsg = typeof e === "string" ? e : (e.message || e.name || e.data || "RPC error");
  const detail = redactSensitiveText(`${prefix}${rawMsg}`, 180);
  return { errorKind: "rpc", count: 1, detail, message: redactSensitiveText(`RPC Error (HTTP 200): ${detail}`, 280) };
}

export function detectSilentPayloadError(bodyText, opts = {}) {
  if (typeof bodyText !== "string" || bodyText.length < 10 || bodyText.length > MAX_SILENT_INSPECT_BYTES) return null;
  if (!bodyText.includes('"error') && !bodyText.includes("'error")) return null;
  const trimmed = bodyText.trimStart();
  if (!trimmed || (trimmed[0] !== "{" && trimmed[0] !== "[")) return null;
  const ct = typeof opts.contentType === "string" ? opts.contentType : "";
  if (ct && !/\bjson\b|graphql|javascript|text\/plain/i.test(ct)) return null;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (Array.isArray(parsed)) {
    for (const item of parsed.slice(0, 12)) {
      const hit = inspectSilentErrorObject(item);
      if (hit) return hit;
    }
    return null;
  }
  return inspectSilentErrorObject(parsed);
}

export function scrubTelemetryUrl(rawUrl, baseOrigin = "", maxLen = 240) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return "";
  const limit = Number.isFinite(Number(maxLen)) && Number(maxLen) > 0 ? Number(maxLen) : 240;
  try {
    const fallback =
      baseOrigin ||
      (typeof window !== "undefined" && window.location && window.location.origin
        ? window.location.origin
        : "http://localhost");
    const parsed = new URL(rawUrl, fallback);
    const params = new URLSearchParams(parsed.search);
    let mutated = false;
    for (const key of Array.from(params.keys())) {
      if (SENSITIVE_QUERY_RE.test(key)) {
        params.set(key, "[redacted]");
        mutated = true;
      }
    }
    const qs = mutated ? (params.toString() ? `?${params.toString()}` : "") : parsed.search;
    return `${baseOrigin && parsed.origin === baseOrigin ? "" : parsed.origin}${parsed.pathname}${qs}`.slice(0, limit);
  } catch {
    return redactSensitiveText(rawUrl, limit);
  }
}

export function formatConsoleArgs(args, maxLen = 280) {
  const parts = [];
  for (const item of Array.isArray(args) ? args : [args]) {
    if (item === null || item === undefined) parts.push(String(item));
    else if (item instanceof Error) parts.push(`${item.name || "Error"}: ${item.message || ""}`.trim());
    else if (typeof item === "object") {
      try {
        parts.push(JSON.stringify(item));
      } catch {
        parts.push(Object.prototype.toString.call(item));
      }
    } else {
      parts.push(String(item));
    }
  }
  return redactSensitiveText(parts.join(" "), maxLen);
}

const nowMs = () =>
  typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();

function resolveEnv(opts = {}) {
  return {
    win: opts.targetWindow !== undefined ? opts.targetWindow : (typeof window !== "undefined" ? window : null),
    cons: opts.targetConsole !== undefined ? opts.targetConsole : (typeof console !== "undefined" ? console : null),
    xhr:
      opts.targetXhrProto !== undefined
        ? opts.targetXhrProto
        : (typeof XMLHttpRequest !== "undefined" ? XMLHttpRequest.prototype : null),
    base: typeof opts.baseOrigin === "string" ? opts.baseOrigin : "",
  };
}

function createMethodPatch(target, prop, buildWrapper, onInstall) {
  let orig = null;
  let wrapped = null;
  let active = false;
  return {
    isPatched: () => active,
    ensure() {
      if (active) return true;
      if (!target || typeof target[prop] !== "function") return false;
      if (wrapped && orig) {
        active = true;
        return true;
      }
      orig = target[prop];
      wrapped = buildWrapper((ctx, args) => orig.apply(ctx, args));
      try {
        target[prop] = wrapped;
        active = true;
        if (onInstall) onInstall();
        return true;
      } catch {
        orig = null;
        wrapped = null;
        return false;
      }
    },
    release() {
      if (!active) return;
      if (target && orig && target[prop] === wrapped) {
        try {
          target[prop] = orig;
          orig = null;
          wrapped = null;
        } catch {
        }
      }
      active = false;
    },
  };
}

export function createTelemetryBus(options = {}) {
  const { win, cons, xhr, base } = resolveEnv(options);
  const origin = () => base || (win && win.location && win.location.origin ? win.location.origin : "");

  const subs = {
    windowError: new Set(),
    consoleError: new Set(),
    consoleWarn: new Set(),
    network: new Set(),
    networkDetail: new Set(),
    networkSuccessApi: new Set(),
  };
  const counts = { windowListeners: 0, consoleError: 0, consoleWarn: 0, fetch: 0, xhr: 0 };
  const xhrMeta = new WeakMap();
  let winAttached = false;

  function emit(set, ev) {
    for (const sub of set) {
      try {
        sub.handler(ev);
      } catch {
      }
    }
  }

  function emitNet(ev, detailPromise) {
    if (subs.network.size === 0) return;
    if (!detailPromise) {
      emit(subs.network, ev);
      return;
    }
    for (const sub of subs.network) {
      if (!sub.networkDetail) {
        try {
          sub.handler(ev);
        } catch {
        }
      }
    }
    detailPromise.then((detail) => {
      if (subs.networkDetail.size > 0) {
        emit(subs.networkDetail, detail && detail !== ev.detail ? { ...ev, detail } : ev);
      }
    });
  }

  function failNet(transport, method, rawUrl, status, message, detail, startPerf, aborted, detailPromise, extra = null) {
    const endPerf = nowMs();
    emitNet(
      {
        channel: "network",
        transport,
        method,
        url: scrubTelemetryUrl(rawUrl, origin(), 240),
        status,
        failed: true,
        ...(aborted ? { aborted: true } : {}),
        ...(extra || {}),
        startPerf,
        endPerf,
        durationMs: Math.max(0, Math.round(endPerf - startPerf)),
        message,
        detail,
      },
      detailPromise
    );
  }

  const onWinError = (ev) => {
    if (subs.windowError.size === 0 || !ev) return;
    const message = redactSensitiveText(String(ev.message || (ev.error && ev.error.message) || "Uncaught runtime error"), 280);
    const errorMessage = ev.error ? formatConsoleArgs([ev.error], 280) : message;
    const source = ev.filename
      ? redactSensitiveText(`${scrubTelemetryUrl(ev.filename, origin(), 240)}${ev.lineno ? `:${ev.lineno}` : ""}`, 140)
      : "window.error";
    emit(subs.windowError, { channel: "runtime", subtype: "error", perfNow: nowMs(), message, errorMessage, source });
  };

  const onRejection = (ev) => {
    if (subs.windowError.size === 0 || !ev) return;
    const r = ev.reason;
    const raw =
      r instanceof Error
        ? `${r.name || "Error"}: ${r.message || ""}`.trim()
        : typeof r === "string"
          ? r
          : r === undefined
            ? ""
            : formatConsoleArgs([r], 260);
    const reasonText = redactSensitiveText(String(raw || ""), 260);
    emit(subs.windowError, {
      channel: "runtime",
      subtype: "unhandledrejection",
      perfNow: nowMs(),
      reasonText,
      message: reasonText ? `Unhandled rejection: ${reasonText}` : "Unhandled rejection: Promise rejected",
      source: "unhandledrejection",
    });
  };

  const makeConsolePatch = (level, set, key) =>
    createMethodPatch(
      cons,
      level,
      (callOrig) =>
        function patchedRedlineConsole(...args) {
          if (set.size > 0) {
            try {
              const message = formatConsoleArgs(args, 280);
              if (message) {
                emit(set, {
                  channel: "console",
                  level,
                  perfNow: nowMs(),
                  message,
                  isInternal: message.includes("[dsh-redline]"),
                  source: `console.${level}`,
                });
              }
            } catch {
            }
          }
          return callOrig(this, args);
        },
      () => {
        counts[key] += 1;
      }
    );

  const errPatch = makeConsolePatch("error", subs.consoleError, "consoleError");
  const warnPatch = makeConsolePatch("warn", subs.consoleWarn, "consoleWarn");

  const fetchPatch = createMethodPatch(
    win,
    "fetch",
    (callOrig) =>
      function patchedRedlineFetch(input, init) {
        if (subs.network.size === 0) return callOrig(this, arguments);
        const rawUrl =
          typeof input === "string"
            ? input
            : input && typeof input.url === "string"
              ? input.url
              : typeof URL !== "undefined" && input instanceof URL
                ? input.href
                : "";
        if (isInternalRedlineRequest(rawUrl)) return callOrig(this, arguments);
        const method = String((init && init.method) || (input && typeof input === "object" && input.method) || "GET")
          .toUpperCase()
          .slice(0, 12);
        const startPerf = nowMs();
        let promise;
        try {
          promise = callOrig(this, arguments);
        } catch (err) {
          const msg = redactSensitiveText(String((err && err.message) || err || "Network request failed"), 280);
          failNet("fetch", method, rawUrl, 0, msg, msg.slice(0, 140), startPerf, false, null);
          throw err;
        }
        if (promise && typeof promise.then === "function") {
          promise.then(
            (res) => {
              if (subs.network.size === 0 || !res) return;
              const status = Number(res.status);
              const finalUrl = res.url || rawUrl;
              if (Number.isFinite(status) && status >= 400) {
                const st = typeof res.statusText === "string" ? res.statusText : "";
                const baseDetail = redactSensitiveText(st, 140);
                let detailPromise = null;
                if (subs.networkDetail.size > 0 && typeof res.clone === "function") {
                  try {
                    const cloned = res.clone();
                    if (cloned && typeof cloned.text === "function") {
                      detailPromise = cloned
                        .text()
                        .then((t) => (t ? redactSensitiveText(t, 140) : baseDetail))
                        .catch(() => baseDetail);
                    }
                  } catch {
                  }
                }
                failNet(
                  "fetch",
                  method,
                  finalUrl,
                  status,
                  redactSensitiveText(`HTTP ${status}${st ? ` ${st}` : ""}`, 280),
                  baseDetail,
                  startPerf,
                  false,
                  detailPromise
                );
              } else {
                const url = scrubTelemetryUrl(finalUrl, origin(), 240);
                const okStatus = Number.isFinite(status) ? status : 200;
                const emitOk = () => {
                  if (subs.networkSuccessApi.size === 0 || !(API_URL_RE.test(url) || method !== "GET")) return;
                  const endPerf = nowMs();
                  emit(subs.networkSuccessApi, {
                    channel: "network",
                    transport: "fetch",
                    method,
                    url,
                    status: okStatus,
                    failed: false,
                    startPerf,
                    endPerf,
                    durationMs: Math.max(0, Math.round(endPerf - startPerf)),
                    message: "",
                    detail: "",
                  });
                };
                const hdr = res.headers;
                const ct = hdr && typeof hdr.get === "function" ? String(hdr.get("content-type") || "") : "";
                const cl = hdr && typeof hdr.get === "function" ? Number(hdr.get("content-length") || 0) : 0;
                if (
                  okStatus >= 200 &&
                  okStatus < 300 &&
                  typeof res.clone === "function" &&
                  (!Number.isFinite(cl) || cl <= MAX_SILENT_INSPECT_BYTES) &&
                  (/\bjson\b|graphql/i.test(ct) || (!ct && SILENT_ERR_URL_RE.test(finalUrl)))
                ) {
                  try {
                    const cloned = res.clone();
                    if (cloned && typeof cloned.text === "function") {
                      cloned
                        .text()
                        .then((txt) => {
                          if (subs.network.size === 0) return;
                          const hit = detectSilentPayloadError(txt, { contentType: ct, url: finalUrl });
                          if (hit) {
                            failNet("fetch", method, finalUrl, okStatus, hit.message, hit.detail, startPerf, false, null, { errorKind: hit.errorKind });
                          } else {
                            emitOk();
                          }
                        })
                        .catch(emitOk);
                      return;
                    }
                  } catch {
                  }
                }
                emitOk();
              }
            },
            (err) => {
              if (subs.network.size === 0) return;
              const msg = redactSensitiveText(String((err && err.message) || err || "Network request failed"), 280);
              failNet("fetch", method, rawUrl, 0, msg, msg.slice(0, 140), startPerf, false, null);
            }
          );
        }
        return promise;
      },
    () => {
      counts.fetch += 1;
    }
  );

  const xhrOpenPatch = createMethodPatch(xhr, "open", (callOrig) =>
    function patchedRedlineXhrOpen(method, url) {
      if (subs.network.size > 0) {
        xhrMeta.set(this, { method: String(method || "GET").toUpperCase().slice(0, 12), url: String(url || "") });
      }
      return callOrig(this, arguments);
    }
  );

  const xhrSendPatch = createMethodPatch(
    xhr,
    "send",
    (callOrig) =>
      function patchedRedlineXhrSend() {
        const meta = xhrMeta.get(this);
        if (subs.network.size > 0 && meta && !isInternalRedlineRequest(meta.url) && typeof this.addEventListener === "function") {
          const startPerf = nowMs();
          let aborted = false;
          const onAbort = () => {
            aborted = true;
          };
          const onLoadEnd = () => {
            if (typeof this.removeEventListener === "function") {
              this.removeEventListener("loadend", onLoadEnd);
              this.removeEventListener("abort", onAbort);
            }
            if (subs.network.size === 0) return;
            const status = Number.isFinite(Number(this.status)) ? Number(this.status) : 0;
            if (status === 0 || status >= 400) {
              const st = typeof this.statusText === "string" ? this.statusText : "";
              let detail = redactSensitiveText(st, 140);
              if (subs.networkDetail.size > 0) {
                try {
                  if (typeof this.responseText === "string" && this.responseText) {
                    detail = redactSensitiveText(this.responseText, 140);
                  }
                } catch {
                }
              }
              const msg = status >= 400 ? redactSensitiveText(`HTTP ${status}${st ? ` ${st}` : ""}`, 280) : "XHR network failure";
              failNet("xhr", meta.method, this.responseURL || meta.url, status, msg, detail, startPerf, aborted, null);
            } else if (status >= 200 && status < 300) {
              try {
                const rt = this.responseType || "";
                if ((rt === "" || rt === "text") && typeof this.responseText === "string" && this.responseText.length <= MAX_SILENT_INSPECT_BYTES) {
                  const ct = typeof this.getResponseHeader === "function" ? String(this.getResponseHeader("content-type") || "") : "";
                  const hit = detectSilentPayloadError(this.responseText, {
                    contentType: ct,
                    url: this.responseURL || meta.url,
                  });
                  if (hit) {
                    failNet(
                      "xhr",
                      meta.method,
                      this.responseURL || meta.url,
                      status,
                      hit.message,
                      hit.detail,
                      startPerf,
                      aborted,
                      null,
                      { errorKind: hit.errorKind }
                    );
                  }
                }
              } catch {
              }
            }
          };
          this.addEventListener("abort", onAbort);
          this.addEventListener("loadend", onLoadEnd);
        }
        return callOrig(this, arguments);
      },
    () => {
      counts.xhr += 1;
    }
  );

  function subscribe(opts) {
    if (!opts || typeof opts.onEvent !== "function") return () => {};
    const wantWin = opts.windowError === true;
    const wantErr = opts.consoleError === true;
    const wantWarn = opts.consoleWarn === true;
    const wantNet = opts.network === true;
    const wantDet = wantNet && opts.networkDetail === true;
    const wantOk = wantNet && opts.networkSuccessApi === true;
    const rec = { handler: opts.onEvent, networkDetail: wantDet };

    if (wantWin) {
      subs.windowError.add(rec);
      if (!winAttached && win && typeof win.addEventListener === "function") {
        win.addEventListener("error", onWinError, true);
        win.addEventListener("unhandledrejection", onRejection, true);
        winAttached = true;
        counts.windowListeners += 1;
      }
    }
    if (wantErr) {
      subs.consoleError.add(rec);
      errPatch.ensure();
    }
    if (wantWarn) {
      subs.consoleWarn.add(rec);
      warnPatch.ensure();
    }
    if (wantNet) {
      subs.network.add(rec);
      if (wantDet) subs.networkDetail.add(rec);
      if (wantOk) subs.networkSuccessApi.add(rec);
      fetchPatch.ensure();
      if (xhrOpenPatch.ensure() && !xhrSendPatch.ensure()) xhrOpenPatch.release();
    }

    let active = true;
    return function unsubscribe() {
      if (!active) return;
      active = false;
      if (wantWin) {
        subs.windowError.delete(rec);
        if (winAttached && subs.windowError.size === 0) {
          try {
            win.removeEventListener("error", onWinError, true);
            win.removeEventListener("unhandledrejection", onRejection, true);
          } catch {
          }
          winAttached = false;
        }
      }
      if (wantErr) {
        subs.consoleError.delete(rec);
        if (subs.consoleError.size === 0) errPatch.release();
      }
      if (wantWarn) {
        subs.consoleWarn.delete(rec);
        if (subs.consoleWarn.size === 0) warnPatch.release();
      }
      if (wantNet) {
        subs.network.delete(rec);
        if (wantDet) subs.networkDetail.delete(rec);
        if (wantOk) subs.networkSuccessApi.delete(rec);
        if (subs.network.size === 0) {
          fetchPatch.release();
          xhrOpenPatch.release();
          xhrSendPatch.release();
        }
      }
    };
  }

  return {
    subscribe,
    matchesEnv: (cWin, cCons, cXhr, cBase) => cWin === win && cCons === cons && cXhr === xhr && (cBase || "") === base,
    getStats: () => ({
      subscribers: {
        windowError: subs.windowError.size,
        consoleError: subs.consoleError.size,
        consoleWarn: subs.consoleWarn.size,
        network: subs.network.size,
        networkDetail: subs.networkDetail.size,
        networkSuccessApi: subs.networkSuccessApi.size,
      },
      patched: {
        windowListeners: winAttached,
        consoleError: errPatch.isPatched(),
        consoleWarn: warnPatch.isPatched(),
        fetch: fetchPatch.isPatched(),
        xhr: xhrOpenPatch.isPatched() && xhrSendPatch.isPatched(),
      },
      wrapInstallCounts: { ...counts },
    }),
  };
}

const BUS_BY_ENV = new WeakMap();

export function getTelemetryBus(options = {}) {
  if (options && options.bus && typeof options.bus.subscribe === "function") return options.bus;
  const env = resolveEnv(options);
  const key =
    (env.win && typeof env.win === "object" ? env.win : null) ||
    (env.cons && typeof env.cons === "object" ? env.cons : null) ||
    (env.xhr && typeof env.xhr === "object" ? env.xhr : null);
  if (!key) return createTelemetryBus(options);
  let bucket = BUS_BY_ENV.get(key);
  if (!bucket) {
    bucket = [];
    BUS_BY_ENV.set(key, bucket);
  }
  for (const existing of bucket) {
    if (existing.matchesEnv(env.win, env.cons, env.xhr, env.base)) return existing;
  }
  const bus = createTelemetryBus(options);
  bucket.push(bus);
  return bus;
}
