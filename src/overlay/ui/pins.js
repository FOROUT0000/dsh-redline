import { el, clear } from "./dom-builder.js";
import { locate, quickLabel, cssPath, getViewportRect } from "../core/dom.js";
import { pickPointAt } from "../core/capture.js";
import { clusterEdgePins } from "../core/geometry.js";
import {
  createLayoutCache,
  createReadWriteBatcher,
  applyTransformPos,
  applyTransformBox,
  toTranslate3d,
} from "../core/layout-cache.js";

export function createPinsLayer(root, { store, t, actions }) {
  const tr = typeof t === "function" ? t : (_k, fb) => fb || _k;
  const layer = el("div", { class: "rl-pins-layer" });
  const spotlightEl = el("div", { class: "rl-spotlight", style: { display: "none" } });
  const pinsWrap = el("div");
  const compassWrap = el("div");
  const previewCard = el("div", { class: "rl-pin-preview", style: { display: "none" } });

  layer.appendChild(spotlightEl);
  layer.appendChild(pinsWrap);
  layer.appendChild(compassWrap);
  layer.appendChild(previewCard);
  root.appendChild(layer);

  // Persistent DOM & geometry caches (zero DOM recreation on scroll/resize)
  const targetCache = new Map(); // pinId -> { selector, el }
  const pinNodes = new Map(); // pinId -> { btn, numEl, posState, className, ariaLabel, numText, visible, pinRef, x, y }
  const compassNodes = []; // pooled compass buttons
  const spotlightState = { x: NaN, y: NaN, w: NaN, h: NaN, visible: false };
  const previewState = { x: NaN, y: NaN, visible: false };
  let activeDragPinId = null;
  let pendingForceMeasure = false;
  let scrollInstantTimer = 0;

  const batcher = createReadWriteBatcher();

  const layoutCache = createLayoutCache({
    rootMargin: "140px 140px 140px 140px",
    onInvalidate() {
      scheduleUpdate(false);
    },
  });

  function registerTarget(pinId, selector, element) {
    if (!pinId) return;
    if (element && element.nodeType === 1 && element.isConnected !== false) {
      targetCache.set(pinId, {
        selector: typeof selector === "string" ? selector : "",
        el: element,
      });
    } else if (typeof selector === "string" && selector !== "") {
      const existing = targetCache.get(pinId);
      if (existing && existing.selector !== selector) {
        targetCache.delete(pinId);
      }
    }
  }

  function resolvePinTarget(pin) {
    if (!pin) return null;
    const cached = targetCache.get(pin.id);
    if (cached && cached.el && cached.el.isConnected) {
      if (!pin.selector || !cached.selector || cached.selector === pin.selector) {
        return cached.el;
      }
    }
    if (!pin.selector) return null;
    const found = locate(pin.selector);
    if (found) {
      targetCache.set(pin.id, { selector: pin.selector, el: found });
      return found;
    }
    targetCache.delete(pin.id);
    return null;
  }

  function showPreview(pin, x, y) {
    if (!pin) return;
    clear(previewCard);
    const title = pin.label || pin.selector || `#${pin.index || ""}`;
    const body =
      pin.comment ||
      (Array.isArray(pin.changes) && pin.changes.length
        ? tr("cssChangesCount", "{n} CSS change(s)", { n: pin.changes.length })
        : pin.kind === "group"
        ? tr("groupedElementsCount", "{n} elements grouped", { n: (pin.selectors || []).length })
        : tr("annotationPinLabel", "Annotation pin"));

    previewCard.appendChild(el("div", { class: "rl-pin-preview-title", text: title }));
    previewCard.appendChild(el("div", { class: "rl-pin-preview-body", text: body }));
    if (pin.repro) {
      const rs = pin.repro.summary || {};
      const dur = ((pin.repro.durationMs || 0) / 1000).toFixed(1);
      previewCard.appendChild(
        el("div", {
          class: "rl-pin-preview-repro",
          text: `REC ${dur}s · ${rs.interactions || 0} act${rs.consoleErrors ? ` · ${rs.consoleErrors} err` : ""}${rs.failedRequests ? ` · ${rs.failedRequests} 4xx/5xx` : ""}`,
        })
      );
    }

    const vp = layoutCache.readViewport();
    const pw = 230;
    const left = Math.max(10, Math.min(vp.width - pw - 10, x + 16));
    const top = Math.max(10, Math.min(vp.height - 76, y - 42));
    applyTransformPos(previewCard, left, top, previewState);
    if (!previewState.visible) {
      previewCard.style.display = "block";
      previewState.visible = true;
    }
  }

  function hidePreview() {
    if (!previewState.visible) return;
    previewCard.style.display = "none";
    previewState.visible = false;
  }

  function startPinDrag(ev, rec) {
    if (ev.button !== 0) return;
    const startX = ev.clientX;
    const startY = ev.clientY;
    let moved = false;

    const onMove = (mEv) => {
      if (!moved && Math.hypot(mEv.clientX - startX, mEv.clientY - startY) < 6) return;
      if (!moved) {
        moved = true;
        activeDragPinId = rec.pinRef.id;
        hidePreview();
      }
      rec.x = mEv.clientX;
      rec.y = mEv.clientY;
      applyTransformPos(rec.btn, mEv.clientX, mEv.clientY, rec.posState);
    };

    const onUp = (uEv) => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      activeDragPinId = null;
      if (!moved) {
        actions.selectPin(rec.pinRef.id);
        return;
      }
      const nextTarget = pickPointAt(uEv.clientX, uEv.clientY);
      if (nextTarget) {
        const r = getViewportRect(nextTarget) || nextTarget.getBoundingClientRect();
        const relX = r.width > 0 ? Math.max(0.05, Math.min(0.98, (uEv.clientX - r.left) / r.width)) : 0.5;
        const relY = r.height > 0 ? Math.max(0.05, Math.min(0.95, (uEv.clientY - r.top) / r.height)) : 0.5;
        const nextSelector = cssPath(nextTarget);
        targetCache.set(rec.pinRef.id, { selector: nextSelector, el: nextTarget });
        actions.reanchorPin(rec.pinRef.id, {
          tag: nextTarget.tagName ? nextTarget.tagName.toLowerCase() : rec.pinRef.tag || "",
          selector: nextSelector,
          selectors: [nextSelector],
          label: quickLabel(nextTarget),
          target: nextTarget,
          relX,
          relY,
          pageX: Math.round(uEv.clientX + (window.scrollX || 0)),
          pageY: Math.round(uEv.clientY + (window.scrollY || 0)),
        });
      } else {
        scheduleUpdate(true);
      }
    };

    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
  }

  function createPinNode(pin) {
    const numEl = el("span", { class: "rl-pin-num", text: "" });
    const headEl = el("span", { class: "rl-pin-head" }, [numEl]);
    const motionEl = el("span", { class: "rl-pin-motion" }, [headEl]);
    const btn = el("button", { class: "rl-pin", type: "button" }, [motionEl]);
    const rec = {
      btn,
      numEl,
      posState: { x: NaN, y: NaN },
      className: "rl-pin",
      ariaLabel: "",
      numText: "",
      visible: true,
      pinRef: pin,
      x: 0,
      y: 0,
    };
    btn.addEventListener("mouseenter", () => {
      if (activeDragPinId !== null) return;
      showPreview(rec.pinRef, rec.x, rec.y);
    });
    btn.addEventListener("mouseleave", hidePreview);
    btn.addEventListener("pointerdown", (ev) => startPinDrag(ev, rec));
    return rec;
  }

  function pinClassName(pin, selectedPinId) {
    let cls = "rl-pin";
    if (pin.kind === "style") cls += " is-style";
    if (pin.kind === "group") cls += " is-group";
    if (pin.resolved) cls += " is-resolved";
    if (pin.repro) cls += " has-repro";
    if (selectedPinId === pin.id) cls += " is-selected";
    return cls;
  }

  // ─── PHASE 1: READ-ONLY GEOMETRY PASS (ZERO DOM WRITES) ───
  function readLayoutFrame(forceAll = false) {
    const state = store.getState();
    if (state.pinsHidden || state.minimized) {
      layoutCache.syncTracked([]);
      return { hidden: true };
    }

    const activePins = [];
    const targets = [];
    const targetByPin = new Map();
    const activeIds = new Set();

    for (let i = 0; i < state.pins.length; i += 1) {
      const pin = state.pins[i];
      if (!pin || pin.kind === "draw") continue;
      activeIds.add(pin.id);
      const target = resolvePinTarget(pin);
      if (target) {
        targets.push(target);
        targetByPin.set(pin.id, target);
      }
      activePins.push({ pin, num: pin.index || i + 1, target });
    }

    // Prune target cache entries for deleted pins
    for (const id of Array.from(targetCache.keys())) {
      if (!activeIds.has(id)) targetCache.delete(id);
    }

    // Keep ResizeObserver & IntersectionObserver synced to active targets
    layoutCache.syncTracked(targets);

    const useForce = forceAll || pendingForceMeasure;
    pendingForceMeasure = false;

    // Single batched read pass (offscreen elements skip getBoundingClientRect)
    const { viewport, rects } = layoutCache.measureBatch(targets, { forceAll: useForce });
    const vw = viewport.width;
    const vh = viewport.height;
    const sx = viewport.scrollX;
    const sy = viewport.scrollY;

    let spotlightRect = null;
    if (state.spotlightPinId) {
      const spTarget = targetByPin.get(state.spotlightPinId) || null;
      const spHit = spTarget ? rects.get(spTarget) : null;
      if (spHit && spHit.rect) {
        spotlightRect = spHit.rect;
      }
    }

    const items = [];
    const offscreen = [];

    for (let i = 0; i < activePins.length; i += 1) {
      const { pin, num, target } = activePins[i];
      const measured = target ? rects.get(target) : null;
      let x;
      let y;
      let offscreenByObserver = false;

      if (measured && measured.rect) {
        const r = measured.rect;
        const rx = Number.isFinite(pin.relX) ? pin.relX : 0.92;
        const ry = Number.isFinite(pin.relY) ? pin.relY : 0.12;
        x = r.left + r.width * rx;
        y = r.top + r.height * ry;
        offscreenByObserver = measured.offscreen === true;
      } else {
        x = (pin.pageX ?? 100) - sx;
        y = (pin.pageY ?? 100) - sy;
      }

      const inView = !offscreenByObserver && x >= 8 && x <= vw - 8 && y >= 4 && y <= vh - 8;
      if (!inView) {
        offscreen.push({ pin, num, x, y });
      }
      const clampedX = inView ? Math.max(18, Math.min(vw - 18, x)) : x;
      const clampedY = inView ? Math.max(36, Math.min(vh - 8, y)) : y;
      items.push({ pin, num, x: clampedX, y: clampedY, inView });
    }

    const clusters = clusterEdgePins(offscreen, { width: vw, height: vh });
    return {
      hidden: false,
      selectedPinId: state.selectedPinId,
      spotlightRect,
      items,
      clusters,
      activeIds,
    };
  }

  // ─── PHASE 2: WRITE-ONLY COMPOSITOR PASS (ZERO LAYOUT READS) ───
  function writeLayoutFrame(frame) {
    if (!frame) return;

    if (frame.hidden) {
      hidePreview();
      if (spotlightState.visible) {
        spotlightEl.style.display = "none";
        spotlightState.visible = false;
      }
      for (const rec of pinNodes.values()) {
        if (rec.visible) {
          rec.btn.style.display = "none";
          rec.visible = false;
        }
      }
      for (const entry of compassNodes) {
        if (entry.visible) {
          entry.btn.style.display = "none";
          entry.visible = false;
        }
      }
      return;
    }

    // Spotlight (transform: translate3d + width/height only on delta)
    if (frame.spotlightRect) {
      const r = frame.spotlightRect;
      applyTransformBox(spotlightEl, r.left - 6, r.top - 6, r.width + 12, r.height + 12, spotlightState);
      if (!spotlightState.visible) {
        spotlightEl.style.display = "block";
        spotlightState.visible = true;
      }
    } else if (spotlightState.visible) {
      spotlightEl.style.display = "none";
      spotlightState.visible = false;
    }

    // Remove DOM nodes for deleted pins
    for (const [id, rec] of Array.from(pinNodes.entries())) {
      if (!frame.activeIds.has(id)) {
        rec.btn.remove();
        pinNodes.delete(id);
      }
    }

    // Reconcile visible pins (transform: translate3d only; offscreen pins skipped!)
    const newFragment = document.createDocumentFragment();
    let hasNewNodes = false;

    for (let i = 0; i < frame.items.length; i += 1) {
      const { pin, num, x, y, inView } = frame.items[i];
      const existing = pinNodes.get(pin.id);

      if (!inView) {
        // Offscreen pin: hide without mutating transform
        if (existing && existing.visible) {
          existing.btn.style.display = "none";
          existing.visible = false;
        }
        continue;
      }

      let rec = existing;
      if (!rec) {
        rec = createPinNode(pin);
        pinNodes.set(pin.id, rec);
        newFragment.appendChild(rec.btn);
        hasNewNodes = true;
      }

      rec.pinRef = pin;

      const nextCls = pinClassName(pin, frame.selectedPinId);
      if (rec.className !== nextCls) {
        rec.btn.className = nextCls;
        rec.className = nextCls;
      }

      const nextNumText = String(num);
      if (rec.numText !== nextNumText) {
        rec.numEl.textContent = nextNumText;
        rec.numText = nextNumText;
      }

      const nextAria = tr("pinAriaLabel", "Pin {n}: {label}", { n: num, label: pin.label || pin.selector || "" });
      if (rec.ariaLabel !== nextAria) {
        rec.btn.setAttribute("aria-label", nextAria);
        rec.ariaLabel = nextAria;
      }

      if (!rec.visible) {
        rec.btn.style.display = "";
        rec.visible = true;
      }

      if (activeDragPinId !== pin.id) {
        rec.x = x;
        rec.y = y;
        applyTransformPos(rec.btn, x, y, rec.posState);
      }
    }

    if (hasNewNodes) {
      pinsWrap.appendChild(newFragment);
    }

    // Reconcile offscreen compass chips via pooled buttons + translate3d
    const clusters = frame.clusters;
    const compassFrag = document.createDocumentFragment();
    let hasNewCompass = false;

    for (let i = 0; i < clusters.length; i += 1) {
      const cluster = clusters[i];
      const arrow =
        cluster.side === "top"
          ? "↑"
          : cluster.side === "bottom"
          ? "↓"
          : cluster.side === "left"
          ? "←"
          : "→";
      const firstPin = cluster.pins[0];
      const label =
        cluster.pins.length === 1
          ? `${arrow} #${firstPin.index || 1}`
          : `${arrow} ${tr("pinsCount", "{n} pins", { n: cluster.pins.length })}`;

      let entry = compassNodes[i];
      if (!entry) {
        const btn = el("button", { class: "rl-compass", type: "button", text: label });
        entry = { btn, posState: { x: NaN, y: NaN }, label, targetPinId: firstPin.id, visible: true };
        btn.addEventListener("click", () => {
          if (entry.targetPinId) actions.jumpToPin(entry.targetPinId);
        });
        compassNodes.push(entry);
        compassFrag.appendChild(btn);
        hasNewCompass = true;
      }

      entry.targetPinId = firstPin.id;
      if (entry.label !== label) {
        entry.btn.textContent = label;
        entry.label = label;
      }
      if (!entry.visible) {
        entry.btn.style.display = "";
        entry.visible = true;
      }
      applyTransformPos(entry.btn, cluster.x, cluster.y, entry.posState);
    }

    if (hasNewCompass) {
      compassWrap.appendChild(compassFrag);
    }

    for (let i = clusters.length; i < compassNodes.length; i += 1) {
      const entry = compassNodes[i];
      if (entry.visible) {
        entry.btn.style.display = "none";
        entry.visible = false;
      }
    }
  }

  function renderNow(forceAll = true) {
    batcher.cancel("pins");
    const frame = readLayoutFrame(forceAll);
    writeLayoutFrame(frame);
  }

  function scheduleUpdate(forceAll = false) {
    const state = store.getState();
    if (state.pinsHidden || state.minimized || !state.pins.some((p) => p.kind !== "draw")) return;
    if (forceAll) pendingForceMeasure = true;
    batcher.schedule(
      "pins",
      () => readLayoutFrame(false),
      (frame) => writeLayoutFrame(frame)
    );
  }

  function markSpotlightInstant() {
    if (!spotlightState.visible) return;
    spotlightEl.classList.add("is-instant");
    if (scrollInstantTimer) clearTimeout(scrollInstantTimer);
    scrollInstantTimer = setTimeout(() => {
      scrollInstantTimer = 0;
      spotlightEl.classList.remove("is-instant");
    }, 120);
  }

  function onScroll(ev) {
    const target = ev?.target;
    if (
      target &&
      target !== document &&
      target !== window &&
      target !== document.documentElement &&
      target !== document.body
    ) {
      // Nested scrollable container: invalidate only pins inside it
      layoutCache.invalidateWithin(target);
    }
    hidePreview();
    markSpotlightInstant();
    scheduleUpdate(false);
  }

  function onResize() {
    layoutCache.invalidateAll();
    hidePreview();
    markSpotlightInstant();
    scheduleUpdate(true);
  }

  window.addEventListener("scroll", onScroll, { passive: true, capture: true });
  window.addEventListener("resize", onResize, { passive: true });
  const unsub = store.subscribe(() => {
    hidePreview();
    layoutCache.invalidateAll();
    renderNow(true);
  });
  renderNow(true);

  return {
    render: () => renderNow(true),
    registerTarget,
    getCacheStats: () => layoutCache.getStats(),
    destroy() {
      unsub();
      if (scrollInstantTimer) {
        clearTimeout(scrollInstantTimer);
        scrollInstantTimer = 0;
      }
      batcher.cancel();
      layoutCache.destroy();
      targetCache.clear();
      pinNodes.clear();
      compassNodes.length = 0;
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("resize", onResize);
      layer.remove();
    },
  };
}
