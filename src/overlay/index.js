import { OVERLAY_HOST_ID, isOverlayNode, locate, cssPath, quickLabel, captureViewport, getSameOriginFrameDocument, getViewportRect } from "./core/dom.js";
import { inspectElementSource } from "./core/component-source.js";
import { disposeCssomIndex } from "./core/cssom-index.js";
import {
  DEFAULT_ERROR_WINDOW_MS,
  extractSmartDomContext,
  createPassiveErrorMonitor,
  mergeRecentErrors,
} from "./core/handoff-context.js";
import { hotkeyMatches, isEditableEventTarget } from "./core/hotkeys.js";
import { createTranslator, resolveUiLanguage } from "./core/i18n.js";
import {
  captureElementCrop,
  captureViewportWithSketch,
  computeElementGroupRect,
  pickPointAt,
  releasePinShots,
  resolveViewportShotForPins,
} from "./core/capture.js";
import { createMediaSyncState } from "./core/media-sync.js";
import {
  createBaselineStore,
  pageKeyOf,
  findBaselineForPin,
  hasOriginalStateMutations,
  withOriginalElementState,
  resolveBaselineDataUrl,
  createPinEffectTracker,
  selectBaselinesForRemovedPins,
} from "./core/baseline-diff-meta.js";
import { createChunkLoader } from "./core/chunk-loader.js";
import {
  releaseReproMedia,
  DEFAULT_REPRO_MS,
  clampReproDuration,
} from "./core/repro-meta.js";
import { createInstantReplayBuffer } from "./core/instant-replay.js";
import {
  createStore,
  isOverlaySuspended,
  hasPreloadedSettings,
  normalizeSettingsPatch,
  settingsEqual,
} from "./core/store.js";
import { createFrameScheduler } from "./core/raf.js";
import { createToastManager } from "./ui/toasts.js";
import { createReticle } from "./ui/reticle.js";
import { createDock } from "./ui/dock.js";
import { createPinsLayer } from "./ui/pins.js";
import { createComposer } from "./ui/composer.js";
import { hasSavedReferenceForPage, serializeReferenceForTransport } from "./core/reference-overlay-meta.js";
import {
  DEFAULT_ENV_SIM,
  normalizeEnvSim,
  buildPinSimState,
  serializeSimStateForTransport,
  isEnvSimActive,
} from "./core/state-simulator-meta.js";
import { serializeAnimationFrameForTransport } from "./core/animation-meta.js";

const THEMES = ["dark", "light", "hc"];

function createBridgeClient() {
  return {
    get mode() {
      return window.__LR_BRIDGE__ && window.__LR_BRIDGE__.mode === "client" ? "client" : "direct";
    },
    async send(type, payload) {
      try {
        if (window.__LR_BRIDGE__ && typeof window.__LR_BRIDGE__.send === "function") {
          return await window.__LR_BRIDGE__.send(type, payload);
        }
      } catch {
      }
      return null;
    },
  };
}

export function bootRedlineOverlay({ cssText = "", locales = {} } = {}) {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  if (window.__LR_LOADED__) return null;
  window.__LR_LOADED__ = true;

  const cfg = window.__LR__ || {};
  const bridge = createBridgeClient();
  let destroyed = false;

  const initialLang = resolveUiLanguage(cfg.settings?.lang || "auto", navigator.language);
  const t = createTranslator(locales, initialLang);
  let onLocaleRegistered = null;
  const chunkLoader = createChunkLoader({
    apiBase: cfg.apiBase || "",
    bridge,
    onLocaleLoaded: (lang, dict) => {
      t.registerLocale(lang, dict);
      if (!destroyed && t.getLang() === lang && onLocaleRegistered) {
        onLocaleRegistered();
      }
    },
  });
  if (initialLang !== "en" && !t.hasLocale(initialLang)) {
    void chunkLoader.loadLocale(initialLang);
  }

  const store = createStore({
    settings: cfg.settings || {},
    pins: [],
  });

  let host = document.getElementById(OVERLAY_HOST_ID);
  if (!host) {
    host = document.createElement("div");
    host.id = OVERLAY_HOST_ID;
    document.documentElement.appendChild(host);
  }
  const shadow = host.shadowRoot || host.attachShadow({ mode: "open" });
  const styleEl = document.createElement("style");
  styleEl.setAttribute("data-rl-chunk-css", "core");
  styleEl.textContent = cssText;
  shadow.appendChild(styleEl);

  const chunkStyleEls = new Map();
  let lastStyleAnchor = styleEl;
  function injectChunkCss(chunkName, chunkCss) {
    if (destroyed || !chunkName || !chunkCss) return;
    let el = chunkStyleEls.get(chunkName);
    if (!el) {
      el = document.createElement("style");
      el.setAttribute("data-rl-chunk-css", chunkName);
      if (lastStyleAnchor && lastStyleAnchor.parentNode === shadow) {
        lastStyleAnchor.after(el);
      } else {
        shadow.insertBefore(el, shadow.firstChild);
      }
      lastStyleAnchor = el;
      chunkStyleEls.set(chunkName, el);
    }
    if (el.textContent !== chunkCss) {
      el.textContent = chunkCss;
    }
  }
  const overlayRuntime = globalThis.__LR_RUNTIME__;
  const unsubChunkStyles =
    overlayRuntime && typeof overlayRuntime.onStyle === "function"
      ? overlayRuntime.onStyle(injectChunkCss)
      : () => {};

  const root = document.createElement("div");
  root.id = "rl-root";
  root.dataset.theme = store.getState().settings.theme;
  const preloadedSettings = hasPreloadedSettings(cfg);
  let revealTimer = 0;
  function revealRoot() {
    if (revealTimer) {
      clearTimeout(revealTimer);
      revealTimer = 0;
    }
    if (root.style.visibility === "hidden") {
      root.style.visibility = "";
    }
  }
  if (!preloadedSettings && window.__LR_BRIDGE__) {
    root.style.visibility = "hidden";
    revealTimer = window.setTimeout(revealRoot, 180);
  }
  shadow.appendChild(root);

  let pinSeq = 1;
  let lastHoverEl = null;
  let lockedRefEl = null;
  const hoverScheduler = createFrameScheduler(updateHover, 60);
  let lastPointer = { x: 0, y: 0 };
  const currentPageKey = pageKeyOf(cfg.pageUrl || window.location.href);
  const baselineStore = createBaselineStore();
  let styleBase = null;
  let baselineSavedInSession = false;
  const lazyMod = (chunk, modId, create) => {
    let inst = null;
    let p = null;
    const mount = (m) => (!m || destroyed ? null : (inst ||= create(m)));
    const sync = () => inst || (chunkLoader.hasModule(modId) ? mount(chunkLoader.requireModule(modId)) : null);
    const load = () => {
      const r = sync();
      return r ? Promise.resolve(r) : (p ||= chunkLoader.loadModule(chunk, modId).then(mount).finally(() => { p = null; }));
    };
    return { get: () => inst, clear: () => { inst = null; }, sync, load };
  };
  const compPropsMod = lazyMod("pins", "core/component-props.js", (m) => m);
  const extractPropsSync = (targetEl, opts) => {
    const mod = compPropsMod.sync();
    return mod ? mod.extractComponentSnapshot(targetEl, opts) : null;
  };
  const extractPropsAsync = async (targetEl, opts) => {
    const mod = compPropsMod.sync() || (await compPropsMod.load());
    return mod ? mod.extractComponentSnapshot(targetEl, opts) : null;
  };
  const inFlightPinIds = new Set();
  const syncedPinIds = new Set();
  const mediaSync = createMediaSyncState();
  let persistSeq = 0;
  let syncEpoch = 0;
  let reproCancelledWhileLoading = false;
  let reproDurationPref = DEFAULT_REPRO_MS;

  let lastReplayHasIssues = false;
  const instantReplay = createInstantReplayBuffer({
    windowMs: 10_000,
    observeMutations: !store.getState().minimized,
    onStatusChange: (st) => {
      if (destroyed) return;
      const hasIssues = Boolean(st && st.issueCount > 0);
      if (hasIssues !== lastReplayHasIssues) {
        lastReplayHasIssues = hasIssues;
        store.setState({ replayBuffer: st });
      }
    },
  });
  instantReplay.start();

  const reproMod = lazyMod("repro", "core/repro-recorder.js", (m) => {
    const inst = m.createReproRecorder();
    inst.setDuration(reproDurationPref);
    return inst;
  });

  const reproRecorder = {
    isRecording: () => Boolean(reproMod.get()?.isRecording()),
    setDuration(ms) {
      reproDurationPref = clampReproDuration(ms);
      return reproMod.get() ? reproMod.get().setDuration(reproDurationPref) : reproDurationPref;
    },
    async start(opts) {
      reproCancelledWhileLoading = false;
      const inst = await reproMod.load();
      if (!inst || reproCancelledWhileLoading || destroyed) {
        opts?.onStop?.(null, { cancelled: true });
        return false;
      }
      return await inst.start(opts);
    },
    stop: async () => (reproMod.get() ? reproMod.get().stop() : null),
    async cancel() {
      reproCancelledWhileLoading = true;
      if (reproMod.get()) await reproMod.get().cancel();
    },
    enableTabClip: async () => (reproMod.get() ? reproMod.get().enableTabClip() : false),
    destroy() {
      reproCancelledWhileLoading = true;
      reproMod.get()?.destroy();
      reproMod.clear();
    },
  };

  function serializeReproIfLoaded(repro) {
    if (!repro) return null;
    if (chunkLoader.hasModule("core/repro-recorder.js")) {
      const mod = chunkLoader.requireModule("core/repro-recorder.js");
      if (mod && typeof mod.serializeReproForTransport === "function") {
        return mod.serializeReproForTransport(repro);
      }
    }
    return repro;
  }

  function mountReproCard(slot, repro, opts) {
    if (!slot || !repro) return;
    const renderInto = (mod) => {
      if (!mod || !slot.isConnected || destroyed) return;
      slot.replaceChildren(mod.buildReproCard(repro, opts));
    };
    if (chunkLoader.hasModule("ui/repro-card.js")) {
      renderInto(chunkLoader.requireModule("ui/repro-card.js"));
      return;
    }
    void chunkLoader.loadModule("repro", "ui/repro-card.js").then(renderInto);
  }

  // Lazy Page Environment Simulator ("style" chunk — hydrates on first active env change or reflow scan)
  let desiredEnv = { ...DEFAULT_ENV_SIM };
  let lastSchemeRulesMatched = 0;
  const pageEnvMod = lazyMod("style", "core/state-simulator.js", (m) => m.createPageEnvController(document));

  const pageEnv = {
    apply(nextEnv) {
      desiredEnv = normalizeEnvSim(nextEnv);
      const ready = pageEnvMod.sync();
      if (ready) {
        const res = ready.apply(desiredEnv);
        lastSchemeRulesMatched = res.schemeRulesMatched;
        return res;
      }
      if (!isEnvSimActive(desiredEnv)) {
        lastSchemeRulesMatched = 0;
        return { env: { ...desiredEnv }, schemeRulesMatched: 0 };
      }
      void pageEnvMod.load().then((inst) => {
        if (!inst || destroyed) return;
        const res = inst.apply(desiredEnv);
        lastSchemeRulesMatched = res.schemeRulesMatched;
        store.setState({ envSim: res.env, envSchemeRules: res.schemeRulesMatched });
        scheduleReflowScan();
      });
      return { env: { ...desiredEnv }, schemeRulesMatched: lastSchemeRulesMatched };
    },
    getState: () => (pageEnvMod.get() ? pageEnvMod.get().getState() : { ...desiredEnv }),
    getSchemeRulesMatched: () => (pageEnvMod.get() ? pageEnvMod.get().getSchemeRulesMatched() : lastSchemeRulesMatched),
    scanReflow() {
      const ready = pageEnvMod.sync();
      if (ready) return ready.scanReflow();
      if (isEnvSimActive(desiredEnv) || store.getState().viewportWidth) {
        void pageEnvMod.load().then((inst) => {
          if (!inst || destroyed) return;
          const st = store.getState();
          if (isEnvSimActive(st.envSim) || st.viewportWidth) {
            store.setState({ envReflow: inst.scanReflow() });
          }
        });
      }
      return { horizontalOverflowPx: 0, clippedCount: 0, clipped: [] };
    },
    reset() {
      return this.apply(DEFAULT_ENV_SIM);
    },
    destroy() {
      desiredEnv = { ...DEFAULT_ENV_SIM };
      lastSchemeRulesMatched = 0;
      pageEnvMod.get()?.destroy();
      pageEnvMod.clear();
    },
  };
  const errorMonitor = createPassiveErrorMonitor({ windowMs: DEFAULT_ERROR_WINDOW_MS });
  let pendingClickErrors = null;
  let reflowScanRaf = 0;
  let pendingReproContext = null;

  function snapshotClickErrors() {
    pendingClickErrors =
      store.getState().settings.autoCaptureErrors !== false
        ? errorMonitor.getRecentErrors()
        : [];
  }

  const toasts = createToastManager(root);
  const reticle = createReticle(root);

  function syncTheme() {
    root.dataset.theme = store.getState().settings.theme;
  }

  function persistSettings(patch) {
    const next = store.updateSettings(patch);
    syncTheme();
    bridge.send("settings.update", {
      ...next,
      toolbarDock: `dock-${next.dock}`,
      drawDock: `dock-${next.drawDock}`,
      theme: next.theme === "hc" ? "contrast" : next.theme,
      tourDone: Boolean(next.tourSeen),
    });
  }

  function getCaptureOptions(overrides = {}) {
    const st = store.getState().settings;
    const timeoutSec = Number.isFinite(Number(st.captureTimeout)) ? Number(st.captureTimeout) : 12;
    return {
      apiBase: cfg.apiBase || "",
      preset: st.capturePreset || "balanced",
      padding: Number.isFinite(Number(st.cropPad)) ? Number(st.cropPad) : 72,
      timeoutMs: timeoutSec > 0 ? timeoutSec * 1000 : 0,
      ...overrides,
    };
  }

  function extractTargetTag(target, fallbackLabel = "") {
    if (target && typeof target.tagName === "string" && target.tagName.trim() !== "") {
      return target.tagName.trim().toLowerCase();
    }
    const raw = typeof fallbackLabel === "string" ? fallbackLabel.trim() : "";
    const match = /^<?([a-zA-Z][a-zA-Z0-9-]*)/.exec(raw);
    return match ? match[1].toLowerCase() : "";
  }

  function buildPinViewportRect(targets, padding) {
    const r = computeElementGroupRect(targets);
    if (!r) return null;
    return {
      x: Math.round(r.left),
      y: Math.round(r.top),
      w: Math.max(1, Math.round(r.width)),
      h: Math.max(1, Math.round(r.height)),
      padding: Number.isFinite(Number(padding)) ? Math.round(Number(padding)) : 72,
    };
  }

  async function persistAnnotations(pinsOverride, { cleared = false, viewportShot = null, deferShotEnrich = false, _isDeltaRetry = false } = {}) {
    const seq = ++persistSeq;
    syncEpoch += 1;
    const pins = pinsOverride || store.getState().pins;
    const shotsEnabled = store.getState().settings.screenshot !== false;
    const activeViewportShot = resolveViewportShotForPins(pins, {
      shotsEnabled,
      explicitViewportShot: viewportShot,
    });
    const sentIds = [];
    const rawPayload = {
      pageUrl: cfg.pageUrl || window.location.href,
      pageTitle: typeof document.title === "string" ? document.title : "",
      screenshot: activeViewportShot,
      viewport: captureViewport(),
      cleared: cleared && pins.length === 0,
      deferShotEnrich: Boolean(deferShotEnrich),
      annotations: pins.map((p) => {
        if (p && p.id) sentIds.push(p.id);
        const shotData = p.screenshot || null;
        const pastedData = p.pastedShot || (p.attachment && p.attachment !== shotData ? p.attachment : null);
        const safeSelector = typeof p.selector === "string" ? p.selector : "";
        return {
          id: p.id,
          index: p.index,
          kind: p.kind,
          tag: typeof p.tag === "string" ? p.tag : "",
          selector: safeSelector,
          selectors: Array.isArray(p.selectors) && p.selectors.length ? p.selectors : safeSelector ? [safeSelector] : [],
          label: p.label,
          component: p.component,
          source: p.source || null,
          sources: Array.isArray(p.sources) ? p.sources : undefined,
          pseudo: p.pseudo,
          comment: p.comment,
          changes: p.changes,
          fixes: Array.isArray(p.fixes) && p.fixes.length ? p.fixes : undefined,
          edits: p.edits,
          resolved: Boolean(p.resolved),
          relX: p.relX,
          relY: p.relY,
          pageX: p.pageX,
          pageY: p.pageY,
          rect: p.rect || null,
          shot: shotData,
          afterShot: p.afterShot || null,
          pastedShot: pastedData,
          repro: p.repro ? serializeReproIfLoaded(p.repro) : null,
          reference: p.reference ? serializeReferenceForTransport(p.reference) : null,
          simState: p.simState ? serializeSimStateForTransport(p.simState) : null,
          animationFrame: p.animationFrame ? serializeAnimationFrameForTransport(p.animationFrame) : null,
          viewportWidth: Number.isFinite(Number(p.viewportWidth)) && Number(p.viewportWidth) > 0 ? Math.round(Number(p.viewportWidth)) : null,
          responsive: p.responsive || null,
          utilityDiff: p.utilityDiff || null,
          tokenDriftPlan: p.tokenDriftPlan || null,
          domContext: p.domContext || null,
          componentSnapshot: p.componentSnapshot || null,
          recentErrors: Array.isArray(p.recentErrors) && p.recentErrors.length ? p.recentErrors : undefined,
          stepNotes: Array.isArray(p.stepNotes) && p.stepNotes.length ? p.stepNotes : undefined,
          redactionCount: p.redactionCount > 0 ? p.redactionCount : undefined,
          ...(p.hostEnriched === true ? { hostEnriched: true } : {}),
          createdAt: p.createdAt,
        };
      }),
    };
    const drawOverlayPin = !activeViewportShot && shotsEnabled
      ? pins.find((p) => p && p.kind === "draw" && (p.sketchOverlay || p.sketchFallback))
      : null;
    if (drawOverlayPin) {
      if (typeof drawOverlayPin.sketchOverlay === "string" && drawOverlayPin.sketchOverlay !== "") {
        rawPayload.sketchOverlay = drawOverlayPin.sketchOverlay;
      }
      if (typeof drawOverlayPin.sketchFallback === "string" && drawOverlayPin.sketchFallback !== "") {
        rawPayload.sketchFallback = drawOverlayPin.sketchFallback;
      }
    }
    const { payload } = mediaSync.encodePayload(rawPayload);
    const res = await bridge.send("annotations.submit", payload);
    if (res && res.ok !== false) {
      if (drawOverlayPin && store.getState().pins.some((p) => p.id === drawOverlayPin.id)) {
        store.updatePin(drawOverlayPin.id, { sketchOverlay: null, sketchFallback: null, hostEnriched: true });
      }
      const syncOutcome = mediaSync.reconcileResponse(res);
      if (syncOutcome.needsRetry && !_isDeltaRetry && seq === persistSeq && !destroyed) {
        return persistAnnotations(pinsOverride, {
          cleared,
          viewportShot,
          deferShotEnrich,
          _isDeltaRetry: true,
        });
      }
      const skippedDelivered = new Set(Array.isArray(res.skippedDeliveredIds) ? res.skippedDeliveredIds : []);
      if (skippedDelivered.size > 0) {
        removePinsAndCleanup(skippedDelivered);
      }
      for (const id of sentIds) {
        if (!skippedDelivered.has(id)) syncedPinIds.add(id);
      }
      syncEpoch += 1;
    }
    return res;
  }

  function nextPinIndex() {
    let max = 0;
    for (const p of store.getState().pins) {
      if (p.kind === "draw") continue;
      max = Math.max(max, p.index || 0);
    }
    return max + 1;
  }

  async function saveBaselineSnapshot(target, meta, shot) {
    if (!shot || !shot.dataUrl) return null;
    const selector = meta?.selector || (target ? cssPath(target) : "");
    if (!selector || selector === "canvas:drawing") return null;
    baselineSavedInSession = true;
    const record = await baselineStore.save({
      pinId: meta?.pinId || meta?.id || "",
      pinIndex: Number.isFinite(meta?.pinIndex ?? meta?.index) ? Number(meta?.pinIndex ?? meta?.index) : null,
      pageKey: currentPageKey,
      selector,
      label: meta?.label || (target ? quickLabel(target) : selector),
      component: meta?.component || meta?.source?.component || "",
      source: meta?.source || null,
      comment: meta?.comment || "",
      dataUrl: shot.dataUrl,
      thumbUrl: shot.thumbUrl || shot.dataUrl,
      width: shot.width,
      height: shot.height,
      offsetX: shot.offsetX,
      offsetY: shot.offsetY,
      elWidth: shot.elWidth,
      elHeight: shot.elHeight,
      viewport: captureViewport(),
    });
    if (record) {
      store.upsertBaseline(record);
    }
    return record;
  }

  function findExistingBaselineForTarget(target, selectorHint = "") {
    const selector = (typeof selectorHint === "string" && selectorHint.trim()) || (target ? cssPath(target) : "");
    if (!selector || selector === "canvas:drawing") return null;
    return findBaselineForPin(store.getState().baselines, { selector });
  }

  async function baselineRecordToShot(record) {
    if (!record) return null;
    const dataUrl = await resolveBaselineDataUrl(record).catch(() => "");
    if (!dataUrl) return null;
    return {
      dataUrl,
      thumbUrl: typeof record.thumbUrl === "string" && record.thumbUrl.startsWith("data:") ? record.thumbUrl : dataUrl,
      width: record.width,
      height: record.height,
      offsetX: record.offsetX,
      offsetY: record.offsetY,
      elWidth: record.elWidth,
      elHeight: record.elHeight,
    };
  }

  function primePreEditBaseline(target) {
    if (!target || store.getState().settings.screenshot === false) {
      styleBase = null;
      return;
    }
    if (hasOriginalStateMutations(target) || findExistingBaselineForTarget(target)) {
      styleBase = null;
      return;
    }
    styleBase = { t: target, s: null, d: false, p: null };
    const sb = styleBase;
    sb.p = captureElementCrop(target, getCaptureOptions({ timeoutMs: 1400, nativeOnly: true }))
      .then((s) => (styleBase === sb && !sb.d ? (sb.s = s) : s))
      .catch(() => null);
  }

  async function addPinFromDraft(draft) {
    const id = `pin_${Date.now()}_${pinSeq++}`;
    const index = nextPinIndex();
    const shotsEnabled = store.getState().settings.screenshot !== false;
    const capOpts = getCaptureOptions();
    const captureTargets =
      Array.isArray(draft.groupElements) && draft.groupElements.length > 0
        ? draft.groupElements
        : draft.target
          ? [draft.target]
          : [];
    const rawFallback = draft.fallbackRect && Number(draft.fallbackRect.width) > 0 && Number(draft.fallbackRect.height) > 0 ? draft.fallbackRect : null;
    const pinRect = (captureTargets.length > 0 ? buildPinViewportRect(captureTargets, capOpts.padding) : null)
      || (rawFallback ? { x: Math.round(rawFallback.left), y: Math.round(rawFallback.top), w: Math.max(1, Math.round(rawFallback.width)), h: Math.max(1, Math.round(rawFallback.height)), padding: capOpts.padding } : null);
    const resolvedSelector =
      typeof draft.selector === "string" && draft.selector.trim() !== ""
        ? draft.selector.trim()
        : draft.target
          ? cssPath(draft.target)
          : "";
    const resolvedLabel =
      typeof draft.label === "string" && draft.label.trim() !== ""
        ? draft.label.trim()
        : draft.target
          ? quickLabel(draft.target)
          : resolvedSelector;
    const resolvedTag =
      typeof draft.tag === "string" && draft.tag.trim() !== ""
        ? draft.tag.trim().toLowerCase()
        : extractTargetTag(draft.target, resolvedLabel || resolvedSelector);
    const resolvedSource =
      draft.source !== undefined
        ? draft.source
        : draft.target
          ? inspectElementSource(draft.target, { fresh: true })
          : null;
    const initialPastedShot =
      draft.pastedShot || (draft.kind !== "draw" ? draft.attachment || null : null);
    const initialDrawShot =
      draft.kind === "draw" ? (draft.screenshot || draft.attachment || null) : (draft.screenshot || null);
    const initialBaselineUrl =
      draft.kind !== "draw" && draft.baselineShot && draft.baselineShot.dataUrl
        ? draft.baselineShot.dataUrl
        : null;
    const stSettings = store.getState().settings;
    const smartBudgetOn = stSettings.smartContextBudget !== false;
    const autoErrorsOn = stSettings.autoCaptureErrors !== false;
    const capturePropsOn = stSettings.captureComponentProps !== false;
    const resolvedDomContext =
      draft.domContext !== undefined
        ? draft.domContext
        : draft.kind !== "draw" && draft.target && draft.target.nodeType === 1
          ? extractSmartDomContext(draft.target, { smartContextBudget: smartBudgetOn })
          : null;
    const resolvedComponentSnapshot =
      draft.componentSnapshot !== undefined
        ? draft.componentSnapshot
        : capturePropsOn && draft.kind !== "draw" && draft.target && draft.target.nodeType === 1
          ? extractPropsSync(draft.target, { smartContextBudget: smartBudgetOn })
          : null;
    const resolvedRecentErrors = Array.isArray(draft.recentErrors)
      ? draft.recentErrors
      : autoErrorsOn
        ? mergeRecentErrors(pendingClickErrors || [], errorMonitor.getRecentErrors())
        : [];
    pendingClickErrors = null;
    const pin = {
      id,
      index,
      kind: draft.kind || "comment",
      tag: resolvedTag,
      selector: resolvedSelector,
      selectors:
        Array.isArray(draft.selectors) && draft.selectors.length > 0
          ? draft.selectors.filter((s) => typeof s === "string" && s !== "")
          : resolvedSelector
            ? [resolvedSelector]
            : [],
      label: resolvedLabel,
      component: draft.component || resolvedSource?.component || null,
      source: resolvedSource || null,
      sources: Array.isArray(draft.sources) ? draft.sources : undefined,
      pseudo: draft.pseudo || "",
      comment: draft.comment || "",
      changes: draft.changes || [],
      fixes: Array.isArray(draft.fixes) ? draft.fixes : [],
      edits: draft.edits || {},
      attachment: initialPastedShot || initialDrawShot || null,
      pastedShot: initialPastedShot || null,
      thumb: draft.thumb || draft.pastedThumb || draft.baselineShot?.thumbUrl || null,
      screenshot: initialDrawShot || initialBaselineUrl || null,
      sketchOverlay: typeof draft.sketchOverlay === "string" && draft.sketchOverlay !== "" ? draft.sketchOverlay : null,
      sketchFallback: typeof draft.sketchFallback === "string" && draft.sketchFallback !== "" ? draft.sketchFallback : null,
      afterShot: draft.afterShot || null,
      rect: pinRect,
      repro: draft.repro || null,
      reference: draft.reference || null,
      domContext: resolvedDomContext,
      componentSnapshot: resolvedComponentSnapshot,
      recentErrors: resolvedRecentErrors,
      stepNotes: Array.isArray(draft.stepNotes) ? draft.stepNotes : [],
      redactionCount: Number.isFinite(draft.redactionCount) ? draft.redactionCount : 0,
      simState:
        draft.simState !== undefined
          ? draft.simState
          : buildPinSimState({
              envSim: store.getState().envSim,
              reflow: store.getState().envReflow,
            }),
      viewportWidth:
        Number.isFinite(Number(draft.viewportWidth)) && Number(draft.viewportWidth) > 0
          ? Math.round(Number(draft.viewportWidth))
          : Number.isFinite(Number(store.getState().viewportWidth)) && Number(store.getState().viewportWidth) > 0
            ? Math.round(Number(store.getState().viewportWidth))
            : null,
      responsive: draft.responsive || null,
      utilityDiff: draft.utilityDiff || null,
      tokenDriftPlan: draft.tokenDriftPlan || null,
      animationFrame: draft.animationFrame || null,
      resolved: false,
      relX: draft.relX ?? 0.92,
      relY: draft.relY ?? 0.14,
      pageX: draft.pageX ?? 0,
      pageY: draft.pageY ?? 0,
      createdAt: new Date().toISOString(),
    };

    inFlightPinIds.add(id);
    try {
      if (draft.target && draft.target.nodeType === 1) {
        pinsLayer.registerTarget(id, resolvedSelector, draft.target);
      }
      if (typeof draft.revert === "function") {
        pinEffects.register(id, { target: draft.target, targets: draft.targets, revert: draft.revert, reapply: draft.reapply });
      }
      store.upsertPin(pin);
      ensureDeliveredPoll();
      if (!draft.silentToast) {
        toasts.show(t("pinSaved", "Pin #{n} sent to agent", { n: index }));
      }

      const needsAsyncCrop = shotsEnabled && pin.kind !== "draw" && (captureTargets.length > 0 || Boolean(rawFallback));
      if (!needsAsyncCrop) {
        await persistAnnotations(undefined, {
          viewportShot: pin.kind === "draw" && initialDrawShot ? initialDrawShot : null,
        });
        return store.getState().pins.find((p) => p.id === id) || pin;
      }

      // Fast-path atomic sync: wait up to 900ms for crop capture so the pin lands with its screenshot in one submit;
      // only emit an optimistic deferShotEnrich sync if capture is genuinely slow.
      let optimisticSync = null;
      const optTimer = setTimeout(() => {
        if (store.getState().pins.some((p) => p.id === id)) {
          optimisticSync = persistAnnotations(undefined, { deferShotEnrich: true }).catch(() => null);
        }
      }, 900);
      const hasBaselineBefore = Boolean(draft.baselineShot && draft.baselineShot.dataUrl);
      const cropOpts = hasBaselineBefore ? { ...capOpts, matchBaseline: draft.baselineShot, flushPaint: true } : capOpts;
      const capturedShot = await captureElementCrop(captureTargets, rawFallback ? { ...cropOpts, fallbackRect: rawFallback } : cropOpts)
        .catch(() => null)
        .finally(() => clearTimeout(optTimer));
      if (optimisticSync) await optimisticSync;

      const stillPresent = store.getState().pins.some((p) => p.id === id);
      if (stillPresent && capturedShot && capturedShot.dataUrl) {
        const shotPatch = hasBaselineBefore
          ? {
              screenshot: draft.baselineShot.dataUrl,
              afterShot: capturedShot.dataUrl,
              thumb: capturedShot.thumbUrl || draft.baselineShot.thumbUrl || pin.thumb,
              rect: capturedShot.viewportRect || pinRect,
            }
          : {
              screenshot: capturedShot.dataUrl,
              thumb: capturedShot.thumbUrl || pin.thumb,
              rect: capturedShot.viewportRect || pinRect,
            };
        store.updatePin(id, shotPatch);
      }

      const existingBaseline = findBaselineForPin(store.getState().baselines, pin);
      const baselineShot = draft.baselineShot || (draft.changes?.length ? null : capturedShot);
      if (stillPresent && baselineShot && draft.target && (!existingBaseline || draft.replaceBaseline === true)) {
        await saveBaselineSnapshot(draft.target, pin, baselineShot).catch(() => null);
      }

      if (store.getState().pins.some((p) => p.id === id)) {
        await persistAnnotations(undefined, { viewportShot: null });
      }
      return store.getState().pins.find((p) => p.id === id) || pin;
    } finally {
      inFlightPinIds.delete(id);
    }
  }

  function scheduleReflowScan() {
    if (reflowScanRaf) cancelAnimationFrame(reflowScanRaf);
    reflowScanRaf = requestAnimationFrame(() => {
      reflowScanRaf = 0;
      const st = store.getState();
      if (isEnvSimActive(st.envSim) || st.viewportWidth) {
        store.setState({ envReflow: pageEnv.scanReflow() });
      } else if (st.envReflow.clippedCount > 0 || st.envReflow.horizontalOverflowPx > 0) {
        store.setState({ envReflow: { horizontalOverflowPx: 0, clippedCount: 0, clipped: [] } });
      }
    });
  }

  function applyEnvSim(patch) {
    const prev = store.getState().envSim || DEFAULT_ENV_SIM;
    const next = { ...prev, ...(patch && typeof patch === "object" ? patch : {}) };
    const result = pageEnv.apply(next);
    store.setState({
      envSim: result.env,
      envSchemeRules: result.schemeRulesMatched,
    });
    scheduleReflowScan();
    return result;
  }

  function applyViewportWidth(width) {
    store.setState({ viewportWidth: width });
    if (width) {
      host.setAttribute("data-lr-viewport", String(width));
      document.documentElement.style.maxWidth = `${width}px`;
      document.documentElement.style.marginInline = "auto";
      document.documentElement.style.boxShadow = "0 0 0 1px rgba(225, 29, 46, 0.35)";
    } else {
      host.removeAttribute("data-lr-viewport");
      document.documentElement.style.maxWidth = "";
      document.documentElement.style.marginInline = "";
      document.documentElement.style.boxShadow = "";
    }
    scheduleReflowScan();
    styleMod.get()?.refreshContext?.();
  }

  const composer = createComposer(root, {
    t,
    lang: () => t.getLang(),
    mountReproCard,
    getSimState: () =>
      buildPinSimState({
        envSim: store.getState().envSim,
        reflow: store.getState().envReflow,
      }),
    getAnimationFrame: (targetEl) => motionStudio.getActiveFrameForElement(targetEl),
    getCapturePropsDefault: () => store.getState().settings.captureComponentProps !== false,
    getSmartContextBudget: () => store.getState().settings.smartContextBudget !== false,
    getComponentProps: (targetEl, opts) => extractPropsSync(targetEl, opts),
    loadComponentProps: (targetEl, opts) => extractPropsAsync(targetEl, opts),
    onSubmit: async (payload) => {
      store.setState({ mode: "idle", groupSelection: [], pendingRepro: null });
      reticle.renderGroupSelection([]);
      reticle.hide();
      await addPinFromDraft(payload);
    },
    onCancel: () => {
      pendingClickErrors = null;
      reticle.hide();
    },
    onRecordRepro: (ctx) => {
      void actions.startReproRecording({ composerContext: ctx, anchorTarget: ctx?.target || null });
    },
    onInstantReplay: (ctx) => {
      void actions.captureInstantReplay({ composerContext: ctx, anchorTarget: ctx?.target || null });
    },
    onCopyTrace: () => {
      toasts.show(t("reproCopied", "Micro-repro timeline copied"));
    },
    onHighlightSelector: (sel) => {
      const node = locate(sel);
      if (node) reticle.showHover(node, { rulerOn: true });
    },
    onClearHighlight: () => {
      reticle.hide();
    },
  });

  let styleInspectorPendingTarget = null;
  const styleMod = lazyMod("style", "ui/style-inspector.js", (m) =>
    m.createStyleInspector(root, {
      t,
      onToast: (msg) => toasts.show(msg),
      getEnvSim: () => store.getState().envSim,
      getViewportWidth: () => store.getState().viewportWidth,
      onUpdateEnvSim: (patch) => applyEnvSim(patch),
      onLayoutOverlay: (target, enabled) => {
        if (enabled && target) return reticle.showLayoutOverlay(target);
        reticle.clearLayoutOverlay();
        return false;
      },
      onFirstEdit: () => {
        if (styleBase) styleBase.d = true;
      },
      onConfirm: async (payload) => {
        store.setState({ mode: "idle" });
        reticle.clearLayoutOverlay();
        reticle.hide();
        const sb = styleBase?.t === payload.target ? styleBase : null;
        styleBase = null;
        const existingBaseline = findExistingBaselineForTarget(payload.target, payload.selector);
        const hasEdits = Boolean(payload.changes?.length > 0);
        let baselineShot = null;
        const preserveBaseline = Boolean(existingBaseline);
        if (hasEdits) {
          if (existingBaseline) baselineShot = await baselineRecordToShot(existingBaseline);
          if (!baselineShot && payload.captureBefore && store.getState().settings.screenshot !== false) {
            baselineShot = await payload
              .captureBefore(() => captureElementCrop(payload.target, getCaptureOptions({ flushPaint: true })).catch(() => null))
              .catch(() => null);
          }
          if (!baselineShot && sb?.s) baselineShot = sb.s;
          if (!baselineShot && sb?.p && !sb.d) {
            const r = await Promise.race([sb.p, new Promise((ok) => setTimeout(() => ok(null), 350))]);
            if (!sb.d) baselineShot = r;
          }
        }
        await addPinFromDraft({ ...payload, baselineShot, preserveBaseline });
      },
      onCancel: () => {
        pendingClickErrors = null;
        styleBase = null;
        reticle.clearLayoutOverlay();
        reticle.hide();
      },
    })
  );

  const styleInspector = {
    preload: () => { void styleMod.load(); },
    open(target) {
      if (!target) return;
      const ready = styleMod.sync();
      if (ready) {
        ready.open(target);
        return;
      }
      styleInspectorPendingTarget = target;
      void styleMod.load().then((inst) => {
        const pending = styleInspectorPendingTarget;
        styleInspectorPendingTarget = null;
        if (!inst || destroyed) return;
        if (pending && pending.isConnected && store.getState().mode === "adjust" && !store.getState().minimized) {
          inst.open(pending);
        }
      });
    },
    close(revert) {
      styleInspectorPendingTarget = null;
      styleMod.get()?.close(revert);
    },
    isOpen: () => Boolean(styleMod.get()?.isOpen()),
  };

  const pinEffects = createPinEffectTracker();

  function cleanupRemovedPins(removedPins, { silentAudit = false } = {}) {
    if (!Array.isArray(removedPins) || !removedPins.length) return { removedEffects: [], removedBaselines: [] };
    const ids = removedPins.map((p) => p?.id).filter(Boolean);
    const eff = pinEffects.remove(ids);
    const { toRemove, toRebind } = selectBaselinesForRemovedPins(
      store.getState().baselines,
      removedPins,
      store.getState().pins
    );
    for (const b of toRemove) {
      if (store.getState().activeDiffId === b.id) visualDiff.close();
      store.removeBaseline(b.id);
      void baselineStore.remove(b.id);
    }
    for (const rb of toRebind) {
      store.upsertBaseline({ ...rb.baseline, pinId: rb.pinId, pinIndex: rb.pinIndex });
    }
    if (eff.revertedCount > 0 && !silentAudit && store.getState().mode === "audit") {
      auditDrawer.runScan({ quiet: true });
    }
    return { removedEffects: eff.removed, removedBaselines: toRemove };
  }

  function removePinsAndCleanup(ids, { all = false } = {}) {
    const pins = store.getState().pins;
    if (!pins.length) return [];
    const idSet = all ? null : new Set(Array.isArray(ids) ? ids : ids instanceof Set ? [...ids] : []);
    const targets = all ? [...pins] : pins.filter((p) => idSet.has(p.id));
    if (!targets.length) return [];
    const removedPins = [];
    for (const p of targets) {
      const r = store.removePin(p.id);
      if (r) {
        syncedPinIds.delete(p.id);
        removedPins.push(r.pin);
      }
    }
    if (removedPins.length) cleanupRemovedPins(removedPins);
    if (store.getState().pins.length === 0) stopDeliveredPoll();
    return removedPins;
  }

  function runApplyAuditFixLive(target, fix) {
    if (!chunkLoader.hasModule("core/color-a11y.js")) return null;
    const mod = chunkLoader.requireModule("core/color-a11y.js");
    return typeof mod?.applyAuditFixLive === "function" ? mod.applyAuditFixLive(target, fix) : null;
  }

  function previewAuditFix(target, finding) {
    if (!target || !finding || !finding.fix) return () => {};
    return runApplyAuditFixLive(target, finding.fix)?.revert || (() => {});
  }

  function registerLiveFixUndo(pin, entry, toastMsg) {
    if (!pin || !pin.id) return;
    pinEffects.register(pin.id, entry);
    toasts.show(toastMsg, {
      actionLabel: t("undo", "Undo"),
      action: () => {
        removePinsAndCleanup([pin.id]);
        persistAnnotations(undefined, { cleared: true });
      },
    });
  }

  async function commitAuditFix(target, finding) {
    if (!target || !finding || !finding.fix) return null;
    reticle.hide();
    const r0 = getViewportRect(target) || target.getBoundingClientRect();
    if ((!r0 || r0.bottom <= 0 || r0.top >= (window.innerHeight || 800) || r0.right <= 0 || r0.left >= (window.innerWidth || 1280)) && typeof target.scrollIntoView === "function") {
      try { target.scrollIntoView({ behavior: "instant", block: "center" }); } catch { target.scrollIntoView({ block: "center" }); }
      await new Promise((r) => requestAnimationFrame(r));
    }
    const existingBaseline = findExistingBaselineForTarget(target);
    let preFixShot = existingBaseline ? await baselineRecordToShot(existingBaseline) : null;
    if (!preFixShot && store.getState().settings.screenshot !== false) {
      preFixShot = await withOriginalElementState(target, () =>
        captureElementCrop(target, getCaptureOptions({ flushPaint: true })).catch(() => null)
      ).catch(() => null);
    }
    const applied = runApplyAuditFixLive(target, finding.fix) || { edits: {}, changes: [], revert: () => {} };
    const { prop, after, summary } = finding.fix;

    const rect = getViewportRect(target) || target.getBoundingClientRect();
    const fixSource = inspectElementSource(target, { fresh: true });
    const pin = await addPinFromDraft({
      kind: "style",
      tag: extractTargetTag(target, quickLabel(target)),
      target,
      selector: cssPath(target),
      label: quickLabel(target),
      component: fixSource?.component || null,
      source: fixSource,
      comment: t("auditLiveFixComment", "A11y live fix ({check}): {detail}", {
        check: finding.check || prop,
        detail: summary || `${prop} → ${after}`,
      }),
      changes: applied.changes,
      fixes: [
        {
          check: String(finding.check || prop || "a11y"),
          prop: typeof prop === "string" ? prop : "",
          before: String(applied.changes?.[0]?.before ?? ""),
          after: String(after ?? ""),
        },
      ],
      edits: applied.edits,
      baselineShot: preFixShot,
      silentToast: true,
      relX: 0.92,
      relY: 0.14,
      pageX: Math.round(rect.right + (window.scrollX || 0)),
      pageY: Math.round(rect.top + (window.scrollY || 0)),
    });

    if (target.isConnected !== false) reticle.pulseElement(target, "fix");

    registerLiveFixUndo(
      pin,
      { target, fix: finding.fix, revert: applied.revert },
      t("liveFixApplied", "Live fix applied ({prop}) · Pin #{n}", { prop, n: pin?.index })
    );
    return pin;
  }

  async function commitBatchSafeAuditFixes(prepared) {
    if (!prepared?.draft || !prepared.count) return null;
    reticle.hide();
    const list = prepared.targets || [];
    for (let i = 0; i < Math.min(8, list.length); i += 1) reticle.pulseElement(list[i], "fix");
    const pin = await addPinFromDraft(prepared.draft);
    registerLiveFixUndo(
      pin,
      { targets: prepared.targets, revert: prepared.revert, reapply: prepared.reapply },
      t("auditBatchFixAppliedToast", "Applied {n} safe fixes ({summary}) · Pin #{p}", {
        n: prepared.count,
        summary: prepared.summaryLabel || `${prepared.count} fixes`,
        p: pin?.index,
      })
    );
    return pin;
  }

  async function commitTokenDriftPlan(prepared) {
    if (!prepared?.draft || !prepared.clusterCount) return null;
    reticle.hide();
    const list = prepared.targets || [];
    for (let i = 0; i < Math.min(8, list.length); i += 1) reticle.pulseElement(list[i], "fix");
    const pin = await addPinFromDraft(prepared.draft);
    const toastMsg = t(
      "tokenDriftPlanSentToast",
      "Token Drift refactoring plan ({n} clusters) sent · Pin #{p}",
      { n: prepared.clusterCount, p: pin?.index }
    );
    if (typeof prepared.revert === "function") {
      registerLiveFixUndo(
        pin,
        { targets: prepared.targets, revert: prepared.revert, reapply: prepared.reapply },
        toastMsg
      );
    } else {
      toasts.show(toastMsg);
    }
    return pin;
  }

  function deliverCapturedRepro(repro, { targetElement = null, ctx = null } = {}) {
    const durSec = ((repro.durationMs || 0) / 1000).toFixed(1);
    const s = repro.summary || {};
    const summaryMsg = repro.retroactive
      ? t("reproInstantCapturedToast", "Instant Replay ({s}s) · {act} actions, {err} err, {net} net", {
          s: durSec,
          act: s.interactions || 0,
          err: s.consoleErrors || 0,
          net: s.failedRequests || 0,
        })
      : t("reproCapturedToast", "Captured {s}s repro · {act} actions, {err} err, {net} 4xx/5xx", {
          s: durSec,
          act: s.interactions || 0,
          err: s.consoleErrors || 0,
          net: s.failedRequests || 0,
        });

    if (ctx && ctx.pinId) {
      const existing = store.getState().pins.find((p) => p.id === ctx.pinId);
      if (existing) {
        if (existing.repro) releaseReproMedia(existing.repro);
        store.updatePin(ctx.pinId, { repro });
        void persistAnnotations();
        toasts.show(summaryMsg);
        actions.selectPin(ctx.pinId);
        return;
      }
    }

    if (ctx && ctx.composerContext && ctx.composerContext.target && ctx.composerContext.target.isConnected) {
      toasts.show(summaryMsg);
      composer.open({
        target: ctx.composerContext.target,
        groupElements: ctx.composerContext.groupElements || [],
        clickPoint: ctx.composerContext.clickPoint,
        draftComment: ctx.composerContext.draftComment || "",
        repro,
      });
      return;
    }

    const inferredTarget =
      targetElement && targetElement.isConnected
        ? targetElement
        : repro.summary?.primaryTarget?.selector
          ? locate(repro.summary.primaryTarget.selector)
          : null;

    if (inferredTarget && inferredTarget.isConnected) {
      toasts.show(summaryMsg);
      reticle.pulseElement(inferredTarget);
      composer.open({ target: inferredTarget, repro });
    } else {
      store.setState({ mode: "repro-pick", pendingRepro: repro });
      toasts.show(t("reproPickTargetToast", "{summary} — click any element to attach", { summary: summaryMsg }));
    }
  }

  function closePopovers(hideReticle = true) {
    composer.close();
    styleInspector.close(true);
    pinInspector.close();
    visualDiff.close();
    if (hideReticle) reticle.hide();
  }

  const actions = {
    toggleMode(nextMode) {
      closePopovers(false);
      const cur = store.getState().mode;
      const mode = cur === nextMode ? "idle" : nextMode;
      // Fast-path: if the feature chunk is already warm, instantiate before setState
      // so the drawer/studio mounts and renders synchronously on the same click frame.
      if (mode === "audit") {
        auditMod.sync();
      } else if (mode === "draw") {
        drawMod.sync();
      }
      store.setState({
        mode,
        selectedPinId: null,
        spotlightPinId: null,
        activeDiffId: null,
        viewportMenuOpen: false,
        moreMenuOpen: false,
        ledgerOpen: mode === "audit" ? false : store.getState().ledgerOpen,
        groupSelection: [],
      });
      reticle.renderGroupSelection([]);
      reticle.hide();
      if (mode === "adjust") {
        styleInspector.preload();
      }
    },
    exitMode() {
      if (reproRecorder.isRecording()) {
        void actions.cancelReproRecording();
        return;
      }
      const prevPending = store.getState().pendingRepro;
      if (prevPending) releaseReproMedia(prevPending);
      closePopovers(false);
      store.setState({
        mode: "idle",
        rulerOn: false,
        selectedPinId: null,
        spotlightPinId: null,
        activeDiffId: null,
        viewportMenuOpen: false,
        moreMenuOpen: false,
        groupSelection: [],
        pendingRepro: null,
      });
      reticle.renderGroupSelection([]);
      reticle.hide();
    },
    async startReproRecording(options = {}) {
      if (reproRecorder.isRecording()) return false;
      closePopovers();

      const prevPending = store.getState().pendingRepro;
      if (prevPending) releaseReproMedia(prevPending);

      const durationMs = clampReproDuration(options.maxDurationMs ?? store.getState().reproDurationMs ?? DEFAULT_REPRO_MS);
      pendingReproContext = {
        pinId: options.pinId || null,
        composerContext: options.composerContext || null,
      };

      store.setState({
        mode: "idle",
        rulerOn: false,
        selectedPinId: null,
        spotlightPinId: null,
        activeDiffId: null,
        viewportMenuOpen: false,
        moreMenuOpen: false,
        ledgerOpen: false,
        pendingRepro: null,
        reproRecording: true,
        reproDurationMs: durationMs,
        reproElapsedMs: 0,
        reproCounts: { interactions: 0, errors: 0, failedNet: 0, hasTabClip: false },
      });

      instantReplay.setPaused(true);
      await reproRecorder.start({
        maxDurationMs: durationMs,
        apiBase: cfg.apiBase || "",
        captureTabClip: Boolean(options.captureTabClip),
        anchorTarget: options.anchorTarget || null,
        onTick: (live) => {
          store.setState({
            reproElapsedMs: live.elapsedMs,
            reproDurationMs: live.maxDurationMs,
            reproCounts: {
              interactions: live.interactions,
              errors: live.errors,
              failedNet: live.failedNet,
              hasTabClip: live.hasTabClip,
            },
          });
        },
        onStop: (repro, meta = {}) => {
          instantReplay.setPaused(false);
          const ctx = pendingReproContext;
          pendingReproContext = null;
          store.setState({ reproRecording: false, reproElapsedMs: 0 });
          if (!meta.cancelled && repro) deliverCapturedRepro(repro, { ...meta, ctx });
        },
      });
      return true;
    },
    async captureInstantReplay(options = {}) {
      if (reproRecorder.isRecording()) return null;
      const snap = instantReplay.snapshot(options.windowMs ?? 8000);
      composer.close();
      styleInspector.close(true);
      pinInspector.close();
      visualDiff.close();
      reticle.hide();
      const prevPending = store.getState().pendingRepro;
      if (prevPending) releaseReproMedia(prevPending);
      const mod = await chunkLoader.loadModule("repro", "core/repro-recorder.js");
      if (!mod || typeof mod.buildRetroactiveRepro !== "function" || destroyed) return null;
      const built = await mod.buildRetroactiveRepro(snap, {
        apiBase: cfg.apiBase || "",
        pageUrl: window.location?.href || "",
        captureKeyframe: true,
      });
      if (!built || !built.repro || destroyed) return null;
      deliverCapturedRepro(built.repro, {
        targetElement: options.anchorTarget?.isConnected ? options.anchorTarget : built.targetElement,
        ctx: options.composerContext ? { composerContext: options.composerContext } : null,
      });
      return built.repro;
    },
    async stopReproRecording() {
      if (!reproRecorder.isRecording()) return null;
      return await reproRecorder.stop();
    },
    async cancelReproRecording() {
      pendingReproContext = null;
      instantReplay.setPaused(false);
      if (reproRecorder.isRecording()) {
        await reproRecorder.cancel();
      }
      store.setState({
        reproRecording: false,
        reproElapsedMs: 0,
      });
      toasts.show(t("reproCancelledToast", "Micro-repro cancelled"));
    },
    setReproDuration(ms) {
      const next = reproRecorder.setDuration(ms);
      store.setState({ reproDurationMs: next });
      return next;
    },
    async enableReproTabClip() {
      if (!reproRecorder.isRecording()) return false;
      const ok = await reproRecorder.enableTabClip();
      if (ok) {
        toasts.show(t("reproClipStartedToast", "Tab video clip recording active"));
      } else {
        toasts.show(t("reproClipFallbackToast", "Tab video skipped · capturing interaction trace & keyframes"));
      }
      return ok;
    },
    removePinRepro(id) {
      const existing = store.getState().pins.find((p) => p.id === id);
      if (!existing || !existing.repro) return;
      releaseReproMedia(existing.repro);
      store.updatePin(id, { repro: null });
      void persistAnnotations();
    },
    toggleRuler() {
      const next = !store.getState().rulerOn;
      store.setState({ rulerOn: next });
      if (!next) reticle.hide();
    },
    toggleLedger() {
      const st = store.getState();
      const next = !st.ledgerOpen;
      store.setState({
        ledgerOpen: next,
        mode: next && st.mode === "audit" ? "idle" : st.mode,
      });
    },
    togglePinsHidden() {
      store.setState({ pinsHidden: !store.getState().pinsHidden });
    },
    setMinimized(val) {
      if (val) {
        composer.close();
        styleInspector.close(true);
        pinInspector.close();
        visualDiff.close();
        reticle.hide();
      }
      store.setState({
        minimized: Boolean(val),
        viewportMenuOpen: false,
        moreMenuOpen: false,
        activeDiffId: val ? null : store.getState().activeDiffId,
      });
    },
    setDock(dock) {
      persistSettings({ dock });
    },
    setDrawDock(drawDock) {
      persistSettings({ drawDock });
    },
    setViewport(width) {
      applyViewportWidth(width);
    },
    toggleEnvMenu() {
      const next = !store.getState().viewportMenuOpen;
      store.setState({ viewportMenuOpen: next, moreMenuOpen: false });
      if (next) scheduleReflowScan();
    },
    toggleMoreMenu() {
      const next = !store.getState().moreMenuOpen;
      store.setState({ moreMenuOpen: next, viewportMenuOpen: false });
    },
    updateEnvSim(patch) {
      applyEnvSim(patch);
    },
    resetAllSimulations() {
      applyViewportWidth(null);
      applyEnvSim(DEFAULT_ENV_SIM);
      toasts.show(t("simResetToast", "Page state simulations reset"));
    },
    cycleTheme() {
      const cur = store.getState().settings.theme;
      const next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
      persistSettings({ theme: next });
      const names = {
        dark: t("themeNameDark", "Obsidian Studio"),
        light: t("themeNameLight", "Alabaster Paper"),
        hc: t("themeNameHc", "High Contrast AAA"),
      };
      toasts.show(t("themeChanged", "Theme: {name}", { name: names[next] }));
    },
    confirmGroup() {
      const list = store.getState().groupSelection;
      if (list.length < 2) return;
      snapshotClickErrors();
      composer.open({ target: list[0], groupElements: list });
    },
    selectPin(id) {
      composer.close();
      styleInspector.close(true);
      store.setState({ selectedPinId: id });
      pinInspector.open(id);
    },
    jumpToPin(id) {
      const pin = store.getState().pins.find((p) => p.id === id);
      if (!pin) return;
      const target = pin.selector ? locate(pin.selector) : null;
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        reticle.pulseElement(target);
      }
      actions.selectPin(id);
    },
    reanchorPin(id, patch) {
      if (!patch || typeof patch !== "object") return;
      const { target, ...cleanPatch } = patch;
      if (target && target.nodeType === 1) {
        pinsLayer.registerTarget(id, cleanPatch.selector || "", target);
      }
      store.updatePin(id, cleanPatch);
      persistAnnotations();
    },
    updatePinComment(id, comment) {
      store.updatePin(id, { comment });
      persistAnnotations();
    },
    toggleResolvePin(id) {
      const pin = store.getState().pins.find((p) => p.id === id);
      if (!pin) return;
      store.updatePin(id, { resolved: !pin.resolved });
      persistAnnotations();
    },
    toggleSpotlight(id) {
      const cur = store.getState().spotlightPinId;
      store.setState({ spotlightPinId: cur === id ? null : id });
    },
    duplicatePin(id) {
      const orig = store.getState().pins.find((p) => p.id === id);
      if (!orig) return;
      const nextIndex = nextPinIndex();
      const copy = {
        ...JSON.parse(JSON.stringify(orig)),
        id: `pin_${Date.now()}_${pinSeq++}`,
        index: nextIndex,
        relX: Math.min(0.96, (orig.relX ?? 0.9) + 0.04),
        relY: Math.min(0.94, (orig.relY ?? 0.14) + 0.04),
        createdAt: new Date().toISOString(),
      };
      store.upsertPin(copy);
      persistAnnotations();
      toasts.show(t("duplicatedPinToast", "Duplicated as Pin #{n}", { n: nextIndex }));
    },
    deletePin(id) {
      const removed = store.removePin(id);
      if (!removed) return;
      syncedPinIds.delete(id);
      const { removedEffects, removedBaselines } = cleanupRemovedPins([removed.pin]);
      const liveEntry = removedEffects[0] || null;
      persistAnnotations(undefined, { cleared: true });
      toasts.show(t("deletedPinToast", "Deleted Pin #{n}", { n: removed.pin.index || "" }), {
        actionLabel: t("undo", "Undo"),
        action: () => {
          if (liveEntry?.reapply) {
            pinEffects.restore(liveEntry);
          } else if (liveEntry && liveEntry.target && liveEntry.fix) {
            const reapplied = runApplyAuditFixLive(liveEntry.target, liveEntry.fix);
            if (reapplied) {
              pinEffects.register(id, { target: liveEntry.target, fix: liveEntry.fix, revert: reapplied.revert });
            }
          }
          for (const b of removedBaselines) {
            store.upsertBaseline(b);
            void baselineStore.save(b).catch(() => null);
          }
          store.restorePin(removed.pin, removed.index);
          persistAnnotations();
          if (store.getState().mode === "audit") auditDrawer.runScan({ quiet: true });
        },
      });
    },
    openStyleWorkbench(target) {
      composer.close();
      pinInspector.close();
      visualDiff.close();
      reticle.hide();
      store.setState({ mode: "adjust", selectedPinId: null, activeDiffId: null });
      snapshotClickErrors();
      primePreEditBaseline(target);
      styleInspector.open(target);
    },
    openComposerForTarget(target, opts) {
      if (!target) return;
      styleInspector.close(true);
      pinInspector.close();
      visualDiff.close();
      reticle.hide();
      store.setState({ mode: "comment", selectedPinId: null, activeDiffId: null });
      snapshotClickErrors();
      composer.open({ target, preserveBaseline: Boolean(opts?.preserveBaseline) });
    },
    openVisualDiff(idOrBaseline, options = {}) {
      const st = store.getState();
      const list = st.baselines || [];
      let baseline = null;
      if (idOrBaseline && typeof idOrBaseline === "object" && idOrBaseline.dataUrl) {
        baseline = idOrBaseline;
      } else if (typeof idOrBaseline === "string" && idOrBaseline) {
        baseline =
          list.find((b) => b.id === idOrBaseline || b.pinId === idOrBaseline || b.selector === idOrBaseline) ||
          null;
      } else {
        baseline = list.find((b) => b.selector && locate(b.selector)) || list[0] || null;
      }
      if (!baseline) {
        toasts.show(t("diffNoBaselines", "No saved baselines on this page yet"));
        return false;
      }
      composer.close();
      styleInspector.close(true);
      pinInspector.close();
      reticle.hide();
      const opened = visualDiff.open(baseline, options);
      store.setState({
        mode: "idle",
        selectedPinId: null,
        spotlightPinId: null,
        activeDiffId: opened ? baseline.id : null,
      });
      return opened;
    },
    closeVisualDiff() {
      visualDiff.close();
      store.setState({ activeDiffId: null });
    },
    toggleVisualDiff() {
      const st = store.getState();
      if (visualDiff.isOpen()) {
        actions.closeVisualDiff();
        return;
      }
      const list = st.baselines || [];
      if (list.length === 0) {
        toasts.show(t("diffNoBaselines", "No saved baselines on this page yet"));
        return;
      }
      const match = list.find((b) => b.selector && locate(b.selector)) || list[0];
      actions.openVisualDiff(match.id);
    },
    async acceptBaseline(id) {
      const st = store.getState();
      const baseline = (st.baselines || []).find((b) => b.id === id || b.pinId === id);
      if (!baseline) return false;
      visualDiff.close();
      store.removeBaseline(baseline.id);
      await baselineStore.remove(baseline.id);
      if (baseline.pinId) {
        const pin = store.getState().pins.find((p) => p.id === baseline.pinId);
        if (pin && !pin.resolved) {
          store.updatePin(pin.id, { resolved: true });
          void persistAnnotations();
        }
      }
      toasts.show(t("diffAcceptedToast", "Fix verified · baseline cleared"));
      return true;
    },
    async deleteBaseline(id) {
      if (!id) return false;
      if (store.getState().activeDiffId === id) {
        visualDiff.close();
      }
      store.removeBaseline(id);
      await baselineStore.remove(id);
      return true;
    },
    async captureBaseline(target, meta = {}) {
      if (!target) return null;
      const shot = await captureElementCrop(target, getCaptureOptions());
      if (!shot) return null;
      const src = inspectElementSource(target, { fresh: true });
      const rec = await saveBaselineSnapshot(
        target,
        {
          selector: cssPath(target),
          label: quickLabel(target),
          component: src?.component || "",
          source: src,
          ...meta,
        },
        shot
      );
      if (rec) {
        toasts.show(t("baselineCapturedToast", "Baseline snapshot saved"));
      }
      return rec;
    },
    toggleReferenceOverlay() {
      referenceOverlay.toggle();
    },
    openReferenceOverlay() {
      referenceOverlay.open();
    },
    loadReferenceDataUrl(dataUrl, options = {}) {
      return referenceOverlay.loadFromDataUrl(dataUrl, options);
    },
    startReferenceSnapPick() {
      closePopovers();
      store.setState({ mode: "reference-snap", selectedPinId: null, activeDiffId: null });
      toasts.show(t("hintRefSnap"));
    },
    startReferenceDivergencePin() {
      closePopovers();
      store.setState({ mode: "comment", selectedPinId: null, activeDiffId: null });
      toasts.show(t("refAnnotateHint"));
    },
    toggleMotionInspector() {
      if (motionStudio.isOpen() || store.getState().motionOpen) actions.closeMotionInspector();
      else actions.openMotionInspector();
    },
    openMotionInspector() {
      closePopovers();
      const st = store.getState();
      if (st.mode !== "idle" || st.viewportMenuOpen || st.moreMenuOpen || st.selectedPinId || st.activeDiffId) {
        store.setState({
          mode: "idle",
          selectedPinId: null,
          activeDiffId: null,
          viewportMenuOpen: false,
          moreMenuOpen: false,
          groupSelection: [],
        });
        reticle.renderGroupSelection([]);
      }
      motionStudio.open();
    },
    closeMotionInspector() {
      if (store.getState().mode === "motion-pick") {
        store.setState({ mode: "idle" });
        reticle.hide();
      }
      motionStudio.close();
    },
    resetMotionInspector() {
      if (store.getState().mode === "motion-pick") {
        store.setState({ mode: "idle" });
        reticle.hide();
      }
      motionStudio.reset();
    },
    freezeAndPick() {
      closePopovers();
      if (store.getState().mode === "motion-pick") {
        store.setState({ mode: "idle", viewportMenuOpen: false, moreMenuOpen: false });
        return;
      }
      motionStudio.setPaused(true);
      store.setState({
        mode: "motion-pick",
        selectedPinId: null,
        activeDiffId: null,
        viewportMenuOpen: false,
        moreMenuOpen: false,
        groupSelection: [],
      });
      reticle.renderGroupSelection([]);
      toasts.show(t("motionPickHint"));
    },
    pinFrozenAnimation(payload) {
      if (!payload || !payload.target) return;
      const target = payload.target;
      closePopovers();
      if (store.getState().mode !== "idle") {
        store.setState({ mode: "idle", selectedPinId: null, activeDiffId: null, viewportMenuOpen: false, moreMenuOpen: false });
      }
      lockedRefEl = target;
      snapshotClickErrors();
      const rect = typeof target.getBoundingClientRect === "function" ? target.getBoundingClientRect() : null;
      composer.open({
        target,
        clickPoint: rect ? { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.5 } : null,
        reference: referenceOverlay.getAnnotationMetaForElement(target),
        animationFrame: payload.frame || null,
      });
    },
    showToast: (msg, opts) => toasts.show(msg, opts),
    findBaselineForPin: (pin) => findBaselineForPin(store.getState().baselines, pin),
    highlightElement(target) {
      if (target) reticle.showHover(target, { rulerOn: true });
    },
    clearHighlight() {
      reticle.hide();
    },
    pulseElement(target) {
      reticle.pulseElement(target);
    },
    previewAuditFix,
    commitAuditFix,
    commitBatchSafeAuditFixes,
    commitTokenDriftPlan,
    mountReproCard,
    prefetchChunk: (name) => {
      if (typeof name === "string" && name) {
        void chunkLoader.prefetch(name);
      }
    },
    toast: (msg, opts) => toasts.show(msg, opts),
  };

  // Lazy Pin Inspector ("pins" chunk)
  const pinInspMod = lazyMod("pins", "ui/pin-inspector.js", (m) => m.createPinInspector(root, { store, t, actions }));
  let pendingPinOpenId = null;

  const pinInspector = {
    open(pinId) {
      const ready = pinInspMod.sync();
      if (ready) {
        pendingPinOpenId = null;
        ready.open(pinId);
        return;
      }
      pendingPinOpenId = pinId;
      void pinInspMod.load().then((inst) => {
        if (!inst || destroyed) return;
        const targetId = pendingPinOpenId;
        pendingPinOpenId = null;
        if (targetId && store.getState().selectedPinId === targetId) inst.open(targetId);
      });
    },
    close() {
      pendingPinOpenId = null;
      pinInspMod.get()?.close();
    },
    refresh() {
      pinInspMod.get()?.refresh();
    },
    isOpen: () => Boolean(pinInspMod.get()?.isOpen() || pendingPinOpenId),
  };

  const dock = createDock(root, { store, t, actions });
  const pinsLayer = createPinsLayer(root, { store, t, actions });

  // Lazy Pin Ledger ("pins" chunk)
  const pinLedgerMod = lazyMod("pins", "ui/pin-ledger.js", (m) => m.createPinLedger(root, { store, t, actions }));

  const unsubPinLedgerLazy = store.subscribe((st, changed) => {
    if (pinLedgerMod.get()) return;
    if ((changed.includes("ledgerOpen") || changed.includes("minimized")) && st.ledgerOpen && !st.minimized) {
      void pinLedgerMod.load().then((inst) => {
        if (!inst || destroyed) return;
        const cur = store.getState();
        if (cur.ledgerOpen && !cur.minimized) inst.render();
      });
    }
  });

  const pinLedger = {
    render() {
      const ready = pinLedgerMod.sync();
      if (ready) {
        ready.render();
        return;
      }
      const st = store.getState();
      if (st.ledgerOpen && !st.minimized) {
        void pinLedgerMod.load().then((inst) => {
          if (inst && !destroyed) inst.render();
        });
      }
    },
    close: () => pinLedgerMod.get()?.close(),
    destroy() {
      unsubPinLedgerLazy();
      pinLedgerMod.get()?.destroy();
      pinLedgerMod.clear();
    },
  };

  // Lazy A11y Audit Drawer ("audit" chunk)
  const auditMod = lazyMod("audit", "ui/audit-drawer.js", (m) => m.createAuditDrawer(root, { store, t, actions, apiBase: cfg.apiBase || "" }));

  const unsubAuditLazy = store.subscribe((st, changed) => {
    if (auditMod.get()) return;
    if ((changed.includes("mode") || changed.includes("minimized")) && st.mode === "audit" && !st.minimized) {
      void auditMod.load().then((inst) => {
        if (destroyed) return;
        if (!inst) {
          if (store.getState().mode === "audit") store.setState({ mode: "idle" });
          return;
        }
        const cur = store.getState();
        if (cur.mode === "audit" && !cur.minimized) {
          inst.runScan();
        }
      });
    }
  });

  const auditDrawer = {
    render: () => auditMod.get()?.render(),
    runScan(opts) {
      const cur = auditMod.get();
      if (cur) return cur.runScan(opts);
      void auditMod.load().then((inst) => {
        if (inst && !destroyed && store.getState().mode === "audit" && !store.getState().minimized) {
          inst.runScan(opts);
        }
      });
    },
    runBatchScan() {
      const cur = auditMod.get();
      if (cur) return cur.runBatchScan();
      void auditMod.load().then((inst) => {
        if (inst && !destroyed && store.getState().mode === "audit" && !store.getState().minimized) {
          inst.runBatchScan();
        }
      });
    },
    close: () => auditMod.get()?.close(),
    destroy() {
      unsubAuditLazy();
      auditMod.get()?.destroy();
      auditMod.clear();
    },
  };

  // Lazy Visual Diff ("diff" chunk)
  let pendingDiffOpen = null;
  const visualDiffMod = lazyMod("diff", "ui/visual-diff.js", (m) =>
    m.createVisualDiff(root, { store, t, actions, apiBase: cfg.apiBase || "" })
  );

  const visualDiff = {
    open(baseline, options) {
      const ready = visualDiffMod.sync();
      if (ready) return ready.open(baseline, options);
      pendingDiffOpen = { baseline, options };
      void visualDiffMod.load().then((inst) => {
        const req = pendingDiffOpen;
        pendingDiffOpen = null;
        if (destroyed || !req) return;
        if (!inst || !inst.open(req.baseline, req.options)) store.setState({ activeDiffId: null });
      });
      return true;
    },
    close() {
      pendingDiffOpen = null;
      visualDiffMod.get()?.close();
    },
    refresh: () => visualDiffMod.get()?.refresh(),
    isOpen: () => Boolean(visualDiffMod.get()?.isOpen() || pendingDiffOpen !== null),
    destroy() {
      pendingDiffOpen = null;
      visualDiffMod.get()?.destroy();
      visualDiffMod.clear();
    },
  };

  // Lazy Reference Overlay ("reference" chunk — only loads if saved mockup exists or user opens it)
  const refMod = lazyMod("reference", "ui/reference-overlay.js", (m) =>
    m.createReferenceOverlay(root, {
      store,
      t,
      actions,
      toasts,
      apiBase: cfg.apiBase || "",
      pageUrl: () => cfg.pageUrl || window.location.href,
    })
  );

  const openRefAsync = () => {
    void refMod.load().then((inst) => {
      if (destroyed) return;
      if (!inst) {
        if (store.getState().referenceOpen) store.setState({ referenceOpen: false });
      } else if (store.getState().referenceOpen) {
        inst.open();
      }
    });
  };

  const referenceOverlay = {
    async hydrate() {
      try {
        const hasSaved = await hasSavedReferenceForPage(cfg.pageUrl || window.location.href);
        if (!hasSaved || destroyed) return;
        const inst = await refMod.load();
        if (inst && !destroyed) await inst.hydrate();
      } catch {
      }
    },
    open() {
      const ready = refMod.sync();
      if (ready) return ready.open();
      store.setState({ referenceOpen: true });
      openRefAsync();
    },
    close() {
      store.setState({ referenceOpen: false });
      refMod.get()?.close();
    },
    toggle() {
      const ready = refMod.sync();
      if (ready) return ready.toggle();
      const next = !store.getState().referenceOpen;
      store.setState({ referenceOpen: next });
      if (next) openRefAsync();
    },
    isOpen: () => Boolean(refMod.get()?.isOpen()),
    hasReference: () => Boolean(refMod.get()?.hasReference()),
    getReference: () => refMod.get()?.getReference() || null,
    getAnnotationMetaForElement: (targetEl) => refMod.get()?.getAnnotationMetaForElement(targetEl) || null,
    loadFromFile: async (file) => (await refMod.load())?.loadFromFile(file) ?? null,
    loadFromDataUrl: async (dataUrl, options) => (await refMod.load())?.loadFromDataUrl(dataUrl, options) ?? null,
    alignToElement(target, selector, mode) {
      const cur = refMod.get();
      if (cur) return cur.alignToElement(target, selector, mode);
      void refMod.load().then((inst) => {
        if (inst && !destroyed) inst.alignToElement(target, selector, mode);
      });
    },
    setLocked: (locked) => refMod.get()?.setLocked(locked),
    refresh: () => refMod.get()?.refresh(),
    destroy() {
      refMod.get()?.destroy();
      refMod.clear();
    },
  };

  // Lazy Animation Inspector & Slow-Motion Studio ("motion" chunk)
  const motionMod = lazyMod("motion", "ui/animation-studio.js", (m) =>
    m.createAnimationStudio(root, {
      t,
      actions,
      onStateChange: (nextMotion) => {
        if (destroyed) return;
        store.setState({
          motionOpen: Boolean(nextMotion.open),
          motionState: {
            paused: Boolean(nextMotion.paused),
            rate: Number(nextMotion.rate) || 1,
            catchNext: Boolean(nextMotion.catchNext),
            activeCount: Number(nextMotion.activeCount) || 0,
            isModified: Boolean(nextMotion.isModified),
          },
        });
      },
    })
  );

  const motionStudio = {
    open() {
      const ready = motionMod.sync();
      if (ready) return ready.open();
      store.setState({ motionOpen: true });
      void motionMod.load().then((inst) => {
        if (destroyed) return;
        if (!inst) store.setState({ motionOpen: false });
        else if (store.getState().motionOpen) inst.open();
      });
    },
    close() {
      store.setState({ motionOpen: false });
      motionMod.get()?.close();
    },
    toggle() {
      const ready = motionMod.sync();
      if (ready) return ready.toggle();
      if (store.getState().motionOpen) motionStudio.close();
      else motionStudio.open();
    },
    reset() {
      const cur = motionMod.get();
      if (cur) cur.reset();
      else store.setState({ motionState: { paused: false, rate: 1, catchNext: false, activeCount: 0, isModified: false } });
    },
    setRate: (rate) => motionMod.sync()?.setRate(rate) ?? motionMod.load().then((i) => (!destroyed ? i?.setRate(rate) : null)),
    setPaused: (p) => motionMod.sync()?.setPaused(p) ?? motionMod.load().then((i) => (!destroyed ? i?.setPaused(p) : null)),
    scrubTo: (ms) => motionMod.sync()?.scrubTo(ms) ?? null,
    stepFrames: (n) => motionMod.sync()?.stepFrames(n) ?? null,
    pickElement: (targetEl) =>
      motionMod.sync()?.pickElement(targetEl) ??
      motionMod.load().then((i) => (!destroyed ? i?.pickElement(targetEl) : null)),
    setPicking: (picking) => motionMod.get()?.setPicking?.(Boolean(picking)),
    getActiveFrameForElement: (elTarget) => motionMod.get()?.getActiveFrameForElement(elTarget) || null,
    isOpen: () => Boolean(motionMod.get()?.isOpen()),
    refresh() {
      if (motionMod.get()?.isOpen()) motionMod.get().refresh();
    },
    destroy() {
      motionMod.get()?.destroy();
      motionMod.clear();
    },
  };
  store.subscribe((nextSt, changed) => {
    if (!Array.isArray(changed) || changed.includes("mode")) {
      motionStudio.setPicking(nextSt.mode === "motion-pick");
    }
  });
  async function waitTwoFrames() {
    if (typeof requestAnimationFrame !== "function") return;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }

  async function submitSketchAsAnnotation(sketch) {
    const redactions = Array.isArray(sketch.redactions) ? sketch.redactions : [];
    const stepNotes = Array.isArray(sketch.stepNotes) ? sketch.stepNotes : [];
    const redactionCount = Number.isFinite(sketch.redactionCount) ? sketch.redactionCount : redactions.length;
    const shotsEnabled = store.getState().settings.screenshot !== false;
    const sketchOverlay = sketch.dataUrl || sketch.fallbackDataUrl || null;
    const sketchFallback = sketch.fallbackDataUrl || sketch.dataUrl || null;

    const isClientBridge = bridge && bridge.mode === "client";
    let compositedShot = null;
    if (shotsEnabled) {
      await waitTwoFrames();
      const drawCapOpts = getCaptureOptions({ redactions, ignoreBackoff: true });
      compositedShot = await captureViewportWithSketch(sketch.dataUrl, drawCapOpts).catch(() => null);
      if ((!compositedShot || !compositedShot.dataUrl) && !isClientBridge) {
        await new Promise((resolve) => setTimeout(resolve, 180));
        compositedShot = await captureViewportWithSketch(sketch.dataUrl, drawCapOpts).catch(() => null);
      }
    }

    const finalShot = compositedShot && compositedShot.dataUrl
      ? compositedShot.dataUrl
      : shotsEnabled && isClientBridge
        ? null
        : shotsEnabled
          ? sketchFallback
          : null;

    await addPinFromDraft({
      kind: "draw",
      tag: "canvas",
      label: t("drawTool", "Draw"),
      selector: "canvas:drawing",
      component: "canvas",
      comment: sketch.comment || "",
      stepNotes,
      redactionCount,
      changes: [],
      edits: {},
      screenshot: finalShot,
      attachment: finalShot,
      sketchOverlay: finalShot ? null : sketchOverlay,
      sketchFallback: finalShot ? null : sketchFallback,
      thumb: compositedShot?.thumbUrl || null,
      silentToast: true,
      relX: 0.92,
      relY: 0.14,
      pageX: Math.round((sketch.width || window.innerWidth) * 0.92),
      pageY: Math.round((sketch.height || window.innerHeight) * 0.14),
    });
  }

  // Lazy Draw Studio ("draw" chunk)
  const drawMod = lazyMod("draw", "ui/draw-studio.js", (m) =>
    m.createDrawStudio(root, {
      store,
      t,
      actions,
      apiBase: cfg.apiBase || "",
      onSend: async (sketch) => {
        try {
          const itemsCopy = Array.isArray(sketch.items) ? sketch.items.slice() : [];
          const stepNotesCopy = Array.isArray(sketch.stepNotes) ? sketch.stepNotes.slice() : [];
          const redactionCount = Number.isFinite(sketch.redactionCount) ? sketch.redactionCount : 0;
          drawMod.get()?.getDocument().clear();
          actions.exitMode();
          await submitSketchAsAnnotation(sketch);
          toasts.show(t("sketchSent", "Sketch sent to agent"));
          void bridge
            .send("drawings.save", {
              pageUrl: cfg.pageUrl || window.location.href,
              viewport: captureViewport(),
              items: itemsCopy,
              stepNotes: stepNotesCopy,
              redactionCount,
              image: sketch.fallbackDataUrl || sketch.dataUrl,
            })
            .catch(() => {});
        } catch (error) {
          toasts.show(`${t("saveFailed", "Failed to save: ")}${String(error?.message ?? error).slice(0, 80)}`);
        }
      },
      onClose: () => actions.exitMode(),
    })
  );

  const openDrawAsync = () => {
    void drawMod.load().then((inst) => {
      if (destroyed) return;
      if (!inst) {
        if (store.getState().mode === "draw") store.setState({ mode: "idle" });
      } else if (store.getState().mode === "draw" && !store.getState().minimized) {
        inst.open();
      }
    });
  };

  const unsubDrawLazy = store.subscribe((st, changed) => {
    if (drawMod.get()) return;
    if ((changed.includes("mode") || changed.includes("minimized")) && st.mode === "draw" && !st.minimized) {
      openDrawAsync();
    }
  });

  const drawStudio = {
    open() {
      const cur = drawMod.get();
      if (cur) return cur.open();
      openDrawAsync();
    },
    close: () => drawMod.get()?.close(),
    isTyping: () => Boolean(drawMod.get()?.isTyping()),
    getDocument: () => drawMod.get()?.getDocument() || null,
    getRenderStats: () => drawMod.get()?.getRenderStats?.() || null,
    animateDrawDockTo: (target) => drawMod.get()?.animateDrawDockTo(target),
    setTool(tool) {
      const cur = drawMod.get();
      if (cur) return cur.setTool(tool);
      void drawMod.load().then((inst) => {
        if (inst && !destroyed) inst.setTool(tool);
      });
    },
    destroy() {
      unsubDrawLazy();
      drawMod.get()?.destroy();
      drawMod.clear();
    },
  };

  // Lazy Interactive Tour ("tour" chunk)
  let tourPendingOp = null;
  const tourMod = lazyMod("tour", "ui/tour.js", (m) =>
    m.createTour(root, {
      t,
      actions,
      onFinish: () => {
        store.setState({ tourOpen: false });
        persistSettings({ tourSeen: true });
      },
    })
  );

  const runTourOp = (op) => {
    const ready = tourMod.sync();
    if (ready) {
      if (op.type === "seek") ready.seek(op.idx, op.frame);
      else ready.open(op.idx);
      return;
    }
    tourPendingOp = op;
    void tourMod.load().then((inst) => {
      const cur = tourPendingOp;
      tourPendingOp = null;
      if (destroyed || !cur) return;
      if (!inst) {
        store.setState({ tourOpen: false });
      } else if (cur.type === "seek") {
        inst.seek(cur.idx, cur.frame);
      } else {
        inst.open(cur.idx);
      }
    });
  };

  const tour = {
    open: (startIdx = 0) => runTourOp({ type: "open", idx: startIdx }),
    close() {
      const hadPending = tourPendingOp !== null;
      tourPendingOp = null;
      if (tourMod.get()) tourMod.get().close();
      else if (hadPending) store.setState({ tourOpen: false });
    },
    seek: (idx, frame) => runTourOp({ type: "seek", idx, frame }),
    refresh: () => tourMod.get()?.refresh(),
    setChapter: (idx, opts) => tourMod.get()?.setChapter(idx, opts),
    isOpen: () => Boolean(tourMod.get()?.isOpen() || tourPendingOp !== null),
  };

  function shouldTrackHover(state) {
    return (
      !dock.isDragging() &&
      !isOverlaySuspended(state) &&
      !state.reproRecording &&
      !composer.isOpen() &&
      !styleInspector.isOpen() &&
      !visualDiff.isOpen() &&
      state.mode !== "draw" &&
      (state.mode === "comment" ||
        state.mode === "repro-pick" ||
        state.mode === "reference-snap" ||
        state.mode === "motion-pick" ||
        state.mode === "adjust" ||
        state.mode === "group" ||
        state.rulerOn)
    );
  }

  function updateHover() {
    const state = store.getState();
    if (!shouldTrackHover(state)) return;

    const target = pickPointAt(lastPointer.x, lastPointer.y);
    lastHoverEl = target;
    if (!target) {
      reticle.hide();
      return;
    }
    reticle.showHover(target, {
      mode: state.mode,
      rulerOn: state.rulerOn,
      measureRef: state.altMeasure ? lockedRefEl || target.parentElement : null,
    });
  }

  function onMouseMove(ev) {
    if (dock.isDragging()) return;
    lastPointer.x = ev.clientX;
    lastPointer.y = ev.clientY;
    if (!shouldTrackHover(store.getState())) return;
    hoverScheduler.schedule();
  }

  function onClickCapture(ev) {
    const state = store.getState();
    if (isOverlaySuspended(state) || state.mode === "draw" || visualDiff.isOpen()) return;
    if (isOverlayNode(ev.target)) return;

    if (state.viewportMenuOpen || state.moreMenuOpen) {
      store.setState({ viewportMenuOpen: false, moreMenuOpen: false });
    }

    if (state.mode === "reference-snap") {
      ev.preventDefault();
      ev.stopPropagation();
      const target = pickPointAt(ev.clientX, ev.clientY);
      if (!target) return;
      reticle.hide();
      referenceOverlay.alignToElement(target, cssPath(target), "match-width");
      store.setState({ mode: "idle" });
    } else if (state.mode === "motion-pick") {
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation?.();
      const target = pickPointAt(ev.clientX, ev.clientY);
      if (!target) return;
      reticle.hide();
      store.setState({ mode: "idle" });
      if (!motionStudio.isOpen()) motionStudio.open();
      Promise.resolve(motionStudio.pickElement(target)).then((res) => {
        if (destroyed || !res) return;
        const focusEl = res.target && res.target.isConnected ? res.target : target;
        if (focusEl && focusEl.isConnected) reticle.pulseElement(focusEl);
        if (res.matched && res.track) {
          toasts.show(t("motionPickedTrackToast", { name: res.track.name, pct: res.track.progressPct }));
        } else {
          toasts.show(t("motionPickedNoAnimToast", { label: res.label || quickLabel(target) || "element" }));
        }
      });
    } else if (state.mode === "repro-pick") {
      ev.preventDefault();
      ev.stopPropagation();
      const target = pickPointAt(ev.clientX, ev.clientY);
      if (!target) return;
      const repro = state.pendingRepro;
      store.setState({ mode: "idle", pendingRepro: null });
      lockedRefEl = target;
      composer.open({
        target,
        clickPoint: { x: ev.clientX, y: ev.clientY },
        repro,
        reference: referenceOverlay.getAnnotationMetaForElement(target),
      });
    } else if (state.mode === "comment") {
      ev.preventDefault();
      ev.stopPropagation();
      const target = pickPointAt(ev.clientX, ev.clientY);
      if (!target) return;
      lockedRefEl = target;
      snapshotClickErrors();
      composer.open({
        target,
        clickPoint: { x: ev.clientX, y: ev.clientY },
        reference: referenceOverlay.getAnnotationMetaForElement(target),
      });
    } else if (state.mode === "adjust") {
      ev.preventDefault();
      ev.stopPropagation();
      const target = pickPointAt(ev.clientX, ev.clientY);
      if (!target) return;
      lockedRefEl = target;
      snapshotClickErrors();
      primePreEditBaseline(target);
      styleInspector.open(target);
    } else if (state.mode === "group") {
      ev.preventDefault();
      ev.stopPropagation();
      const target = pickPointAt(ev.clientX, ev.clientY);
      if (!target) return;
      const cur = state.groupSelection || [];
      const exists = cur.includes(target);
      const next = exists ? cur.filter((x) => x !== target) : [...cur, target];
      store.setState({ groupSelection: next });
      reticle.renderGroupSelection(next);
    }
  }

  function onKeyDown(ev) {
    if (drawStudio.isTyping() || visualDiff.isOpen()) return;
    const state = store.getState();
    if (ev.key === "Alt") {
      if (!state.altMeasure) {
        store.setState({ altMeasure: true });
        if (lastHoverEl) updateHover();
      }
      return;
    }

    if (ev.key === "Escape") {
      if (state.reproRecording) {
        ev.preventDefault();
        void actions.cancelReproRecording();
        return;
      }
      if (tour.isOpen()) {
        tour.close();
        return;
      }
      if (
        composer.isOpen() ||
        styleInspector.isOpen() ||
        pinInspector.isOpen() ||
        visualDiff.isOpen() ||
        state.mode !== "idle" ||
        state.rulerOn ||
        state.viewportMenuOpen ||
        state.moreMenuOpen
      ) {
        ev.preventDefault();
        actions.exitMode();
      } else if (state.motionOpen) {
        ev.preventDefault();
        motionStudio.close();
      } else if (state.referenceOpen) {
        ev.preventDefault();
        store.setState({ referenceOpen: false });
      } else if (state.ledgerOpen) {
        store.setState({ ledgerOpen: false });
      }
      return;
    }

    if (isEditableEventTarget(ev)) return;
    if (state.minimized || tour.isOpen()) return;
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;

    const hk = state.settings.hotkeys;
    const reproKey = hk.repro || "b";
    if (hotkeyMatches(ev, `shift+${reproKey}`)) {
      ev.preventDefault();
      if (!state.reproRecording) {
        void actions.captureInstantReplay();
      }
    } else if (hotkeyMatches(ev, reproKey)) {
      ev.preventDefault();
      if (state.reproRecording) {
        void actions.stopReproRecording();
      } else {
        void actions.startReproRecording();
      }
    } else if (hotkeyMatches(ev, hk.reference || "o")) {
      ev.preventDefault();
      actions.toggleReferenceOverlay();
    } else if (hotkeyMatches(ev, hk.motion || "m")) {
      ev.preventDefault();
      actions.toggleMotionInspector();
    } else if (hotkeyMatches(ev, hk.states || "s")) {
      ev.preventDefault();
      actions.toggleEnvMenu();
    } else if (hotkeyMatches(ev, hk.comment)) {
      ev.preventDefault();
      actions.toggleMode("comment");
    } else if (hotkeyMatches(ev, hk.adjust)) {
      ev.preventDefault();
      actions.toggleMode("adjust");
    } else if (hotkeyMatches(ev, hk.draw)) {
      ev.preventDefault();
      actions.toggleMode("draw");
    } else if (hotkeyMatches(ev, hk.group)) {
      ev.preventDefault();
      actions.toggleMode("group");
    } else if (hotkeyMatches(ev, hk.ruler)) {
      ev.preventDefault();
      actions.toggleRuler();
    } else if (hotkeyMatches(ev, hk.audit)) {
      ev.preventDefault();
      actions.toggleMode("audit");
    } else if (hotkeyMatches(ev, hk.ledger)) {
      ev.preventDefault();
      actions.toggleLedger();
    } else if (hotkeyMatches(ev, hk.hidePins)) {
      ev.preventDefault();
      actions.togglePinsHidden();
    }
  }

  function onKeyUp(ev) {
    if (ev.key === "Alt" && store.getState().altMeasure) {
      store.setState({ altMeasure: false });
      if (lastHoverEl) updateHover();
    }
  }

  function refreshAllUi() {
    dock.render();
    pinsLayer.render();
    pinLedger.render();
    auditDrawer.render();
    pinInspector.refresh();
    visualDiff.refresh();
    referenceOverlay.refresh();
    motionStudio.refresh();
    tour.refresh();
  }
  onLocaleRegistered = refreshAllUi;

  function applyExternalSettings(rawSettings) {
    if (!rawSettings || typeof rawSettings !== "object") return false;
    const prevState = store.getState();
    const prevSettings = prevState.settings;
    const prevLang = t.getLang();
    const candidate = normalizeSettingsPatch(prevSettings, rawSettings);
    const nextLang = resolveUiLanguage(candidate.lang, navigator.language);
    const langChanged = nextLang !== prevLang;
    const settingsChanged = !settingsEqual(prevSettings, candidate);
    const hideChanged =
      typeof rawSettings.hideToolbar === "boolean" &&
      rawSettings.hideToolbar !== prevSettings.hideToolbar;
    if (!langChanged && !settingsChanged && !hideChanged) return false;
    if (langChanged) {
      t.setLang(nextLang);
      if (!t.hasLocale(nextLang)) {
        void chunkLoader.loadLocale(nextLang);
      }
    }
    store.updateSettings(rawSettings);
    if (hideChanged) {
      store.setState({ minimized: Boolean(rawSettings.hideToolbar) });
    }
    syncTheme();
    if (langChanged) refreshAllUi();
    return true;
  }

  let syncInFlight = false;
  async function syncStateFromBridge({ hydratePins = false } = {}) {
    if (syncInFlight) return null;
    syncInFlight = true;
    try {
      const res = await bridge.send("state.get", { pageUrl: cfg.pageUrl || window.location.href });
      if (!res || typeof res !== "object") return res;
      const incoming =
        res.settings && typeof res.settings === "object"
          ? { ...res.settings }
          : typeof res.lang === "string"
            ? { lang: res.lang }
            : null;
      if (incoming) {
        if (typeof res.lang === "string" && incoming.lang === undefined) {
          incoming.lang = res.lang;
        }
        applyExternalSettings(incoming);
      }
      if (hydratePins) {
        const existing = Array.isArray(res.annotations) ? res.annotations : [];
        if (existing.length) {
          let maxIdx = 0;
          const hydrated = existing.map((a, i) => {
            const index = Number.isFinite(a.index) ? a.index : i + 1;
            const hid = a.id || `pin_init_${i + 1}`;
            maxIdx = Math.max(maxIdx, index);
            syncedPinIds.add(hid);
            return { ...a, id: hid, index };
          });
          pinSeq = maxIdx + 1;
          store.setState({ pins: hydrated });
        }
      }
      return res;
    } finally {
      syncInFlight = false;
      revealRoot();
    }
  }

  function onWindowMessage(ev) {
    const data = ev.data;
    if (!data || data.source !== "dsh-redline") return;
    if (data.type === "locate" && typeof data.selector === "string") {
      const target = locate(data.selector);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        reticle.pulseElement(target);
      }
    } else if (data.type === "settings.sync" && data.settings && typeof data.settings === "object") {
      applyExternalSettings(data.settings);
    } else if (data.type === "pins.cleared") {
      const cleared = removePinsAndCleanup(Array.isArray(data.ids) ? data.ids : [], { all: data.all === true });
      if (cleared.length > 0 && data.reason === "delivered") {
        toasts.show(t("deliveredToast", "Annotations delivered to the agent with your message"));
      }
    } else if (data.type === "pins.sync") {
      void pollDelivered();
    }
  }

  const onWindowFocus = () => {
    void syncStateFromBridge();
  };
  const onVisibilityChange = () => {
    if (!document.hidden) void syncStateFromBridge();
  };

  const boundIframeDocs = new Map();
  function detachIframePickListeners() {
    for (const [fDoc, h] of boundIframeDocs) {
      try {
        fDoc.removeEventListener("mousemove", h.move);
        fDoc.removeEventListener("click", h.click, true);
      } catch {}
    }
    boundIframeDocs.clear();
  }
  const IFRAME_PICK_KEYS = new Set(["mode", "minimized", "tourOpen", "reproRecording", "rulerOn", "activeDiffId"]);
  function syncIframePickListeners(state, changed) {
    if (Array.isArray(changed) && !changed.some((k) => IFRAME_PICK_KEYS.has(k))) return;
    instantReplay.setMutationsActive(!state.minimized && !state.reproRecording);
    if (!shouldTrackHover(state)) {
      if (boundIframeDocs.size) detachIframePickListeners();
      return;
    }
    const frames = document.querySelectorAll("iframe");
    for (const frame of frames) {
      if (isOverlayNode(frame)) continue;
      const fDoc = getSameOriginFrameDocument(frame);
      if (!fDoc || boundIframeDocs.has(fDoc)) continue;
      const translate = (ev) => {
        const fr = frame.getBoundingClientRect();
        return {
          clientX: ev.clientX + fr.left + (frame.clientLeft || 0),
          clientY: ev.clientY + fr.top + (frame.clientTop || 0),
        };
      };
      const move = (ev) => {
        if (dock.isDragging()) return;
        const pt = translate(ev);
        lastPointer.x = pt.clientX;
        lastPointer.y = pt.clientY;
        if (shouldTrackHover(store.getState())) hoverScheduler.schedule();
      };
      const click = (ev) => {
        const pt = translate(ev);
        onClickCapture({
          target: ev.target,
          clientX: pt.clientX,
          clientY: pt.clientY,
          preventDefault: () => ev.preventDefault(),
          stopPropagation: () => ev.stopPropagation(),
        });
      };
      try {
        fDoc.addEventListener("mousemove", move, { passive: true });
        fDoc.addEventListener("click", click, true);
        boundIframeDocs.set(fDoc, { move, click });
      } catch {}
    }
  }
  const unsubIframePick = store.subscribe(syncIframePickListeners);

  window.addEventListener("mousemove", onMouseMove, { passive: true });
  document.addEventListener("click", onClickCapture, true);
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("keyup", onKeyUp, true);
  window.addEventListener("message", onWindowMessage);
  window.addEventListener("focus", onWindowFocus);
  document.addEventListener("visibilitychange", onVisibilityChange);

  let deliveredPollTimer = null;
  function stopDeliveredPoll() {
    if (deliveredPollTimer === null) return;
    clearInterval(deliveredPollTimer);
    deliveredPollTimer = null;
  }
  function ensureDeliveredPoll() {
    if (deliveredPollTimer !== null) return;
    deliveredPollTimer = setInterval(() => {
      void pollDelivered();
    }, 2500);
  }
  async function pollDelivered() {
    const pins = store.getState().pins;
    if (pins.length === 0) {
      stopDeliveredPoll();
      return;
    }
    const startEpoch = syncEpoch;
    const res = await bridge.send("state.get", { pageUrl: cfg.pageUrl || window.location.href });
    if (!res || typeof res !== "object") return;
    const delivered = new Set(Array.isArray(res.deliveredIds) ? res.deliveredIds : []);
    const pending = new Set(Array.isArray(res.pendingIds) ? res.pendingIds : []);
    const canTrustPending = startEpoch === syncEpoch;
    const goneIds = [];
    let deliveredCount = 0;
    for (const pin of store.getState().pins) {
      if (pin.resolved === true) continue;
      if (delivered.has(pin.id)) {
        goneIds.push(pin.id);
        deliveredCount += 1;
        continue;
      }
      if (!canTrustPending || inFlightPinIds.has(pin.id) || !syncedPinIds.has(pin.id) || pending.has(pin.id)) continue;
      goneIds.push(pin.id);
    }
    if (!goneIds.length) return;
    const removed = removePinsAndCleanup(goneIds);
    if (removed.length > 0 && deliveredCount > 0) {
      toasts.show(t("deliveredToast", "Annotations delivered to the agent with your message"));
    }
  }

  async function hydrateBaselinesOnBoot() {
    try {
      const saved = await baselineStore.listForPage(currentPageKey);
      if (!saved.length) return;
      store.setBaselines(saved);
      if (baselineSavedInSession || store.getState().minimized) return;
      const firstMatch = saved.find((b) => b.selector && locate(b.selector));
      if (!firstMatch) return;
      toasts.show(t("baselinesReadyToast", "{n} baseline snapshot(s) ready to compare", { n: saved.length }), {
        actionLabel: t("diffCompare", "Compare"),
        action: () => actions.openVisualDiff(firstMatch.id),
        timeout: 6500,
      });
    } catch {
    }
  }

  const IDLE_WARM_CHUNKS = ["pins"];
  let idleWarmTimer = null;
  let idleWarmHandle = null;
  let idleWarmAbort = null;

  function cancelIdleChunkWarm() {
    if (idleWarmAbort) {
      idleWarmAbort.aborted = true;
      idleWarmAbort = null;
    }
    if (idleWarmTimer !== null) {
      clearTimeout(idleWarmTimer);
      idleWarmTimer = null;
    }
    if (idleWarmHandle !== null && typeof cancelIdleCallback === "function") {
      try {
        cancelIdleCallback(idleWarmHandle);
      } catch {
      }
      idleWarmHandle = null;
    }
  }

  function scheduleIdleChunkWarm() {
    cancelIdleChunkWarm();
    const signal = { aborted: false };
    idleWarmAbort = signal;
    const canWarm = () =>
      !destroyed && !signal.aborted && !store.getState().minimized && (typeof document === "undefined" || !document.hidden);
    idleWarmTimer = setTimeout(() => {
      idleWarmTimer = null;
      if (!canWarm()) return;
      const runWarm = () => {
        idleWarmHandle = null;
        if (canWarm()) void chunkLoader.prefetch(IDLE_WARM_CHUNKS, { batchSize: 1, idle: true, signal });
      };
      if (typeof requestIdleCallback === "function") {
        idleWarmHandle = requestIdleCallback(runWarm, { timeout: 1500 });
      } else {
        runWarm();
      }
    }, 1200);
  }

  void hydrateBaselinesOnBoot();
  void referenceOverlay.hydrate();

  void syncStateFromBridge({ hydratePins: true }).then((res) => {
    if (!res || typeof res !== "object") return;
    if (Array.isArray(res.annotations) && res.annotations.length > 0) {
      ensureDeliveredPoll();
    }
  });
  scheduleIdleChunkWarm();
  const api = {
    store,
    actions,
    chunkLoader,
    drawStudio,
    tour,
    visualDiff,
    reproRecorder,
    referenceOverlay,
    motionStudio,
    pageEnv,
    errorMonitor,
    instantReplay,
    captureInstantReplay: (opts) => actions.captureInstantReplay(opts),
    getRecentErrors: () => errorMonitor.getRecentErrors(),
    applySettings: applyExternalSettings,
    syncSettings: () => syncStateFromBridge(),
    openTour: (chapterIdx = 0) => {
      store.setState({ tourOpen: true });
      tour.open(chapterIdx);
    },
    destroy() {
      destroyed = true;
      unsubChunkStyles();
      chunkStyleEls.clear();
      cancelIdleChunkWarm();
      if (reflowScanRaf) {
        cancelAnimationFrame(reflowScanRaf);
        reflowScanRaf = 0;
      }
      errorMonitor.destroy();
      instantReplay.destroy();
      pageEnv.destroy();
      reproRecorder.destroy();
      referenceOverlay.destroy();
      motionStudio.destroy();
      stopDeliveredPoll();
      revealRoot();
      unsubIframePick();
      detachIframePickListeners();
      window.removeEventListener("mousemove", onMouseMove);
      hoverScheduler.cancel();
      document.removeEventListener("click", onClickCapture, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("message", onWindowMessage);
      window.removeEventListener("focus", onWindowFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      releasePinShots(store.getState().pins);
      releaseReproMedia(store.getState().pins);
      releaseReproMedia(store.getState().pendingRepro);
      baselineStore.dispose();
      disposeCssomIndex(document);
      applyViewportWidth(null);
      dock.destroy();
      pinsLayer.destroy();
      pinLedger.destroy();
      auditDrawer.destroy();
      drawStudio.destroy();
      visualDiff.destroy();
      reticle.destroy();
      tour.close();
      toasts.destroy();
      composer.close();
      pinInspector.close();
      styleInspector.close(true);
      pinEffects.clear();
      host.remove();
      window.__LR_LOADED__ = false;
    },
  };

  window.__LR_OVERLAY__ = api;
  return api;
}
