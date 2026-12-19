import { el, clear, svgIcon, makeDraggable, installScrub, installInputScrub } from "./dom-builder.js";
import { quickLabel, cssPath } from "../core/dom.js";
import { inspectElementSource, formatSourceSummary } from "../core/component-source.js";
import { placePopover, roundPx } from "../core/geometry.js";
import { withOriginalElementState } from "../core/baseline-diff-meta.js";
import {
  parseColor,
  hexOf,
  effectiveBackgroundColor,
  evaluateLiveContrast,
} from "../core/color-a11y.js";
import {
  FONT_OPTIONS,
  parseNumeric,
  formatNumeric,
  rootFontSizePx,
  pxToRem,
  remToPx,
  cssPasteEntries,
  parseSimpleTransform,
  serializeSimpleTransform,
  createLivePatch,
  createHistoryStack,
} from "../core/css-engine.js";
import {
  GRID_COLUMN_PRESETS,
  GLASSMORPHISM_PRESETS,
  SHADOW_LAYER_PRESETS,
  collectPageTokenCatalog,
  suggestTokensForProp,
  findAccessibleColorToken,
  parseComputedTrackSizes,
  parseBackdropFilter,
  serializeBackdropFilter,
  parseShadowLayers,
  serializeShadowLayers,
  parseGridColumnTracks,
  serializeGridColumnTracks,
} from "../core/workbench-engine.js";
import {
  detectUtilityFramework,
  buildUtilityClassDiff,
  buildResponsiveStyleContext,
} from "../core/tailwind-diff.js";
import {
  INTERACTIVE_STATES,
  createElementStateController,
  buildPinSimState,
  formatSimStateSummary,
} from "../core/state-simulator.js";

const SVG_NS = "http://www.w3.org/2000/svg";

function buildAlignGlyph(kind) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("aria-hidden", "true");

  const rect = (x, y, w, h, opacity = 1) => {
    const r = document.createElementNS(SVG_NS, "rect");
    r.setAttribute("x", String(x));
    r.setAttribute("y", String(y));
    r.setAttribute("width", String(w));
    r.setAttribute("height", String(h));
    r.setAttribute("rx", "1");
    r.setAttribute("fill", "currentColor");
    if (opacity !== 1) r.setAttribute("opacity", String(opacity));
    svg.appendChild(r);
  };

  if (kind === "j-start") {
    rect(1.5, 2, 1.2, 12, 0.45);
    rect(4, 4, 3.2, 8);
    rect(8.5, 5, 3.2, 6);
  } else if (kind === "j-center") {
    rect(7.4, 1.5, 1.2, 13, 0.35);
    rect(3.5, 4, 3.5, 8);
    rect(9, 5, 3.5, 6);
  } else if (kind === "j-end") {
    rect(13.3, 2, 1.2, 12, 0.45);
    rect(4.3, 5, 3.2, 6);
    rect(8.8, 4, 3.2, 8);
  } else if (kind === "j-between") {
    rect(1.5, 2, 1.2, 12, 0.45);
    rect(13.3, 2, 1.2, 12, 0.45);
    rect(3.8, 4, 3, 8);
    rect(9.2, 4, 3, 8);
  } else if (kind === "j-around") {
    rect(3.2, 4, 3.2, 8);
    rect(9.6, 4, 3.2, 8);
    rect(1.5, 2, 1, 12, 0.3);
    rect(13.5, 2, 1, 12, 0.3);
  } else if (kind === "a-start") {
    rect(2, 1.5, 12, 1.2, 0.45);
    rect(4, 4, 3.2, 8);
    rect(8.8, 4, 3.2, 5.5);
  } else if (kind === "a-center") {
    rect(1.5, 7.4, 13, 1.2, 0.35);
    rect(4, 3.5, 3.2, 9);
    rect(8.8, 5, 3.2, 6);
  } else if (kind === "a-end") {
    rect(2, 13.3, 12, 1.2, 0.45);
    rect(4, 4, 3.2, 8);
    rect(8.8, 6.5, 3.2, 5.5);
  } else if (kind === "a-stretch") {
    rect(2, 1.5, 12, 1.2, 0.45);
    rect(2, 13.3, 12, 1.2, 0.45);
    rect(4, 3.8, 3.2, 8.4);
    rect(8.8, 3.8, 3.2, 8.4);
  }
  return svg;
}

function isFlexDisplay(disp) {
  const d = String(disp || "").toLowerCase();
  return d === "flex" || d === "inline-flex";
}

function isGridDisplay(disp) {
  const d = String(disp || "").toLowerCase();
  return d === "grid" || d === "inline-grid";
}

export function createStyleInspector(
  root,
  { t, onConfirm, onCancel, onToast, getEnvSim, onUpdateEnvSim, onLayoutOverlay, getViewportWidth, onFirstEdit }
) {
  let card = null;
  let cleanupDrag = null;
  let livePatch = null;
  let activeTarget = null;
  let refreshMetaFn = null;
  const stateCtrl = createElementStateController(document);

  function close(revert = true) {
    if (typeof onLayoutOverlay === "function") {
      onLayoutOverlay(null, false);
    }
    if (revert && livePatch) {
      livePatch.revert();
    }
    stateCtrl.clear();
    if (cleanupDrag) {
      cleanupDrag();
      cleanupDrag = null;
    }
    if (card) {
      card.remove();
      card = null;
    }
    livePatch = null;
    activeTarget = null;
    refreshMetaFn = null;
  }

  function open(target) {
    if (!target || target.nodeType !== 1) {
      close(true);
      return;
    }
    if (card && card.isConnected && activeTarget === target) {
      if (refreshMetaFn) refreshMetaFn();
      return;
    }
    close(true);
    activeTarget = target;
    stateCtrl.setTarget(target);
    livePatch = createLivePatch(target);
    if (typeof onFirstEdit === "function") {
      let editNotified = false;
      const notifyFirstEdit = () => {
        if (!editNotified) {
          editNotified = true;
          onFirstEdit();
        }
      };
      const rawSet = livePatch.set.bind(livePatch);
      const rawSetText = livePatch.setText.bind(livePatch);
      livePatch.set = (p, v) => {
        notifyFirstEdit();
        return rawSet(p, v);
      };
      livePatch.setText = (txt) => {
        notifyFirstEdit();
        return rawSetText(txt);
      };
    }
    const history = createHistoryStack(livePatch.snapshot());
    let tokens = collectPageTokenCatalog(target);
    const rootPx = rootFontSizePx();
    const label = quickLabel(target);
    const source = inspectElementSource(target, { fresh: true });
    const sourceSummary = formatSourceSummary(source);

    const initialDisplay = livePatch.getComputed("display");
    const targetClasses = Array.from(target.classList || []);
    const utilityDetect = detectUtilityFramework(targetClasses, target);
    let utilityModeEnabled = utilityDetect.detected;
    let activeTab = "visual"; // visual | layout | type
    let unit = "px"; // px | rem
    let searchQuery = "";
    let linkMargin = false;
    let linkPadding = false;
    let noteText = "";
    let layoutOverlayEnabled = isFlexDisplay(initialDisplay) || isGridDisplay(initialDisplay);
    let activeShadowLayerIdx = 0;
    let activeGridTrackIdx = 0;

    function getActiveResponsive() {
      const vw = typeof getViewportWidth === "function" ? getViewportWidth() : null;
      return buildResponsiveStyleContext(vw);
    }

    // Live contrast listeners updated in-place without tearing down focused inputs
    let contrastListeners = [];
    // Field sync hooks so 1-click WCAG Fix can update the color input/swatch in place
    let colorFieldControllers = new Map();
    // In-place sync hooks so :hover, px/rem, Dark/Light, Undo/Redo, Paste & presets never wipe .rl-pop-body
    let bodySyncCallbacks = [];

    function isNodeFocused(node) {
      if (!node) return false;
      if (document.activeElement === node) return true;
      const rootNode = typeof node.getRootNode === "function" ? node.getRootNode() : null;
      return Boolean(rootNode && rootNode.activeElement === node);
    }

    function syncBodyInPlace() {
      for (const fn of bodySyncCallbacks) {
        try {
          fn();
        } catch {
          // Ignore detached sync hook
        }
      }
      notifyContrastListeners();
    }

    function syncLayoutOverlay() {
      if (typeof onLayoutOverlay !== "function" || !activeTarget) return;
      const disp = livePatch.getComputed("display");
      const canShow = isFlexDisplay(disp) || isGridDisplay(disp);
      onLayoutOverlay(activeTarget, Boolean(layoutOverlayEnabled && canShow));
    }

    function computeElementContrast() {
      if (!activeTarget || !livePatch) return null;
      const fgStr = livePatch.getComputed("color");
      const bgRgb = effectiveBackgroundColor(activeTarget);
      const fontSizePx = parseFloat(livePatch.getComputed("font-size")) || 14;
      const fontWeight = parseInt(livePatch.getComputed("font-weight"), 10) || 400;
      const opacity = parseFloat(livePatch.getComputed("opacity"));
      const evaluation = evaluateLiveContrast(fgStr, bgRgb, {
        fontSizePx,
        fontWeight,
        opacity: Number.isFinite(opacity) ? opacity : 1,
      });
      if (!evaluation) return null;
      let tokenFix = null;
      if (!evaluation.aaPass) {
        tokenFix = findAccessibleColorToken("color", evaluation.bgHex, tokens, {
          minRatio: evaluation.thresholdAA,
          preferColor: evaluation.fgHex,
        });
      }
      return { ...evaluation, tokenFix };
    }

    function notifyContrastListeners() {
      if (!contrastListeners.length) return;
      const info = computeElementContrast();
      for (const fn of contrastListeners) {
        try {
          fn(info);
        } catch {
          // Ignore detached listener
        }
      }
    }

    card = el("section", {
      class: "rl-card is-workbench",
      role: "dialog",
      "aria-label": t("styleWorkbench", "Style Workbench"),
    });

    // Live CSS Paste anywhere on the workbench
    card.addEventListener("paste", (ev) => {
      const targetNode = ev.target;
      if (targetNode && (targetNode.tagName === "INPUT" || targetNode.tagName === "TEXTAREA")) {
        const text = ev.clipboardData?.getData("text/plain") || "";
        if (!text.includes(":")) return;
        const parsed = cssPasteEntries(text);
        if (parsed.length >= 2 || text.includes(";")) {
          ev.preventDefault();
          for (const entry of parsed) {
            livePatch.set(entry.prop, entry.value);
          }
          history.push(livePatch.snapshot());
          if (onToast) onToast(t("cssPastedApplied", "{n} adjustments applied", { n: parsed.length }));
          syncBodyInPlace();
          updateMeta();
          syncLayoutOverlay();
        }
        return;
      }
      const text = ev.clipboardData?.getData("text/plain") || "";
      const parsed = cssPasteEntries(text);
      if (parsed.length) {
        ev.preventDefault();
        for (const entry of parsed) {
          livePatch.set(entry.prop, entry.value);
        }
        history.push(livePatch.snapshot());
        if (onToast) onToast(t("cssPastedApplied", "{n} adjustments applied", { n: parsed.length }));
        syncBodyInPlace();
        updateMeta();
        syncLayoutOverlay();
      }
    });

    const diffBadge = el("span", { class: "rl-diff-badge", text: "0 Δ" });
    const undoBtn = el("button", {
      class: "rl-icon-btn",
      type: "button",
      title: t("undo", "Undo"),
      onClick: () => {
        const prev = history.undo();
        if (prev) {
          livePatch.applySnapshot(prev);
          syncBodyInPlace();
          updateMeta();
          syncLayoutOverlay();
        }
      },
    }, [svgIcon("undo", 14)]);

    const redoBtn = el("button", {
      class: "rl-icon-btn",
      type: "button",
      title: t("redo", "Redo"),
      onClick: () => {
        const next = history.redo();
        if (next) {
          livePatch.applySnapshot(next);
          syncBodyInPlace();
          updateMeta();
          syncLayoutOverlay();
        }
      },
    }, [svgIcon("redo", 14)]);

    const head = el("div", { class: "rl-pop-head" }, [
      el("div", { class: "rl-pop-title-wrap" }, [
        el("div", { class: "rl-pop-title", text: t("styleWorkbench", "Style Workbench") }),
        el("div", {
          class: "rl-pop-sub",
          title: source?.location || label,
          text: sourceSummary ? `${label} · ${sourceSummary}` : label,
        }),
      ]),
      el("div", { class: "rl-pop-actions" }, [
        diffBadge,
        undoBtn,
        redoBtn,
        el("button", {
          class: "rl-icon-btn",
          type: "button",
          title: t("close", "Close"),
          onClick: () => {
            close(true);
            if (onCancel) onCancel();
          },
        }, [svgIcon("close", 15)]),
      ]),
    ]);

    // Toolbar: Interactive States (:hover, :focus, :focus-visible, :active, :disabled) + px/rem toggle
    const forceWrap = el("div", {
      class: "rl-seg-sm rl-state-seg",
      role: "group",
      "aria-label": t("simStatesAria", "Force interactive states"),
    });
    const stateDiagEl = el("div", { class: "rl-state-diag", style: { display: "none" } });

    function updateStateDiagnostics() {
      const report = stateCtrl.getReport();
      if (!report.states.length) {
        stateDiagEl.style.display = "none";
        clear(stateDiagEl);
        return;
      }
      stateDiagEl.style.display = "flex";
      clear(stateDiagEl);
      const ruleText =
        report.totalRules > 0
          ? t("simMatchedRules", "{n} CSS rule(s) matched", { n: report.totalRules })
          : t("simNoMatchedRules", "0 CSS rules matched");
      stateDiagEl.appendChild(el("span", { class: "rl-mono", text: ruleText }));
      if (report.focusRing) {
        if (report.focusRing.hasVisibleRing) {
          stateDiagEl.appendChild(
            el("span", {
              class: "rl-state-ok",
              text: `· ${t("simFocusRingOk", "Focus ring")} (${report.focusRing.reason})`,
            })
          );
        } else {
          stateDiagEl.appendChild(
            el("span", {
              class: "rl-state-warn",
              text: `· ${t("simFocusRingMissing", "No visible focus ring (WCAG 2.4.7)")}`,
            })
          );
        }
      }
    }

    for (const st of INTERACTIVE_STATES) {
      const shortLabel = st === "focus-visible" ? ":focus-vis" : `:${st}`;
      const b = el("button", {
        class: "rl-seg-btn",
        type: "button",
        title: `:${st}`,
        "aria-label": t("simForceStateAria", "Force :{state} state", { state: st }),
        "aria-pressed": "false",
        text: shortLabel,
        onClick: () => {
          stateCtrl.toggle(st);
          const isOn = stateCtrl.has(st);
          b.classList.toggle("is-active", isOn);
          b.setAttribute("aria-pressed", String(isOn));
          updateStateDiagnostics();
          syncBodyInPlace();
          syncLayoutOverlay();
        },
      });
      forceWrap.appendChild(b);
    }

    const unitWrap = el("div", { class: "rl-seg-sm" });
    const pxBtn = el("button", {
      class: "rl-seg-btn is-active",
      type: "button",
      text: "px",
      onClick: () => {
        unit = "px";
        pxBtn.classList.add("is-active");
        remBtn.classList.remove("is-active");
        syncBodyInPlace();
      },
    });
    const remBtn = el("button", {
      class: "rl-seg-btn",
      type: "button",
      text: "rem",
      onClick: () => {
        unit = "rem";
        remBtn.classList.add("is-active");
        pxBtn.classList.remove("is-active");
        syncBodyInPlace();
      },
    });
    unitWrap.appendChild(pxBtn);
    unitWrap.appendChild(remBtn);

    // Quick Page Environment Toggles (Dark/Light, Zoom 200%, WCAG 1.4.12 Text Spacing)
    const envQuickBar = el("div", { class: "rl-env-quick-bar" });
    let envQuickBtns = null;
    function syncEnvQuickButtons() {
      if (!getEnvSim || !onUpdateEnvSim) {
        envQuickBar.style.display = "none";
        return;
      }
      const env = getEnvSim();
      const specs = [
        {
          label:
            env.colorScheme === "dark"
              ? t("simSchemeDark", "Dark")
              : env.colorScheme === "light"
                ? t("simSchemeLight", "Light")
                : t("simSchemeAuto", "Dark/Light"),
          active: env.colorScheme !== "auto",
          title: t("simSchemeCycleHint", "Cycle page color scheme (Auto → Dark → Light)"),
          run: () => {
            const cur = getEnvSim();
            const next = cur.colorScheme === "auto" ? "dark" : cur.colorScheme === "dark" ? "light" : "auto";
            onUpdateEnvSim({ colorScheme: next });
          },
        },
        {
          label: env.zoom === 2 ? "200%" : env.zoom === 1.5 ? "150%" : t("simZoom200Short", "Zoom 200%"),
          active: env.zoom > 1,
          title: t("simZoomHint", "Test WCAG 1.4.4 Resize Text / Zoom 200%"),
          run: () => {
            const cur = getEnvSim();
            const nextZoom = cur.zoom === 1 ? 2 : cur.zoom === 2 ? 1.5 : 1;
            onUpdateEnvSim({ zoom: nextZoom });
          },
        },
        {
          label: t("simTextSpacingShort", "WCAG 1.4.12"),
          active: Boolean(env.textSpacing),
          title: t("simTextSpacingHint", "Test WCAG 1.4.12 Text Spacing (1.5× line, 0.12em letter, 0.16em word)"),
          run: () => {
            const cur = getEnvSim();
            onUpdateEnvSim({ textSpacing: !cur.textSpacing });
          },
        },
      ];
      if (!envQuickBtns) {
        envQuickBtns = specs.map((spec) =>
          el("button", {
            class: `rl-env-pill-btn${spec.active ? " is-active" : ""}`,
            type: "button",
            title: spec.title,
            "aria-pressed": String(Boolean(spec.active)),
            text: spec.label,
            onClick: () => {
              spec.run();
              tokens = collectPageTokenCatalog(activeTarget);
              syncEnvQuickButtons();
              syncBodyInPlace();
              syncLayoutOverlay();
            },
          })
        );
        for (const btn of envQuickBtns) envQuickBar.appendChild(btn);
      } else {
        for (let i = 0; i < specs.length; i += 1) {
          const btn = envQuickBtns[i];
          const spec = specs[i];
          btn.textContent = spec.label;
          btn.classList.toggle("is-active", Boolean(spec.active));
          btn.setAttribute("aria-pressed", String(Boolean(spec.active)));
        }
      }
    }
    syncEnvQuickButtons();

    const twToggleBtn = el("button", {
      class: `rl-env-pill-btn rl-tw-toggle${utilityModeEnabled ? " is-active" : ""}`,
      type: "button",
      "aria-pressed": String(Boolean(utilityModeEnabled)),
      title: utilityDetect.detected
        ? t("wbUtilityDetectedHint", "{fw} detected ({n} classes) — include utility class diff in handoff", {
            fw: utilityDetect.framework === "unocss" ? "UnoCSS" : "Tailwind",
            n: utilityDetect.matchedClasses.length,
          })
        : t("wbUtilityToggleHint", "Toggle Tailwind / UnoCSS utility class diff output in handoff"),
      text: utilityDetect.framework === "unocss" ? "UnoCSS" : "Tailwind",
      onClick: () => {
        utilityModeEnabled = !utilityModeEnabled;
        twToggleBtn.classList.toggle("is-active", utilityModeEnabled);
        twToggleBtn.setAttribute("aria-pressed", String(Boolean(utilityModeEnabled)));
        updateMeta();
      },
    });

    const responsiveScopeBar = el("div", { class: "rl-resp-scope-bar", style: { display: "none" } });

    const toolbar = el("div", { class: "rl-insp-toolbar is-stacked" }, [
      forceWrap,
      stateDiagEl,
      responsiveScopeBar,
      el("div", { class: "rl-insp-toolbar-row" }, [envQuickBar, unitWrap]),
    ]);

    // 3-Tab Switcher
    const tabBtns = {};
    const tabsRow = el("div", { class: "rl-insp-tabs", role: "tablist" }, [
      makeTab("visual", t("tabVisual", "Visual")),
      makeTab("layout", t("tabLayout", "Layout")),
      makeTab("type", t("tabTypeFx", "Type & FX")),
    ]);

    function makeTab(id, title) {
      const btn = el("button", {
        class: `rl-tab-btn${activeTab === id ? " is-active" : ""}`,
        type: "button",
        role: "tab",
        text: title,
        onClick: () => {
          activeTab = id;
          for (const [k, node] of Object.entries(tabBtns)) {
            node.classList.toggle("is-active", k === id);
          }
          renderBody({ resetScroll: true });
        },
      });
      tabBtns[id] = btn;
      return btn;
    }

    // Global property search
    const searchInput = el("input", {
      class: "rl-input",
      type: "search",
      placeholder: t("searchProps", "Filter properties (e.g. padding, radius, shadow)…"),
      onInput: (ev) => {
        searchQuery = ev.target.value.trim().toLowerCase();
        renderBody({ resetScroll: true });
      },
    });
    const searchRow = el("div", { class: "rl-search-row rl-search-row-split" }, [searchInput, twToggleBtn]);

    const body = el("div", { class: "rl-pop-body" });

    // Footer with optional note + Cancel / Confirm
    const noteInput = el("input", {
      class: "rl-input",
      type: "text",
      placeholder: t("styleNotePlaceholder", "Optional note for agent…"),
      style: { flex: "1" },
      onInput: (ev) => {
        noteText = ev.target.value;
      },
    });

    const utilityPreviewEl = el("div", { class: "rl-tw-diff-bar", style: { display: "none" } });

    const confirmBtn = el("button", {
      class: "rl-btn is-primary is-sm",
      type: "button",
      onClick: () => {
        const changes = livePatch.diff();
        const edits = livePatch.editsObject();
        const forcedStates = stateCtrl.getStates();
        const pseudo = forcedStates.length === 1 ? `:${forcedStates[0]}` : "";
        const envSim = typeof getEnvSim === "function" ? getEnvSim() : null;
        const simState = buildPinSimState({ forcedStates, envSim });
        const stateSummary = simState ? formatSimStateSummary(simState) : "";
        const responsive = getActiveResponsive();
        const computedUtility = utilityModeEnabled
          ? buildUtilityClassDiff(changes, targetClasses, {
              rootPx,
              viewportWidth: responsive ? responsive.viewportWidth : null,
              pseudo,
              framework: utilityDetect.framework || "tailwind",
            })
          : null;
        const patchRef = livePatch;
        const afterSnap = patchRef && changes.length > 0 ? patchRef.snapshot() : null;
        const captureBefore = afterSnap
          ? async (captureFn) => {
              const targetEl = patchRef.element;
              if (!targetEl || targetEl.isConnected === false) return null;
              const waitPaint = () =>
                typeof requestAnimationFrame === "function"
                  ? new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
                  : Promise.resolve();
              return await withOriginalElementState(
                targetEl,
                async () => {
                  targetEl.style.setProperty("transition", "none", "important");
                  return await captureFn();
                },
                { waitPaint }
              );
            }
          : null;
        const rect = activeTarget.getBoundingClientRect();
        const payload = {
          kind: "style",
          tag: activeTarget?.tagName ? activeTarget.tagName.toLowerCase() : "",
          target: activeTarget,
          selector: cssPath(activeTarget),
          pseudo,
          label,
          component: source?.component || null,
          source,
          simState,
          viewportWidth: responsive ? responsive.viewportWidth : null,
          responsive: responsive || null,
          utilityDiff: computedUtility && computedUtility.hasUtilities ? computedUtility : null,
          comment:
            noteText.trim() ||
            (changes.length
              ? t("styleAdjustedComment", "Adjusted {n} style property(ies)", { n: changes.length })
              : stateSummary
                ? t("styleStateNote", "State inspection ({state})", { state: stateSummary })
                : t("styleInspectionNote", "Style inspection note")),
          changes,
          edits,
          captureBefore,
          revert: afterSnap ? () => patchRef.revert() : null,
          reapply: afterSnap ? () => patchRef.applySnapshot(afterSnap) : null,
          relX: 0.92,
          relY: 0.14,
          pageX: Math.round(rect.right + (window.scrollX || 0)),
          pageY: Math.round(rect.top + (window.scrollY || 0)),
        };
        close(false);
        if (onConfirm) onConfirm(payload);
      },
    }, [svgIcon("check", 13), el("span", { text: t("confirmPin", "Confirm & Pin") })]);

    const foot = el("div", { class: "rl-pop-foot", style: { flexDirection: "column", alignItems: "stretch", gap: "8px" } }, [
      utilityPreviewEl,
      noteInput,
      el("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center" } }, [
        el("button", {
          class: "rl-btn is-ghost is-sm",
          type: "button",
          text: t("cancelRevert", "Cancel & Revert"),
          onClick: () => {
            close(true);
            if (onCancel) onCancel();
          },
        }),
        confirmBtn,
      ]),
    ]);

    card.appendChild(head);
    card.appendChild(toolbar);
    card.appendChild(tabsRow);
    card.appendChild(searchRow);
    card.appendChild(body);
    card.appendChild(foot);
    root.appendChild(card);

    let lastRespKey = "";
    let lastUtilKey = "";
    function updateMeta() {
      const changes = livePatch.diff();
      const count = changes.length;
      diffBadge.textContent = `${count} Δ`;
      undoBtn.disabled = !history.canUndo();
      redoBtn.disabled = !history.canRedo();

      const responsive = getActiveResponsive();
      const respKey = responsive ? responsive.mediaQuery : "";
      if (respKey !== lastRespKey) {
        lastRespKey = respKey;
        if (responsive) {
          responsiveScopeBar.style.display = "flex";
          clear(responsiveScopeBar);
          responsiveScopeBar.appendChild(
            el("span", { class: "rl-resp-tag rl-mono", text: responsive.mediaQuery })
          );
          responsiveScopeBar.appendChild(
            el("span", {
              class: "rl-resp-note",
              text: t("wbResponsiveHandoffTag", "Responsive handoff active"),
            })
          );
        } else {
          responsiveScopeBar.style.display = "none";
          clear(responsiveScopeBar);
        }
      }

      if (utilityModeEnabled && count > 0) {
        const forcedStates = stateCtrl.getStates();
        const pseudo = forcedStates.length === 1 ? `:${forcedStates[0]}` : "";
        const uDiff = buildUtilityClassDiff(changes, targetClasses, {
          rootPx,
          viewportWidth: responsive ? responsive.viewportWidth : null,
          pseudo,
          framework: utilityDetect.framework || "tailwind",
        });
        const utilKey = uDiff.hasUtilities
          ? JSON.stringify([uDiff.framework, respKey, uDiff.replacements.slice(0, 6), uDiff.added.slice(0, 6)])
          : "";
        if (utilKey !== lastUtilKey) {
          lastUtilKey = utilKey;
          if (uDiff.hasUtilities) {
            utilityPreviewEl.style.display = "flex";
            clear(utilityPreviewEl);
            utilityPreviewEl.appendChild(
              el("div", { class: "rl-tw-diff-head" }, [
                el("span", {
                  class: "rl-tw-diff-label",
                  text: uDiff.framework === "unocss" ? "UnoCSS diff" : "Tailwind diff",
                }),
                responsive
                  ? el("span", { class: "rl-tw-diff-mq rl-mono", text: responsive.mediaQuery })
                  : null,
              ])
            );
            const list = el("div", { class: "rl-tw-diff-items rl-mono" });
            for (const rep of uDiff.replacements.slice(0, 6)) {
              list.appendChild(
                el("span", { class: "rl-tw-diff-entry", title: `${rep.from} → ${rep.to}` }, [
                  el("span", { class: "rl-tw-old", text: rep.from }),
                  el("span", { class: "rl-tw-arrow", text: "→" }),
                  el("span", { class: "rl-tw-new", text: rep.to }),
                ])
              );
            }
            for (const addCls of uDiff.added.slice(0, 6)) {
              list.appendChild(
                el("span", { class: "rl-tw-diff-entry", title: `+${addCls}` }, [
                  el("span", { class: "rl-tw-new", text: `+${addCls}` }),
                ])
              );
            }
            utilityPreviewEl.appendChild(list);
          } else {
            utilityPreviewEl.style.display = "none";
            clear(utilityPreviewEl);
          }
        }
      } else if (lastUtilKey !== "") {
        lastUtilKey = "";
        utilityPreviewEl.style.display = "none";
        clear(utilityPreviewEl);
      }
    }

    function applyProp(prop, val, commitHistory = true) {
      if (!livePatch) return;
      livePatch.set(prop, val);
      if (commitHistory) history.push(livePatch.snapshot());
      updateMeta();
      if (
        prop === "color" ||
        prop === "background-color" ||
        prop === "opacity" ||
        prop === "font-size" ||
        prop === "font-weight"
      ) {
        notifyContrastListeners();
      }
      if (
        prop === "display" ||
        prop === "flex-direction" ||
        prop === "flex-wrap" ||
        prop === "justify-content" ||
        prop === "align-items" ||
        prop === "justify-items" ||
        prop === "align-content" ||
        prop === "gap" ||
        prop === "row-gap" ||
        prop === "column-gap" ||
        prop === "grid-template-columns" ||
        prop === "grid-template-rows" ||
        prop.startsWith("padding") ||
        prop.startsWith("margin") ||
        prop === "width" ||
        prop === "height"
      ) {
        syncLayoutOverlay();
      }
    }

    function isChanged(prop) {
      return livePatch.diff().some((d) => d.prop === prop);
    }

    function currentEditOrComputed(prop) {
      const edits = livePatch.editsObject();
      if (edits && typeof edits[prop] === "string" && edits[prop]) {
        return edits[prop];
      }
      return livePatch.getComputed(prop);
    }

    function displayLength(prop) {
      const edits = livePatch.editsObject();
      if (edits && typeof edits[prop] === "string" && edits[prop].startsWith("var(")) {
        return edits[prop];
      }
      const raw = livePatch.getComputed(prop);
      const p = parseNumeric(raw);
      if (!p) return raw || "";
      if (unit === "rem" && p.unit === "px") {
        return formatNumeric(pxToRem(p.num, rootPx), "rem");
      }
      if (unit === "px" && p.unit === "rem") {
        return formatNumeric(remToPx(p.num, rootPx), "px");
      }
      return formatNumeric(p.num, p.unit || unit);
    }

    function normalizeLengthInput(raw) {
      const s = String(raw || "").trim();
      if (!s) return "";
      if (s.startsWith("var(")) return s;
      if (/^-?\d+(\.\d+)?$/.test(s)) return `${s}${unit}`;
      return s;
    }

    function matchesSearch(...keywords) {
      if (!searchQuery) return true;
      return keywords.some((k) => String(k).toLowerCase().includes(searchQuery));
    }

    function createTokenSuggestionBar(prop, getValue, onPickToken, { limit = 2 } = {}) {
      const wrap = el("div", { class: "rl-token-suggest", style: { display: "none" } });
      function update() {
        clear(wrap);
        const val = getValue();
        const res = suggestTokensForProp(prop, val, tokens, { rootPx, limit });
        if (res.activeToken) {
          wrap.style.display = "flex";
          wrap.appendChild(
            el("span", {
              class: "rl-token-active-pill rl-mono",
              title: res.activeToken.value ? `${res.activeToken.name}: ${res.activeToken.value}` : res.activeToken.varRef,
              text: `✓ ${res.activeToken.varRef}`,
            })
          );
          return;
        }
        if (!res.suggestions.length) {
          wrap.style.display = "none";
          return;
        }
        wrap.style.display = "flex";
        for (const sug of res.suggestions) {
          const tok = sug.token;
          const swatchDot =
            tok.category === "color"
              ? el("span", { class: "rl-token-dot", style: { background: tok.value } })
              : null;
          const valHint =
            tok.pxValue !== null ? ` (${Math.round(tok.pxValue)}px)` : "";
          const btn = el("button", {
            class: `rl-token-sug-btn rl-mono${sug.exact ? " is-exact" : ""}`,
            type: "button",
            title: t("wbUseTokenHint", "Replace hardcoded value with {token} ({val})", {
              token: tok.varRef,
              val: tok.value,
            }),
            onClick: () => {
              onPickToken(tok);
              update();
            },
          }, [
            swatchDot,
            el("span", { text: `${sug.deltaLabel} ${tok.varRef}${valHint}` }),
          ]);
          wrap.appendChild(btn);
        }
      }
      update();
      return { node: wrap, update };
    }

    function buildLiveContrastCard() {
      const sampleEl = el("div", { class: "rl-wcag-sample", text: "Aa" });
      const ratioEl = el("span", { class: "rl-wcag-ratio rl-mono", text: "—" });
      const sizeTagEl = el("span", { class: "rl-wcag-size", text: "" });
      const aaBadge = el("span", { class: "rl-wcag-badge", text: "AA" });
      const aaaBadge = el("span", { class: "rl-wcag-badge", text: "AAA" });
      const fixBtn = el("button", {
        class: "rl-btn is-sm rl-wcag-fix-btn",
        type: "button",
        style: { display: "none" },
      });

      let currentInfo = null;
      fixBtn.addEventListener("click", () => {
        if (!currentInfo) return;
        const targetVal = currentInfo.tokenFix
          ? currentInfo.tokenFix.token.varRef
          : currentInfo.fixAA?.after;
        if (!targetVal) return;
        applyProp("color", targetVal, true);
        const ctrl = colorFieldControllers.get("color");
        if (ctrl) ctrl.syncFromPatch();
        if (onToast) {
          onToast(
            t("wbContrastFixedToast", "Contrast fixed → {val}", { val: targetVal })
          );
        }
      });

      const cardNode = el("div", {
        class: "rl-wcag-card",
        "aria-live": "polite",
      }, [
        sampleEl,
        el("div", { class: "rl-wcag-meta" }, [
          el("div", { class: "rl-wcag-row" }, [
            ratioEl,
            aaBadge,
            aaaBadge,
          ]),
          sizeTagEl,
        ]),
        fixBtn,
      ]);

      const sync = (info) => {
        currentInfo = info;
        if (!info) {
          cardNode.style.display = "none";
          return;
        }
        cardNode.style.display = "flex";
        sampleEl.style.color = info.fgHex;
        sampleEl.style.background = info.bgHex;
        sampleEl.style.fontWeight = String(info.fontWeight || 600);
        ratioEl.textContent = info.ratioText;
        sizeTagEl.textContent = info.isLargeText
          ? t("wbContrastLargeMeta", "Large text ({px}px) · AA ≥ 3.0", { px: Math.round(info.fontSizePx) })
          : t("wbContrastNormalMeta", "Normal ({px}px) · AA ≥ 4.5", { px: Math.round(info.fontSizePx) });

        aaBadge.className = `rl-wcag-badge ${info.aaPass ? "is-pass" : "is-fail"}`;
        aaBadge.textContent = info.aaPass ? "AA ✓" : "AA ✕";
        aaaBadge.className = `rl-wcag-badge ${info.aaaPass ? "is-pass" : "is-dim"}`;
        aaaBadge.textContent = info.aaaPass ? "AAA ✓" : "AAA";

        if (!info.aaPass && (info.tokenFix || info.fixAA)) {
          fixBtn.style.display = "inline-flex";
          fixBtn.textContent = t("wbFixContrastAA", "Fix AA");
          fixBtn.title = info.tokenFix
            ? `${t("wbFixWithToken", "Fix AA ({tok})", { tok: info.tokenFix.token.name })} · ${info.tokenFix.ratio.toFixed(1)}:1`
            : `${info.fixAA.after} (${info.fixAA.ratioAfter}:1)`;
        } else {
          fixBtn.style.display = "none";
        }
      };

      contrastListeners.push(sync);
      sync(computeElementContrast());
      return cardNode;
    }

    function buildCompactContrastPill() {
      const pill = el("span", { class: "rl-wcag-pill rl-mono" });
      const sync = (info) => {
        if (!info) {
          pill.style.display = "none";
          return;
        }
        pill.style.display = "inline-flex";
        pill.className = `rl-wcag-pill rl-mono ${info.aaaPass ? "is-aaa" : info.aaPass ? "is-aa" : "is-fail"}`;
        pill.textContent = `${info.ratioText} · ${info.grade}`;
        pill.title = t("wbContrastLiveTitle", "Live WCAG contrast ({fg} on {bg})", {
          fg: info.fgHex,
          bg: info.bgHex,
        });
      };
      contrastListeners.push(sync);
      sync(computeElementContrast());
      return pill;
    }

    function numericField(prop, title, step = 1, opts = {}) {
      const registerList = Array.isArray(opts.syncList) ? opts.syncList : bodySyncCallbacks;
      const val = displayLength(prop);
      const labelNode = el("label", { class: `rl-field-label${isChanged(prop) ? " is-changed" : ""}` }, [
        el("span", { text: title }),
      ]);
      const input = el("input", {
        class: "rl-input rl-mono",
        type: "text",
        value: val,
      });

      const quickTokEntries = [];
      const syncQuickTokens = () => {
        const curRaw = currentEditOrComputed(prop);
        for (const entry of quickTokEntries) {
          entry.btn.classList.toggle("is-active", curRaw === entry.tok.varRef);
        }
      };

      const sugBar = createTokenSuggestionBar(
        prop,
        () => input.value,
        (tok) => {
          input.value = tok.varRef;
          applyProp(prop, tok.varRef, true);
          labelNode.classList.toggle("is-changed", isChanged(prop));
          syncQuickTokens();
        },
        { limit: opts.suggestLimit ?? 1 }
      );

      input.addEventListener("input", () => {
        sugBar.update();
      });
      input.addEventListener("change", () => {
        const normalized = normalizeLengthInput(input.value);
        applyProp(prop, normalized);
        labelNode.classList.toggle("is-changed", isChanged(prop));
        sugBar.update();
        syncQuickTokens();
      });

      installScrub(
        labelNode,
        () => {
          const p = parseNumeric(input.value) || parseNumeric(livePatch.getComputed(prop));
          return p ? p.num : 0;
        },
        (nextNum) => {
          const formatted = formatNumeric(nextNum, unit);
          input.value = formatted;
          applyProp(prop, formatted, false);
          labelNode.classList.toggle("is-changed", isChanged(prop));
          sugBar.update();
          syncQuickTokens();
        },
        () => (unit === "rem" ? 0.125 : step)
      );
      labelNode.addEventListener("pointerup", () => history.push(livePatch.snapshot()));

      let quickTokenRow = null;
      if (opts.quickTokens && opts.quickTokens.length > 0) {
        quickTokenRow = el(
          "div",
          { class: "rl-quick-tokens" },
          opts.quickTokens.slice(0, 6).map((tok) => {
            const btn = el("button", {
              class: `rl-quick-tok-btn rl-mono${currentEditOrComputed(prop) === tok.varRef ? " is-active" : ""}`,
              type: "button",
              title: `${tok.name}: ${tok.value}`,
              text: tok.name.replace(/^--/, ""),
              onClick: () => {
                input.value = tok.varRef;
                applyProp(prop, tok.varRef, true);
                labelNode.classList.toggle("is-changed", isChanged(prop));
                sugBar.update();
                syncQuickTokens();
              },
            });
            quickTokEntries.push({ tok, btn });
            return btn;
          })
        );
      }

      registerList.push(() => {
        if (!isNodeFocused(input)) {
          input.value = displayLength(prop);
        }
        labelNode.classList.toggle("is-changed", isChanged(prop));
        sugBar.update();
        syncQuickTokens();
      });

      return el("div", { class: "rl-field" }, [labelNode, input, sugBar.node, quickTokenRow]);
    }

    function colorField(prop, title) {
      const currentRaw = currentEditOrComputed(prop);
      const computed = livePatch.getComputed(prop);
      const parsed = parseColor(computed);
      const hex = parsed ? hexOf(parsed) : "#000000";
      const displayVal = currentRaw.startsWith("var(") ? currentRaw : hex;

      const labelNode = el("label", { class: `rl-field-label${isChanged(prop) ? " is-changed" : ""}` }, [
        el("span", { text: title }),
      ]);
      const swatch = el("input", {
        class: "rl-swatch-input",
        type: "color",
        value: hex,
      });
      const textIn = el("input", {
        class: "rl-input rl-mono",
        type: "text",
        value: displayVal,
      });

      const tokenChipEntries = [];
      const syncTokenChips = () => {
        const curRaw = currentEditOrComputed(prop);
        for (const entry of tokenChipEntries) {
          entry.btn.classList.toggle("is-active", curRaw === entry.tok.varRef);
        }
      };

      const sugBar = createTokenSuggestionBar(
        prop,
        () => textIn.value,
        (tok) => {
          textIn.value = tok.varRef;
          const pTok = parseColor(tok.value);
          if (pTok) swatch.value = hexOf(pTok);
          applyProp(prop, tok.varRef, true);
          labelNode.classList.toggle("is-changed", isChanged(prop));
          syncTokenChips();
        },
        { limit: 2 }
      );

      swatch.addEventListener("input", () => {
        textIn.value = swatch.value;
        applyProp(prop, swatch.value, false);
        labelNode.classList.toggle("is-changed", isChanged(prop));
        sugBar.update();
        syncTokenChips();
      });
      swatch.addEventListener("change", () => history.push(livePatch.snapshot()));

      textIn.addEventListener("input", () => {
        const v = textIn.value.trim();
        const p = parseColor(v);
        if (p) {
          swatch.value = hexOf(p);
          applyProp(prop, v, false);
        } else if (v.startsWith("var(") && v.endsWith(")")) {
          applyProp(prop, v, false);
          const compNow = parseColor(livePatch.getComputed(prop));
          if (compNow) swatch.value = hexOf(compNow);
        }
        labelNode.classList.toggle("is-changed", isChanged(prop));
        sugBar.update();
        syncTokenChips();
      });
      textIn.addEventListener("change", () => {
        const v = textIn.value.trim();
        applyProp(prop, v, true);
        const compNow = parseColor(livePatch.getComputed(prop));
        if (compNow) swatch.value = hexOf(compNow);
        labelNode.classList.toggle("is-changed", isChanged(prop));
        sugBar.update();
        syncTokenChips();
      });

      const syncFromPatch = () => {
        const nextRaw = currentEditOrComputed(prop);
        const nextComp = parseColor(livePatch.getComputed(prop));
        const nextHex = nextComp ? hexOf(nextComp) : "#000000";
        swatch.value = nextHex;
        if (!isNodeFocused(textIn)) {
          textIn.value = nextRaw.startsWith("var(") ? nextRaw : nextHex;
        }
        labelNode.classList.toggle("is-changed", isChanged(prop));
        sugBar.update();
        syncTokenChips();
      };
      colorFieldControllers.set(prop, { syncFromPatch });
      bodySyncCallbacks.push(syncFromPatch);

      const eyeBtn =
        typeof window.EyeDropper === "function"
          ? el("button", {
              class: "rl-icon-btn",
              type: "button",
              title: t("eyedropper", "Pick a color from the page"),
              onClick: async () => {
                try {
                  const picked = await new window.EyeDropper().open();
                  if (picked?.sRGBHex) {
                    swatch.value = picked.sRGBHex;
                    textIn.value = picked.sRGBHex;
                    applyProp(prop, picked.sRGBHex);
                    labelNode.classList.toggle("is-changed", isChanged(prop));
                    sugBar.update();
                    syncTokenChips();
                  }
                } catch {
                  // Cancelled eyedropper
                }
              },
            }, [svgIcon("eyedropper", 14)])
          : null;

      const tokenStrip =
        tokens.colorTokens.length > 0
          ? el(
              "div",
              { class: "rl-token-strip" },
              tokens.colorTokens.slice(0, 12).map((tok) => {
                const btn = el("button", {
                  class: `rl-token-chip${currentRaw === tok.varRef ? " is-active" : ""}`,
                  type: "button",
                  title: `${tok.name}: ${tok.value}`,
                  style: { background: tok.value },
                  onClick: () => {
                    textIn.value = tok.varRef;
                    const pTok = parseColor(tok.value);
                    if (pTok) swatch.value = hexOf(pTok);
                    applyProp(prop, tok.varRef);
                    labelNode.classList.toggle("is-changed", isChanged(prop));
                    sugBar.update();
                    syncTokenChips();
                  },
                });
                tokenChipEntries.push({ tok, btn });
                return btn;
              })
            )
          : null;

      const showLiveContrast = prop === "color" || prop === "background-color";
      let inlineContrastEl = null;
      if (showLiveContrast) {
        const ratioSpan = el("span", { class: "rl-color-wcag-ratio rl-mono", text: "--" });
        const gradeSpan = el("span", { class: "rl-color-wcag-grade rl-mono", text: "" });
        const quickFixBtn = el("button", {
          class: "rl-color-wcag-fix",
          type: "button",
          text: "AA",
          style: { display: "none" },
          onClick: () => {
            const cur = computeElementContrast();
            if (!cur || cur.aaPass) return;
            const targetVal = cur.tokenFix?.token?.varRef || cur.fixAA?.hex;
            if (!targetVal) return;
            applyProp("color", targetVal, true);
            const ctrl = colorFieldControllers.get("color");
            if (ctrl) ctrl.syncFromPatch();
            if (onToast) {
              onToast(
                t("wbContrastFixed", "Contrast fixed to {ratio}:1 ({val})", {
                  ratio: (cur.tokenFix?.ratio || cur.fixAA?.ratioAfter || 4.5).toFixed(1),
                  val: targetVal,
                })
              );
            }
          },
        });
        inlineContrastEl = el("span", { class: "rl-color-wcag-inline" }, [ratioSpan, gradeSpan, quickFixBtn]);
        const updateInlineContrast = (info) => {
          if (!info) {
            inlineContrastEl.style.display = "none";
            return;
          }
          inlineContrastEl.style.display = "inline-flex";
          ratioSpan.textContent = `${info.ratio.toFixed(1)}:1`;
          gradeSpan.textContent = info.aaaPass ? "AAA" : info.aaPass ? (info.isLargeText ? "AA Lg" : "AA") : "Fail";
          gradeSpan.className = `rl-color-wcag-grade rl-mono ${info.aaaPass ? "is-aaa" : info.aaPass ? "is-aa" : "is-fail"}`;
          const canFix = !info.aaPass && (info.tokenFix || info.fixAA);
          quickFixBtn.style.display = canFix ? "inline-flex" : "none";
          if (canFix) {
            const targetVal = info.tokenFix?.token?.varRef || info.fixAA?.hex;
            quickFixBtn.title = t("wbFixContrastHint", "Apply accessible color {val}", { val: targetVal });
          }
        };
        contrastListeners.push(updateInlineContrast);
        updateInlineContrast(computeElementContrast());
        labelNode.appendChild(inlineContrastEl);
      }

      return el("div", { class: "rl-field" }, [
        labelNode,
        el("div", { class: "rl-color-row" }, [swatch, textIn, eyeBtn]),
        sugBar.node,
        tokenStrip,
      ]);
    }

    function selectField(prop, title, options, onAfterChange = null) {
      const labelNode = el("label", { class: `rl-field-label${isChanged(prop) ? " is-changed" : ""}` }, [
        el("span", { text: title }),
      ]);
      const sel = el("select", {
        class: "rl-select",
        onChange: () => {
          applyProp(prop, sel.value);
          labelNode.classList.toggle("is-changed", isChanged(prop));
          if (onAfterChange) onAfterChange(sel.value);
        },
      });
      const optEls = [];
      for (const opt of options) {
        const val = typeof opt === "string" ? opt : opt.value;
        const text = typeof opt === "string" ? opt : opt.label;
        const o = el("option", { value: val, text });
        optEls.push({ val, o });
        sel.appendChild(o);
      }
      const syncSelect = () => {
        const curRaw = currentEditOrComputed(prop);
        const curComp = String(livePatch.getComputed(prop) || "");
        let matchedVal = null;
        for (const { val, o } of optEls) {
          const isMatch = Boolean(
            val && (curRaw === val || curComp.toLowerCase().includes(val.toLowerCase().split(",")[0].replace(/"/g, "")))
          );
          o.selected = isMatch;
          if (isMatch && matchedVal === null) matchedVal = val;
        }
        if (matchedVal !== null) sel.value = matchedVal;
        labelNode.classList.toggle("is-changed", isChanged(prop));
      };
      syncSelect();
      bodySyncCallbacks.push(syncSelect);
      return el("div", { class: "rl-field" }, [labelNode, sel]);
    }

    function buildVisualSections() {
      const nodes = [];

      // Direct Text Editor
      if (livePatch.canEditText && matchesSearch("text", "copy", "content", "label")) {
        const textInput = el("input", {
          class: "rl-input",
          type: "text",
          value: livePatch.getText() || "",
          onInput: () => {
            livePatch.setText(textInput.value);
            updateMeta();
          },
          onChange: () => history.push(livePatch.snapshot()),
        });
        bodySyncCallbacks.push(() => {
          if (!isNodeFocused(textInput)) {
            textInput.value = livePatch.getText() || "";
          }
        });
        nodes.push(
          el("div", { class: "rl-section" }, [
            el("div", { class: "rl-section-head", text: t("directText", "Text Content") }),
            textInput,
          ])
        );
      }

      // Color, Real Page Tokens & Live WCAG Contrast
      if (matchesSearch("color", "background", "fill", "opacity", "token", "contrast", "wcag")) {
        const opVal = Math.round((parseFloat(livePatch.getComputed("opacity")) || 1) * 100);
        const opReadout = el("span", { class: "rl-mono", text: `${opVal}%` });
        const opRange = el("input", {
          class: "rl-range",
          type: "range",
          min: "0",
          max: "100",
          value: String(opVal),
          onInput: () => {
            opReadout.textContent = `${opRange.value}%`;
            applyProp("opacity", String(Number(opRange.value) / 100), false);
          },
          onChange: () => history.push(livePatch.snapshot()),
        });

        const tokenCountBadge =
          tokens.all.length > 0
            ? el("span", {
                class: "rl-token-count rl-mono",
                text: t("wbTokensDetected", "{n} :root tokens", { n: tokens.all.length }),
              })
            : null;

        bodySyncCallbacks.push(() => {
          const nextOp = Math.round((parseFloat(livePatch.getComputed("opacity")) || 1) * 100);
          opRange.value = String(nextOp);
          opReadout.textContent = `${nextOp}%`;
          if (tokenCountBadge) {
            tokenCountBadge.textContent = t("wbTokensDetected", "{n} :root tokens", { n: tokens.all.length });
          }
        });

        nodes.push(
          el("div", { class: "rl-section" }, [
            el("div", { class: "rl-section-head" }, [
              el("span", { text: t("surfaceColor", "Color & Tokens") }),
              tokenCountBadge,
            ]),
            buildLiveContrastCard(),
            colorField("color", t("prop.color", "Text color")),
            colorField("background-color", t("prop.background-color", "Background")),
            el("div", { class: "rl-field" }, [
              el("div", { class: "rl-field-label" }, [el("span", { text: t("prop.opacity", "Opacity") }), opReadout]),
              el("div", { class: "rl-range-row" }, [opRange]),
            ]),
          ])
        );
      }

      // Border & Radius
      if (matchesSearch("border", "radius", "corner", "stroke", "token")) {
        nodes.push(
          el("div", { class: "rl-section" }, [
            el("div", { class: "rl-section-head", text: t("borderRadius", "Border & Radius") }),
            el("div", { class: "rl-grid-2" }, [
              numericField("border-radius", t("prop.border-radius", "Border radius"), 1, {
                quickTokens: tokens.radiusTokens,
              }),
              numericField("border-width", t("prop.border-width", "Border width")),
            ]),
            el("div", { class: "rl-grid-2" }, [
              selectField("border-style", t("prop.border-style", "Border style"), ["none", "solid", "dashed", "dotted"]),
              colorField("border-color", t("prop.border-color", "Border color")),
            ]),
          ])
        );
      }

      // Glassmorphism (backdrop-filter) Quick Controls
      if (matchesSearch("glass", "glassmorphism", "backdrop", "blur", "frosted", "filter", "saturate")) {
        const rawBackdrop = currentEditOrComputed("backdrop-filter") || livePatch.getComputed("-webkit-backdrop-filter");
        const glass = parseBackdropFilter(rawBackdrop);
        const glassStatusEl = el("span", {
          class: "rl-mono rl-glass-status",
          text: glass.enabled ? `${glass.blur}px · ${glass.saturate}%` : t("toggleOff", "Off"),
        });
        const glassSliderRefs = {};
        const glassPresetBtns = [];
        const syncGlassUi = () => {
          const serialized = serializeBackdropFilter(glass);
          glassStatusEl.textContent = glass.enabled ? `${glass.blur}px · ${glass.saturate}%` : t("toggleOff", "Off");
          for (const entry of glassPresetBtns) {
            const act =
              (entry.preset.value === "none" && !glass.enabled) ||
              (entry.preset.value !== "none" && serialized === entry.preset.value);
            entry.btn.classList.toggle("is-active", act);
          }
          for (const [k, ref] of Object.entries(glassSliderRefs)) {
            ref.range.value = String(glass[k]);
            ref.readout.textContent = `${glass[k]}${ref.unitSuffix}`;
          }
        };
        const commitGlass = (commitHistory = true) => {
          const val = serializeBackdropFilter(glass);
          applyProp("backdrop-filter", val, commitHistory);
          syncGlassUi();
        };

        const glassPresetRow = el(
          "div",
          { class: "rl-quick-tokens" },
          GLASSMORPHISM_PRESETS.map((preset) => {
            const isAct =
              (preset.value === "none" && !glass.enabled) ||
              (preset.value !== "none" && serializeBackdropFilter(glass) === preset.value);
            const btn = el("button", {
              class: `rl-quick-tok-btn rl-mono${isAct ? " is-active" : ""}`,
              type: "button",
              title: `backdrop-filter: ${preset.value}`,
              text: preset.label,
              onClick: () => {
                Object.assign(glass, parseBackdropFilter(preset.value));
                applyProp("backdrop-filter", preset.value, true);
                syncGlassUi();
              },
            });
            glassPresetBtns.push({ preset, btn });
            return btn;
          })
        );

        const mkGlassSlider = (key, lbl, min, max, unitSuffix) => {
          const valReadout = el("span", { class: "rl-mono", text: `${glass[key]}${unitSuffix}` });
          const range = el("input", {
            class: "rl-range",
            type: "range",
            min: String(min),
            max: String(max),
            value: String(glass[key]),
            onInput: () => {
              glass.enabled = true;
              glass[key] = Number(range.value);
              commitGlass(false);
            },
            onChange: () => {
              history.push(livePatch.snapshot());
              updateMeta();
            },
          });
          glassSliderRefs[key] = { range, readout: valReadout, unitSuffix };
          return el("div", { class: "rl-field" }, [
            el("div", { class: "rl-field-label" }, [el("span", { text: lbl }), valReadout]),
            el("div", { class: "rl-range-row" }, [range]),
          ]);
        };

        bodySyncCallbacks.push(() => {
          const nextRaw = currentEditOrComputed("backdrop-filter") || livePatch.getComputed("-webkit-backdrop-filter");
          Object.assign(glass, parseBackdropFilter(nextRaw));
          syncGlassUi();
        });

        nodes.push(
          el("div", { class: "rl-section" }, [
            el("div", { class: "rl-section-head" }, [
              el("span", { text: t("wbGlassmorphism", "Glassmorphism") }),
              glassStatusEl,
            ]),
            glassPresetRow,
            mkGlassSlider("blur", t("wbGlassBlur", "Backdrop blur"), 0, 40, "px"),
            el("div", { class: "rl-grid-2" }, [
              mkGlassSlider("saturate", t("wbGlassSaturate", "Saturate"), 50, 250, "%"),
              mkGlassSlider("brightness", t("wbGlassBrightness", "Brightness"), 60, 140, "%"),
            ]),
          ])
        );
      }

      // Multi-Layer Box-Shadow Builder (persistent section & controls — zero body wipes)
      if (matchesSearch("shadow", "elevation", "glow", "box-shadow", "layer", "inset", "token")) {
        let layers = parseShadowLayers(currentEditOrComputed("box-shadow"));
        if (activeShadowLayerIdx >= layers.length) activeShadowLayerIdx = Math.max(0, layers.length - 1);

        const commitLayers = (commitHistory = true) => {
          applyProp("box-shadow", serializeShadowLayers(layers), commitHistory);
        };

        const addLayerBtn = el("button", {
          class: "rl-btn is-sm",
          type: "button",
          text: "+ Layer",
          title: t("wbAddShadowLayer", "Add another box-shadow layer"),
          onClick: () => {
            if (layers.length >= 5) return;
            const nextDefault =
              layers.length === 0
                ? { enabled: true, inset: false, x: 0, y: 10, blur: 24, spread: -6, color: "#0f172a", opacity: 0.18 }
                : { enabled: true, inset: false, x: 0, y: 2, blur: 6, spread: -1, color: "#0f172a", opacity: 0.1 };
            layers.push(nextDefault);
            activeShadowLayerIdx = layers.length - 1;
            commitLayers(true);
            syncShadowSection(false);
          },
        });

        const presetBtns = [];
        const presetRow = el(
          "div",
          { class: "rl-quick-tokens" },
          SHADOW_LAYER_PRESETS.map((preset) => {
            const btn = el("button", {
              class: "rl-quick-tok-btn rl-mono",
              type: "button",
              title: preset.value,
              text: preset.label,
              onClick: () => {
                activeShadowLayerIdx = 0;
                applyProp("box-shadow", preset.value, true);
                syncShadowSection(true);
              },
            });
            presetBtns.push({ preset, btn });
            return btn;
          })
        );

        const shadowTokenBtns = [];
        const shadowTokenRow =
          tokens.shadowTokens.length > 0
            ? el(
                "div",
                { class: "rl-quick-tokens" },
                tokens.shadowTokens.slice(0, 4).map((tok) => {
                  const btn = el("button", {
                    class: "rl-quick-tok-btn rl-mono",
                    type: "button",
                    title: `${tok.name}: ${tok.value}`,
                    text: tok.varRef,
                    onClick: () => {
                      activeShadowLayerIdx = 0;
                      applyProp("box-shadow", tok.varRef, true);
                      syncShadowSection(true);
                    },
                  });
                  shadowTokenBtns.push({ tok, btn });
                  return btn;
                })
              )
            : null;

        const layerTabsEl = el("div", { class: "rl-shadow-layers-bar" });
        let layerTabBtns = [];

        const insetBtn = el("button", {
          class: "rl-btn is-sm",
          type: "button",
          text: "Inset",
          onClick: () => {
            const activeLayer = layers[activeShadowLayerIdx];
            if (!activeLayer) return;
            activeLayer.inset = !activeLayer.inset;
            commitLayers(true);
            syncShadowSection(false);
          },
        });

        const removeLayerBtn = el("button", {
          class: "rl-btn is-ghost is-sm",
          type: "button",
          text: t("remove", "Remove"),
          onClick: () => {
            if (!layers.length) return;
            layers.splice(activeShadowLayerIdx, 1);
            activeShadowLayerIdx = Math.max(0, activeShadowLayerIdx - 1);
            commitLayers(true);
            syncShadowSection(false);
          },
        });

        const layerInputs = {};
        const mkLayerNum = (key, lbl) => {
          const inp = el("input", {
            class: "rl-input rl-mono",
            type: "number",
            value: "0",
            onInput: () => {
              const activeLayer = layers[activeShadowLayerIdx];
              if (!activeLayer) return;
              activeLayer.enabled = true;
              activeLayer[key] = Number(inp.value) || 0;
              commitLayers(false);
            },
            onChange: () => {
              history.push(livePatch.snapshot());
              updateMeta();
            },
          });
          layerInputs[key] = inp;
          return el("div", { class: "rl-field" }, [el("span", { class: "rl-field-label", text: lbl }), inp]);
        };

        const colSwatch = el("input", {
          class: "rl-swatch-input",
          type: "color",
          value: "#0f172a",
          onInput: () => {
            const activeLayer = layers[activeShadowLayerIdx];
            if (!activeLayer) return;
            activeLayer.color = colSwatch.value;
            commitLayers(false);
          },
          onChange: () => {
            history.push(livePatch.snapshot());
            updateMeta();
          },
        });

        const alphaReadout = el("span", { class: "rl-mono", text: "20%" });
        const alphaRange = el("input", {
          class: "rl-range",
          type: "range",
          min: "0",
          max: "100",
          value: "20",
          onInput: () => {
            const activeLayer = layers[activeShadowLayerIdx];
            if (!activeLayer) return;
            activeLayer.opacity = Math.round(Number(alphaRange.value)) / 100;
            alphaReadout.textContent = `${alphaRange.value}%`;
            commitLayers(false);
          },
          onChange: () => {
            history.push(livePatch.snapshot());
            updateMeta();
          },
        });

        const editorWrap = el("div", { class: "rl-shadow-editor-wrap", style: { display: "none", flexDirection: "column", gap: "8px" } }, [
          el("div", { class: "rl-shadow-layer-header" }, [
            layerTabsEl,
            el("div", { class: "rl-shadow-layer-actions" }, [insetBtn, removeLayerBtn]),
          ]),
          el("div", { class: "rl-grid-2" }, [
            mkLayerNum("x", t("shadowSX", "Offset X")),
            mkLayerNum("y", t("shadowSY", "Offset Y")),
          ]),
          el("div", { class: "rl-grid-2" }, [
            mkLayerNum("blur", t("shadowBlur", "Blur")),
            mkLayerNum("spread", t("shadowSpread", "Spread")),
          ]),
          el("div", { class: "rl-shadow-color-row" }, [
            colSwatch,
            el("div", { class: "rl-field", style: { flex: "1" } }, [
              el("div", { class: "rl-field-label" }, [el("span", { text: t("prop.opacity", "Opacity") }), alphaReadout]),
              el("div", { class: "rl-range-row" }, [alphaRange]),
            ]),
          ]),
        ]);

        const syncShadowSection = (reparseFromPatch = true) => {
          const curShadowRaw = currentEditOrComputed("box-shadow");
          if (reparseFromPatch) {
            layers = parseShadowLayers(curShadowRaw);
          }
          if (activeShadowLayerIdx >= layers.length) activeShadowLayerIdx = Math.max(0, layers.length - 1);

          addLayerBtn.disabled = layers.length >= 5;
          for (const entry of presetBtns) {
            entry.btn.classList.toggle("is-active", curShadowRaw === entry.preset.value);
          }
          for (const entry of shadowTokenBtns) {
            entry.btn.classList.toggle("is-active", curShadowRaw === entry.tok.varRef);
          }

          if (layers.length === 0) {
            editorWrap.style.display = "none";
            return;
          }
          editorWrap.style.display = "flex";

          // Reconcile layer tabs in-place (reuse existing button nodes when count grows/shrinks)
          while (layerTabBtns.length < layers.length) {
            const idx = layerTabBtns.length;
            const btn = el("button", {
              class: "rl-shadow-layer-tab rl-mono",
              type: "button",
              onClick: () => {
                activeShadowLayerIdx = idx;
                syncShadowSection(false);
              },
            });
            layerTabBtns.push(btn);
            layerTabsEl.appendChild(btn);
          }
          while (layerTabBtns.length > layers.length) {
            const removed = layerTabBtns.pop();
            removed.remove();
          }
          for (let idx = 0; idx < layers.length; idx += 1) {
            const layer = layers[idx];
            const btn = layerTabBtns[idx];
            btn.classList.toggle("is-active", idx === activeShadowLayerIdx);
            btn.classList.toggle("is-muted", layer.enabled === false);
            btn.textContent = `${layer.inset ? "in:" : ""}L${idx + 1}`;
            btn.title = `Layer ${idx + 1}: ${layer.x}px ${layer.y}px ${layer.blur}px ${layer.spread}px`;
          }

          const activeLayer = layers[activeShadowLayerIdx] || layers[0];
          insetBtn.classList.toggle("is-primary", Boolean(activeLayer.inset));
          for (const k of ["x", "y", "blur", "spread"]) {
            if (!isNodeFocused(layerInputs[k])) {
              layerInputs[k].value = String(activeLayer[k]);
            }
          }
          colSwatch.value = activeLayer.color || "#0f172a";
          const alphaPct = Math.round((Number(activeLayer.opacity) ?? 0.2) * 100);
          alphaReadout.textContent = `${alphaPct}%`;
          alphaRange.value = String(alphaPct);
        };

        syncShadowSection(false);
        bodySyncCallbacks.push(() => syncShadowSection(true));

        nodes.push(
          el("div", { class: "rl-section" }, [
            el("div", { class: "rl-section-head" }, [
              el("span", { text: t("elevationShadow", "Elevation Shadow") }),
              addLayerBtn,
            ]),
            presetRow,
            shadowTokenRow,
            editorWrap,
          ])
        );
      }

      return nodes;
    }

    function buildLayoutSections() {
      const nodes = [];

      // Visual Flex & CSS Grid Studio (persistent section shell + in-place flow sync — zero body wipes)
      if (matchesSearch("display", "flex", "grid", "gap", "align", "justify", "position", "z-index", "overflow", "tracks", "columns")) {
        const tracksToggleBtn = el("button", {
          class: `rl-tracks-toggle${layoutOverlayEnabled ? " is-active" : ""}`,
          type: "button",
          "aria-pressed": String(Boolean(layoutOverlayEnabled)),
          title: t("wbToggleTracksTitle", "Toggle live Flex / Grid tracks overlay on page"),
          onClick: () => {
            layoutOverlayEnabled = !layoutOverlayEnabled;
            syncLayoutOverlay();
            syncTracksBtn();
          },
        });
        const syncTracksBtn = () => {
          const disp = String(livePatch.getComputed("display") || "block").toLowerCase();
          const hasTracks = isFlexDisplay(disp) || isGridDisplay(disp);
          tracksToggleBtn.style.display = hasTracks ? "" : "none";
          tracksToggleBtn.classList.toggle("is-active", Boolean(layoutOverlayEnabled));
          tracksToggleBtn.setAttribute("aria-pressed", String(Boolean(layoutOverlayEnabled)));
          tracksToggleBtn.textContent = layoutOverlayEnabled
            ? t("wbTracksOn", "Tracks ON")
            : t("wbTracksOff", "Tracks OFF");
        };

        // Visual Display Mode Switcher
        const modeOpts = [
          { val: "block", label: "Block" },
          { val: "flex", label: "Flex" },
          { val: "grid", label: "Grid" },
          { val: "inline-flex", label: "In-Flex" },
          { val: "none", label: "None" },
        ];
        const modeBtns = [];
        const modeSeg = el(
          "div",
          { class: "rl-seg-sm rl-layout-mode-seg" },
          modeOpts.map((opt) => {
            const btn = el("button", {
              class: "rl-seg-btn",
              type: "button",
              text: opt.label,
              onClick: () => {
                applyProp("display", opt.val, true);
                if (isFlexDisplay(opt.val) || isGridDisplay(opt.val)) {
                  layoutOverlayEnabled = true;
                  if (opt.val === "grid" && (!livePatch.getComputed("grid-template-columns") || livePatch.getComputed("grid-template-columns") === "none")) {
                    applyProp("grid-template-columns", "repeat(2, minmax(0, 1fr))", true);
                  }
                }
                syncLayoutOverlay();
                syncLayoutSection();
              },
            });
            modeBtns.push({ opt, btn });
            return btn;
          })
        );

        const flowHost = el("div", { style: { display: "contents" } });
        let renderedFlowKind = null;
        let flowSyncFns = [];

        const buildIconMatrix = (prop, title, items, syncList) => {
          const fieldLbl = el("span", { class: `rl-field-label${isChanged(prop) ? " is-changed" : ""}`, text: title });
          const matrixBtns = [];
          const syncMatrix = () => {
            const curVal = String(livePatch.getComputed(prop) || "").toLowerCase();
            for (const entry of matrixBtns) {
              const active = curVal === entry.item.val || (entry.item.alias && curVal === entry.item.alias);
              entry.btn.classList.toggle("is-active", Boolean(active));
              entry.btn.setAttribute("aria-pressed", String(Boolean(active)));
            }
            fieldLbl.classList.toggle("is-changed", isChanged(prop));
          };
          const row = el(
            "div",
            { class: "rl-align-matrix", role: "group", "aria-label": title },
            items.map((item) => {
              const btn = el("button", {
                class: "rl-align-btn",
                type: "button",
                title: `${prop}: ${item.val}`,
                "aria-label": `${title}: ${item.val}`,
                "aria-pressed": "false",
                onClick: () => {
                  applyProp(prop, item.val, true);
                  syncMatrix();
                },
              }, [item.glyph ? buildAlignGlyph(item.glyph) : el("span", { class: "rl-mono", text: item.text })]);
              matrixBtns.push({ btn, item });
              return btn;
            })
          );
          syncMatrix();
          syncList.push(syncMatrix);
          return el("div", { class: "rl-field" }, [fieldLbl, row]);
        };

        const mountFlexFlow = () => {
          clear(flowHost);
          flowSyncFns = [];
          const dirLbl = el("span", {
            class: "rl-field-label",
            text: t("wbFlexDirWrap", "Direction & Wrap"),
          });
          const dirBtns = [];
          const wrapBtn = el("button", {
            class: "rl-btn is-sm",
            type: "button",
            title: "flex-wrap: wrap / nowrap",
            text: t("wbWrap", "Wrap"),
            onClick: () => {
              const curWrap = String(livePatch.getComputed("flex-wrap") || "nowrap").toLowerCase() === "wrap";
              applyProp("flex-wrap", curWrap ? "nowrap" : "wrap", true);
              syncFlexDirWrap();
            },
          });
          const dirDefs = [
            { val: "row", text: "→", title: "row" },
            { val: "column", text: "↓", title: "column" },
            { val: "row-reverse", text: "←", title: "row-reverse" },
            { val: "column-reverse", text: "↑", title: "column-reverse" },
          ];
          const dirRow = el("div", { class: "rl-flex-dir-row" }, [
            el(
              "div",
              { class: "rl-seg-sm", style: { flex: "1", display: "grid", gridTemplateColumns: "repeat(4, 1fr)" } },
              dirDefs.map((d) => {
                const btn = el("button", {
                  class: "rl-seg-btn rl-mono",
                  type: "button",
                  title: `flex-direction: ${d.title}`,
                  text: d.text,
                  onClick: () => {
                    applyProp("flex-direction", d.val, true);
                    syncFlexDirWrap();
                  },
                });
                dirBtns.push({ val: d.val, btn });
                return btn;
              })
            ),
            wrapBtn,
          ]);
          const syncFlexDirWrap = () => {
            const curDir = String(livePatch.getComputed("flex-direction") || "row").toLowerCase();
            const wrapOn = String(livePatch.getComputed("flex-wrap") || "nowrap").toLowerCase() === "wrap";
            wrapBtn.classList.toggle("is-primary", wrapOn);
            for (const entry of dirBtns) {
              entry.btn.classList.toggle("is-active", curDir === entry.val);
            }
            dirLbl.classList.toggle("is-changed", isChanged("flex-direction"));
          };
          syncFlexDirWrap();
          flowSyncFns.push(syncFlexDirWrap);

          flowHost.appendChild(el("div", { class: "rl-field" }, [dirLbl, dirRow]));
          flowHost.appendChild(
            el("div", { class: "rl-grid-2" }, [
              buildIconMatrix("justify-content", t("prop.justify-content", "Justify"), [
                { val: "flex-start", alias: "start", glyph: "j-start" },
                { val: "center", glyph: "j-center" },
                { val: "flex-end", alias: "end", glyph: "j-end" },
                { val: "space-between", glyph: "j-between" },
                { val: "space-around", glyph: "j-around" },
              ], flowSyncFns),
              buildIconMatrix("align-items", t("prop.align-items", "Align"), [
                { val: "flex-start", alias: "start", glyph: "a-start" },
                { val: "center", glyph: "a-center" },
                { val: "flex-end", alias: "end", glyph: "a-end" },
                { val: "stretch", alias: "normal", glyph: "a-stretch" },
              ], flowSyncFns),
            ])
          );
          flowHost.appendChild(numericField("gap", t("prop.gap", "Gap"), 1, { quickTokens: tokens.spacingTokens, syncList: flowSyncFns }));
        };

        const mountGridFlow = () => {
          clear(flowHost);
          flowSyncFns = [];

          let gridModel = parseGridColumnTracks(currentEditOrComputed("grid-template-columns"));
          const trackReadoutEl = el("span", { class: "rl-grid-track-readout rl-mono" });
          const colsInput = el("input", {
            class: "rl-input rl-mono",
            type: "text",
            placeholder: "repeat(2, minmax(0, 1fr))",
            onChange: () => {
              applyProp("grid-template-columns", colsInput.value.trim(), true);
              syncGridBuilder(true);
            },
          });

          const commitGridModel = (nextModel, commitHistory = true, syncUi = true) => {
            const cssVal = serializeGridColumnTracks(nextModel);
            applyProp("grid-template-columns", cssVal, commitHistory);
            if (!isNodeFocused(colsInput)) colsInput.value = cssVal;
            if (syncUi) syncGridBuilder(false);
          };

          const gridPresetBtns = [];
          const presetsRow = el(
            "div",
            { class: "rl-quick-tokens" },
            GRID_COLUMN_PRESETS.map((preset) => {
              const btn = el("button", {
                class: "rl-quick-tok-btn rl-mono",
                type: "button",
                title: preset.value,
                text: preset.label,
                onClick: () => {
                  activeGridTrackIdx = 0;
                  applyProp("grid-template-columns", preset.value, true);
                  syncGridBuilder(true);
                },
              });
              gridPresetBtns.push({ preset, btn });
              return btn;
            })
          );

          // Persistent visual tracks builder (reconciles track pills in-place)
          const trackStripEl = el("div", { class: "rl-grid-visual-strip" });
          const trackPillBtns = [];
          const addTrackBtn = el("button", {
            class: "rl-grid-visual-add rl-mono",
            type: "button",
            title: t("wbAddGridCol", "Add column track"),
            text: "+",
            onClick: () => {
              if (gridModel.mode !== "tracks" || gridModel.tracks.length >= 8) return;
              gridModel.tracks.push({ value: 1, unit: "fr" });
              activeGridTrackIdx = gridModel.tracks.length - 1;
              commitGridModel(gridModel, true, true);
            },
          });
          trackStripEl.appendChild(addTrackBtn);

          const trackTagEl = el("span", { class: "rl-grid-track-tag rl-mono", text: "C1" });
          const trackValInput = el("input", {
            class: "rl-input rl-mono",
            type: "number",
            min: "0.25",
            placeholder: "auto",
            onInput: () => {
              const selTrack = gridModel.tracks?.[activeGridTrackIdx];
              const n = Number(trackValInput.value);
              if (selTrack && Number.isFinite(n) && n > 0) {
                selTrack.value = n;
                commitGridModel(gridModel, false, false);
                syncTrackReadoutAndPills();
              }
            },
            onChange: () => {
              history.push(livePatch.snapshot());
              updateMeta();
              syncTrackReadoutAndPills();
            },
          });
          const trackUnitOpts = [];
          const trackUnitSelect = el(
            "select",
            {
              class: "rl-select rl-mono",
              onChange: () => {
                const selTrack = gridModel.tracks?.[activeGridTrackIdx];
                if (!selTrack) return;
                const nextU = trackUnitSelect.value;
                selTrack.unit = nextU;
                if (nextU === "fr" && selTrack.value > 10) selTrack.value = 1;
                if (nextU === "px" && selTrack.value < 20) selTrack.value = 200;
                if (nextU === "%" && (selTrack.value < 5 || selTrack.value > 100)) selTrack.value = 33;
                commitGridModel(gridModel, true, true);
              },
            },
            ["fr", "px", "%", "auto"].map((u) => {
              const o = el("option", { value: u, text: u });
              trackUnitOpts.push({ u, o });
              return o;
            })
          );
          const removeTrackBtn = el("button", {
            class: "rl-btn is-ghost is-sm",
            type: "button",
            title: t("wbRemoveGridCol", "Remove selected column track"),
            text: "×",
            onClick: () => {
              if (gridModel.mode !== "tracks" || gridModel.tracks.length <= 1) return;
              gridModel.tracks.splice(activeGridTrackIdx, 1);
              activeGridTrackIdx = Math.max(0, activeGridTrackIdx - 1);
              commitGridModel(gridModel, true, true);
            },
          });
          const tracksBuilderWrap = el("div", { class: "rl-grid-builder", style: { display: "none" } }, [
            trackStripEl,
            el("div", { class: "rl-grid-track-editor" }, [
              trackTagEl,
              trackValInput,
              trackUnitSelect,
              removeTrackBtn,
            ]),
          ]);

          // Persistent auto-fit / auto-fill builder
          const autoModeLabel = el("span", { text: "auto-fit min width" });
          const minReadout = el("span", { class: "rl-mono", text: "220px" });
          const minRange = el("input", {
            class: "rl-range",
            type: "range",
            min: "80",
            max: "420",
            step: "10",
            value: "220",
            onInput: () => {
              gridModel.minWidth = Number(minRange.value) || 220;
              minReadout.textContent = `${gridModel.minWidth}px`;
              commitGridModel(gridModel, false, false);
              syncTrackReadoutAndPills();
            },
            onChange: () => {
              history.push(livePatch.snapshot());
              updateMeta();
            },
          });
          const autoFitWrap = el("div", { class: "rl-grid-builder", style: { display: "none" } }, [
            el("div", { class: "rl-field-label" }, [autoModeLabel, minReadout]),
            el("div", { class: "rl-range-row" }, [minRange]),
          ]);

          const syncTrackReadoutAndPills = () => {
            const curColsComputed = livePatch.getComputed("grid-template-columns");
            const parsedCols = parseComputedTrackSizes(curColsComputed);
            trackReadoutEl.textContent = parsedCols.length
              ? `${parsedCols.length} cols: ${parsedCols.map((n) => `${Math.round(n)}px`).join(" · ")}`
              : curColsComputed || "none";
            if (gridModel.mode === "tracks") {
              for (let idx = 0; idx < gridModel.tracks.length && idx < trackPillBtns.length; idx += 1) {
                const tr = gridModel.tracks[idx];
                const btn = trackPillBtns[idx];
                const weight = tr.unit === "fr" ? Math.max(0.35, Number(tr.value) || 1) : tr.unit === "px" ? Math.max(0.4, (Number(tr.value) || 120) / 140) : 0.7;
                const lbl = tr.unit === "auto" ? "auto" : `${tr.value}${tr.unit}`;
                btn.classList.toggle("is-active", idx === activeGridTrackIdx);
                btn.style.flexGrow = String(Math.round(weight * 100) / 100);
                btn.title = `Column ${idx + 1}: ${lbl}`;
                btn.textContent = lbl;
              }
            }
          };

          const gapTokenBtns = [];
          const syncGridBuilder = (reparse = true) => {
            const curColsVal = currentEditOrComputed("grid-template-columns");
            if (reparse) {
              gridModel = parseGridColumnTracks(curColsVal);
            }
            if (!isNodeFocused(colsInput)) colsInput.value = curColsVal;
            for (const entry of gridPresetBtns) {
              entry.btn.classList.toggle("is-active", curColsVal === entry.preset.value);
            }
            const curGapVal = currentEditOrComputed("gap");
            for (const entry of gapTokenBtns) {
              entry.btn.classList.toggle("is-active", curGapVal === entry.tok.varRef);
            }

            if (gridModel.mode === "tracks" && gridModel.tracks.length > 0) {
              if (activeGridTrackIdx >= gridModel.tracks.length) activeGridTrackIdx = gridModel.tracks.length - 1;
              tracksBuilderWrap.style.display = "";
              autoFitWrap.style.display = "none";
              while (trackPillBtns.length < gridModel.tracks.length) {
                const idx = trackPillBtns.length;
                const btn = el("button", {
                  class: "rl-grid-visual-col rl-mono",
                  type: "button",
                  onClick: () => {
                    activeGridTrackIdx = idx;
                    syncGridBuilder(false);
                  },
                });
                trackPillBtns.push(btn);
                trackStripEl.insertBefore(btn, addTrackBtn);
              }
              while (trackPillBtns.length > gridModel.tracks.length) {
                const removed = trackPillBtns.pop();
                removed.remove();
              }
              addTrackBtn.style.display = gridModel.tracks.length < 8 ? "" : "none";

              const selTrack = gridModel.tracks[activeGridTrackIdx] || gridModel.tracks[0];
              trackTagEl.textContent = `C${activeGridTrackIdx + 1}`;
              trackValInput.step = selTrack.unit === "fr" ? "0.25" : "10";
              trackValInput.disabled = selTrack.unit === "auto";
              if (!isNodeFocused(trackValInput)) {
                trackValInput.value = selTrack.unit === "auto" ? "" : String(selTrack.value);
              }
              for (const entry of trackUnitOpts) {
                entry.o.selected = selTrack.unit === entry.u;
              }
              trackUnitSelect.value = selTrack.unit;
              removeTrackBtn.disabled = gridModel.tracks.length <= 1;
            } else if (gridModel.mode === "auto-fit" || gridModel.mode === "auto-fill") {
              tracksBuilderWrap.style.display = "none";
              autoFitWrap.style.display = "";
              autoModeLabel.textContent = `${gridModel.mode} min width`;
              minReadout.textContent = `${gridModel.minWidth}px`;
              minRange.value = String(gridModel.minWidth);
            } else {
              tracksBuilderWrap.style.display = "none";
              autoFitWrap.style.display = "none";
            }

            syncTrackReadoutAndPills();
          };

          const gapTokensRow =
            tokens.spacingTokens.length > 0
              ? el(
                  "div",
                  { class: "rl-quick-tokens" },
                  tokens.spacingTokens.slice(0, 6).map((tok) => {
                    const btn = el("button", {
                      class: "rl-quick-tok-btn rl-mono",
                      type: "button",
                      title: `gap: ${tok.varRef} (${tok.value})`,
                      text: `gap ${tok.name.replace(/^--/, "")}`,
                      onClick: () => {
                        applyProp("column-gap", "", false);
                        applyProp("row-gap", "", false);
                        applyProp("gap", tok.varRef, true);
                        syncLayoutSection();
                      },
                    });
                    gapTokenBtns.push({ tok, btn });
                    return btn;
                  })
                )
              : null;

          syncGridBuilder(false);
          flowSyncFns.push(() => syncGridBuilder(true));

          flowHost.appendChild(
            el("div", { class: "rl-field" }, [
              el("div", { class: "rl-field-label" }, [
                el("span", { text: t("wbGridColumns", "Grid Columns") }),
                trackReadoutEl,
              ]),
              tracksBuilderWrap,
              autoFitWrap,
              presetsRow,
              colsInput,
            ])
          );
          flowHost.appendChild(
            el("div", { class: "rl-grid-2" }, [
              numericField("column-gap", t("wbColGap", "Column gap"), 1, { suggestLimit: 1, syncList: flowSyncFns }),
              numericField("row-gap", t("wbRowGap", "Row gap"), 1, { suggestLimit: 1, syncList: flowSyncFns }),
            ])
          );
          if (gapTokensRow) flowHost.appendChild(gapTokensRow);
          flowHost.appendChild(
            el("div", { class: "rl-grid-2" }, [
              buildIconMatrix("justify-items", t("wbJustifyItems", "Justify items"), [
                { val: "start", glyph: "j-start" },
                { val: "center", glyph: "j-center" },
                { val: "end", glyph: "j-end" },
                { val: "stretch", alias: "normal", glyph: "a-stretch" },
              ], flowSyncFns),
              buildIconMatrix("align-items", t("prop.align-items", "Align items"), [
                { val: "start", alias: "flex-start", glyph: "a-start" },
                { val: "center", glyph: "a-center" },
                { val: "end", alias: "flex-end", glyph: "a-end" },
                { val: "stretch", alias: "normal", glyph: "a-stretch" },
              ], flowSyncFns),
            ])
          );
        };

        const syncLayoutSection = () => {
          const curDisplay = String(livePatch.getComputed("display") || "block").toLowerCase();
          const flowKind = isFlexDisplay(curDisplay) ? "flex" : isGridDisplay(curDisplay) ? "grid" : "other";
          syncTracksBtn();
          for (const entry of modeBtns) {
            entry.btn.classList.toggle("is-active", curDisplay === entry.opt.val);
          }
          if (flowKind !== renderedFlowKind) {
            renderedFlowKind = flowKind;
            if (flowKind === "flex") {
              mountFlexFlow();
            } else if (flowKind === "grid") {
              mountGridFlow();
            } else {
              clear(flowHost);
              flowSyncFns = [];
            }
          } else {
            for (const fn of flowSyncFns) {
              try {
                fn();
              } catch {
                // Ignore detached flow sync hook
              }
            }
          }
        };

        syncLayoutSection();
        bodySyncCallbacks.push(syncLayoutSection);

        nodes.push(
          el("div", { class: "rl-section" }, [
            el("div", { class: "rl-section-head" }, [
              el("span", { text: t("layoutFlow", "Layout & Flow") }),
              tracksToggleBtn,
            ]),
            modeSeg,
            flowHost,
            el("div", { class: "rl-grid-3" }, [
              selectField("overflow", t("prop.overflow", "Overflow"), ["visible", "hidden", "auto", "clip"]),
              selectField("position", t("prop.position", "Position"), ["static", "relative", "absolute", "fixed", "sticky"]),
              numericField("z-index", t("prop.z-index", "Z-Index"), 1),
            ]),
          ])
        );
      }

      // Interactive Visual CSS Box-Model Diagram + Semantic Spacing Token Quick-Apply
      if (matchesSearch("margin", "padding", "box", "spacing", "model", "token")) {
        const SIDES = ["top", "right", "bottom", "left"];
        const rect = activeTarget.getBoundingClientRect();
        const coreEl = el("div", { class: "rl-bm-core", text: `${roundPx(rect.width)}×${roundPx(rect.height)}` });
        const sideInputs = { margin: {}, padding: {} };
        const getScrubStep = () => (unit === "rem" ? 0.125 : 1);

        let activeBmProp = "padding-top";
        const bmTokenSlot = createTokenSuggestionBar(
          "padding-top",
          () => {
            const [pref, side] = activeBmProp.split("-");
            const inp = sideInputs[pref]?.[side];
            return inp ? normalizeLengthInput(inp.value) : livePatch.getComputed(activeBmProp);
          },
          (tok) => {
            const [pref, side] = activeBmProp.split("-");
            const allSides = pref === "margin" ? linkMargin : linkPadding;
            if (allSides) {
              for (const s of SIDES) {
                livePatch.set(`${pref}-${s}`, tok.varRef);
                const peer = sideInputs[pref][s];
                if (peer) {
                  peer.value = tok.name.replace(/^--/, "");
                  peer.classList.add("is-changed");
                }
              }
              history.push(livePatch.snapshot());
              updateMeta();
              syncLayoutOverlay();
            } else {
              applyProp(activeBmProp, tok.varRef, true);
              const peer = sideInputs[pref]?.[side];
              if (peer) {
                peer.value = tok.name.replace(/^--/, "");
                peer.classList.add("is-changed");
              }
            }
            refreshCoreDims();
          },
          { limit: 2 }
        );

        const refreshCoreDims = () => {
          if (!activeTarget) return;
          const r = activeTarget.getBoundingClientRect();
          coreEl.textContent = `${roundPx(r.width)}×${roundPx(r.height)}`;
        };

        const applyBoxValue = (prefix, side, nextNum, allSides, commitHistory) => {
          if (!livePatch) return;
          activeBmProp = `${prefix}-${side}`;
          const safeNum = prefix === "padding" ? Math.max(0, nextNum) : nextNum;
          const formatted = formatNumeric(safeNum, unit);
          const displayNum = String(safeNum);
          if (allSides) {
            for (const s of SIDES) {
              const pName = `${prefix}-${s}`;
              livePatch.set(pName, formatted);
              const peer = sideInputs[prefix][s];
              if (peer) {
                peer.value = displayNum;
                peer.classList.toggle("is-changed", isChanged(pName));
              }
            }
            if (commitHistory) history.push(livePatch.snapshot());
            updateMeta();
            syncLayoutOverlay();
          } else {
            const pName = `${prefix}-${side}`;
            applyProp(pName, formatted, commitHistory);
            const peer = sideInputs[prefix][side];
            if (peer) {
              peer.value = displayNum;
              peer.classList.toggle("is-changed", isChanged(pName));
            }
          }
          refreshCoreDims();
          bmTokenSlot.update();
        };

        const mkBmInput = (prefix, side, linked) => {
          const prop = `${prefix}-${side}`;
          const rawEdit = currentEditOrComputed(prop);
          const p = parseNumeric(livePatch.getComputed(prop));
          const val = rawEdit.startsWith("var(")
            ? rawEdit
            : String(p ? (unit === "rem" ? pxToRem(p.num, rootPx) : roundPx(p.num)) : 0);
          const inp = el("input", {
            class: `rl-bm-input${isChanged(prop) ? " is-changed" : ""}`,
            type: "text",
            value: val,
            title: t("boxScrubHint", "{prop} — drag left/right to scrub, click to type", { prop: t(`prop.${prop}`, prop) }),
            "aria-label": t(`prop.${prop}`, prop),
            onFocus: () => {
              activeBmProp = prop;
              bmTokenSlot.update();
            },
            onInput: () => {
              activeBmProp = prop;
              bmTokenSlot.update();
            },
            onChange: () => {
              activeBmProp = prop;
              const parsed = parseNumeric(normalizeLengthInput(inp.value));
              if (parsed) {
                applyBoxValue(prefix, side, parsed.num, linked(), true);
              } else {
                const normalized = normalizeLengthInput(inp.value);
                if (linked()) {
                  for (const s of SIDES) {
                    const pName = `${prefix}-${s}`;
                    livePatch.set(pName, normalized);
                    const peer = sideInputs[prefix][s];
                    if (peer) {
                      peer.value = normalized;
                      peer.classList.toggle("is-changed", isChanged(pName));
                    }
                  }
                  history.push(livePatch.snapshot());
                  updateMeta();
                  syncLayoutOverlay();
                  refreshCoreDims();
                } else {
                  applyProp(prop, normalized);
                  inp.classList.toggle("is-changed", isChanged(prop));
                  refreshCoreDims();
                }
              }
              bmTokenSlot.update();
            },
          });

          installInputScrub(inp, {
            getVal: () => {
              const parsed = parseNumeric(inp.value) || parseNumeric(livePatch.getComputed(prop));
              return parsed ? parsed.num : 0;
            },
            setVal: (nextNum) => applyBoxValue(prefix, side, nextNum, linked(), false),
            onCommit: () => {
              if (!livePatch) return;
              history.push(livePatch.snapshot());
              updateMeta();
            },
            step: getScrubStep,
            min: prefix === "padding" ? 0 : -Infinity,
          });

          sideInputs[prefix][side] = inp;
          return inp;
        };

        const mLinkBtn = el("button", {
          class: `rl-icon-btn${linkMargin ? " is-active" : ""}`,
          type: "button",
          "aria-pressed": String(Boolean(linkMargin)),
          title: t("linkMarginSides", "Link all margin sides"),
          onClick: () => {
            linkMargin = !linkMargin;
            mLinkBtn.classList.toggle("is-active", linkMargin);
            mLinkBtn.setAttribute("aria-pressed", String(linkMargin));
            mLinkBtn.replaceChildren(svgIcon(linkMargin ? "link" : "unlink", 13));
          },
        }, [svgIcon(linkMargin ? "link" : "unlink", 13)]);

        const pLinkBtn = el("button", {
          class: `rl-icon-btn${linkPadding ? " is-active" : ""}`,
          type: "button",
          "aria-pressed": String(Boolean(linkPadding)),
          title: t("linkPaddingSides", "Link all padding sides"),
          onClick: () => {
            linkPadding = !linkPadding;
            pLinkBtn.classList.toggle("is-active", linkPadding);
            pLinkBtn.setAttribute("aria-pressed", String(linkPadding));
            pLinkBtn.replaceChildren(svgIcon(linkPadding ? "link" : "unlink", 13));
          },
        }, [svgIcon(linkPadding ? "link" : "unlink", 13)]);

        const marginTag = el("span", {
          class: "rl-bm-tag is-scrubbable",
          title: t("scrubMarginHint", "Drag left/right to scrub all margin sides"),
          text: `${t("marginQ", "Margin")} (${unit})`,
        });
        installScrub(
          marginTag,
          () => {
            const p = parseNumeric(sideInputs.margin.top?.value);
            return p ? p.num : 0;
          },
          (nextNum) => applyBoxValue("margin", "top", nextNum, true, false),
          getScrubStep,
          () => {
            history.push(livePatch.snapshot());
            updateMeta();
          }
        );

        const paddingTag = el("span", {
          class: "rl-bm-tag is-scrubbable",
          title: t("scrubPaddingHint", "Drag left/right to scrub all padding sides"),
          text: `${t("paddingQ", "Padding")} (${unit})`,
        });
        installScrub(
          paddingTag,
          () => {
            const p = parseNumeric(sideInputs.padding.top?.value);
            return p ? p.num : 0;
          },
          (nextNum) => applyBoxValue("padding", "top", Math.max(0, nextNum), true, false),
          getScrubStep,
          () => {
            history.push(livePatch.snapshot());
            updateMeta();
          }
        );

        bodySyncCallbacks.push(() => {
          marginTag.textContent = `${t("marginQ", "Margin")} (${unit})`;
          paddingTag.textContent = `${t("paddingQ", "Padding")} (${unit})`;
          for (const prefix of ["margin", "padding"]) {
            for (const side of SIDES) {
              const prop = `${prefix}-${side}`;
              const peer = sideInputs[prefix][side];
              if (!peer) continue;
              if (!isNodeFocused(peer)) {
                const rawEdit = currentEditOrComputed(prop);
                const p = parseNumeric(livePatch.getComputed(prop));
                peer.value = rawEdit.startsWith("var(")
                  ? rawEdit
                  : String(p ? (unit === "rem" ? pxToRem(p.num, rootPx) : roundPx(p.num)) : 0);
              }
              peer.classList.toggle("is-changed", isChanged(prop));
            }
          }
          refreshCoreDims();
          bmTokenSlot.update();
        });

        const diagram = el("div", { class: "rl-boxmodel" }, [
          el("div", { style: { width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center" } }, [
            marginTag,
            mLinkBtn,
          ]),
          mkBmInput("margin", "top", () => linkMargin),
          el("div", { class: "rl-bm-mid" }, [
            mkBmInput("margin", "left", () => linkMargin),
            el("div", { class: "rl-bm-pad-frame" }, [
              el("div", { style: { width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center" } }, [
                paddingTag,
                pLinkBtn,
              ]),
              mkBmInput("padding", "top", () => linkPadding),
              el("div", { class: "rl-bm-mid" }, [
                mkBmInput("padding", "left", () => linkPadding),
                coreEl,
                mkBmInput("padding", "right", () => linkPadding),
              ]),
              mkBmInput("padding", "bottom", () => linkPadding),
            ]),
            mkBmInput("margin", "right", () => linkMargin),
          ]),
          mkBmInput("margin", "bottom", () => linkMargin),
        ]);

        bmTokenSlot.update();

        nodes.push(
          el("div", { class: "rl-section" }, [
            el("div", { class: "rl-section-head", text: t("visualBoxModel", "Interactive Box Model") }),
            diagram,
            bmTokenSlot.node,
          ])
        );
      }

      // Dimensions
      if (matchesSearch("width", "height", "size", "min", "max")) {
        nodes.push(
          el("div", { class: "rl-section" }, [
            el("div", { class: "rl-section-head", text: t("dimensions", "Dimensions") }),
            el("div", { class: "rl-grid-2" }, [
              numericField("width", t("prop.width", "Width")),
              numericField("height", t("prop.height", "Height")),
              numericField("min-width", t("prop.min-width", "Min width")),
              numericField("max-width", t("prop.max-width", "Max width")),
            ]),
          ])
        );
      }

      return nodes;
    }

    function buildTypeFxSections() {
      const nodes = [];

      // Typography + Real-Time WCAG Contrast Pill + Page Font Tokens
      if (matchesSearch("font", "type", "size", "weight", "line", "letter", "align", "case", "typography", "contrast", "wcag")) {
        const curAlign = livePatch.getComputed("text-align");
        const alignSeg = el("div", { class: "rl-seg-sm", style: { width: "100%", display: "grid", gridTemplateColumns: "repeat(4, 1fr)" } });
        const alignBtns = [];
        const alignDefs = [
          { val: "left", key: "alignL", fb: "L", titleKey: "alignLeft", titleFb: "Align left" },
          { val: "center", key: "alignC", fb: "C", titleKey: "alignCenter", titleFb: "Align center" },
          { val: "right", key: "alignR", fb: "R", titleKey: "alignRight", titleFb: "Align right" },
          { val: "justify", key: "alignJ", fb: "J", titleKey: "alignJustify", titleFb: "Align justify" },
        ];
        for (const a of alignDefs) {
          const b = el("button", {
            class: `rl-seg-btn${curAlign === a.val ? " is-active" : ""}`,
            type: "button",
            text: t(a.key, a.fb),
            title: t(a.titleKey, a.titleFb),
            onClick: () => {
              applyProp("text-align", a.val);
              alignBtns.forEach((x) => x.btn.classList.toggle("is-active", x.btn === b));
            },
          });
          alignBtns.push({ val: a.val, btn: b });
          alignSeg.appendChild(b);
        }
        const syncAlign = () => {
          const nextAlign = livePatch.getComputed("text-align");
          for (const entry of alignBtns) {
            entry.btn.classList.toggle("is-active", nextAlign === entry.val);
          }
        };

        const fontOptions = [
          ...tokens.fontFamilyTokens.map((tok) => ({
            label: `${tok.name} (${tok.value.split(",")[0].replace(/['"]/g, "").trim()})`,
            value: tok.varRef,
          })),
          ...FONT_OPTIONS,
        ];

        const fontSug = createTokenSuggestionBar(
          "font-family",
          () => currentEditOrComputed("font-family"),
          (tok) => {
            applyProp("font-family", tok.varRef, true);
            syncBodyInPlace();
          },
          { limit: 1 }
        );

        bodySyncCallbacks.push(() => {
          syncAlign();
          fontSug.update();
        });

        nodes.push(
          el("div", { class: "rl-section" }, [
            el("div", { class: "rl-section-head" }, [
              el("span", { text: t("typography", "Typography") }),
              buildCompactContrastPill(),
            ]),
            selectField("font-family", t("prop.font-family", "Font"), fontOptions, () => fontSug.update()),
            fontSug.node,
            el("div", { class: "rl-grid-2" }, [
              numericField("font-size", t("prop.font-size", "Font size"), 1, {
                quickTokens: tokens.fontSizeTokens,
              }),
              selectField("font-weight", t("prop.font-weight", "Weight"), ["300", "400", "500", "600", "700", "800"]),
              numericField("line-height", t("prop.line-height", "Line height")),
              numericField("letter-spacing", t("prop.letter-spacing", "Letter spacing")),
            ]),
            el("div", { class: "rl-grid-2" }, [
              el("div", { class: "rl-field" }, [el("span", { class: "rl-field-label", text: t("prop.text-align", "Alignment") }), alignSeg]),
              selectField("text-transform", t("prop.text-transform", "Case"), ["none", "uppercase", "lowercase", "capitalize"]),
            ]),
          ])
        );
      }

      // Structured Transform FX
      if (matchesSearch("transform", "rotate", "scale", "translate", "move", "fx")) {
        const tr = parseSimpleTransform(livePatch.getComputed("transform"));
        const commitTr = () => applyProp("transform", serializeSimpleTransform(tr));
        const trInputs = {};
        const mkTr = (key, lbl, step = 1) => {
          const inp = el("input", {
            class: "rl-input rl-mono",
            type: "number",
            step: String(step),
            value: String(tr[key]),
            onInput: () => {
              tr[key] = Number(inp.value) || 0;
              commitTr();
            },
          });
          trInputs[key] = inp;
          return el("div", { class: "rl-field" }, [el("span", { class: "rl-field-label", text: lbl }), inp]);
        };

        bodySyncCallbacks.push(() => {
          Object.assign(tr, parseSimpleTransform(livePatch.getComputed("transform")));
          for (const [k, inp] of Object.entries(trInputs)) {
            if (!isNodeFocused(inp)) inp.value = String(tr[k]);
          }
        });

        nodes.push(
          el("div", { class: "rl-section" }, [
            el("div", { class: "rl-section-head" }, [
              el("span", { text: t("transformFx", "Transform FX") }),
              el("button", {
                class: "rl-btn is-ghost is-sm",
                type: "button",
                text: t("reset", "Reset"),
                onClick: () => {
                  tr.tx = 0;
                  tr.ty = 0;
                  tr.rotate = 0;
                  tr.scale = 1;
                  commitTr();
                  for (const [k, inp] of Object.entries(trInputs)) {
                    inp.value = String(tr[k]);
                  }
                },
              }),
            ]),
            el("div", { class: "rl-grid-2" }, [
              mkTr("tx", `${t("tfTX", "Move X")} (px)`, 1),
              mkTr("ty", `${t("tfTY", "Move Y")} (px)`, 1),
              mkTr("rotate", `${t("tfRot", "Rotate")} (deg)`, 1),
              mkTr("scale", t("tfScale", "Scale"), 0.05),
            ]),
          ])
        );
      }

      return nodes;
    }

    function renderBody(opts = {}) {
      const prevScrollTop = opts && opts.resetScroll ? 0 : body.scrollTop;
      clear(body);
      contrastListeners = [];
      colorFieldControllers = new Map();
      bodySyncCallbacks = [];
      let sections = [];
      if (searchQuery) {
        sections = [...buildVisualSections(), ...buildLayoutSections(), ...buildTypeFxSections()];
      } else if (activeTab === "visual") {
        sections = buildVisualSections();
      } else if (activeTab === "layout") {
        sections = buildLayoutSections();
      } else {
        sections = buildTypeFxSections();
      }

      if (!sections.length) {
        body.appendChild(
          el("div", { class: "rl-empty-state" }, [
            el("div", { text: t("noPropMatches", "No matching CSS properties") }),
          ])
        );
        body.scrollTop = 0;
        return;
      }
      for (const s of sections) body.appendChild(s);
      body.scrollTop = prevScrollTop;
    }

    refreshMetaFn = () => {
      updateMeta();
      syncLayoutOverlay();
    };
    renderBody();
    updateMeta();
    syncLayoutOverlay();

    const panelH = Math.min(580, Math.max(420, window.innerHeight - 124));
    const pos = placePopover(
      target.getBoundingClientRect(),
      { width: 396, height: panelH },
      { width: window.innerWidth, height: Math.max(420, window.innerHeight - 108) }
    );
    card.style.left = `${Math.round(pos.left)}px`;
    card.style.top = `${Math.round(Math.max(12, Math.min(pos.top, window.innerHeight - 112 - panelH)))}px`;

    cleanupDrag = makeDraggable(card, head);
  }

  return {
    open,
    close,
    refreshContext() {
      if (refreshMetaFn) refreshMetaFn();
    },
    isOpen: () => Boolean(card),
  };
}
