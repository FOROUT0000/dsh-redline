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
} from "../core/audit-engine.js";
import {
  INTERACTIVE_SLICE_BUDGET_MS,
  INTERACTIVE_FRAME_BUDGET_MS,
  runTimeSliced,
  yieldToFrame,
} from "../core/time-slice.js";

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
  let cancelToken = 0;
  let activeAbortController = null;
  let rescanRaf = 0;
  let activeBatchRestore = null;
  let scanStats = { scanned: 0, total: 0, found: 0 };
  let tabOrderOn = false;
  let tabLayerEl = null;
  let tabOrderRaf = 0;
  let tabListenersOn = false;
  let tabSummary = null;
  let scanUi = {
    mounted: false,
    fillEl: null,
    progressTextEl: null,
    phaseEl: null,
    metaEl: null,
  };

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
    if (rescanRaf) {
      cancelAnimationFrame(rescanRaf);
      rescanRaf = 0;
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
    if (drawerEl) render();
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
    tabOrderOn = false;
    clearTabOrderOverlay();
    resetScanUiRefs();
    if (drawerEl) {
      drawerEl.remove();
      drawerEl = null;
    }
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

  async function scanPassAsync({ token, signal, viewportBounds, progressStart = 0, progressEnd = 100, focusIndex }) {
    const rawNodes = document.body ? document.body.querySelectorAll("*") : [];
    const total = Math.max(1, rawNodes.length);
    const collected = [];
    const headingEntries = [];
    const idEntries = [];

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
        if (token !== cancelToken) return;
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
    return [...headingFindings, ...dupIdFindings, ...nonOverflow, ...prunedOverflow];
  }

  async function runScan() {
    stopScan();
    const token = ++cancelToken;
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    activeAbortController = controller;
    const signal = controller ? controller.signal : null;
    const activeVp = store.getState().viewportWidth;
    const viewportBounds = activeViewportBounds(activeVp);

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

    const focusIndex = buildFocusStyleIndex(document);
    if (token !== cancelToken) return;

    const collected = await scanPassAsync({
      token,
      signal,
      viewportBounds,
      progressStart: 0,
      progressEnd: 100,
      focusIndex,
    });
    if (token !== cancelToken || !collected) return;
    if (activeAbortController === controller) activeAbortController = null;

    store.setState({
      auditScanning: false,
      auditProgress: 100,
      auditPhase: "",
      auditFindings: collected,
    });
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
      const mobileFindings = await scanPassAsync({
        token,
        signal,
        viewportBounds: mobileBounds,
        progressStart: 0,
        progressEnd: 50,
        focusIndex,
      });
      if (token !== cancelToken || !mobileFindings) return;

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
      const desktopFindings = await scanPassAsync({
        token,
        signal,
        viewportBounds: desktopBounds,
        progressStart: 52,
        progressEnd: 100,
        focusIndex,
      });
      if (token !== cancelToken || !desktopFindings) return;

      const merged = mergeBatchAuditFindings(mobileFindings, desktopFindings);
      restoreBatchViewport();
      await waitFrames(1);
      if (token !== cancelToken) return;

      if (activeAbortController === controller) activeAbortController = null;
      store.setState({
        auditScanning: false,
        auditProgress: 100,
        auditPhase: "",
        auditMode: "batch",
        auditBatchCounts: merged.counts,
        auditFindings: merged.findings,
      });
    } finally {
      if (activeAbortController === controller) activeAbortController = null;
      restoreBatchViewport();
    }
  }

  function triggerActiveRescan() {
    if (store.getState().auditMode === "batch") {
      void runBatchScan();
    } else {
      void runScan();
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
            ? el("button", {
                class: "rl-btn is-primary is-sm",
                type: "button",
                text: t("fixAndPin", "Fix & Pin"),
                onClick: () => {
                  actions.commitAuditFix(item.element, item);
                  if (rescanRaf) cancelAnimationFrame(rescanRaf);
                  rescanRaf = requestAnimationFrame(() => {
                    rescanRaf = 0;
                    if (!drawerEl) return;
                    triggerActiveRescan();
                  });
                },
              })
            : null,
        ]),
      ]
    );
  }

  function render() {
    const state = store.getState();
    if (state.mode !== "audit" || state.minimized) {
      close();
      return;
    }

    if (!drawerEl) {
      drawerEl = el("aside", { class: "rl-drawer", role: "region", "aria-label": t("auditTitle", "A11y & Overflow Audit") });
      root.appendChild(drawerEl);
    }

    clear(drawerEl);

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

    const head = el("div", { class: "rl-drawer-head" }, [
      el("div", { class: "rl-drawer-title" }, [
        svgIcon("audit", 16),
        el("span", { text: t("auditTitle", "A11y & Overflow Audit") }),
      ]),
      el("div", { class: "rl-pop-actions" }, [
        state.auditScanning
          ? el("button", {
              class: "rl-btn is-sm",
              type: "button",
              text: t("cancel", "Cancel"),
              onClick: stopScan,
            })
          : el("button", {
              class: `rl-btn is-sm${isBatch ? " is-primary" : ""}`,
              type: "button",
              title: t("auditBatchTitle", "Scan Mobile (390px) and Desktop (1440px) together"),
              text: t("auditBatchBtn", "390 + 1440"),
              onClick: runBatchScan,
            }),
        !state.auditScanning
          ? el("button", {
              class: "rl-btn is-sm",
              type: "button",
              text: t("rescan", "Rescan"),
              onClick: runScan,
            })
          : null,
        el("button", {
          class: "rl-icon-btn",
          type: "button",
          title: t("close", "Close"),
          onClick: () => actions.exitMode(),
        }, [svgIcon("close", 15)]),
      ]),
    ]);

    resetScanUiRefs();
    let progressBar = null;
    if (state.auditScanning) {
      const fillEl = el("div", { class: "rl-progress-fill", style: { width: `${state.auditProgress}%` } });
      scanUi.fillEl = fillEl;
      progressBar = el("div", { class: "rl-progress-bar" }, [fillEl]);
    }

    const counts = state.auditBatchCounts;
    const bpBar =
      isBatch && counts && !state.auditScanning
        ? el("div", { class: "rl-audit-bp-bar", role: "group", "aria-label": t("auditBatchGroupLabel", "Viewport Breakpoints") }, [
            bpPill("all", t("all", "All"), counts.total, bpFilter),
            bpPill("mobile", "390px", counts.mobileTotal, bpFilter, counts.mobileOnly),
            bpPill("desktop", "1440px", counts.desktopTotal, bpFilter, counts.desktopOnly),
            bpPill("both", t("auditBpBoth", "Both"), counts.both, bpFilter),
          ])
        : null;

    const toolsBar = !state.auditScanning
      ? el("div", { class: "rl-audit-tools" }, [
          el("button", {
            class: `rl-btn is-sm${tabOrderOn ? " is-primary" : ""}`,
            type: "button",
            "aria-pressed": tabOrderOn ? "true" : "false",
            title: t("auditTabOrderHint", "Show numbered keyboard Tab Order arrows & focus anomalies"),
            text:
              tabOrderOn && tabSummary
                ? t("auditTabOrderBtnOn", "Tab Order ({n})", { n: tabSummary.total })
                : t("auditTabOrderBtn", "Tab Order"),
            onClick: () => setTabOrderEnabled(!tabOrderOn),
          }),
          el("button", {
            class: `rl-btn is-sm${safeFixes.length > 0 ? " is-primary" : ""}`,
            type: "button",
            disabled: safeFixes.length === 0 ? "disabled" : null,
            title: t(
              "auditBatchSafeFixHint",
              "Fix all safe contrast & image CLS dimensions at once and create one grouped handoff pin"
            ),
            text:
              safeFixes.length > 0
                ? t("auditBatchSafeFixBtn", "Apply safe fixes ({n})", { n: safeFixes.length })
                : t("auditBatchSafeFixNone", "Safe fixes (0)"),
            onClick: async () => {
              if (!safeFixes.length || typeof actions.commitBatchSafeAuditFixes !== "function") return;
              const firstTarget = safeFixes.find((it) => it?.element && it.fix && it.element.isConnected !== false)?.element || null;
              const preFixShot =
                firstTarget && store.getState().settings.screenshot !== false
                  ? await captureElementCrop(firstTarget, {
                      apiBase,
                      preset: store.getState().settings.capturePreset,
                    }).catch(() => null)
                  : null;
              const applied = [];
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
              if (rescanRaf) cancelAnimationFrame(rescanRaf);
              rescanRaf = requestAnimationFrame(() => {
                rescanRaf = 0;
                if (!drawerEl) return;
                triggerActiveRescan();
              });
            },
          }),
        ])
      : null;

    const tabs = el("div", { class: "rl-drawer-tabs", role: "tablist" }, [
      catTab("all", t("all", "All"), bpFiltered.length, filter),
      catTab("contrast", t("a11yAuditGroupContrast", "Contrast"), (byCheck.contrast || []).length, filter),
      catTab("ariaForms", t("auditTabAriaForms", "ARIA & Forms"), ariaFormsItems.length, filter),
      catTab("focus", t("auditTabFocus", "Focus"), focusItems.length, filter),
      catTab("headingOrder", t("auditTabHeadings", "Headings"), headingItems.length, filter),
      catTab("media", t("auditTabMedia", "CLS / Alt"), mediaItems.length, filter),
      catTab("name", t("auditTabNames", "Names"), nameItems.length, filter),
      catTab("targetSize", t("auditTabTarget", "Target"), targetItems.length, filter),
      catTab("overflow", t("auditTabOverflow", "Overflow"), overflowItems.length, filter),
    ]);

    const body = el("div", { class: "rl-drawer-body" });

    if (state.auditScanning) {
      const phaseEl = el("div", {
        class: "rl-audit-phase",
        text: state.auditPhase || "",
        style: { display: state.auditPhase ? "" : "none" },
      });
      const progressTextEl = el("div", {
        class: "rl-mono",
        text: t("auditScanningProgress", "Scanning DOM… {p}%", { p: state.auditProgress }),
      });
      const metaText = formatScanMeta();
      const metaEl = el("div", {
        class: "rl-mono",
        style: { fontSize: "11px", color: "var(--rl-text-dim)", display: metaText ? "" : "none" },
        text: metaText,
      });
      scanUi.phaseEl = phaseEl;
      scanUi.progressTextEl = progressTextEl;
      scanUi.metaEl = metaEl;
      scanUi.mounted = true;
      body.appendChild(el("div", { class: "rl-empty-state" }, [phaseEl, progressTextEl, metaEl]));
    } else if (!visible.length) {
      body.appendChild(
        el("div", { class: "rl-empty-state" }, [
          svgIcon("check", 22),
          el("div", { style: { fontWeight: "600", color: "var(--rl-text)" }, text: t("auditClean", "No issues in this category") }),
          el("div", { style: { fontSize: "12px" }, text: t("auditCleanHint", "All scanned elements passed this check.") }),
        ])
      );
    } else if (isBatch) {
      const mobileOnly = visible.filter((f) => f.bpScope === "mobile");
      const desktopOnly = visible.filter((f) => f.bpScope === "desktop");
      const bothBp = visible.filter((f) => f.bpScope === "both");

      const sections = [
        {
          id: "mobile",
          label: t("auditGroupMobile", "Mobile · 390px only"),
          items: mobileOnly,
          previewWidth: 390,
        },
        {
          id: "desktop",
          label: t("auditGroupDesktop", "Desktop · 1440px only"),
          items: desktopOnly,
          previewWidth: null,
        },
        {
          id: "both",
          label: t("auditGroupBoth", "Both · 390px & 1440px"),
          items: bothBp,
          previewWidth: null,
        },
      ];

      for (const sec of sections) {
        if (!sec.items.length) continue;
        body.appendChild(
          el("div", { class: `rl-audit-group-head is-${sec.id}` }, [
            el("div", { class: "rl-audit-group-title" }, [
              el("span", { text: sec.label }),
              el("span", { class: "rl-tab-count", text: String(sec.items.length) }),
            ]),
            sec.previewWidth
              ? el("button", {
                  class: "rl-audit-group-act",
                  type: "button",
                  text: store.getState().viewportWidth === 390
                    ? t("auditResetViewport", "Reset 1440px")
                    : t("auditPreviewMobile", "Preview 390px"),
                  onClick: () => {
                    if (store.getState().viewportWidth === 390) actions.setViewport(null);
                    else actions.setViewport(390);
                    render();
                  },
                })
              : null,
          ])
        );
        for (const item of sec.items) {
          body.appendChild(renderFindingCard(item, true));
        }
      }
    } else {
      for (const item of visible) {
        body.appendChild(renderFindingCard(item, false));
      }
    }

    drawerEl.appendChild(head);
    if (progressBar) drawerEl.appendChild(progressBar);
    if (toolsBar) drawerEl.appendChild(toolsBar);
    if (bpBar) drawerEl.appendChild(bpBar);
    drawerEl.appendChild(tabs);
    drawerEl.appendChild(body);
    if (tabOrderOn) scheduleTabOrderSync();
  }

  function bpPill(id, label, count, current, uniqueCount) {
    const suffix = uniqueCount > 0 ? `${count} (${uniqueCount}!)` : String(count);
    return el(
      "button",
      {
        class: `rl-audit-bp-btn${current === id ? " is-active" : ""}`,
        type: "button",
        "aria-pressed": current === id ? "true" : "false",
        onClick: () => store.setState({ auditBpFilter: id }),
      },
      [
        el("span", { text: label }),
        el("span", { class: "rl-tab-count", text: suffix }),
      ]
    );
  }

  function catTab(id, label, count, current) {
    return el("button", {
      class: `rl-filter-tab${current === id ? " is-active" : ""}`,
      type: "button",
      role: "tab",
      "aria-selected": current === id ? "true" : "false",
      onClick: () => store.setState({ auditFilter: id }),
    }, [
      el("span", { text: label }),
      el("span", { class: "rl-tab-count", text: String(count) }),
    ]);
  }

  const unsub = store.subscribe((st, changed) => {
    if (changed.includes("mode") && st.mode === "audit") {
      render();
      runScan();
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
    if (
      changed.some((k) =>
        [
          "mode",
          "minimized",
          "settings",
          "auditScanning",
          "auditProgress",
          "auditFindings",
          "auditFilter",
          "auditMode",
          "auditBpFilter",
          "auditBatchCounts",
          "auditPhase",
          "viewportWidth",
        ].includes(k)
      )
    ) {
      render();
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
