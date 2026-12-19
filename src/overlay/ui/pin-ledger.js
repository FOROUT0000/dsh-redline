import { el, svgIcon } from "./dom-builder.js";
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

function reconcileChildren(parent, desiredNodes) {
  const desiredSet = new Set(desiredNodes);
  let child = parent.firstChild;
  while (child) {
    const next = child.nextSibling;
    if (!desiredSet.has(child)) {
      parent.removeChild(child);
    }
    child = next;
  }
  for (let i = 0; i < desiredNodes.length; i += 1) {
    const node = desiredNodes[i];
    const current = parent.children[i];
    if (current !== node) {
      parent.insertBefore(node, current || null);
    }
  }
}

export function createPinLedger(root, { store, t, actions }) {
  let drawerEl = null;
  let headTitleEl = null;
  let headCountEl = null;
  let closeBtnEl = null;
  let tabsEl = null;
  let bodyEl = null;
  let tabBtns = null;
  let emptyPinsEl = null;
  let emptyBaselinesEl = null;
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
    emptyPinsEl = null;
    emptyBaselinesEl = null;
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
      return false;
    }

    if (curLang !== lastLang) {
      drawerEl.setAttribute("aria-label", t("ledgerTitle", "Pin Ledger"));
      if (headTitleEl) headTitleEl.textContent = t("ledgerTitle", "Pin Ledger");
      if (closeBtnEl) closeBtnEl.title = t("close", "Close");
      lastLang = curLang;
      emptyPinsEl = null;
      emptyBaselinesEl = null;
      rowByPinId.clear();
      rowByBaseId.clear();
      return true;
    }
    return false;
  }

  function getEmptyPinsEl() {
    if (!emptyPinsEl) {
      emptyPinsEl = el("div", { class: "rl-empty-state" }, [
        svgIcon("comment", 22),
        el("div", { style: { fontWeight: "600", color: "var(--rl-text)" }, text: t("ledgerEmpty", "No pins in this view") }),
        el("div", { style: { fontSize: "12px" }, text: t("ledgerEmptyHint", "Press C to annotate any element or V to record live CSS edits.") }),
      ]);
    }
    return emptyPinsEl;
  }

  function getEmptyBaselinesEl() {
    if (!emptyBaselinesEl) {
      emptyBaselinesEl = el("div", { class: "rl-empty-state" }, [
        svgIcon("compare", 22),
        el("div", { style: { fontWeight: "600", color: "var(--rl-text)" }, text: t("diffEmptyTitle", "No saved baselines yet") }),
        el("div", { style: { fontSize: "12px" }, text: t("diffEmptyHint", "Drop a pin or style edit to save a Before snapshot automatically. After reload, compare Before vs After live.") }),
      ]);
    }
    return emptyBaselinesEl;
  }

  function createBaselineRow(base) {
    const rec = {
      base,
      item: null,
      thumbEl: null,
      titleEl: null,
      srcEl: null,
      commentEl: null,
      metaEl: null,
      cmpBtn: null,
      cmpText: null,
    };

    const thumbEl = el("img", {
      class: "rl-baseline-thumb",
      alt: t("diffBeforeAlt", "Before baseline snapshot"),
      style: { display: "none" },
    });
    const titleEl = el("span", {
      style: {
        fontSize: "12.5px",
        fontWeight: "600",
        color: "var(--rl-text)",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
      },
    });
    const srcEl = el("div", { class: "rl-list-source", style: { display: "none" } });
    const commentEl = el("div", { class: "rl-list-text", style: { display: "none" } });
    const metaEl = el("span", { class: "rl-mono" });
    const cmpText = el("span");
    const cmpBtn = el(
      "button",
      {
        class: "rl-btn is-sm is-primary",
        type: "button",
        onClick: () => {
          const curId = rec.base.id;
          if (store.getState().activeDiffId === curId) {
            actions.closeVisualDiff();
          } else {
            store.setState({ ledgerOpen: false });
            actions.openVisualDiff(curId);
          }
        },
      },
      [svgIcon("compare", 13), cmpText]
    );

    const item = el(
      "div",
      {
        class: "rl-list-item",
        onMouseenter: () => {
          const target = rec.base.selector ? locate(rec.base.selector) : null;
          if (target) actions.highlightElement(target);
        },
        onMouseleave: () => actions.clearHighlight(),
      },
      [
        el("div", { class: "rl-baseline-card" }, [
          thumbEl,
          el("div", { class: "rl-baseline-info" }, [
            el("div", { class: "rl-list-top" }, [
              titleEl,
              el("div", { class: "rl-pop-actions" }, [
                el(
                  "button",
                  {
                    class: "rl-icon-btn",
                    type: "button",
                    title: t("diffAcceptTitle", "Mark fix verified and clear baseline"),
                    onClick: () => actions.acceptBaseline(rec.base.id),
                  },
                  [svgIcon("check", 14)]
                ),
                el(
                  "button",
                  {
                    class: "rl-icon-btn is-danger",
                    type: "button",
                    title: t("delete", "Delete"),
                    onClick: () => actions.deleteBaseline(rec.base.id),
                  },
                  [svgIcon("trash", 14)]
                ),
              ]),
            ]),
            srcEl,
            commentEl,
          ]),
        ]),
        el("div", { class: "rl-list-foot" }, [metaEl, cmpBtn]),
      ]
    );

    rec.item = item;
    rec.thumbEl = thumbEl;
    rec.titleEl = titleEl;
    rec.srcEl = srcEl;
    rec.commentEl = commentEl;
    rec.metaEl = metaEl;
    rec.cmpBtn = cmpBtn;
    rec.cmpText = cmpText;
    return rec;
  }

  function syncBaselineRow(rec, base, isCurrent) {
    rec.base = base;
    rec.item.classList.toggle("is-selected", isCurrent);

    const thumbUrl = base.thumbUrl || base.dataUrl || "";
    if (thumbUrl) {
      if (rec.thumbEl.getAttribute("src") !== thumbUrl) rec.thumbEl.setAttribute("src", thumbUrl);
      rec.thumbEl.style.display = "";
    } else {
      rec.thumbEl.style.display = "none";
    }

    rec.titleEl.textContent = base.label || base.selector || t("pseudoElement", "Element");

    const srcText = formatSourceSummary(base.source) || (base.component ? `<${base.component}>` : "");
    if (srcText) {
      rec.srcEl.textContent = srcText;
      rec.srcEl.title = base.source?.location || srcText;
      rec.srcEl.style.display = "";
    } else {
      rec.srcEl.style.display = "none";
    }

    if (base.comment) {
      rec.commentEl.textContent = base.comment;
      rec.commentEl.style.display = "";
    } else {
      rec.commentEl.style.display = "none";
    }

    const capturedTime = base.capturedAt
      ? new Date(base.capturedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : "";
    rec.metaEl.textContent = `${base.elWidth || base.width}×${base.elHeight || base.height}px${capturedTime ? ` · ${capturedTime}` : ""}`;

    rec.cmpBtn.classList.toggle("is-primary", !isCurrent);
    rec.cmpText.textContent = isCurrent ? t("close", "Close") : t("diffCompare", "Compare");
  }

  function createPinRow(pin) {
    const rec = {
      pin,
      baselineId: null,
      item: null,
      idxEl: null,
      labelTextEl: null,
      resolveBtn: null,
      sourceEl: null,
      textEl: null,
      refTagEl: null,
      refTextEl: null,
      simTagEl: null,
      simTextEl: null,
      reproTagEl: null,
      reproIconWrap: null,
      reproIconKey: "",
      reproTextEl: null,
      kindEl: null,
      diffBtn: null,
    };

    const idxEl = el("span", { class: "rl-list-idx" });
    const labelTextEl = el("span", {
      style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
    });
    const resolveBtn = el(
      "button",
      {
        class: "rl-icon-btn",
        type: "button",
        onClick: () => actions.toggleResolvePin(rec.pin.id),
      },
      [svgIcon("check", 14)]
    );
    const sourceEl = el("div", { class: "rl-list-source", style: { display: "none" } });
    const textEl = el("div", { class: "rl-list-text" });

    const refTextEl = el("span");
    const refTagEl = el("div", { class: "rl-ref-ledger-tag", style: { display: "none" } }, [
      svgIcon("layers", 12),
      refTextEl,
    ]);

    const simTextEl = el("span");
    const simTagEl = el("div", { class: "rl-sim-ledger-tag", style: { display: "none" } }, [
      svgIcon("viewport", 12),
      simTextEl,
    ]);

    const reproIconWrap = el("span", { style: { display: "inline-flex", alignItems: "center" } });
    const reproTextEl = el("span");
    const reproTagEl = el("div", { class: "rl-repro-ledger-tag", style: { display: "none" } }, [
      reproIconWrap,
      reproTextEl,
    ]);

    const kindEl = el("span", { class: "rl-mono" });
    const diffBtn = el(
      "button",
      {
        class: "rl-btn is-ghost is-sm",
        type: "button",
        title: t("diffCompareBeforeAfter", "Compare Before / After"),
        style: { display: "none" },
        onClick: () => {
          if (!rec.baselineId) return;
          store.setState({ ledgerOpen: false });
          actions.openVisualDiff(rec.baselineId);
        },
      },
      [svgIcon("compare", 12), el("span", { text: t("diffShort", "Diff") })]
    );

    const item = el(
      "div",
      {
        class: "rl-list-item",
        onMouseenter: () => {
          const target = rec.pin.selector ? locate(rec.pin.selector) : null;
          if (target) actions.highlightElement(target);
        },
        onMouseleave: () => actions.clearHighlight(),
      },
      [
        el("div", { class: "rl-list-top" }, [
          el(
            "button",
            {
              class: "rl-list-label",
              type: "button",
              onClick: () => actions.jumpToPin(rec.pin.id),
            },
            [idxEl, labelTextEl]
          ),
          el("div", { class: "rl-pop-actions" }, [
            resolveBtn,
            el(
              "button",
              {
                class: "rl-icon-btn is-danger",
                type: "button",
                title: t("delete", "Delete"),
                onClick: () => actions.deletePin(rec.pin.id),
              },
              [svgIcon("trash", 14)]
            ),
          ]),
        ]),
        sourceEl,
        textEl,
        refTagEl,
        simTagEl,
        reproTagEl,
        el("div", { class: "rl-list-foot" }, [
          kindEl,
          el("div", { style: { display: "flex", alignItems: "center", gap: "4px" } }, [
            diffBtn,
            el("button", {
              class: "rl-btn is-ghost is-sm",
              type: "button",
              text: t("inspect", "Inspect"),
              onClick: () => actions.jumpToPin(rec.pin.id),
            }),
          ]),
        ]),
      ]
    );

    rec.item = item;
    rec.idxEl = idxEl;
    rec.labelTextEl = labelTextEl;
    rec.resolveBtn = resolveBtn;
    rec.sourceEl = sourceEl;
    rec.textEl = textEl;
    rec.refTagEl = refTagEl;
    rec.refTextEl = refTextEl;
    rec.simTagEl = simTagEl;
    rec.simTextEl = simTextEl;
    rec.reproTagEl = reproTagEl;
    rec.reproIconWrap = reproIconWrap;
    rec.reproTextEl = reproTextEl;
    rec.kindEl = kindEl;
    rec.diffBtn = diffBtn;
    return rec;
  }

  function syncPinRow(rec, pin, idx, isSelected, matchedBaseline) {
    rec.pin = pin;
    rec.baselineId = matchedBaseline ? matchedBaseline.id : null;
    rec.item.classList.toggle("is-selected", isSelected);

    const num = pin.index || idx + 1;
    rec.idxEl.textContent = String(num);
    rec.idxEl.classList.toggle("is-resolved", Boolean(pin.resolved));
    rec.idxEl.classList.toggle("is-style", Boolean(!pin.resolved && pin.kind === "style"));

    rec.labelTextEl.textContent = pin.label || pin.selector || t("pseudoElement", "Element");
    rec.resolveBtn.classList.toggle("is-active", Boolean(pin.resolved));
    rec.resolveBtn.title = pin.resolved ? t("reopen", "Reopen") : t("resolve", "Resolve");

    const srcText = formatSourceSummary(pin.source) || (pin.component ? `<${pin.component}>` : "");
    if (srcText) {
      rec.sourceEl.textContent = srcText;
      rec.sourceEl.title = pin.source?.location || srcText;
      rec.sourceEl.style.display = "";
    } else {
      rec.sourceEl.style.display = "none";
    }

    const summary =
      pin.comment ||
      (Array.isArray(pin.changes) && pin.changes.length
        ? pin.changes.map((c) => `${c.prop}: ${c.after}`).slice(0, 2).join(" · ")
        : pin.kind === "group"
          ? t("groupedElementsCount", "{n} elements grouped", { n: (pin.selectors || []).length })
          : t("annotationFallback", "Annotation"));
    rec.textEl.textContent = summary;

    if (pin.reference) {
      const d = pin.reference.delta;
      const fmt = (n) => (n > 0 ? `+${n}` : `${n}`);
      const deltaStr = d ? ` · Δ${fmt(d.dx)},${fmt(d.dy)}px` : "";
      rec.refTextEl.textContent = `${pin.reference.name}${deltaStr}`;
      rec.refTagEl.style.display = "";
    } else {
      rec.refTagEl.style.display = "none";
    }

    const simText = formatSimStateSummary(pin.simState);
    if (simText) {
      rec.simTextEl.textContent = simText;
      rec.simTagEl.style.display = "";
    } else {
      rec.simTagEl.style.display = "none";
    }

    if (pin.repro) {
      const rs = pin.repro.summary || {};
      const dur = ((pin.repro.durationMs || 0) / 1000).toFixed(1);
      const issues = (rs.consoleErrors || 0) + (rs.failedRequests || 0);
      const nextIcon = pin.repro.clip ? "video" : "activity";
      if (nextIcon !== rec.reproIconKey) {
        rec.reproIconWrap.replaceChildren(svgIcon(nextIcon, 12));
        rec.reproIconKey = nextIcon;
      }
      rec.reproTagEl.classList.toggle("has-issues", issues > 0);
      rec.reproTextEl.textContent = `${dur}s · ${rs.interactions || 0} act${rs.consoleErrors ? ` · ${rs.consoleErrors} err` : ""}${rs.failedRequests ? ` · ${rs.failedRequests} net` : ""}`;
      rec.reproTagEl.style.display = "";
    } else {
      rec.reproTagEl.style.display = "none";
    }

    rec.kindEl.textContent = `${t(
      pin.kind === "style" ? "pinKindStyle" : pin.kind === "group" ? "pinKindGroup" : "pinKindComment",
      pin.kind || "comment"
    )}${pin.changes?.length ? ` · ${pin.changes.length} Δ` : ""}`;

    rec.diffBtn.style.display = matchedBaseline ? "" : "none";
  }

  function syncSelectionOnly(state) {
    if (!drawerEl || !drawerEl.isConnected) return false;
    const filter = state.ledgerFilter || "all";
    if (filter !== lastFilter) return false;
    if (filter === "baselines") {
      for (const [id, rec] of rowByBaseId.entries()) {
        const isCurrent = state.activeDiffId === id;
        rec.item.classList.toggle("is-selected", isCurrent);
        if (rec.cmpBtn) rec.cmpBtn.classList.toggle("is-primary", !isCurrent);
        if (rec.cmpText) rec.cmpText.textContent = isCurrent ? t("close", "Close") : t("diffCompare", "Compare");
      }
      return true;
    }
    for (const [id, rec] of rowByPinId.entries()) {
      rec.item.classList.toggle("is-selected", state.selectedPinId === id);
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
    const desiredNodes = [];

    if (filter === "baselines") {
      if (!baselines.length) {
        desiredNodes.push(getEmptyBaselinesEl());
      } else {
        const activeBaseIds = new Set();
        for (const base of baselines) {
          activeBaseIds.add(base.id);
          let rec = rowByBaseId.get(base.id);
          if (!rec) {
            rec = createBaselineRow(base);
            rowByBaseId.set(base.id, rec);
          }
          syncBaselineRow(rec, base, state.activeDiffId === base.id);
          desiredNodes.push(rec.item);
        }
        for (const id of Array.from(rowByBaseId.keys())) {
          if (!activeBaseIds.has(id)) rowByBaseId.delete(id);
        }
      }
    } else if (!visible.length) {
      desiredNodes.push(getEmptyPinsEl());
    } else {
      const activePinIds = new Set(allPins.map((p) => p.id));
      visible.forEach((pin, idx) => {
        const matchedBaseline = findBaselineForPin(baselines, pin);
        let rec = rowByPinId.get(pin.id);
        if (!rec) {
          rec = createPinRow(pin);
          rowByPinId.set(pin.id, rec);
        }
        syncPinRow(rec, pin, idx, state.selectedPinId === pin.id, matchedBaseline);
        desiredNodes.push(rec.item);
      });
      for (const id of Array.from(rowByPinId.keys())) {
        if (!activePinIds.has(id)) rowByPinId.delete(id);
      }
    }

    reconcileChildren(bodyEl, desiredNodes);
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
