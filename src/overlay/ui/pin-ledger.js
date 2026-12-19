import { el, clear, svgIcon } from "./dom-builder.js";
import { locate } from "../core/dom.js";
import { formatSourceSummary } from "../core/component-source.js";
import { findBaselineForPin } from "../core/baseline-diff-meta.js";
import { formatSimStateSummary } from "../core/state-simulator-meta.js";

const LEDGER_KEYS = new Set([
  "ledgerOpen",
  "minimized",
  "ledgerFilter",
  "pins",
  "baselines",
  "activeDiffId",
  "selectedPinId",
]);

export function createPinLedger(root, { store, t, actions }) {
  let drawerEl = null;
  let headTitleEl = null;
  let headCountEl = null;
  let closeBtnEl = null;
  let tabsEl = null;
  let bodyEl = null;
  let tabBtns = null;
  let lastLang = "";
  let lastFilter = "";
  const rowByPinId = new Map();
  const rowByBaseId = new Map();

  function close() {
    if (drawerEl) {
      drawerEl.remove();
      drawerEl = null;
    }
    headTitleEl = null;
    headCountEl = null;
    closeBtnEl = null;
    tabsEl = null;
    bodyEl = null;
    tabBtns = null;
    lastFilter = "";
    rowByPinId.clear();
    rowByBaseId.clear();
  }

  function ensureShell(curLang) {
    if (!drawerEl || !drawerEl.isConnected) {
      drawerEl = el("aside", { class: "rl-drawer", role: "region", "aria-label": t("ledgerTitle", "Pin Ledger") });
      root.appendChild(drawerEl);
      headTitleEl = el("span", { text: t("ledgerTitle", "Pin Ledger") });
      headCountEl = el("span", { class: "rl-mono", style: { fontSize: "12px", color: "var(--rl-text-dim)" } });
      closeBtnEl = el("button", {
        class: "rl-icon-btn",
        type: "button",
        title: t("close", "Close"),
        onClick: () => store.setState({ ledgerOpen: false }),
      }, [svgIcon("close", 15)]);

      const head = el("div", { class: "rl-drawer-head" }, [
        el("div", { class: "rl-drawer-title" }, [
          svgIcon("ledger", 16),
          headTitleEl,
          headCountEl,
        ]),
        el("div", { class: "rl-pop-actions" }, [closeBtnEl]),
      ]);

      tabBtns = {
        all: filterTab("all"),
        open: filterTab("open"),
        resolved: filterTab("resolved"),
        baselines: filterTab("baselines"),
      };
      tabsEl = el("div", { class: "rl-drawer-tabs", role: "tablist" }, [
        tabBtns.all,
        tabBtns.open,
        tabBtns.resolved,
        tabBtns.baselines,
      ]);

      bodyEl = el("div", { class: "rl-drawer-body" });

      drawerEl.appendChild(head);
      drawerEl.appendChild(tabsEl);
      drawerEl.appendChild(bodyEl);
      lastLang = curLang;
      return;
    }

    if (curLang !== lastLang) {
      drawerEl.setAttribute("aria-label", t("ledgerTitle", "Pin Ledger"));
      if (headTitleEl) headTitleEl.textContent = t("ledgerTitle", "Pin Ledger");
      if (closeBtnEl) closeBtnEl.title = t("close", "Close");
      lastLang = curLang;
    }
  }

  function syncSelectionOnly(state) {
    if (!drawerEl || !drawerEl.isConnected) return false;
    const filter = state.ledgerFilter || "all";
    if (filter !== lastFilter) return false;
    if (filter === "baselines") {
      for (const [id, rec] of rowByBaseId.entries()) {
        const isCurrent = state.activeDiffId === id;
        rec.item.classList.toggle("is-selected", isCurrent);
        if (rec.cmpBtn) rec.cmpBtn.className = `rl-btn is-sm${isCurrent ? "" : " is-primary"}`;
        if (rec.cmpText) rec.cmpText.textContent = isCurrent ? t("close", "Close") : t("diffCompare", "Compare");
      }
      return true;
    }
    for (const [id, item] of rowByPinId.entries()) {
      item.classList.toggle("is-selected", state.selectedPinId === id);
    }
    return true;
  }

  function render() {
    const state = store.getState();
    if (!state.ledgerOpen || state.minimized) {
      close();
      return;
    }

    const curLang = typeof t.getLang === "function" ? t.getLang() : "";
    ensureShell(curLang);

    const allPins = (state.pins || []).filter((p) => p.kind !== "draw");
    const openPins = allPins.filter((p) => !p.resolved);
    const resolvedPins = allPins.filter((p) => p.resolved);
    const baselines = Array.isArray(state.baselines) ? state.baselines : [];
    const filter = state.ledgerFilter || "all";
    const filterChanged = lastFilter !== "" && lastFilter !== filter;
    lastFilter = filter;
    const visible =
      filter === "open" ? openPins : filter === "resolved" ? resolvedPins : allPins;

    headCountEl.textContent = `${openPins.length}/${allPins.length}`;

    const prevTabsScrollLeft = tabsEl.scrollLeft;
    const tabMeta = [
      ["all", `${t("all", "All")} (${allPins.length})`],
      ["open", `${t("open", "Open")} (${openPins.length})`],
      ["resolved", `${t("resolvedStatus", "Resolved")} (${resolvedPins.length})`],
      ["baselines", `${t("diffTabBaselines", "Diffs")} (${baselines.length})`],
    ];
    for (const [id, label] of tabMeta) {
      const btn = tabBtns[id];
      const active = filter === id;
      btn.textContent = label;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    }
    tabsEl.scrollLeft = prevTabsScrollLeft;

    const prevBodyScrollTop = bodyEl.scrollTop;
    clear(bodyEl);
    rowByPinId.clear();
    rowByBaseId.clear();

    if (filter === "baselines") {
      if (!baselines.length) {
        bodyEl.appendChild(
          el("div", { class: "rl-empty-state" }, [
            svgIcon("compare", 22),
            el("div", { style: { fontWeight: "600", color: "var(--rl-text)" }, text: t("diffEmptyTitle", "No saved baselines yet") }),
            el("div", { style: { fontSize: "12px" }, text: t("diffEmptyHint", "Drop a pin or style edit to save a Before snapshot automatically. After reload, compare Before vs After live.") }),
          ])
        );
      } else {
        for (const base of baselines) {
          const isCurrent = state.activeDiffId === base.id;
          const srcText = formatSourceSummary(base.source) || (base.component ? `<${base.component}>` : "");
          const capturedTime = base.capturedAt ? new Date(base.capturedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
          const cmpText = el("span", { text: isCurrent ? t("close", "Close") : t("diffCompare", "Compare") });
          const cmpBtn = el("button", {
            class: `rl-btn is-sm${isCurrent ? "" : " is-primary"}`,
            type: "button",
            onClick: () => {
              if (store.getState().activeDiffId === base.id) {
                actions.closeVisualDiff();
              } else {
                store.setState({ ledgerOpen: false });
                actions.openVisualDiff(base.id);
              }
            },
          }, [svgIcon("compare", 13), cmpText]);

          const item = el(
            "div",
            {
              class: `rl-list-item${isCurrent ? " is-selected" : ""}`,
              onMouseenter: () => {
                const target = base.selector ? locate(base.selector) : null;
                if (target) actions.highlightElement(target);
              },
              onMouseleave: () => actions.clearHighlight(),
            },
            [
              el("div", { class: "rl-baseline-card" }, [
                base.thumbUrl || base.dataUrl
                  ? el("img", {
                      class: "rl-baseline-thumb",
                      src: base.thumbUrl || base.dataUrl,
                      alt: t("diffBeforeAlt", "Before baseline snapshot"),
                    })
                  : null,
                el("div", { class: "rl-baseline-info" }, [
                  el("div", { class: "rl-list-top" }, [
                    el("span", {
                      style: {
                        fontSize: "12.5px",
                        fontWeight: "600",
                        color: "var(--rl-text)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      },
                      text: base.label || base.selector || t("pseudoElement", "Element"),
                    }),
                    el("div", { class: "rl-pop-actions" }, [
                      el("button", {
                        class: "rl-icon-btn",
                        type: "button",
                        title: t("diffAcceptTitle", "Mark fix verified and clear baseline"),
                        onClick: () => actions.acceptBaseline(base.id),
                      }, [svgIcon("check", 14)]),
                      el("button", {
                        class: "rl-icon-btn is-danger",
                        type: "button",
                        title: t("delete", "Delete"),
                        onClick: () => actions.deleteBaseline(base.id),
                      }, [svgIcon("trash", 14)]),
                    ]),
                  ]),
                  srcText ? el("div", { class: "rl-list-source", title: base.source?.location || srcText, text: srcText }) : null,
                  base.comment ? el("div", { class: "rl-list-text", text: base.comment }) : null,
                ]),
              ]),
              el("div", { class: "rl-list-foot" }, [
                el("span", {
                  class: "rl-mono",
                  text: `${base.elWidth || base.width}×${base.elHeight || base.height}px${capturedTime ? ` · ${capturedTime}` : ""}`,
                }),
                cmpBtn,
              ]),
            ]
          );
          rowByBaseId.set(base.id, { item, cmpBtn, cmpText });
          bodyEl.appendChild(item);
        }
      }
    } else if (!visible.length) {
      bodyEl.appendChild(
        el("div", { class: "rl-empty-state" }, [
          svgIcon("comment", 22),
          el("div", { style: { fontWeight: "600", color: "var(--rl-text)" }, text: t("ledgerEmpty", "No pins in this view") }),
          el("div", { style: { fontSize: "12px" }, text: t("ledgerEmptyHint", "Press C to annotate any element or V to record live CSS edits.") }),
        ])
      );
    } else {
      visible.forEach((pin, idx) => {
        const num = pin.index || idx + 1;
        const idxCls = ["rl-list-idx"];
        if (pin.resolved) idxCls.push("is-resolved");
        else if (pin.kind === "style") idxCls.push("is-style");
        const matchedBaseline = findBaselineForPin(baselines, pin);

        const summary =
          pin.comment ||
          (Array.isArray(pin.changes) && pin.changes.length
            ? pin.changes.map((c) => `${c.prop}: ${c.after}`).slice(0, 2).join(" · ")
            : pin.kind === "group"
            ? t("groupedElementsCount", "{n} elements grouped", { n: (pin.selectors || []).length })
            : t("annotationFallback", "Annotation"));

        const item = el("div", {
          class: `rl-list-item${state.selectedPinId === pin.id ? " is-selected" : ""}`,
          onMouseenter: () => {
            const target = pin.selector ? locate(pin.selector) : null;
            if (target) actions.highlightElement(target);
          },
          onMouseleave: () => actions.clearHighlight(),
        }, [
          el("div", { class: "rl-list-top" }, [
            el("button", {
              class: "rl-list-label",
              type: "button",
              onClick: () => actions.jumpToPin(pin.id),
            }, [
              el("span", { class: idxCls.join(" "), text: String(num) }),
              el("span", {
                style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
                text: pin.label || pin.selector || t("pseudoElement", "Element"),
              }),
            ]),
            el("div", { class: "rl-pop-actions" }, [
              el("button", {
                class: `rl-icon-btn${pin.resolved ? " is-active" : ""}`,
                type: "button",
                title: pin.resolved ? t("reopen", "Reopen") : t("resolve", "Resolve"),
                onClick: () => actions.toggleResolvePin(pin.id),
              }, [svgIcon("check", 14)]),
              el("button", {
                class: "rl-icon-btn is-danger",
                type: "button",
                title: t("delete", "Delete"),
                onClick: () => actions.deletePin(pin.id),
              }, [svgIcon("trash", 14)]),
            ]),
          ]),
          (() => {
            const srcText = formatSourceSummary(pin.source) || (pin.component ? `<${pin.component}>` : "");
            return srcText
              ? el("div", { class: "rl-list-source", title: pin.source?.location || srcText, text: srcText })
              : null;
          })(),
          el("div", { class: "rl-list-text", text: summary }),
          pin.reference
            ? (() => {
                const d = pin.reference.delta;
                const fmt = (n) => (n > 0 ? `+${n}` : `${n}`);
                const deltaStr = d ? ` · Δ${fmt(d.dx)},${fmt(d.dy)}px` : "";
                return el("div", { class: "rl-ref-ledger-tag" }, [
                  svgIcon("layers", 12),
                  el("span", { text: `${pin.reference.name}${deltaStr}` }),
                ]);
              })()
            : null,
          (() => {
            const simText = formatSimStateSummary(pin.simState);
            return simText
              ? el("div", { class: "rl-sim-ledger-tag" }, [
                  svgIcon("viewport", 12),
                  el("span", { text: simText }),
                ])
              : null;
          })(),
          pin.repro
            ? (() => {
                const rs = pin.repro.summary || {};
                const dur = ((pin.repro.durationMs || 0) / 1000).toFixed(1);
                const issues = (rs.consoleErrors || 0) + (rs.failedRequests || 0);
                return el("div", { class: `rl-repro-ledger-tag${issues > 0 ? " has-issues" : ""}` }, [
                  svgIcon(pin.repro.clip ? "video" : "activity", 12),
                  el("span", {
                    text: `${dur}s · ${rs.interactions || 0} act${rs.consoleErrors ? ` · ${rs.consoleErrors} err` : ""}${rs.failedRequests ? ` · ${rs.failedRequests} net` : ""}`,
                  }),
                ]);
              })()
            : null,
          el("div", { class: "rl-list-foot" }, [
            el("span", {
              class: "rl-mono",
              text: `${t(
                pin.kind === "style" ? "pinKindStyle" : pin.kind === "group" ? "pinKindGroup" : "pinKindComment",
                pin.kind || "comment"
              )}${pin.changes?.length ? ` · ${pin.changes.length} Δ` : ""}`,
            }),
            el("div", { style: { display: "flex", alignItems: "center", gap: "4px" } }, [
              matchedBaseline
                ? el("button", {
                    class: "rl-btn is-ghost is-sm",
                    type: "button",
                    title: t("diffCompareBeforeAfter", "Compare Before / After"),
                    onClick: () => {
                      store.setState({ ledgerOpen: false });
                      actions.openVisualDiff(matchedBaseline.id);
                    },
                  }, [svgIcon("compare", 12), el("span", { text: t("diffShort", "Diff") })])
                : null,
              el("button", {
                class: "rl-btn is-ghost is-sm",
                type: "button",
                text: t("inspect", "Inspect"),
                onClick: () => actions.jumpToPin(pin.id),
              }),
            ]),
          ]),
        ]);

        rowByPinId.set(pin.id, item);
        bodyEl.appendChild(item);
      });
    }

    bodyEl.scrollTop = filterChanged ? 0 : prevBodyScrollTop;
  }

  function filterTab(id) {
    return el("button", {
      class: "rl-filter-tab",
      type: "button",
      role: "tab",
      "aria-selected": "false",
      onClick: () => store.setState({ ledgerFilter: id }),
    });
  }

  const unsub = store.subscribe((state, changed) => {
    if (Array.isArray(changed)) {
      const curLang = typeof t.getLang === "function" ? t.getLang() : "";
      const langChanged = changed.includes("settings") && curLang !== lastLang;
      const relevant = langChanged || changed.some((k) => LEDGER_KEYS.has(k));
      if (!relevant) return;

      if (
        !langChanged &&
        drawerEl &&
        drawerEl.isConnected &&
        state.ledgerOpen &&
        !state.minimized &&
        changed.every((k) => k === "selectedPinId" || k === "activeDiffId")
      ) {
        if (syncSelectionOnly(state)) return;
      }
    }
    render();
  });
  render();

  return {
    render,
    close,
    destroy() {
      unsub();
      close();
    },
  };
}
