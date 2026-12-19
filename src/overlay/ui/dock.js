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
import {
  ZOOM_PRESETS,
  VISION_LABELS,
  isEnvSimActive,
  formatSimStateSummary,
} from "../core/state-simulator-meta.js";
import { formatPlaybackRate } from "../core/animation-meta.js";

export function createDock(root, { store, t, actions }) {
  const wrap = el("div", { class: "rl-dock-wrap" });
  const inner = el("div", { class: "rl-dock-inner" });
  const ribbonSlot = el("div", { class: "rl-ribbon-slot" });
  const dockEl = el("div", {
    class: "rl-dock",
    role: "toolbar",
    "aria-label": t("toolbarAria", "Redline Atelier Toolbar"),
  });
  inner.appendChild(ribbonSlot);
  inner.appendChild(dockEl);
  wrap.appendChild(inner);
  root.appendChild(wrap);

  const puck = el("button", {
    class: "rl-puck",
    type: "button",
    style: { display: "none" },
    onClick: () => actions.setMinimized(false),
  });
  root.appendChild(puck);

  let vpMenu = null;
  let vpAnchorBtn = null;
  let moreMenu = null;
  let moreAnchorBtn = null;
  let hudRefs = null;
  let dockRecTimerEl = null;
  let lastDockRenderKey = "";
  let lastResolvedTier = "";
  let lastLayoutVw = 0;
  let destroyed = false;

  function getViewportWidth() {
    if (typeof window === "undefined") return 1280;
    const vv = window.visualViewport;
    const rootRect = typeof root?.getBoundingClientRect === "function" ? root.getBoundingClientRect() : null;
    return resolveEffectiveViewportWidth({
      innerWidth: window.innerWidth,
      clientWidth: document.documentElement?.clientWidth,
      visualViewportWidth: vv?.width,
      rootWidth: rootRect?.width,
    });
  }

  function closeVpMenu() {
    if (vpMenu) {
      vpMenu.remove();
      vpMenu = null;
    }
  }

  function closeMoreMenu() {
    if (moreMenu) {
      moreMenu.remove();
      moreMenu = null;
    }
  }

  function closeMenus() {
    closeVpMenu();
    closeMoreMenu();
  }

  const magnetic = createMagneticDockController(root, {
    wrap,
    inner,
    barEl: dockEl,
    getDock: () => store.getState().settings.dock,
    setDock: (nextDock) => actions.setDock(nextDock),
    defaultDock: "bottom-center",
    t,
    onDragStart: () => {
      closeMenus();
      const st = store.getState();
      if (st.viewportMenuOpen || st.moreMenuOpen) {
        store.setState({ viewportMenuOpen: false, moreMenuOpen: false });
      }
    },
  });

  dockEl.addEventListener("pointerdown", (ev) => {
    if (ev.target === dockEl || ev.target.closest(".rl-brand-mark")) {
      magnetic.startDrag(ev, { immediate: false });
    }
  });

  function updateReproHudInPlace(state) {
    if (!hudRefs) return;
    const durMs = Math.max(3000, Number(state.reproDurationMs) || 5000);
    const elapsedMs = Math.max(0, Math.min(durMs, Number(state.reproElapsedMs) || 0));
    const pct = Math.min(100, Math.round((elapsedMs / durMs) * 100));
    const counts = state.reproCounts || { interactions: 0, errors: 0, failedNet: 0, hasTabClip: false };

    hudRefs.timerEl.textContent = `${(elapsedMs / 1000).toFixed(1)}s / ${Math.round(durMs / 1000)}s`;
    hudRefs.progressFill.style.width = `${pct}%`;

    for (const item of hudRefs.presetBtns) {
      item.btn.classList.toggle("is-active", durMs === item.ms);
    }

    hudRefs.actCountEl.textContent = t("reproLiveAct", "{n} act", { n: counts.interactions || 0 });
    if (counts.errors > 0) {
      hudRefs.errCountEl.textContent = `· ${counts.errors} err`;
      hudRefs.errCountEl.style.display = "";
    } else {
      hudRefs.errCountEl.style.display = "none";
    }
    if (counts.failedNet > 0) {
      hudRefs.netCountEl.textContent = `· ${counts.failedNet} net`;
      hudRefs.netCountEl.style.display = "";
    } else {
      hudRefs.netCountEl.style.display = "none";
    }

    if (hudRefs.clipBtn && hudRefs.clipLabelEl) {
      hudRefs.clipBtn.classList.toggle("is-clip-on", Boolean(counts.hasTabClip));
      hudRefs.clipLabelEl.textContent = counts.hasTabClip
        ? t("reproClipOn", "Clip ON")
        : t("reproAddClip", "+ Clip");
    }
    if (dockRecTimerEl) {
      dockRecTimerEl.textContent = `${(elapsedMs / 1000).toFixed(1)}s`;
    }
  }

  function renderRibbon(state) {
    const {
      mode,
      rulerOn,
      groupSelection,
      viewportWidth,
      reproRecording,
    } = state;

    if (reproRecording) {
      if (hudRefs && hudRefs.rootEl.isConnected) {
        updateReproHudInPlace(state);
        return;
      }
      clear(ribbonSlot);
      const presetBtns = REPRO_DURATION_PRESETS.map((ms) => {
        const btn = el("button", {
          class: "rl-repro-preset",
          type: "button",
          text: `${Math.round(ms / 1000)}s`,
          onClick: () => actions.setReproDuration(ms),
        });
        return { ms, btn };
      });
      const presetWrap = el(
        "div",
        { class: "rl-repro-presets", role: "group", "aria-label": t("reproDurationAria", "Clip duration") },
        presetBtns.map((p) => p.btn)
      );

      const timerEl = el("span", { class: "rl-repro-timer rl-mono" });
      const actCountEl = el("span");
      const errCountEl = el("span", { class: "is-danger", style: { display: "none" } });
      const netCountEl = el("span", { class: "is-danger", style: { display: "none" } });
      const progressFill = el("div", { class: "rl-repro-progress-fill" });

      const canTabClip = supportsTabVideoCapture();
      const clipLabelEl = canTabClip ? el("span") : null;
      const clipBtn = canTabClip
        ? el(
            "button",
            {
              class: "rl-ribbon-action",
              type: "button",
              title: t("reproTabClipTitle", "Optionally record browser tab video clip"),
              onClick: () => actions.enableReproTabClip(),
            },
            [svgIcon("video", 12), clipLabelEl]
          )
        : null;

      const hud = el("div", { class: "rl-ribbon rl-repro-hud", role: "status", "aria-live": "polite" }, [
        el("div", { class: "rl-repro-hud-row" }, [
          el("span", { class: "rl-rec-indicator" }, [
            el("span", { class: "rl-rec-dot" }),
            el("span", { text: "REC" }),
          ]),
          timerEl,
          presetWrap,
          el("span", { class: "rl-repro-live-counts rl-mono" }, [actCountEl, errCountEl, netCountEl]),
          clipBtn,
          el(
            "button",
            {
              class: "rl-ribbon-action is-primary",
              type: "button",
              onClick: () => actions.stopReproRecording(),
            },
            [svgIcon("stop", 11), el("span", { text: t("reproStopAttach", "Stop & Attach") })]
          ),
          el("button", {
            class: "rl-ribbon-action",
            type: "button",
            title: t("cancel", "Cancel"),
            text: "Esc",
            onClick: () => actions.cancelReproRecording(),
          }),
        ]),
        el("div", { class: "rl-repro-progress-track" }, [progressFill]),
      ]);
      hudRefs = {
        rootEl: hud,
        timerEl,
        presetBtns,
        actCountEl,
        errCountEl,
        netCountEl,
        clipBtn,
        clipLabelEl,
        progressFill,
      };
      ribbonSlot.appendChild(hud);
      updateReproHudInPlace(state);
      return;
    }

    hudRefs = null;
    clear(ribbonSlot);
    if (state.viewportMenuOpen || state.moreMenuOpen) return;

    let tag = "";
    let hint = "";
    let extraBtn = null;

    if (mode === "repro-pick") {
      tag = t("modeReproPick", "Attach Repro");
      hint = t("hintReproPick", "Click any element to attach the captured micro-repro · Esc cancels");
    } else if (mode === "reference-snap") {
      tag = t("modeRefSnap", "Align Mockup");
      hint = t("hintRefSnap", "Click any element to align the reference overlay over it · Esc cancels");
    } else if (mode === "motion-pick") {
      tag = t("modeMotionPick", "Pick Animation");
      hint = t("hintMotionPick", "Animations frozen · Click an element to inspect & scrub its frame · Esc cancels");
    } else if (mode === "comment") {
      tag = t("modeComment", "Comment");
      hint = t("hintComment", "Click any element to drop a pin · Hold Alt to measure");
    } else if (mode === "adjust") {
      tag = t("modeAdjust", "Style Workbench");
      hint = t("hintAdjust", "Click an element to inspect Box Model, Tokens & CSS");
    } else if (mode === "group") {
      tag = `${t("modeGroup", "Group")} (${groupSelection.length})`;
      hint = t("hintGroup", "Select multiple elements, then annotate them together");
      if (groupSelection.length >= 2) {
        extraBtn = el("button", {
          class: "rl-ribbon-action is-primary",
          type: "button",
          text: t("groupConfirm", "Comment on {n}", { n: groupSelection.length }),
          onClick: () => actions.confirmGroup(),
        });
      }
    } else if (mode === "draw") {
      tag = t("modeDraw", "Draw Studio");
      hint = t("hintDraw", "Sketch callouts · Hold Shift for 15° snap · Esc to exit");
    } else if (mode === "audit") {
      tag = t("modeAudit", "A11y Audit");
      hint = t("hintAudit", "Review contrast, alt text, tap targets & overflow");
    } else if (rulerOn) {
      tag = t("ruler", "Optical Ruler");
      hint = t("hintRuler", "Hover elements to inspect Margin, Padding & Flex Gaps");
    } else if (state.motionState && state.motionState.isModified) {
      const ms = state.motionState;
      const rateLabel = formatPlaybackRate(ms.rate);
      tag = ms.paused
        ? t("motionRibbonFrozen", "Motion Frozen")
        : ms.catchNext
          ? t("motionRibbonCatch", "Catch Next")
          : `${t("motionRibbonSlow", "Slow-Mo")} ${rateLabel}`;
      hint = ms.paused
        ? t("motionRibbonFrozenHint", "Paused at {rate} · Pin any glitch or press M", { rate: rateLabel })
        : ms.catchNext
          ? t("motionRibbonCatchHint", "Trigger a tooltip, modal or transition to auto-freeze mid-frame")
          : t("motionRibbonSlowHint", "Page animations running at {rate} · Press M for scrubber", { rate: rateLabel });
      extraBtn = el("button", {
        class: "rl-ribbon-action is-primary",
        type: "button",
        "data-rl-action": "motion-reset",
        text: t("motionReset", "Resume 1×"),
        onClick: () => actions.resetMotionInspector(),
      });
    } else if (isEnvSimActive(state.envSim) || viewportWidth) {
      const simSummary = formatSimStateSummary(state.envSim);
      const parts = [];
      if (viewportWidth) parts.push(`${viewportWidth}px`);
      if (simSummary) parts.push(simSummary);
      const reflow = state.envReflow || { clippedCount: 0, horizontalOverflowPx: 0 };
      if (reflow.clippedCount > 0) {
        parts.push(t("simClippedShort", "{n} clipped", { n: reflow.clippedCount }));
      }
      tag = t("simRibbonTag", "State Sim");
      hint = parts.join(" · ");
      extraBtn = el("button", {
        class: "rl-ribbon-action",
        type: "button",
        text: t("reset", "Reset"),
        onClick: () => actions.resetAllSimulations(),
      });
    } else {
      return;
    }

    const bar = el("div", { class: "rl-ribbon" }, [
      el("span", { class: "rl-ribbon-tag", text: tag }),
      el("span", { class: "rl-ribbon-sep", text: "·" }),
      el("span", { class: "rl-ribbon-hint", text: hint }),
      extraBtn,
      mode !== "idle" || rulerOn
        ? el("button", {
            class: "rl-ribbon-action",
            type: "button",
            text: "Esc",
            onClick: () => actions.exitMode(),
          })
        : null,
    ]);
    ribbonSlot.appendChild(bar);
  }

  function renderVpMenu(state) {
    closeVpMenu();
    if (!state.viewportMenuOpen || !vpAnchorBtn || magnetic.isDragging()) return;
    const rect = vpAnchorBtn.getBoundingClientRect();
    const isTop = state.settings.dock.startsWith("top");
    const env = state.envSim || { colorScheme: "auto", zoom: 1, textSpacing: false, reducedMotion: false };
    const reflow = state.envReflow || { horizontalOverflowPx: 0, clippedCount: 0, clipped: [] };
    const anySimActive = Boolean(state.viewportWidth || isEnvSimActive(env));

    const menu = el("div", {
      class: "rl-vp-menu is-env-studio",
      role: "dialog",
      "aria-label": t("simStudioTitle", "States & WCAG Simulator"),
    });

    // Header
    menu.appendChild(
      el("div", { class: "rl-env-head" }, [
        el("span", { class: "rl-env-title", text: t("simStudioTitle", "States & WCAG Simulator") }),
        anySimActive
          ? el("button", {
              class: "rl-env-reset-btn",
              type: "button",
              text: t("reset", "Reset"),
              onClick: () => actions.resetAllSimulations(),
            })
          : null,
      ])
    );

    // 1. Page Color Scheme (Auto | Light | Dark)
    const schemeRow = el("div", { class: "rl-env-seg", role: "group", "aria-label": t("simColorSchemeLabel", "Page color scheme") });
    for (const sc of [
      { id: "auto", label: t("simSchemeAutoOpt", "Auto") },
      { id: "light", label: t("simSchemeLight", "Light") },
      { id: "dark", label: t("simSchemeDark", "Dark") },
    ]) {
      schemeRow.appendChild(
        el("button", {
          class: `rl-env-seg-btn${env.colorScheme === sc.id ? " is-active" : ""}`,
          type: "button",
          "aria-pressed": String(env.colorScheme === sc.id),
          text: sc.label,
          onClick: () => actions.updateEnvSim({ colorScheme: sc.id }),
        })
      );
    }
    const schemeMeta =
      env.colorScheme !== "auto"
        ? state.envSchemeRules > 0
          ? t("simSchemeRulesApplied", "{n} native @media rule(s) active", { n: state.envSchemeRules })
          : t("simSchemeTokenApplied", "color-scheme & root theme active")
        : "";
    menu.appendChild(
      el("div", { class: "rl-env-group" }, [
        el("div", { class: "rl-env-label-row" }, [
          el("span", { class: "rl-env-label", text: t("simColorSchemeLabel", "Page Color Scheme") }),
          schemeMeta ? el("span", { class: "rl-env-meta", text: schemeMeta }) : null,
        ]),
        schemeRow,
      ])
    );

    // 2. Zoom / Resize Text (WCAG 1.4.4)
    const zoomRow = el("div", { class: "rl-env-seg", role: "group", "aria-label": t("simZoomLabel", "Page Zoom (WCAG 1.4.4)") });
    for (const z of ZOOM_PRESETS) {
      zoomRow.appendChild(
        el("button", {
          class: `rl-env-seg-btn rl-mono${env.zoom === z ? " is-active" : ""}`,
          type: "button",
          "aria-pressed": String(env.zoom === z),
          text: `${Math.round(z * 100)}%`,
          onClick: () => actions.updateEnvSim({ zoom: z }),
        })
      );
    }
    menu.appendChild(
      el("div", { class: "rl-env-group" }, [
        el("div", { class: "rl-env-label-row" }, [
          el("span", { class: "rl-env-label", text: t("simZoomLabel", "Zoom / Reflow") }),
          el("span", { class: "rl-env-meta rl-mono", text: "WCAG 1.4.4" }),
        ]),
        zoomRow,
      ])
    );

    // 3. WCAG 1.4.12 Text Spacing & Reduced Motion toggles
    menu.appendChild(
      el("div", { class: "rl-env-group" }, [
        el("button", {
          class: `rl-env-toggle-row${env.textSpacing ? " is-active" : ""}`,
          type: "button",
          "aria-pressed": String(Boolean(env.textSpacing)),
          onClick: () => actions.updateEnvSim({ textSpacing: !env.textSpacing }),
        }, [
          el("div", { class: "rl-env-toggle-copy" }, [
            el("span", { class: "rl-env-toggle-title", text: t("simTextSpacingTitle", "Text Spacing (WCAG 1.4.12)") }),
            el("span", { class: "rl-env-toggle-sub rl-mono", text: "1.5× line · 0.12em · 0.16em word" }),
          ]),
          el("span", { class: "rl-env-switch", text: env.textSpacing ? t("toggleOn", "On") : t("toggleOff", "Off") }),
        ]),
        el("button", {
          class: `rl-env-toggle-row${env.reducedMotion ? " is-active" : ""}`,
          type: "button",
          "aria-pressed": String(Boolean(env.reducedMotion)),
          onClick: () => actions.updateEnvSim({ reducedMotion: !env.reducedMotion }),
        }, [
          el("div", { class: "rl-env-toggle-copy" }, [
            el("span", { class: "rl-env-toggle-title", text: t("simReducedMotionTitle", "Reduced Motion") }),
            el("span", { class: "rl-env-toggle-sub rl-mono", text: "prefers-reduced-motion: reduce" }),
          ]),
          el("span", { class: "rl-env-switch", text: env.reducedMotion ? t("toggleOn", "On") : t("toggleOff", "Off") }),
        ]),
        el("button", {
          class: `rl-env-toggle-row${state.motionOpen || state.motionState?.isModified ? " is-active" : ""}`,
          type: "button",
          onPointerenter: () => actions.prefetchChunk?.("motion"),
          onFocus: () => actions.prefetchChunk?.("motion"),
          onClick: () => {
            store.setState({ viewportMenuOpen: false });
            actions.openMotionInspector();
          },
        }, [
          el("div", { class: "rl-env-toggle-copy" }, [
            el("span", { class: "rl-env-toggle-title", text: t("motionTitle", "Animation Inspector") }),
            el("span", { class: "rl-env-toggle-sub rl-mono", text: "0.25× / 0.1× · scrubber · freeze" }),
          ]),
          el("span", {
            class: "rl-env-switch rl-mono",
            text: state.motionState?.paused
              ? t("motionPausedBadge", "PAUSED")
              : state.motionState?.rate < 0.995
                ? formatPlaybackRate(state.motionState.rate)
                : formatHotkey(state.settings.hotkeys.motion || "m"),
          }),
        ]),
      ])
    );

    // 3b. Color Blindness & Low Vision SVG Filter Simulator
    const av = env.vision || "none";
    menu.appendChild(
      el("div", { class: "rl-env-group" }, [
        el("div", { class: "rl-env-label-row" }, [
          el("span", { class: "rl-env-label", text: t("simVisionLabel", "Color Blindness & Vision") }),
          el("span", { class: "rl-env-meta", text: av !== "none" ? VISION_LABELS[av] || av : "SVG" }),
        ]),
        el(
          "div",
          { class: "rl-env-seg", role: "group", "aria-label": t("simVisionLabel", "Color Blindness & Vision") },
          [
            ["none", "Off"],
            ["protanopia", "Protan."],
            ["deuteranopia", "Deuter."],
            ["tritanopia", "Tritan."],
            ["achromatopsia", "Achrom."],
            ["blur", "Blur"],
          ].map(([id, lbl]) =>
            el("button", {
              class: `rl-env-seg-btn${av === id ? " is-active" : ""}`,
              type: "button",
              title: VISION_LABELS[id] || lbl,
              "aria-pressed": String(av === id),
              text: lbl,
              onClick: () => actions.updateEnvSim({ vision: id }),
            })
          )
        ),
      ])
    );

    // 4. Live Reflow & Clipping Diagnostics (when Zoom > 100%, Text Spacing, or Viewport Width active)
    if (env.zoom > 1 || env.textSpacing || state.viewportWidth) {
      const hasIssues = reflow.clippedCount > 0 || reflow.horizontalOverflowPx > 0;
      const diagChildren = [
        el("div", { class: "rl-env-diag-head" }, [
          el("span", {
            class: `rl-env-diag-status${hasIssues ? " is-warn" : " is-ok"}`,
            text: hasIssues
              ? t("simReflowIssues", "{c} clipped · {x}px horiz. overflow", {
                  c: reflow.clippedCount,
                  x: reflow.horizontalOverflowPx,
                })
              : t("simReflowClean", "Clean reflow · 0 clipped"),
          }),
          el("button", {
            class: "rl-env-link-btn",
            type: "button",
            text: t("simOpenAudit", "A11y Audit"),
            onPointerenter: () => actions.prefetchChunk?.("audit"),
            onFocus: () => actions.prefetchChunk?.("audit"),
            onClick: () => {
              store.setState({ viewportMenuOpen: false });
              actions.toggleMode("audit");
            },
          }),
        ]),
      ];
      if (Array.isArray(reflow.clipped) && reflow.clipped.length > 0) {
        const list = el("div", { class: "rl-env-clipped-list" });
        for (const item of reflow.clipped.slice(0, 3)) {
          list.appendChild(
            el("button", {
              class: "rl-env-clipped-item",
              type: "button",
              title: item.selector,
              onMouseenter: () => item.element && actions.highlightElement(item.element),
              onMouseleave: () => actions.clearHighlight(),
              onClick: () => {
                store.setState({ viewportMenuOpen: false });
                if (item.element) {
                  item.element.scrollIntoView({ behavior: "smooth", block: "center" });
                  actions.pulseElement(item.element);
                  actions.openStyleWorkbench(item.element);
                }
              },
            }, [
              el("span", { class: "rl-env-clipped-lbl rl-mono", text: item.label }),
              el("span", {
                class: "rl-env-clipped-ov rl-mono",
                text: item.overflowY > 0 ? `+${item.overflowY}px Y` : `+${item.overflowX}px X`,
              }),
            ])
          );
        }
        diagChildren.push(list);
      }
      menu.appendChild(el("div", { class: "rl-env-diag" }, diagChildren));
    }

    // 5. Responsive Viewport Width Presets
    const vpSeg = el("div", { class: "rl-env-vp-grid", role: "group", "aria-label": t("viewportLabel", "Preview width") });
    const presets = [
      { label: "100%", width: null },
      ...state.settings.viewportPresets.map((w) => ({ label: `${w}`, width: w })),
    ];
    for (const p of presets) {
      const selected = state.viewportWidth === p.width;
      vpSeg.appendChild(
        el("button", {
          class: `rl-env-seg-btn rl-mono${selected ? " is-active" : ""}`,
          type: "button",
          "aria-pressed": String(selected),
          text: p.label,
          onClick: () => actions.setViewport(p.width),
        })
      );
    }
    menu.appendChild(
      el("div", { class: "rl-env-group" }, [
        el("div", { class: "rl-env-label-row" }, [
          el("span", { class: "rl-env-label", text: t("viewportLabel", "Preview Width") }),
          el("span", { class: "rl-env-meta rl-mono", text: state.viewportWidth ? `${state.viewportWidth}px` : "100%" }),
        ]),
        vpSeg,
      ])
    );

    const vw = getViewportWidth();
    const dockRect = dockEl.getBoundingClientRect();
    const useDockAnchor = vw <= 540 && dockRect.width > 0;
    const pos = computeAnchoredPopoverPosition({
      anchorRect: useDockAnchor ? dockRect : rect,
      menuWidth: useDockAnchor ? Math.min(360, Math.max(300, Math.round(dockRect.width))) : 324,
      viewportWidth: vw,
      viewportHeight: window.innerHeight || 800,
      isTop,
    });
    menu.style.width = `${pos.width}px`;
    menu.style.left = `${pos.left}px`;
    if (isTop) {
      menu.style.top = `${pos.top}px`;
    } else {
      menu.style.bottom = `${pos.bottom}px`;
    }

    vpMenu = menu;
    root.appendChild(menu);
  }

  function renderMoreMenu(state, layout) {
    closeMoreMenu();
    if (!state.moreMenuOpen || !layout?.useOverflowMenu || !moreAnchorBtn || magnetic.isDragging()) {
      return;
    }
    const rect = moreAnchorBtn.getBoundingClientRect();
    const isTop = state.settings.dock.startsWith("top");
    const hk = state.settings.hotkeys;
    const baselineCount = Array.isArray(state.baselines) ? state.baselines.length : 0;

    const menu = el("div", {
      class: "rl-dock-more-menu",
      role: "dialog",
      "aria-label": t("dockMoreToolsTitle", "More Tools"),
    });

    menu.appendChild(
      el("div", { class: "rl-more-head" }, [
        el("span", { class: "rl-env-title", text: t("dockMoreToolsTitle", "More Tools") }),
        el("button", {
          class: "rl-icon-btn",
          type: "button",
          "aria-label": t("close", "Close"),
          onClick: () => store.setState({ moreMenuOpen: false }),
        }, [svgIcon("close", 13)]),
      ])
    );

    const grid = el("div", { class: "rl-more-grid" });
    const makeTile = ({ icon, label, sub, active, passive, badge, prefetch, onClick, keepOpen = false }) =>
      el(
        "button",
        {
          class: `rl-more-tile${active ? " is-active" : passive ? " is-passive" : ""}`,
          type: "button",
          "aria-pressed": String(Boolean(active || passive)),
          onPointerenter: prefetch ? () => actions.prefetchChunk?.(prefetch) : undefined,
          onFocus: prefetch ? () => actions.prefetchChunk?.(prefetch) : undefined,
          onClick: () => {
            if (!keepOpen) store.setState({ moreMenuOpen: false });
            onClick();
          },
        },
        [
          el("span", { class: "rl-more-tile-ico" }, [svgIcon(icon, 15)]),
          el("span", { class: "rl-more-tile-copy" }, [
            el("span", { class: "rl-more-tile-label", text: label }),
            sub ? el("span", { class: "rl-more-tile-sub rl-mono", text: sub }) : null,
          ]),
          badge ? el("span", { class: "rl-more-tile-badge rl-mono", text: badge }) : null,
        ]
      );

    grid.appendChild(
      makeTile({
        icon: "group",
        label: t("modeGroup", "Group"),
        sub: formatHotkey(hk.group),
        active: state.mode === "group",
        onClick: () => actions.toggleMode("group"),
      })
    );
    grid.appendChild(
      makeTile({
        icon: "ruler",
        label: t("ruler", "Ruler"),
        sub: formatHotkey(hk.ruler),
        passive: state.rulerOn,
        onClick: () => actions.toggleRuler(),
      })
    );
    grid.appendChild(
      makeTile({
        icon: "audit",
        label: t("modeAudit", "A11y Audit"),
        sub: formatHotkey(hk.audit),
        active: state.mode === "audit",
        prefetch: "audit",
        onClick: () => actions.toggleMode("audit"),
      })
    );
    grid.appendChild(
      makeTile({
        icon: "layers",
        label: t("refTitle", "Reference"),
        sub: formatHotkey(hk.reference || "o"),
        active: Boolean(state.referenceOpen || state.mode === "reference-snap"),
        passive: Boolean(!state.referenceOpen && state.referenceActive),
        prefetch: "reference",
        onClick: () => actions.toggleReferenceOverlay(),
      })
    );
    const msMobile = state.motionState || {};
    grid.appendChild(
      makeTile({
        icon: "motion",
        label: t("motionShort", "Slow-Mo"),
        sub: formatHotkey(hk.motion || "m"),
        active: Boolean(state.motionOpen || msMobile.paused || state.mode === "motion-pick"),
        passive: Boolean(!state.motionOpen && msMobile.isModified),
        badge: msMobile.paused ? "⏸" : msMobile.rate > 0 && msMobile.rate < 0.995 ? formatPlaybackRate(msMobile.rate) : "",
        prefetch: "motion",
        onClick: () => actions.toggleMotionInspector(),
      })
    );
    if (baselineCount > 0) {
      grid.appendChild(
        makeTile({
          icon: "compare",
          label: t("diffShort", "Diff"),
          active: Boolean(state.activeDiffId),
          badge: String(baselineCount),
          prefetch: "diff",
          onClick: () => actions.toggleVisualDiff(),
        })
      );
    }
    const themeIcon =
      state.settings.theme === "light" ? "themeLight" : state.settings.theme === "hc" ? "themeHc" : "themeDark";
    grid.appendChild(
      makeTile({
        icon: themeIcon,
        label: t("theme", "Theme"),
        sub: themeDisplayName(state.settings.theme),
        keepOpen: true,
        onClick: () => actions.cycleTheme(),
      })
    );
    grid.appendChild(
      makeTile({
        icon: state.pinsHidden ? "eyeOff" : "eye",
        label: t("eyeTitle", "Show/hide pins"),
        sub: formatHotkey(hk.hidePins),
        passive: state.pinsHidden,
        onClick: () => actions.togglePinsHidden(),
      })
    );

    menu.appendChild(grid);

    const vw = getViewportWidth();
    const dockRect = dockEl.getBoundingClientRect();
    const anchor = dockRect.width > 0 ? dockRect : rect;
    const pos = computeAnchoredPopoverPosition({
      anchorRect: anchor,
      menuWidth: dockRect.width > 0 ? Math.min(360, Math.max(296, Math.round(dockRect.width))) : 320,
      viewportWidth: vw,
      viewportHeight: window.innerHeight || 800,
      isTop,
    });
    menu.style.width = `${pos.width}px`;
    menu.style.left = `${pos.left}px`;
    if (isTop) {
      menu.style.top = `${pos.top}px`;
    } else {
      menu.style.bottom = `${pos.bottom}px`;
    }

    moreMenu = menu;
    root.appendChild(menu);
  }

  function themeDisplayName(theme) {
    if (theme === "light") return t("themeLight", "Light");
    if (theme === "hc") return t("themeContrast", "High contrast");
    return t("themeDark", "Dark");
  }

  function applyDockLayoutAttrs(layout) {
    wrap.dataset.tier = layout.tier;
    wrap.dataset.centerMobile = layout.centerHorizontalDock ? "1" : "0";
    wrap.dataset.compactMobile = layout.compactMobile ? "1" : "0";
    dockEl.dataset.tier = layout.tier;
  }

  function measureDockOverflow(maxAllowed) {
    const rectW = typeof dockEl.getBoundingClientRect === "function" ? dockEl.getBoundingClientRect().width : 0;
    const scrollW = dockEl.scrollWidth || 0;
    const offsetW = dockEl.offsetWidth || 0;
    const clientW = dockEl.clientWidth || 0;
    const effectiveW = Math.ceil(Math.max(rectW, scrollW, offsetW));
    return effectiveW > maxAllowed || (clientW > 0 && scrollW > clientW + 1);
  }

  function populateDockContents(state, layout, { openCount, baselineCount, envActive, vpShortTag }) {
    const { settings, mode, rulerOn, pinsHidden, activeDiffId, ledgerOpen, viewportWidth } = state;

    dockRecTimerEl = null;
    moreAnchorBtn = null;
    clear(dockEl);

    const grip = el(
      "button",
      {
        class: "rl-grip",
        type: "button",
        title: t("dragDock", "Drag to move toolbar · Double-click to recenter"),
        "aria-label": t("toolbarMoveAria", "Move toolbar"),
      },
      [svgIcon("grip", 14)]
    );
    grip.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      magnetic.startDrag(ev, { immediate: true });
    });
    grip.addEventListener("dblclick", (ev) => {
      ev.preventDefault();
      magnetic.animateDockTo("bottom-center");
    });

    const brand = el(
      "div",
      {
        class: "rl-brand-mark",
        title: t("dragDockBrand", "Redline Atelier · Drag to move"),
      },
      [svgIcon("brand", 14)]
    );

    const hk = settings.hotkeys;
    const showRecText = Boolean(state.reproRecording || layout.showPrimaryLabels);
    const recBtnText = showRecText
      ? el("span", {
          class: "rl-btn-text",
          text: state.reproRecording
            ? `${((state.reproElapsedMs || 0) / 1000).toFixed(1)}s`
            : t("reproTool", "Repro"),
        })
      : null;
    if (state.reproRecording && recBtnText) {
      dockRecTimerEl = recBtnText;
    }

    const primaryTrack = el(
      "div",
      { class: "rl-seg-track", role: "group", "aria-label": t("primaryToolsAria", "Primary Tools") },
      [
        toolBtn({
          icon: "comment",
          iconOnly: !layout.showPrimaryLabels,
          label: layout.showPrimaryLabels ? t("commentTool", "Comment") : "",
          kbd: layout.showKbd ? formatHotkey(hk.comment) : "",
          active: mode === "comment",
          title: `${t("commentTool", "Comment")} (${formatHotkey(hk.comment)})`,
          onClick: () => actions.toggleMode("comment"),
        }),
        toolBtn({
          icon: "sliders",
          iconOnly: !layout.showPrimaryLabels,
          label: layout.showPrimaryLabels ? t("adjustTool", "Style") : "",
          kbd: layout.showKbd ? formatHotkey(hk.adjust) : "",
          active: mode === "adjust",
          title: `${t("modeAdjust", "Style Workbench")} (${formatHotkey(hk.adjust)})`,
          prefetch: "style",
          onClick: () => actions.toggleMode("adjust"),
        }),
        toolBtn({
          icon: "draw",
          iconOnly: !layout.showPrimaryLabels,
          label: layout.showPrimaryLabels ? t("drawTool", "Draw") : "",
          kbd: layout.showKbd ? formatHotkey(hk.draw) : "",
          active: mode === "draw",
          title: `${t("modeDraw", "Draw Studio")} (${formatHotkey(hk.draw)})`,
          prefetch: "draw",
          onClick: () => actions.toggleMode("draw"),
        }),
        el(
          "button",
          {
            class: `rl-tool-btn rl-rec-btn${!showRecText ? " is-icon" : ""}${state.reproRecording ? " is-recording" : mode === "repro-pick" ? " is-active" : ""}`,
            type: "button",
            title: state.reproRecording
              ? `${t("reproStopAttach", "Stop & Attach")} (${formatHotkey(hk.repro || "b")})`
              : `${t("toolReproTitle", "Record Bug Micro-Repro (3–8s + Trace)")} (${formatHotkey(hk.repro || "b")})`,
            "aria-label": state.reproRecording
              ? t("reproStopAttach", "Stop & Attach")
              : t("toolReproTitle", "Record Bug Micro-Repro (3–8s + Trace)"),
            "aria-pressed": String(Boolean(state.reproRecording || mode === "repro-pick")),
            onPointerenter: () => actions.prefetchChunk?.("repro"),
            onFocus: () => actions.prefetchChunk?.("repro"),
            onClick: () => {
              if (state.reproRecording) {
                actions.stopReproRecording();
              } else {
                actions.startReproRecording();
              }
            },
          },
          [
            state.reproRecording
              ? el("span", { class: "rl-rec-dot" })
              : svgIcon("record", 15),
            recBtnText,
            !state.reproRecording && layout.showKbd
              ? el("span", { class: "rl-kbd", text: formatHotkey(hk.repro || "b") })
              : null,
          ]
        ),
        !state.reproRecording
          ? el(
              "button",
              {
                class: `rl-tool-btn rl-replay-btn${!layout.showPrimaryLabels ? " is-icon" : ""}${state.replayBuffer && state.replayBuffer.issueCount > 0 ? " has-issues" : ""}`,
                type: "button",
                title: `${t("reproInstantReplayTitle", "Instant Replay: Save last 8s")} (Shift+${formatHotkey(hk.repro || "b")})`,
                "aria-label": t("reproSaveLast8s", "Save last 8s"),
                onPointerenter: () => actions.prefetchChunk?.("repro"),
                onFocus: () => actions.prefetchChunk?.("repro"),
                onClick: () => actions.captureInstantReplay(),
              },
              [
                svgIcon("replay", 14),
                layout.showPrimaryLabels ? el("span", { class: "rl-tool-label rl-mono", text: "8s" }) : null,
                state.replayBuffer && state.replayBuffer.issueCount > 0
                  ? el("span", { class: "rl-tool-dot is-danger", "aria-hidden": "true" })
                  : null,
              ]
            )
          : null,
      ]
    );

    const ledgerBtn = el(
      "button",
      {
        class: `rl-tool-btn has-count${ledgerOpen ? " is-passive" : ""}`,
        type: "button",
        title: `${t("toolLedger", "Pin Ledger")} (${formatHotkey(hk.ledger)})`,
        "aria-label": `${t("toolLedger", "Pin Ledger")} (${openCount})`,
        "aria-pressed": String(Boolean(ledgerOpen)),
        onPointerenter: () => actions.prefetchChunk?.("pins"),
        onFocus: () => actions.prefetchChunk?.("pins"),
        onClick: () => actions.toggleLedger(),
      },
      [svgIcon("ledger", 15), el("span", { class: "rl-count", text: String(openCount) })]
    );

    vpAnchorBtn = toolBtn({
      icon: "viewport",
      iconOnly: !layout.showVpTagText,
      label: layout.showVpTagText ? vpShortTag : "",
      passive: Boolean(viewportWidth || envActive || state.viewportMenuOpen),
      title: `${t("simStudioTitle", "States & WCAG Simulator")} (${formatHotkey(hk.states || "s")})`,
      onClick: () => actions.toggleEnvMenu(),
    });
    if (!layout.showVpTagText && (viewportWidth || envActive)) {
      vpAnchorBtn.appendChild(el("span", { class: "rl-tool-dot", "aria-hidden": "true" }));
    }

    const minBtn = toolBtn({
      icon: "minimize",
      iconOnly: true,
      title: t("toolbarHideTitle", "Hide toolbar"),
      onClick: () => actions.setMinimized(true),
    });

    if (layout.showGrip) {
      dockEl.appendChild(grip);
    }
    dockEl.appendChild(brand);
    dockEl.appendChild(primaryTrack);

    if (!layout.useOverflowMenu) {
      const groupBtn = toolBtn({
        icon: "group",
        iconOnly: true,
        active: mode === "group",
        title: `${t("toolGroup", "Multi-element group")} (${formatHotkey(hk.group)})`,
        onClick: () => actions.toggleMode("group"),
      });
      const rulerBtn = toolBtn({
        icon: "ruler",
        iconOnly: true,
        passive: rulerOn,
        title: `${t("toolRuler", "Optical Box-Model Ruler")} (${formatHotkey(hk.ruler)})`,
        onClick: () => actions.toggleRuler(),
      });
      const auditBtn = toolBtn({
        icon: "audit",
        iconOnly: true,
        active: mode === "audit",
        title: `${t("toolAudit", "Page A11y & Overflow Audit")} (${formatHotkey(hk.audit)})`,
        prefetch: "audit",
        onClick: () => actions.toggleMode("audit"),
      });
      const refBtn = toolBtn({
        icon: "layers",
        iconOnly: true,
        active: Boolean(state.referenceOpen || mode === "reference-snap"),
        passive: Boolean(!state.referenceOpen && state.referenceActive),
        title: `${t("toolReference", "Figma / Reference Overlay (Onion-Skin)")} (${formatHotkey(hk.reference || "o")})`,
        prefetch: "reference",
        onClick: () => actions.toggleReferenceOverlay(),
      });
      if (state.referenceActive) {
        refBtn.classList.add("has-ref-active");
      }
      const msDock = state.motionState || {};
      const motionBtn = toolBtn({
        icon: "motion",
        iconOnly: true,
        active: Boolean(state.motionOpen || msDock.paused || mode === "motion-pick"),
        passive: Boolean(!state.motionOpen && !msDock.paused && msDock.isModified),
        title: `${t("toolMotion", "Animation Inspector & Slow-Mo")} (${formatHotkey(hk.motion || "m")})`,
        prefetch: "motion",
        onClick: () => actions.toggleMotionInspector(),
      });
      if (msDock.isModified) {
        motionBtn.appendChild(
          el("span", {
            class: `rl-tool-dot${msDock.paused ? " is-danger" : ""}`,
            "aria-hidden": "true",
          })
        );
      }
      const diffBtn =
        baselineCount > 0
          ? el(
              "button",
              {
                class: `rl-tool-btn has-count has-diff-ready${activeDiffId ? " is-active" : ""}`,
                type: "button",
                title: t("toolVisualDiff", "Before / After Visual Diff ({n} baseline)", { n: baselineCount }),
                "aria-label": t("toolVisualDiff", "Before / After Visual Diff ({n} baseline)", { n: baselineCount }),
                "aria-pressed": String(Boolean(activeDiffId)),
                onPointerenter: () => actions.prefetchChunk?.("diff"),
                onFocus: () => actions.prefetchChunk?.("diff"),
                onClick: () => actions.toggleVisualDiff(),
              },
              [svgIcon("compare", 15), el("span", { class: "rl-count is-diff", text: String(baselineCount) })]
            )
          : null;
      const themeIcon =
        settings.theme === "light" ? "themeLight" : settings.theme === "hc" ? "themeHc" : "themeDark";
      const themeBtn = toolBtn({
        icon: themeIcon,
        iconOnly: true,
        title: t("toolThemeCycle", "Theme: {theme} (click to cycle)", {
          theme: themeDisplayName(settings.theme),
        }),
        onClick: () => actions.cycleTheme(),
      });
      const hideBtn = toolBtn({
        icon: pinsHidden ? "eyeOff" : "eye",
        iconOnly: true,
        passive: pinsHidden,
        title: `${t("eyeTitle", "Show/hide pins")} (${formatHotkey(hk.hidePins)})`,
        onClick: () => actions.togglePinsHidden(),
      });

      dockEl.appendChild(el("span", { class: "rl-divider" }));
      dockEl.appendChild(groupBtn);
      dockEl.appendChild(rulerBtn);
      dockEl.appendChild(auditBtn);
      dockEl.appendChild(refBtn);
      dockEl.appendChild(motionBtn);
      dockEl.appendChild(ledgerBtn);
      if (diffBtn) dockEl.appendChild(diffBtn);
      dockEl.appendChild(el("span", { class: "rl-divider" }));
      dockEl.appendChild(vpAnchorBtn);
      dockEl.appendChild(themeBtn);
      dockEl.appendChild(hideBtn);
      dockEl.appendChild(minBtn);
    } else {
      const overflowAct = getOverflowActivity({
        mode,
        rulerOn,
        referenceOpen: state.referenceOpen,
        referenceActive: state.referenceActive,
        motionOpen: state.motionOpen,
        motionActive: Boolean(state.motionState?.isModified),
        pinsHidden,
        activeDiffId,
        baselineCount,
      });
      moreAnchorBtn = el(
        "button",
        {
          class: `rl-tool-btn is-icon rl-more-btn${state.moreMenuOpen || overflowAct.hasActiveTool ? " is-passive" : ""}`,
          type: "button",
          title: t("dockMoreToolsTitle", "More Tools"),
          "aria-label": t("dockMoreToolsTitle", "More Tools"),
          "aria-expanded": String(Boolean(state.moreMenuOpen)),
          onClick: () => actions.toggleMoreMenu(),
        },
        [
          svgIcon("more", 15),
          overflowAct.hasActiveTool || overflowAct.hasPendingDiff
            ? el("span", {
                class: `rl-tool-dot${!overflowAct.hasActiveTool && overflowAct.hasPendingDiff ? " is-diff" : ""}`,
                "aria-hidden": "true",
              })
            : null,
        ]
      );

      dockEl.appendChild(ledgerBtn);
      dockEl.appendChild(vpAnchorBtn);
      dockEl.appendChild(moreAnchorBtn);
      dockEl.appendChild(minBtn);
    }
  }

  function render() {
    if (destroyed || magnetic.isDragging()) return;
    const state = store.getState();
    const { settings, mode, rulerOn, pinsHidden, minimized, pins, baselines, activeDiffId, ledgerOpen, viewportWidth } = state;
    const openCount = pins.filter((p) => !p.resolved && p.kind !== "draw").length;
    const baselineCount = Array.isArray(baselines) ? baselines.length : 0;

    dockEl.setAttribute("aria-label", t("toolbarAria", "Redline Atelier Toolbar"));

    if (minimized) {
      hudRefs = null;
      dockRecTimerEl = null;
      lastDockRenderKey = "";
      lastResolvedTier = "";
      lastLayoutVw = 0;
      wrap.style.display = "none";
      closeMenus();
      clear(puck);
      puck.style.display = "flex";
      puck.setAttribute("title", t("toolbarHiddenTitle", "Show toolbar"));
      puck.appendChild(el("span", { class: "rl-brand-mark" }, [svgIcon("brand", 13)]));
      puck.appendChild(el("span", { text: "Redline" }));
      if (openCount > 0) {
        puck.appendChild(el("span", { class: "rl-count", text: String(openCount) }));
      }
      return;
    }

    puck.style.display = "none";
    wrap.style.display = "flex";
    wrap.dataset.dock = settings.dock;

    const envActive = isEnvSimActive(state.envSim);
    const vpShortTag = state.envSim?.vision && state.envSim.vision !== "none"
      ? (state.envSim.vision === "blur" ? "Blur" : state.envSim.vision.slice(0, 4).toUpperCase())
      : state.envSim?.zoom > 1
        ? `${Math.round(state.envSim.zoom * 100)}%`
        : state.envSim?.textSpacing
          ? "1.4.12"
          : state.envSim?.colorScheme && state.envSim.colorScheme !== "auto"
            ? state.envSim.colorScheme === "dark" ? t("simSchemeDark", "Dark") : t("simSchemeLight", "Light")
            : viewportWidth
              ? `${viewportWidth}`
              : "";

    const primaryLabels = [
      t("commentTool", "Comment"),
      t("adjustTool", "Style"),
      t("drawTool", "Draw"),
      t("reproTool", "Repro"),
    ];
    const vw = getViewportWidth();
    const layoutArgs = {
      viewportWidth: vw,
      primaryLabels,
      hasDiff: baselineCount > 0,
      vpTag: vpShortTag,
      isRecording: Boolean(state.reproRecording),
      edgeMargin: vw <= 680 ? 12 : 20,
    };
    const nominalLayout = resolveDockLayout(layoutArgs);
    const isCornerDocked =
      !nominalLayout.centerHorizontalDock &&
      (settings.dock.endsWith("-left") || settings.dock.endsWith("-right"));
    const maxAllowed = Math.max(240, vw - (isCornerDocked ? 32 : 20));

    const dockKey = JSON.stringify([
      nominalLayout.tier,
      nominalLayout.compactMobile,
      nominalLayout.centerHorizontalDock,
      settings.dock,
      settings.theme,
      settings.lang,
      t.getLang(),
      t.hasLocale(t.getLang()),
      primaryLabels,
      settings.hotkeys,
      mode,
      rulerOn,
      pinsHidden,
      openCount,
      baselineCount,
      activeDiffId,
      ledgerOpen,
      viewportWidth,
      state.viewportMenuOpen,
      state.moreMenuOpen,
      state.reproRecording,
      Boolean(state.replayBuffer && state.replayBuffer.issueCount > 0),
      state.referenceOpen,
      state.referenceActive,
      state.referenceLocked,
      state.motionOpen,
      state.motionState,
      state.envSim,
      state.envSchemeRules,
      state.envReflow?.clippedCount || 0,
      state.envReflow?.horizontalOverflowPx || 0,
    ]);

    const cacheStillValid =
      dockKey === lastDockRenderKey &&
      dockEl.childElementCount > 0 &&
      !measureDockOverflow(maxAllowed) &&
      (lastResolvedTier === nominalLayout.tier || vw <= lastLayoutVw);

    if (cacheStillValid) {
      renderRibbon(state);
      if (state.reproRecording && dockRecTimerEl) {
        dockRecTimerEl.textContent = `${((state.reproElapsedMs || 0) / 1000).toFixed(1)}s`;
      }
      const activeLayout =
        lastResolvedTier && lastResolvedTier !== nominalLayout.tier
          ? resolveDockLayout({ ...layoutArgs, forcedTier: lastResolvedTier })
          : nominalLayout;
      if (!activeLayout.useOverflowMenu && state.moreMenuOpen) {
        closeMoreMenu();
        store.setState({ moreMenuOpen: false });
        return;
      }
      if (state.viewportMenuOpen) renderVpMenu(state);
      if (state.moreMenuOpen) renderMoreMenu(state, activeLayout);
      return;
    }

    let layout = nominalLayout;
    applyDockLayoutAttrs(layout);
    populateDockContents(state, layout, { openCount, baselineCount, envActive, vpShortTag });

    // Measured-DOM zero-clipping guard: if actual rendered width (e.g. fallback system font
    // under strict site CSP or OS text scaling) still exceeds the visible pane, step down tiers.
    for (let guard = 0; guard < 4; guard += 1) {
      const corner =
        !layout.centerHorizontalDock &&
        (settings.dock.endsWith("-left") || settings.dock.endsWith("-right"));
      const allowed = Math.max(240, vw - (corner ? 32 : 20));
      if (!measureDockOverflow(allowed)) break;
      const steppedTier = nextCompactTier(layout.tier);
      if (steppedTier) {
        layout = resolveDockLayout({ ...layoutArgs, forcedTier: steppedTier });
        applyDockLayoutAttrs(layout);
        populateDockContents(state, layout, { openCount, baselineCount, envActive, vpShortTag });
      } else if (!layout.compactMobile) {
        layout = { ...layout, compactMobile: true, centerHorizontalDock: true };
        applyDockLayoutAttrs(layout);
        break;
      } else {
        break;
      }
    }

    lastDockRenderKey = dockKey;
    lastResolvedTier = layout.tier;
    lastLayoutVw = vw;

    // Auto-close overflow tray if viewport expanded past mobile tier
    if (!layout.useOverflowMenu && state.moreMenuOpen) {
      closeMoreMenu();
      store.setState({ moreMenuOpen: false });
      return;
    }

    renderRibbon(state);
    renderVpMenu(state);
    renderMoreMenu(state, layout);
  }

  function toolBtn({ icon, label, kbd, iconOnly, active, passive, title, prefetch, onClick }) {
    const classes = ["rl-tool-btn"];
    if (iconOnly) classes.push("is-icon");
    if (active) classes.push("is-active");
    else if (passive) classes.push("is-passive");

    return el(
      "button",
      {
        class: classes.join(" "),
        type: "button",
        title: title || label || "",
        "aria-label": title || label || icon,
        "aria-pressed": String(Boolean(active || passive)),
        onPointerenter: prefetch ? () => actions.prefetchChunk?.(prefetch) : undefined,
        onFocus: prefetch ? () => actions.prefetchChunk?.(prefetch) : undefined,
        onClick,
      },
      [
        svgIcon(icon, 15),
        !iconOnly && label ? el("span", { class: "rl-btn-text", text: label }) : null,
        !iconOnly && kbd ? el("span", { class: "rl-kbd", text: kbd }) : null,
      ]
    );
  }

  const resizeScheduler = createFrameScheduler(() => {
    render();
  });
  const onViewportResize = () => {
    if (!destroyed) resizeScheduler.schedule();
  };
  let resizeObserver = null;
  if (typeof window !== "undefined") {
    window.addEventListener("resize", onViewportResize, { passive: true });
    window.visualViewport?.addEventListener?.("resize", onViewportResize, { passive: true });
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(onViewportResize);
      if (root instanceof Element) resizeObserver.observe(root);
      if (document.documentElement) resizeObserver.observe(document.documentElement);
    }
    if (document.fonts?.ready && typeof document.fonts.ready.then === "function") {
      document.fonts.ready.then(onViewportResize).catch(() => {});
    }
  }

  const unsub = store.subscribe(render);
  render();

  return {
    render,
    closeVpMenu: closeMenus,
    animateDockTo: (target) => magnetic.animateDockTo(target),
    isDragging: () => magnetic.isDragging(),
    destroy() {
      destroyed = true;
      resizeScheduler.cancel();
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("resize", onViewportResize);
        window.visualViewport?.removeEventListener?.("resize", onViewportResize);
      }
      magnetic.destroy();
      unsub();
      closeMenus();
      wrap.remove();
      puck.remove();
    },
  };
}
