import { el, clear, svgIcon } from "./dom-builder.js";
import { isOverlayNode, quickLabel, cssPath, getViewportRect } from "../core/dom.js";
import { inspectElementSource } from "../core/component-source.js";
import { captureElementCrop } from "../core/capture.js";
import { auditElement, groupAuditFindings, applyAuditFixLive } from "../core/color-a11y.js";
import {
  BATCH_VIEWPORTS,
  NON_VISUAL_AUDIT_TAGS,
  auditFocusOrderDescriptor,
  buildFocusStyleIndex,
  auditFocusVisibleElement,
  auditHeadingHierarchy,
  extractHeadingEntry,
  auditImageClsDescriptor,
  auditFormLabelDescriptor,
  auditEmptyLinkDescriptor,
  auditDuplicateIds,
  auditAriaDescriptor,
  selectSafeAutoFixFindings,
  collectFocusableSequence,
  buildBatchMediaOverrideCss,
  isOverflowContainedByAncestor,
  pruneCascadeOverflowFindings,
  mergeBatchAuditFindings,
  reconcileAuditFindingsAfterFix,
} from "../core/audit-engine.js";
import {
  INTERACTIVE_SLICE_BUDGET_MS,
  INTERACTIVE_FRAME_BUDGET_MS,
  runTimeSliced,
  yieldToFrame,
} from "../core/time-slice.js";
import {
  collectRootDesignTokens,
  buildTokenizedPropIndex,
  createTokenDriftCollector,
  analyzeTokenDrift,
  applyTokenDriftClusterLive,
  buildTokenDriftRefactorPlan,
} from "../core/token-drift.js";

const CHECK_TITLE_KEYS = {
  contrast: ["auditCheckContrast", "Low text contrast"],
  focusOrder: ["auditCheckFocusOrder", "Broken focus order (tabindex)"],
  focusVisible: ["auditCheckFocusVisible", "Missing :focus-visible indicator"],
  headingOrder: ["auditCheckHeadingOrder", "Heading hierarchy skipped"],
  inputLabel: ["auditCheckInputLabel", "Input missing <label>"],
  ariaInvalid: ["auditCheckAriaInvalid", "Invalid ARIA role / attribute"],
  duplicateId: ["auditCheckDuplicateId", "Duplicate DOM id"],
  emptyLink: ["auditCheckEmptyLink", "Empty link (no accessible name)"],
  imageCls: ["auditCheckImageCls", "Image missing width/height (CLS)"],
  alt: ["auditCheckAlt", "Missing image alt"],
  name: ["auditCheckName", "Button missing aria-label"],
  targetSize: ["auditCheckTargetSize", "Undersized touch target"],
  overflow: ["auditCheckOverflow", "Horizontal overflow"],
  textClipping: ["auditCheckClipping", "Text clipped (WCAG 1.4.4 / 1.4.12)"],
};

const SVG_NS = "http://www.w3.org/2000/svg";

function resolveLabelledByText(node) {
  const raw = String(node.getAttribute("aria-labelledby") || "").trim();
  if (!raw || !node.ownerDocument || typeof node.ownerDocument.getElementById !== "function") return "";
  return raw
    .split(/\s+/)
    .map((id) => node.ownerDocument.getElementById(id)?.textContent || "")
    .join(" ")
    .trim();
}

function waitFrames(count = 2) {
  return new Promise((resolve) => {
    let left = Math.max(1, count);
    const tick = () => {
      left -= 1;
      if (left <= 0) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

function activeViewportBounds(explicitWidth) {
  const docEl = document.documentElement;
  const docRect = docEl.getBoundingClientRect();
  if (Number.isFinite(explicitWidth) && explicitWidth > 0) {
    const left = Math.round(docRect.left);
    return { left, right: left + explicitWidth, width: explicitWidth };
  }
  const width = Math.round(window.innerWidth || docRect.width || 0);
  return { left: 0, right: width, width };
}

export function createAuditDrawer(root, { store, t, actions, apiBase = "" }) {
  let drawerEl = null;
  let shellRefs = null;
  let tabOrderBtnEl = null;
  let driftUi = null;
  let lastRenderedLang = "";
  let latestSafeFixes = [];
  let latestDriftReport = null;
  let cancelToken = 0;
  let activeAbortController = null;
  let activeBatchRestore = null;
  let scanStats = { scanned: 0, total: 0, found: 0 };
  let tabOrderOn = false;
  let tabLayerEl = null;
  let tabOrderRaf = 0;
  let tabListenersOn = false;
  let tabSummary = null;
  let selectedDriftIds = new Set();
  let driftTargetOverrides = Object.create(null);
  let activeDriftPreviews = new Map();
  let inFlightFixKeys = new Set();
  let batchFixInFlight = false;
  let nextFindingElId = 1;
  const findingElIds = new WeakMap();
  let scanUi = {
    mounted: false,
    fillEl: null,
    progressTextEl: null,
    phaseEl: null,
    metaEl: null,
  };

  function findingKey(item) {
    if (!item) return "";
    let elPart = item.selector || item.label || "";
    if (item.element && typeof item.element === "object") {
      let id = findingElIds.get(item.element);
      if (!id) {
        id = nextFindingElId++;
        findingElIds.set(item.element, id);
      }
      elPart = `el#${id}`;
    }
    return `${elPart}::${item.check || ""}::${item.fix?.prop || ""}`;
  }

  function reconcileResolvedFindings(resolvedItems) {
    const cur = store.getState();
    const isBatch = cur.auditMode === "batch";
    const reconciled = reconcileAuditFindingsAfterFix(cur.auditFindings || [], resolvedItems, { isBatch });
    if (reconciled.removedCount <= 0) return false;
    const patch = { auditFindings: reconciled.findings };
    if (isBatch) patch.auditBatchCounts = reconciled.batchCounts;
    store.setState(patch);
    return true;
  }

  function revertAllDriftPreviews() {
    if (!activeDriftPreviews.size) return;
    for (const entry of activeDriftPreviews.values()) {
      try {
        entry.revert();
      } catch {
        // Ignore cleanup errors
      }
    }
    activeDriftPreviews.clear();
  }

  function resetDriftStateForReport(report) {
    revertAllDriftPreviews();
    selectedDriftIds = new Set((report?.clusters || []).map((c) => c.id));
    driftTargetOverrides = Object.create(null);
  }

  function resetScanUiRefs() {
    scanUi = {
      mounted: false,
      fillEl: null,
      progressTextEl: null,
      phaseEl: null,
      metaEl: null,
    };
  }

  function formatScanMeta() {
    if (!scanStats.total) return "";
    return `${scanStats.scanned.toLocaleString()} / ${scanStats.total.toLocaleString()} DOM`;
  }

  function updateScanningProgressUi(state) {
    if (!drawerEl || !scanUi.mounted) return false;
    const pct = Math.max(0, Math.min(100, Number(state.auditProgress) || 0));
    if (scanUi.fillEl) {
      scanUi.fillEl.style.width = `${pct}%`;
    }
    if (scanUi.progressTextEl) {
      scanUi.progressTextEl.textContent = t("auditScanningProgress", "Scanning DOM… {p}%", { p: pct });
    }
    if (scanUi.phaseEl) {
      const phaseText = state.auditPhase || "";
      scanUi.phaseEl.textContent = phaseText;
      scanUi.phaseEl.style.display = phaseText ? "" : "none";
    }
    if (scanUi.metaEl) {
      const metaText = formatScanMeta();
      scanUi.metaEl.textContent = metaText;
      scanUi.metaEl.style.display = metaText ? "" : "none";
    }
    return true;
  }

  function restoreBatchViewport() {
    if (typeof activeBatchRestore === "function") {
      const fn = activeBatchRestore;
      activeBatchRestore = null;
      try {
        fn();
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  function stopScan() {
    cancelToken += 1;
    if (activeAbortController) {
      try {
        activeAbortController.abort();
      } catch {
        // Ignore abort errors
      }
      activeAbortController = null;
    }
    restoreBatchViewport();
    if (store.getState().auditScanning) {
      store.setState({ auditScanning: false, auditPhase: "" });
    }
  }

  function scheduleTabOrderSync() {
    if (!tabOrderOn || tabOrderRaf) return;
    tabOrderRaf = requestAnimationFrame(() => {
      tabOrderRaf = 0;
      renderTabOrderOverlay();
    });
  }

  function detachTabOrderListeners() {
    if (!tabListenersOn) return;
    tabListenersOn = false;
    window.removeEventListener("scroll", scheduleTabOrderSync, true);
    window.removeEventListener("resize", scheduleTabOrderSync);
  }

  function clearTabOrderOverlay() {
    if (tabOrderRaf) {
      cancelAnimationFrame(tabOrderRaf);
      tabOrderRaf = 0;
    }
    detachTabOrderListeners();
    if (tabLayerEl) {
      tabLayerEl.remove();
      tabLayerEl = null;
    }
    tabSummary = null;
  }

  function setTabOrderEnabled(next) {
    const enabled = Boolean(next);
    if (enabled === tabOrderOn) return;
    tabOrderOn = enabled;
    if (tabOrderOn) {
      if (!tabListenersOn) {
        tabListenersOn = true;
        window.addEventListener("scroll", scheduleTabOrderSync, true);
        window.addEventListener("resize", scheduleTabOrderSync, { passive: true });
      }
      renderTabOrderOverlay();
    } else {
      clearTabOrderOverlay();
    }
    if (tabOrderBtnEl && tabOrderBtnEl.isConnected) {
      tabOrderBtnEl.classList.toggle("is-primary", tabOrderOn);
      tabOrderBtnEl.setAttribute("aria-pressed", tabOrderOn ? "true" : "false");
      tabOrderBtnEl.textContent =
        tabOrderOn && tabSummary
          ? t("auditTabOrderBtnOn", "Tab Order ({n})", { n: tabSummary.total })
          : t("auditTabOrderBtn", "Tab Order");
    } else if (drawerEl) {
      render();
    }
  }

  function renderTabOrderOverlay() {
    if (!tabOrderOn) {
      clearTabOrderOverlay();
      return;
    }
    const vw = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1024);
    const vh = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 768);
    const graph = collectFocusableSequence(document, {
      isOverlayNode,
      getRect: (node) => getViewportRect(node) || node.getBoundingClientRect(),
      quickLabel,
      cssPath,
      maxStops: 120,
    });
    tabSummary = graph.summary;

    if (!tabLayerEl) {
      tabLayerEl = el("div", { class: "rl-tab-order-layer", "data-rl-tab-order": "1" });
      root.appendChild(tabLayerEl);
    }
    clear(tabLayerEl);

    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "rl-tab-order-svg");
    svg.setAttribute("width", String(vw));
    svg.setAttribute("height", String(vh));
    svg.setAttribute("viewBox", `0 0 ${vw} ${vh}`);
    svg.setAttribute("aria-hidden", "true");

    const defs = document.createElementNS(SVG_NS, "defs");
    const markerSpecs = [
      { id: "rl-tab-arr-norm", color: "#0284c7" },
      { id: "rl-tab-arr-pos", color: "#d97706" },
      { id: "rl-tab-arr-warn", color: "#e11d48" },
    ];
    for (const spec of markerSpecs) {
      const marker = document.createElementNS(SVG_NS, "marker");
      marker.setAttribute("id", spec.id);
      marker.setAttribute("viewBox", "0 0 10 10");
      marker.setAttribute("refX", "8");
      marker.setAttribute("refY", "5");
      marker.setAttribute("markerWidth", "6.5");
      marker.setAttribute("markerHeight", "6.5");
      marker.setAttribute("orient", "auto-start-reverse");
      const poly = document.createElementNS(SVG_NS, "path");
      poly.setAttribute("d", "M 0 1.2 L 8.8 5 L 0 8.8 z");
      poly.setAttribute("fill", spec.color);
      marker.appendChild(poly);
      defs.appendChild(marker);
    }
    svg.appendChild(defs);

    const clampX = (x) => Math.max(12, Math.min(vw - 12, x));
    const clampY = (y) => Math.max(12, Math.min(vh - 12, y));

    for (const edge of graph.edges) {
      const inView =
        (edge.y1 >= -40 && edge.y1 <= vh + 40) ||
        (edge.y2 >= -40 && edge.y2 <= vh + 40);
      if (!inView) continue;

      const x1 = clampX(edge.x1);
      const y1 = clampY(edge.y1);
      const x2 = clampX(edge.x2);
      const y2 = clampY(edge.y2);
      const dx = x2 - x1;
      const dy = y2 - y1;
      const dist = Math.hypot(dx, dy);
      if (dist < 4) continue;

      // Shorten path ends slightly so arrowheads land right outside the numbered badges
      const trim = Math.min(13, dist * 0.25);
      const sx = x1 + (dx / dist) * trim;
      const sy = y1 + (dy / dist) * trim;
      const ex = x2 - (dx / dist) * trim;
      const ey = y2 - (dy / dist) * trim;

      const bend = Math.min(24, dist * 0.14);
      const mx = (sx + ex) / 2 - (dy / dist) * bend;
      const my = (sy + ey) / 2 + (dx / dist) * bend;

      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`);
      path.setAttribute("fill", "none");
      path.setAttribute("stroke-linecap", "round");
      if (edge.kind === "positive-tabindex") {
        path.setAttribute("stroke", "#d97706");
        path.setAttribute("stroke-width", "2.2");
        path.setAttribute("stroke-dasharray", "5 4");
        path.setAttribute("marker-end", "url(#rl-tab-arr-pos)");
      } else if (edge.kind === "backjump" || edge.kind === "focus-trap") {
        path.setAttribute("stroke", "#e11d48");
        path.setAttribute("stroke-width", "2.4");
        path.setAttribute("stroke-dasharray", "4 3");
        path.setAttribute("marker-end", "url(#rl-tab-arr-warn)");
      } else {
        path.setAttribute("stroke", "rgba(2, 132, 199, 0.88)");
        path.setAttribute("stroke-width", "2");
        path.setAttribute("marker-end", "url(#rl-tab-arr-norm)");
      }
      svg.appendChild(path);
    }
    tabLayerEl.appendChild(svg);

    for (const node of graph.nodes) {
      if (node.by < -24 || node.by > vh + 24 || node.bx < -24 || node.bx > vw + 24) continue;
      const left = Math.max(12, Math.min(vw - 14, Math.round(node.bx)));
      const top = Math.max(12, Math.min(vh - 14, Math.round(node.by)));
      const cls =
        node.anomaly === "positive-tabindex"
          ? "rl-tab-badge is-pos"
          : node.anomaly === "backjump" || node.anomaly === "focus-trap"
            ? "rl-tab-badge is-anomaly"
            : "rl-tab-badge";
      const note =
        node.anomaly === "positive-tabindex"
          ? ` · tabindex=${node.tabIndex} (overrides DOM order)`
          : node.anomaly === "focus-trap"
            ? " · focus escapes modal boundary"
            : node.anomaly === "backjump"
              ? " · visual back-jump"
              : "";
      const badge = el("button", {
        type: "button",
        class: cls,
        style: { left: `${left}px`, top: `${top}px` },
        title: `#${node.order} · ${node.label}${note}`,
        text: node.tabIndex > 0 ? `${node.order}*` : String(node.order),
        onMouseenter: () => node.element && actions.highlightElement(node.element),
        onMouseleave: () => actions.clearHighlight(),
        onClick: () => {
          if (node.element) {
            node.element.scrollIntoView({ behavior: "smooth", block: "center" });
            actions.pulseElement(node.element);
          }
        },
      });
      tabLayerEl.appendChild(badge);
    }

    const s = graph.summary;
    const legend = el("div", { class: "rl-tab-legend", role: "status" }, [
      el("span", { class: "rl-tab-legend-dot is-norm" }),
      el("span", {
        class: "rl-mono",
        text: t("auditTabOrderLegend", "Tab Order · {n} stops", { n: s.total }),
      }),
      s.anomalies > 0
        ? el("span", {
            class: "rl-tab-legend-warn rl-mono",
            text: t("auditTabOrderAnomalies", "{n} jumps/traps", { n: s.anomalies }),
          })
        : null,
      el("button", {
        type: "button",
        class: "rl-tab-legend-close",
        title: t("close", "Close"),
        text: "×",
        onClick: () => setTabOrderEnabled(false),
      }),
    ]);
    tabLayerEl.appendChild(legend);
  }

  function close() {
    stopScan();
    revertAllDriftPreviews();
    inFlightFixKeys.clear();
    batchFixInFlight = false;
    tabOrderOn = false;
    clearTabOrderOverlay();
    resetScanUiRefs();
    if (drawerEl) {
      drawerEl.remove();
      drawerEl = null;
    }
    shellRefs = null;
    tabOrderBtnEl = null;
    driftUi = null;
    latestSafeFixes = [];
    latestDriftReport = null;
    lastRenderedLang = "";
  }

  function formatFinding(row, node, extra = {}) {
    const titleMeta = CHECK_TITLE_KEYS[row.check];
    const element = row.element || node || null;
    const label = row.label || (element ? quickLabel(element) : "");
    const selector = row.selector || (element ? cssPath(element) : "");
    let detail = "";
    if (row.fix) {
      if (row.check === "targetSize") {
        detail = t("auditFixTargetSummary", "Resize target {before} → ≥{after}", { before: row.fix.before, after: row.fix.after });
      } else if (row.check === "overflow") {
        detail = t("auditFixOverflowSummary", "Constrain {excess} overflow ({after})", { excess: row.value || row.fix.before, after: row.fix.after });
      } else {
        detail = row.fix.summary || t("auditFixPropSummary", "Fix {prop}: {before} → {after}", { prop: row.fix.prop, before: row.fix.before, after: row.fix.after });
      }
    } else {
      detail = t("auditMeasured", "Measured {val}", { val: row.value });
    }

    return {
      ...row,
      ...extra,
      element,
      label,
      selector,
      title: titleMeta ? t(titleMeta[0], titleMeta[1]) : row.check,
      detail,
    };
  }

  async function scanPassAsync({ token, signal, viewportBounds, progressStart = 0, progressEnd = 100, focusIndex, collectDrift = false, quiet = false }) {
    const rawNodes = document.body ? document.body.querySelectorAll("*") : [];
    const total = Math.max(1, rawNodes.length);
    const collected = [];
    const headingEntries = [];
    const idEntries = [];
    const rootTokens = collectDrift ? collectRootDesignTokens(document, window) : null;
    const tokenizedPropIndex = collectDrift ? buildTokenizedPropIndex(document, window) : null;
    const driftCollector = collectDrift
      ? createTokenDriftCollector(rootTokens, tokenizedPropIndex, { cssPath })
      : null;

    // Pre-index non-empty <label for="..."> targets once per pass for O(1) form-label lookup
    const labelForSet = new Set();
    if (document.body) {
      const labels = document.body.querySelectorAll("label[for]");
      for (let i = 0; i < labels.length; i += 1) {
        const lbl = labels[i];
        if (!lbl || isOverlayNode(lbl)) continue;
        const targetId = String(lbl.getAttribute("for") || "").trim();
        if (targetId && String(lbl.textContent || "").trim().length > 0) {
          labelForSet.add(targetId);
        }
      }
    }

    // Per-pass WeakMap caches turn repeated ancestor walks & style/rect reads into O(1) lookups
    const styleCache = new WeakMap();
    const rectCache = new WeakMap();
    const bgCache = new WeakMap();
    const overflowContainCache = new WeakMap();

    const cachedGetStyle = (el) => {
      let cs = styleCache.get(el);
      if (cs === undefined) {
        cs = getComputedStyle(el);
        styleCache.set(el, cs);
      }
      return cs;
    };

    const cachedGetRect = (el) => {
      let rect = rectCache.get(el);
      if (rect === undefined) {
        rect = el.getBoundingClientRect();
        rectCache.set(el, rect);
      }
      return rect;
    };

    let lastProgress = progressStart;
    let lastProgressTs = -Infinity;
    scanStats = { scanned: 0, total: rawNodes.length, found: 0 };

    const result = await runTimeSliced({
      items: rawNodes,
      total: rawNodes.length,
      priority: "user-visible",
      budgetMs: INTERACTIVE_SLICE_BUDGET_MS,
      frameBudgetMs: INTERACTIVE_FRAME_BUDGET_MS,
      minItemsPerSlice: 8,
      checkInterval: 16,
      signal,
      shouldContinue: () => token === cancelToken,
      processItem: (node) => {
        if (!node || node.nodeType !== 1 || isOverlayNode(node)) return;
        const tag = node.tagName.toLowerCase();
        if (NON_VISUAL_AUDIT_TAGS.has(tag)) return;

        const rect = cachedGetRect(node);
        if (rect.width === 0 && rect.height === 0) return;

        // Collect visible headings incrementally in document order (avoids upfront O(N) pass)
        if ((tag.length === 2 && tag[0] === "h" && tag[1] >= "1" && tag[1] <= "6") || node.getAttribute("role") === "heading") {
          const entry = extractHeadingEntry(node, { rect, quickLabel, cssPath });
          if (entry) headingEntries.push(entry);
        }

        const cs = cachedGetStyle(node);
        if (driftCollector) {
          driftCollector.sampleElement(node, cs, rect, cachedGetStyle);
        }
        const contained = isOverflowContainedByAncestor(node, viewportBounds, cachedGetStyle, {
          getRect: cachedGetRect,
          cache: overflowContainCache,
        });

        // Track non-empty DOM ids for duplicate-id detection
        const rawId = typeof node.getAttribute === "function" ? String(node.getAttribute("id") || "").trim() : "";
        if (rawId) {
          idEntries.push({
            id: rawId,
            element: node,
            label: quickLabel(node),
            selector: cssPath(node),
          });
        }

        // 0. Specialized form-label & empty-link detectors (supersede generic "name" fail on same element)
        let hasInputLabelFail = false;
        if (tag === "input" || tag === "select" || tag === "textarea") {
          const wrapLbl = typeof node.closest === "function" ? node.closest("label") : null;
          const hasWrappingLabel = Boolean(wrapLbl && String(wrapLbl.textContent || "").trim().length > 0);
          const il = auditFormLabelDescriptor({
            tag,
            inputType: node.getAttribute("type") || "",
            id: rawId,
            nameAttr: node.getAttribute("name") || "",
            testId: node.getAttribute("data-testid") || "",
            placeholder: node.getAttribute("placeholder") || "",
            ariaLabel: node.getAttribute("aria-label") || "",
            ariaLabelledByText: resolveLabelledByText(node),
            title: node.getAttribute("title") || "",
            hasWrappingLabel,
            hasForLabel: Boolean(rawId && labelForSet.has(rawId)),
            ariaHidden: node.getAttribute("aria-hidden") === "true",
          });
          if (il) {
            hasInputLabelFail = true;
            collected.push(formatFinding(il, node));
          }
        }

        let hasEmptyLinkFail = false;
        if (tag === "a") {
          const imgAlt =
            typeof node.querySelector === "function"
              ? String(
                  node.querySelector("img[alt]")?.getAttribute("alt") ||
                    node.querySelector("svg > title")?.textContent ||
                    ""
                ).trim()
              : "";
          const elink = auditEmptyLinkDescriptor({
            tag,
            href: node.getAttribute("href") || "",
            id: rawId,
            testId: node.getAttribute("data-testid") || "",
            text: node.innerText || node.textContent || "",
            ariaLabel: node.getAttribute("aria-label") || "",
            ariaLabelledByText: resolveLabelledByText(node),
            title: node.getAttribute("title") || "",
            imgAlt,
            ariaHidden: node.getAttribute("aria-hidden") === "true",
            tabIndex: node.getAttribute("tabindex") ?? 0,
          });
          if (elink) {
            hasEmptyLinkFail = true;
            collected.push(formatFinding(elink, node));
          }
        }

        // 0b. Invalid ARIA role / unknown or misspelled aria-* attributes / invalid enum values
        const roleAttr = node.getAttribute("role");
        let ariaAttrs = null;
        if (node.attributes && node.attributes.length > 0) {
          for (let ai = 0; ai < node.attributes.length; ai += 1) {
            const attr = node.attributes[ai];
            if (attr && attr.name && attr.name.toLowerCase().startsWith("aria-")) {
              if (!ariaAttrs) ariaAttrs = [];
              ariaAttrs.push({ name: attr.name, value: attr.value });
            }
          }
        }
        if (roleAttr !== null || ariaAttrs) {
          const ariaFinding = auditAriaDescriptor({ role: roleAttr || "", ariaAttrs: ariaAttrs || [] });
          if (ariaFinding) collected.push(formatFinding(ariaFinding, node));
        }

        // 1. Existing WCAG contrast, alt, accessible name, target size, viewport overflow, text clipping
        const rows = auditElement(node, {
          viewportBounds,
          viewportWidth: viewportBounds.width,
          overflowContained: contained,
          computedStyle: cs,
          rect,
          getStyle: cachedGetStyle,
          bgCache,
        });
        for (const r of rows) {
          if (r.status === "pass") continue;
          if (r.check === "name" && (hasInputLabelFail || hasEmptyLinkFail)) continue;
          const extra =
            r.check === "overflow"
              ? {
                  _overflowMeta: {
                    minWidthPx: parseFloat(cs.minWidth) || 0,
                    explicitWidthPx: node.style?.width ? parseFloat(cs.width) || 0 : 0,
                    nowrap: cs.whiteSpace === "nowrap" || cs.whiteSpace === "pre",
                    replacedMedia: /^(img|video|canvas|iframe|table|pre|svg)$/.test(tag),
                    rectWidth: Math.round(rect.width),
                    scrollWidth: Math.round(node.scrollWidth || 0),
                    clientWidth: Math.round(node.clientWidth || 0),
                  },
                }
              : {};
          collected.push(formatFinding(r, node, extra));
        }

        // 2. Broken focus order (positive tabindex > 0)
        if (node.hasAttribute("tabindex")) {
          const fo = auditFocusOrderDescriptor({
            tag,
            hasHref: node.hasAttribute("href"),
            inputType: node.getAttribute("type") || "",
            hasTabIndex: true,
            tabIndexAttr: node.getAttribute("tabindex"),
          });
          if (fo) collected.push(formatFinding(fo, node));
        }

        // 3. Missing :focus-visible indicator
        const fv = auditFocusVisibleElement(node, focusIndex, cs);
        if (fv) collected.push(formatFinding(fv, node));

        // 4. Images without explicit width/height dimensions (CLS)
        if (tag === "img") {
          const clsFinding = auditImageClsDescriptor({
            hasWidthAttr: node.hasAttribute("width"),
            hasHeightAttr: node.hasAttribute("height"),
            widthAttr: node.getAttribute("width"),
            heightAttr: node.getAttribute("height"),
            cssAspectRatio: cs.aspectRatio,
            naturalWidth: node.naturalWidth,
            naturalHeight: node.naturalHeight,
            renderedWidth: rect.width,
            renderedHeight: rect.height,
            position: cs.position,
          });
          if (clsFinding) collected.push(formatFinding(clsFinding, node));
        }
      },
      onSlice: ({ processed, now }) => {
        if (token !== cancelToken || quiet) return;
        scanStats = { scanned: processed, total: rawNodes.length, found: collected.length };
        const ratio = processed / total;
        const progress = Math.min(progressEnd, Math.round(progressStart + ratio * (progressEnd - progressStart)));
        if (now - lastProgressTs >= 48 || processed >= rawNodes.length) {
          lastProgressTs = now;
          if (progress !== lastProgress) {
            lastProgress = progress;
            store.setState({ auditProgress: progress });
          } else {
            updateScanningProgressUi(store.getState());
          }
        }
      },
    });

    if (result.cancelled || token !== cancelToken) return null;

    // Evaluate document-order heading hierarchy & duplicate DOM ids collected during the incremental pass
    const headingFindings = auditHeadingHierarchy(headingEntries).map((hf) => formatFinding(hf, hf.element));
    const dupIdFindings = auditDuplicateIds(idEntries).map((df) => formatFinding(df, df.element));

    const rawOverflow = collected.filter((f) => f.check === "overflow");
    const nonOverflow = collected.filter((f) => f.check !== "overflow");
    const prunedOverflow = pruneCascadeOverflowFindings(rawOverflow, viewportBounds.width).map((f) => {
      const cleaned = { ...f };
      delete cleaned._overflowMeta;
      return cleaned;
    });
    const findings = [...headingFindings, ...dupIdFindings, ...nonOverflow, ...prunedOverflow];
    const driftReport = driftCollector ? analyzeTokenDrift(driftCollector, rootTokens) : null;
    return { findings, driftReport };
  }

  async function runScan({ quiet = false } = {}) {
    stopScan();
    if (!quiet) {
      revertAllDriftPreviews();
      inFlightFixKeys.clear();
      batchFixInFlight = false;
    }
    const token = ++cancelToken;
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    activeAbortController = controller;
    const signal = controller ? controller.signal : null;
    const curState = store.getState();
    const activeVp = curState.viewportWidth;
    const viewportBounds = activeViewportBounds(activeVp);

    if (!quiet) {
      scanStats = { scanned: 0, total: 0, found: 0 };
      store.setState({
        auditMode: "single",
        auditBpFilter: "all",
        auditBatchCounts: null,
        auditPhase: "",
        auditScanning: true,
        auditProgress: 0,
        auditFindings: [],
      });
    }

    const focusIndex = buildFocusStyleIndex(document);
    if (token !== cancelToken) return;

    const shouldCollectDrift = !quiet || curState.auditSection === "tokens";
    const pass = await scanPassAsync({
      token,
      signal,
      viewportBounds,
      progressStart: 0,
      progressEnd: 100,
      focusIndex,
      collectDrift: shouldCollectDrift,
      quiet,
    });
    if (token !== cancelToken || !pass) return;
    if (activeAbortController === controller) activeAbortController = null;

    if (shouldCollectDrift) {
      resetDriftStateForReport(pass.driftReport);
    }
    const nextPatch = {
      auditFindings: pass.findings,
      ...(shouldCollectDrift ? { auditDriftReport: pass.driftReport } : {}),
    };
    if (!quiet) {
      nextPatch.auditScanning = false;
      nextPatch.auditProgress = 100;
      nextPatch.auditPhase = "";
    }
    store.setState(nextPatch);
  }

  async function runBatchScan() {
    stopScan();
    const token = ++cancelToken;
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    activeAbortController = controller;
    const signal = controller ? controller.signal : null;
    const docEl = document.documentElement;
    const saved = {
      width: docEl.style.width,
      maxWidth: docEl.style.maxWidth,
      marginInline: docEl.style.marginInline,
      boxShadow: docEl.style.boxShadow,
      scrollX: window.scrollX || 0,
      scrollY: window.scrollY || 0,
    };

    let overrideStyleEl = null;
    const removeOverrideStyle = () => {
      if (overrideStyleEl && overrideStyleEl.parentNode) {
        overrideStyleEl.parentNode.removeChild(overrideStyleEl);
      }
      overrideStyleEl = null;
    };

    activeBatchRestore = () => {
      removeOverrideStyle();
      docEl.style.width = saved.width;
      docEl.style.maxWidth = saved.maxWidth;
      docEl.style.marginInline = saved.marginInline;
      docEl.style.boxShadow = saved.boxShadow;
      window.scrollTo(saved.scrollX, saved.scrollY);
    };

    scanStats = { scanned: 0, total: 0, found: 0 };
    store.setState({
      auditMode: "batch",
      auditBpFilter: "all",
      auditBatchCounts: null,
      auditScanning: true,
      auditProgress: 0,
      auditFindings: [],
      auditPhase: t("auditBatchPhaseMobile", "Scanning Mobile (390px)…"),
    });

    try {
      await yieldToFrame({ signal });
      if (token !== cancelToken) return;

      const focusIndex = buildFocusStyleIndex(document);
      const mobileVp = BATCH_VIEWPORTS[0];
      const desktopVp = BATCH_VIEWPORTS[1];

      // Pass 1: Mobile 390px
      const mobileMediaCss = buildBatchMediaOverrideCss(document, mobileVp.width);
      if (mobileMediaCss) {
        overrideStyleEl = document.createElement("style");
        overrideStyleEl.setAttribute("data-rl-batch-vp", String(mobileVp.width));
        overrideStyleEl.textContent = mobileMediaCss;
        (document.head || document.documentElement).appendChild(overrideStyleEl);
      }
      docEl.style.width = `${mobileVp.width}px`;
      docEl.style.maxWidth = `${mobileVp.width}px`;
      docEl.style.marginInline = "auto";
      docEl.style.boxShadow = "none";

      await waitFrames(2);
      if (token !== cancelToken) return;

      const mobileBounds = activeViewportBounds(mobileVp.width);
      const mobilePass = await scanPassAsync({
        token,
        signal,
        viewportBounds: mobileBounds,
        progressStart: 0,
        progressEnd: 50,
        focusIndex,
        collectDrift: false,
      });
      if (token !== cancelToken || !mobilePass) return;

      // Pass 2: Desktop 1440px
      removeOverrideStyle();
      store.setState({
        auditProgress: 52,
        auditPhase: t("auditBatchPhaseDesktop", "Scanning Desktop (1440px)…"),
      });

      const naturalWidth = Math.round(window.innerWidth || desktopVp.width);
      if (naturalWidth >= 1280) {
        docEl.style.width = "";
        docEl.style.maxWidth = "";
        docEl.style.marginInline = "";
        docEl.style.boxShadow = "";
      } else {
        docEl.style.width = `${desktopVp.width}px`;
        docEl.style.maxWidth = `${desktopVp.width}px`;
        docEl.style.marginInline = "0";
        docEl.style.boxShadow = "none";
      }

      await waitFrames(2);
      if (token !== cancelToken) return;

      const desktopTargetWidth = naturalWidth >= 1280 ? naturalWidth : desktopVp.width;
      const desktopBounds = activeViewportBounds(desktopTargetWidth);
      const desktopPass = await scanPassAsync({
        token,
        signal,
        viewportBounds: desktopBounds,
        progressStart: 52,
        progressEnd: 100,
        focusIndex,
        collectDrift: true,
      });
      if (token !== cancelToken || !desktopPass) return;

      const merged = mergeBatchAuditFindings(mobilePass.findings, desktopPass.findings);
      restoreBatchViewport();
      await waitFrames(1);
      if (token !== cancelToken) return;

      if (activeAbortController === controller) activeAbortController = null;
      resetDriftStateForReport(desktopPass.driftReport);
      store.setState({
        auditScanning: false,
        auditProgress: 100,
        auditPhase: "",
        auditMode: "batch",
        auditBatchCounts: merged.counts,
        auditFindings: merged.findings,
        auditDriftReport: desktopPass.driftReport,
      });
    } finally {
      if (activeAbortController === controller) activeAbortController = null;
      restoreBatchViewport();
    }
  }

  function renderFindingCard(item, isBatch) {
    const severityColor = item.status === "fail" ? "var(--rl-ink)" : "var(--rl-amber)";
    const swatchPair =
      item.check === "contrast" && item.fix
        ? el("span", { class: "rl-swatch-pair", "aria-hidden": "true" }, [
            el("span", { class: "rl-swatch-dot", style: { background: item.fix.before } }),
            el("span", { class: "rl-swatch-arrow", text: "→" }),
            el("span", { class: "rl-swatch-dot", style: { background: item.fix.after } }),
          ])
        : null;

    const bpTag = isBatch && item.bpScope
      ? el("span", {
          class: `rl-bp-tag is-${item.bpScope}`,
          text: item.bpScope === "mobile" ? "390px" : item.bpScope === "desktop" ? "1440px" : "390 + 1440",
        })
      : null;

    const isMobileOnly = isBatch && item.bpScope === "mobile";

    return el(
      "div",
      {
        class: "rl-list-item",
        onMouseenter: () => item.element && actions.highlightElement(item.element),
        onMouseleave: () => actions.clearHighlight(),
      },
      [
        el("div", { class: "rl-list-top rl-audit-card-top" }, [
          el("div", { class: "rl-audit-title-row" }, [
            el("span", { style: { fontWeight: "600", color: severityColor, fontSize: "12px" }, text: item.title }),
            bpTag,
          ]),
          el("span", { class: "rl-mono", style: { fontSize: "11px", color: "var(--rl-text-dim)", flexShrink: "0" }, text: item.value || "" }),
        ]),
        el("div", {
          class: "rl-mono rl-list-selector",
          title: item.selector || item.label || "",
          text: item.label || item.selector || "",
        }),
        el("div", { class: "rl-list-text rl-audit-detail" }, [
          swatchPair,
          el("span", { text: item.detail || "" }),
        ]),
        el("div", { class: "rl-list-foot" }, [
          el("div", { class: "rl-audit-foot-left" }, [
            el("button", {
              class: "rl-btn is-sm",
              type: "button",
              text: t("jump", "Jump"),
              onClick: () => {
                if (item.element) {
                  item.element.scrollIntoView({ behavior: "smooth", block: "center" });
                  actions.pulseElement(item.element);
                }
              },
            }),
            isMobileOnly
              ? el("button", {
                  class: "rl-btn is-sm",
                  type: "button",
                  text: t("auditPreviewMobile", "Preview 390px"),
                  onClick: () => {
                    actions.setViewport(390);
                    requestAnimationFrame(() => {
                      if (item.element) {
                        item.element.scrollIntoView({ behavior: "smooth", block: "center" });
                        actions.pulseElement(item.element);
                      }
                    });
                  },
                })
              : null,
          ]),
          item.fix
            ? (() => {
                const key = findingKey(item);
                const busy = inFlightFixKeys.has(key);
                const fixBtn = el("button", {
                  class: "rl-btn is-primary is-sm",
                  type: "button",
                  disabled: busy ? "disabled" : null,
                  text: t("fixAndPin", "Fix & Pin"),
                  onClick: async () => {
                    if (inFlightFixKeys.has(key)) return;
                    inFlightFixKeys.add(key);
                    fixBtn.disabled = true;
                    actions.clearHighlight?.();
                    try {
                      const committed = await actions.commitAuditFix(item.element, item);
                      if (committed || item.element?.isConnected === false) {
                        reconcileResolvedFindings([item]);
                      }
                    } finally {
                      inFlightFixKeys.delete(key);
                      if (fixBtn.isConnected) fixBtn.disabled = false;
                    }
                  },
                });
                return fixBtn;
              })()
            : null,
        ]),
      ]
    );
  }

  function effectiveDriftTarget(cluster) {
    return driftTargetOverrides[cluster.id] || cluster.target;
  }

  function toggleClusterPreview(cluster) {
    const existing = activeDriftPreviews.get(cluster.id);
    if (existing) {
      try {
        existing.revert();
      } catch {
        // ignore
      }
      activeDriftPreviews.delete(cluster.id);
      if (!syncDriftUiInPlace()) render();
      return;
    }
    const target = effectiveDriftTarget(cluster);
    const res = applyTokenDriftClusterLive(cluster, target);
    if (res.appliedCount > 0) {
      activeDriftPreviews.set(cluster.id, { revert: res.revert, cluster, target });
    }
    if (!syncDriftUiInPlace()) render();
  }

  function togglePreviewAllSelected(report) {
    const clusters = (report?.clusters || []).filter((c) => selectedDriftIds.has(c.id));
    if (!clusters.length) return;
    if (activeDriftPreviews.size > 0) {
      revertAllDriftPreviews();
      if (!syncDriftUiInPlace()) render();
      return;
    }
    for (const c of clusters) {
      const target = effectiveDriftTarget(c);
      const res = applyTokenDriftClusterLive(c, target);
      if (res.appliedCount > 0) {
        activeDriftPreviews.set(c.id, { revert: res.revert, cluster: c, target });
      }
    }
    if (!syncDriftUiInPlace()) render();
  }

  function syncDriftUiInPlace() {
    if (!driftUi || !drawerEl || !drawerEl.isConnected) return false;
    const clusters = store.getState().auditDriftReport?.clusters || [];
    const selectedCount = clusters.filter((c) => selectedDriftIds.has(c.id)).length;
    if (driftUi.selectAllBtn) {
      driftUi.selectAllBtn.textContent =
        selectedDriftIds.size === clusters.length
          ? t("tokenDriftSelectNone", "Deselect all")
          : t("tokenDriftSelectAll", "Select all");
    }
    if (driftUi.previewAllBtn) {
      const hasPrev = activeDriftPreviews.size > 0;
      driftUi.previewAllBtn.classList.toggle("is-primary", hasPrev);
      driftUi.previewAllBtn.disabled = selectedCount === 0 && !hasPrev;
      driftUi.previewAllBtn.textContent = hasPrev
        ? t("tokenDriftRevertPreview", "Revert preview")
        : t("tokenDriftPreviewAll", "Preview all");
    }
    if (driftUi.sendPlanBtn) {
      driftUi.sendPlanBtn.disabled = selectedCount === 0;
      driftUi.sendPlanBtn.textContent = t("tokenDriftSendPlan", "Send Refactoring Plan ({n})", { n: selectedCount });
    }
    for (const [cid, entry] of driftUi.cards) {
      const sel = selectedDriftIds.has(cid);
      const prev = activeDriftPreviews.has(cid);
      entry.card.classList.toggle("is-checked", sel);
      if (entry.checkbox) entry.checkbox.checked = sel;
      if (entry.previewBtn) {
        entry.previewBtn.classList.toggle("is-primary", prev);
        entry.previewBtn.setAttribute("aria-pressed", prev ? "true" : "false");
        entry.previewBtn.textContent = prev
          ? t("tokenDriftPreviewing", "Previewing")
          : t("tokenDriftPreview", "Preview");
      }
    }
    return true;
  }

  async function sendTokenDriftPlan(report) {
    if (!report || typeof actions.commitTokenDriftPlan !== "function") return;
    const chosenIds = Array.from(selectedDriftIds);
    const chosenClusters = (report.clusters || []).filter((c) => selectedDriftIds.has(c.id));
    if (!chosenClusters.length) return;

    const built = buildTokenDriftRefactorPlan(report, chosenIds, driftTargetOverrides);
    const targets = [];
    const targetSet = new Set();
    const sources = [];
    const srcSet = new Set();

    for (const c of chosenClusters) {
      for (const node of c.elements || []) {
        if (!node || node.isConnected === false) continue;
        if (!targetSet.has(node)) {
          targetSet.add(node);
          targets.push(node);
          if (sources.length < 16) {
            const src = inspectElementSource(node, { fresh: true });
            if (src) {
              const key = `${src.component || ""}|${src.file || ""}|${src.line || ""}`;
              if (!srcSet.has(key)) {
                srcSet.add(key);
                sources.push(src);
              }
            }
          }
        }
      }
    }

    const primary = targets[0] || document.body;
    const rect = primary ? getViewportRect(primary) || primary.getBoundingClientRect() : { right: 120, top: 80 };

    // Transfer any active live previews to the pin's Undo lifecycle
    const previewEntries = Array.from(activeDriftPreviews.values());
    activeDriftPreviews.clear();
    const hasLivePreviews = previewEntries.length > 0;
    const revert = hasLivePreviews
      ? () => {
          for (let i = previewEntries.length - 1; i >= 0; i -= 1) {
            try {
              previewEntries[i].revert();
            } catch {
              // ignore
            }
          }
        }
      : null;
    const reapply = hasLivePreviews
      ? () => {
          for (let i = 0; i < previewEntries.length; i += 1) {
            const item = previewEntries[i];
            const re = applyTokenDriftClusterLive(item.cluster, item.target);
            previewEntries[i] = { ...item, revert: re.revert };
          }
        }
      : null;

    await actions.commitTokenDriftPlan({
      targets,
      clusterCount: built.tokenDriftPlan.clusterCount,
      revert,
      reapply,
      draft: {
        kind: "group",
        tag: "token-drift",
        target: primary,
        targets,
        selector: built.selectors[0] || "body",
        selectors: built.selectors.length ? built.selectors : ["body"],
        label: t("tokenDriftPinLabel", "Token Drift Plan ({n} clusters)", { n: built.tokenDriftPlan.clusterCount }),
        component: sources[0]?.component || null,
        source: sources[0] || null,
        sources: sources.length > 1 ? sources : undefined,
        comment: built.comment,
        changes: built.changes,
        tokenDriftPlan: built.tokenDriftPlan,
        edits: {},
        silentToast: true,
        relX: 0.92,
        relY: 0.14,
        pageX: Math.round((rect.right || 120) + (window.scrollX || 0)),
        pageY: Math.round((rect.top || 80) + (window.scrollY || 0)),
      },
    });
    render();
  }

  function renderDriftClusterCard(cluster) {
    const selected = selectedDriftIds.has(cluster.id);
    const target = effectiveDriftTarget(cluster);
    const isPreviewing = activeDriftPreviews.has(cluster.id);
    const firstEl = (cluster.elements || []).find((n) => n && n.isConnected !== false) || null;
    const isColor = cluster.category === "color";

    const kindLabel =
      cluster.kind === "near-duplicate"
        ? t("tokenDriftKindNearDup", "Near-duplicate")
        : cluster.kind === "hardcoded-token"
          ? t("tokenDriftKindHardcoded", "Hardcoded")
          : t("tokenDriftKindOffToken", "Off-token");

    const catLabelMap = {
      color: t("tokenDriftCatColor", "Color"),
      radius: t("tokenDriftCatRadius", "Radius"),
      spacing: t("tokenDriftCatSpacing", "Spacing"),
      font: cluster.subCategory === "font-family"
        ? t("tokenDriftCatFontFamily", "Font")
        : t("tokenDriftCatFontSize", "Type size"),
    };

    const variantChips = cluster.variants.slice(0, 6).map((v) =>
      el("span", { class: "rl-drift-chip", title: `${v.value} (${v.count}×)` }, [
        isColor ? el("span", { class: "rl-swatch-dot", style: { background: v.value } }) : null,
        el("span", { class: "rl-mono", text: v.value }),
        v.count > 1 ? el("span", { class: "rl-drift-chip-cnt rl-mono", text: `×${v.count}` }) : null,
      ])
    );

    const hasAlts = Array.isArray(cluster.alternatives) && cluster.alternatives.length > 1;
    const targetSwatchDot = isColor
      ? el("span", {
          class: "rl-swatch-dot",
          style: { background: target?.resolvedValue || "", display: target?.resolvedValue ? "" : "none" },
        })
      : null;
    const targetDeltaEl = el("span", {
      class: "rl-drift-delta rl-mono",
      text: target?.deltaLabel || "",
      style: { display: target?.deltaLabel ? "" : "none" },
    });
    const targetRow = el("div", { class: "rl-drift-target-row" }, [
      el("span", { class: "rl-drift-arrow", text: "→", "aria-hidden": "true" }),
      targetSwatchDot,
      hasAlts
        ? el(
            "select",
            {
              class: "rl-drift-select is-inline rl-mono",
              "aria-label": t("tokenDriftPickToken", "Select :root token"),
              onChange: (ev) => {
                const chosenName = ev.target.value;
                const match = cluster.alternatives.find((a) => a.name === chosenName);
                if (match) {
                  const nextTarget = { kind: "root-token", ...match };
                  driftTargetOverrides[cluster.id] = nextTarget;
                  if (targetSwatchDot) {
                    targetSwatchDot.style.background = nextTarget.resolvedValue || "";
                    targetSwatchDot.style.display = nextTarget.resolvedValue ? "" : "none";
                  }
                  targetDeltaEl.textContent = nextTarget.deltaLabel || "";
                  targetDeltaEl.style.display = nextTarget.deltaLabel ? "" : "none";
                  if (activeDriftPreviews.has(cluster.id)) {
                    const prev = activeDriftPreviews.get(cluster.id);
                    try { prev.revert(); } catch {}
                    const nextRes = applyTokenDriftClusterLive(cluster, nextTarget);
                    activeDriftPreviews.set(cluster.id, { revert: nextRes.revert, cluster, target: nextTarget });
                  }
                  syncDriftUiInPlace();
                }
              },
            },
            cluster.alternatives.map((alt) => {
              const opt = el("option", {
                value: alt.name,
                text: `var(${alt.name}) · ${alt.resolvedValue}`,
              });
              if (target?.name === alt.name) opt.selected = true;
              return opt;
            })
          )
        : el("span", {
            class: `rl-drift-token-pill rl-mono${target?.kind === "root-token" ? " is-root" : ""}`,
            text: target?.cssValue || "",
          }),
      !hasAlts && target?.name && target?.resolvedValue
        ? el("span", { class: "rl-drift-resolved rl-mono", text: target.resolvedValue })
        : null,
      targetDeltaEl,
    ]);

    const canPreviewLive = Boolean(firstEl && cluster.primaryProp !== "padding");

    const checkboxEl = el("input", {
      type: "checkbox",
      class: "rl-drift-checkbox",
      checked: selected ? "checked" : null,
      onChange: () => {
        if (selectedDriftIds.has(cluster.id)) selectedDriftIds.delete(cluster.id);
        else selectedDriftIds.add(cluster.id);
        if (!syncDriftUiInPlace()) render();
      },
    });
    const previewBtnEl = canPreviewLive
      ? el("button", {
          class: `rl-btn is-sm${isPreviewing ? " is-primary" : ""}`,
          type: "button",
          "data-drift-preview": cluster.id,
          "aria-pressed": isPreviewing ? "true" : "false",
          text: isPreviewing ? t("tokenDriftPreviewing", "Previewing") : t("tokenDriftPreview", "Preview"),
          onClick: () => toggleClusterPreview(cluster),
        })
      : null;

    const cardEl = el(
      "div",
      {
        class: `rl-list-item rl-drift-card${selected ? " is-checked" : ""}`,
        "data-drift-cluster": cluster.id,
        onMouseenter: () => firstEl && actions.highlightElement(firstEl),
        onMouseleave: () => actions.clearHighlight(),
      },
      [
        el("div", { class: "rl-list-top rl-drift-card-top" }, [
          el("label", { class: "rl-drift-check-label" }, [
            checkboxEl,
            el("span", { class: `rl-drift-cat is-${cluster.category}`, text: catLabelMap[cluster.category] || cluster.category }),
            el("span", { class: "rl-drift-kind", text: kindLabel }),
          ]),
          el("span", {
            class: "rl-mono rl-drift-el-count",
            text: t("tokenDriftElsCount", "{n} el", { n: cluster.elementCount }),
          }),
        ]),
        el("div", { class: "rl-drift-variants" }, variantChips),
        targetRow,
        cluster.selectors?.length
          ? el("div", {
              class: "rl-mono rl-list-selector",
              title: cluster.selectors.join(", "),
              text: cluster.selectors.slice(0, 2).join(", ") + (cluster.selectors.length > 2 ? ` +${cluster.selectors.length - 2}` : ""),
            })
          : null,
        el("div", { class: "rl-list-foot" }, [
          el("div", { class: "rl-audit-foot-left" }, [
            firstEl
              ? el("button", {
                  class: "rl-btn is-sm",
                  type: "button",
                  text: t("jump", "Jump"),
                  onClick: () => {
                    firstEl.scrollIntoView({ behavior: "smooth", block: "center" });
                    actions.pulseElement(firstEl);
                  },
                })
              : null,
            previewBtnEl,
          ]),
          el("span", { class: "rl-mono", style: { fontSize: "10.5px", color: "var(--rl-text-muted)" }, text: cluster.props.slice(0, 2).join(" · ") }),
        ]),
      ]
    );
    return { card: cardEl, checkbox: checkboxEl, previewBtn: previewBtnEl, clusterRef: cluster };
  }

  function reconcileChildren(parent, desiredNodes) {
    const desiredSet = new Set(desiredNodes);
    // Remove only nodes no longer in desiredNodes
    for (const child of Array.from(parent.children)) {
      if (!desiredSet.has(child)) {
        parent.removeChild(child);
      }
    }
    // Insert or reorder minimally so unchanged nodes stay mounted in-place
    for (let i = 0; i < desiredNodes.length; i += 1) {
      const node = desiredNodes[i];
      const currentAtIndex = parent.children[i] || null;
      if (currentAtIndex !== node) {
        parent.insertBefore(node, currentAtIndex);
      }
    }
  }

  function buildA11yView() {
    const tabOrderBtn = el("button", {
      class: "rl-btn is-sm",
      type: "button",
      "aria-pressed": "false",
      title: t("auditTabOrderHint", "Show numbered keyboard Tab Order arrows & focus anomalies"),
      text: t("auditTabOrderBtn", "Tab Order"),
      onClick: () => setTabOrderEnabled(!tabOrderOn),
    });

    const batchSafeFixBtn = el("button", {
      class: "rl-btn is-sm",
      type: "button",
      title: t(
        "auditBatchSafeFixHint",
        "Fix all safe contrast & image CLS dimensions at once and create one grouped handoff pin"
      ),
      text: t("auditBatchSafeFixNone", "Safe fixes (0)"),
      onClick: async () => {
        const safeFixes = latestSafeFixes;
        if (batchFixInFlight || !safeFixes.length || typeof actions.commitBatchSafeAuditFixes !== "function") return;
        batchFixInFlight = true;
        batchSafeFixBtn.disabled = true;
        actions.clearHighlight?.();
        try {
          const firstTarget = safeFixes.find((it) => it?.element && it.fix && it.element.isConnected !== false)?.element || null;
          const preFixShot =
            firstTarget && store.getState().settings.screenshot !== false
              ? await captureElementCrop(firstTarget, {
                  apiBase,
                  preset: store.getState().settings.capturePreset,
                }).catch(() => null)
              : null;
          const applied = [];
          const appliedItems = [];
          const targets = [];
          const tSet = new Set();
          const selectors = [];
          const sSet = new Set();
          const sources = [];
          const srcSet = new Set();
          const changes = [];
          const fixes = [];
          const counts = { contrast: 0, imageCls: 0 };

          for (const item of safeFixes) {
            const target = item.element;
            if (!target || !item.fix || target.isConnected === false) continue;
            const res = applyAuditFixLive(target, item.fix);
            if (!res.changes.length) continue;
            const sel = item.selector || cssPath(target);
            applied.push({ target, fix: item.fix, revert: res.revert });
            appliedItems.push(item);
            if (!tSet.has(target)) {
              tSet.add(target);
              targets.push(target);
            }
            if (sel && !sSet.has(sel)) {
              sSet.add(sel);
              selectors.push(sel);
            }
            const src = inspectElementSource(target, { fresh: true });
            if (src) {
              const key = `${src.component || ""}|${src.file || ""}|${src.line || ""}`;
              if (!srcSet.has(key)) {
                srcSet.add(key);
                sources.push(src);
              }
            }
            if (item.check === "contrast") counts.contrast += 1;
            else if (item.check === "imageCls") counts.imageCls += 1;
            const lbl = item.label || quickLabel(target);
            for (const ch of res.changes) {
              changes.push({
                prop: safeFixes.length > 1 && lbl ? `${lbl} · ${ch.prop}` : ch.prop,
                before: ch.before,
                after: ch.after,
              });
            }
            fixes.push({
              check: String(item.check || item.fix.prop || "a11y"),
              prop: typeof item.fix.prop === "string" ? item.fix.prop : "",
              before: String(res.changes?.[0]?.before ?? item.fix.before ?? ""),
              after: String(item.fix.after ?? ""),
              selector: sel,
            });
          }

          if (!applied.length) return;
          const parts = [];
          if (counts.contrast > 0) parts.push(`${counts.contrast} contrast`);
          if (counts.imageCls > 0) parts.push(`${counts.imageCls} image CLS`);
          const summaryLabel = parts.join(" + ") || `${applied.length} fixes`;
          const primary = targets[0];
          const rect = getViewportRect(primary) || primary.getBoundingClientRect();

          await actions.commitBatchSafeAuditFixes({
            targets,
            summaryLabel,
            count: applied.length,
            revert: () => {
              for (let i = applied.length - 1; i >= 0; i -= 1) {
                try {
                  applied[i].revert();
                } catch {
                  // ignore
                }
              }
            },
            reapply: () => {
              const next = applied.map((it) => {
                const re = applyAuditFixLive(it.target, it.fix);
                return { target: it.target, fix: it.fix, revert: re.revert };
              });
              applied.length = 0;
              applied.push(...next);
            },
            draft: {
              kind: "group",
              tag: "a11y-batch",
              target: primary,
              targets,
              selector: selectors[0] || "",
              selectors,
              label: t("auditBatchFixLabel", "A11y Safe Fixes ({n})", { n: applied.length }),
              component: sources[0]?.component || null,
              source: sources[0] || null,
              sources: sources.length > 1 ? sources : undefined,
              comment: t(
                "auditBatchFixComment",
                "Applied {n} safe A11y fixes ({summary}) across {els} element(s). Persist these contrast and explicit image dimension fixes in source.",
                { n: applied.length, summary: summaryLabel, els: targets.length }
              ),
              changes,
              fixes,
              edits: {},
              baselineShot: primary === firstTarget ? preFixShot : null,
              silentToast: true,
              relX: 0.92,
              relY: 0.14,
              pageX: Math.round(rect.right + (window.scrollX || 0)),
              pageY: Math.round(rect.top + (window.scrollY || 0)),
            },
          });
          reconcileResolvedFindings(appliedItems);
        } finally {
          batchFixInFlight = false;
          if (batchSafeFixBtn.isConnected) {
            batchSafeFixBtn.disabled = latestSafeFixes.length === 0;
          }
        }
      },
    });

    const toolsBar = el("div", { class: "rl-audit-tools" }, [tabOrderBtn, batchSafeFixBtn]);

    const bpDefs = [
      { id: "all", label: t("all", "All") },
      { id: "mobile", label: "390px" },
      { id: "desktop", label: "1440px" },
      { id: "both", label: t("auditBpBoth", "Both") },
    ];
    const bpPills = new Map();
    const bpBar = el(
      "div",
      { class: "rl-audit-bp-bar", role: "group", "aria-label": t("auditBatchGroupLabel", "Viewport Breakpoints"), style: { display: "none" } },
      bpDefs.map((def) => {
        const countEl = el("span", { class: "rl-tab-count", text: "0" });
        const btn = el(
          "button",
          {
            class: "rl-audit-bp-btn",
            type: "button",
            "aria-pressed": "false",
            onClick: () => store.setState({ auditBpFilter: def.id }),
          },
          [el("span", { text: def.label }), countEl]
        );
        bpPills.set(def.id, { btn, countEl });
        return btn;
      })
    );

    const catDefs = [
      { id: "all", label: t("all", "All") },
      { id: "contrast", label: t("a11yAuditGroupContrast", "Contrast") },
      { id: "ariaForms", label: t("auditTabAriaForms", "ARIA & Forms") },
      { id: "focus", label: t("auditTabFocus", "Focus") },
      { id: "headingOrder", label: t("auditTabHeadings", "Headings") },
      { id: "media", label: t("auditTabMedia", "CLS / Alt") },
      { id: "name", label: t("auditTabNames", "Names") },
      { id: "targetSize", label: t("auditTabTarget", "Target") },
      { id: "overflow", label: t("auditTabOverflow", "Overflow") },
    ];
    const catTabs = new Map();
    const tabs = el(
      "div",
      { class: "rl-drawer-tabs", role: "tablist" },
      catDefs.map((def) => {
        const countEl = el("span", { class: "rl-tab-count", text: "0" });
        const btn = el(
          "button",
          {
            class: "rl-filter-tab",
            type: "button",
            role: "tab",
            "aria-selected": "false",
            onClick: () => store.setState({ auditFilter: def.id }),
          },
          [el("span", { text: def.label }), countEl]
        );
        catTabs.set(def.id, { btn, countEl });
        return btn;
      })
    );

    const bodyEl = el("div", { class: "rl-drawer-body" });
    const cleanEmptyEl = el("div", { class: "rl-empty-state" }, [
      svgIcon("check", 22),
      el("div", { style: { fontWeight: "600", color: "var(--rl-text)" }, text: t("auditClean", "No issues in this category") }),
      el("div", { style: { fontSize: "12px" }, text: t("auditCleanHint", "All scanned elements passed this check.") }),
    ]);

    const batchGroupHeaders = new Map();
    const groupDefs = [
      { id: "mobile", label: t("auditGroupMobile", "Mobile · 390px only"), previewWidth: 390 },
      { id: "desktop", label: t("auditGroupDesktop", "Desktop · 1440px only"), previewWidth: null },
      { id: "both", label: t("auditGroupBoth", "Both · 390px & 1440px"), previewWidth: null },
    ];
    for (const def of groupDefs) {
      const countEl = el("span", { class: "rl-tab-count", text: "0" });
      const previewBtn = def.previewWidth
        ? el("button", {
            class: "rl-audit-group-act",
            type: "button",
            text: t("auditPreviewMobile", "Preview 390px"),
            onClick: () => {
              if (store.getState().viewportWidth === 390) actions.setViewport(null);
              else actions.setViewport(390);
            },
          })
        : null;
      const headEl = el("div", { class: `rl-audit-group-head is-${def.id}` }, [
        el("div", { class: "rl-audit-group-title" }, [el("span", { text: def.label }), countEl]),
        previewBtn,
      ]);
      batchGroupHeaders.set(def.id, { headEl, countEl, previewBtn });
    }

    return {
      toolsBar,
      tabOrderBtn,
      batchSafeFixBtn,
      bpBar,
      bpPills,
      tabs,
      catTabs,
      bodyEl,
      cleanEmptyEl,
      batchGroupHeaders,
      cardCache: new Map(), // key -> { card, itemRef, isBatch }
    };
  }

  function buildTokensView() {
    const scoreNumEl = el("span", { class: "rl-drift-score-num rl-mono is-good", text: "100%" });
    const rootBadgeEl = el("span", { class: "rl-drift-root-badge rl-mono", text: "" });
    const scoreFillEl = el("div", { class: "rl-drift-score-fill is-good", style: { width: "100%" } });
    const metaTextEl = el("span", { text: "" });
    const selectAllBtn = el("button", {
      type: "button",
      class: "rl-audit-group-act",
      text: t("tokenDriftSelectAll", "Select all"),
      onClick: () => {
        const clusters = latestDriftReport?.clusters || [];
        if (selectedDriftIds.size === clusters.length) selectedDriftIds.clear();
        else selectedDriftIds = new Set(clusters.map((c) => c.id));
        if (!syncDriftUiInPlace()) render();
      },
    });

    const summaryCard = el("div", { class: "rl-drift-summary", style: { display: "none" } }, [
      el("div", { class: "rl-drift-summary-top" }, [
        el("div", { class: "rl-drift-score-wrap" }, [
          scoreNumEl,
          el("span", { class: "rl-drift-score-lbl", text: t("tokenDriftScoreLabel", "Consistency") }),
        ]),
        rootBadgeEl,
      ]),
      el("div", { class: "rl-drift-score-bar" }, [scoreFillEl]),
      el("div", { class: "rl-drift-summary-meta" }, [metaTextEl, selectAllBtn]),
    ]);

    const driftCatDefs = [
      { id: "all", label: t("all", "All") },
      { id: "color", label: t("tokenDriftTabColors", "Colors") },
      { id: "radius", label: t("tokenDriftTabRadius", "Radius") },
      { id: "spacing", label: t("tokenDriftTabSpacing", "Spacing") },
      { id: "font", label: t("tokenDriftTabFonts", "Fonts") },
    ];
    const driftCatTabs = new Map();
    const driftTabs = el(
      "div",
      { class: "rl-drawer-tabs", role: "tablist" },
      driftCatDefs.map((def) => {
        const countEl = el("span", { class: "rl-tab-count", text: "0" });
        const btn = el(
          "button",
          {
            class: "rl-filter-tab",
            type: "button",
            role: "tab",
            "aria-selected": "false",
            onClick: () => store.setState({ auditDriftFilter: def.id }),
          },
          [el("span", { text: def.label }), countEl]
        );
        driftCatTabs.set(def.id, { btn, countEl });
        return btn;
      })
    );

    const driftBody = el("div", { class: "rl-drawer-body" });
    const cleanEmptyEl = el("div", { class: "rl-empty-state" }, [
      svgIcon("check", 22),
      el("div", { style: { fontWeight: "600", color: "var(--rl-text)" }, text: t("tokenDriftClean", "No token drift in this category") }),
      el("div", { style: { fontSize: "12px" }, text: t("tokenDriftCleanHint", "All scanned styles align with your :root design tokens.") }),
    ]);

    const previewAllBtn = el("button", {
      type: "button",
      class: "rl-btn is-sm",
      text: t("tokenDriftPreviewAll", "Preview all"),
      onClick: () => togglePreviewAllSelected(latestDriftReport),
    });
    const sendPlanBtn = el("button", {
      type: "button",
      class: "rl-btn is-primary is-sm rl-drift-send-btn",
      "data-testid": "token-drift-send-plan",
      text: t("tokenDriftSendPlan", "Send Refactoring Plan ({n})", { n: 0 }),
      onClick: () => void sendTokenDriftPlan(latestDriftReport),
    });
    const driftFooter = el("div", { class: "rl-drift-footer", style: { display: "none" } }, [
      previewAllBtn,
      sendPlanBtn,
    ]);

    return {
      summaryCard,
      scoreNumEl,
      rootBadgeEl,
      scoreFillEl,
      metaTextEl,
      selectAllBtn,
      driftTabs,
      driftCatTabs,
      driftBody,
      cleanEmptyEl,
      driftFooter,
      previewAllBtn,
      sendPlanBtn,
      cardCache: new Map(), // cluster.id -> { card, checkbox, previewBtn, clusterRef }
    };
  }

  function ensureShell(curLang) {
    if (!drawerEl) {
      drawerEl = el("aside", { class: "rl-drawer", role: "region", "aria-label": t("auditTitle", "A11y & Overflow Audit") });
      root.appendChild(drawerEl);
      shellRefs = null;
    }
    if (shellRefs && lastRenderedLang === curLang) return shellRefs;
    lastRenderedLang = curLang;
    clear(drawerEl);

    const titleTextEl = el("span");
    const cancelBtn = el("button", {
      class: "rl-btn is-sm",
      type: "button",
      text: t("cancel", "Cancel"),
      onClick: stopScan,
    });
    const batchBtn = el("button", {
      class: "rl-btn is-sm",
      type: "button",
      title: t("auditBatchTitle", "Scan Mobile (390px) and Desktop (1440px) together"),
      text: t("auditBatchBtn", "390 + 1440"),
      onClick: runBatchScan,
    });
    const rescanBtn = el("button", {
      class: "rl-btn is-sm",
      type: "button",
      text: t("rescan", "Rescan"),
      onClick: () => void runScan(),
    });
    const closeBtn = el("button", {
      class: "rl-icon-btn",
      type: "button",
      title: t("close", "Close"),
      onClick: () => actions.exitMode(),
    }, [svgIcon("close", 15)]);

    const head = el("div", { class: "rl-drawer-head" }, [
      el("div", { class: "rl-drawer-title" }, [svgIcon("audit", 16), titleTextEl]),
      el("div", { class: "rl-pop-actions" }, [cancelBtn, batchBtn, rescanBtn, closeBtn]),
    ]);

    const a11yCountEl = el("span", { class: "rl-tab-count", text: "0" });
    const a11yModeBtn = el("button", {
      class: "rl-audit-mode-btn",
      type: "button",
      role: "tab",
      "data-audit-section": "a11y",
      onClick: () => store.setState({ auditSection: "a11y" }),
    }, [el("span", { text: t("auditModeA11y", "A11y & Overflow") }), a11yCountEl]);

    const tokensCountEl = el("span", { class: "rl-tab-count", text: "0" });
    const tokensModeBtn = el("button", {
      class: "rl-audit-mode-btn",
      type: "button",
      role: "tab",
      "data-audit-section": "tokens",
      onClick: () => store.setState({ auditSection: "tokens" }),
    }, [el("span", { text: t("auditModeTokenDrift", "Token Drift") }), tokensCountEl]);

    const sectionSwitch = el(
      "div",
      { class: "rl-audit-mode-switch", role: "tablist", "aria-label": t("auditModeSwitchLabel", "Audit View") },
      [a11yModeBtn, tokensModeBtn]
    );

    const progressFillEl = el("div", { class: "rl-progress-fill", style: { width: "0%" } });
    const progressBarEl = el("div", { class: "rl-progress-bar", style: { display: "none" } }, [progressFillEl]);
    const progressSlot = el("div", { style: { display: "contents" } }, [progressBarEl]);

    const scanPhaseEl = el("div", { class: "rl-audit-phase", style: { display: "none" } });
    const scanProgressTextEl = el("div", { class: "rl-mono", text: "" });
    const scanMetaEl = el("div", {
      class: "rl-mono",
      style: { fontSize: "11px", color: "var(--rl-text-dim)", display: "none" },
      text: "",
    });
    const scanStateEl = el("div", { class: "rl-empty-state" }, [scanPhaseEl, scanProgressTextEl, scanMetaEl]);

    const contentSlot = el("div", { style: { display: "contents" } });
    drawerEl.appendChild(head);
    drawerEl.appendChild(sectionSwitch);
    drawerEl.appendChild(progressSlot);
    drawerEl.appendChild(contentSlot);

    const a11yView = buildA11yView();
    const tokensView = buildTokensView();

    shellRefs = {
      titleTextEl,
      cancelBtn,
      batchBtn,
      rescanBtn,
      a11yModeBtn,
      a11yCountEl,
      tokensModeBtn,
      tokensCountEl,
      progressSlot,
      progressBarEl,
      progressFillEl,
      scanStateEl,
      scanPhaseEl,
      scanProgressTextEl,
      scanMetaEl,
      contentSlot,
      a11yView,
      tokensView,
      mountedSection: "",
    };
    return shellRefs;
  }

  function render() {
    const state = store.getState();
    if (state.mode !== "audit" || state.minimized) {
      if (drawerEl || tabOrderOn || activeDriftPreviews.size || activeAbortController) close();
      return;
    }

    const curLang = typeof t.getLang === "function" ? t.getLang() : "";
    const shell = ensureShell(curLang);

    const allFindings = state.auditFindings || [];
    const isBatch = state.auditMode === "batch";
    const bpFilter = state.auditBpFilter || "all";

    const bpFiltered = isBatch && bpFilter !== "all"
      ? allFindings.filter((f) =>
          bpFilter === "mobile"
            ? f.bpScope === "mobile" || f.bpScope === "both"
            : bpFilter === "desktop"
            ? f.bpScope === "desktop" || f.bpScope === "both"
            : f.bpScope === "both"
        )
      : allFindings;

    const groupedArr = groupAuditFindings(bpFiltered);
    const byCheck = Object.fromEntries(groupedArr.map((g) => [g.check, g.items]));
    const filter = state.auditFilter || "all";

    const focusItems = [...(byCheck.focusOrder || []), ...(byCheck.focusVisible || [])];
    const ariaFormsItems = [
      ...(byCheck.inputLabel || []),
      ...(byCheck.ariaInvalid || []),
      ...(byCheck.duplicateId || []),
      ...(byCheck.emptyLink || []),
    ];
    const headingItems = byCheck.headingOrder || [];
    const mediaItems = [...(byCheck.imageCls || []), ...(byCheck.alt || [])];
    const nameItems = byCheck.name || [];
    const targetItems = byCheck.targetSize || [];
    const overflowItems = [...(byCheck.overflow || []), ...(byCheck.textClipping || [])];

    const categoryMap = {
      all: bpFiltered,
      contrast: byCheck.contrast || [],
      focus: focusItems,
      ariaForms: ariaFormsItems,
      headingOrder: headingItems,
      media: mediaItems,
      name: nameItems,
      targetSize: targetItems,
      overflow: overflowItems,
    };
    const visible = categoryMap[filter] || bpFiltered;
    const safeFixes = selectSafeAutoFixFindings(allFindings);
    latestSafeFixes = safeFixes;

    const section = state.auditSection === "tokens" ? "tokens" : "a11y";
    const driftReport = state.auditDriftReport;
    latestDriftReport = driftReport;
    const driftClusters = driftReport?.clusters || [];
    const driftFilter = state.auditDriftFilter || "all";
    const visibleDrift = driftFilter === "all"
      ? driftClusters
      : driftClusters.filter((c) => c.category === driftFilter);

    shell.titleTextEl.textContent =
      section === "tokens"
        ? t("tokenDriftTitle", "Design System Audit")
        : t("auditTitle", "A11y & Overflow Audit");
    shell.cancelBtn.style.display = state.auditScanning ? "" : "none";
    shell.batchBtn.style.display = !state.auditScanning && section === "a11y" ? "" : "none";
    shell.batchBtn.classList.toggle("is-primary", isBatch);
    shell.rescanBtn.style.display = !state.auditScanning ? "" : "none";

    shell.a11yModeBtn.classList.toggle("is-active", section === "a11y");
    shell.a11yModeBtn.setAttribute("aria-selected", section === "a11y" ? "true" : "false");
    shell.a11yCountEl.textContent = String(allFindings.length);
    shell.tokensModeBtn.classList.toggle("is-active", section === "tokens");
    shell.tokensModeBtn.setAttribute("aria-selected", section === "tokens" ? "true" : "false");
    shell.tokensCountEl.textContent = String(driftClusters.length);

    if (state.auditScanning) {
      shell.progressBarEl.style.display = "";
      shell.progressFillEl.style.width = `${state.auditProgress}%`;
      const metaText = formatScanMeta();
      shell.scanPhaseEl.textContent = state.auditPhase || "";
      shell.scanPhaseEl.style.display = state.auditPhase ? "" : "none";
      shell.scanProgressTextEl.textContent = t("auditScanningProgress", "Scanning DOM… {p}%", { p: state.auditProgress });
      shell.scanMetaEl.textContent = metaText;
      shell.scanMetaEl.style.display = metaText ? "" : "none";
      scanUi = {
        mounted: true,
        fillEl: shell.progressFillEl,
        progressTextEl: shell.scanProgressTextEl,
        phaseEl: shell.scanPhaseEl,
        metaEl: shell.scanMetaEl,
      };
    } else {
      shell.progressBarEl.style.display = "none";
      resetScanUiRefs();
    }

    if (section === "tokens") {
      const tv = shell.tokensView;
      if (shell.mountedSection !== "tokens") {
        clear(shell.contentSlot);
        shell.contentSlot.appendChild(tv.summaryCard);
        shell.contentSlot.appendChild(tv.driftTabs);
        shell.contentSlot.appendChild(tv.driftBody);
        shell.contentSlot.appendChild(tv.driftFooter);
        shell.mountedSection = "tokens";
      }
      if (drawerEl.dataset) drawerEl.dataset.auditSection = "tokens";
      tabOrderBtnEl = null;

      const driftScore = driftReport?.consistencyScore ?? 100;
      const scoreTone = driftScore >= 85 ? "is-good" : driftScore >= 65 ? "is-warn" : "is-bad";
      const driftCounts = driftReport?.counts || { all: 0, color: 0, radius: 0, spacing: 0, font: 0 };

      if (!state.auditScanning && driftReport) {
        tv.summaryCard.style.display = "";
        tv.scoreNumEl.className = `rl-drift-score-num rl-mono ${scoreTone}`;
        tv.scoreNumEl.textContent = `${driftScore}%`;
        tv.rootBadgeEl.textContent = t("tokenDriftRootBadge", "{n} :root tokens", { n: driftReport.rootTokens?.total || 0 });
        tv.scoreFillEl.className = `rl-drift-score-fill ${scoreTone}`;
        tv.scoreFillEl.style.width = `${driftScore}%`;
        tv.metaTextEl.textContent = t("tokenDriftSummaryMeta", "{v} drifted values · {e} elements", {
          v: driftReport.driftedVariants || 0,
          e: driftReport.affectedElements || 0,
        });
        tv.selectAllBtn.style.display = driftClusters.length > 0 ? "" : "none";
      } else {
        tv.summaryCard.style.display = "none";
      }

      for (const [id, tab] of tv.driftCatTabs) {
        const active = driftFilter === id;
        tab.btn.classList.toggle("is-active", active);
        tab.btn.setAttribute("aria-selected", active ? "true" : "false");
        tab.countEl.textContent = String(driftCounts[id] || 0);
      }

      if (state.auditScanning) {
        reconcileChildren(tv.driftBody, [shell.scanStateEl]);
      } else if (!visibleDrift.length) {
        reconcileChildren(tv.driftBody, [tv.cleanEmptyEl]);
      } else {
        const desiredCards = [];
        const activeIds = new Set();
        for (const cluster of visibleDrift) {
          activeIds.add(cluster.id);
          let entry = tv.cardCache.get(cluster.id);
          if (!entry || entry.clusterRef !== cluster) {
            entry = renderDriftClusterCard(cluster);
            tv.cardCache.set(cluster.id, entry);
          }
          desiredCards.push(entry.card);
        }
        for (const key of Array.from(tv.cardCache.keys())) {
          if (!activeIds.has(key)) tv.cardCache.delete(key);
        }
        reconcileChildren(tv.driftBody, desiredCards);
      }

      const showFooter = !state.auditScanning && driftClusters.length > 0;
      tv.driftFooter.style.display = showFooter ? "" : "none";
      driftUi = {
        selectAllBtn: driftClusters.length > 0 ? tv.selectAllBtn : null,
        previewAllBtn: showFooter ? tv.previewAllBtn : null,
        sendPlanBtn: showFooter ? tv.sendPlanBtn : null,
        cards: tv.cardCache,
      };
      syncDriftUiInPlace();
      if (tabOrderOn) scheduleTabOrderSync();
      return;
    }

    // A11y & Overflow View (persistent DOM shell + keyed finding card reconciliation)
    const av = shell.a11yView;
    if (shell.mountedSection !== "a11y") {
      clear(shell.contentSlot);
      shell.contentSlot.appendChild(av.toolsBar);
      shell.contentSlot.appendChild(av.bpBar);
      shell.contentSlot.appendChild(av.tabs);
      shell.contentSlot.appendChild(av.bodyEl);
      shell.mountedSection = "a11y";
    }
    if (drawerEl.dataset) drawerEl.dataset.auditSection = "a11y";
    driftUi = null;

    av.toolsBar.style.display = state.auditScanning ? "none" : "";
    tabOrderBtnEl = state.auditScanning ? null : av.tabOrderBtn;
    av.tabOrderBtn.classList.toggle("is-primary", tabOrderOn);
    av.tabOrderBtn.setAttribute("aria-pressed", tabOrderOn ? "true" : "false");
    av.tabOrderBtn.textContent =
      tabOrderOn && tabSummary
        ? t("auditTabOrderBtnOn", "Tab Order ({n})", { n: tabSummary.total })
        : t("auditTabOrderBtn", "Tab Order");

    av.batchSafeFixBtn.classList.toggle("is-primary", safeFixes.length > 0);
    av.batchSafeFixBtn.disabled = safeFixes.length === 0 || batchFixInFlight;
    av.batchSafeFixBtn.textContent =
      safeFixes.length > 0
        ? t("auditBatchSafeFixBtn", "Apply safe fixes ({n})", { n: safeFixes.length })
        : t("auditBatchSafeFixNone", "Safe fixes (0)");

    const counts = state.auditBatchCounts;
    if (isBatch && counts && !state.auditScanning) {
      av.bpBar.style.display = "";
      const bpCountMap = {
        all: String(counts.total),
        mobile: counts.mobileOnly > 0 ? `${counts.mobileTotal} (${counts.mobileOnly}!)` : String(counts.mobileTotal),
        desktop: counts.desktopOnly > 0 ? `${counts.desktopTotal} (${counts.desktopOnly}!)` : String(counts.desktopTotal),
        both: String(counts.both),
      };
      for (const [id, pill] of av.bpPills) {
        const active = bpFilter === id;
        pill.btn.classList.toggle("is-active", active);
        pill.btn.setAttribute("aria-pressed", active ? "true" : "false");
        pill.countEl.textContent = bpCountMap[id] || "0";
      }
    } else {
      av.bpBar.style.display = "none";
    }

    const catCounts = {
      all: bpFiltered.length,
      contrast: (byCheck.contrast || []).length,
      ariaForms: ariaFormsItems.length,
      focus: focusItems.length,
      headingOrder: headingItems.length,
      media: mediaItems.length,
      name: nameItems.length,
      targetSize: targetItems.length,
      overflow: overflowItems.length,
    };
    for (const [id, tab] of av.catTabs) {
      const active = filter === id;
      tab.btn.classList.toggle("is-active", active);
      tab.btn.setAttribute("aria-selected", active ? "true" : "false");
      tab.countEl.textContent = String(catCounts[id] || 0);
    }

    const body = av.bodyEl;
    const savedScrollTop = body.scrollTop;

    if (state.auditScanning) {
      reconcileChildren(body, [shell.scanStateEl]);
    } else if (!visible.length) {
      reconcileChildren(body, [av.cleanEmptyEl]);
    } else {
      const desiredNodes = [];
      const activeKeys = new Set();
      const getCard = (item, batchFlag) => {
        const baseKey = findingKey(item);
        const key = `${batchFlag ? "b" : "s"}::${baseKey}::${item.bpScope || ""}::${item.value || ""}`;
        activeKeys.add(key);
        let cached = av.cardCache.get(key);
        if (!cached || cached.itemRef !== item || cached.isBatch !== batchFlag) {
          cached = { card: renderFindingCard(item, batchFlag), itemRef: item, isBatch: batchFlag };
          av.cardCache.set(key, cached);
        }
        return cached.card;
      };

      if (isBatch) {
        const groups = [
          { id: "mobile", items: visible.filter((f) => f.bpScope === "mobile") },
          { id: "desktop", items: visible.filter((f) => f.bpScope === "desktop") },
          { id: "both", items: visible.filter((f) => f.bpScope === "both") },
        ];
        for (const sec of groups) {
          if (!sec.items.length) continue;
          const hdr = av.batchGroupHeaders.get(sec.id);
          hdr.countEl.textContent = String(sec.items.length);
          if (hdr.previewBtn) {
            hdr.previewBtn.textContent =
              state.viewportWidth === 390
                ? t("auditResetViewport", "Reset 1440px")
                : t("auditPreviewMobile", "Preview 390px");
          }
          desiredNodes.push(hdr.headEl);
          for (const item of sec.items) {
            desiredNodes.push(getCard(item, true));
          }
        }
      } else {
        for (const item of visible) {
          desiredNodes.push(getCard(item, false));
        }
      }

      for (const k of Array.from(av.cardCache.keys())) {
        if (!activeKeys.has(k)) av.cardCache.delete(k);
      }
      reconcileChildren(body, desiredNodes);
    }

    if (savedScrollTop > 0) body.scrollTop = savedScrollTop;

    if (tabOrderOn) scheduleTabOrderSync();
  }

  const AUDIT_WATCH_KEYS = new Set([
    "mode",
    "minimized",
    "auditScanning",
    "auditProgress",
    "auditFindings",
    "auditSection",
    "auditFilter",
    "auditDriftFilter",
    "auditDriftReport",
    "auditMode",
    "auditBpFilter",
    "auditBatchCounts",
    "auditPhase",
    "viewportWidth",
  ]);
  const unsub = store.subscribe((st, changed) => {
    if (changed.includes("mode") && st.mode === "audit" && !st.minimized) {
      void runScan();
      if (!drawerEl) render();
      return;
    }
    // Fast-path in-place update during incremental scanning so the Cancel button & header are never torn down
    if (
      st.mode === "audit" &&
      !st.minimized &&
      st.auditScanning &&
      scanUi.mounted &&
      changed.every((k) => k === "auditProgress" || k === "auditPhase")
    ) {
      if (updateScanningProgressUi(st)) return;
    }
    if (changed.some((k) => AUDIT_WATCH_KEYS.has(k))) {
      render();
      return;
    }
    if (changed.includes("settings") && drawerEl) {
      const curLang = typeof t.getLang === "function" ? t.getLang() : "";
      if (curLang !== lastRenderedLang) render();
    }
  });

  return {
    runScan,
    runBatchScan,
    render,
    close,
    destroy() {
      unsub();
      close();
    },
  };
}
