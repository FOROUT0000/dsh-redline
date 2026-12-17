import { el, clear } from "./dom-builder.js";
import { quickLabel, getElementWindow, getViewportRect } from "../core/dom.js";
import { inspectElementSource } from "../core/component-source.js";
import {
  roundPx,
  boxModelOf,
  marginBandsFor,
  paddingBandsFor,
  gapBandsFor,
  measureBetween,
} from "../core/geometry.js";
function getWorkbenchAnalyzers() {
  const rt = globalThis.__LR_RUNTIME__;
  if (rt && typeof rt.hasModule === "function" && rt.hasModule("core/workbench-engine.js")) {
    return rt.req("core/workbench-engine.js");
  }
  return null;
}
import {
  createLayoutCache,
  createReadWriteBatcher,
  applyTransformPos,
  applyTransformBox,
  toTranslate3d,
} from "../core/layout-cache.js";

export function createReticle(root) {
  const layer = el("div", { class: "rl-reticle-layer" });
  const layoutBox = el("div", { class: "rl-layout-overlay" });
  const bandsBox = el("div");
  const guidesBox = el("div");
  const groupBox = el("div");
  const reticle = el("div", { class: "rl-reticle", style: { display: "none" } }, [
    el("span", { class: "rl-bracket nw" }),
    el("span", { class: "rl-bracket ne" }),
    el("span", { class: "rl-bracket sw" }),
    el("span", { class: "rl-bracket se" }),
  ]);
  const loupe = el("div", { class: "rl-loupe", style: { display: "none" } });

  layer.appendChild(layoutBox);
  layer.appendChild(bandsBox);
  layer.appendChild(groupBox);
  layer.appendChild(reticle);
  layer.appendChild(guidesBox);
  layer.appendChild(loupe);
  root.appendChild(layer);

  const reticleState = { x: NaN, y: NaN, w: NaN, h: NaN, visible: false, isGroup: false };
  const loupeState = { x: NaN, y: NaN, visible: false };

  let activeHoverTarget = null;
  let activeHoverOpts = {};
  let activeLayoutTarget = null;
  let activeGroupElements = [];
  let viewportListenersBound = false;
  let instantTimer = 0;

  const batcher = createReadWriteBatcher();

  const layoutCache = createLayoutCache({
    rootMargin: "120px 120px 120px 120px",
    onInvalidate() {
      scheduleTrackedRefresh(false);
    },
  });

  function syncObservedTargets() {
    const tracked = [];
    if (activeHoverTarget && activeHoverTarget.isConnected) tracked.push(activeHoverTarget);
    if (activeHoverOpts?.measureRef && activeHoverOpts.measureRef.isConnected) {
      tracked.push(activeHoverOpts.measureRef);
    }
    if (activeLayoutTarget && activeLayoutTarget.isConnected) tracked.push(activeLayoutTarget);
    for (let i = 0; i < activeGroupElements.length; i += 1) {
      const node = activeGroupElements[i];
      if (node && node.isConnected) tracked.push(node);
    }
    layoutCache.syncTracked(tracked);
    if (tracked.length > 0) bindViewportListeners();
    else unbindViewportListeners();
  }

  function markReticleInstant() {
    reticle.classList.add("is-instant");
    if (instantTimer) clearTimeout(instantTimer);
    instantTimer = setTimeout(() => {
      instantTimer = 0;
      reticle.classList.remove("is-instant");
    }, 120);
  }

  function onViewportScroll(ev) {
    const target = ev?.target;
    if (
      target &&
      target !== document &&
      target !== window &&
      target !== document.documentElement &&
      target !== document.body
    ) {
      layoutCache.invalidateWithin(target);
    }
    markReticleInstant();
    scheduleTrackedRefresh(false);
  }

  function onViewportResize() {
    layoutCache.invalidateAll();
    markReticleInstant();
    scheduleTrackedRefresh(true);
  }

  function bindViewportListeners() {
    if (viewportListenersBound) return;
    viewportListenersBound = true;
    window.addEventListener("scroll", onViewportScroll, { passive: true, capture: true });
    window.addEventListener("resize", onViewportResize, { passive: true });
  }

  function unbindViewportListeners() {
    if (!viewportListenersBound) return;
    viewportListenersBound = false;
    window.removeEventListener("scroll", onViewportScroll, true);
    window.removeEventListener("resize", onViewportResize);
  }

  function scheduleTrackedRefresh(forceAll = false) {
    if (activeLayoutTarget) {
      batcher.schedule(
        "layout-overlay",
        () => readLayoutOverlay(activeLayoutTarget, forceAll),
        (frame) => writeLayoutOverlay(frame)
      );
    }
    if (activeHoverTarget) {
      batcher.schedule(
        "hover",
        () => readHoverFrame(activeHoverTarget, activeHoverOpts, forceAll),
        (frame) => writeHoverFrame(frame)
      );
    }
    if (activeGroupElements.length > 0) {
      batcher.schedule(
        "group",
        () => readGroupSelection(activeGroupElements, forceAll),
        (rects) => writeGroupSelection(rects)
      );
    }
  }

  // ─── LAYOUT OVERLAY (READ-THEN-WRITE + TRANSLATE3D) ───

  function readLayoutOverlay(target, forceAll = true) {
    if (!target || !target.isConnected || typeof target.getBoundingClientRect !== "function") {
      return null;
    }
    const measured = layoutCache.measureOne(target, { forceAll });
    if (!measured || !measured.rect || measured.offscreen) return null;
    const rect = measured.rect;
    if (rect.width <= 0 || rect.height <= 0) return null;

    const cs = window.getComputedStyle(target);
    if (!cs) return null;
    const disp = String(cs.display || "").toLowerCase();
    const isGrid = disp === "grid" || disp === "inline-grid";
    const isFlex = disp === "flex" || disp === "inline-flex";
    if (!isGrid && !isFlex) return null;

    const styles = {
      gridTemplateColumns: cs.gridTemplateColumns,
      gridTemplateRows: cs.gridTemplateRows,
      flexDirection: cs.flexDirection,
      flexWrap: cs.flexWrap,
      justifyContent: cs.justifyContent,
      alignItems: cs.alignItems,
      gap: cs.gap,
      columnGap: cs.columnGap,
      rowGap: cs.rowGap,
      paddingTop: cs.paddingTop,
      paddingRight: cs.paddingRight,
      paddingBottom: cs.paddingBottom,
      paddingLeft: cs.paddingLeft,
      borderTopWidth: cs.borderTopWidth,
      borderRightWidth: cs.borderRightWidth,
      borderBottomWidth: cs.borderBottomWidth,
      borderLeftWidth: cs.borderLeftWidth,
    };

    const summaryTop = rect.top > 28 ? Math.round(rect.top - 24) : Math.round(rect.top + 4);
    const summaryLeft = Math.max(8, Math.min(measured.viewport.width - 260, Math.round(rect.left)));

    const wb = getWorkbenchAnalyzers();
    if (!wb) return null;

    if (isGrid) {
      const data = wb.computeGridTrackOverlay(rect, styles);
      if (!data) return null;
      return { kind: "grid", rect, data, summaryLeft, summaryTop };
    }

    const childRects = [];
    const children = target.children || [];
    for (let i = 0; i < children.length; i += 1) {
      const ch = children[i];
      if (ch && ch.nodeType === 1 && typeof ch.getBoundingClientRect === "function") {
        childRects.push(ch.getBoundingClientRect());
      }
    }
    const data = wb.computeFlexOverlay(rect, childRects, styles);
    if (!data) return null;
    return { kind: "flex", rect, data, summaryLeft, summaryTop };
  }

  function writeLayoutOverlay(frame) {
    clear(layoutBox);
    if (!frame) return false;

    const frag = document.createDocumentFragment();
    const { rect, data, summaryLeft, summaryTop } = frame;

    if (frame.kind === "grid") {
      frag.appendChild(
        el("div", {
          class: "rl-lo-frame is-grid",
          style: {
            transform: toTranslate3d(rect.left, rect.top),
            width: `${Math.round(rect.width)}px`,
            height: `${Math.round(rect.height)}px`,
          },
        })
      );

      for (const col of data.columns) {
        if (col.width < 2 || col.height < 2) continue;
        const badgeText = col.width >= 68 ? `${col.index} · ${col.sizePx}px` : String(col.index);
        frag.appendChild(
          el(
            "div",
            {
              class: "rl-lo-track is-col",
              style: {
                transform: toTranslate3d(col.left, col.top),
                width: `${col.width}px`,
                height: `${col.height}px`,
              },
            },
            [col.width >= 26 ? el("span", { class: "rl-lo-track-badge is-col", text: badgeText }) : null]
          )
        );
      }

      if (data.rows.length > 1) {
        for (const row of data.rows) {
          if (row.height < 2 || row.width < 2) continue;
          frag.appendChild(
            el(
              "div",
              {
                class: "rl-lo-track is-row",
                style: {
                  transform: toTranslate3d(row.left, row.top),
                  width: `${row.width}px`,
                  height: `${row.height}px`,
                },
              },
              [row.height >= 26 ? el("span", { class: "rl-lo-track-badge is-row", text: `R${row.index} · ${row.sizePx}px` }) : null]
            )
          );
        }
      }

      for (const g of data.colGaps) {
        frag.appendChild(
          el("div", {
            class: "rl-lo-gap is-grid",
            text: g.width >= 16 && g.height >= 16 ? `${g.gapPx}` : "",
            style: {
              transform: toTranslate3d(g.left, g.top),
              width: `${g.width}px`,
              height: `${g.height}px`,
            },
          })
        );
      }

      for (const g of data.rowGaps) {
        frag.appendChild(
          el("div", {
            class: "rl-lo-gap is-grid",
            text: g.height >= 14 && g.width >= 24 ? `${g.gapPx}` : "",
            style: {
              transform: toTranslate3d(g.left, g.top),
              width: `${g.width}px`,
              height: `${g.height}px`,
            },
          })
        );
      }

      frag.appendChild(
        el("div", {
          class: "rl-lo-summary is-grid",
          text: data.summary,
          style: { transform: toTranslate3d(summaryLeft, summaryTop) },
        })
      );
      layoutBox.appendChild(frag);
      return true;
    }

    // Flex container overlay
    frag.appendChild(
      el("div", {
        class: "rl-lo-frame is-flex",
        style: {
          transform: toTranslate3d(rect.left, rect.top),
          width: `${Math.round(rect.width)}px`,
          height: `${Math.round(rect.height)}px`,
        },
      })
    );

    if (data.crossLine) {
      frag.appendChild(
        el("div", {
          class: `rl-lo-axis-line is-${data.crossLine.orientation}`,
          style: {
            transform: toTranslate3d(data.crossLine.left, data.crossLine.top),
            width: `${Math.max(1, data.crossLine.width)}px`,
            height: `${Math.max(1, data.crossLine.height)}px`,
          },
        })
      );
    }

    for (const item of data.items) {
      frag.appendChild(
        el("div", {
          class: "rl-lo-flex-item",
          style: {
            transform: toTranslate3d(item.left, item.top),
            width: `${item.width}px`,
            height: `${item.height}px`,
          },
        })
      );
    }

    for (const g of data.gaps) {
      const showLbl = (g.width >= 14 && g.height >= 12) || (g.height >= 14 && g.width >= 12);
      frag.appendChild(
        el("div", {
          class: "rl-lo-gap is-flex",
          text: showLbl ? `${g.gapPx}` : "",
          style: {
            transform: toTranslate3d(g.left, g.top),
            width: `${g.width}px`,
            height: `${g.height}px`,
          },
        })
      );
    }

    const alignTag = data.alignItems && data.alignItems !== "normal" ? ` · ${data.alignItems}` : "";
    frag.appendChild(
      el("div", {
        class: "rl-lo-summary is-flex",
        text: `${data.summary}${alignTag}`,
        style: { transform: toTranslate3d(summaryLeft, summaryTop) },
      })
    );
    layoutBox.appendChild(frag);
    return true;
  }

  function clearLayoutOverlay() {
    activeLayoutTarget = null;
    batcher.cancel("layout-overlay");
    clear(layoutBox);
    syncObservedTargets();
  }

  function showLayoutOverlay(target) {
    if (!target || !target.isConnected) {
      clearLayoutOverlay();
      return false;
    }
    activeLayoutTarget = target;
    syncObservedTargets();
    batcher.cancel("layout-overlay");
    const frame = readLayoutOverlay(target, true);
    return writeLayoutOverlay(frame);
  }

  function refreshLayoutOverlay() {
    if (!activeLayoutTarget) return false;
    batcher.cancel("layout-overlay");
    const frame = readLayoutOverlay(activeLayoutTarget, true);
    return writeLayoutOverlay(frame);
  }

  // ─── HOVER RETICLE + LOUPE + BOX MODEL + GUIDES (READ-THEN-WRITE) ───

  function hide() {
    activeHoverTarget = null;
    activeHoverOpts = {};
    batcher.cancel("hover");
    if (reticleState.visible) {
      reticle.style.display = "none";
      reticleState.visible = false;
    }
    if (loupeState.visible) {
      loupe.style.display = "none";
      loupeState.visible = false;
    }
    clear(bandsBox);
    clear(guidesBox);
    syncObservedTargets();
  }

  function readHoverFrame(target, opts = {}, forceAll = true) {
    if (!target || !target.isConnected || typeof target.getBoundingClientRect !== "function") {
      return null;
    }

    const batchTargets = [target];
    const hasMeasureRef =
      opts.measureRef &&
      opts.measureRef !== target &&
      opts.measureRef.isConnected &&
      typeof opts.measureRef.getBoundingClientRect === "function";
    if (hasMeasureRef) batchTargets.push(opts.measureRef);

    // ALL layout/style reads in ONE uninterrupted read phase
    const { viewport, rects } = layoutCache.measureBatch(batchTargets, { forceAll });
    const targetHit = rects.get(target);
    if (!targetHit || !targetHit.rect) return null;
    const r = targetHit.rect;
    if (r.width === 0 && r.height === 0) return null;

    const label = quickLabel(target);
    const source = inspectElementSource(target);
    const comp = source?.component || "";
    const shortLoc = source?.shortLocation || "";
    const elWin = getElementWindow(target, window);
    const cs = elWin && typeof elWin.getComputedStyle === "function" ? elWin.getComputedStyle(target) : null;
    const fontSize = cs ? cs.fontSize : "";
    const dims = `${roundPx(r.width)} × ${roundPx(r.height)} px`;

    const loupeH = 46;
    const row1Chars = label.length + (comp ? comp.length + 5 : 0);
    const row2Chars =
      dims.length +
      (fontSize ? fontSize.length + 3 : 0) +
      (shortLoc ? shortLoc.length + 4 : 0) +
      (source?.rsc ? 5 : 0);
    const loupeW = Math.min(390, Math.max(160, Math.max(row1Chars, row2Chars) * 6.9 + 28));
    let lx = r.left;
    let ly = r.top - loupeH - 8;
    if (ly < 8) ly = r.bottom + 8;
    if (ly + loupeH > viewport.height - 8) ly = Math.max(8, r.top + 8);
    if (lx + loupeW > viewport.width - 8) lx = Math.max(8, viewport.width - loupeW - 8);
    if (lx < 8) lx = 8;

    let bands = null;
    if (opts.rulerOn || opts.mode === "adjust") {
      const bm = boxModelOf(target);
      if (bm) {
        bands = {
          margin: marginBandsFor(r, bm),
          padding: paddingBandsFor(r, bm),
          gap: gapBandsFor(target, bm),
        };
      }
    }

    let guides = null;
    if (hasMeasureRef) {
      const refHit = rects.get(opts.measureRef);
      if (refHit && refHit.rect) {
        guides = measureBetween(r, refHit.rect);
      }
    }

    return {
      r,
      mode: opts.mode || "",
      label,
      comp,
      shortLoc,
      rsc: Boolean(source?.rsc),
      dims,
      fontSize,
      lx,
      ly,
      bands,
      guides,
    };
  }

  function createBandEl(band, cls) {
    if (band.width < 1 || band.height < 1) return null;
    const showVal =
      band.value >= 4 &&
      ((band.width >= 18 && band.height >= 12) || (band.height >= 18 && band.width >= 12));
    return el("div", {
      class: `rl-band ${cls}`,
      text: showVal ? String(band.value) : "",
      style: {
        transform: toTranslate3d(band.left, band.top),
        width: `${Math.round(band.width)}px`,
        height: `${Math.round(band.height)}px`,
      },
    });
  }

  function writeHoverFrame(frame) {
    if (!frame) {
      if (reticleState.visible) {
        reticle.style.display = "none";
        reticleState.visible = false;
      }
      if (loupeState.visible) {
        loupe.style.display = "none";
        loupeState.visible = false;
      }
      clear(bandsBox);
      clear(guidesBox);
      return;
    }

    const { r, mode, label, comp, shortLoc, rsc, dims, fontSize, lx, ly, bands, guides } = frame;

    const isGroup = mode === "group";
    if (reticleState.isGroup !== isGroup) {
      reticle.classList.toggle("is-group", isGroup);
      reticleState.isGroup = isGroup;
    }
    applyTransformBox(reticle, r.left, r.top, r.width, r.height, reticleState);
    if (!reticleState.visible) {
      reticle.style.display = "block";
      reticleState.visible = true;
    }

    // Dual-row optical Loupe HUD
    clear(loupe);
    const loupeFrag = document.createDocumentFragment();
    loupeFrag.appendChild(
      el("div", { class: "rl-loupe-row1" }, [
        el("span", { text: label }),
        comp ? el("span", { class: "rl-loupe-comp", text: `· <${comp}>` }) : null,
      ])
    );
    loupeFrag.appendChild(
      el("div", { class: "rl-loupe-row2" }, [
        shortLoc ? el("span", { class: "rl-loupe-src", text: shortLoc }) : null,
        rsc ? el("span", { class: "rl-loupe-rsc", text: "RSC" }) : null,
        el("span", { text: dims }),
        fontSize ? el("span", { text: `· ${fontSize}` }) : null,
      ])
    );
    loupe.appendChild(loupeFrag);
    applyTransformPos(loupe, lx, ly, loupeState);
    if (!loupeState.visible) {
      loupe.style.display = "flex";
      loupeState.visible = true;
    }

    // Box-Model overlay bands (single fragment commit)
    clear(bandsBox);
    if (bands) {
      const bandFrag = document.createDocumentFragment();
      for (const b of bands.margin) {
        const node = createBandEl(b, "rl-band-margin");
        if (node) bandFrag.appendChild(node);
      }
      for (const b of bands.padding) {
        const node = createBandEl(b, "rl-band-padding");
        if (node) bandFrag.appendChild(node);
      }
      for (const b of bands.gap) {
        const node = createBandEl(b, "rl-band-gap");
        if (node) bandFrag.appendChild(node);
      }
      bandsBox.appendChild(bandFrag);
    }

    // Alt-hold Figma-style spacing guides (single fragment commit)
    clear(guidesBox);
    if (guides && guides.length > 0) {
      const guideFrag = document.createDocumentFragment();
      for (const seg of guides) {
        if (seg.axis === "h") {
          const w = Math.max(1, seg.end - seg.start);
          guideFrag.appendChild(
            el("div", {
              class: "rl-guide",
              style: {
                transform: toTranslate3d(seg.start, seg.y),
                width: `${Math.round(w)}px`,
                height: "1.5px",
              },
            })
          );
          guideFrag.appendChild(
            el("div", {
              class: "rl-guide-label",
              text: `${seg.distance}px`,
              style: {
                transform: `${toTranslate3d((seg.start + seg.end) / 2, seg.y)} translate(-50%, -50%)`,
              },
            })
          );
        } else {
          const h = Math.max(1, seg.end - seg.start);
          guideFrag.appendChild(
            el("div", {
              class: "rl-guide",
              style: {
                transform: toTranslate3d(seg.x, seg.start),
                width: "1.5px",
                height: `${Math.round(h)}px`,
              },
            })
          );
          guideFrag.appendChild(
            el("div", {
              class: "rl-guide-label",
              text: `${seg.distance}px`,
              style: {
                transform: `${toTranslate3d(seg.x, (seg.start + seg.end) / 2)} translate(-50%, -50%)`,
              },
            })
          );
        }
      }
      guidesBox.appendChild(guideFrag);
    }
  }

  function showHover(target, opts = {}) {
    if (!target || typeof target.getBoundingClientRect !== "function") {
      hide();
      return;
    }
    activeHoverTarget = target;
    activeHoverOpts = opts || {};
    syncObservedTargets();
    batcher.cancel("hover");
    const frame = readHoverFrame(target, activeHoverOpts, true);
    writeHoverFrame(frame);
  }

  // ─── GROUP SELECTION OUTLINES (READ-THEN-WRITE + TRANSLATE3D) ───

  function readGroupSelection(elements, forceAll = true) {
    const valid = elements.filter((node) => node && node.isConnected && typeof node.getBoundingClientRect === "function");
    if (valid.length === 0) return [];
    const { rects } = layoutCache.measureBatch(valid, { forceAll });
    const out = [];
    for (let i = 0; i < valid.length; i += 1) {
      const hit = rects.get(valid[i]);
      if (!hit || !hit.rect || hit.offscreen) continue;
      if (hit.rect.width === 0 && hit.rect.height === 0) continue;
      out.push({ rect: hit.rect, index: i + 1 });
    }
    return out;
  }

  function writeGroupSelection(items) {
    clear(groupBox);
    if (!items || items.length === 0) return;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < items.length; i += 1) {
      const { rect, index } = items[i];
      frag.appendChild(
        el(
          "div",
          {
            class: "rl-group-outline",
            style: {
              transform: toTranslate3d(rect.left, rect.top),
              width: `${Math.round(rect.width)}px`,
              height: `${Math.round(rect.height)}px`,
            },
          },
          [el("span", { class: "rl-group-index", text: String(index) })]
        )
      );
    }
    groupBox.appendChild(frag);
  }

  function renderGroupSelection(elements = []) {
    activeGroupElements = Array.isArray(elements) ? elements.slice() : [];
    syncObservedTargets();
    batcher.cancel("group");
    const items = readGroupSelection(activeGroupElements, true);
    writeGroupSelection(items);
  }

  function pulseElement(target, variant = "") {
    if (!target || typeof target.getBoundingClientRect !== "function") return;
    const r = getViewportRect(target);
    if (!r) return;
    const ring = el("div", {
      class: variant === "fix" ? "rl-radar-ring is-fix" : "rl-radar-ring",
      style: {
        transform: toTranslate3d(r.left - 4, r.top - 4),
        width: `${Math.round(r.width + 8)}px`,
        height: `${Math.round(r.height + 8)}px`,
      },
    });
    layer.appendChild(ring);
    setTimeout(() => ring.remove(), 880);
  }

  return {
    showHover,
    hide,
    showLayoutOverlay,
    refreshLayoutOverlay,
    clearLayoutOverlay,
    renderGroupSelection,
    pulseElement,
    getCacheStats: () => layoutCache.getStats(),
    destroy() {
      if (instantTimer) {
        clearTimeout(instantTimer);
        instantTimer = 0;
      }
      activeHoverTarget = null;
      activeHoverOpts = {};
      activeLayoutTarget = null;
      activeGroupElements = [];
      batcher.cancel();
      unbindViewportListeners();
      layoutCache.destroy();
      layer.remove();
    },
  };
}
