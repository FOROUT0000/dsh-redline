import { el, clear, svgIcon } from "./dom-builder.js";
import { createFrameScheduler } from "../core/raf.js";
import { snapAngle } from "../core/geometry.js";
import { isOverlayNode, quickLabel, cssPath } from "../core/dom.js";
import { createMagneticDockController } from "./magnetic-dock.js";
import {
  SHAPE_DEFS,
  DRAW_COLORS,
  DRAW_WIDTHS,
  hitTestHandle,
  hitTestDraw,
  resizeHandleCursor,
  moveDrawItem,
  applyResize,
  renderDrawItem,
  renderTypingDraft,
  createDrawDocument,
  shouldShowDrawCanvas,
  clientToPagePoint,
} from "../core/draw-engine.js";
import {
  collectDomSnapTargets,
  findBestDomSnap,
  findTargetContainingPoint,
  renderSnapOverlay,
  normalizeRedactionRegions,
  buildSketchPayloadSummary,
} from "../core/draw-snap.js";
import {
  createDrawSurfaceEngine,
  extractCoalescedPagePoints,
} from "../core/draw-surface.js";
import { captureViewportBackdrop, pickPointAt } from "../core/capture.js";

const SHAPE_IDS = new Set(SHAPE_DEFS.map((s) => s.id));
const SNAP_TOOLS = new Set(["line", "arrow", "stepArrow", "rect", "ellipse", "redact", "step"]);

function renderAngleBadge(ctx, item, deg) {
  if (!ctx || !item || typeof deg !== "number") return;
  ctx.save();
  const label = `${deg}°`;
  ctx.font = '600 11px "JetBrains Mono", ui-monospace, monospace';
  const tw = ctx.measureText(label).width;
  const bx = item.x2 + 12;
  const by = item.y2 - 26;
  ctx.fillStyle = "rgba(14, 15, 19, 0.9)";
  ctx.fillRect(bx - 5, by - 4, tw + 10, 20);
  ctx.fillStyle = "#f3f2ee";
  ctx.textBaseline = "top";
  ctx.fillText(label, bx, by);
  ctx.restore();
}

export function createDrawStudio(root, { store, t, actions, apiBase = "", onSend, onClose }) {
  const doc = createDrawDocument();
  let canvas = null;
  let ctx = null;
  let activeCanvas = null;
  let activeCtx = null;
  let canvasDpr = 1;
  let isEditing = false;
  let sending = false;
  let barWrap = null;
  let barInner = null;
  let bar = null;
  let stepsPanel = null;
  let magnetic = null;
  let menu = null;
  let openMenuKind = null; // null | "shapes" | "redact" | "color" | "width"
  let typing = null; // { x, y, color, width, text }
  let caretVisible = true;
  let caretTimer = null;
  let editingStepInput = false;
  // Uncapped native display refresh rate (60 / 120 / 144 / 240 Hz)
  const redrawScheduler = createFrameScheduler(redraw, 0);

  const surface = createDrawSurfaceEngine({
    renderItem: renderDrawItem,
    renderTyping: renderTypingDraft,
    renderSnap: renderSnapOverlay,
    renderAngleBadge,
  });

  let activeTool = "stroke";
  let lastShape = "arrow";
  let redactMode = "mosaic"; // "mosaic" | "solid"
  let snapEnabled = true;
  let activeColor = DRAW_COLORS[0].value;
  let activeWidth = DRAW_WIDTHS[1].value;

  let snapTargets = [];
  let snapCacheScrollX = -1;
  let snapCacheScrollY = -1;
  let activeSnap = null;
  let pixelBackdrop = null;
  let pixelBackdropToken = 0;
  let pixelBackdropRevision = 0;
  let backdropScrollTimer = null;

  let draftItem = null;
  let draftAngleDeg = null;
  let dragMode = null; // null | draw | move | resize
  let resizeHandle = null;
  let dragStart = null;
  let dragOrigItem = null;
  let dragPreviewItem = null;
  let dragMoved = false;

  let openMenuAnchor = null;

  function ensurePixelBackdrop(force = false) {
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (
      !force &&
      pixelBackdrop &&
      pixelBackdrop.scrollX === sx &&
      pixelBackdrop.scrollY === sy &&
      pixelBackdrop.width === w &&
      pixelBackdrop.height === h
    ) {
      return;
    }
    const token = ++pixelBackdropToken;
    void captureViewportBackdrop({ apiBase, scale: 0.35 }).then((snap) => {
      if (token !== pixelBackdropToken || !snap) return;
      pixelBackdrop = snap;
      pixelBackdropRevision++;
      scheduleRedraw();
    });
  }

  function samplePaletteAtClient(clientX, clientY) {
    try {
      const node = pickPointAt(clientX, clientY, document);
      if (!node) return null;
      const cs = window.getComputedStyle(node);
      let bg = cs?.backgroundColor || "";
      let cur = node.parentElement;
      while (cur && (!bg || bg === "transparent" || bg === "rgba(0, 0, 0, 0)")) {
        bg = window.getComputedStyle(cur)?.backgroundColor || "";
        cur = cur.parentElement;
      }
      return { bg, ink: cs?.color || "" };
    } catch {
      return null;
    }
  }

  function refreshSnapTargets(force = false) {
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    if (!force && snapTargets.length > 0 && sx === snapCacheScrollX && sy === snapCacheScrollY) {
      return snapTargets;
    }
    snapCacheScrollX = sx;
    snapCacheScrollY = sy;
    snapTargets = collectDomSnapTargets(document, {
      isOverlayNode,
      quickLabel,
      cssPath,
      scrollX: sx,
      scrollY: sy,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    });
    return snapTargets;
  }

  function closeMenu() {
    if (menu) {
      menu.remove();
      menu = null;
    }
    if (openMenuAnchor) {
      openMenuAnchor.setAttribute("aria-expanded", "false");
      openMenuAnchor = null;
    }
    openMenuKind = null;
  }

  function syncDrawDockAttrs() {
    if (!barWrap) return;
    const settings = store.getState().settings;
    const drawDock = settings.drawDock || "top-center";
    const mainDock = settings.dock || "bottom-center";
    const sameEdge = drawDock.startsWith("top-") === mainDock.startsWith("top-");
    barWrap.dataset.dock = drawDock;
    barWrap.dataset.sameSlot = sameEdge ? "true" : "false";
  }

  function resizeCanvas() {
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth;
    const h = window.innerHeight;
    const pxW = Math.round(w * dpr);
    const pxH = Math.round(h * dpr);
    canvasDpr = dpr;

    canvas.width = pxW;
    canvas.height = pxH;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx = canvas.getContext("2d");
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (activeCanvas) {
      activeCanvas.width = pxW;
      activeCanvas.height = pxH;
      activeCanvas.style.width = `${w}px`;
      activeCanvas.style.height = `${h}px`;
      activeCtx = activeCanvas.getContext("2d");
      if (activeCtx) activeCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    surface.invalidateStatic();
    if (isEditing) refreshSnapTargets(true);
    redraw();
  }

  function toPagePoint(ev) {
    return clientToPagePoint(ev.clientX, ev.clientY, window.scrollX || 0, window.scrollY || 0);
  }

  function scheduleRedraw() {
    if (!canvas || (!isEditing && doc.getItems().length === 0)) return;
    redrawScheduler.schedule();
  }

  function renderCanvasLayer(forComposite = false) {
    if (!ctx || !canvas) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const excludedId = !forComposite && dragPreviewItem && dragOrigItem ? dragOrigItem.id : null;
    surface.paintFrame({
      staticCtx: ctx,
      activeCtx: forComposite ? null : activeCtx,
      items: doc.getItems(),
      docVersion: typeof doc.getVersion === "function" ? doc.getVersion() : doc.getItems().length,
      selectedId: doc.getSelectedId(),
      excludedId,
      isEditing,
      forComposite,
      draftItem: forComposite ? null : draftItem,
      draftAngleDeg: forComposite ? null : draftAngleDeg,
      activeEditItem: forComposite ? null : dragPreviewItem,
      activeSnap: forComposite ? null : activeSnap,
      typing: forComposite ? null : typing,
      caretVisible,
      pixelBackdrop,
      backdropToken: pixelBackdropRevision,
      width: w,
      height: h,
      dpr: canvasDpr,
      scrollX: sx,
      scrollY: sy,
    });
  }

  function redraw() {
    renderCanvasLayer(false);
  }

  function stopCaretBlink() {
    if (caretTimer !== null) {
      clearInterval(caretTimer);
      caretTimer = null;
    }
    caretVisible = true;
  }

  function startCaretBlink() {
    stopCaretBlink();
    caretVisible = true;
    caretTimer = setInterval(() => {
      if (!typing) {
        stopCaretBlink();
        return;
      }
      caretVisible = !caretVisible;
      redraw();
    }, 530);
  }

  function commitTyping() {
    if (!typing) return;
    const draft = typing;
    typing = null;
    stopCaretBlink();
    if (draft.text !== "") {
      doc.add({
        type: "text",
        x: draft.x,
        y: draft.y,
        text: draft.text,
        color: draft.color,
        width: draft.width,
      });
      renderBar();
    }
    redraw();
  }

  function cancelTyping() {
    if (!typing) return;
    typing = null;
    stopCaretBlink();
    redraw();
  }

  function renderStepsPanel(focusStepId = null) {
    if (!isEditing) {
      if (stepsPanel) {
        stepsPanel.remove();
        stepsPanel = null;
      }
      editingStepInput = false;
      return;
    }
    const items = doc.getItems();
    const steps = items
      .filter((it) => it.type === "step" || it.type === "stepArrow")
      .sort((a, b) => (a.step || 0) - (b.step || 0));
    const redactCount = items.filter((it) => it.type === "redact").length;

    if (steps.length === 0 && redactCount === 0) {
      if (stepsPanel) {
        stepsPanel.remove();
        stepsPanel = null;
      }
      editingStepInput = false;
      return;
    }

    if (!stepsPanel) {
      stepsPanel = el("aside", {
        class: "rl-draw-steps",
        role: "region",
        "aria-label": t("drawStepsPanelAria", "Linked Step Notes"),
      });
      root.appendChild(stepsPanel);
    }

    if (!stepsPanel._refs) {
      const titleEl = el("span", { class: "rl-draw-steps-title" });
      const redactPillEl = el("span", { class: "rl-draw-redact-pill", style: { display: "none" } });
      const head = el("div", { class: "rl-draw-steps-head" }, [titleEl, redactPillEl]);
      const listEl = el("div", { class: "rl-draw-steps-list" });
      const hintEl = el("div", {
        class: "rl-draw-steps-hint",
        text: t("drawRedactHint", "Sensitive regions will be irreversibly pixelated before sending the screenshot."),
      });
      stepsPanel.appendChild(head);
      stepsPanel.appendChild(listEl);
      stepsPanel.appendChild(hintEl);
      stepsPanel._refs = { titleEl, redactPillEl, listEl, hintEl, rows: new Map() };
    }

    const { titleEl, redactPillEl, listEl, hintEl, rows } = stepsPanel._refs;
    titleEl.textContent =
      steps.length > 0
        ? t("drawStepNotesTitle", "Step Notes ({n})", { n: steps.length })
        : t("drawRedactTitle", "Redacted Regions");
    if (redactCount > 0) {
      redactPillEl.style.display = "";
      redactPillEl.textContent = t("drawRedactCount", "{n} blurred", { n: redactCount });
    } else {
      redactPillEl.style.display = "none";
    }

    if (steps.length > 0) {
      listEl.style.display = "";
      hintEl.style.display = "none";
      const activeIds = new Set(steps.map((s) => s.id));
      for (const [id, rec] of rows) {
        if (!activeIds.has(id)) {
          rec.row.remove();
          rows.delete(id);
        }
      }

      const selectedId = doc.getSelectedId();
      const activeEl = root.activeElement;
      for (let idx = 0; idx < steps.length; idx += 1) {
        const st = steps[idx];
        const isSel = selectedId === st.id;
        let rec = rows.get(st.id);
        if (!rec) {
          const numEl = el("span", { class: "rl-draw-step-num" });
          const targetEl = el("div", { class: "rl-draw-step-target", style: { display: "none" } });
          const inputEl = el("input", {
            class: "rl-draw-step-input",
            type: "text",
            "data-step-id": st.id,
            value: st.note || "",
            onFocus: () => {
              editingStepInput = true;
              doc.select(st.id);
              redraw();
            },
            onBlur: () => {
              editingStepInput = false;
            },
            onInput: (ev) => {
              const val = ev.target.value;
              const current = doc.getItems().find((x) => x.id === st.id);
              if (current) {
                doc.update(st.id, { ...current, note: val }, false);
                scheduleRedraw();
              }
            },
            onKeydown: (ev) => {
              ev.stopPropagation();
              if (ev.key === "Enter" || ev.key === "Escape") {
                ev.preventDefault();
                inputEl.blur();
              }
            },
          });
          const row = el(
            "div",
            {
              class: "rl-draw-step-row",
              onClick: (ev) => {
                if (ev.target.tagName === "BUTTON") return;
                doc.select(st.id);
                redraw();
              },
            },
            [
              numEl,
              el("div", { class: "rl-draw-step-main" }, [targetEl, inputEl]),
              el(
                "button",
                {
                  class: "rl-icon-btn",
                  type: "button",
                  title: t("delete", "Delete"),
                  "aria-label": t("delete", "Delete"),
                  onClick: () => {
                    doc.remove(st.id);
                    redraw();
                    renderBar();
                    renderStepsPanel();
                  },
                },
                [svgIcon("close", 12)]
              ),
            ]
          );
          rec = { row, numEl, targetEl, inputEl };
          rows.set(st.id, rec);
        }

        rec.row.classList.toggle("is-selected", isSel);
        rec.numEl.style.background = st.color || "#e11d2e";
        rec.numEl.style.color = st.color === "#f5f4f0" || st.color === "#f59e0b" ? "#111216" : "#ffffff";
        rec.numEl.textContent = String(st.step || 1);
        const targetLabel = st.targetLabel || st.targetSelector || "";
        if (targetLabel) {
          rec.targetEl.style.display = "";
          rec.targetEl.title = st.targetSelector || st.targetLabel;
          rec.targetEl.textContent = targetLabel;
        } else {
          rec.targetEl.style.display = "none";
        }
        rec.inputEl.placeholder = t("drawStepNotePlaceholder", "Describe step #{n} for agent…", { n: st.step || 1 });
        if (rec.inputEl !== activeEl && rec.inputEl.value !== (st.note || "")) {
          rec.inputEl.value = st.note || "";
        }
        if (listEl.children[idx] !== rec.row) {
          listEl.insertBefore(rec.row, listEl.children[idx] || null);
        }
      }

      if (focusStepId) {
        const targetRec = rows.get(focusStepId);
        if (targetRec && typeof targetRec.inputEl.focus === "function") {
          targetRec.inputEl.focus({ preventScroll: true });
        }
      }
    } else {
      listEl.style.display = "none";
      hintEl.style.display = "";
      hintEl.textContent = t(
        "drawRedactHint",
        "Sensitive regions will be irreversibly pixelated before sending the screenshot."
      );
      if (rows.size > 0) {
        clear(listEl);
        rows.clear();
      }
    }
  }

  function eraseAt(x, y, deferRender = false) {
    const idx = hitTestDraw(doc.getItems(), x, y, 12);
    if (idx === -1) return false;
    doc.remove(doc.getItems()[idx].id);
    if (!deferRender) {
      redraw();
      renderBar();
      renderStepsPanel();
    }
    return true;
  }

  function updateCursorAt(x, y) {
    if (!canvas) return;
    if (activeTool !== null) {
      canvas.style.cursor = activeTool === "text" ? "text" : "crosshair";
      return;
    }
    const items = doc.getItems();
    const selItem = items.find((it) => it.id === doc.getSelectedId());
    if (selItem) {
      const h = hitTestHandle(selItem, x, y);
      if (h) {
        canvas.style.cursor = resizeHandleCursor(h);
        return;
      }
    }
    canvas.style.cursor = hitTestDraw(items, x, y) !== -1 ? "move" : "default";
  }

  function resolveSnapPoint(pt, ev) {
    if (!snapEnabled || ev?.altKey) {
      activeSnap = null;
      return { x: pt.x, y: pt.y, snap: null };
    }
    const targets = refreshSnapTargets(false);
    const snap = findBestDomSnap(pt, targets, { threshold: 14 });
    activeSnap = snap.snapped ? snap : null;
    return { x: snap.x, y: snap.y, snap: snap.snapped ? snap : null };
  }

  function onPointerDown(ev) {
    if (!isEditing || ev.button !== 0 || (magnetic && magnetic.isDragging())) return;
    if (menu) {
      closeMenu();
      return;
    }
    const rawPt = toPagePoint(ev);
    if (activeTool !== "text" && typing !== null) {
      commitTyping();
    }

    if (activeTool === "eraser") {
      eraseAt(rawPt.x, rawPt.y);
      return;
    }

    if (activeTool === "step") {
      const { x, y, snap } = resolveSnapPoint(rawPt, ev);
      const hitTarget = snap?.target || findTargetContainingPoint({ x, y }, refreshSnapTargets(false));
      const created = doc.add({
        type: "step",
        x,
        y,
        step: doc.nextStepNumber(),
        note: "",
        targetSelector: hitTarget?.selector || "",
        targetLabel: hitTarget?.label || "",
        targetAnchor: snap?.anchor || "",
        color: activeColor,
        width: activeWidth,
      });
      doc.select(created.id);
      activeSnap = null;
      redraw();
      renderBar();
      renderStepsPanel(created.id);
      return;
    }

    if (activeTool === "text") {
      ev.preventDefault();
      if (typing !== null) commitTyping();
      doc.select(null);
      typing = { x: rawPt.x, y: rawPt.y, color: activeColor, width: activeWidth, text: "" };
      if (canvas) canvas.focus({ preventScroll: true });
      startCaretBlink();
      redraw();
      return;
    }

    if (activeTool === null) {
      const items = doc.getItems();
      const selItem = items.find((it) => it.id === doc.getSelectedId());
      if (selItem) {
        const handle = hitTestHandle(selItem, rawPt.x, rawPt.y, 12);
        if (handle) {
          dragMode = "resize";
          resizeHandle = handle;
          dragStart = { x: rawPt.x, y: rawPt.y };
          dragOrigItem = JSON.parse(JSON.stringify(selItem));
          dragPreviewItem = JSON.parse(JSON.stringify(selItem));
          dragMoved = false;
          redraw();
          return;
        }
      }
      const hitIdx = hitTestDraw(items, rawPt.x, rawPt.y);
      if (hitIdx !== -1) {
        const hit = items[hitIdx];
        doc.select(hit.id);
        dragMode = "move";
        dragStart = { x: rawPt.x, y: rawPt.y };
        dragOrigItem = JSON.parse(JSON.stringify(hit));
        dragPreviewItem = JSON.parse(JSON.stringify(hit));
        dragMoved = false;
        redraw();
        renderStepsPanel();
        return;
      }
      doc.select(null);
      redraw();
      renderStepsPanel();
      return;
    }

    const useSnap = SNAP_TOOLS.has(activeTool);
    const startRes = useSnap ? resolveSnapPoint(rawPt, ev) : { x: rawPt.x, y: rawPt.y, snap: null };
    const sx = startRes.x;
    const sy = startRes.y;

    dragMode = "draw";
    dragStart = { x: sx, y: sy, rawX: rawPt.x, rawY: rawPt.y };
    draftAngleDeg = null;
    if (activeTool === "stroke") {
      draftItem = { type: "stroke", points: [{ x: rawPt.x, y: rawPt.y }], color: activeColor, width: activeWidth };
    } else if (activeTool === "line" || activeTool === "arrow") {
      draftItem = { type: activeTool, x1: sx, y1: sy, x2: sx, y2: sy, color: activeColor, width: activeWidth };
    } else if (activeTool === "stepArrow") {
      draftItem = {
        type: "stepArrow",
        x1: sx,
        y1: sy,
        x2: sx,
        y2: sy,
        step: doc.nextStepNumber(),
        note: "",
        targetSelector: "",
        targetLabel: "",
        targetAnchor: "",
        color: activeColor,
        width: activeWidth,
      };
    } else if (activeTool === "redact") {
      ensurePixelBackdrop(false);
      draftItem = {
        type: "redact",
        x: sx,
        y: sy,
        w: 0,
        h: 0,
        redactMode,
        samplePalette: samplePaletteAtClient(ev.clientX, ev.clientY),
        color: activeColor,
        width: activeWidth,
      };
    } else if (activeTool === "rect" || activeTool === "ellipse") {
      draftItem = { type: activeTool, x: sx, y: sy, w: 0, h: 0, color: activeColor, width: activeWidth };
    }
    redraw();
  }

  function onPointerMove(ev) {
    if (!isEditing || (magnetic && magnetic.isDragging())) return;
    const scrollX = window.scrollX || 0;
    const scrollY = window.scrollY || 0;
    const rawPt = clientToPagePoint(ev.clientX, ev.clientY, scrollX, scrollY);

    if (activeTool === "eraser" && ev.buttons === 1) {
      const sample = extractCoalescedPagePoints(ev, scrollX, scrollY, null, { minDistPx: 2 });
      surface.recordCoalescedSample(sample.rawCount, sample.points.length);
      let erasedAny = false;
      for (let i = 0; i < sample.points.length; i++) {
        if (eraseAt(sample.points[i].x, sample.points[i].y, true)) {
          erasedAny = true;
        }
      }
      if (erasedAny) {
        scheduleRedraw();
        renderBar();
        renderStepsPanel();
      }
      return;
    }

    if (!dragMode) {
      updateCursorAt(rawPt.x, rawPt.y);
      if (activeTool && SNAP_TOOLS.has(activeTool) && snapEnabled && !ev.altKey) {
        const prevSnapped = activeSnap;
        const { snap } = resolveSnapPoint(rawPt, ev);
        if (Boolean(prevSnapped) !== Boolean(snap) || (snap && prevSnapped && (snap.x !== prevSnapped.x || snap.y !== prevSnapped.y))) {
          scheduleRedraw();
        }
      } else if (activeSnap) {
        activeSnap = null;
        scheduleRedraw();
      }
      return;
    }

    if (dragMode === "draw" && draftItem) {
      if (draftItem.type === "stroke") {
        const pts = draftItem.points;
        const lastPt = pts.length > 0 ? pts[pts.length - 1] : null;
        const sample = extractCoalescedPagePoints(ev, scrollX, scrollY, lastPt, {
          minDistPx: 1.25,
          finalMinDistPx: 0.5,
        });
        surface.recordCoalescedSample(sample.rawCount, sample.points.length);
        if (sample.points.length === 0) return;
        for (let i = 0; i < sample.points.length; i++) {
          pts.push(sample.points[i]);
        }
      } else if (draftItem.type === "line" || draftItem.type === "arrow" || draftItem.type === "stepArrow") {
        if (ev.shiftKey) {
          activeSnap = null;
          const snapped = snapAngle({ x: draftItem.x1, y: draftItem.y1 }, { x: rawPt.x, y: rawPt.y });
          draftItem.x2 = snapped.x;
          draftItem.y2 = snapped.y;
          draftAngleDeg = Math.round(
            ((Math.atan2(snapped.y - draftItem.y1, snapped.x - draftItem.x1) * 180) / Math.PI + 360) % 360
          );
        } else {
          const { x, y, snap } = resolveSnapPoint(rawPt, ev);
          draftItem.x2 = x;
          draftItem.y2 = y;
          if (draftItem.type === "stepArrow") {
            draftItem.targetSelector = snap?.target?.selector || "";
            draftItem.targetLabel = snap?.target?.label || "";
            draftItem.targetAnchor = snap?.anchor || "";
          }
          draftAngleDeg = null;
        }
      } else if (draftItem.type === "rect" || draftItem.type === "ellipse" || draftItem.type === "redact") {
        const { x, y } = resolveSnapPoint(rawPt, ev);
        draftItem.w = x - draftItem.x;
        draftItem.h = y - draftItem.y;
      }
      scheduleRedraw();
    } else if (dragMode === "move" && dragOrigItem && dragStart) {
      dragPreviewItem = moveDrawItem(dragOrigItem, rawPt.x - dragStart.x, rawPt.y - dragStart.y);
      dragMoved = true;
      scheduleRedraw();
    } else if (dragMode === "resize" && dragOrigItem && resizeHandle) {
      let targetX = rawPt.x;
      let targetY = rawPt.y;
      let snapRes = null;
      if (!ev.shiftKey && resizeHandle !== "mid") {
        const res = resolveSnapPoint(rawPt, ev);
        targetX = res.x;
        targetY = res.y;
        snapRes = res.snap;
      } else {
        activeSnap = null;
      }
      const resized = applyResize(dragOrigItem, resizeHandle, targetX, targetY, ev.shiftKey);
      if (resized.type === "stepArrow" && resizeHandle === "p2" && snapRes?.target) {
        resized.targetSelector = snapRes.target.selector || "";
        resized.targetLabel = snapRes.target.label || "";
        resized.targetAnchor = snapRes.anchor || "";
      }
      dragPreviewItem = resized;
      dragMoved = true;
      scheduleRedraw();
    }
  }

  function onPointerUp(ev) {
    if (!dragMode) return;
    let focusNewStepId = null;

    if (dragMode === "draw" && draftItem) {
      let tooSmall =
        (draftItem.type === "stroke" && (draftItem.points || []).length < 2) ||
        ((draftItem.type === "line" || draftItem.type === "arrow" || draftItem.type === "stepArrow") &&
          Math.hypot(draftItem.x2 - draftItem.x1, draftItem.y2 - draftItem.y1) < 5) ||
        ((draftItem.type === "rect" || draftItem.type === "ellipse" || draftItem.type === "redact") &&
          Math.abs(draftItem.w) < 5 &&
          Math.abs(draftItem.h) < 5);

      // 1-click Smart DOM Element Frame / Redact: clicking a DOM element with Redact or Rect wraps that element cleanly
      if (tooSmall && (draftItem.type === "redact" || draftItem.type === "rect") && snapEnabled && !ev?.altKey && dragStart) {
        const hitEl = findTargetContainingPoint({ x: dragStart.rawX, y: dragStart.rawY }, refreshSnapTargets(false));
        if (hitEl && hitEl.w >= 14 && hitEl.h >= 14) {
          draftItem.x = hitEl.x - 2;
          draftItem.y = hitEl.y - 2;
          draftItem.w = hitEl.w + 4;
          draftItem.h = hitEl.h + 4;
          tooSmall = false;
        }
      }

      if (!tooSmall) {
        if (draftItem.type === "stepArrow" && !draftItem.targetSelector) {
          const hitEl = findTargetContainingPoint({ x: draftItem.x2, y: draftItem.y2 }, refreshSnapTargets(false));
          if (hitEl) {
            draftItem.targetSelector = hitEl.selector || "";
            draftItem.targetLabel = hitEl.label || "";
          }
        }
        const created = doc.add(draftItem);
        doc.select(created.id);
        if (created.type === "stepArrow") {
          focusNewStepId = created.id;
          // Keep stepArrow active so user can draw step 1 → type note → immediately draw step 2!
        } else if (created.type !== "redact") {
          activeTool = null;
        }
      }
      draftItem = null;
      draftAngleDeg = null;
      activeSnap = null;
      renderBar();
      renderStepsPanel(focusNewStepId);
    } else if ((dragMode === "move" || dragMode === "resize") && dragOrigItem) {
      if (dragMoved && dragPreviewItem) {
        doc.update(dragOrigItem.id, dragPreviewItem, true);
        renderBar();
        renderStepsPanel();
      }
      activeSnap = null;
    }
    dragMode = null;
    resizeHandle = null;
    dragStart = null;
    dragOrigItem = null;
    dragPreviewItem = null;
    dragMoved = false;
    redrawScheduler.cancel();
    redraw();
  }

  function onKeyDown(ev) {
    if (!isEditing || !canvas) return;
    if (editingStepInput) return;
    if (typing !== null) {
      if (!ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.key === "Enter") {
          commitTyping();
        } else if (ev.key === "Escape") {
          cancelTyping();
        } else if (ev.key === "Backspace") {
          typing.text = Array.from(typing.text).slice(0, -1).join("");
          startCaretBlink();
          redraw();
        } else if (ev.key.length === 1) {
          typing.text += ev.key;
          startCaretBlink();
          redraw();
        }
      }
      return;
    }
    if ((ev.key === "Delete" || ev.key === "Backspace") && doc.getSelectedId()) {
      ev.preventDefault();
      doc.remove(doc.getSelectedId());
      redraw();
      renderBar();
      renderStepsPanel();
    } else if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "z") {
      ev.preventDefault();
      if (ev.shiftKey) doc.redo();
      else doc.undo();
      redraw();
      renderBar();
      renderStepsPanel();
    }
  }

  function openFlyout(kind, anchor, rows, onPick, activeValue) {
    if (openMenuKind === kind) {
      closeMenu();
      return;
    }
    closeMenu();
    openMenuKind = kind;
    openMenuAnchor = anchor;
    if (anchor) anchor.setAttribute("aria-expanded", "true");
    menu = el("div", { class: "rl-dmenu", role: "menu" });

    for (const row of rows) {
      const isActive = row.value === activeValue;
      menu.appendChild(
        el(
          "button",
          {
            class: `rl-dmenu-item${isActive ? " is-active" : ""}`,
            type: "button",
            role: "menuitem",
            onClick: () => {
              closeMenu();
              onPick(row.value);
            },
          },
          [
            row.icon ? svgIcon(row.icon, 15) : null,
            row.color ? el("span", { class: "rl-dcolor-dot", style: { background: row.color } }) : null,
            row.width ? el("span", { class: "rl-dwidth-line", style: { height: `${row.width}px` } }) : null,
            el("span", { text: row.label }),
          ]
        )
      );
    }

    root.appendChild(menu);
    const ar = anchor.getBoundingClientRect();
    const mw = menu.offsetWidth || 168;
    const mh = menu.offsetHeight || 190;
    const left = Math.max(10, Math.min(window.innerWidth - mw - 10, ar.left + ar.width / 2 - mw / 2));
    const drawDock = store.getState().settings.drawDock || "top-center";
    const preferUp = drawDock.startsWith("bottom");
    const top = preferUp
      ? ar.top - mh - 8 >= 10
        ? ar.top - mh - 8
        : Math.min(window.innerHeight - mh - 10, ar.bottom + 8)
      : ar.bottom + 8 + mh < window.innerHeight
        ? ar.bottom + 8
        : Math.max(10, ar.top - mh - 8);
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  }

  let barRefs = null;
  let lastBarLang = "";

  function renderBar() {
    if (!bar || (magnetic && magnetic.isDragging())) return;
    syncDrawDockAttrs();
    const curLang = typeof t.getLang === "function" ? t.getLang() : "";
    const activeShapeDef = SHAPE_DEFS.find((s) => s.id === activeTool && s.id !== "stepArrow");
    const displayShapeDef = activeShapeDef || SHAPE_DEFS.find((s) => s.id === lastShape && s.id !== "stepArrow") || SHAPE_DEFS[1];
    const isShapeActive = Boolean(activeShapeDef);

    if (!barRefs || curLang !== lastBarLang) {
      bar.setAttribute("aria-label", t("drawStudioAria", "Vector Drawing Studio"));
      clear(bar);
      lastBarLang = curLang;

      const toggleSimpleTool = (toolId) => {
        closeMenu();
        commitTyping();
        activeTool = activeTool === toolId ? null : toolId;
        activeSnap = null;
        doc.select(null);
        redraw();
        renderBar();
      };

      const grip = el(
        "button",
        {
          class: "rl-grip",
          type: "button",
          title: t("dragDrawDock", "Drag to move draw bar · Double-click to recenter"),
          "aria-label": t("drawDockMoveAria", "Move drawing toolbar"),
        },
        [svgIcon("grip", 14)]
      );
      grip.addEventListener("pointerdown", (ev) => {
        ev.preventDefault();
        if (magnetic) magnetic.startDrag(ev, { immediate: true });
      });
      grip.addEventListener("dblclick", (ev) => {
        ev.preventDefault();
        if (magnetic) magnetic.animateDockTo("top-center");
      });

      const toolGroup = el("div", { class: "rl-seg-track" });

      const strokeBtn = el(
        "button",
        {
          class: "rl-tool-btn is-icon",
          type: "button",
          title: t("drawBrush", "Brush"),
          "aria-label": t("drawBrush", "Brush"),
          onClick: () => toggleSimpleTool("stroke"),
        },
        [svgIcon("draw", 15)]
      );
      toolGroup.appendChild(strokeBtn);

      const shapeIconSlot = el("span", { style: { display: "inline-flex", alignItems: "center" } }, [
        svgIcon(displayShapeDef.icon, 15),
      ]);
      const shapesBtn = el(
        "button",
        {
          class: "rl-tool-btn rl-tool-grouped",
          type: "button",
          title: t("drawShapes", "Shapes"),
          "aria-label": t("drawShapes", "Shapes"),
          "aria-haspopup": "menu",
          onClick: () => {
            commitTyping();
            const curShapeActive = SHAPE_DEFS.some((s) => s.id === activeTool && s.id !== "stepArrow");
            openFlyout(
              "shapes",
              shapesBtn,
              SHAPE_DEFS.map((def) => ({
                value: def.id,
                icon: def.icon,
                label: t(def.labelKey, def.fallback),
              })),
              (picked) => {
                if (picked !== "stepArrow") lastShape = picked;
                activeTool = picked;
                activeSnap = null;
                doc.select(null);
                redraw();
                renderBar();
              },
              curShapeActive ? activeTool : activeTool === "stepArrow" ? "stepArrow" : null
            );
          },
        },
        [shapeIconSlot, el("span", { class: "rl-dchev" }, [svgIcon("chevronDown", 11)])]
      );
      toolGroup.appendChild(shapesBtn);

      const stepBtn = el(
        "button",
        {
          class: "rl-tool-btn is-icon",
          type: "button",
          "data-draw-tool": "stepArrow",
          title: t("drawStepArrowHint", "Numbered arrow linked to agent notes (1, 2, 3)"),
          "aria-label": t("drawStepArrow", "Numbered arrow"),
          onClick: () => toggleSimpleTool("stepArrow"),
        },
        [svgIcon("stepArrow", 15)]
      );
      toolGroup.appendChild(stepBtn);

      const redactBtn = el(
        "button",
        {
          class: "rl-tool-btn rl-tool-grouped",
          type: "button",
          "data-draw-tool": "redact",
          title: t("drawRedactToolHint", "Blur / Redact sensitive data (click element or drag box)"),
          "aria-label": t("drawRedactTool", "Blur / Redact"),
          "aria-haspopup": "menu",
          onClick: () => {
            commitTyping();
            if (activeTool !== "redact") {
              closeMenu();
              activeTool = "redact";
              activeSnap = null;
              doc.select(null);
              redraw();
              renderBar();
            } else {
              openFlyout(
                "redact",
                redactBtn,
                [
                  { value: "mosaic", icon: "redact", label: t("drawRedactMosaic", "Blur / Mosaic") },
                  { value: "solid", icon: "rect", label: t("drawRedactSolid", "Solid Blackout") },
                ],
                (picked) => {
                  redactMode = picked;
                  activeTool = "redact";
                  renderBar();
                },
                redactMode
              );
            }
          },
        },
        [svgIcon("redact", 15), el("span", { class: "rl-dchev" }, [svgIcon("chevronDown", 11)])]
      );
      toolGroup.appendChild(redactBtn);

      const textBtn = el(
        "button",
        {
          class: "rl-tool-btn is-icon",
          type: "button",
          title: t("drawText", "Text"),
          "aria-label": t("drawText", "Text"),
          onClick: () => toggleSimpleTool("text"),
        },
        [svgIcon("text", 15)]
      );
      toolGroup.appendChild(textBtn);

      const eraserBtn = el(
        "button",
        {
          class: "rl-tool-btn is-icon",
          type: "button",
          title: t("drawErase", "Erase"),
          "aria-label": t("drawErase", "Erase"),
          onClick: () => toggleSimpleTool("eraser"),
        },
        [svgIcon("eraser", 15)]
      );
      toolGroup.appendChild(eraserBtn);

      const selectBtn = el(
        "button",
        {
          class: "rl-tool-btn is-icon",
          type: "button",
          title: t("drawSelect", "Select & adjust points"),
          "aria-label": t("drawSelect", "Select & adjust points"),
          onClick: () => {
            closeMenu();
            commitTyping();
            activeTool = null;
            activeSnap = null;
            redraw();
            renderBar();
          },
        },
        [svgIcon("pointer", 15)]
      );
      toolGroup.appendChild(selectBtn);

      const snapBtn = el(
        "button",
        {
          class: "rl-icon-btn",
          type: "button",
          "aria-label": t("drawSnapLabel", "Smart DOM Snap"),
          onClick: () => {
            snapEnabled = !snapEnabled;
            if (!snapEnabled) activeSnap = null;
            else refreshSnapTargets(true);
            redraw();
            renderBar();
          },
        },
        [svgIcon("magnet", 15)]
      );

      const colorDot = el("span", { class: "rl-dcolor-dot" });
      const colorBtn = el(
        "button",
        {
          class: "rl-tool-btn rl-tool-grouped",
          type: "button",
          title: t("drawColor", "Color"),
          "aria-label": t("drawColor", "Color"),
          "aria-haspopup": "menu",
          onClick: () => {
            openFlyout(
              "color",
              colorBtn,
              DRAW_COLORS.map((c) => ({ value: c.value, color: c.value, label: t(c.labelKey, c.name) })),
              (val) => {
                activeColor = val;
                if (typing) {
                  typing.color = val;
                  redraw();
                }
                renderBar();
              },
              activeColor
            );
          },
        },
        [colorDot, el("span", { class: "rl-dchev" }, [svgIcon("chevronDown", 11)])]
      );

      const widthLine = el("span", { class: "rl-dwidth-line", style: { width: "16px" } });
      const widthBtn = el(
        "button",
        {
          class: "rl-tool-btn rl-tool-grouped",
          type: "button",
          title: t("drawWidth", "Thickness"),
          "aria-label": t("drawWidth", "Thickness"),
          "aria-haspopup": "menu",
          onClick: () => {
            openFlyout(
              "width",
              widthBtn,
              DRAW_WIDTHS.map((w) => ({ value: w.value, width: w.value, label: t(w.labelKey, w.fallback) })),
              (val) => {
                activeWidth = val;
                renderBar();
              },
              activeWidth
            );
          },
        },
        [widthLine, el("span", { class: "rl-dchev" }, [svgIcon("chevronDown", 11)])]
      );

      const undoBtn = el(
        "button",
        {
          class: "rl-icon-btn",
          type: "button",
          title: t("drawUndo", "Undo"),
          "aria-label": t("drawUndo", "Undo"),
          onClick: () => {
            closeMenu();
            commitTyping();
            doc.undo();
            redraw();
            renderBar();
            renderStepsPanel();
          },
        },
        [svgIcon("undo", 15)]
      );

      const redoBtn = el(
        "button",
        {
          class: "rl-icon-btn",
          type: "button",
          title: t("drawRedo", "Redo"),
          "aria-label": t("drawRedo", "Redo"),
          onClick: () => {
            closeMenu();
            commitTyping();
            doc.redo();
            redraw();
            renderBar();
            renderStepsPanel();
          },
        },
        [svgIcon("redo", 15)]
      );

      const clearBtn = el(
        "button",
        {
          class: "rl-icon-btn is-danger",
          type: "button",
          title: t("drawClear", "Clear drawings"),
          "aria-label": t("drawClear", "Clear drawings"),
          onClick: () => {
            closeMenu();
            cancelTyping();
            doc.clear();
            redraw();
            renderBar();
            renderStepsPanel();
          },
        },
        [svgIcon("trash", 15)]
      );

      const sendBtn = el(
        "button",
        {
          class: "rl-btn is-primary is-sm",
          type: "button",
          onClick: () => {
            if (sending) return;
            closeMenu();
            commitTyping();
            const items = doc.serialize();
            doc.select(null);
            activeSnap = null;

            const redactions = normalizeRedactionRegions(items, {
              scrollX: window.scrollX || 0,
              scrollY: window.scrollY || 0,
              width: window.innerWidth,
              height: window.innerHeight,
            });
            const summary = buildSketchPayloadSummary(items);

            renderCanvasLayer(false);
            const fallbackDataUrl = canvas ? canvas.toDataURL("image/png") : "";

            if (redactions.length > 0) {
              renderCanvasLayer(true);
            }
            const dataUrl = canvas ? canvas.toDataURL("image/png") : "";
            renderCanvasLayer(false);

            sending = true;
            renderBar();
            Promise.resolve(
              onSend
                ? onSend({
                    items,
                    dataUrl,
                    fallbackDataUrl,
                    redactions,
                    stepNotes: summary.stepNotes,
                    redactionCount: summary.redactionCount,
                    comment: summary.comment,
                    width: window.innerWidth,
                    height: window.innerHeight,
                  })
                : undefined
            )
              .catch(() => {})
              .finally(() => {
                sending = false;
                renderBar();
                renderStepsPanel();
              });
          },
        },
        [svgIcon("send", 13), el("span", { text: t("sendSketch", "Send Sketch") })]
      );

      const closeBtn = el(
        "button",
        {
          class: "rl-icon-btn",
          type: "button",
          title: t("drawExit", "Exit canvas"),
          "aria-label": t("drawExit", "Exit canvas"),
          onClick: () => {
            closeMenu();
            commitTyping();
            if (onClose) onClose();
          },
        },
        [svgIcon("close", 15)]
      );

      bar.appendChild(grip);
      bar.appendChild(toolGroup);
      bar.appendChild(el("span", { class: "rl-divider" }));
      bar.appendChild(snapBtn);
      bar.appendChild(colorBtn);
      bar.appendChild(widthBtn);
      bar.appendChild(el("span", { class: "rl-divider" }));
      bar.appendChild(undoBtn);
      bar.appendChild(redoBtn);
      bar.appendChild(clearBtn);
      bar.appendChild(sendBtn);
      bar.appendChild(closeBtn);

      barRefs = {
        strokeBtn,
        shapesBtn,
        shapeIconSlot,
        shapeIconId: displayShapeDef.icon,
        stepBtn,
        redactBtn,
        textBtn,
        eraserBtn,
        selectBtn,
        snapBtn,
        colorDot,
        widthLine,
        undoBtn,
        redoBtn,
        clearBtn,
        sendBtn,
      };
    }

    barRefs.strokeBtn.classList.toggle("is-active", activeTool === "stroke");
    barRefs.shapesBtn.classList.toggle("is-active", isShapeActive);
    barRefs.shapesBtn.setAttribute("aria-expanded", String(openMenuKind === "shapes"));
    if (barRefs.shapeIconId !== displayShapeDef.icon) {
      barRefs.shapeIconSlot.replaceChildren(svgIcon(displayShapeDef.icon, 15));
      barRefs.shapeIconId = displayShapeDef.icon;
    }
    barRefs.stepBtn.classList.toggle("is-active", activeTool === "stepArrow");
    barRefs.redactBtn.classList.toggle("is-active", activeTool === "redact");
    barRefs.redactBtn.setAttribute("aria-expanded", String(openMenuKind === "redact"));
    barRefs.textBtn.classList.toggle("is-active", activeTool === "text");
    barRefs.eraserBtn.classList.toggle("is-active", activeTool === "eraser");
    barRefs.selectBtn.classList.toggle("is-active", activeTool === null);

    barRefs.snapBtn.classList.toggle("is-snap-on", Boolean(snapEnabled));
    barRefs.snapBtn.setAttribute("data-draw-snap", snapEnabled ? "on" : "off");
    barRefs.snapBtn.setAttribute("aria-pressed", snapEnabled ? "true" : "false");
    barRefs.snapBtn.title = snapEnabled
      ? t("drawSnapOnHint", "Smart DOM Snap ON (hold Alt to bypass)")
      : t("drawSnapOffHint", "Smart DOM Snap OFF (click to enable)");

    barRefs.colorDot.style.background = activeColor;
    barRefs.widthLine.style.height = `${activeWidth}px`;

    barRefs.undoBtn.disabled = !doc.canUndo();
    barRefs.redoBtn.disabled = !doc.canRedo();
    barRefs.clearBtn.disabled = doc.getItems().length === 0;
    barRefs.sendBtn.disabled = sending || (doc.getItems().length === 0 && !typing?.text);

    if (canvas) {
      canvas.style.cursor = activeTool === null ? "default" : activeTool === "text" ? "text" : "crosshair";
    }
  }

  function ensureCanvas() {
    if (canvas) return;
    canvas = el("canvas", { class: "rl-draw-canvas", tabindex: "-1" });
    activeCanvas = el("canvas", { class: "rl-draw-canvas-active", "aria-hidden": "true" });
    root.appendChild(canvas);
    root.appendChild(activeCanvas);
    window.addEventListener("resize", resizeCanvas);
    window.addEventListener("scroll", scheduleRedraw, { passive: true, capture: true });
    resizeCanvas();
  }

  function removeCanvas() {
    redrawScheduler.cancel();
    surface.dispose();
    if (!canvas && !activeCanvas) return;
    if (canvas) {
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.remove();
      canvas = null;
      ctx = null;
    }
    if (activeCanvas) {
      activeCanvas.remove();
      activeCanvas = null;
      activeCtx = null;
    }
    window.removeEventListener("resize", resizeCanvas);
    window.removeEventListener("scroll", scheduleRedraw, { capture: true });
  }

  function syncCanvasVisibility() {
    const st = store.getState();
    const visible = shouldShowDrawCanvas({
      active: isEditing,
      itemCount: doc.getItems().length,
      pinsHidden: Boolean(st.pinsHidden),
      minimized: Boolean(st.minimized),
    });
    if (!visible) {
      removeCanvas();
      return;
    }
    ensureCanvas();
    canvas.classList.toggle("is-passive", !isEditing);
    if (activeCanvas) {
      activeCanvas.style.display = isEditing ? "" : "none";
    }
    if (!isEditing) {
      canvas.style.cursor = "default";
    } else {
      canvas.style.cursor = activeTool === null ? "default" : activeTool === "text" ? "text" : "crosshair";
    }
    redraw();
  }

  function onViewportScrollForBackdrop() {
    if (!isEditing) return;
    if (backdropScrollTimer !== null) clearTimeout(backdropScrollTimer);
    backdropScrollTimer = setTimeout(() => {
      backdropScrollTimer = null;
      if (isEditing && (activeTool === "redact" || doc.getItems().some((it) => it.type === "redact"))) {
        ensurePixelBackdrop(true);
      }
    }, 140);
  }

  function open() {
    if (isEditing) return;
    isEditing = true;
    ensureCanvas();
    refreshSnapTargets(true);
    if (activeTool === "redact" || doc.getItems().some((it) => it.type === "redact")) {
      ensurePixelBackdrop(false);
    }
    canvas.classList.remove("is-passive");
    canvas.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove, { capture: true, passive: true });
    window.addEventListener("pointerup", onPointerUp, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("scroll", onViewportScrollForBackdrop, { passive: true });

    barWrap = el("div", { class: "rl-draw-wrap" });
    barInner = el("div", { class: "rl-draw-inner" });
    bar = el("div", {
      class: "rl-draw-bar",
      role: "toolbar",
      "aria-label": t("drawStudioAria", "Vector Drawing Studio"),
    });
    barInner.appendChild(bar);
    barWrap.appendChild(barInner);

    magnetic = createMagneticDockController(root, {
      wrap: barWrap,
      inner: barInner,
      barEl: bar,
      getDock: () => store.getState().settings.drawDock || "top-center",
      setDock: (nextDock) => {
        if (actions && typeof actions.setDrawDock === "function") {
          actions.setDrawDock(nextDock);
        } else {
          store.updateSettings({ drawDock: nextDock });
        }
      },
      defaultDock: "top-center",
      t,
      getAvoidDock: () => store.getState().settings.dock,
      onDragStart: () => {
        closeMenu();
        commitTyping();
      },
      onDragEnd: () => {
        syncDrawDockAttrs();
      },
    });

    bar.addEventListener("pointerdown", (ev) => {
      if (ev.target === bar) {
        magnetic.startDrag(ev, { immediate: false });
      }
    });

    root.appendChild(barWrap);
    renderBar();
    renderStepsPanel();
    redraw();
  }

  function close() {
    closeMenu();
    commitTyping();
    draftItem = null;
    draftAngleDeg = null;
    activeSnap = null;
    dragMode = null;
    resizeHandle = null;
    dragStart = null;
    dragOrigItem = null;
    dragPreviewItem = null;
    dragMoved = false;
    editingStepInput = false;
    doc.select(null);
    isEditing = false;

    if (magnetic) {
      magnetic.destroy();
      magnetic = null;
    }
    if (canvas) {
      canvas.removeEventListener("pointerdown", onPointerDown);
    }
    if (activeCtx) {
      surface.resetActive(activeCtx, window.innerWidth, window.innerHeight, canvasDpr);
    }
    if (barWrap) {
      barWrap.remove();
      barWrap = null;
      barInner = null;
      bar = null;
      barRefs = null;
      lastBarLang = "";
    }
    if (stepsPanel) {
      stepsPanel.remove();
      stepsPanel = null;
    }
    window.removeEventListener("pointermove", onPointerMove, true);
    window.removeEventListener("pointerup", onPointerUp, true);
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("scroll", onViewportScrollForBackdrop);
    if (backdropScrollTimer !== null) {
      clearTimeout(backdropScrollTimer);
      backdropScrollTimer = null;
    }
    redrawScheduler.cancel();
    syncCanvasVisibility();
  }

  const unsub = store.subscribe((st, changed) => {
    if (changed.includes("mode") || changed.includes("minimized")) {
      if (st.mode === "draw" && !st.minimized) open();
      else if (barWrap || isEditing) close();
      return;
    }
    if (changed.includes("pinsHidden")) {
      syncCanvasVisibility();
      return;
    }
    if (changed.includes("settings") && barWrap) {
      syncDrawDockAttrs();
      const curLang = typeof t.getLang === "function" ? t.getLang() : "";
      if (curLang !== lastBarLang) renderBar();
    }
  });

  return {
    open,
    close,
    isTyping: () => typing !== null || editingStepInput,
    getDocument: () => doc,
    getRenderStats: () => surface.getStats(),
    animateDrawDockTo: (target) => magnetic && magnetic.animateDockTo(target),
    setTool: (tool) => {
      commitTyping();
      if (SHAPE_IDS.has(tool) && tool !== "stepArrow") lastShape = tool;
      activeTool = tool;
      activeSnap = null;
      renderBar();
      redraw();
    },
    destroy() {
      unsub();
      close();
      removeCanvas();
    },
  };
}
