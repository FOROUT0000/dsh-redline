import { el, clear, svgIcon } from "./dom-builder.js";
import { formatHotkey } from "../core/hotkeys.js";
import { createMagneticDockController } from "./magnetic-dock.js";
import { createFrameScheduler } from "../core/raf.js";
import {
  resolveDockLayout,
  nextCompactTier,
  resolveEffectiveViewportWidth,
  getOverflowActivity,
  computeAnchoredPopoverPosition,
} from "../core/dock-layout.js";
import { REPRO_DURATION_PRESETS, supportsTabVideoCapture } from "../core/repro-meta.js";
import { ZOOM_PRESETS, VISION_LABELS, isEnvSimActive, formatSimStateSummary } from "../core/state-simulator-meta.js";
import { formatPlaybackRate } from "../core/animation-meta.js";

const MODE_RIBBON = {
  "repro-pick": ["modeReproPick", "Attach Repro", "hintReproPick", "Click any element to attach the captured micro-repro · Esc cancels"],
  "reference-snap": ["modeRefSnap", "Align Mockup", "hintRefSnap", "Click any element to align the reference overlay over it · Esc cancels"],
  "motion-pick": ["modeMotionPick", "Pick Animation", "hintMotionPick", "Animations frozen · Click an element to inspect & scrub its frame · Esc cancels"],
  comment: ["modeComment", "Comment", "hintComment", "Click any element to drop a pin · Hold Alt to measure"],
  adjust: ["modeAdjust", "Style Workbench", "hintAdjust", "Click an element to inspect Box Model, Tokens & CSS"],
  draw: ["modeDraw", "Draw Studio", "hintDraw", "Sketch callouts · Hold Shift for 15° snap · Esc to exit"],
  audit: ["modeAudit", "A11y Audit", "hintAudit", "Review contrast, alt text, tap targets & overflow"],
};

const DOCK_KEYS = new Set(
  "mode,rulerOn,pinsHidden,minimized,ledgerOpen,viewportWidth,viewportMenuOpen,moreMenuOpen,groupSelection,pins,baselines,activeDiffId,reproRecording,reproElapsedMs,reproDurationMs,reproCounts,replayBuffer,referenceOpen,referenceActive,referenceLocked,motionOpen,motionState,envSim,envSchemeRules,envReflow,settings".split(",")
);

const setVis = (n, s) => { if (n) n.style.display = s ? "" : "none"; };
const setTxt = (n, v) => { if (n && n.textContent !== v) n.textContent = v; };
const setBtn = (b, a, p = false) => {
  if (!b) return;
  b.classList.toggle("is-active", Boolean(a));
  b.classList.toggle("is-passive", Boolean(!a && p));
  b.setAttribute("aria-pressed", String(Boolean(a || p)));
};
const syncMap = (m, v) => {
  for (const [k, b] of m) {
    const a = k === v;
    b.classList.toggle("is-active", a);
    b.setAttribute("aria-pressed", String(a));
  }
};
const mkDot = (c = "") => el("span", { class: `rl-tool-dot${c}`, "aria-hidden": "true", style: { display: "none" } });
const themeIconOf = (th) => (th === "light" ? "themeLight" : th === "hc" ? "themeHc" : "themeDark");

export function createDock(root, { store, t, actions }) {
  const wrap = el("div", { class: "rl-dock-wrap" });
  const inner = el("div", { class: "rl-dock-inner" });
  const ribbonSlot = el("div", { class: "rl-ribbon-slot" });
  const dockEl = el("div", { class: "rl-dock", role: "toolbar", "aria-label": t("toolbarAria", "Redline Atelier Toolbar") });
  inner.append(ribbonSlot, dockEl);
  wrap.appendChild(inner);
  root.appendChild(wrap);

  const puckCount = el("span", { class: "rl-count", style: { display: "none" } });
  const puck = el("button", { class: "rl-puck", type: "button", style: { display: "none" }, onClick: () => actions.setMinimized(false) }, [
    el("span", { class: "rl-brand-mark" }, [svgIcon("brand", 13)]),
    el("span", { text: "Redline" }),
    puckCount,
  ]);
  root.appendChild(puck);

  let vpMenu = null, vpR = null, lastVpSk = "", vpBtn = null;
  let moreMenu = null, moreR = null, lastMoreSk = "", moreBtn = null;
  let hudR = null, ribR = null, dR = null, recTimerEl = null;
  let lastSk = "", lastRibKey = "", lastTier = "", lastVw = 0, destroyed = false;

  const getVw = () => typeof window === "undefined"
    ? 1280
    : resolveEffectiveViewportWidth({
        innerWidth: window.innerWidth,
        clientWidth: document.documentElement?.clientWidth,
        visualViewportWidth: window.visualViewport?.width,
        rootWidth: typeof root?.getBoundingClientRect === "function" ? root.getBoundingClientRect()?.width : null,
      });
  const closeVp = () => { lastVpSk = ""; vpR = null; vpMenu?.remove(); vpMenu = null; };
  const closeMore = () => { lastMoreSk = ""; moreR = null; moreMenu?.remove(); moreMenu = null; };
  const closeMenus = () => { closeVp(); closeMore(); };
  const posMenu = (m, p, top) => { m.style.width = `${p.width}px`; m.style.left = `${p.left}px`; m.style.top = top ? `${p.top}px` : ""; m.style.bottom = top ? "" : `${p.bottom}px`; };
  const pf = (id) => { if (!id) return {}; const f = () => actions.prefetchChunk?.(id); return { onPointerenter: f, onFocus: f }; };
  const hkLbl = (lbl, k) => `${lbl} (${formatHotkey(k)})`;
  const thName = (th) => (th === "light" ? t("themeLight", "Light") : th === "hc" ? t("themeContrast", "High contrast") : t("themeDark", "Dark"));

  const magnetic = createMagneticDockController(root, {
    wrap, inner, barEl: dockEl, defaultDock: "bottom-center", t,
    getDock: () => store.getState().settings.dock,
    setDock: (d) => actions.setDock(d),
    onDragStart: () => {
      closeMenus();
      const s = store.getState();
      if (s.viewportMenuOpen || s.moreMenuOpen) store.setState({ viewportMenuOpen: false, moreMenuOpen: false });
    },
  });
  dockEl.addEventListener("pointerdown", (ev) => {
    if (ev.target === dockEl || ev.target.closest(".rl-brand-mark")) magnetic.startDrag(ev, { immediate: false });
  });

  function syncReproHud(s) {
    if (!hudR) return;
    const dur = Math.max(3000, Number(s.reproDurationMs) || 5000);
    const elap = Math.max(0, Math.min(dur, Number(s.reproElapsedMs) || 0));
    const c = s.reproCounts || { interactions: 0, errors: 0, failedNet: 0, hasTabClip: false };
    hudR.tm.textContent = `${(elap / 1000).toFixed(1)}s / ${Math.round(dur / 1000)}s`;
    hudR.fl.style.width = `${Math.min(100, Math.round((elap / dur) * 100))}%`;
    for (const p of hudR.ps) p.b.classList.toggle("is-active", dur === p.ms);
    hudR.ac.textContent = t("reproLiveAct", "{n} act", { n: c.interactions || 0 });
    setVis(hudR.er, c.errors > 0); if (c.errors > 0) hudR.er.textContent = `· ${c.errors} err`;
    setVis(hudR.nt, c.failedNet > 0); if (c.failedNet > 0) hudR.nt.textContent = `· ${c.failedNet} net`;
    if (hudR.cb) {
      hudR.cb.classList.toggle("is-clip-on", Boolean(c.hasTabClip));
      hudR.cl.textContent = c.hasTabClip ? t("reproClipOn", "Clip ON") : t("reproAddClip", "+ Clip");
    }
    if (recTimerEl) recTimerEl.textContent = `${(elap / 1000).toFixed(1)}s`;
  }

  const clearRibbon = () => { if (ribbonSlot.childElementCount) clear(ribbonSlot); ribR = null; lastRibKey = ""; };

  function renderRibbon(s) {
    const { mode, rulerOn, groupSelection, viewportWidth, reproRecording } = s;
    if (reproRecording) {
      ribR = null;
      if (hudR?.el.isConnected) { syncReproHud(s); return; }
      clear(ribbonSlot);
      const ps = REPRO_DURATION_PRESETS.map((ms) => ({ ms, b: el("button", { class: "rl-repro-preset", type: "button", text: `${Math.round(ms / 1000)}s`, onClick: () => actions.setReproDuration(ms) }) }));
      const tm = el("span", { class: "rl-repro-timer rl-mono" }), ac = el("span");
      const er = el("span", { class: "is-danger", style: { display: "none" } }), nt = el("span", { class: "is-danger", style: { display: "none" } });
      const fl = el("div", { class: "rl-repro-progress-fill" });
      const cl = supportsTabVideoCapture() ? el("span") : null;
      const cb = cl ? el("button", { class: "rl-ribbon-action", type: "button", title: t("reproTabClipTitle", "Optionally record browser tab video clip"), onClick: () => actions.enableReproTabClip() }, [svgIcon("video", 12), cl]) : null;
      const rootEl = el("div", { class: "rl-ribbon rl-repro-hud", role: "status", "aria-live": "polite" }, [
        el("div", { class: "rl-repro-hud-row" }, [
          el("span", { class: "rl-rec-indicator" }, [el("span", { class: "rl-rec-dot" }), el("span", { text: "REC" })]),
          tm,
          el("div", { class: "rl-repro-presets", role: "group", "aria-label": t("reproDurationAria", "Clip duration") }, ps.map((p) => p.b)),
          el("span", { class: "rl-repro-live-counts rl-mono" }, [ac, er, nt]),
          cb,
          el("button", { class: "rl-ribbon-action is-primary", type: "button", onClick: () => actions.stopReproRecording() }, [svgIcon("stop", 11), el("span", { text: t("reproStopAttach", "Stop & Attach") })]),
          el("button", { class: "rl-ribbon-action", type: "button", title: t("cancel", "Cancel"), text: "Esc", onClick: () => actions.cancelReproRecording() }),
        ]),
        el("div", { class: "rl-repro-progress-track" }, [fl]),
      ]);
      hudR = { el: rootEl, tm, ps, ac, er, nt, cb, cl, fl };
      ribbonSlot.appendChild(rootEl);
      lastRibKey = "";
      syncReproHud(s);
      return;
    }

    hudR = null;
    if (s.viewportMenuOpen || s.moreMenuOpen) { if (lastRibKey || ribbonSlot.childElementCount) clearRibbon(); return; }

    let tag = "", hint = "", ek = "", et = "";
    const mr = MODE_RIBBON[mode];
    if (mr) {
      tag = t(mr[0], mr[1]); hint = t(mr[2], mr[3]);
    } else if (mode === "group") {
      tag = `${t("modeGroup", "Group")} (${groupSelection.length})`;
      hint = t("hintGroup", "Select multiple elements, then annotate them together");
      if (groupSelection.length >= 2) { ek = "group"; et = t("groupConfirm", "Comment on {n}", { n: groupSelection.length }); }
    } else if (rulerOn) {
      tag = t("ruler", "Optical Ruler"); hint = t("hintRuler", "Hover elements to inspect Margin, Padding & Flex Gaps");
    } else if (s.motionState?.isModified) {
      const ms = s.motionState, rl = formatPlaybackRate(ms.rate);
      tag = ms.paused ? t("motionRibbonFrozen", "Motion Frozen") : ms.catchNext ? t("motionRibbonCatch", "Catch Next") : `${t("motionRibbonSlow", "Slow-Mo")} ${rl}`;
      hint = ms.paused ? t("motionRibbonFrozenHint", "Paused at {rate} · Pin any glitch or press M", { rate: rl }) : ms.catchNext ? t("motionRibbonCatchHint", "Trigger a tooltip, modal or transition to auto-freeze mid-frame") : t("motionRibbonSlowHint", "Page animations running at {rate} · Press M for scrubber", { rate: rl });
      ek = "motion"; et = t("motionReset", "Resume 1×");
    } else if (isEnvSimActive(s.envSim) || viewportWidth) {
      const parts = [];
      if (viewportWidth) parts.push(`${viewportWidth}px`);
      const ss = formatSimStateSummary(s.envSim);
      if (ss) parts.push(ss);
      if (s.envReflow?.clippedCount > 0) parts.push(t("simClippedShort", "{n} clipped", { n: s.envReflow.clippedCount }));
      tag = t("simRibbonTag", "State Sim"); hint = parts.join(" · "); ek = "sim"; et = t("reset", "Reset");
    } else {
      if (lastRibKey || ribbonSlot.childElementCount) clearRibbon();
      return;
    }

    const esc = mode !== "idle" || rulerOn;
    const rk = `${tag}\0${hint}\0${ek}:${et}\0${esc ? 1 : 0}`;
    if (rk === lastRibKey && ribR?.el.isConnected) return;
    lastRibKey = rk;

    if (!ribR?.el.isConnected) {
      clear(ribbonSlot);
      const tg = el("span", { class: "rl-ribbon-tag" }), hn = el("span", { class: "rl-ribbon-hint" });
      const ex = el("button", {
        class: "rl-ribbon-action", type: "button", style: { display: "none" },
        onClick: () => (ribR?.ek === "group" ? actions.confirmGroup() : ribR?.ek === "motion" ? actions.resetMotionInspector() : ribR?.ek === "sim" ? actions.resetAllSimulations() : 0),
      });
      const eb = el("button", { class: "rl-ribbon-action", type: "button", text: "Esc", onClick: () => actions.exitMode() });
      const rootEl = el("div", { class: "rl-ribbon" }, [tg, el("span", { class: "rl-ribbon-sep", text: "·" }), hn, ex, eb]);
      ribR = { el: rootEl, tg, hn, ex, eb, ek: "" };
      ribbonSlot.appendChild(rootEl);
    }

    ribR.tg.textContent = tag; ribR.hn.textContent = hint; ribR.ek = ek;
    setVis(ribR.ex, Boolean(ek));
    if (ek) {
      ribR.ex.textContent = et;
      ribR.ex.classList.toggle("is-primary", ek === "group" || ek === "motion");
      if (ek === "motion") ribR.ex.setAttribute("data-rl-action", "motion-reset");
      else ribR.ex.removeAttribute("data-rl-action");
    }
    setVis(ribR.eb, esc);
  }

  function buildVpMenu(s, menu) {
    clear(menu);
    menu.setAttribute("aria-label", t("simStudioTitle", "States & WCAG Simulator"));
    const seg = (text, onClick, cls = "", title = "") => el("button", { class: `rl-env-seg-btn${cls ? ` ${cls}` : ""}`, type: "button", ...(title ? { title } : {}), "aria-pressed": "false", text, onClick });
    const grp = (lbl, meta, body) => el("div", { class: "rl-env-group" }, [el("div", { class: "rl-env-label-row" }, [el("span", { class: "rl-env-label", text: lbl }), meta]), body]);
    const tog = (title, sub, onClick, { mono, ...ex } = {}) => {
      const b = el("span", { class: `rl-env-switch${mono ? " rl-mono" : ""}` });
      return { btn: el("button", { class: "rl-env-toggle-row", type: "button", onClick, ...ex }, [el("div", { class: "rl-env-toggle-copy" }, [el("span", { class: "rl-env-toggle-title", text: title }), el("span", { class: "rl-env-toggle-sub rl-mono", text: sub })]), b]), b };
    };

    const rst = el("button", { class: "rl-env-reset-btn", type: "button", text: t("reset", "Reset"), style: { display: "none" }, onClick: () => actions.resetAllSimulations() });
    const sc = new Map(), zm = new Map(), vi = new Map(), vp = new Map();
    const scM = el("span", { class: "rl-env-meta", style: { display: "none" } });
    const viM = el("span", { class: "rl-env-meta", text: "SVG" });
    const vpM = el("span", { class: "rl-env-meta rl-mono", text: "100%" });
    const ts = tog(t("simTextSpacingTitle", "Text Spacing (WCAG 1.4.12)"), "1.5× line · 0.12em · 0.16em word", () => actions.updateEnvSim({ textSpacing: !store.getState().envSim?.textSpacing }), { "aria-pressed": "false" });
    const rm = tog(t("simReducedMotionTitle", "Reduced Motion"), "prefers-reduced-motion: reduce", () => actions.updateEnvSim({ reducedMotion: !store.getState().envSim?.reducedMotion }), { "aria-pressed": "false" });
    const mo = tog(t("motionTitle", "Animation Inspector"), "0.25× / 0.1× · scrubber · freeze", () => { store.setState({ viewportMenuOpen: false }); actions.openMotionInspector(); }, { mono: true, ...pf("motion") });

    const dgS = el("span", { class: "rl-env-diag-status is-ok" });
    const cl = el("div", { class: "rl-env-clipped-list", style: { display: "none" } });
    const dg = el("div", { class: "rl-env-diag", style: { display: "none" } }, [
      el("div", { class: "rl-env-diag-head" }, [
        dgS,
        el("button", { class: "rl-env-link-btn", type: "button", text: t("simOpenAudit", "A11y Audit"), ...pf("audit"), onClick: () => { store.setState({ viewportMenuOpen: false }); actions.toggleMode("audit"); } }),
      ]),
      cl,
    ]);

    const scL = t("simColorSchemeLabel", "Page Color Scheme"), zmL = t("simZoomLabel", "Zoom / Reflow"), viL = t("simVisionLabel", "Color Blindness & Vision"), vpL = t("viewportLabel", "Preview Width");
    menu.append(
      el("div", { class: "rl-env-head" }, [el("span", { class: "rl-env-title", text: t("simStudioTitle", "States & WCAG Simulator") }), rst]),
      grp(scL, scM, el("div", { class: "rl-env-seg", role: "group", "aria-label": scL }, [["auto", t("simSchemeAutoOpt", "Auto")], ["light", t("simSchemeLight", "Light")], ["dark", t("simSchemeDark", "Dark")]].map(([id, l]) => { const b = seg(l, () => actions.updateEnvSim({ colorScheme: id })); sc.set(id, b); return b; }))),
      grp(zmL, el("span", { class: "rl-env-meta rl-mono", text: "WCAG 1.4.4" }), el("div", { class: "rl-env-seg", role: "group", "aria-label": zmL }, ZOOM_PRESETS.map((z) => { const b = seg(`${Math.round(z * 100)}%`, () => actions.updateEnvSim({ zoom: z }), "rl-mono"); zm.set(z, b); return b; }))),
      el("div", { class: "rl-env-group" }, [ts.btn, rm.btn, mo.btn]),
      grp(viL, viM, el("div", { class: "rl-env-seg", role: "group", "aria-label": viL }, [["none", "Off"], ["protanopia", "Protan."], ["deuteranopia", "Deuter."], ["tritanopia", "Tritan."], ["achromatopsia", "Achrom."], ["blur", "Blur"]].map(([id, l]) => { const b = seg(l, () => actions.updateEnvSim({ vision: id }), "", VISION_LABELS[id] || l); vi.set(id, b); return b; }))),
      dg,
      grp(vpL, vpM, el("div", { class: "rl-env-vp-grid", role: "group", "aria-label": vpL }, [{ l: "100%", w: null }, ...s.settings.viewportPresets.map((w) => ({ l: `${w}`, w }))].map((p) => { const b = seg(p.l, () => actions.setViewport(p.w), "rl-mono"); vp.set(p.w, b); return b; })))
    );

    return { rst, sc, scM, zm, ts, rm, mo, vi, viM, dg, dgS, cl, ck: "", vp, vpM };
  }

  function syncVpMenu(s, r) {
    const env = s.envSim || { colorScheme: "auto", zoom: 1, textSpacing: false, reducedMotion: false };
    const rf = s.envReflow || { horizontalOverflowPx: 0, clippedCount: 0, clipped: [] };
    setVis(r.rst, Boolean(s.viewportWidth || isEnvSimActive(env)));
    syncMap(r.sc, env.colorScheme);
    const sm = env.colorScheme !== "auto" ? (s.envSchemeRules > 0 ? t("simSchemeRulesApplied", "{n} native @media rule(s) active", { n: s.envSchemeRules }) : t("simSchemeTokenApplied", "color-scheme & root theme active")) : "";
    setTxt(r.scM, sm); setVis(r.scM, Boolean(sm));
    syncMap(r.zm, env.zoom);

    const onL = t("toggleOn", "On"), offL = t("toggleOff", "Off");
    setBtn(r.ts.btn, env.textSpacing); setTxt(r.ts.b, env.textSpacing ? onL : offL);
    setBtn(r.rm.btn, env.reducedMotion); setTxt(r.rm.b, env.reducedMotion ? onL : offL);
    r.mo.btn.classList.toggle("is-active", Boolean(s.motionOpen || s.motionState?.isModified));
    setTxt(r.mo.b, s.motionState?.paused ? t("motionPausedBadge", "PAUSED") : s.motionState?.rate < 0.995 ? formatPlaybackRate(s.motionState.rate) : formatHotkey(s.settings.hotkeys.motion || "m"));

    const av = env.vision || "none";
    syncMap(r.vi, av);
    setTxt(r.viM, av !== "none" ? VISION_LABELS[av] || av : "SVG");

    const showDg = Boolean(env.zoom > 1 || env.textSpacing || s.viewportWidth);
    setVis(r.dg, showDg);
    if (showDg) {
      const w = rf.clippedCount > 0 || rf.horizontalOverflowPx > 0;
      r.dgS.classList.toggle("is-warn", w); r.dgS.classList.toggle("is-ok", !w);
      setTxt(r.dgS, w ? t("simReflowIssues", "{c} clipped · {x}px horiz. overflow", { c: rf.clippedCount, x: rf.horizontalOverflowPx }) : t("simReflowClean", "Clean reflow · 0 clipped"));
      const top = Array.isArray(rf.clipped) ? rf.clipped.slice(0, 3) : [];
      const ck = top.map((i) => `${i.selector}|${i.label}|${i.overflowX}|${i.overflowY}`).join("\0");
      if (ck !== r.ck) {
        r.ck = ck; clear(r.cl); setVis(r.cl, top.length > 0);
        for (const it of top) {
          r.cl.appendChild(el("button", {
            class: "rl-env-clipped-item", type: "button", title: it.selector,
            onMouseenter: () => it.element && actions.highlightElement(it.element),
            onMouseleave: () => actions.clearHighlight(),
            onClick: () => { store.setState({ viewportMenuOpen: false }); if (it.element) { it.element.scrollIntoView({ behavior: "smooth", block: "center" }); actions.pulseElement(it.element); actions.openStyleWorkbench(it.element); } },
          }, [el("span", { class: "rl-env-clipped-lbl rl-mono", text: it.label }), el("span", { class: "rl-env-clipped-ov rl-mono", text: it.overflowY > 0 ? `+${it.overflowY}px Y` : `+${it.overflowX}px X` })]));
        }
      }
    }
    syncMap(r.vp, s.viewportWidth);
    setTxt(r.vpM, s.viewportWidth ? `${s.viewportWidth}px` : "100%");
  }

  function renderVpMenu(s) {
    if (!s.viewportMenuOpen || !vpBtn || magnetic.isDragging()) { closeVp(); return; }
    const top = s.settings.dock.startsWith("top"), vw = getVw(), dr = dockEl.getBoundingClientRect(), useDock = vw <= 540 && dr.width > 0;
    const pos = computeAnchoredPopoverPosition({ anchorRect: useDock ? dr : vpBtn.getBoundingClientRect(), menuWidth: useDock ? Math.min(360, Math.max(300, Math.round(dr.width))) : 324, viewportWidth: vw, viewportHeight: window.innerHeight || 800, isTop: top });
    const sk = `${t.getLang?.() || ""}|${(s.settings.viewportPresets || []).join(",")}`;
    const reuse = Boolean(vpMenu?.isConnected);
    const menu = reuse ? vpMenu : el("div", { class: "rl-vp-menu is-env-studio", role: "dialog", "aria-label": t("simStudioTitle", "States & WCAG Simulator") });
    if (!reuse || !vpR || sk !== lastVpSk) {
      const prev = reuse ? menu.scrollTop : 0;
      vpR = buildVpMenu(s, menu);
      lastVpSk = sk;
      if (reuse) menu.scrollTop = prev;
    }
    syncVpMenu(s, vpR);
    posMenu(menu, pos, top);
    if (!reuse) { vpMenu = menu; root.appendChild(menu); }
  }

  function buildMoreMenu(s, menu) {
    clear(menu);
    const hk = s.settings.hotkeys;
    menu.setAttribute("aria-label", t("dockMoreToolsTitle", "More Tools"));
    const tile = (icon, label, sub, onClick, { prefetch, keepOpen } = {}) => {
      const ico = el("span", { class: "rl-more-tile-ico" }, [svgIcon(icon, 15)]);
      const subEl = el("span", { class: "rl-more-tile-sub rl-mono", text: sub || "", style: { display: sub ? "" : "none" } });
      const bEl = el("span", { class: "rl-more-tile-badge rl-mono", style: { display: "none" } });
      const btn = el("button", { class: "rl-more-tile", type: "button", "aria-pressed": "false", ...pf(prefetch), onClick: () => { if (!keepOpen) store.setState({ moreMenuOpen: false }); onClick(); } }, [ico, el("span", { class: "rl-more-tile-copy" }, [el("span", { class: "rl-more-tile-label", text: label }), subEl]), bEl]);
      return { btn, ico, icon, subEl, bEl };
    };
    const ts = {
      g: tile("group", t("modeGroup", "Group"), formatHotkey(hk.group), () => actions.toggleMode("group")),
      r: tile("ruler", t("ruler", "Ruler"), formatHotkey(hk.ruler), () => actions.toggleRuler()),
      a: tile("audit", t("modeAudit", "A11y Audit"), formatHotkey(hk.audit), () => actions.toggleMode("audit"), { prefetch: "audit" }),
      rf: tile("layers", t("refTitle", "Reference"), formatHotkey(hk.reference || "o"), () => actions.toggleReferenceOverlay(), { prefetch: "reference" }),
      m: tile("motion", t("motionShort", "Slow-Mo"), formatHotkey(hk.motion || "m"), () => actions.toggleMotionInspector(), { prefetch: "motion" }),
      df: tile("compare", t("diffShort", "Diff"), "", () => actions.toggleVisualDiff(), { prefetch: "diff" }),
      th: tile(themeIconOf(s.settings.theme), t("theme", "Theme"), thName(s.settings.theme), () => actions.cycleTheme(), { keepOpen: true }),
      e: tile(s.pinsHidden ? "eyeOff" : "eye", t("eyeTitle", "Show/hide pins"), formatHotkey(hk.hidePins), () => actions.togglePinsHidden()),
    };
    menu.append(
      el("div", { class: "rl-more-head" }, [el("span", { class: "rl-env-title", text: t("dockMoreToolsTitle", "More Tools") }), el("button", { class: "rl-icon-btn", type: "button", "aria-label": t("close", "Close"), onClick: () => store.setState({ moreMenuOpen: false }) }, [svgIcon("close", 13)])]),
      el("div", { class: "rl-more-grid" }, Object.values(ts).map((x) => x.btn))
    );
    return ts;
  }

  function syncMoreMenu(s, ts) {
    const bc = Array.isArray(s.baselines) ? s.baselines.length : 0, ms = s.motionState || {};
    const up = (x, { act = false, pas = false, icon, sub, badge = "", vis = true }) => {
      setVis(x.btn, vis); setBtn(x.btn, act, pas);
      if (icon && icon !== x.icon) { x.ico.replaceChildren(svgIcon(icon, 15)); x.icon = icon; }
      if (sub !== undefined) { setTxt(x.subEl, sub); setVis(x.subEl, Boolean(sub)); }
      setTxt(x.bEl, badge); setVis(x.bEl, Boolean(badge));
    };
    up(ts.g, { act: s.mode === "group" });
    up(ts.r, { pas: s.rulerOn });
    up(ts.a, { act: s.mode === "audit" });
    up(ts.rf, { act: s.referenceOpen || s.mode === "reference-snap", pas: !s.referenceOpen && s.referenceActive });
    up(ts.m, { act: s.motionOpen || ms.paused || s.mode === "motion-pick", pas: !s.motionOpen && ms.isModified, badge: ms.paused ? "⏸" : ms.rate > 0 && ms.rate < 0.995 ? formatPlaybackRate(ms.rate) : "" });
    up(ts.df, { vis: bc > 0, act: s.activeDiffId, badge: bc > 0 ? String(bc) : "" });
    up(ts.th, { icon: themeIconOf(s.settings.theme), sub: thName(s.settings.theme) });
    up(ts.e, { icon: s.pinsHidden ? "eyeOff" : "eye", pas: s.pinsHidden });
  }

  function renderMoreMenu(s, l) {
    if (!s.moreMenuOpen || !l?.useOverflowMenu || !moreBtn || magnetic.isDragging()) { closeMore(); return; }
    const top = s.settings.dock.startsWith("top"), dr = dockEl.getBoundingClientRect();
    const pos = computeAnchoredPopoverPosition({ anchorRect: dr.width > 0 ? dr : moreBtn.getBoundingClientRect(), menuWidth: dr.width > 0 ? Math.min(360, Math.max(296, Math.round(dr.width))) : 320, viewportWidth: getVw(), viewportHeight: window.innerHeight || 800, isTop: top });
    const sk = `${t.getLang?.() || ""}|${JSON.stringify(s.settings.hotkeys)}`;
    const reuse = Boolean(moreMenu?.isConnected);
    const menu = reuse ? moreMenu : el("div", { class: "rl-dock-more-menu", role: "dialog", "aria-label": t("dockMoreToolsTitle", "More Tools") });
    if (!reuse || !moreR || sk !== lastMoreSk) {
      const prev = reuse ? menu.scrollTop : 0;
      moreR = buildMoreMenu(s, menu);
      lastMoreSk = sk;
      if (reuse) menu.scrollTop = prev;
    }
    syncMoreMenu(s, moreR);
    posMenu(menu, pos, top);
    if (!reuse) { moreMenu = menu; root.appendChild(menu); }
  }

  const applyAttrs = (l) => { wrap.dataset.tier = dockEl.dataset.tier = l.tier; wrap.dataset.centerMobile = l.centerHorizontalDock ? "1" : "0"; wrap.dataset.compactMobile = l.compactMobile ? "1" : "0"; };
  const isOverflow = (max) => { const w = Math.ceil(Math.max(dockEl.getBoundingClientRect?.().width || 0, dockEl.scrollWidth || 0, dockEl.offsetWidth || 0)); return w > max || (dockEl.clientWidth > 0 && dockEl.scrollWidth > dockEl.clientWidth + 1); };
  const tb = (icon, title, onClick, { label = "", kbd = "", iconOnly = true, prefetch } = {}) =>
    el("button", {
      class: `rl-tool-btn${iconOnly ? " is-icon" : ""}`, type: "button", title, "aria-label": title || icon, "aria-pressed": "false", ...pf(prefetch), onClick,
    }, [svgIcon(icon, 15), !iconOnly && label ? el("span", { class: "rl-btn-text", text: label }) : null, !iconOnly && kbd ? el("span", { class: "rl-kbd", text: kbd }) : null]);

  function buildDock(s, l) {
    const hk = s.settings.hotkeys, pl = l.showPrimaryLabels, sk = l.showKbd;
    recTimerEl = moreBtn = null;
    clear(dockEl);

    const grip = el("button", { class: "rl-grip", type: "button", title: t("dragDock", "Drag to move toolbar · Double-click to recenter"), "aria-label": t("toolbarMoveAria", "Move toolbar") }, [svgIcon("grip", 14)]);
    grip.addEventListener("pointerdown", (ev) => { ev.preventDefault(); magnetic.startDrag(ev, { immediate: true }); });
    grip.addEventListener("dblclick", (ev) => { ev.preventDefault(); magnetic.animateDockTo("bottom-center"); });
    const brand = el("div", { class: "rl-brand-mark", title: t("dragDockBrand", "Redline Atelier · Drag to move") }, [svgIcon("brand", 14)]);

    const c = tb("comment", hkLbl(t("commentTool", "Comment"), hk.comment), () => actions.toggleMode("comment"), { iconOnly: !pl, label: t("commentTool", "Comment"), kbd: sk ? formatHotkey(hk.comment) : "" });
    const a = tb("sliders", hkLbl(t("modeAdjust", "Style Workbench"), hk.adjust), () => actions.toggleMode("adjust"), { iconOnly: !pl, label: t("adjustTool", "Style"), kbd: sk ? formatHotkey(hk.adjust) : "", prefetch: "style" });
    const d = tb("draw", hkLbl(t("modeDraw", "Draw Studio"), hk.draw), () => actions.toggleMode("draw"), { iconOnly: !pl, label: t("drawTool", "Draw"), kbd: sk ? formatHotkey(hk.draw) : "", prefetch: "draw" });

    const recIco = svgIcon("record", 15), recDot = el("span", { class: "rl-rec-dot", style: { display: "none" } }), recTxt = el("span", { class: "rl-btn-text", text: t("reproTool", "Repro") }), recKbd = sk ? el("span", { class: "rl-kbd", text: formatHotkey(hk.repro || "b") }) : null;
    const rec = el("button", { class: "rl-tool-btn rl-rec-btn", type: "button", ...pf("repro"), onClick: () => (store.getState().reproRecording ? actions.stopReproRecording() : actions.startReproRecording()) }, [recDot, recIco, recTxt, recKbd]);

    const repDot = mkDot(" is-danger");
    const rep = el("button", { class: `rl-tool-btn rl-replay-btn${!pl ? " is-icon" : ""}`, type: "button", title: `${t("reproInstantReplayTitle", "Instant Replay: Save last 8s")} (Shift+${formatHotkey(hk.repro || "b")})`, "aria-label": t("reproSaveLast8s", "Save last 8s"), ...pf("repro"), onClick: () => actions.captureInstantReplay() }, [svgIcon("replay", 14), pl ? el("span", { class: "rl-tool-label rl-mono", text: "8s" }) : null, repDot]);

    const track = el("div", { class: "rl-seg-track", role: "group", "aria-label": t("primaryToolsAria", "Primary Tools") }, [c, a, d, rec, rep]);
    const ledCnt = el("span", { class: "rl-count", text: "0" });
    const led = el("button", { class: "rl-tool-btn has-count", type: "button", title: hkLbl(t("toolLedger", "Pin Ledger"), hk.ledger), "aria-pressed": "false", ...pf("pins"), onClick: () => actions.toggleLedger() }, [svgIcon("ledger", 15), ledCnt]);

    const vpTxt = el("span", { class: "rl-btn-text", style: { display: "none" } }), vpDot = mkDot();
    const vpTitle = hkLbl(t("simStudioTitle", "States & WCAG Simulator"), hk.states || "s");
    vpBtn = el("button", { class: "rl-tool-btn is-icon", type: "button", title: vpTitle, "aria-label": vpTitle, "aria-pressed": "false", onClick: () => actions.toggleEnvMenu() }, [svgIcon("viewport", 15), vpTxt, vpDot]);
    const min = tb("minimize", t("toolbarHideTitle", "Hide toolbar"), () => actions.setMinimized(true));

    if (l.showGrip) dockEl.appendChild(grip);
    dockEl.append(brand, track);

    const r = { c, a, d, rec, recIco, recDot, recTxt, recKbd, rep, repDot, led, ledCnt, vp: vpBtn, vpTxt, vpDot };
    if (!l.useOverflowMenu) {
      const grp = tb("group", hkLbl(t("toolGroup", "Multi-element group"), hk.group), () => actions.toggleMode("group"));
      const rul = tb("ruler", hkLbl(t("toolRuler", "Optical Box-Model Ruler"), hk.ruler), () => actions.toggleRuler());
      const aud = tb("audit", hkLbl(t("toolAudit", "Page A11y & Overflow Audit"), hk.audit), () => actions.toggleMode("audit"), { prefetch: "audit" });
      const ref = tb("layers", hkLbl(t("toolReference", "Figma / Reference Overlay (Onion-Skin)"), hk.reference || "o"), () => actions.toggleReferenceOverlay(), { prefetch: "reference" });
      const motDot = mkDot();
      const mot = tb("motion", hkLbl(t("toolMotion", "Animation Inspector & Slow-Mo"), hk.motion || "m"), () => actions.toggleMotionInspector(), { prefetch: "motion" });
      mot.appendChild(motDot);
      const diffCnt = el("span", { class: "rl-count is-diff", text: "0" });
      const diff = el("button", { class: "rl-tool-btn has-count has-diff-ready", type: "button", style: { display: "none" }, "aria-pressed": "false", ...pf("diff"), onClick: () => actions.toggleVisualDiff() }, [svgIcon("compare", 15), diffCnt]);
      const thmIco = themeIconOf(s.settings.theme);
      const thm = tb(thmIco, t("toolThemeCycle", "Theme: {theme} (click to cycle)", { theme: thName(s.settings.theme) }), () => actions.cycleTheme());
      const eyeIco = s.pinsHidden ? "eyeOff" : "eye";
      const eye = tb(eyeIco, hkLbl(t("eyeTitle", "Show/hide pins"), hk.hidePins), () => actions.togglePinsHidden());
      dockEl.append(el("span", { class: "rl-divider" }), grp, rul, aud, ref, mot, led, diff, el("span", { class: "rl-divider" }), vpBtn, thm, eye, min);
      Object.assign(r, { grp, rul, aud, ref, mot, motDot, diff, diffCnt, thm, thmIco, eye, eyeIco });
    } else {
      const moreDot = mkDot();
      const mt = t("dockMoreToolsTitle", "More Tools");
      moreBtn = el("button", { class: "rl-tool-btn is-icon rl-more-btn", type: "button", title: mt, "aria-label": mt, "aria-expanded": "false", onClick: () => actions.toggleMoreMenu() }, [svgIcon("more", 15), moreDot]);
      dockEl.append(led, vpBtn, moreBtn, min);
      Object.assign(r, { more: moreBtn, moreDot });
    }
    dR = r;
  }

  function syncDock(s, l, { oc, bc, envAct, vpTag }) {
    const r = dR;
    if (!r) return;
    const { settings, mode, rulerOn, pinsHidden, activeDiffId, ledgerOpen, viewportWidth } = s, hk = settings.hotkeys;

    setBtn(r.c, mode === "comment"); setBtn(r.a, mode === "adjust"); setBtn(r.d, mode === "draw");

    const isRec = Boolean(s.reproRecording), showRT = Boolean(isRec || l.showPrimaryLabels);
    r.rec.classList.toggle("is-icon", !showRT);
    r.rec.classList.toggle("is-recording", isRec);
    r.rec.classList.toggle("is-active", !isRec && mode === "repro-pick");
    r.rec.setAttribute("aria-pressed", String(Boolean(isRec || mode === "repro-pick")));
    const rLbl = isRec ? t("reproStopAttach", "Stop & Attach") : t("toolReproTitle", "Record Bug Micro-Repro (3–8s + Trace)");
    r.rec.title = hkLbl(rLbl, hk.repro || "b"); r.rec.setAttribute("aria-label", rLbl);
    setVis(r.recDot, isRec); setVis(r.recIco, !isRec); setVis(r.recTxt, showRT);
    if (showRT) setTxt(r.recTxt, isRec ? `${((s.reproElapsedMs || 0) / 1000).toFixed(1)}s` : t("reproTool", "Repro"));
    setVis(r.recKbd, !isRec && l.showKbd);
    recTimerEl = isRec ? r.recTxt : null;

    const hi = Boolean(s.replayBuffer?.issueCount > 0);
    setVis(r.rep, !isRec); r.rep.classList.toggle("has-issues", hi); setVis(r.repDot, hi);

    setBtn(r.led, false, ledgerOpen);
    r.led.setAttribute("aria-label", `${t("toolLedger", "Pin Ledger")} (${oc})`);
    setTxt(r.ledCnt, String(oc));

    const showVT = Boolean(l.showVpTagText && vpTag);
    r.vp.classList.toggle("is-icon", !showVT);
    setBtn(r.vp, false, viewportWidth || envAct || s.viewportMenuOpen);
    setVis(r.vpTxt, showVT); if (showVT) setTxt(r.vpTxt, vpTag);
    setVis(r.vpDot, !l.showVpTagText && (viewportWidth || envAct));

    if (!l.useOverflowMenu) {
      setBtn(r.grp, mode === "group"); setBtn(r.rul, false, rulerOn); setBtn(r.aud, mode === "audit");
      setBtn(r.ref, s.referenceOpen || mode === "reference-snap", !s.referenceOpen && s.referenceActive);
      r.ref.classList.toggle("has-ref-active", Boolean(s.referenceActive));
      const ms = s.motionState || {};
      setBtn(r.mot, s.motionOpen || ms.paused || mode === "motion-pick", !s.motionOpen && !ms.paused && ms.isModified);
      setVis(r.motDot, ms.isModified); r.motDot.classList.toggle("is-danger", Boolean(ms.paused));
      setVis(r.diff, bc > 0); setBtn(r.diff, activeDiffId);
      if (bc > 0) { const dt = t("toolVisualDiff", "Before / After Visual Diff ({n} baseline)", { n: bc }); r.diff.title = dt; r.diff.setAttribute("aria-label", dt); setTxt(r.diffCnt, String(bc)); }
      const ti = themeIconOf(settings.theme), tt = t("toolThemeCycle", "Theme: {theme} (click to cycle)", { theme: thName(settings.theme) });
      r.thm.title = tt; r.thm.setAttribute("aria-label", tt);
      if (ti !== r.thmIco) { r.thm.replaceChildren(svgIcon(ti, 15)); r.thmIco = ti; }
      const ei = pinsHidden ? "eyeOff" : "eye";
      setBtn(r.eye, false, pinsHidden);
      if (ei !== r.eyeIco) { r.eye.replaceChildren(svgIcon(ei, 15)); r.eyeIco = ei; }
    } else if (r.more) {
      const oa = getOverflowActivity({ mode, rulerOn, referenceOpen: s.referenceOpen, referenceActive: s.referenceActive, motionOpen: s.motionOpen, motionActive: Boolean(s.motionState?.isModified), pinsHidden, activeDiffId, baselineCount: bc });
      r.more.classList.toggle("is-passive", Boolean(s.moreMenuOpen || oa.hasActiveTool));
      r.more.setAttribute("aria-expanded", String(Boolean(s.moreMenuOpen)));
      setVis(r.moreDot, oa.hasActiveTool || oa.hasPendingDiff);
      r.moreDot.classList.toggle("is-diff", Boolean(!oa.hasActiveTool && oa.hasPendingDiff));
    }
  }

  const skOf = (l, st, pl) => `${l.tier}|${+l.compactMobile}|${+l.centerHorizontalDock}|${+l.showGrip}|${+l.showPrimaryLabels}|${+l.showKbd}|${+l.useOverflowMenu}|${st.lang}|${t.getLang()}|${+t.hasLocale(t.getLang())}|${pl.join(",")}|${JSON.stringify(st.hotkeys)}`;

  function render() {
    if (destroyed || magnetic.isDragging()) return;
    const s = store.getState(), { settings, minimized, pins, baselines, viewportWidth } = s;
    const oc = pins.filter((p) => !p.resolved && p.kind !== "draw").length;
    const bc = Array.isArray(baselines) ? baselines.length : 0;
    dockEl.setAttribute("aria-label", t("toolbarAria", "Redline Atelier Toolbar"));

    if (minimized) {
      hudR = ribR = recTimerEl = null; lastRibKey = "";
      wrap.style.display = "none"; closeMenus();
      puck.style.display = "flex"; puck.setAttribute("title", t("toolbarHiddenTitle", "Show toolbar"));
      setVis(puckCount, oc > 0); if (oc > 0) puckCount.textContent = String(oc);
      return;
    }

    puck.style.display = "none"; wrap.style.display = "flex"; wrap.dataset.dock = settings.dock;
    const envAct = isEnvSimActive(s.envSim);
    const vpTag = s.envSim?.vision && s.envSim.vision !== "none" ? (s.envSim.vision === "blur" ? "Blur" : s.envSim.vision.slice(0, 4).toUpperCase())
      : s.envSim?.zoom > 1 ? `${Math.round(s.envSim.zoom * 100)}%`
      : s.envSim?.textSpacing ? "1.4.12"
      : s.envSim?.colorScheme && s.envSim.colorScheme !== "auto" ? (s.envSim.colorScheme === "dark" ? t("simSchemeDark", "Dark") : t("simSchemeLight", "Light"))
      : viewportWidth ? `${viewportWidth}` : "";

    const pl = [t("commentTool", "Comment"), t("adjustTool", "Style"), t("drawTool", "Draw"), t("reproTool", "Repro")];
    const vw = getVw();
    const args = { viewportWidth: vw, primaryLabels: pl, hasDiff: bc > 0, vpTag, isRecording: Boolean(s.reproRecording), edgeMargin: vw <= 680 ? 12 : 20 };
    const nom = resolveDockLayout(args);
    let l = lastTier && lastTier !== nom.tier && vw <= lastVw ? resolveDockLayout({ ...args, forcedTier: lastTier }) : nom;
    const meta = { oc, bc, envAct, vpTag };

    applyAttrs(l);
    const sk = skOf(l, settings, pl);
    if (!dR || !dockEl.childElementCount || sk !== lastSk) { buildDock(s, l); lastSk = sk; }
    syncDock(s, l, meta);

    for (let g = 0; g < 4; g += 1) {
      const max = Math.max(240, vw - (!l.centerHorizontalDock && (settings.dock.endsWith("-left") || settings.dock.endsWith("-right")) ? 32 : 20));
      if (!isOverflow(max)) break;
      const next = nextCompactTier(l.tier);
      if (next) {
        l = resolveDockLayout({ ...args, forcedTier: next });
        applyAttrs(l);
        const nsk = skOf(l, settings, pl);
        if (nsk !== lastSk) { buildDock(s, l); lastSk = nsk; }
        syncDock(s, l, meta);
      } else if (!l.compactMobile) {
        l = { ...l, compactMobile: true, centerHorizontalDock: true }; applyAttrs(l); break;
      } else break;
    }

    lastTier = l.tier; lastVw = vw;
    if (!l.useOverflowMenu && s.moreMenuOpen) { closeMore(); store.setState({ moreMenuOpen: false }); return; }
    renderRibbon(s);
    renderVpMenu(s);
    renderMoreMenu(s, l);
  }

  const resizeSched = createFrameScheduler(() => render());
  const onResize = () => { if (!destroyed) resizeSched.schedule(); };
  let ro = null;
  if (typeof window !== "undefined") {
    window.addEventListener("resize", onResize, { passive: true });
    window.visualViewport?.addEventListener?.("resize", onResize, { passive: true });
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(onResize);
      if (root instanceof Element) ro.observe(root);
      if (document.documentElement) ro.observe(document.documentElement);
    }
    document.fonts?.ready?.then?.(onResize).catch(() => {});
  }

  const unsub = store.subscribe((_st, ch) => { if (!Array.isArray(ch) || ch.some((k) => DOCK_KEYS.has(k))) render(); });
  render();

  return {
    render,
    closeVpMenu: closeMenus,
    animateDockTo: (target) => magnetic.animateDockTo(target),
    isDragging: () => magnetic.isDragging(),
    destroy() {
      destroyed = true; resizeSched.cancel(); ro?.disconnect(); ro = null;
      if (typeof window !== "undefined") { window.removeEventListener("resize", onResize); window.visualViewport?.removeEventListener?.("resize", onResize); }
      magnetic.destroy(); unsub(); closeMenus(); wrap.remove(); puck.remove();
    },
  };
}
